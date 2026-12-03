//! node.md の frontmatter。読み取りは寛容に、書き込みはトップレベルキー単位の行差し替え。
//! 変更していない行は 1 バイトも変えない。

use crate::layout::{self, Layout};
use crate::model::{IssueCloseReason, NodeMeta, NodeStatus, NodeType, SkipInfo, SkipTriggerType};
use crate::yaml_value::{format_id, format_opt_string, format_string, scalar_to_string};
use serde_norway::{Mapping, Value as Yaml};

/// frontmatter の位置（行番号。`lines` は改行込みで分割したもの）。
struct Located<'a> {
    lines: Vec<&'a str>,
    /// 閉じの `---` の行番号。frontmatter の中身は 1..close。
    close: usize,
}

fn locate(text: &str) -> Option<Located<'_>> {
    let lines: Vec<&str> = text.split_inclusive('\n').collect();
    let first = lines.first()?.trim_start_matches('\u{feff}');
    if trim_eol(first).trim_end() != "---" {
        return None;
    }
    let close = lines
        .iter()
        .enumerate()
        .skip(1)
        .find(|(_, l)| trim_eol(l).trim_end() == "---")?
        .0;
    Some(Located { lines, close })
}

fn trim_eol(line: &str) -> &str {
    line.trim_end_matches(['\n', '\r'])
}

/// 文書の改行コード（最初の行に合わせる）。
pub fn line_ending(text: &str) -> &'static str {
    match text.find('\n') {
        Some(i) if i > 0 && text.as_bytes()[i - 1] == b'\r' => "\r\n",
        _ => "\n",
    }
}

/// frontmatter と本文に分ける。(YAML テキスト, 本文の開始バイト位置)。
pub fn split(text: &str) -> Option<(String, usize)> {
    let loc = locate(text)?;
    let yaml: String = loc.lines[1..loc.close].concat();
    let body_start: usize = loc.lines[..=loc.close].iter().map(|l| l.len()).sum();
    Some((yaml, body_start))
}

/// 書き込む値。
/// - `Inline`：`key: <値>` の 1 行
/// - `Block`：`key:` の下に続く行（インデント込み）
/// - `Append`：ブロックで書かれたマッピングの末尾に `line`（インデントなしの `子キー: 値`）を 1 行足す。
///   既存の行（規約に無いキーや行末コメント）は触らない。ブロックで書かれていなければ `fallback` で丸ごと書く
/// - `Remove`：キーの範囲を取り除く（無ければ何もしない）。既定値に戻った任意のキー（rows など）に使う
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FmValue {
    Inline(String),
    Block(Vec<String>),
    Append { line: String, fallback: Vec<String> },
    Remove,
}

/// トップレベルキー `key` の行を差し替える。キーが無ければ frontmatter の末尾に足す。
/// frontmatter が無ければ None。書いた結果が YAML として正しいかは見ない（`fm_edit` が検証する）。
pub fn set_key(text: &str, key: &str, value: &FmValue) -> Option<String> {
    let loc = locate(text)?;
    let eol = line_ending(text);
    let found = (1..loc.close).find(|&i| is_key_line(loc.lines[i], key));
    let (start, end) = match found {
        Some(i) => (i, range_end(&loc.lines, i, loc.close)),
        None => (loc.close, loc.close),
    };
    if *value == FmValue::Remove {
        return Some(splice(&loc.lines, start, end, ""));
    }
    if let FmValue::Append { line, fallback } = value {
        return Some(match found {
            Some(i) if end > i + 1 => insert_line(
                &loc.lines,
                end,
                &child_indent(&loc.lines[i + 1..end]),
                line,
                eol,
            ),
            _ => splice(
                &loc.lines,
                start,
                end,
                &render(key, &FmValue::Block(fallback.clone()), None, eol),
            ),
        });
    }
    let comment = match (found, value) {
        (Some(i), FmValue::Inline(_)) if end == i + 1 => trailing_comment(loc.lines[i], key),
        _ => None,
    };
    let new_lines = render(key, value, comment.as_ref(), eol);
    Some(splice(&loc.lines, start, end, &new_lines))
}

/// `lines[start..end]` を `replacement` に置き換えた文書。
fn splice(lines: &[&str], start: usize, end: usize, replacement: &str) -> String {
    let mut out = String::new();
    lines[..start].iter().for_each(|l| out.push_str(l));
    out.push_str(replacement);
    lines[end..].iter().for_each(|l| out.push_str(l));
    out
}

