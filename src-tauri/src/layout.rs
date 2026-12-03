//! experiment のページの欄（rows / hidden / kinds）。frontmatter から読むときの補い、画面から来た値の検証、
//! 書き込む値。
//!
//! frontmatter の 3 つのキーは任意で、無ければ既定（全部の欄を既定の順に、隠さない、種類は config / runs）。
//! 書くときは変わったキーの行だけを差し替え、既定に戻ったキーは行ごと取り除く（null は書かない）。
//! 隠して戻す・種類を切り替えて戻すと、node.md は元のバイト列に戻る。

use crate::error::{AppError, AppResult};
use crate::frontmatter::{FmValue, untag};
use crate::model::{ConditionsKind, NodeLayoutInput, NodeMeta, ResultsKind, RowKinds, SectionKey};
use crate::yaml_value::{format_string, quote, scalar_to_string};
use serde_norway::{Mapping, Value as Yaml};

/// 決まった欄のキー（既定の並び）。
pub const DEFAULT_ROWS: [&str; 7] = [
    "rationale",
    "question",
    "prediction",
    "conditions",
    "results",
    "gap",
    "discussion",
];

/// 消せない欄（ブレーキに使う）。
pub const FIXED_ROWS: [&str; 3] = ["prediction", "gap", "discussion"];

const MAX_LABEL_CHARS: usize = 30;

/// 引き継ぐ欄の設定が無い新しい実験の種類（欄は空で、画面の＋から選ぶ）。node.md には明示して書く。
/// `kinds` の無い node.md の既定（config / runs）とは別。
pub const NEW_NODE_KINDS: RowKinds = RowKinds {
    conditions: ConditionsKind::Unset,
    results: ResultsKind::Unset,
};

/// 欄の並び・消した欄・種類。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Layout {
    pub rows: Vec<String>,
    pub hidden: Vec<String>,
    pub kinds: RowKinds,
}

impl Default for Layout {
    fn default() -> Self {
        Self {
            rows: default_rows(),
            hidden: Vec::new(),
            kinds: RowKinds::default(),
        }
    }
}

impl Layout {
    /// 引き継ぐ相手のいない新しい実験：並びは既定、種類は「まだ選んでいない」。
    pub fn for_new_node() -> Self {
        Self {
            kinds: NEW_NODE_KINDS,
            ..Self::default()
        }
    }

    pub fn of(meta: &NodeMeta) -> Self {
        Self {
            rows: meta.rows.clone(),
            hidden: meta.hidden.clone(),
            kinds: meta.kinds,
        }
    }
}

pub fn default_rows() -> Vec<String> {
    DEFAULT_ROWS.iter().map(|s| s.to_string()).collect()
}

pub fn is_builtin(row: &str) -> bool {
    DEFAULT_ROWS.contains(&row)
}

pub fn is_fixed(row: &str) -> bool {
    FIXED_ROWS.contains(&row)
}

/// 足した欄のラベル（rows の順）。
pub fn custom_labels(rows: &[String]) -> Vec<String> {
    rows.iter().filter(|r| !is_builtin(r)).cloned().collect()
}

/// 足した欄のラベルの規則。前後の空白を除いたラベルか、使えない理由。重複は呼ぶ側で見る。
pub fn check_label(label: &str) -> Result<String, &'static str> {
    let l = label.trim();
    let reserved = SectionKey::CORE
        .iter()
        .chain([&SectionKey::Conditions])
        .any(|k| k.label() == l);
    if l.is_empty() {
        Err("空です")
    } else if l.contains(['\n', '\r']) {
        Err("改行は入れられません")
    } else if l.chars().count() > MAX_LABEL_CHARS {
        Err("30 文字以内にしてください")
    } else if l.starts_with('#') {
        Err("# で始められません")
    } else if reserved || is_builtin(l) {
        Err("決まった欄と同じ名前です")
    } else {
        Ok(l.to_string())
    }
}

// ---------------------------------------------------------------------------
// 読み取り（寛容に。直したところは警告）

/// frontmatter の rows / hidden / kinds を読む。無いキーは既定。
pub fn read(map: &Mapping, warnings: &mut Vec<String>) -> Layout {
    let rows = read_rows(map, warnings);
    let hidden = read_hidden(map, &rows, warnings);
    Layout {
        hidden,
        kinds: read_kinds(map, warnings),
        rows,
    }
}

/// キーの値のリスト。無ければ None、リストでなければ警告して None。
fn read_list<'a>(map: &'a Mapping, key: &str, warnings: &mut Vec<String>) -> Option<&'a [Yaml]> {
    match map.get(key).map(untag) {
        None | Some(Yaml::Null) => None,
        Some(Yaml::Sequence(seq)) => Some(seq),
        Some(_) => {
            warnings.push(format!(
                "{key} は欄の名前のリストにしてください。無視します"
            ));
            None
        }
    }
}

