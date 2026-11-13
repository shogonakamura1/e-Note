//! 原子的な書き込みと、名前・パスの検証。

use crate::error::{AppError, AppResult, ErrorCode};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// プロジェクト内のファイルを原子的に書く。シンボリックリンクはリンクを保ったままリンク先に書くが、
/// リンク先（または親フォルダの実体）がプロジェクトの外なら書かない。
pub fn atomic_write_in(root: &Path, path: &Path, bytes: &[u8]) -> AppResult<()> {
    let target = resolve_inside(root, path)?;
    write_atomically(&target, bytes)
}

/// いまの中身が `expected` のときだけ書く（外部エディタの保存を上書きしないため）。書いたら true。
pub fn write_if_unchanged(root: &Path, path: &Path, expected: &str, new: &str) -> AppResult<bool> {
    let current = fs::read_to_string(path).map_err(|e| AppError::io("読み込み", path, e))?;
    if current != expected {
        return Ok(false);
    }
    atomic_write_in(root, path, new.as_bytes())?;
    Ok(true)
}

/// プロジェクトの外（人間が保存ダイアログで選んだ場所・設定フォルダ）に原子的に書く。
/// シンボリックリンクはリンク先に書く。
pub fn atomic_write(path: &Path, bytes: &[u8]) -> AppResult<()> {
    let target = if is_symlink(path) {
        fs::canonicalize(path).map_err(|e| AppError::io("リンク先を確認", path, e))?
    } else {
        path.to_path_buf()
    };
    write_atomically(&target, bytes)
}

fn is_symlink(path: &Path) -> bool {
    fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink())
}

fn resolve_inside(root: &Path, path: &Path) -> AppResult<PathBuf> {
    let real_root = fs::canonicalize(root).map_err(|e| AppError::io("確認", root, e))?;
    let target = if is_symlink(path) {
        fs::canonicalize(path).map_err(|e| AppError::io("リンク先を確認", path, e))?
    } else {
        let (dir, name) = split_file_name(path)?;
        fs::canonicalize(dir)
            .map_err(|e| AppError::io("確認", dir, e))?
            .join(name)
    };
    if !target.starts_with(&real_root) {
        return Err(AppError::new(
            ErrorCode::Io,
            format!(
                "{} のリンク先がプロジェクトの外にあるため保存しません。",
                path.display()
            ),
        ));
    }
    Ok(target)
}

fn split_file_name(path: &Path) -> AppResult<(&Path, &str)> {
    let dir = path
        .parent()
        .ok_or_else(|| AppError::invalid(format!("{} の親フォルダがありません", path.display())))?;
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| AppError::invalid(format!("{} は不正なファイル名です", path.display())))?;
    Ok((dir, name))
}

/// 同じフォルダに一時ファイル（隠しファイル、`create_new`）を書いてから rename する。
/// 既存ファイルの権限を保ち、読み取り専用のファイルは上書きしない。
fn write_atomically(path: &Path, bytes: &[u8]) -> AppResult<()> {
    let permissions = match fs::metadata(path) {
        Ok(m) if m.permissions().readonly() => {
            return Err(AppError::new(
                ErrorCode::Io,
                format!("{} は読み取り専用のため保存しません。", path.display()),
            ));
        }
        Ok(m) => Some(m.permissions()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(AppError::io("確認", path, e)),
    };
    let (dir, file_name) = split_file_name(path)?;
    let tmp = dir.join(format!(
        ".{file_name}.tmp-{}-{}",
        std::process::id(),
        TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
    ));
    let result = write_new_synced(&tmp, bytes, permissions)
        .and_then(|()| fs::rename(&tmp, path).map_err(|e| AppError::io("保存", path, e)));
    if result.is_err() {
        // 一時ファイルの後始末。本来のエラーを優先して返すため、ここの失敗は無視してよい。
        let _ = fs::remove_file(&tmp);
    }
    result
}

/// 新しいファイルを作って書き、ディスクに同期する（既にあれば失敗する）。
pub fn write_new_synced(
    path: &Path,
    bytes: &[u8],
    permissions: Option<fs::Permissions>,
) -> AppResult<()> {
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| AppError::io("作成", path, e))?;
    file.write_all(bytes)
        .map_err(|e| AppError::io("書き込み", path, e))?;
    if let Some(p) = permissions {
        file.set_permissions(p)
            .map_err(|e| AppError::io("権限の設定", path, e))?;
    }
    file.sync_all()
        .map_err(|e| AppError::io("書き込み", path, e))
}

/// スラッグ：`^[a-z0-9][a-z0-9-]{0,39}$`
pub fn is_valid_slug(slug: &str) -> bool {
    let bytes = slug.as_bytes();
    let lower_digit = |b: &u8| b.is_ascii_lowercase() || b.is_ascii_digit();
    !bytes.is_empty()
        && bytes.len() <= 40
        && lower_digit(&bytes[0])
        && bytes[1..].iter().all(|b| lower_digit(b) || *b == b'-')
}

/// ノードフォルダ名：`^\d{4}-[a-z0-9][a-z0-9-]*$`。正しければ (番号4桁, スラッグ)。
pub fn parse_node_dir_name(name: &str) -> Option<(&str, &str)> {
    let (num, slug) = (name.get(..4)?, name.get(4..)?);
    let slug = slug.strip_prefix('-')?;
    let slug_ok = slug
        .as_bytes()
        .first()
        .is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        && slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    (num.bytes().all(|b| b.is_ascii_digit()) && slug_ok).then_some((num, slug))
}

/// フォルダ名の先頭 4 桁（数字なら）。
pub fn leading_number(name: &str) -> Option<u32> {
    let head = name.get(..4)?;
    if head.bytes().all(|b| b.is_ascii_digit()) {
        head.parse().ok()
    } else {
        None
    }
}

