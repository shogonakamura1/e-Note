//! Claude 連携のコマンド。薄く保ち、処理は claude.rs に任せる。名前と引数は `src/lib/api.ts` が正。
//!
//! - 同時に動かすのは 1 つだけ（`busy`）。実行の枠は、どんな終わり方でも（panic でも）空ける
//! - 出力は `claude-event` イベントで、画面が決めた runId を付けて届ける
//! - cwd は開いているプロジェクト。画面が宛てた root と違えば `project_changed`
//! - 足すフォルダ（`--add-dir`）は、このプロジェクトの実験コードのフォルダとして設定したものだけ
//! - 10 分で止める。プロジェクトを閉じる・アプリを終了するときも止める（サブスクの枠を使い続けないように）

use crate::claude::{
    self, CLAUDE_EVENT, ClaudeBinary, ClaudeEvent, ClaudeEventPayload, ClaudeRequest, ClaudeStatus,
    RunHandle, StopReason,
};
use crate::commands::settings_file;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::project_settings;
use crate::state::{AppState, check_root};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

/// 1 回の実行の上限。
const RUN_TIMEOUT: Duration = Duration::from_secs(10 * 60);
/// 見つからなかったときに探し直さない時間（毎回ログインシェルを待たせないため）。
const MISS_CACHE: Duration = Duration::from_secs(30);

#[derive(Default)]
pub struct ClaudeState {
    binary: Mutex<Lookup>,
    /// 動いている実行（runId と、止める持ち手）。
    current: Mutex<Option<(String, RunHandle)>>,
}

#[derive(Default)]
struct Lookup {
    found: Option<ClaudeBinary>,
    missed_at: Option<Instant>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

impl ClaudeState {
    /// 見つけた claude CLI。探すのはロックの外で（ログインシェルを待つ間、ほかのコマンドを止めない）。
    fn binary(&self) -> Option<ClaudeBinary> {
        {
            let cached = lock(&self.binary);
            if cached.found.is_some() {
                return cached.found.clone();
            }
            if cached.missed_at.is_some_and(|t| t.elapsed() < MISS_CACHE) {
                return None;
            }
        }
        let found = claude::locate();
        let mut cached = lock(&self.binary);
        cached.missed_at = found.is_none().then(Instant::now);
        cached.found.clone_from(&found);
        found
    }

    /// 終わった実行を片付ける（別の実行が始まっていたら触らない）。
    fn clear(&self, run_id: &str) {
        let mut current = lock(&self.current);
        if current.as_ref().is_some_and(|(id, _)| id == run_id) {
            *current = None;
        }
    }

    /// 動いている実行を止める（プロジェクトを閉じる・アプリを終了するとき）。
    pub fn stop_current(&self, reason: StopReason) {
        if let Some((_, handle)) = lock(&self.current).as_ref() {
            handle.stop(reason);
        }
    }
}

/// スレッドが終わるとき（panic を含む）に実行の枠を空ける。
struct ClearOnDrop {
    app: AppHandle,
    run_id: String,
}

impl Drop for ClearOnDrop {
    fn drop(&mut self) {
        self.app.state::<ClaudeState>().clear(&self.run_id);
    }
}

#[tauri::command]
pub async fn claude_status(claude_state: State<'_, ClaudeState>) -> AppResult<ClaudeStatus> {
    Ok(claude::status_of(claude_state.binary().as_ref()))
}

#[tauri::command]
pub async fn claude_start(
    app: AppHandle,
    state: State<'_, AppState>,
    claude_state: State<'_, ClaudeState>,
    root: String,
    request: ClaudeRequest,
) -> AppResult<String> {
    let request = claude::validate_request(&request)?;
    let project_root = state.root().ok_or_else(AppError::no_project)?;
    check_root(&project_root, &root)?;
    if !request.extra_dirs.is_empty() {
        let saved = project_settings::get(&settings_file(&app)?, &root);
        claude::check_extra_dirs_allowed(&request.extra_dirs, saved.code_dir.as_deref())?;
    }
    let binary = claude_state.binary().ok_or_else(|| {
        let message = claude::status_of(None).message.unwrap_or_default();
        AppError::not_found(message)
    })?;

    let mut current = lock(&claude_state.current);
    if current.is_some() {
        return Err(AppError::new(
            ErrorCode::Busy,
            "Claude が動いています。終わるか中止してから、もう一度頼んでください。",
        ));
    }
    let started = claude::start(&binary, &project_root, &claude::build_args(&request))?;
    let run_id = request.run_id.clone();
    let handle = started.run.clone();
    *current = Some((run_id.clone(), handle.clone()));
    drop(current);

    let worker_app = app.clone();
    let worker_run_id = run_id.clone();
    let spawned = std::thread::Builder::new()
        .name("claude-run".into())
        .spawn(move || {
            let _clear = ClearOnDrop {
                app: worker_app.clone(),
                run_id: worker_run_id.clone(),
            };
            claude::finish(started, &project_root, |event| {
                // 終わりの出来事を送る前に片付ける。受け取った画面がすぐ次を頼んでも busy にならないように
                if matches!(event, ClaudeEvent::Done { .. } | ClaudeEvent::Failed { .. }) {
                    worker_app.state::<ClaudeState>().clear(&worker_run_id);
                }
                let payload = ClaudeEventPayload {
                    run_id: worker_run_id.clone(),
                    event,
                };
                if let Err(e) = worker_app.emit(CLAUDE_EVENT, &payload) {
                    eprintln!("[e-note] Claude の出力を画面に送れませんでした: {e}");
                }
            });
        });
    if let Err(e) = spawned {
        handle.stop(StopReason::Closed);
        claude_state.clear(&run_id);
        return Err(AppError::new(
            ErrorCode::Io,
            format!("Claude の出力を読む準備ができませんでした（{e}）"),
        ));
    }

    // 時間の上限。終わっていれば何もしない（別の実行に入れ替わっていても触らない）
    let watchdog_app = app.clone();
    let watchdog_run_id = run_id.clone();
    let _ = std::thread::Builder::new()
        .name("claude-timeout".into())
        .spawn(move || {
            let deadline = Instant::now() + RUN_TIMEOUT;
            while Instant::now() < deadline {
                std::thread::sleep(Duration::from_secs(1));
                let still_running = lock(&watchdog_app.state::<ClaudeState>().current)
                    .as_ref()
                    .is_some_and(|(id, _)| *id == watchdog_run_id);
                if !still_running {
                    return;
                }
            }
            handle.stop(StopReason::TimedOut);
        });
    Ok(run_id)
}

/// 中止する。もう終わっている・別の実行なら何もしない。
#[tauri::command]
pub async fn claude_cancel(claude_state: State<'_, ClaudeState>, run_id: String) -> AppResult<()> {
    let current = lock(&claude_state.current);
    if let Some((id, handle)) = current.as_ref()
        && *id == run_id
    {
        handle.cancel();
    }
    Ok(())
}