fn read_rows(map: &Mapping, warnings: &mut Vec<String>) -> Vec<String> {
    let Some(items) = read_list(map, "rows", warnings) else {
        return default_rows();
    };
    let mut rows: Vec<String> = Vec::new();
    for item in items {
        let Some(raw) = scalar_to_string(untag(item)) else {
            warnings.push("rows に欄の名前でない値があるので捨てます".to_string());
            continue;
        };
        let row = if is_builtin(raw.trim()) {
            raw.trim().to_string()
        } else {
            match check_label(&raw) {
                Ok(l) => l,
                Err(reason) => {
                    warnings.push(format!(
                        "rows の「{raw}」は欄の名前に使えないので捨てます（{reason}）"
                    ));
                    continue;
                }
            }
        };
        if rows.contains(&row) {
            warnings.push(format!("rows の「{row}」が 2 回あるので、2 回目を捨てます"));
            continue;
        }
        rows.push(row);
    }
    for fixed in FIXED_ROWS {
        if !rows.iter().any(|r| r == fixed) {
            warnings.push(format!(
                "rows に {fixed} が無いので補います（消せない欄です）"
            ));
            insert_at_default_position(&mut rows, fixed);
        }
    }
    rows
}

/// 既定の並びで前にある欄のうち、rows にあるいちばん近いものの直後に入れる（無ければ先頭）。
fn insert_at_default_position(rows: &mut Vec<String>, key: &str) {
    let index = DEFAULT_ROWS.iter().position(|k| *k == key).unwrap_or(0);
    let at = DEFAULT_ROWS[..index]
        .iter()
        .rev()
        .find_map(|prev| rows.iter().position(|r| r == prev))
        .map_or(0, |i| i + 1);
    rows.insert(at, key.to_string());
}

fn read_hidden(map: &Mapping, rows: &[String], warnings: &mut Vec<String>) -> Vec<String> {
    let Some(items) = read_list(map, "hidden", warnings) else {
        return Vec::new();
    };
    let mut hidden: Vec<String> = Vec::new();
    for item in items {
        let Some(row) = scalar_to_string(untag(item)).map(|s| s.trim().to_string()) else {
            warnings.push("hidden に欄の名前でない値があるので捨てます".to_string());
            continue;
        };
        if is_fixed(&row) {
            warnings.push(format!("{row} は消せない欄なので、hidden から外します"));
        } else if !rows.contains(&row) {
            warnings.push(format!("hidden の「{row}」は rows に無いので無視します"));
        } else if !hidden.contains(&row) {
            hidden.push(row);
        }
    }
    hidden
}

fn read_kinds(map: &Mapping, warnings: &mut Vec<String>) -> RowKinds {
    let kinds = match map.get("kinds").map(untag) {
        None | Some(Yaml::Null) => return RowKinds::default(),
        Some(Yaml::Mapping(m)) => m,
        Some(_) => {
            warnings.push(
                "kinds は { conditions: text } のように書いてください。無視します".to_string(),
            );
            return RowKinds::default();
        }
    };
    let mut out = RowKinds::default();
    for (k, v) in kinds {
        let key = scalar_to_string(k).unwrap_or_default();
        let value = scalar_to_string(untag(v)).unwrap_or_default();
        match key.as_str() {
            "conditions" => match ConditionsKind::parse(value.trim()) {
                Some(c) => out.conditions = c,
                None => warnings.push(format!(
                    "kinds.conditions「{value}」は none / config / text のどれかです。config として扱います"
                )),
            },
            "results" => match ResultsKind::parse(value.trim()) {
                Some(r) => out.results = r,
                None => warnings.push(format!(
                    "kinds.results「{value}」は none / runs / text のどれかです。runs として扱います"
                )),
            },
            _ => warnings.push(format!("kinds の「{key}」は不明なので無視します")),
        }
    }
    out
}

// ---------------------------------------------------------------------------
// 画面から来た値の検証