fn insert_line(lines: &[&str], at: usize, indent: &str, line: &str, eol: &str) -> String {
    splice(lines, at, at, &format!("{indent}{line}{eol}"))
}

/// ブロックの子の行のインデント（最初の空でない行の先頭の空白）。
fn child_indent(block: &[&str]) -> String {
    block
        .iter()
        .map(|l| trim_eol(l))
        .find(|l| !l.trim().is_empty())
        .map(|l| l[..l.len() - l.trim_start().len()].to_string())
        .unwrap_or_else(|| "  ".to_string())
}

/// 複数のキーを順に差し替える。
pub fn set_keys(text: &str, updates: &[(&str, FmValue)]) -> Option<String> {
    updates
        .iter()
        .try_fold(text.to_string(), |acc, (k, v)| set_key(&acc, k, v))
}

fn is_key_line(line: &str, key: &str) -> bool {
    line.strip_prefix(key)
        .and_then(|rest| rest.strip_prefix(':'))
        .is_some_and(|rest| rest.is_empty() || rest.starts_with([' ', '\t', '\r', '\n']))
}

/// キーの範囲の終わり（含まない）。続く行が 0 桁目で空白・空行・`- ` で始まるあいだは同じキー。
/// 範囲の末尾の空行は範囲に含めない（キーの間の空行を残す）。
fn range_end(lines: &[&str], start: usize, close: usize) -> usize {
    let continues = |l: &str| {
        let t = trim_eol(l);
        t.trim().is_empty() || t.starts_with([' ', '\t']) || t == "-" || t.starts_with("- ")
    };
    let mut end = start + 1;
    while end < close && continues(lines[end]) {
        end += 1;
    }
    while end > start + 1 && trim_eol(lines[end - 1]).trim().is_empty() {
        end -= 1;
    }
    end
}

/// 行末コメント（`#` の文字位置とコメント本文）。
#[derive(Debug, Clone, PartialEq, Eq)]
struct Comment {
    column: usize,
    text: String,
}

/// 「プレーン（またはクォート）の 1 行スカラー + 行末コメント」なら、そのコメントを返す。
fn trailing_comment(line: &str, key: &str) -> Option<Comment> {
    let line = trim_eol(line);
    let value_start = key.len() + 1;
    let value = &line[value_start..];
    let hash = comment_start(value)?;
    let byte_pos = value_start + hash;
    Some(Comment {
        column: line[..byte_pos].chars().count(),
        text: line[byte_pos..].to_string(),
    })
}

/// 値部分（`:` の直後から）でコメントが始まるバイト位置。
fn comment_start(value: &str) -> Option<usize> {
    let lead = value.len() - value.trim_start().len();
    let trimmed = &value[lead..];
    let after_scalar = match trimmed.chars().next() {
        Some('"') => lead + closing_double_quote(trimmed)? + 1,
        Some('\'') => lead + closing_single_quote(trimmed)? + 1,
        Some('[' | '{' | '|' | '>' | '&' | '*' | '!') => return None,
        Some('#') if lead > 0 => return Some(lead),
        _ => {
            let pos = trimmed
                .match_indices('#')
                .find(|(i, _)| trimmed[..*i].ends_with([' ', '\t']))?;
            return Some(lead + pos.0);
        }
    };
    let rest = &value[after_scalar..];
    let ws = rest.len() - rest.trim_start().len();
    (ws > 0 && rest[ws..].starts_with('#')).then_some(after_scalar + ws)
}

fn closing_double_quote(s: &str) -> Option<usize> {
    let mut escaped = false;
    s.char_indices().skip(1).find_map(|(i, c)| {
        let hit = c == '"' && !escaped;
        escaped = c == '\\' && !escaped;
        hit.then_some(i)
    })
}

fn closing_single_quote(s: &str) -> Option<usize> {
    let bytes = s.as_bytes();
    let mut i = 1;
    while i < bytes.len() {
        if bytes[i] == b'\'' {
            if bytes.get(i + 1) == Some(&b'\'') {
                i += 2;
                continue;
            }
            return Some(i);
        }
        i += 1;
    }
    None
}

