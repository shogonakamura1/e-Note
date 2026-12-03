//! `#[tauri::command]`。薄く保ち、処理は ops / reconcile / recent に任せる。
//! 名前と引数は `src/lib/api.ts` の `tauriBackend` が正（引数は JS 側 camelCase）。
//! すべて async にして、メインスレッド（UI）を止めない。

use crate::claude::StopReason;
use crate::claude_commands::ClaudeState;
use crate::error::{AppError, AppResult, ErrorCode};
use crate::model::{
    CreateNodeInput, CreateNodeResult, NodeMetaPatch, ProjectSettings, ProjectSnapshot,
    RecentProject,
};
use crate::reconcile::{load_project, now_rfc3339};
use crate::state::{AppState, OpenProject, check_root};
use crate::{ops, project_settings, recent, watcher};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

/// アプリの設定フォルダ（最近開いた一覧・プロジェクトごとの設定）。
fn config_dir(app: &AppHandle) -> AppResult<PathBuf> {
    // 実機確認（scripts/probe）がユーザーの設定を汚さないための差し替え口。デバッグビルドのみ
    #[cfg(debug_assertions)]
    if let Ok(dir) = std::env::var("ENOTE_CONFIG_DIR") {
        return Ok(PathBuf::from(dir));
    }
    app.path().app_config_dir().map_err(|e| {
        AppError::new(
            ErrorCode::Io,
            format!("設定フォルダが見つかりません（{e}）"),
        )
    })
}

fn recent_file(app: &AppHandle) -> AppResult<PathBuf> {
    config_dir(app).map(|d| d.join("recent.json"))
}

pub(crate) fn settings_file(app: &AppHandle) -> AppResult<PathBuf> {
    config_dir(app).map(|d| d.join(project_settings::FILE_NAME))
}

fn file_path_to_string(fp: FilePath) -> AppResult<String> {
    fp.into_path()
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| AppError::new(ErrorCode::Io, format!("選んだ場所を読み取れません（{e}）")))
}

/// ダイアログをメインウィンドウの子（シート）として出す。ウィンドウが見つからなければそのまま。
fn file_dialog(app: &AppHandle) -> tauri_plugin_dialog::FileDialogBuilder<tauri::Wry> {
    let builder = app.dialog().file();
    match app.get_webview_window("main") {
        Some(window) => builder.set_parent(&window),
        None => builder,
    }
}

async fn run_blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| {
        AppError::new(
            ErrorCode::Io,
            format!("ダイアログを開けませんでした（{e}）"),
        )
    })
}

#[tauri::command]
pub async fn pick_project_folder(app: AppHandle) -> AppResult<Option<String>> {
    let picked = run_blocking(move || {
        file_dialog(&app)
            .set_title("プロジェクトフォルダを開く")
            .blocking_pick_folder()
    })
    .await?;
    picked.map(file_path_to_string).transpose()
}

#[tauri::command]
pub async fn open_project(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> AppResult<ProjectSnapshot> {
    let root = fs::canonicalize(&path)
        .ok()
        .filter(|p| p.is_dir())
        .ok_or_else(|| {
            AppError::not_found(format!(
                "フォルダ {path} が見つかりません。移動・削除されていないか確認してください。"
            ))
        })?;
    // 前のプロジェクトで動いている Claude は止める（cwd が前のプロジェクトのまま）
    app.state::<ClaudeState>().stop_current(StopReason::Closed);
    let now = now_rfc3339();
    let snapshot = {
        let mut inner = state.lock();
        let generation = state.next_generation();
        let watcher = watcher::start(app.clone(), &root, generation)?;
        let snapshot = ProjectSnapshot {
            revision: state.next_revision(),
            ..load_project(&root, &now)?
        };
        inner.project = Some(OpenProject {
            root: root.clone(),
            generation,
            last_sent: Some(snapshot.clone()),
            _watcher: watcher,
        });
        snapshot
    };
    // 一覧への記録に失敗しても、開くこと自体は成功させる（理由は標準エラーに残す）。
    if let Err(e) = recent_file(&app).and_then(|f| recent::record(&f, &root, &now)) {
        eprintln!(
            "[e-note] 最近開いたプロジェクトに記録できませんでした: {}",
            e.message
        );
    }
    Ok(snapshot)
}

#[tauri::command]
pub async fn get_snapshot(state: State<'_, AppState>) -> AppResult<Option<ProjectSnapshot>> {
    match state.with_project(load_project) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.code == ErrorCode::NoProject => Ok(None),
        Err(e) => Err(e),
    }
}

