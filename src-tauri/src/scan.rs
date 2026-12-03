//! プロジェクトフォルダ → `ProjectSnapshot` + issues。読むだけで書かない。

use crate::error::{AppError, AppResult};
use crate::frontmatter;
use crate::fsutil::{is_hidden_name, natural_cmp, parse_node_dir_name, rel_path};
use crate::model::{
    ConfigTemplate, ExperimentNode, ExperimentsMdState, GateState, NodeMeta, NodeSections,
    NodeType, PredictionState, ProjectIssue, ProjectSnapshot, RunData,
};
use crate::reconcile::derive_states;
use crate::sections::{self, HeadingSet};
use crate::templates::EXPERIMENTS_MD;
use crate::yaml_value::{scalar_to_string, yaml_to_json};
use serde_norway::Value as Yaml;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

pub const NODES_DIR: &str = "nodes";
pub const NODE_MD: &str = "node.md";
pub const CONFIG_YAML: &str = "config.yaml";
pub const SUMMARY_MD: &str = "summary.md";
/// Claude がまとめた「実行した内容」。experiment だけ。
pub const RUN_NOTES_MD: &str = "run-notes.md";
pub const TEMPLATE_YAML: &str = "config.template.yaml";
pub const EXPERIMENTS_FILE: &str = "EXPERIMENTS.md";
const IMAGE_EXTS: [&str; 5] = ["png", "jpg", "jpeg", "gif", "webp"];
/// node.md / config.yaml / summary.md / run-notes.md / metrics.json をこれより大きければ読まない。
pub const MAX_TEXT_BYTES: u64 = 5 * 1024 * 1024;

/// サイズ上限つきでテキストを読む。無ければ Ok(None)、大きすぎる・読めないときは説明つきの Err。
fn read_text(path: &Path, label: &str) -> Result<Option<String>, String> {
    let meta = match fs::metadata(path) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("{label} を読めません（{e}）")),
    };
    if meta.len() > MAX_TEXT_BYTES {
        return Err(format!(
            "{label} が 5MB を超えているため読みません（{} バイト）",
            meta.len()
        ));
    }
    fs::read_to_string(path)
        .map(Some)
        .map_err(|e| format!("{label} を読めません（{e}）"))
}

/// スキャン結果。`files` は reconcile が書き換えるための node.md の生テキスト（id → ファイル）。
pub struct ScanOutput {
    pub snapshot: ProjectSnapshot,
    pub files: HashMap<String, NodeFile>,
}

pub struct NodeFile {
    pub path: PathBuf,
    pub text: String,
}

pub fn scan(root: &Path) -> AppResult<ScanOutput> {
    if !root.is_dir() {
        return Err(AppError::not_found(format!(
            "{} はフォルダではありません。プロジェクトフォルダを選び直してください。",
            root.display()
        )));
    }
    let mut issues = Vec::new();
    let (template, template_exists) = read_template(root, &mut issues);
    let (nodes, files) = scan_nodes(root, &mut issues)?;
    check_parents(&nodes, &mut issues);
    let snapshot = ProjectSnapshot {
        revision: 0,
        root: root.to_string_lossy().into_owned(),
        name: root
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        template,
        template_exists,
        nodes,
        issues,
        experiments_md: experiments_md_state(root),
    };
    Ok(ScanOutput { snapshot, files })
}

fn experiments_md_state(root: &Path) -> ExperimentsMdState {
    match fs::read(root.join(EXPERIMENTS_FILE)) {
        Err(_) => ExperimentsMdState::Missing,
        Ok(bytes) if bytes == EXPERIMENTS_MD.as_bytes() => ExperimentsMdState::Current,
        Ok(_) => ExperimentsMdState::Outdated,
    }
}

// ---------------------------------------------------------------------------
// config.template.yaml

fn read_template(root: &Path, issues: &mut Vec<ProjectIssue>) -> (ConfigTemplate, bool) {
    let path = root.join(TEMPLATE_YAML);
    let text = match fs::read_to_string(&path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return (ConfigTemplate::default(), false);
        }
        Err(e) => {
            issues.push(ProjectIssue::error(
                None,
                TEMPLATE_YAML,
                format!("読めません（{e}）"),
            ));
            return (ConfigTemplate::default(), true);
        }
    };
    match serde_norway::from_str::<Yaml>(&text) {
        Ok(value) => (template_from(&value, issues), true),
        Err(e) => {
            issues.push(ProjectIssue::error(
                None,
                TEMPLATE_YAML,
                format!("YAML として読めません（{e}）"),
            ));
            (ConfigTemplate::default(), true)
        }
    }
}

