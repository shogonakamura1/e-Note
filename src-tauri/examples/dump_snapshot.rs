//! アプリがプロジェクトを開いたときと同じ処理（スキャン + reconcile）をして、
//! スナップショット JSON を標準出力に出す。reconcile による node.md の書き換えも実際に起きるので、
//! サンプルそのものではなくコピーに対して使うこと。
//!
//! `cargo run --example dump_snapshot -- <プロジェクトフォルダ>`

use e_note_lib::reconcile::{load_project, now_rfc3339};
use std::path::PathBuf;
use std::process::ExitCode;

fn main() -> ExitCode {
    let Some(arg) = std::env::args().nth(1) else {
        eprintln!("使い方: cargo run --example dump_snapshot -- <プロジェクトフォルダ>");
        return ExitCode::from(2);
    };
    let root = match std::fs::canonicalize(PathBuf::from(&arg)) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("{arg} を開けません: {e}");
            return ExitCode::FAILURE;
        }
    };
    let snapshot = match load_project(&root, &now_rfc3339()) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("{} ({:?})", e.message, e.code);
            return ExitCode::FAILURE;
        }
    };
    match serde_json::to_string_pretty(&snapshot) {
        Ok(json) => {
            println!("{json}");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("JSON にできません: {e}");
            ExitCode::FAILURE
        }
    }
}