#[tauri::command]
pub async fn close_project(
    state: State<'_, AppState>,
    claude_state: State<'_, ClaudeState>,
) -> AppResult<()> {
    claude_state.stop_current(StopReason::Closed);
    state.lock().project = None;
    Ok(())
}

#[tauri::command]
pub async fn list_recent_projects(app: AppHandle) -> AppResult<Vec<RecentProject>> {
    Ok(recent::list(&recent_file(&app)?))
}

#[tauri::command]
pub async fn forget_recent_project(app: AppHandle, path: String) -> AppResult<Vec<RecentProject>> {
    recent::forget(&recent_file(&app)?, &path)
}

#[tauri::command]
pub async fn create_node(
    state: State<'_, AppState>,
    root: String,
    input: CreateNodeInput,
) -> AppResult<CreateNodeResult> {
    state.with_project_at(&root, |root, now| ops::create_node(root, &input, now))
}

#[tauri::command]
pub async fn save_section(
    state: State<'_, AppState>,
    root: String,
    node_id: String,
    section: String,
    content: String,
) -> AppResult<ProjectSnapshot> {
    state.with_project_at(&root, |root, now| {
        ops::save_section(root, &node_id, &section, &content, now)
    })
}

#[tauri::command]
pub async fn update_node_meta(
    state: State<'_, AppState>,
    root: String,
    node_id: String,
    patch: NodeMetaPatch,
) -> AppResult<ProjectSnapshot> {
    state.with_project_at(&root, |root, now| {
        ops::update_node_meta(root, &node_id, &patch, now)
    })
}

#[tauri::command]
pub async fn save_config(
    state: State<'_, AppState>,
    root: String,
    node_id: String,
    content: String,
) -> AppResult<ProjectSnapshot> {
    state.with_project_at(&root, |root, now| {
        ops::save_config(root, &node_id, &content, now)
    })
}

#[tauri::command]
pub async fn save_summary(
    state: State<'_, AppState>,
    root: String,
    node_id: String,
    content: String,
) -> AppResult<ProjectSnapshot> {
    state.with_project_at(&root, |root, now| {
        ops::save_summary(root, &node_id, &content, now)
    })
}

/// ノードを消す。子は消したノードの親につなぎ直し、フォルダはゴミ箱に移す。
#[tauri::command]
pub async fn save_run_notes(
    state: State<'_, AppState>,
    root: String,
    node_id: String,
    content: String,
) -> AppResult<ProjectSnapshot> {
    state.with_project_at(&root, |root, now| {
        ops::save_run_notes(root, &node_id, &content, now)
    })
}

#[tauri::command]
pub async fn delete_node(
    state: State<'_, AppState>,
    root: String,
    node_id: String,
) -> AppResult<ProjectSnapshot> {
    state.with_project_at(&root, |root, now| ops::delete_node(root, &node_id, now))
}

#[tauri::command]
pub async fn generate_experiments_md(
    state: State<'_, AppState>,
    root: String,
    overwrite: bool,
) -> AppResult<ProjectSnapshot> {
    state.with_project_at(&root, |root, now| {
        ops::generate_experiments_md(root, overwrite, now)
    })
}

#[tauri::command]
pub async fn export_markdown(
    app: AppHandle,
    state: State<'_, AppState>,
    suggested_name: String,
    content: String,
) -> AppResult<Option<String>> {
    // ダイアログを出しているあいだはロックを持たない（監視を止めないため）。
    let default_dir = state.root();
    let file_name = sanitize_file_name(&suggested_name);
    let picked = run_blocking(move || {
        let builder = file_dialog(&app)
            .set_title("Markdown を書き出す")
            .set_file_name(file_name)
            .add_filter("Markdown", &["md"]);
        match default_dir {
            Some(dir) => builder.set_directory(dir),
            None => builder,
        }
        .blocking_save_file()
    })
    .await?;
    let Some(fp) = picked else {
        return Ok(None);
    };
    let path = file_path_to_string(fp)?;
    ops::write_export(Path::new(&path), &content)?;
    Ok(Some(path))
}

