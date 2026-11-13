//! プロジェクトフォルダの監視。300ms でまとめ、スキャン + reconcile して、
//! 前回送った内容と違うときだけ `project-changed` を送る。

use crate::error::{AppError, AppResult, ErrorCode};
use crate::model::ProjectSnapshot;
use crate::reconcile::{load_project, now_rfc3339};
use crate::state::AppState;
use notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_full::{DebounceEventResult, Debouncer, RecommendedCache, new_debouncer};
use std::path::{Component, Path};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const PROJECT_CHANGED_EVENT: &str = "project-changed";
const DEBOUNCE: Duration = Duration::from_millis(300);

pub type WatcherHandle = Debouncer<RecommendedWatcher, RecommendedCache>;

pub fn start(app: AppHandle, root: &Path, generation: u64) -> AppResult<WatcherHandle> {
    let watch_root = root.to_path_buf();
    let mut debouncer = new_debouncer(DEBOUNCE, None, move |result: DebounceEventResult| {
        on_events(&app, &watch_root, generation, result);
    })
    .map_err(|e| watch_error(root, e))?;
    debouncer
        .watch(root, RecursiveMode::Recursive)
        .map_err(|e| watch_error(root, e))?;
    Ok(debouncer)
}

fn watch_error(root: &Path, e: impl std::fmt::Display) -> AppError {
    AppError::new(
        ErrorCode::Io,
        format!("{} の監視を始められませんでした（{e}）", root.display()),
    )
}

fn on_events(app: &AppHandle, root: &Path, generation: u64, result: DebounceEventResult) {
    let events = match result {
        Ok(events) => events,
        Err(errors) => {
            errors
                .iter()
                .for_each(|e| eprintln!("[e-note] ファイル監視のエラー: {e}"));
            return;
        }
    };
    let relevant = events
        .iter()
        .flat_map(|e| e.paths.iter())
        .any(|p| is_relevant(root, p));
    if relevant {
        refresh(app, generation);
    }
}

/// 無視する変化：隠しファイル・隠しフォルダ（`.git` やアプリの一時ファイル）と、
/// `nodes/<node>/runs/<run>/outputs/` より深いところ（生成物。`outputs` フォルダ自体の出現は拾う）。
pub fn is_relevant(root: &Path, path: &Path) -> bool {
    let Ok(rel) = path.strip_prefix(root) else {
        return true;
    };
    let names: Vec<String> = rel
        .components()
        .filter_map(|c| match c {
            Component::Normal(n) => Some(n.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    let hidden = names.iter().any(|n| n.starts_with('.'));
    let inside_outputs =
        names.len() > 5 && names[0] == "nodes" && names[2] == "runs" && names[4] == "outputs";
    !hidden && !inside_outputs
}

fn refresh(app: &AppHandle, generation: u64) {
    let state = app.state::<AppState>();
    let mut inner = state.lock();
    let Some(project) = inner
        .project
        .as_mut()
        .filter(|p| p.generation == generation)
    else {
        return;
    };
    match load_project(&project.root, &now_rfc3339()) {
        Ok(snapshot)
            if !project
                .last_sent
                .as_ref()
                .is_some_and(|last| last.same_content(&snapshot)) =>
        {
            let snapshot = ProjectSnapshot {
                revision: state.next_revision(),
                ..snapshot
            };
            // ロックを持ったまま送り、コマンドの戻り値との順序を保つ。
            if let Err(e) = app.emit(PROJECT_CHANGED_EVENT, &snapshot) {
                eprintln!("[e-note] 変更の通知に失敗しました: {e}");
            }
            project.last_sent = Some(snapshot);
        }
        Ok(_) => {}
        Err(e) => eprintln!("[e-note] 変更後の読み直しに失敗しました: {}", e.message),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hidden_paths_are_ignored() {
        let root = Path::new("/p");
        assert!(is_relevant(root, Path::new("/p/nodes/0001-a/node.md")));
        assert!(!is_relevant(root, Path::new("/p/.git/index")));
        assert!(!is_relevant(
            root,
            Path::new("/p/nodes/0001-a/.node.md.tmp-1-2")
        ));
        assert!(is_relevant(root, Path::new("/elsewhere")));
    }

    #[test]
    fn changes_deep_inside_outputs_are_ignored() {
        let root = Path::new("/p");
        assert!(is_relevant(
            root,
            Path::new("/p/nodes/0001-a/runs/seed0/outputs")
        ));
        assert!(is_relevant(
            root,
            Path::new("/p/nodes/0001-a/runs/seed0/metrics.json")
        ));
        assert!(!is_relevant(
            root,
            Path::new("/p/nodes/0001-a/runs/seed0/outputs/x.jsonl")
        ));
        assert!(!is_relevant(
            root,
            Path::new("/p/nodes/0001-a/runs/seed0/outputs/d/y.txt")
        ));
        assert!(is_relevant(
            root,
            Path::new("/p/nodes/0001-a/figures/outputs/z.png")
        ));
    }
}