fn template_from(value: &Yaml, issues: &mut Vec<ProjectIssue>) -> ConfigTemplate {
    let mut list = |key: &str| -> Vec<String> {
        match value.get(key) {
            None | Some(Yaml::Null) => Vec::new(),
            Some(Yaml::Sequence(seq)) => seq.iter().filter_map(scalar_to_string).collect(),
            Some(_) => {
                issues.push(ProjectIssue::warning(
                    None,
                    TEMPLATE_YAML,
                    format!("{key} はキー名のリストにしてください"),
                ));
                Vec::new()
            }
        }
    };
    ConfigTemplate {
        required: list("required"),
        ignore_in_diff: list("ignore_in_diff"),
        env_keys: list("env_keys"),
    }
}

// ---------------------------------------------------------------------------
// nodes/

type ScannedNodes = (Vec<ExperimentNode>, HashMap<String, NodeFile>);

fn scan_nodes(root: &Path, issues: &mut Vec<ProjectIssue>) -> AppResult<ScannedNodes> {
    let nodes_dir = root.join(NODES_DIR);
    let mut nodes: Vec<ExperimentNode> = Vec::new();
    let mut files = HashMap::new();
    if !nodes_dir.is_dir() {
        return Ok((nodes, files));
    }
    for (name, path) in list_entries(&nodes_dir, issues, root)? {
        let rel = rel_path(root, &path);
        if !path.is_dir() {
            issues.push(ProjectIssue::warning(
                None,
                &rel,
                "nodes/ 直下のファイルは読みません。ノードはフォルダにしてください",
            ));
            continue;
        }
        let Some((node, file)) = read_node(root, &path, &name, issues) else {
            continue;
        };
        if nodes.iter().any(|n| n.id == node.id) {
            issues.push(ProjectIssue::error(
                Some(&node.id),
                &rel,
                format!(
                    "id {} が他のノードと重複しています。このフォルダは読みません",
                    node.id
                ),
            ));
            continue;
        }
        files.insert(node.id.clone(), file);
        nodes.push(node);
    }
    nodes.sort_by(|a, b| a.id.cmp(&b.id));
    Ok((nodes, files))
}

/// フォルダ直下の隠しでないエントリを名前順に。名前が UTF-8 でなければ issue。
fn list_entries(
    dir: &Path,
    issues: &mut Vec<ProjectIssue>,
    root: &Path,
) -> AppResult<Vec<(String, PathBuf)>> {
    let read = fs::read_dir(dir).map_err(|e| AppError::io("読み込み", dir, e))?;
    let mut entries = Vec::new();
    for entry in read {
        let entry = entry.map_err(|e| AppError::io("読み込み", dir, e))?;
        let path = entry.path();
        match entry.file_name().into_string() {
            Ok(name) if is_hidden_name(&name) => {}
            Ok(name) => entries.push((name, path)),
            Err(_) => issues.push(ProjectIssue::error(
                None,
                &rel_path(root, &path),
                "名前に使えない文字が含まれています",
            )),
        }
    }
    entries.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(entries)
}

fn read_node(
    root: &Path,
    dir: &Path,
    dir_name: &str,
    issues: &mut Vec<ProjectIssue>,
) -> Option<(ExperimentNode, NodeFile)> {
    let Some((number, slug)) = parse_node_dir_name(dir_name) else {
        issues.push(ProjectIssue::error(
            None,
            &rel_path(root, dir),
            "フォルダ名は「4桁の番号-スラッグ」（例: 0002-list-format、小文字英数字とハイフン）にしてください",
        ));
        return None;
    };
    let md_path = dir.join(NODE_MD);
    let md_rel = rel_path(root, &md_path);
    let text = read_node_md(&md_path, &md_rel, issues)?;
    let (meta, body) = parse_node_md(&text, number, slug, &md_rel, issues)?;
    if meta.id != number {
        issues.push(ProjectIssue::warning(
            Some(&meta.id),
            &md_rel,
            format!(
                "frontmatter の id（{}）がフォルダ名の番号（{number}）と違います。frontmatter の id を使います",
                meta.id
            ),
        ));
    }
    let (sections, duplicated) = sections::parse(&body, &HeadingSet::for_meta(&meta));
    duplicated.iter().for_each(|heading| {
        issues.push(ProjectIssue::warning(
            Some(&meta.id),
            &md_rel,
            format!("見出し「{heading}」が 2 回以上あります。最初のものを使います"),
        ));
    });
    let node = build_node(root, dir, dir_name, meta, sections, issues);
    Some((
        node,
        NodeFile {
            path: md_path,
            text,
        },
    ))
}

