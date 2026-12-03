//! node.md 本文の欄（`## 見出し` で区切る）の読み取りと差し替え。
//!
//! 見出しとして読むのは、どの種別にもある 4 つ（問い / 予測 / 予測とのズレ / 考察）と、experiment では
//! `## 条件` と rows にある足した欄のラベル（`HeadingSet`）。それ以外の `## ...` は前の欄の中身。

use crate::layout;
use crate::model::{ExtraSection, NodeMeta, NodeSections, SectionKey};

const CORE_COUNT: usize = SectionKey::CORE.len();

fn trim_eol(line: &str) -> &str {
    line.trim_end_matches(['\n', '\r'])
}

fn is_blank(line: &str) -> bool {
    trim_eol(line).trim().is_empty()
}

/// そのノードで見出しとして読む欄のラベル（`## ` を除く）。先頭の 4 つは決まった欄（規約の順）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeadingSet {
    labels: Vec<String>,
    /// 足した欄が始まる位置。
    custom_from: usize,
}

impl HeadingSet {
    /// 決まった 4 つだけ（issue・出発点）。
    pub fn core() -> Self {
        Self {
            labels: SectionKey::CORE
                .iter()
                .map(|k| k.label().to_string())
                .collect(),
            custom_from: CORE_COUNT,
        }
    }

    /// experiment：決まった 4 つ + 条件 + 足した欄（rows の順）。
    pub fn experiment(custom: &[String]) -> Self {
        let mut labels = Self::core().labels;
        labels.push(SectionKey::Conditions.label().to_string());
        let custom_from = labels.len();
        labels.extend(custom.iter().cloned());
        Self {
            labels,
            custom_from,
        }
    }

    pub fn for_meta(meta: &NodeMeta) -> Self {
        if meta.is_experiment() {
            Self::experiment(&layout::custom_labels(&meta.rows))
        } else {
            Self::core()
        }
    }

    pub fn contains(&self, label: &str) -> bool {
        self.position(label).is_some()
    }

    fn position(&self, label: &str) -> Option<usize> {
        self.labels.iter().position(|l| l == label)
    }

    /// 行がどの欄の見出しか。行全体（行末の空白を除く）が `## <ラベル>` に一致するときだけ。
    fn of_line(&self, line: &str) -> Option<usize> {
        let label = trim_eol(line).trim_end().strip_prefix("## ")?;
        self.position(label)
    }

    fn heading(&self, index: usize) -> String {
        format!("## {}", self.labels[index])
    }
}

/// 見出しの位置。`first` は各欄の最初の見出しの行番号、`all` は見出し行すべて（昇順）。
struct Found {
    first: Vec<Option<usize>>,
    all: Vec<usize>,
    duplicated: Vec<usize>,
}

fn find_headings(lines: &[&str], set: &HeadingSet) -> Found {
    let mut first = vec![None; set.labels.len()];
    let mut all = Vec::new();
    let mut duplicated = Vec::new();
    for (i, line) in lines.iter().enumerate() {
        if let Some(index) = set.of_line(line) {
            all.push(i);
            match first[index] {
                Some(_) if !duplicated.contains(&index) => duplicated.push(index),
                Some(_) => {}
                None => first[index] = Some(i),
            }
        }
    }
    Found {
        first,
        all,
        duplicated,
    }
}

/// 見出し行の中身の範囲（行番号、`heading_line+1..end`）。
fn content_range(found: &Found, heading_line: usize, total: usize) -> (usize, usize) {
    let end = found
        .all
        .iter()
        .copied()
        .find(|&l| l > heading_line)
        .unwrap_or(total);
    (heading_line + 1, end)
}

/// 欄 `index` のいまの中身（見出しが無ければ空）。
fn current(lines: &[&str], found: &Found, index: usize) -> String {
    found.first[index]
        .map(|line| {
            let (s, e) = content_range(found, line, lines.len());
            trimmed_content(&lines[s..e])
        })
        .unwrap_or_default()
}

