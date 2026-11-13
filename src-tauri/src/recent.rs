//! 最近開いたプロジェクト（アプリ設定フォルダの `recent.json`）。最大 10 件、新しい順。

use crate::error::{AppError, AppResult};
use crate::fsutil::atomic_write;
use crate::model::RecentProject;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

const MAX_RECENT: usize = 10;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    path: String,
    name: String,
    opened_at: String,
}

/// 読めない recent.json は空として扱う（次に開いたときに書き直される）。理由は標準エラーに残す。
fn load(file: &Path) -> Vec<Entry> {
    let text = match fs::read_to_string(file) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Vec::new(),
        Err(e) => {
            eprintln!("[e-note] {} を読めません: {e}", file.display());
            return Vec::new();
        }
    };
    serde_json::from_str(&text).unwrap_or_else(|e| {
        eprintln!(
            "[e-note] {} が壊れているので空として扱います: {e}",
            file.display()
        );
        Vec::new()
    })
}

fn save(file: &Path, entries: &[Entry]) -> AppResult<()> {
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|e| AppError::io("作成", dir, e))?;
    }
    let json = serde_json::to_string_pretty(entries).map_err(|e| AppError::io("保存", file, e))?;
    atomic_write(file, json.as_bytes())
}

fn to_public(entries: Vec<Entry>) -> Vec<RecentProject> {
    entries
        .into_iter()
        .map(|e| RecentProject {
            exists: Path::new(&e.path).is_dir(),
            path: e.path,
            name: e.name,
            opened_at: e.opened_at,
        })
        .collect()
}

pub fn list(file: &Path) -> Vec<RecentProject> {
    to_public(load(file))
}

/// 先頭に記録する（同じパスは前のものを消す）。
pub fn record(file: &Path, project: &Path, now: &str) -> AppResult<()> {
    let path = project.to_string_lossy().into_owned();
    let name = project
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.clone());
    let entries: Vec<Entry> = std::iter::once(Entry {
        path: path.clone(),
        name,
        opened_at: now.to_string(),
    })
    .chain(load(file).into_iter().filter(|e| e.path != path))
    .take(MAX_RECENT)
    .collect();
    save(file, &entries)
}

pub fn forget(file: &Path, project: &str) -> AppResult<Vec<RecentProject>> {
    let entries: Vec<Entry> = load(file)
        .into_iter()
        .filter(|e| e.path != project)
        .collect();
    save(file, &entries)?;
    Ok(to_public(entries))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_newest_first_without_duplicates_and_caps_at_ten() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("cfg").join("recent.json");
        for i in 0..12 {
            record(&file, &dir.path().join(format!("p{i}")), &format!("t{i}")).unwrap();
        }
        record(&file, &dir.path().join("p5"), "t-last").unwrap();
        let list = list(&file);
        assert_eq!(list.len(), 10);
        assert_eq!(list[0].name, "p5");
        assert_eq!(list[1].name, "p11");
        assert_eq!(list.iter().filter(|r| r.name == "p5").count(), 1);
        assert!(!list[0].exists);
    }

    #[test]
    fn forget_removes_entry_and_broken_file_reads_as_empty() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("recent.json");
        record(&file, dir.path(), "t").unwrap();
        let path = dir.path().to_string_lossy().into_owned();
        assert!(list(&file)[0].exists);
        assert!(forget(&file, &path).unwrap().is_empty());
        fs::write(&file, "{broken").unwrap();
        assert!(list(&file).is_empty());
    }
}