/// 保存ダイアログの既定のファイル名。区切り文字を除き、拡張子 .md を付ける。
fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .chars()
        .map(|c| {
            if matches!(c, '/' | '\\' | ':' | '\0') {
                '-'
            } else {
                c
            }
        })
        .collect();
    let base = cleaned.trim_start_matches('.');
    let base = if base.is_empty() {
        "e-note-export"
    } else {
        base
    };
    if base.to_ascii_lowercase().ends_with(".md") {
        base.to_string()
    } else {
        format!("{base}.md")
    }
}

/// 書き込みは、開いているプロジェクトに宛てたときだけ（切り替えの直後に前のプロジェクトへ書かない）。
fn check_open_root(state: &AppState, root: &str) -> AppResult<()> {
    let open = state.root().ok_or_else(AppError::no_project)?;
    check_root(&open, root)
}

#[tauri::command]
pub async fn get_project_settings(app: AppHandle, root: String) -> AppResult<ProjectSettings> {
    Ok(project_settings::get(&settings_file(&app)?, &root))
}

/// 実験コードのフォルダを選ぶ。キャンセルなら今の設定のまま返す。
#[tauri::command]
pub async fn pick_code_dir(
    app: AppHandle,
    state: State<'_, AppState>,
    root: String,
) -> AppResult<ProjectSettings> {
    check_open_root(&state, &root)?;
    let file = settings_file(&app)?;
    let current = project_settings::get(&file, &root);
    let start_dir = current
        .code_dir
        .as_deref()
        .map(PathBuf::from)
        .filter(|d| d.is_dir())
        .unwrap_or_else(|| PathBuf::from(&root));
    // ダイアログを出しているあいだはロックを持たない（監視を止めないため）。
    let picked = run_blocking(move || {
        file_dialog(&app)
            .set_title("実験コードのフォルダを選ぶ")
            .set_directory(start_dir)
            .blocking_pick_folder()
    })
    .await?;
    let Some(fp) = picked else {
        return Ok(current);
    };
    let path = file_path_to_string(fp)?;
    let dir = fs::canonicalize(&path)
        .ok()
        .filter(|p| p.is_dir())
        .ok_or_else(|| AppError::not_found(format!("フォルダ {path} が見つかりません。")))?;
    project_settings::set_code_dir(&file, &root, Some(&dir.to_string_lossy()))
}

#[tauri::command]
pub async fn clear_code_dir(
    app: AppHandle,
    state: State<'_, AppState>,
    root: String,
) -> AppResult<ProjectSettings> {
    check_open_root(&state, &root)?;
    project_settings::set_code_dir(&settings_file(&app)?, &root, None)
}

#[tauri::command]
pub async fn read_figure(
    state: State<'_, AppState>,
    node_id: String,
    file_name: String,
) -> AppResult<String> {
    // 全体を読み直さずにフォルダを引き、画像はロックの外で読む。
    let (root, dir) = state.node_dir(&node_id)?;
    ops::read_figure(&root, &dir, &file_name)
}

#[tauri::command]
pub async fn reveal_in_finder(
    state: State<'_, AppState>,
    node_id: Option<String>,
) -> AppResult<()> {
    let path = match &node_id {
        Some(id) => {
            let (root, dir) = state.node_dir(id)?;
            root.join(crate::scan::NODES_DIR).join(dir)
        }
        None => state.root().ok_or_else(AppError::no_project)?,
    };
    tauri_plugin_opener::reveal_item_in_dir(&path)
        .map_err(|e| AppError::io("Finder で表示", &path, e))
}

#[cfg(test)]
mod tests {
    use super::sanitize_file_name;

    #[test]
    fn export_file_name_is_sanitized() {
        assert_eq!(sanitize_file_name("a/b"), "a-b.md");
        assert_eq!(sanitize_file_name("x.md"), "x.md");
        assert_eq!(sanitize_file_name("..."), "e-note-export.md");
    }
}

/// 画面が保存を済ませたあとに呼ぶ。アプリを終了する。
#[tauri::command]
pub async fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// 終了をやめた（未保存の入力に戻る）ときに呼ぶ。次の ⌘Q でまた確認から始める。
#[tauri::command]
pub async fn cancel_quit(quit: State<'_, crate::app_menu::QuitState>) -> AppResult<()> {
    quit.cancel();
    Ok(())
}