fn render(key: &str, value: &FmValue, comment: Option<&Comment>, eol: &str) -> String {
    match value {
        FmValue::Remove => String::new(),
        FmValue::Inline(v) => {
            let head = format!("{key}: {v}");
            match comment {
                Some(c) => {
                    let width = head.chars().count();
                    let pad = if c.column > width {
                        c.column - width
                    } else {
                        1
                    };
                    format!("{head}{}{}{eol}", " ".repeat(pad), c.text)
                }
                None => format!("{head}{eol}"),
            }
        }
        FmValue::Block(lines)
        | FmValue::Append {
            fallback: lines, ..
        } => {
            let mut out = format!("{key}:{eol}");
            lines.iter().for_each(|l| {
                out.push_str(l);
                out.push_str(eol);
            });
            out
        }
    }
}

// ---------------------------------------------------------------------------
// 値の書式

/// skip の解消：既存の skip ブロックの末尾に `resolved_at` を 1 行足す。
pub fn skip_resolution_value(skip: &SkipInfo, resolved_at: &str) -> FmValue {
    let resolved = SkipInfo {
        resolved_at: Some(resolved_at.to_string()),
        ..skip.clone()
    };
    let fallback = match skip_value(Some(&resolved)) {
        FmValue::Block(lines) => lines,
        _ => Vec::new(),
    };
    FmValue::Append {
        line: format!("resolved_at: {}", format_string(resolved_at)),
        fallback,
    }
}

pub fn skip_value(skip: Option<&SkipInfo>) -> FmValue {
    match skip {
        None => FmValue::Inline("null".to_string()),
        Some(s) => {
            let mut lines = vec![
                format!("  reason: {}", format_string(&s.reason)),
                format!("  trigger: {{ type: {} }}", format_string(&s.trigger_raw)),
                format!("  created_at: {}", format_string(&s.created_at)),
            ];
            if let Some(r) = &s.resolved_at {
                lines.push(format!("  resolved_at: {}", format_string(r)));
            }
            FmValue::Block(lines)
        }
    }
}

pub fn string_value(s: Option<&str>) -> FmValue {
    FmValue::Inline(format_opt_string(s))
}

pub fn id_value(s: Option<&str>) -> FmValue {
    FmValue::Inline(format_id(s))
}

pub fn plain_value(s: &str) -> FmValue {
    FmValue::Inline(s.to_string())
}

/// 新規ノードの frontmatter（規約のキー順、行末コメントなし）。`---` 行を含む。
/// experiment は `closes` まで、issue は `close_reason` まで（`docs/folder-convention.md` の例の順）。
/// start は `created_at` まで（判断理由・予測ロック・skip を持たない）。
/// experiment の欄の並び（rows / hidden / kinds）は既定と違うときだけ、最後に書く。
pub fn render_new(meta: &NodeMeta, eol: &str) -> String {
    let mut entries: Vec<(&str, FmValue)> = vec![
        ("id", id_value(Some(&meta.id))),
        ("title", string_value(Some(&meta.title))),
        ("parent", id_value(meta.parent.as_deref())),
        ("status", plain_value(meta.status.as_str())),
        ("type", plain_value(meta.node_type.as_str())),
        ("created_at", string_value(meta.created_at.as_deref())),
    ];
    let rationale = || ("rationale", string_value(meta.rationale.as_deref()));
    entries.extend(match meta.node_type {
        NodeType::Experiment => [
            vec![rationale()],
            experiment_entries(meta),
            layout::entries_for_new(&Layout::of(meta)),
        ]
        .concat(),
        NodeType::Issue => [vec![rationale()], issue_entries(meta)].concat(),
        NodeType::Start => Vec::new(),
    });
    let mut out = format!("---{eol}");
    entries
        .iter()
        .for_each(|(k, v)| out.push_str(&render(k, v, None, eol)));
    out.push_str(&format!("---{eol}"));
    out
}

fn experiment_entries(meta: &NodeMeta) -> Vec<(&'static str, FmValue)> {
    vec![
        (
            "diff_override_reason",
            string_value(meta.diff_override_reason.as_deref()),
        ),
        (
            "prediction_locked_at",
            string_value(meta.prediction_locked_at.as_deref()),
        ),
        (
            "prediction_hash",
            string_value(meta.prediction_hash.as_deref()),
        ),
        (
            "prediction_late",
            plain_value(bool_str(meta.prediction_late)),
        ),
        ("skip", skip_value(meta.skip.as_ref())),
        ("closes", plain_value(bool_str(meta.closes))),
    ]
}