fn read_node_md(md_path: &Path, md_rel: &str, issues: &mut Vec<ProjectIssue>) -> Option<String> {
    let msg = match read_text(md_path, NODE_MD) {
        Ok(Some(t)) => return Some(t),
        Ok(None) => "node.md がありません".to_string(),
        Err(msg) => msg,
    };
    issues.push(ProjectIssue::error(None, md_rel, msg));
    None
}

/// node.md 以外のファイル（config / summary / run-notes / runs / figures）を読み、表示用の状態を計算する。
fn build_node(
    root: &Path,
    dir: &Path,
    dir_name: &str,
    meta: NodeMeta,
    sections: NodeSections,
    issues: &mut Vec<ProjectIssue>,
) -> ExperimentNode {
    let id = meta.id.clone();
    warn_unread_extras(root, dir, &id, meta.node_type, issues);
    let config = if meta.has_config() {
        read_config(root, dir, &id, issues)
    } else {
        ConfigRead::none()
    };
    let runs = if meta.is_experiment() {
        read_runs(root, dir, &id, issues)
    } else {
        Vec::new()
    };
    let summary = if meta.is_start() {
        None
    } else {
        read_side_text(root, dir, &id, SUMMARY_MD, issues)
    };
    // 実行の記録は見せるだけ。結果が入ったかには数えない
    let run_notes = if meta.is_experiment() {
        read_side_text(root, dir, &id, RUN_NOTES_MD, issues)
    } else {
        None
    };
    // 結果＝数値（runs/ の metrics.json）か、文章（summary.md に中身がある）。数値で測らない実験は文章で結果を書く
    let has_text_result =
        meta.is_experiment() && summary.as_deref().is_some_and(|s| !s.trim().is_empty());
    let has_results = runs.iter().any(|r| r.metrics.is_some()) || has_text_result;
    derive_states(ExperimentNode {
        id: id.clone(),
        dir_name: dir_name.to_string(),
        meta,
        sections,
        config_raw: config.raw,
        config: config.value,
        config_error: config.error,
        summary,
        run_notes,
        runs,
        figures: read_figures(dir),
        has_results,
        prediction_state: PredictionState::Open,
        gate: GateState::Required,
    })
}

/// issue は config.yaml・runs/ を、start は runs/・summary.md を持たない。
/// 置かれていたら読まずに知らせる（AI が結果を置き間違えたなど）。
fn warn_unread_extras(
    root: &Path,
    dir: &Path,
    id: &str,
    node_type: NodeType,
    issues: &mut Vec<ProjectIssue>,
) {
    let (kind, extras, hint) = match node_type {
        NodeType::Experiment => return,
        NodeType::Issue => (
            "issue ノード",
            [("runs", "結果"), (CONFIG_YAML, "条件")],
            "結果や条件は issue から作った実験ノードに置いてください",
        ),
        NodeType::Start => (
            "出発点",
            [("runs", "結果"), (SUMMARY_MD, "サマリ")],
            "結果やサマリは出発点から作った実験ノードに置いてください",
        ),
    };
    for (name, what) in extras {
        let path = dir.join(name);
        if path.exists() {
            issues.push(ProjectIssue::warning(
                Some(id),
                &rel_path(root, &path),
                format!("{kind}の{what}（{name}）は読みません。{hint}"),
            ));
        }
    }
}

fn parse_node_md(
    text: &str,
    number: &str,
    slug: &str,
    md_rel: &str,
    issues: &mut Vec<ProjectIssue>,
) -> Option<(NodeMeta, String)> {
    let Some((yaml, body_start)) = frontmatter::split(text) else {
        issues.push(ProjectIssue::error(
            None,
            md_rel,
            "frontmatter（先頭の --- で囲んだ部分）がありません",
        ));
        return None;
    };
    match frontmatter::parse_meta(&yaml, number, slug) {
        Ok((meta, warnings)) => {
            warnings.into_iter().for_each(|w| {
                issues.push(ProjectIssue::warning(Some(&meta.id), md_rel, w));
            });
            Some((meta, text[body_start..].to_string()))
        }
        Err(e) => {
            issues.push(ProjectIssue::error(
                None,
                md_rel,
                format!("frontmatter を読めません（{e}）"),
            ));
            None
        }
    }
}