/// フロントから受け取る単一のファイル名を検証する（区切り文字・親参照・隠しファイルを許さない）。
pub fn is_plain_file_name(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && !name.contains(['/', '\\', '\0'])
        && matches!(
            Path::new(name).components().collect::<Vec<_>>().as_slice(),
            [Component::Normal(_)]
        )
}

pub fn is_hidden_name(name: &str) -> bool {
    name.starts_with('.')
}

/// ルートからの相対パス（`/` 区切り）。ルートの外なら絶対パスのまま。
pub fn rel_path(root: &Path, path: &Path) -> String {
    let rel = path.strip_prefix(root).unwrap_or(path);
    rel.components()
        .map(|c| c.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

/// 自然順の比較（`seed2` < `seed10`）。
pub fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let (ka, kb) = (natural_key(a), natural_key(b));
    ka.cmp(&kb).then_with(|| a.cmp(b))
}

#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Chunk {
    Num(u128, usize),
    Text(String),
}

fn natural_key(s: &str) -> Vec<Chunk> {
    let mut chunks = Vec::new();
    let mut chars = s.chars().peekable();
    while let Some(&c) = chars.peek() {
        let is_digit = c.is_ascii_digit();
        let mut buf = String::new();
        while let Some(&c2) = chars.peek() {
            if c2.is_ascii_digit() != is_digit {
                break;
            }
            buf.push(c2);
            chars.next();
        }
        chunks.push(if is_digit {
            Chunk::Num(buf.parse().unwrap_or(u128::MAX), buf.len())
        } else {
            Chunk::Text(buf)
        });
    }
    chunks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slug_validation_follows_pattern() {
        assert!(is_valid_slug("list-format"));
        assert!(is_valid_slug("0"));
        assert!(!is_valid_slug("-x"));
        assert!(!is_valid_slug("Upper"));
        assert!(!is_valid_slug(""));
        assert!(!is_valid_slug(&"a".repeat(41)));
        assert!(is_valid_slug(&"a".repeat(40)));
    }

    #[test]
    fn node_dir_name_parses_number_and_slug() {
        assert_eq!(
            parse_node_dir_name("0002-list-format"),
            Some(("0002", "list-format"))
        );
        assert_eq!(parse_node_dir_name("002-x"), None);
        assert_eq!(parse_node_dir_name("0002_x"), None);
        assert_eq!(parse_node_dir_name("0002-"), None);
        assert_eq!(parse_node_dir_name("0002-Bad"), None);
        assert_eq!(parse_node_dir_name("ああああ-x"), None);
    }

    #[test]
    fn plain_file_name_rejects_paths() {
        assert!(is_plain_file_name("a.png"));
        assert!(!is_plain_file_name("../a.png"));
        assert!(!is_plain_file_name("x/a.png"));
        assert!(!is_plain_file_name(".."));
        assert!(!is_plain_file_name(".hidden.png"));
        assert!(!is_plain_file_name(""));
    }

    #[test]
    fn natural_order_sorts_numbers_by_value() {
        let mut v = vec!["seed10", "seed2", "seed1", "a"];
        v.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(v, vec!["a", "seed1", "seed2", "seed10"]);
    }

    #[cfg(unix)]
    #[test]
    fn atomic_write_keeps_permissions_and_refuses_readonly() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("f.txt");
        fs::write(&p, "old").unwrap();
        fs::set_permissions(&p, fs::Permissions::from_mode(0o640)).unwrap();
        atomic_write_in(dir.path(), &p, b"new").unwrap();
        assert_eq!(
            fs::metadata(&p).unwrap().permissions().mode() & 0o777,
            0o640
        );
        fs::set_permissions(&p, fs::Permissions::from_mode(0o444)).unwrap();
        assert!(atomic_write_in(dir.path(), &p, b"x").is_err());
        assert_eq!(fs::read(&p).unwrap(), b"new");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_inside_root_is_kept_and_target_written() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("real.md");
        let link = dir.path().join("link.md");
        fs::write(&real, "old").unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        atomic_write_in(dir.path(), &link, b"new").unwrap();
        assert!(
            fs::symlink_metadata(&link)
                .unwrap()
                .file_type()
                .is_symlink()
        );
        assert_eq!(fs::read(&real).unwrap(), b"new");
    }

    #[cfg(unix)]
    #[test]
    fn symlink_outside_root_is_refused() {
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let real = outside.path().join("real.md");
        fs::write(&real, "old").unwrap();
        let link = root.path().join("link.md");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let err = atomic_write_in(root.path(), &link, b"new").unwrap_err();
        assert!(err.message.contains("プロジェクトの外"));
        assert_eq!(fs::read(&real).unwrap(), b"old");
        // フォルダのリンク経由でも外には書かない
        let dir_link = root.path().join("sub");
        std::os::unix::fs::symlink(outside.path(), &dir_link).unwrap();
        assert!(atomic_write_in(root.path(), &dir_link.join("x.md"), b"x").is_err());
        assert!(!outside.path().join("x.md").exists());
    }

    #[test]
    fn write_if_unchanged_skips_when_file_moved_on() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("f.txt");
        fs::write(&p, "external").unwrap();
        assert!(!write_if_unchanged(dir.path(), &p, "scanned", "mine").unwrap());
        assert_eq!(fs::read_to_string(&p).unwrap(), "external");
        assert!(write_if_unchanged(dir.path(), &p, "external", "mine").unwrap());
        assert_eq!(fs::read_to_string(&p).unwrap(), "mine");
    }

    #[test]
    fn atomic_write_replaces_content_without_leftovers() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("f.txt");
        atomic_write_in(dir.path(), &p, b"one").unwrap();
        atomic_write_in(dir.path(), &p, b"two").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"two");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
