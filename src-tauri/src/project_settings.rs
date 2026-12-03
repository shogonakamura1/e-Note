//! アプリの設定（機械ごと）。パスは機械ごとに違うので、プロジェクトのファイルには書かない。
//! アプリ設定フォルダ（recent.json と同じ場所）の `project-settings.json` に、プロジェクトのパスごとに保存する。

use crate::error::{AppError, AppResult};
use crate::fsutil::atomic_write;
use crate::model::ProjectSettings;
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

pub const FILE_NAME: &str = "project-settings.json";

type Store = BTreeMap<String, ProjectSettings>;

/// 読めないファイルは空として扱う（次に保存したときに書き直される）。理由は標準エラーに残す。
fn load(file: &Path) -> Store {
    let text = match fs::read_to_string(file) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Store::new(),
        Err(e) => {
            eprintln!("[e-note] {} を読めません: {e}", file.display());
            return Store::new();
        }
    };
    serde_json::from_str(&text).unwrap_or_else(|e| {
        eprintln!(
            "[e-note] {} が壊れているので空として扱います: {e}",
            file.display()
        );
        Store::new()
    })
}

fn save(file: &Path, store: &Store) -> AppResult<()> {
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|e| AppError::io("作成", dir, e))?;
    }
    let json = serde_json::to_string_pretty(store).map_err(|e| AppError::io("保存", file, e))?;
    atomic_write(file, json.as_bytes())
}

pub fn get(file: &Path, project: &str) -> ProjectSettings {
    load(file).remove(project).unwrap_or_default()
}

/// 実験コードのフォルダを設定する（None で外す）。設定が空になったプロジェクトは記録から消す。
pub fn set_code_dir(
    file: &Path,
    project: &str,
    code_dir: Option<&str>,
) -> AppResult<ProjectSettings> {
    let mut store = load(file);
    let settings = ProjectSettings {
        code_dir: code_dir.map(str::to_string),
    };
    if settings == ProjectSettings::default() {
        store.remove(project);
    } else {
        store.insert(project.to_string(), settings.clone());
    }
    save(file, &store)?;
    Ok(settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_dir_is_stored_per_project() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("cfg").join(FILE_NAME);
        assert_eq!(get(&file, "/p/a"), ProjectSettings::default());
        let set = set_code_dir(&file, "/p/a", Some("/code/a")).unwrap();
        assert_eq!(set.code_dir.as_deref(), Some("/code/a"));
        set_code_dir(&file, "/p/b", Some("/code/b")).unwrap();
        assert_eq!(get(&file, "/p/a").code_dir.as_deref(), Some("/code/a"));
        assert_eq!(get(&file, "/p/b").code_dir.as_deref(), Some("/code/b"));
        let text = fs::read_to_string(&file).unwrap();
        assert!(text.contains("\"codeDir\": \"/code/a\""), "{text}");
    }

    #[test]
    fn clearing_removes_the_entry_and_broken_files_read_as_empty() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(FILE_NAME);
        set_code_dir(&file, "/p/a", Some("/code/a")).unwrap();
        assert_eq!(
            set_code_dir(&file, "/p/a", None).unwrap(),
            ProjectSettings::default()
        );
        assert_eq!(fs::read_to_string(&file).unwrap(), "{}");
        fs::write(&file, "{broken").unwrap();
        assert_eq!(get(&file, "/p/a"), ProjectSettings::default());
        // 壊れていても、次の保存で書き直す
        set_code_dir(&file, "/p/a", Some("/code/a")).unwrap();
        assert_eq!(get(&file, "/p/a").code_dir.as_deref(), Some("/code/a"));
    }
}