/// 行の並びから前後の空行を除き、LF で連結する（最後の改行は付けない）。
fn trimmed_content(lines: &[&str]) -> String {
    let start = lines.iter().position(|l| !is_blank(l));
    let end = lines.iter().rposition(|l| !is_blank(l));
    match (start, end) {
        (Some(s), Some(e)) => lines[s..=e]
            .iter()
            .map(|l| trim_eol(l))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

/// 本文を読む。戻り値の Vec は 2 回以上ある見出しの行（`## ...`。警告用）。
pub fn parse(body: &str, set: &HeadingSet) -> (NodeSections, Vec<String>) {
    let lines: Vec<&str> = body.split_inclusive('\n').collect();
    let found = find_headings(&lines, set);
    let read = |label: &str| {
        set.position(label)
            .map(|i| current(&lines, &found, i))
            .unwrap_or_default()
    };
    let sections = NodeSections {
        question: read(SectionKey::Question.label()),
        prediction: read(SectionKey::Prediction.label()),
        gap: read(SectionKey::Gap.label()),
        discussion: read(SectionKey::Discussion.label()),
        conditions: read(SectionKey::Conditions.label()),
        extra: set.labels[set.custom_from..]
            .iter()
            .map(|label| ExtraSection {
                label: label.clone(),
                content: read(label),
            })
            .collect(),
    };
    let duplicated = found.duplicated.iter().map(|&i| set.heading(i)).collect();
    (sections, duplicated)
}

/// 予測のハッシュ・空判定用の正規化：改行を LF にし、前後の空白・空行を除く。
pub fn normalize(text: &str) -> String {
    text.replace("\r\n", "\n")
        .replace('\r', "\n")
        .trim()
        .to_string()
}

/// 保存する内容の整形：改行を LF にし、前後の空行を除く（読み取りと同じ形）。
pub fn prepare_content(content: &str) -> String {
    let lf = content.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = lf.split_inclusive('\n').collect();
    trimmed_content(&lines)
}

/// 本文に入れられない内容か（保存する形に改行を正規化したあとで、そのノードの見出しと同じ行を含む）。
/// 含んでいれば、その見出しの行（`## ...`）。
pub fn forbidden_heading(content: &str, set: &HeadingSet) -> Option<String> {
    prepare_content(content)
        .split('\n')
        .find_map(|l| set.of_line(l))
        .map(|i| set.heading(i))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReplaceError {
    /// 見出しが重複していて、正規形に組み直すと内容が失われる。
    DuplicateHeadings,
    /// そのノードに無い欄。
    UnknownSection,
    /// 取り除こうとした欄に中身がある。
    NotEmpty,
}

/// 本文の 1 つの欄を差し替えた新しい本文を返す。
/// - 決まった 4 つの見出しが揃っていて、欄の見出しがあれば、その行だけを差し替える
/// - 見出しがまだ無い欄（`## 条件` や足した欄）は、本文の最後に見出しを足して書く（中身が空なら何もしない）
/// - 決まった 4 つのどれかが欠けていれば、正規形に組み直す
pub fn replace(
    body: &str,
    label: &str,
    content: &str,
    eol: &str,
    set: &HeadingSet,
) -> Result<String, ReplaceError> {
    let target = set.position(label).ok_or(ReplaceError::UnknownSection)?;
    let lines: Vec<&str> = body.split_inclusive('\n').collect();
    let found = find_headings(&lines, set);
    let content = prepare_content(content);
    if found.first[..CORE_COUNT].iter().any(Option::is_none) {
        return rebuild(&lines, &found, set, target, &content, eol);
    }
    let Some(heading_line) = found.first[target] else {
        return Ok(if content.is_empty() {
            body.to_string()
        } else {
            append_section(body, &set.heading(target), &content, eol)
        });
    };
    let (start, end) = content_range(&found, heading_line, lines.len());
    let is_last = end == lines.len();
    let mut out = String::with_capacity(body.len() + content.len());
    lines[..start].iter().for_each(|l| out.push_str(l));
    if !lines[heading_line].ends_with('\n') {
        out.push_str(eol);
    }
    out.push_str(&section_text(&content, is_last, eol));
    lines[end..].iter().for_each(|l| out.push_str(l));
    Ok(out)
}

/// 本文の最後に欄を足す。前の欄との間は空行 1 つ。
fn append_section(body: &str, heading: &str, content: &str, eol: &str) -> String {
    let mut out = body.to_string();
    if !out.is_empty() && !out.ends_with('\n') {
        out.push_str(eol);
    }
    if !out.split_inclusive('\n').next_back().is_some_and(is_blank) {
        out.push_str(eol);
    }
    out.push_str(heading);
    out.push_str(eol);
    out.push_str(&section_text(content, true, eol));
    out
}

/// 中身の空の欄を、見出しの行ごと取り除く（見出しが無ければそのまま）。最後の欄だったときは、
/// 前の欄との間の空行も取り除く（足す前の本文に戻る）。
pub fn remove_empty_section(
    body: &str,
    label: &str,
    set: &HeadingSet,
) -> Result<String, ReplaceError> {
    let target = set.position(label).ok_or(ReplaceError::UnknownSection)?;
    let lines: Vec<&str> = body.split_inclusive('\n').collect();
    let found = find_headings(&lines, set);
    if found.duplicated.contains(&target) {
        return Err(ReplaceError::DuplicateHeadings);
    }
    let Some(heading_line) = found.first[target] else {
        return Ok(body.to_string());
    };
    if !current(&lines, &found, target).is_empty() {
        return Err(ReplaceError::NotEmpty);
    }
    let (_, end) = content_range(&found, heading_line, lines.len());
    let start = if end == lines.len() && heading_line > 0 && is_blank(lines[heading_line - 1]) {
        heading_line - 1
    } else {
        heading_line
    };
    Ok([&lines[..start], &lines[end..]].concat().concat())
}

/// 見出しの直後に置く行：内容（あれば）と、最後の欄でなければ空行 1 つ。
fn section_text(content: &str, is_last: bool, eol: &str) -> String {
    let mut out = String::new();
    if !content.is_empty() {
        content.split('\n').for_each(|l| {
            out.push_str(l);
            out.push_str(eol);
        });
    }
    if !is_last {
        out.push_str(eol);
    }
    out
}

/// 正規形：前置き + 決まった 4 つ（規約の順）+ 本文にある（か書き込む）ほかの欄（HeadingSet の順）。
fn rebuild(
    lines: &[&str],
    found: &Found,
    set: &HeadingSet,
    target: usize,
    content: &str,
    eol: &str,
) -> Result<String, ReplaceError> {
    if !found.duplicated.is_empty() {
        return Err(ReplaceError::DuplicateHeadings);
    }
    let preamble_end = found.all.first().copied().unwrap_or(lines.len());
    let preamble = trimmed_content(&lines[..preamble_end]);
    let sections: Vec<(String, String)> = (0..set.labels.len())
        .filter(|&i| {
            i < CORE_COUNT || found.first[i].is_some() || (i == target && !content.is_empty())
        })
        .map(|i| {
            let text = if i == target {
                content.to_string()
            } else {
                current(lines, found, i)
            };
            (set.labels[i].clone(), text)
        })
        .collect();
    Ok(render_body(&preamble, &sections, eol))
}

/// 本文の正規形（`(ラベル, 中身)` の順に `## ラベル`）。新規ノードでも使う。
pub fn render_body(preamble: &str, sections: &[(String, String)], eol: &str) -> String {
    let mut out = eol.to_string();
    if !preamble.is_empty() {
        preamble.split('\n').for_each(|l| {
            out.push_str(l);
            out.push_str(eol);
        });
        out.push_str(eol);
    }
    let last = sections.len().saturating_sub(1);
    sections.iter().enumerate().for_each(|(i, (label, c))| {
        out.push_str("## ");
        out.push_str(label);
        out.push_str(eol);
        out.push_str(&section_text(c, i == last, eol));
    });
    out
}

/// 決まった 4 つの欄。`question` だけ中身を入れる（issue・出発点の本文）。
pub fn core_body(question: &str, eol: &str) -> String {
    let sections: Vec<(String, String)> = SectionKey::CORE
        .iter()
        .map(|k| {
            let content = if *k == SectionKey::Question {
                question.to_string()
            } else {
                String::new()
            };
            (k.label().to_string(), content)
        })
        .collect();
    render_body("", &sections, eol)
}

#[cfg(test)]
mod tests {
    use super::*;

    const BODY: &str =
        "\n## 問い\n問いの文。\n\n## 予測\n予測の文。\n\n## 予測とのズレ\n\n## 考察\n";

    fn core() -> HeadingSet {
        HeadingSet::core()
    }

    fn exp(custom: &[&str]) -> HeadingSet {
        let custom: Vec<String> = custom.iter().map(|s| s.to_string()).collect();
        HeadingSet::experiment(&custom)
    }

    #[test]
    fn parses_four_sections_without_surrounding_blank_lines() {
        let (s, dup) = parse(BODY, &core());
        assert_eq!(s.question, "問いの文。");
        assert_eq!(s.prediction, "予測の文。");
        assert_eq!(s.gap, "");
        assert_eq!(s.discussion, "");
        assert!(s.extra.is_empty() && s.conditions.is_empty());
        assert!(dup.is_empty());
    }

    #[test]
    fn other_h2_headings_are_content() {
        let body = "## 問い\nA\n## メモ\nB\n\n## 予測\n\n## 予測とのズレ\n## 考察\n";
        let (s, _) = parse(body, &core());
        assert_eq!(s.question, "A\n## メモ\nB");
        // 足した欄に無いラベルは、experiment でも中身
        let (s, _) = parse(body, &exp(&["別の欄"]));
        assert_eq!(s.question, "A\n## メモ\nB");
    }

    #[test]
    fn experiments_read_conditions_and_listed_custom_rows() {
        let body = "## 問い\nA\n## メモ\nB\n\n## 予測\n\n## 予測とのズレ\n## 考察\n\n## 条件\nプロンプト\n";
        let (s, _) = parse(body, &exp(&["メモ", "まだ無い欄"]));
        assert_eq!(s.question, "A");
        assert_eq!(s.conditions, "プロンプト");
        assert_eq!(
            s.extra,
            vec![
                ExtraSection {
                    label: "メモ".into(),
                    content: "B".into()
                },
                ExtraSection {
                    label: "まだ無い欄".into(),
                    content: String::new()
                },
            ]
        );
        // issue・出発点では `## 条件` も中身
        let (s, _) = parse(body, &core());
        assert_eq!(s.discussion, "## 条件\nプロンプト");
    }

    #[test]
    fn duplicate_heading_uses_first_and_reports() {
        let body = "## 問い\nA\n## 問い\nB\n## 予測\n## 予測とのズレ\n## 考察\n";
        let (s, dup) = parse(body, &core());
        assert_eq!(s.question, "A");
        assert_eq!(dup, vec!["## 問い".to_string()]);
    }

    #[test]
    fn replace_middle_section_changes_only_its_lines() {
        let out = replace(BODY, "予測とのズレ", "ずれた。\n\n2行目", "\n", &core()).unwrap();
        assert_eq!(
            out,
            "\n## 問い\n問いの文。\n\n## 予測\n予測の文。\n\n## 予測とのズレ\nずれた。\n\n2行目\n\n## 考察\n"
        );
    }

    #[test]
    fn replace_last_section_has_no_trailing_blank_line() {
        let out = replace(BODY, "考察", "考えた。\n\n", "\n", &core()).unwrap();
        assert!(out.ends_with("## 考察\n考えた。\n"), "{out}");
        let back = replace(&out, "考察", "", "\n", &core()).unwrap();
        assert_eq!(back, BODY);
    }

    #[test]
    fn replace_with_same_content_is_identity() {
        let out = replace(BODY, "予測", "予測の文。", "\n", &core()).unwrap();
        assert_eq!(out, BODY);
    }

    #[test]
    fn replace_handles_heading_without_trailing_newline() {
        let body = "## 問い\n## 予測\n## 予測とのズレ\n## 考察";
        let out = replace(body, "考察", "x", "\n", &core()).unwrap();
        assert_eq!(out, "## 問い\n## 予測\n## 予測とのズレ\n## 考察\nx\n");
    }

    #[test]
    fn missing_heading_rebuilds_normal_form() {
        let body = "前置き\n\n## 予測\n予測\n## 考察\n考察\n";
        let out = replace(body, "予測とのズレ", "ズレ", "\n", &core()).unwrap();
        assert_eq!(
            out,
            "\n前置き\n\n## 問い\n\n## 予測\n予測\n\n## 予測とのズレ\nズレ\n\n## 考察\n考察\n"
        );
    }

    #[test]
    fn rebuild_keeps_conditions_and_custom_rows() {
        let body = "## 条件\nプロンプト\n## 予測\n予測\n## 考察\n## メモ\nm\n";
        let out = replace(body, "問い", "q", "\n", &exp(&["メモ"])).unwrap();
        assert_eq!(
            out,
            "\n## 問い\nq\n\n## 予測\n予測\n\n## 予測とのズレ\n\n## 考察\n\n## 条件\nプロンプト\n\n## メモ\nm\n"
        );
    }

    #[test]
    fn rebuild_refuses_when_duplicates_would_be_lost() {
        let body = "## 予測\nA\n## 予測\nB\n";
        assert_eq!(
            replace(body, "予測とのズレ", "x", "\n", &core()),
            Err(ReplaceError::DuplicateHeadings)
        );
    }

    #[test]
    fn saving_to_a_missing_section_appends_it_at_the_end() {
        let set = exp(&["メモ"]);
        let out = replace(BODY, "条件", "プロンプト\n2行目", "\n", &set).unwrap();
        assert_eq!(out, format!("{BODY}\n## 条件\nプロンプト\n2行目\n"));
        let out2 = replace(&out, "メモ", "m", "\n", &set).unwrap();
        assert_eq!(out2, format!("{out}\n## メモ\nm\n"));
        // 中身が空なら見出しも足さない
        assert_eq!(replace(BODY, "メモ", "  \n", "\n", &set).unwrap(), BODY);
        // 最後の欄に中身があっても、間の空行は 1 つ
        let filled = replace(BODY, "考察", "考えた", "\n", &set).unwrap();
        assert_eq!(
            replace(&filled, "メモ", "m", "\n", &set).unwrap(),
            format!("{filled}\n## メモ\nm\n")
        );
        assert_eq!(
            replace(BODY, "無い欄", "x", "\n", &set),
            Err(ReplaceError::UnknownSection)
        );
    }

    #[test]
    fn removing_an_empty_custom_section_restores_the_body() {
        let set = exp(&["メモ", "最後"]);
        let with_memo = replace(BODY, "メモ", "m", "\n", &set).unwrap();
        let emptied = replace(&with_memo, "メモ", "", "\n", &set).unwrap();
        assert_eq!(remove_empty_section(&emptied, "メモ", &set).unwrap(), BODY);
        assert_eq!(
            remove_empty_section(&with_memo, "メモ", &set),
            Err(ReplaceError::NotEmpty)
        );
        // 途中の欄を消しても、前後の欄はそのまま
        let both = replace(&emptied, "最後", "z", "\n", &set).unwrap();
        assert_eq!(
            remove_empty_section(&both, "メモ", &set).unwrap(),
            format!("{BODY}\n## 最後\nz\n")
        );
        assert_eq!(remove_empty_section(BODY, "メモ", &set).unwrap(), BODY);
    }

    #[test]
    fn core_body_matches_convention() {
        assert_eq!(
            core_body("", "\n"),
            "\n## 問い\n\n## 予測\n\n## 予測とのズレ\n\n## 考察\n"
        );
        assert!(core_body("なぜ", "\n").starts_with("\n## 問い\nなぜ\n\n## 予測\n"));
    }

    #[test]
    fn normalize_trims_and_unifies_newlines() {
        assert_eq!(normalize("\r\n  a\r\nb  \n\n"), "a\nb");
        assert!(normalize(" \n\t").is_empty());
    }

    #[test]
    fn detects_heading_lines_in_content() {
        let set = core();
        assert_eq!(
            forbidden_heading("a\n## 考察\nb", &set).as_deref(),
            Some("## 考察")
        );
        assert_eq!(forbidden_heading("## 考察メモ", &set), None);
        assert_eq!(
            forbidden_heading("x\r## 考察\ny", &set).as_deref(),
            Some("## 考察")
        );
        // そのノードで見出しとして読む行だけ
        assert_eq!(forbidden_heading("## 条件\n## メモ", &set), None);
        let exp_set = exp(&["メモ"]);
        assert_eq!(
            forbidden_heading("## 条件", &exp_set).as_deref(),
            Some("## 条件")
        );
        assert_eq!(
            forbidden_heading("a\n## メモ", &exp_set).as_deref(),
            Some("## メモ")
        );
    }
}