fn issue_entries(meta: &NodeMeta) -> Vec<(&'static str, FmValue)> {
    vec![
        ("closed_at", string_value(meta.closed_at.as_deref())),
        ("closed_by", id_value(meta.closed_by.as_deref())),
        (
            "close_reason",
            plain_value(meta.close_reason.map_or("null", |r| r.as_str())),
        ),
    ]
}

/// issue の開閉に関わる 4 キーの書き込み。
pub fn issue_state_updates(
    status: NodeStatus,
    closed_at: Option<&str>,
    closed_by: Option<&str>,
    reason: Option<IssueCloseReason>,
) -> Vec<(&'static str, FmValue)> {
    vec![
        ("status", plain_value(status.as_str())),
        ("closed_at", string_value(closed_at)),
        ("closed_by", id_value(closed_by)),
        (
            "close_reason",
            plain_value(reason.map_or("null", |r| r.as_str())),
        ),
    ]
}

pub fn bool_str(b: bool) -> &'static str {
    if b { "true" } else { "false" }
}

// ---------------------------------------------------------------------------
// 読み取り

/// frontmatter の YAML を読む。`dir_number` は frontmatter に id が無いときに使う。
/// 戻り値の Vec は警告メッセージ。
pub fn parse_meta(
    yaml: &str,
    dir_number: &str,
    slug: &str,
) -> Result<(NodeMeta, Vec<String>), String> {
    let value: Yaml = serde_norway::from_str(yaml).map_err(|e| e.to_string())?;
    let map = match value {
        Yaml::Mapping(m) => m,
        Yaml::Null => Mapping::new(),
        _ => return Err("frontmatter がキーと値の組（マッピング）になっていません".to_string()),
    };
    let mut warnings = Vec::new();
    let node_type = read_type(&map, &mut warnings);
    // 欄の並びは experiment だけ。ほかの種別は既定（キーがあっても読まない）
    let layout = match node_type {
        NodeType::Experiment => layout::read(&map, &mut warnings),
        NodeType::Issue | NodeType::Start => Layout::default(),
    };
    let meta = NodeMeta {
        id: read_id(&map, "id").unwrap_or_else(|| {
            warnings.push(format!(
                "id がありません。フォルダ名の {dir_number} を使います"
            ));
            dir_number.to_string()
        }),
        title: read_string(&map, "title", &mut warnings).unwrap_or_else(|| {
            warnings.push(format!(
                "title がありません。スラッグ {slug} を表示に使います"
            ));
            slug.to_string()
        }),
        parent: read_id(&map, "parent"),
        status: read_status(&map, node_type, &mut warnings),
        node_type,
        created_at: read_string(&map, "created_at", &mut warnings),
        rationale: read_string(&map, "rationale", &mut warnings),
        diff_override_reason: read_string(&map, "diff_override_reason", &mut warnings),
        prediction_locked_at: read_string(&map, "prediction_locked_at", &mut warnings),
        prediction_hash: read_string(&map, "prediction_hash", &mut warnings),
        prediction_late: read_bool(&map, "prediction_late", &mut warnings),
        skip: read_skip(&map, &mut warnings),
        closes: read_bool(&map, "closes", &mut warnings),
        closed_at: read_string(&map, "closed_at", &mut warnings),
        closed_by: read_id(&map, "closed_by"),
        close_reason: read_close_reason(&map, &mut warnings),
        rows: layout.rows,
        hidden: layout.hidden,
        kinds: layout.kinds,
    };
    Ok((meta, warnings))
}