struct ConfigRead {
    raw: Option<String>,
    value: Option<serde_json::Value>,
    error: Option<String>,
}

impl ConfigRead {
    fn none() -> Self {
        Self {
            raw: None,
            value: None,
            error: None,
        }
    }
}

fn read_config(root: &Path, dir: &Path, id: &str, issues: &mut Vec<ProjectIssue>) -> ConfigRead {
    let path = dir.join(CONFIG_YAML);
    let rel = rel_path(root, &path);
    let raw = match read_text(&path, CONFIG_YAML) {
        Ok(Some(t)) => t,
        Ok(None) => {
            return ConfigRead {
                raw: None,
                value: None,
                error: None,
            };
        }
        Err(msg) => {
            issues.push(ProjectIssue::error(Some(id), &rel, msg.clone()));
            return ConfigRead {
                raw: None,
                value: None,
                error: Some(msg),
            };
        }
    };
    match serde_norway::from_str::<Yaml>(&raw) {
        Ok(v) => ConfigRead {
            raw: Some(raw),
            value: Some(yaml_to_json(&v)),
            error: None,
        },
        Err(e) => {
            let msg = format!("YAML として読めません（{e}）");
            issues.push(ProjectIssue::error(
                Some(id),
                &rel,
                format!("config.yaml が{msg}"),
            ));
            ConfigRead {
                raw: Some(raw),
                value: None,
                error: Some(msg),
            }
        }
    }
}

/// ノードのフォルダ直下のテキスト（summary.md / run-notes.md）。無ければ None、読めなければ警告。
fn read_side_text(
    root: &Path,
    dir: &Path,
    id: &str,
    name: &str,
    issues: &mut Vec<ProjectIssue>,
) -> Option<String> {
    let path = dir.join(name);
    match read_text(&path, name) {
        Ok(t) => t,
        Err(msg) => {
            issues.push(ProjectIssue::warning(Some(id), &rel_path(root, &path), msg));
            None
        }
    }
}

fn read_figures(dir: &Path) -> Vec<String> {
    let Ok(read) = fs::read_dir(dir.join("figures")) else {
        return Vec::new();
    };
    let mut names: Vec<String> = read
        .filter_map(Result::ok)
        .filter(|e| e.path().is_file())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| !is_hidden_name(n) && is_image_name(n))
        .collect();
    names.sort_by(|a, b| natural_cmp(a, b));
    names
}

pub fn is_image_name(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| IMAGE_EXTS.contains(&e.to_ascii_lowercase().as_str()))
}

// ---------------------------------------------------------------------------
// runs/

fn read_runs(root: &Path, dir: &Path, id: &str, issues: &mut Vec<ProjectIssue>) -> Vec<RunData> {
    let Ok(read) = fs::read_dir(dir.join("runs")) else {
        return Vec::new();
    };
    let mut run_dirs: Vec<(String, PathBuf)> = read
        .filter_map(Result::ok)
        .filter(|e| e.path().is_dir())
        .filter_map(|e| e.file_name().into_string().ok().map(|n| (n, e.path())))
        .filter(|(n, _)| !is_hidden_name(n))
        .collect();
    run_dirs.sort_by(|a, b| natural_cmp(&a.0, &b.0));
    run_dirs
        .into_iter()
        .map(|(name, path)| read_run(root, &path, name, id, issues))
        .collect()
}

fn read_run(
    root: &Path,
    run_dir: &Path,
    name: String,
    id: &str,
    issues: &mut Vec<ProjectIssue>,
) -> RunData {
    let path = run_dir.join("metrics.json");
    let has_outputs = run_dir.join("outputs").is_dir();
    // 空の metrics.json は「まだ結果が無い」（実行開始時にファイルだけ作るスクリプトで予測をロックしない）。
    // 大きすぎる・読めないものも結果としては数えず、error だけ付ける。
    let (metrics, error) = match read_text(&path, "metrics.json") {
        Ok(None) => (None, None),
        Ok(Some(text)) if text.trim().is_empty() => (None, None),
        Ok(Some(text)) => {
            let (m, err) = parse_metrics(&text);
            (Some(m), err)
        }
        Err(msg) => (None, Some(msg)),
    };
    if let Some(msg) = &error {
        issues.push(ProjectIssue::warning(
            Some(id),
            &rel_path(root, &path),
            msg.clone(),
        ));
    }
    RunData {
        name,
        metrics,
        error,
        has_outputs,
    }
}

