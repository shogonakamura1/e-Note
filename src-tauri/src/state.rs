//! 開いているプロジェクトの状態。スキャンと書き込みはこの 1 つのロックで直列にする。

use crate::error::{AppError, AppResult};
use crate::model::{CreateNodeResult, ProjectSnapshot};
use crate::ops;
use crate::reconcile::now_rfc3339;
use crate::watcher::WatcherHandle;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};

#[derive(Default)]
pub struct AppState {
    inner: Mutex<Inner>,
    generation: AtomicU64,
    revision: AtomicU64,
}

#[derive(Default)]
pub struct Inner {
    pub project: Option<OpenProject>,
}

pub struct OpenProject {
    /// 正規化済みの絶対パス。
    pub root: PathBuf,
    /// 開くたびに増える番号。古い監視からのイベントを見分ける。
    pub generation: u64,
    /// 最後にフロントへ渡したスナップショット（コマンドの戻り値もイベントも）。
    pub last_sent: Option<ProjectSnapshot>,
    /// drop で監視が止まる。
    pub _watcher: WatcherHandle,
}

impl AppState {
    /// ロックを取る。前の持ち主が panic していても、状態はファイルから読み直せるので続行する。
    pub fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn next_generation(&self) -> u64 {
        self.generation.fetch_add(1, Ordering::Relaxed) + 1
    }

    /// 次の revision。ロックを持ったまま呼ぶこと（番号の順と、フロントに届く順を揃えるため）。
    pub fn next_revision(&self) -> u64 {
        self.revision.fetch_add(1, Ordering::Relaxed) + 1
    }

    /// 開いているプロジェクトに対して `op` を実行する。返したスナップショットに revision を付けて
    /// 「送ったもの」として覚え、自分の書き込みで監視が同じ内容を二重に送らないようにする。
    pub fn with_project<T: CarriesSnapshot>(
        &self,
        op: impl FnOnce(&Path, &str) -> AppResult<T>,
    ) -> AppResult<T> {
        self.run(None, op)
    }

    /// 書き込み系：フロントが宛てたプロジェクト（スナップショットの `root`）が、いま開いているものと
    /// 同じときだけ `op` を実行する。違えば何も書かずに `project_changed`。
    pub fn with_project_at<T: CarriesSnapshot>(
        &self,
        expected_root: &str,
        op: impl FnOnce(&Path, &str) -> AppResult<T>,
    ) -> AppResult<T> {
        self.run(Some(expected_root), op)
    }

    fn run<T: CarriesSnapshot>(
        &self,
        expected_root: Option<&str>,
        op: impl FnOnce(&Path, &str) -> AppResult<T>,
    ) -> AppResult<T> {
        let mut inner = self.lock();
        let project = inner.project.as_mut().ok_or_else(AppError::no_project)?;
        if let Some(expected) = expected_root {
            check_root(&project.root, expected)?;
        }
        let mut out = op(&project.root, &now_rfc3339())?;
        if let Some(snapshot) = out.snapshot_mut() {
            snapshot.revision = self.next_revision();
            project.last_sent = Some(snapshot.clone());
        }
        Ok(out)
    }

    /// ノードのフォルダを、全体を読み直さずに引く（最後に送ったスナップショット → `nodes/` の名前）。
    /// 戻り値は (ルート, フォルダ名)。読むだけの処理に使い、ロックは返す前に放す。
    pub fn node_dir(&self, node_id: &str) -> AppResult<(PathBuf, String)> {
        let inner = self.lock();
        let project = inner.project.as_ref().ok_or_else(AppError::no_project)?;
        let known = project
            .last_sent
            .as_ref()
            .and_then(|s| s.node(node_id))
            .map(|n| n.dir_name.as_str());
        let dir = ops::resolve_node_dir(&project.root, node_id, known)?;
        Ok((project.root.clone(), dir))
    }

    pub fn root(&self) -> Option<PathBuf> {
        self.lock().project.as_ref().map(|p| p.root.clone())
    }
}

/// フロントが宛てたプロジェクトと、開いているプロジェクトが同じか。
pub fn check_root(open_root: &Path, expected: &str) -> AppResult<()> {
    if open_root.to_string_lossy() == expected {
        Ok(())
    } else {
        Err(AppError::project_changed())
    }
}

/// コマンドの戻り値のうち、スナップショットを含むもの。
pub trait CarriesSnapshot {
    fn snapshot_mut(&mut self) -> Option<&mut ProjectSnapshot>;
}

impl CarriesSnapshot for ProjectSnapshot {
    fn snapshot_mut(&mut self) -> Option<&mut ProjectSnapshot> {
        Some(self)
    }
}

impl CarriesSnapshot for CreateNodeResult {
    fn snapshot_mut(&mut self) -> Option<&mut ProjectSnapshot> {
        Some(&mut self.snapshot)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;

    #[test]
    fn writes_to_another_project_are_refused() {
        let open = Path::new("/projects/a");
        assert!(check_root(open, "/projects/a").is_ok());
        let err = check_root(open, "/projects/b").unwrap_err();
        assert_eq!(err.code, ErrorCode::ProjectChanged);
        assert_eq!(
            err.message,
            "別のプロジェクトに切り替わったため保存しませんでした"
        );
    }

    #[test]
    fn revisions_increase_monotonically() {
        let state = AppState::default();
        let a = state.next_revision();
        let b = state.next_revision();
        assert!(a >= 1 && b > a);
    }
}
