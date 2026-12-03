//! frontmatter の差し替えを検証つきで行う。行単位の差し替え（`frontmatter::set_key`）は
//! 想定外の書式（0 桁目で改行したクォート文字列、`status : done`、字下げされた frontmatter など）で
//! YAML を壊しうるので、差し替えるたびに読み直して確かめ、1 つでも外れたら書かない。

use crate::frontmatter::{self, FmValue};
use serde_norway::{Mapping, Value as Yaml};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EditError {
    /// 失敗したキー（frontmatter 自体が読めないときは None）。
    pub key: Option<String>,
    pub reason: String,
}

impl EditError {
    fn new(key: Option<&str>, reason: impl Into<String>) -> Self {
        Self {
            key: key.map(str::to_string),
            reason: reason.into(),
        }
    }

    /// 画面にそのまま出せる説明。
    pub fn message(&self) -> String {
        let at = self
            .key
            .as_deref()
            .map(|k| format!("キー {k}："))
            .unwrap_or_default();
        format!(
            "node.md の frontmatter の書式が想定外のため書き換えませんでした（{at}{}）。手で整えてください。",
            self.reason
        )
    }
}

/// `updates` を順に当てた新しいテキスト。各差し替えのあとで次を確かめる。
/// ①frontmatter が読める ②対象キーが意図した値 ③他のトップレベルキーと本文が変わっていない。
pub fn apply_verified(text: &str, updates: &[(&str, FmValue)]) -> Result<String, EditError> {
    updates
        .iter()
        .try_fold(text.to_string(), |acc, (key, value)| {
            apply_one(&acc, key, value)
        })
}

fn apply_one(text: &str, key: &str, value: &FmValue) -> Result<String, EditError> {
    let (old_yaml, old_body) = frontmatter::split(text)
        .ok_or_else(|| EditError::new(None, "先頭の --- で囲んだ部分が見つかりません"))?;
    let old_map = parse_map(&old_yaml).map_err(|e| EditError::new(None, e))?;
    let expected = expected_value(key, value, &old_map)?;
    let new_text = frontmatter::set_key(text, key, value)
        .ok_or_else(|| EditError::new(Some(key), "差し替える場所が見つかりません"))?;
    let (new_yaml, new_body) = frontmatter::split(&new_text)
        .ok_or_else(|| EditError::new(Some(key), "差し替えると --- の囲みが壊れます"))?;
    if text[old_body..] != new_text[new_body..] {
        return Err(EditError::new(
            Some(key),
            "差し替えると本文が変わってしまいます",
        ));
    }
    let new_map = parse_map(&new_yaml).map_err(|e| {
        EditError::new(
            Some(key),
            format!("差し替えると YAML として読めません（{e}）"),
        )
    })?;
    frontmatter::parse_meta(&new_yaml, "0000", "node")
        .map_err(|e| EditError::new(Some(key), format!("差し替えると読めません（{e}）")))?;
    if new_map.get(key) != expected.as_ref() {
        return Err(EditError::new(
            Some(key),
            "差し替えた値を読み戻すと意図した値になりません",
        ));
    }
    check_others_unchanged(key, &old_map, &new_map)?;
    Ok(new_text)
}

fn parse_map(yaml: &str) -> Result<Mapping, String> {
    match serde_norway::from_str::<Yaml>(yaml) {
        Ok(Yaml::Mapping(m)) => Ok(m),
        Ok(Yaml::Null) => Ok(Mapping::new()),
        Ok(_) => Err("キーと値の組（マッピング）になっていません".to_string()),
        Err(e) => Err(e.to_string()),
    }
}

/// 書いたあとに読み戻したとき `key` が持つべき値（取り除くなら None）。
fn expected_value(key: &str, value: &FmValue, old: &Mapping) -> Result<Option<Yaml>, EditError> {
    let parse_entry = |doc: String| -> Result<Yaml, EditError> {
        parse_map(&doc)
            .ok()
            .and_then(|m| m.get(key).cloned())
            .ok_or_else(|| EditError::new(Some(key), "書き込む値を組み立てられません"))
    };
    match value {
        FmValue::Remove => Ok(None),
        FmValue::Inline(v) => parse_entry(format!("{key}: {v}\n")).map(Some),
        FmValue::Block(lines) => parse_entry(format!("{key}:\n{}\n", lines.join("\n"))).map(Some),
        FmValue::Append { line, .. } => {
            let Some(Yaml::Mapping(current)) = old.get(key) else {
                return Err(EditError::new(
                    Some(key),
                    "追記先がキーと値の組になっていません",
                ));
            };
            let addition = parse_map(&format!("{line}\n"))
                .map_err(|e| EditError::new(Some(key), format!("追記する行が読めません（{e}）")))?;
            let mut merged = current.clone();
            addition.into_iter().for_each(|(k, v)| {
                merged.insert(k, v);
            });
            Ok(Some(Yaml::Mapping(merged)))
        }
    }
}