/// `id` / `parent`：文字列でも整数でも受ける。整数は 4 桁ゼロ埋め。
fn read_id(map: &Mapping, key: &str) -> Option<String> {
    match untag(map.get(key)?) {
        Yaml::String(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
        Yaml::Number(n) => n
            .as_u64()
            .map(|u| format!("{u:04}"))
            .or_else(|| Some(n.to_string())),
        _ => None,
    }
}

pub(crate) fn untag(v: &Yaml) -> &Yaml {
    match v {
        Yaml::Tagged(t) => untag(&t.value),
        other => other,
    }
}

fn read_string(map: &Mapping, key: &str, warnings: &mut Vec<String>) -> Option<String> {
    let v = untag(map.get(key)?);
    match v {
        Yaml::Null => None,
        Yaml::Sequence(_) | Yaml::Mapping(_) => {
            warnings.push(format!("{key} が文字列ではないので無視します"));
            None
        }
        other => scalar_to_string(other),
    }
}

fn read_bool(map: &Mapping, key: &str, warnings: &mut Vec<String>) -> bool {
    match map.get(key).map(untag) {
        None | Some(Yaml::Null) => false,
        Some(Yaml::Bool(b)) => *b,
        Some(_) => {
            warnings.push(format!(
                "{key} は true / false で書いてください。false として扱います"
            ));
            false
        }
    }
}

/// experiment は 6 つのステータス（未知は draft + 警告）。issue は `closed` 以外を `open` として読む
/// （旧 `type: question` の `draft` などで警告を出さない）。start は常に `start`（無ければ黙って、
/// 違う値なら警告して `start`）。
fn read_status(map: &Mapping, node_type: NodeType, warnings: &mut Vec<String>) -> NodeStatus {
    let raw = read_string(map, "status", warnings);
    let parsed = raw.as_deref().map(|s| NodeStatus::parse(s.trim()));
    match node_type {
        NodeType::Issue if parsed == Some(Some(NodeStatus::Closed)) => NodeStatus::Closed,
        NodeType::Issue => NodeStatus::Open,
        NodeType::Start => {
            if let Some(s) = raw.filter(|s| s.trim() != NodeStatus::Start.as_str()) {
                warnings.push(format!(
                    "status「{s}」は出発点には使えません。start として扱います"
                ));
            }
            NodeStatus::Start
        }
        NodeType::Experiment => match (raw, parsed.flatten()) {
            (None, _) => NodeStatus::Draft,
            (Some(_), Some(st)) if st.is_experiment_status() => st,
            (Some(s), _) => {
                warnings.push(format!(
                    "status「{s}」は実験には使えません。draft として扱います"
                ));
                NodeStatus::Draft
            }
        },
    }
}

fn read_close_reason(map: &Mapping, warnings: &mut Vec<String>) -> Option<IssueCloseReason> {
    let raw = read_string(map, "close_reason", warnings)?;
    IssueCloseReason::parse(raw.trim()).or_else(|| {
        warnings.push(format!(
            "close_reason「{raw}」は不明です（completed / not_planned）。理由なしとして扱います"
        ));
        None
    })
}

fn read_type(map: &Mapping, warnings: &mut Vec<String>) -> NodeType {
    match read_string(map, "type", warnings) {
        None => NodeType::Experiment,
        Some(s) => NodeType::parse(s.trim()).unwrap_or_else(|| {
            warnings.push(format!("type「{s}」は不明です。experiment として扱います"));
            NodeType::Experiment
        }),
    }
}

fn read_skip(map: &Mapping, warnings: &mut Vec<String>) -> Option<SkipInfo> {
    let skip = match map.get("skip").map(untag) {
        None | Some(Yaml::Null) => return None,
        Some(Yaml::Mapping(m)) => m,
        Some(_) => {
            warnings.push("skip の書式が読めないので無視します".to_string());
            return None;
        }
    };
    let trigger_raw = read_trigger(skip).unwrap_or_else(|| {
        warnings.push("skip.trigger.type がありません。next_child として扱います".to_string());
        "next_child".to_string()
    });
    let trigger_type = SkipTriggerType::parse(&trigger_raw).unwrap_or_else(|| {
        warnings.push(format!(
            "skip のトリガー「{trigger_raw}」は不明です。next_child として扱います"
        ));
        SkipTriggerType::NextChild
    });
    let mut field = |k: &str| read_string(skip, k, warnings);
    Some(SkipInfo {
        reason: field("reason").unwrap_or_default(),
        trigger_type,
        created_at: field("created_at").unwrap_or_default(),
        resolved_at: field("resolved_at"),
        trigger_raw,
    })
}

/// `trigger: { type: next_child }` か、略記の `trigger: next_child`。
fn read_trigger(skip: &Mapping) -> Option<String> {
    match untag(skip.get("trigger")?) {
        Yaml::Mapping(t) => t.get("type").and_then(scalar_to_string),
        other => scalar_to_string(other),
    }
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    const DOC: &str = "---\nid: \"0002\"\ntitle: 元のタイトル\nstatus: done            # draft | planned\nskip: null\n# skip:\n#   reason: x\n---\n\n## 問い\n本文\n";

    #[test]
    fn set_key_changes_only_target_line() {
        let out = set_key(DOC, "title", &string_value(Some("新しい"))).unwrap();
        assert_eq!(out, DOC.replace("title: 元のタイトル", "title: 新しい"));
    }

    #[test]
    fn set_key_keeps_trailing_comment_column() {
        let out = set_key(DOC, "status", &plain_value("reviewed")).unwrap();
        assert!(
            out.contains("status: reviewed        # draft | planned\n"),
            "{out}"
        );
        let out = set_key(&out, "status", &plain_value("a-very-long-status-value")).unwrap();
        assert!(out.contains("status: a-very-long-status-value # draft | planned\n"));
    }

    #[test]
    fn set_key_keeps_comment_after_quoted_value() {
        let doc = "---\ntitle: \"a # b\"   # note\n---\n";
        let out = set_key(doc, "title", &string_value(Some("c"))).unwrap();
        assert_eq!(out, "---\ntitle: c         # note\n---\n");
    }

    #[test]
    fn set_key_replaces_block_and_keeps_column0_comments() {
        let skip = SkipInfo {
            reason: "比べたい".into(),
            trigger_type: SkipTriggerType::NextChild,
            created_at: "2026-11-13T12:00:00+09:00".into(),
            resolved_at: None,
            trigger_raw: "next_child".into(),
        };
        let out = set_key(DOC, "skip", &skip_value(Some(&skip))).unwrap();
        let expected = DOC.replace(
            "skip: null\n",
            "skip:\n  reason: 比べたい\n  trigger: { type: next_child }\n  created_at: 2026-11-13T12:00:00+09:00\n",
        );
        assert_eq!(out, expected);
        let back = set_key(&out, "skip", &skip_value(None)).unwrap();
        assert_eq!(back, DOC);
    }

    #[test]
    fn remove_drops_the_whole_key_range_or_does_nothing() {
        let doc = "---\nid: \"1\"\nrows:\n  - a\n  - b\nhidden: [x]   # 隠した\n---\nbody\n";
        let out = set_key(doc, "rows", &FmValue::Remove).unwrap();
        assert_eq!(out, "---\nid: \"1\"\nhidden: [x]   # 隠した\n---\nbody\n");
        let out = set_key(&out, "hidden", &FmValue::Remove).unwrap();
        assert_eq!(out, "---\nid: \"1\"\n---\nbody\n");
        assert_eq!(set_key(&out, "kinds", &FmValue::Remove).unwrap(), out);
    }

    #[test]
    fn layout_is_read_only_for_experiments() {
        let yaml = "id: \"1\"\ntitle: t\ntype: issue\nrows: [prediction, gap, discussion, メモ]\nhidden: [x]\n";
        let (m, w) = parse_meta(yaml, "0001", "s").unwrap();
        assert_eq!(m.rows, layout::default_rows());
        assert!(m.hidden.is_empty() && w.is_empty(), "{w:?}");
        let (m, _) = parse_meta(
            &yaml.replace("type: issue", "type: experiment"),
            "0001",
            "s",
        )
        .unwrap();
        assert_eq!(m.rows.last().map(String::as_str), Some("メモ"));
    }

    #[test]
    fn set_key_appends_missing_key_before_closing_line() {
        let doc = "---\nid: \"1\"\n---\nbody\n";
        let out = set_key(doc, "prediction_hash", &plain_value("abc")).unwrap();
        assert_eq!(out, "---\nid: \"1\"\nprediction_hash: abc\n---\nbody\n");
    }

    #[test]
    fn set_key_does_not_match_prefix_keys_and_keeps_crlf() {
        let doc = "---\r\nskipper: 1\r\nskip: null\r\n---\r\n";
        let out = set_key(doc, "skip", &plain_value("x")).unwrap();
        assert_eq!(out, "---\r\nskipper: 1\r\nskip: x\r\n---\r\n");
    }

    #[test]
    fn set_key_keeps_blank_line_after_multiline_value() {
        let doc = "---\nrationale: |\n  a\n  b\n\nstatus: done\n---\n";
        let out = set_key(doc, "rationale", &string_value(Some("c"))).unwrap();
        assert_eq!(out, "---\nrationale: c\n\nstatus: done\n---\n");
    }

    #[test]
    fn parse_meta_is_lenient() {
        let yaml = "id: 0002\nparent: 1\nstatus: weird\ntype: experiment\nskip:\n  reason: r\n  trigger: { type: date }\n  created_at: x\n";
        let (meta, warnings) = parse_meta(yaml, "0002", "slug").unwrap();
        assert_eq!(meta.id, "0002");
        assert_eq!(meta.parent.as_deref(), Some("0001"));
        assert_eq!(meta.status, NodeStatus::Draft);
        assert_eq!(meta.title, "slug");
        assert!(!meta.prediction_late);
        let skip = meta.skip.unwrap();
        assert_eq!(skip.trigger_type, SkipTriggerType::Date);
        assert!(skip.is_active());
        assert_eq!(warnings.len(), 2, "{warnings:?}");
    }

    #[test]
    fn issue_status_reads_closed_or_open_and_experiment_rejects_issue_states() {
        let read = |yaml: &str| parse_meta(&format!("id: \"0001\"\n{yaml}"), "0001", "s").unwrap();
        let (m, w) = read("title: t\ntype: question\nstatus: draft\n");
        assert_eq!((m.node_type, m.status), (NodeType::Issue, NodeStatus::Open));
        assert!(w.is_empty(), "{w:?}");
        let (m, _) = read(
            "title: t\ntype: issue\nstatus: closed\nclosed_by: 6\nclose_reason: not_planned\n",
        );
        assert_eq!(m.status, NodeStatus::Closed);
        assert_eq!(m.closed_by.as_deref(), Some("0006"));
        assert_eq!(m.close_reason, Some(IssueCloseReason::NotPlanned));
        let (m, w) = read("title: t\nstatus: open\ncloses: true\n");
        assert_eq!(m.status, NodeStatus::Draft);
        assert!(m.closes);
        assert_eq!(w.len(), 1);
    }

    #[test]
    fn start_status_is_always_start_and_experiments_reject_it() {
        let read = |yaml: &str| parse_meta(&format!("id: \"0001\"\n{yaml}"), "0001", "s").unwrap();
        let (m, w) = read("title: t\ntype: start\n");
        assert_eq!(
            (m.node_type, m.status),
            (NodeType::Start, NodeStatus::Start)
        );
        assert!(w.is_empty(), "{w:?}");
        let (m, w) = read("title: t\ntype: start\nstatus: start\n");
        assert_eq!(m.status, NodeStatus::Start);
        assert!(w.is_empty(), "{w:?}");
        let (m, w) = read("title: t\ntype: start\nstatus: reviewed\n");
        assert_eq!(m.status, NodeStatus::Start);
        assert_eq!(w.len(), 1, "{w:?}");
        let (m, w) = read("title: t\nstatus: start\n");
        assert_eq!(
            (m.node_type, m.status),
            (NodeType::Experiment, NodeStatus::Draft)
        );
        assert_eq!(w.len(), 1, "{w:?}");
    }

    #[test]
    fn new_start_frontmatter_has_only_six_keys() {
        let meta = NodeMeta {
            id: "0005".into(),
            title: "新しいデータで".into(),
            parent: None,
            status: NodeStatus::Start,
            node_type: NodeType::Start,
            created_at: Some("2026-12-03T12:00:00+09:00".into()),
            rationale: Some("書かない".into()),
            diff_override_reason: None,
            prediction_locked_at: None,
            prediction_hash: None,
            prediction_late: false,
            skip: None,
            closes: true,
            closed_at: None,
            closed_by: None,
            close_reason: None,
            rows: layout::default_rows(),
            hidden: vec!["question".into()],
            kinds: Default::default(),
        };
        assert_eq!(
            render_new(&meta, "\n"),
            "---\nid: \"0005\"\ntitle: 新しいデータで\nparent: null\nstatus: start\ntype: start\ncreated_at: 2026-12-03T12:00:00+09:00\n---\n"
        );
    }

    #[test]
    fn parse_meta_maps_unknown_trigger_to_next_child() {
        let yaml = "id: \"1\"\ntitle: t\nskip:\n  reason: r\n  trigger: { type: someday }\n  created_at: x\n";
        let (meta, warnings) = parse_meta(yaml, "0001", "s").unwrap();
        let skip = meta.skip.unwrap();
        assert_eq!(skip.trigger_type, SkipTriggerType::NextChild);
        assert_eq!(skip.trigger_raw, "someday");
        assert_eq!(warnings.len(), 1);
    }

    #[test]
    fn split_returns_yaml_and_body_offset() {
        let (yaml, body) = split(DOC).unwrap();
        assert!(yaml.starts_with("id: \"0002\"\n"));
        assert!(DOC[body..].starts_with("\n## 問い"));
        assert!(split("no frontmatter").is_none());
    }
}
