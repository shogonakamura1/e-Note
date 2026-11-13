//! 統合テストの共通部品。サンプルは書き換えず、一時フォルダへコピーして使う。
#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};

pub const NOW: &str = "2026-11-13T12:34:56+09:00";
pub const LATER: &str = "2026-11-14T09:00:00+09:00";

pub fn sample_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("samples")
        .join("llm-prompt-study")
}

fn copy_dir(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_dir(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), &target).unwrap();
        }
    }
}

/// サンプルのコピー。戻り値の TempDir が drop されると消える。
pub fn sample_copy() -> (tempfile::TempDir, PathBuf) {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("llm-prompt-study");
    copy_dir(&sample_dir(), &root);
    (tmp, root)
}

/// フォルダ以下の全ファイル（相対パス → 中身）。
pub fn read_tree(root: &Path) -> Vec<(String, Vec<u8>)> {
    let mut out = Vec::new();
    collect(root, root, &mut out);
    out.sort();
    out
}

fn collect(root: &Path, dir: &Path, out: &mut Vec<(String, Vec<u8>)>) {
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            collect(root, &path, out);
        } else {
            let rel = path
                .strip_prefix(root)
                .unwrap()
                .to_string_lossy()
                .into_owned();
            out.push((rel, fs::read(&path).unwrap()));
        }
    }
}

pub fn node_md(root: &Path, dir: &str) -> String {
    fs::read_to_string(root.join("nodes").join(dir).join("node.md")).unwrap()
}

pub fn write(root: &Path, rel: &str, content: &str) {
    let path = root.join(rel);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, content).unwrap();
}