pub fn validate(input: &NodeLayoutInput) -> AppResult<Layout> {
    let mut rows: Vec<String> = Vec::new();
    for raw in &input.rows {
        let row = if is_builtin(raw.trim()) {
            raw.trim().to_string()
        } else {
            check_label(raw).map_err(|reason| {
                AppError::invalid(format!(
                    "欄の名前「{}」は使えません（{reason}）。",
                    raw.trim()
                ))
            })?
        };
        if rows.contains(&row) {
            return Err(AppError::invalid(format!("欄「{row}」が 2 回あります。")));
        }
        rows.push(row);
    }
    if FIXED_ROWS.iter().any(|f| !rows.iter().any(|r| r == f)) {
        return Err(AppError::invalid(
            "予測・予測とのズレ・考察の欄は消せません。",
        ));
    }
    let mut hidden: Vec<String> = Vec::new();
    for raw in &input.hidden {
        let row = raw.trim().to_string();
        if is_fixed(&row) {
            return Err(AppError::invalid(
                "予測・予測とのズレ・考察の欄は隠せません。",
            ));
        }
        if !rows.contains(&row) {
            return Err(AppError::invalid(format!(
                "隠す欄「{row}」が並びにありません。"
            )));
        }
        if hidden.contains(&row) {
            return Err(AppError::invalid(format!(
                "隠す欄「{row}」が 2 回あります。"
            )));
        }
        hidden.push(row);
    }
    let kinds = RowKinds {
        conditions: ConditionsKind::parse(&input.kinds.conditions)
            .ok_or_else(|| AppError::invalid("条件の種類は none・config・text のどれかです。"))?,
        results: ResultsKind::parse(&input.kinds.results)
            .ok_or_else(|| AppError::invalid("結果の種類は none・runs・text のどれかです。"))?,
    };
    Ok(Layout {
        rows,
        hidden,
        kinds,
    })
}

// ---------------------------------------------------------------------------
// 書き込む値

/// 変わったキーだけの書き込み。既定に戻ったキーは取り除く。
pub fn updates(before: &Layout, after: &Layout) -> Vec<(&'static str, FmValue)> {
    let mut out = Vec::new();
    if before.rows != after.rows {
        out.push(("rows", rows_value(&after.rows)));
    }
    if before.hidden != after.hidden {
        out.push(("hidden", hidden_value(&after.hidden)));
    }
    if before.kinds != after.kinds {
        out.push(("kinds", kinds_value(after.kinds)));
    }
    out
}

/// 新しい experiment の frontmatter に書くキー（既定と違うものだけ）。
pub fn entries_for_new(layout: &Layout) -> Vec<(&'static str, FmValue)> {
    updates(&Layout::default(), layout)
}

fn rows_value(rows: &[String]) -> FmValue {
    if rows == default_rows() {
        FmValue::Remove
    } else {
        FmValue::Inline(flow_seq(rows))
    }
}

fn hidden_value(hidden: &[String]) -> FmValue {
    if hidden.is_empty() {
        FmValue::Remove
    } else {
        FmValue::Inline(flow_seq(hidden))
    }
}

fn kinds_value(kinds: RowKinds) -> FmValue {
    let mut parts = Vec::new();
    if kinds.conditions != ConditionsKind::default() {
        parts.push(format!("conditions: {}", kinds.conditions.as_str()));
    }
    if kinds.results != ResultsKind::default() {
        parts.push(format!("results: {}", kinds.results.as_str()));
    }
    if parts.is_empty() {
        FmValue::Remove
    } else {
        FmValue::Inline(format!("{{ {} }}", parts.join(", ")))
    }
}

/// `[a, b, "c, d"]`。フロー記法で意味の変わる文字を含む値はダブルクォート。
fn flow_seq(items: &[String]) -> String {
    let items: Vec<String> = items.iter().map(|s| flow_item(s)).collect();
    format!("[{}]", items.join(", "))
}