fn check_others_unchanged(key: &str, old: &Mapping, new: &Mapping) -> Result<(), EditError> {
    let is_target = |k: &Yaml| k.as_str() == Some(key);
    let changed = old
        .iter()
        .filter(|(k, _)| !is_target(k))
        .find(|(k, v)| new.get(*k) != Some(*v))
        .map(|(k, _)| k);
    let added = new
        .iter()
        .filter(|(k, _)| !is_target(k))
        .find(|(k, _)| !old.contains_key(*k))
        .map(|(k, _)| k);
    match changed.or(added) {
        None => Ok(()),
        Some(k) => Err(EditError::new(
            Some(key),
            format!(
                "差し替えると別のキー {} の値まで変わってしまいます",
                crate::yaml_value::key_to_string(k)
            ),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frontmatter::{plain_value, string_value};

    const BODY: &str = "---\n\n## 問い\n";

    fn doc(frontmatter: &str) -> String {
        format!("---\n{frontmatter}{BODY}")
    }

    fn assert_refused(text: &str, key: &str, value: FmValue) {
        let err = apply_verified(text, &[(key, value)]).unwrap_err();
        assert_eq!(err.key.as_deref(), Some(key), "{err:?}");
        assert!(err.message().contains("手で整えてください"));
    }

    #[test]
    fn plain_rewrite_passes_verification() {
        let text = doc("id: \"0001\"\nstatus: done   # c\n");
        let out = apply_verified(&text, &[("status", plain_value("reviewed"))]).unwrap();
        assert_eq!(out, doc("id: \"0001\"\nstatus: reviewed # c\n"));
    }

    #[test]
    fn refuses_quoted_string_continued_at_column0() {
        let text = doc("id: \"0001\"\nrationale: \"長い説明\n続き\"\nstatus: done\n");
        assert_refused(&text, "rationale", string_value(Some("短く")));
    }

    #[test]
    fn refuses_space_before_colon() {
        let text = doc("id: \"0001\"\nstatus : done\n");
        assert_refused(&text, "status", plain_value("reviewed"));
    }

    #[test]
    fn refuses_quoted_key_name() {
        let text = doc("id: \"0001\"\n\"status\": done\n");
        assert_refused(&text, "status", plain_value("reviewed"));
    }

    #[test]
    fn refuses_indented_frontmatter() {
        let text = doc("  id: \"0001\"\n  status: done\n");
        assert_refused(&text, "status", plain_value("reviewed"));
    }

    #[test]
    fn refuses_skip_block_split_by_column0_comment() {
        let text = doc(
            "id: \"0001\"\nskip:\n  reason: r\n# メモ\n  trigger: { type: next_child }\n  created_at: x\n",
        );
        assert_refused(&text, "skip", plain_value("null"));
    }

    #[test]
    fn remove_is_verified_and_keeps_other_keys() {
        let text = doc("id: \"0001\"\nhidden: [question]\nstatus: done\n");
        let out = apply_verified(&text, &[("hidden", FmValue::Remove)]).unwrap();
        assert_eq!(out, doc("id: \"0001\"\nstatus: done\n"));
        // 0 桁目で続くクォート文字列の途中で切れるなら書かない
        let broken = doc("id: \"0001\"\nhidden: [\"a\n b\"]\nstatus: done\n");
        assert!(apply_verified(&broken, &[("hidden", FmValue::Remove)]).is_ok());
        let split = doc("id: \"0001\"\nrows: \"a\nb\"\nstatus: done\n");
        assert_refused(&split, "rows", FmValue::Remove);
    }

    #[test]
    fn append_keeps_unknown_keys_and_comments() {
        let text = doc(
            "id: \"0001\"\nskip:\n  reason: r   # 理由\n  trigger: { type: next_child }\n  created_at: x\n  note: 規約外\nstatus: done\n",
        );
        let value = FmValue::Append {
            line: "resolved_at: y".into(),
            fallback: vec![],
        };
        let out = apply_verified(&text, &[("skip", value)]).unwrap();
        assert_eq!(
            out,
            text.replace("  note: 規約外\n", "  note: 規約外\n  resolved_at: y\n")
        );
    }
}