/// `{"metrics": {...}}` の数値の指標を読む。問題があれば説明を返す（読めた数値は返す）。
pub fn parse_metrics(text: &str) -> (serde_json::Map<String, serde_json::Value>, Option<String>) {
    let shape_error = "metrics.json は {\"metrics\": {\"指標名\": 数値}} の形にしてください";
    let value: serde_json::Value = match serde_json::from_str(text) {
        Ok(v) => v,
        Err(e) => {
            return (
                serde_json::Map::new(),
                Some(format!("metrics.json が JSON として読めません（{e}）")),
            );
        }
    };
    let Some(map) = value.get("metrics").and_then(|m| m.as_object()) else {
        return (serde_json::Map::new(), Some(shape_error.to_string()));
    };
    let (numbers, others): (Vec<_>, Vec<_>) = map.iter().partition(|(_, v)| v.is_number());
    let metrics = numbers
        .into_iter()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    let error = (!others.is_empty()).then(|| {
        let keys: Vec<&str> = others.iter().map(|(k, _)| k.as_str()).collect();
        format!("数値でない指標は読みません: {}", keys.join(", "))
    });
    (metrics, error)
}

// ---------------------------------------------------------------------------
// 親子の検査

fn check_parents(nodes: &[ExperimentNode], issues: &mut Vec<ProjectIssue>) {
    let parents: HashMap<&str, Option<&str>> = nodes
        .iter()
        .map(|n| (n.id.as_str(), n.meta.parent.as_deref()))
        .collect();
    let type_of = |id: &str| nodes.iter().find(|n| n.id == id).map(|n| n.meta.node_type);
    for node in nodes {
        let path = format!("{NODES_DIR}/{}/{NODE_MD}", node.dir_name);
        match node.meta.parent.as_deref() {
            None => {}
            Some(p) if node.meta.is_start() => issues.push(ProjectIssue::warning(
                Some(&node.id),
                &path,
                format!("出発点は親を持てません（parent に {p} が書かれています）"),
            )),
            Some(p) if !parents.contains_key(p) => issues.push(ProjectIssue::warning(
                Some(&node.id),
                &path,
                format!("親ノード {p} が見つかりません。ルートとして表示します"),
            )),
            Some(_) if in_cycle(&node.id, &parents) => issues.push(ProjectIssue::warning(
                Some(&node.id),
                &path,
                "親子関係が循環しています。ルートとして表示します",
            )),
            Some(p) if node.meta.is_issue() && type_of(p) == Some(NodeType::Issue) => {
                issues.push(ProjectIssue::warning(
                    Some(&node.id),
                    &path,
                    format!("issue の下に issue は置けません（親 {p} も issue です）"),
                ))
            }
            Some(p) if node.meta.is_issue() && type_of(p) == Some(NodeType::Start) => {
                issues.push(ProjectIssue::warning(
                    Some(&node.id),
                    &path,
                    format!("出発点の下に issue は置けません（親 {p} は出発点です）"),
                ))
            }
            Some(_) => {}
        }
    }
}

fn in_cycle(start: &str, parents: &HashMap<&str, Option<&str>>) -> bool {
    let mut seen = HashSet::new();
    let mut current = start;
    while let Some(Some(p)) = parents.get(current) {
        if *p == start {
            return true;
        }
        if !seen.insert(*p) {
            return false;
        }
        current = p;
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn metrics_keep_numbers_and_report_others() {
        let (m, err) = parse_metrics(r#"{"metrics":{"b":1,"a":0.5,"c":"x"}}"#);
        assert_eq!(m.keys().collect::<Vec<_>>(), vec!["b", "a"]);
        assert!(err.unwrap().contains('c'));
        let (m, err) = parse_metrics("{oops");
        assert!(m.is_empty() && err.is_some());
        let (_, err) = parse_metrics(r#"{"accuracy":1}"#);
        assert!(err.is_some());
    }

    #[test]
    fn cycle_detection_finds_loops_only() {
        let parents: HashMap<&str, Option<&str>> = [
            ("1", None),
            ("2", Some("1")),
            ("3", Some("4")),
            ("4", Some("3")),
            ("5", Some("3")),
            ("6", Some("6")),
        ]
        .into_iter()
        .collect();
        assert!(!in_cycle("2", &parents));
        assert!(in_cycle("3", &parents));
        assert!(!in_cycle("5", &parents));
        assert!(in_cycle("6", &parents));
    }
}