fn flow_item(s: &str) -> String {
    if s.contains([',', '[', ']', '{', '}', '#', ':', '"', '\'']) {
        quote(s)
    } else {
        format_string(s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read_yaml(yaml: &str) -> (Layout, Vec<String>) {
        let map: Mapping = serde_norway::from_str(yaml).unwrap();
        let mut warnings = Vec::new();
        (read(&map, &mut warnings), warnings)
    }

    fn strings(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn missing_keys_read_as_defaults() {
        let (layout, warnings) = read_yaml("id: \"0001\"\n");
        assert_eq!(layout, Layout::default());
        assert!(warnings.is_empty());
    }

    #[test]
    fn rows_are_repaired_with_warnings() {
        let (layout, warnings) = read_yaml(
            "rows: [question, メモ, question, \"#見出し\", discussion, メモ, 2]\nhidden: [prediction, 無い欄, メモ, メモ]\nkinds: { conditions: text, results: table, other: x }\n",
        );
        // prediction は question の後、gap は prediction の後に補う
        assert_eq!(
            layout.rows,
            strings(&["question", "prediction", "gap", "メモ", "discussion", "2"])
        );
        assert_eq!(layout.hidden, strings(&["メモ"]));
        assert_eq!(layout.kinds.conditions, ConditionsKind::Text);
        assert_eq!(layout.kinds.results, ResultsKind::Runs);
        // 重複 2・不正なラベル 1・補った 2・hidden 2・kinds 2
        assert_eq!(warnings.len(), 9, "{warnings:?}");
    }

    #[test]
    fn fixed_rows_go_first_when_nothing_precedes_them() {
        let (layout, _) = read_yaml("rows: [メモ]\n");
        assert_eq!(
            layout.rows,
            strings(&["prediction", "gap", "discussion", "メモ"])
        );
    }

    #[test]
    fn labels_follow_the_rules() {
        assert_eq!(
            check_label("  使ったプロンプト "),
            Ok("使ったプロンプト".into())
        );
        for bad in [
            "",
            "  ",
            "a\nb",
            "#x",
            "条件",
            "考察",
            "question",
            &"あ".repeat(31),
        ] {
            assert!(check_label(bad).is_err(), "{bad:?}");
        }
        assert!(check_label(&"あ".repeat(30)).is_ok());
    }

    #[test]
    fn values_round_trip_through_yaml() {
        let after = Layout {
            rows: strings(&[
                "rationale",
                "prediction",
                "a, b",
                "[x]",
                "k: v",
                "C# メモ",
                "yes",
                "2",
                "gap",
                "discussion",
            ]),
            hidden: strings(&["a, b", "yes"]),
            kinds: RowKinds {
                conditions: ConditionsKind::Text,
                results: ResultsKind::Text,
            },
        };
        let mut doc = String::new();
        for (key, value) in updates(&Layout::default(), &after) {
            match value {
                FmValue::Inline(v) => doc.push_str(&format!("{key}: {v}\n")),
                other => panic!("{other:?}"),
            }
        }
        let (back, warnings) = read_yaml(&doc);
        assert_eq!(back, after, "{doc}");
        assert!(warnings.is_empty(), "{warnings:?}");
    }

    #[test]
    fn none_is_read_validated_and_written_explicitly() {
        let (layout, warnings) = read_yaml("kinds: { conditions: none, results: none }\n");
        assert_eq!(layout.kinds, NEW_NODE_KINDS);
        assert!(warnings.is_empty(), "{warnings:?}");
        let fresh = Layout::for_new_node();
        assert_eq!(fresh.rows, default_rows());
        assert_eq!(
            entries_for_new(&fresh),
            vec![(
                "kinds",
                FmValue::Inline("{ conditions: none, results: none }".into())
            )]
        );
        let ok = validate(&input(&FIXED_ROWS, &[], "none", "none")).unwrap();
        assert_eq!(ok.kinds, NEW_NODE_KINDS);
        // 既定（config / runs）に戻せば kinds の行は消す
        assert_eq!(
            updates(&fresh, &Layout::default()),
            vec![("kinds", FmValue::Remove)]
        );
    }

    #[test]
    fn defaults_are_removed_not_written() {
        let changed = Layout {
            hidden: strings(&["question"]),
            ..Layout::default()
        };
        assert_eq!(
            updates(&changed, &Layout::default()),
            vec![("hidden", FmValue::Remove)]
        );
        assert!(entries_for_new(&Layout::default()).is_empty());
        assert_eq!(
            entries_for_new(&changed),
            vec![("hidden", FmValue::Inline("[question]".into()))]
        );
    }

    fn input(rows: &[&str], hidden: &[&str], conditions: &str, results: &str) -> NodeLayoutInput {
        NodeLayoutInput {
            rows: strings(rows),
            hidden: strings(hidden),
            kinds: crate::model::RowKindsInput {
                conditions: conditions.into(),
                results: results.into(),
            },
        }
    }

    #[test]
    fn patches_are_validated() {
        let ok = validate(&input(
            &["question", " メモ ", "prediction", "gap", "discussion"],
            &["メモ"],
            "text",
            "runs",
        ))
        .unwrap();
        assert_eq!(ok.rows[1], "メモ");
        assert_eq!(ok.kinds.conditions, ConditionsKind::Text);
        let all = ["prediction", "gap", "discussion"];
        let bad = [
            input(&["prediction", "gap"], &[], "config", "runs"),
            input(
                &["prediction", "gap", "discussion", "gap"],
                &[],
                "config",
                "runs",
            ),
            input(
                &["prediction", "gap", "discussion", "メモ", "メモ"],
                &[],
                "config",
                "runs",
            ),
            input(
                &["prediction", "gap", "discussion", "条件"],
                &[],
                "config",
                "runs",
            ),
            input(&all, &["gap"], "config", "runs"),
            input(&all, &["question"], "config", "runs"),
            input(&all, &[], "yaml", "runs"),
            input(&all, &[], "config", "table"),
        ];
        for b in &bad {
            assert!(validate(b).is_err(), "{b:?}");
        }
    }
}
