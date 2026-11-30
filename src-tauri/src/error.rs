//! コマンドが返すエラー。フロントには `{ code, message }` として届く（`src/lib/types.ts` の `BackendError`）。
//! message は画面にそのまま出す日本語。何が起きたかと直し方を書く。

use serde::Serialize;
use std::fmt::Display;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    NoProject,
    NotFound,
    InvalidInput,
    GateRequired,
    PredictionLocked,
    AlreadyExists,
    Parse,
    Io,
    ProjectChanged,
    /// Claude がすでに動いている（同時に 1 つだけ）。
    Busy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, thiserror::Error)]
#[error("{message}")]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
}

pub type AppResult<T> = Result<T, AppError>;

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn no_project() -> Self {
        Self::new(
            ErrorCode::NoProject,
            "プロジェクトが開かれていません。フォルダを開いてください。",
        )
    }

    pub fn project_changed() -> Self {
        Self::new(
            ErrorCode::ProjectChanged,
            "別のプロジェクトに切り替わったため保存しませんでした",
        )
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::NotFound, message)
    }

    pub fn node_not_found(node_id: &str) -> Self {
        Self::not_found(format!(
            "ノード {node_id} が見つかりません。フォルダが移動・削除されていないか確認してください。"
        ))
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidInput, message)
    }

    pub fn parse(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Parse, message)
    }

    /// I/O の失敗。どのファイルで何をしようとしたかを添える。
    pub fn io(action: &str, path: &Path, err: impl Display) -> Self {
        Self::new(
            ErrorCode::Io,
            format!("{}を{action}できませんでした（{err}）", path.display()),
        )
    }
}
