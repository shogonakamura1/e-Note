//! node.md 本文の 4 セクション（問い / 予測 / 予測とのズレ / 考察）の読み取りと差し替え。

use crate::model::{NodeSections, SectionKey};

fn trim_eol(line: &str) -> &str {
    line.trim_end_matches(['\n', '\r'])
}

/// 行がどのセクションの見出しか。行全体（行末の空白を除く）が見出しに一致するときだけ。
fn heading_of(line: &str) -> Option<SectionKey> {
    let t = trim_eol(line).trim_end();
    SectionKey::ALL.into_iter().find(|k| k.heading() == t)
}

/// 見出しの位置。`first` は各セクションの最初の見出しの行番号、`all` は見出し行すべて（昇順）。
struct Headings {
    first: [Option<usize>; 4],
    all: Vec<usize>,
    duplicated: Vec<SectionKey>,
}

fn find_headings(lines: &[&str]) -> Headings {
    let mut first = [None; 4];
    let mut all = Vec::new();
    let mut duplicated = Vec::new();
    for (i, line) in lines.iter().enumerate() {
        if let Some(key) = heading_of(line) {
            all.push(i);
            let slot = &mut first[index(key)];
            if slot.is_some() {
                if !duplicated.contains(&key) {
                    duplicated.push(key);
                }
            } else {
                *slot = Some(i);
            }
        }
    }
    Headings {
        first,
        all,
        duplicated,
    }
}

fn index(key: SectionKey) -> usize {
    match key {
        SectionKey::Question => 0,
        SectionKey::Prediction => 1,
        SectionKey::Gap => 2,
        SectionKey::Discussion => 3,
    }
}

/// 見出し行 `h` の中身の範囲（行番号、`h+1..end`）。
fn content_range(h: &Headings, heading_line: usize, total: usize) -> (usize, usize) {
    let end = h
        .all
        .iter()
        .copied()
        .find(|&l| l > heading_line)
        .unwrap_or(total);
    (heading_line + 1, end)
}

/// 行の並びから前後の空行を除き、LF で連結する（最後の改行は付けない）。
fn trimmed_content(lines: &[&str]) -> String {
    let is_blank = |l: &&str| trim_eol(l).trim().is_empty();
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

/// 本文を読む。戻り値の Vec は重複した見出し（警告用）。
pub fn parse(body: &str) -> (NodeSections, Vec<SectionKey>) {
    let lines: Vec<&str> = body.split_inclusive('\n').collect();
    let h = find_headings(&lines);
    let read = |key: SectionKey| {
        h.first[index(key)]
            .map(|line| {
                let (s, e) = content_range(&h, line, lines.len());
                trimmed_content(&lines[s..e])
            })
            .unwrap_or_default()
    };
    let sections = NodeSections {
        question: read(SectionKey::Question),
        prediction: read(SectionKey::Prediction),
        gap: read(SectionKey::Gap),
        discussion: read(SectionKey::Discussion),
    };
    (sections, h.duplicated)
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

/// 本文に入れられない内容か（保存する形に改行を正規化したあとで、セクション見出しと同じ行を含む）。
pub fn forbidden_heading(content: &str) -> Option<SectionKey> {
    prepare_content(content).split('\n').find_map(heading_of)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ReplaceError {
    /// 見出しが重複していて、正規形に組み直すと内容が失われる。
    DuplicateHeadings,
}

/// 本文の 1 セクションを差し替えた新しい本文を返す。
/// 4 見出しが揃っていればその行だけ、欠けていれば正規形に組み直す。
pub fn replace(
    body: &str,
    key: SectionKey,
    content: &str,
    eol: &str,
) -> Result<String, ReplaceError> {
    let lines: Vec<&str> = body.split_inclusive('\n').collect();
    let h = find_headings(&lines);
    let content = prepare_content(content);
    let Some(heading_line) = h.first[index(key)].filter(|_| h.first.iter().all(Option::is_some))
    else {
        return rebuild(&lines, &h, key, &content, eol);
    };
    let (start, end) = content_range(&h, heading_line, lines.len());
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

/// 見出しの直後に置く行：内容（あれば）と、最後のセクションでなければ空行 1 つ。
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

/// 正規形：前置き + 4 セクションを規約の順に。
fn rebuild(
    lines: &[&str],
    h: &Headings,
    key: SectionKey,
    content: &str,
    eol: &str,
) -> Result<String, ReplaceError> {
    if !h.duplicated.is_empty() {
        return Err(ReplaceError::DuplicateHeadings);
    }
    let preamble_end = h.all.first().copied().unwrap_or(lines.len());
    let preamble = trimmed_content(&lines[..preamble_end]);
    let current = |k: SectionKey| {
        h.first[index(k)]
            .map(|line| {
                let (s, e) = content_range(h, line, lines.len());
                trimmed_content(&lines[s..e])
            })
            .unwrap_or_default()
    };
    let sections: Vec<(SectionKey, String)> = SectionKey::ALL
        .into_iter()
        .map(|k| {
            (
                k,
                if k == key {
                    content.to_string()
                } else {
                    current(k)
                },
            )
        })
        .collect();
    Ok(render_body(&preamble, &sections, eol))
}

/// 本文の正規形。新規ノードでも使う。
pub fn render_body(preamble: &str, sections: &[(SectionKey, String)], eol: &str) -> String {
    let mut out = eol.to_string();
    if !preamble.is_empty() {
        preamble.split('\n').for_each(|l| {
            out.push_str(l);
            out.push_str(eol);
        });
        out.push_str(eol);
    }
    let last = sections.len().saturating_sub(1);
    sections.iter().enumerate().for_each(|(i, (k, c))| {
        out.push_str(k.heading());
        out.push_str(eol);
        out.push_str(&section_text(c, i == last, eol));
    });
    out
}

/// 空の 4 セクション。
pub fn empty_body(eol: &str) -> String {
    let sections: Vec<(SectionKey, String)> = SectionKey::ALL
        .into_iter()
        .map(|k| (k, String::new()))
        .collect();
    render_body("", &sections, eol)
}

#[cfg(test)]
mod tests {
    use super::*;

    const BODY: &str =
        "\n## 問い\n問いの文。\n\n## 予測\n予測の文。\n\n## 予測とのズレ\n\n## 考察\n";

    #[test]
    fn parses_four_sections_without_surrounding_blank_lines() {
        let (s, dup) = parse(BODY);
        assert_eq!(s.question, "問いの文。");
        assert_eq!(s.prediction, "予測の文。");
        assert_eq!(s.gap, "");
        assert_eq!(s.discussion, "");
        assert!(dup.is_empty());
    }

    #[test]
    fn other_h2_headings_are_content() {
        let body = "## 問い\nA\n## メモ\nB\n\n## 予測\n\n## 予測とのズレ\n## 考察\n";
        let (s, _) = parse(body);
        assert_eq!(s.question, "A\n## メモ\nB");
    }

    #[test]
    fn duplicate_heading_uses_first_and_reports() {
        let body = "## 問い\nA\n## 問い\nB\n## 予測\n## 予測とのズレ\n## 考察\n";
        let (s, dup) = parse(body);
        assert_eq!(s.question, "A");
        assert_eq!(dup, vec![SectionKey::Question]);
    }

    #[test]
    fn replace_middle_section_changes_only_its_lines() {
        let out = replace(BODY, SectionKey::Gap, "ずれた。\n\n2行目", "\n").unwrap();
        assert_eq!(
            out,
            "\n## 問い\n問いの文。\n\n## 予測\n予測の文。\n\n## 予測とのズレ\nずれた。\n\n2行目\n\n## 考察\n"
        );
    }

    #[test]
    fn replace_last_section_has_no_trailing_blank_line() {
        let out = replace(BODY, SectionKey::Discussion, "考えた。\n\n", "\n").unwrap();
        assert!(out.ends_with("## 考察\n考えた。\n"), "{out}");
        let back = replace(&out, SectionKey::Discussion, "", "\n").unwrap();
        assert_eq!(back, BODY);
    }

    #[test]
    fn replace_with_same_content_is_identity() {
        let out = replace(BODY, SectionKey::Prediction, "予測の文。", "\n").unwrap();
        assert_eq!(out, BODY);
    }

    #[test]
    fn replace_handles_heading_without_trailing_newline() {
        let body = "## 問い\n## 予測\n## 予測とのズレ\n## 考察";
        let out = replace(body, SectionKey::Discussion, "x", "\n").unwrap();
        assert_eq!(out, "## 問い\n## 予測\n## 予測とのズレ\n## 考察\nx\n");
    }

    #[test]
    fn missing_heading_rebuilds_normal_form() {
        let body = "前置き\n\n## 予測\n予測\n## 考察\n考察\n";
        let out = replace(body, SectionKey::Gap, "ズレ", "\n").unwrap();
        assert_eq!(
            out,
            "\n前置き\n\n## 問い\n\n## 予測\n予測\n\n## 予測とのズレ\nズレ\n\n## 考察\n考察\n"
        );
    }

    #[test]
    fn rebuild_refuses_when_duplicates_would_be_lost() {
        let body = "## 予測\nA\n## 予測\nB\n";
        assert_eq!(
            replace(body, SectionKey::Gap, "x", "\n"),
            Err(ReplaceError::DuplicateHeadings)
        );
    }

    #[test]
    fn empty_body_matches_convention() {
        assert_eq!(
            empty_body("\n"),
            "\n## 問い\n\n## 予測\n\n## 予測とのズレ\n\n## 考察\n"
        );
    }

    #[test]
    fn normalize_trims_and_unifies_newlines() {
        assert_eq!(normalize("\r\n  a\r\nb  \n\n"), "a\nb");
        assert!(normalize(" \n\t").is_empty());
    }

    #[test]
    fn detects_heading_lines_in_content() {
        assert_eq!(
            forbidden_heading("a\n## 考察\nb"),
            Some(SectionKey::Discussion)
        );
        assert_eq!(forbidden_heading("## 考察メモ"), None);
        assert_eq!(
            forbidden_heading("x\r## 考察\ny"),
            Some(SectionKey::Discussion)
        );
    }
}
