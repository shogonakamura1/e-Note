//! 変更系の操作。すべてプロジェクトのルートを受け取り、最新のスナップショットを返す。
//! ノードは id で指定し、フォルダはスキャン結果から引く（フロントからパスは受け取らない）。

use crate::error::{AppError, AppResult, ErrorCode};
use crate::fm_edit;
use crate::frontmatter::{self, FmValue};
use crate::fsutil::{
    atomic_write, atomic_write_in, is_hidden_name, is_plain_file_name, parse_node_dir_name,
    write_if_unchanged,
};
use crate::model::{
    ExperimentNode, IssueCloseReason, NodeMetaPatch, NodeStatus, NodeType, PredictionState,
    ProjectSnapshot, SectionKey,
};
use crate::reconcile::load_project;
use crate::scan::{CONFIG_YAML, EXPERIMENTS_FILE, NODE_MD, NODES_DIR, SUMMARY_MD, is_image_name};
use crate::sections::{self, ReplaceError};
use crate::templates::{EXPERIMENTS_MD, ROOT_CONFIG};
use base64::Engine;
use serde_norway::Value as Yaml;
use std::fs;
use std::path::{Path, PathBuf};

pub use crate::ops_create::create_node;
pub use crate::ops_delete::{delete_node, delete_node_with};

const MAX_FIGURE_BYTES: u64 = 20 * 1024 * 1024;
const MAX_TITLE_CHARS: usize = 120;

// ---------------------------------------------------------------------------
// 共通

pub(crate) fn find_node<'a>(
    snapshot: &'a ProjectSnapshot,
    id: &str,
) -> AppResult<&'a ExperimentNode> {
    snapshot
        .node(id)
        .ok_or_else(|| AppError::node_not_found(id))
}

pub(crate) fn node_dir_path(root: &Path, node: &ExperimentNode) -> PathBuf {
    root.join(NODES_DIR).join(&node.dir_name)
}

/// id からノードのフォルダ名を引く（全体を読み直さず、`nodes/` のフォルダ名だけを見る）。
/// `known` は直前のスナップショットから分かっているフォルダ名で、まだあればそれを使う。
pub fn resolve_node_dir(root: &Path, node_id: &str, known: Option<&str>) -> AppResult<String> {
    let nodes = root.join(NODES_DIR);
    if let Some(dir) = known.filter(|d| parse_node_dir_name(d).is_some() && nodes.join(d).is_dir())
    {
        return Ok(dir.to_string());
    }
    let read = fs::read_dir(&nodes).map_err(|_| AppError::node_not_found(node_id))?;
    let mut matches: Vec<String> = read
        .filter_map(Result::ok)
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| !is_hidden_name(n))
        .filter(|n| parse_node_dir_name(n).is_some_and(|(num, _)| num == node_id))
        .collect();
    match matches.len() {
        1 => Ok(matches.remove(0)),
        _ => Err(AppError::node_not_found(node_id)),
    }
}

const WRITE_ATTEMPTS: usize = 3;

/// node.md を読み、`edit` で作った新しいテキストを書く（変わらなければ書かない）。
/// 読んでから書くまでに外部で書き換えられていたら、読み直して編集をかけ直す。
pub(crate) fn rewrite_node_md(
    root: &Path,
    node: &ExperimentNode,
    edit: impl Fn(&str) -> AppResult<String>,
) -> AppResult<()> {
    rewrite_file(root, &node_dir_path(root, node).join(NODE_MD), edit).map(|_| ())
}

/// `rewrite_node_md` の本体。書いたら (書く前, 書いた後) のテキストを返す（変わらなければ None）。
pub(crate) fn rewrite_file(
    root: &Path,
    path: &Path,
    edit: impl Fn(&str) -> AppResult<String>,
) -> AppResult<Option<(String, String)>> {
    for _ in 0..WRITE_ATTEMPTS {
        let text = fs::read_to_string(path).map_err(|e| AppError::io("読み込み", path, e))?;
        let new_text = edit(&text)?;
        if new_text == text {
            return Ok(None);
        }
        if write_if_unchanged(root, path, &text, &new_text)? {
            return Ok(Some((text, new_text)));
        }
    }
    Err(AppError::new(
        ErrorCode::Io,
        "node.md が外部で書き換えられ続けているため保存できませんでした。少し待ってからもう一度保存してください。",
    ))
}

/// frontmatter を検証つきで差し替える。想定外の書式なら書かずに `parse` エラー。
pub(crate) fn set_keys_or_err(text: &str, updates: &[(&str, FmValue)]) -> AppResult<String> {
    fm_edit::apply_verified(text, updates).map_err(|e| AppError::parse(e.message()))
}

/// タイトル：前後空白を除いて 1〜120 文字、改行なし。
pub(crate) fn validate_title(title: &str) -> AppResult<String> {
    let t = title.trim();
    if t.is_empty() {
        return Err(AppError::invalid("タイトルを入力してください。"));
    }
    if t.contains(['\n', '\r']) {
        return Err(AppError::invalid("タイトルに改行は入れられません。"));
    }
    if t.chars().count() > MAX_TITLE_CHARS {
        return Err(AppError::invalid(format!(
            "タイトルは {MAX_TITLE_CHARS} 文字以内にしてください。"
        )));
    }
    Ok(t.to_string())
}

/// 前後空白を除き、空なら None。
fn optional_text(s: &str) -> Option<String> {
    let t = s.trim();
    (!t.is_empty()).then(|| t.to_string())
}

/// 子ノードの初期 config：親の config.yaml のバイト列、無ければ推奨カテゴリの雛形。
pub(crate) fn inherited_config(root: &Path, parent: Option<&ExperimentNode>) -> AppResult<Vec<u8>> {
    let Some(parent) = parent else {
        return Ok(ROOT_CONFIG.as_bytes().to_vec());
    };
    let path = node_dir_path(root, parent).join(CONFIG_YAML);
    match fs::read(&path) {
        Ok(bytes) => Ok(bytes),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ROOT_CONFIG.as_bytes().to_vec()),
        Err(e) => Err(AppError::io("読み込み", &path, e)),
    }
}

// ---------------------------------------------------------------------------
// save_section

pub fn save_section(
    root: &Path,
    node_id: &str,
    section: &str,
    content: &str,
    now: &str,
) -> AppResult<ProjectSnapshot> {
    let key = SectionKey::parse(section)
        .ok_or_else(|| AppError::invalid(format!("「{section}」という欄はありません。")))?;
    let snapshot = load_project(root, now)?;
    let node = find_node(&snapshot, node_id)?;
    if node.meta.is_issue() && key != SectionKey::Question {
        return Err(AppError::invalid(format!(
            "issue ノードには「{}」はありません。内容は「問い」に書いてください。",
            key.label()
        )));
    }
    if node.meta.is_start() && key != SectionKey::Question {
        return Err(AppError::invalid(
            "出発点に書けるのは「なぜここから始めるか」（問い）だけです。",
        ));
    }
    if key == SectionKey::Prediction
        && matches!(
            node.prediction_state,
            PredictionState::Locked | PredictionState::Tampered
        )
    {
        return Err(AppError::new(
            ErrorCode::PredictionLocked,
            "予測は結果が入った時点でロックされているため、書き換えられません。",
        ));
    }
    if let Some(h) = sections::forbidden_heading(content) {
        return Err(AppError::invalid(format!(
            "本文に見出しと同じ行「{}」は書けません。別の書き方にしてください。",
            h.heading()
        )));
    }
    rewrite_node_md(root, node, |text| replace_section_in(text, key, content))?;
    load_project(root, now)
}

fn replace_section_in(text: &str, key: SectionKey, content: &str) -> AppResult<String> {
    let (_, body_start) = frontmatter::split(text).ok_or_else(|| {
        AppError::parse("node.md の frontmatter が見つかりません。先頭の --- を確認してください。")
    })?;
    let eol = frontmatter::line_ending(text);
    let body = sections::replace(&text[body_start..], key, content, eol).map_err(|e| match e {
        ReplaceError::DuplicateHeadings => AppError::parse(format!(
            "node.md の見出しが重複していて「{}」を安全に保存できません。エディタで見出しを直してください。",
            key.label()
        )),
    })?;
    Ok(format!("{}{body}", &text[..body_start]))
}

// ---------------------------------------------------------------------------
// update_node_meta

pub fn update_node_meta(
    root: &Path,
    node_id: &str,
    patch: &NodeMetaPatch,
    now: &str,
) -> AppResult<ProjectSnapshot> {
    let snapshot = load_project(root, now)?;
    let node = find_node(&snapshot, node_id)?;
    if node.meta.is_start() {
        reject_non_title_fields(patch)?;
    }
    let mut updates = common_updates(patch)?;
    updates.extend(match node.meta.node_type {
        NodeType::Experiment => experiment_updates(&snapshot, node, patch)?,
        NodeType::Issue => issue_updates(node, patch, now)?,
        NodeType::Start => Vec::new(),
    });
    if !updates.is_empty() {
        rewrite_node_md(root, node, |text| set_keys_or_err(text, &updates))?;
    }
    load_project(root, now)
}

/// 出発点で変えられるのはタイトルだけ。
fn reject_non_title_fields(patch: &NodeMetaPatch) -> AppResult<()> {
    let NodeMetaPatch {
        title: _,
        rationale,
        diff_override_reason,
        status,
        closes,
        issue_state,
    } = patch;
    if rationale.is_some()
        || diff_override_reason.is_some()
        || status.is_some()
        || closes.is_some()
        || issue_state.is_some()
    {
        return Err(AppError::invalid(
            "出発点で変えられるのはタイトルだけです。",
        ));
    }
    Ok(())
}

/// experiment・issue に共通の項目：title / rationale（start は title だけ）。
fn common_updates(patch: &NodeMetaPatch) -> AppResult<Vec<(&'static str, FmValue)>> {
    let mut updates = Vec::new();
    if let Some(title) = &patch.title {
        updates.push((
            "title",
            frontmatter::string_value(Some(&validate_title(title)?)),
        ));
    }
    if let Some(r) = &patch.rationale {
        updates.push((
            "rationale",
            frontmatter::string_value(optional_text(r).as_deref()),
        ));
    }
    Ok(updates)
}

/// experiment だけの項目：diffOverrideReason / status / closes。issueState は受け付けない。
fn experiment_updates(
    snapshot: &ProjectSnapshot,
    node: &ExperimentNode,
    patch: &NodeMetaPatch,
) -> AppResult<Vec<(&'static str, FmValue)>> {
    if patch.issue_state.is_some() {
        return Err(AppError::invalid(
            "開く・閉じるは issue ノードだけの操作です。",
        ));
    }
    let mut updates = Vec::new();
    if let Some(r) = &patch.diff_override_reason {
        let v = optional_text(r);
        updates.push((
            "diff_override_reason",
            frontmatter::string_value(v.as_deref()),
        ));
    }
    if let Some(s) = &patch.status {
        let status = validate_manual_status(node, s)?;
        updates.push(("status", frontmatter::plain_value(status.as_str())));
    }
    if let Some(closes) = patch.closes {
        let parent_is_issue = node
            .meta
            .parent
            .as_deref()
            .and_then(|p| snapshot.node(p))
            .is_some_and(|p| p.meta.is_issue());
        if closes && !parent_is_issue {
            return Err(AppError::invalid(
                "issue から作った実験だけが、考察済みになったときに issue を閉じられます。",
            ));
        }
        updates.push((
            "closes",
            frontmatter::plain_value(frontmatter::bool_str(closes)),
        ));
    }
    Ok(updates)
}

/// issue だけの項目：issueState。実験の項目は受け付けない。
fn issue_updates(
    node: &ExperimentNode,
    patch: &NodeMetaPatch,
    now: &str,
) -> AppResult<Vec<(&'static str, FmValue)>> {
    if patch.diff_override_reason.is_some() || patch.status.is_some() || patch.closes.is_some() {
        return Err(AppError::invalid(format!(
            "{} は issue ノードです。対照チェックの理由・ステータス・Closes は実験ノードだけの項目です。",
            node.id
        )));
    }
    let Some(state) = &patch.issue_state else {
        return Ok(Vec::new());
    };
    match (state.status.as_str(), state.reason.as_deref()) {
        ("open", _) => Ok(frontmatter::issue_state_updates(
            NodeStatus::Open,
            None,
            None,
            None,
        )),
        ("closed", Some(r)) => {
            let reason = IssueCloseReason::parse(r).ok_or_else(|| {
                AppError::invalid(
                    "閉じる理由は completed（解決した）か not_planned（やらない）です。",
                )
            })?;
            // 手で閉じたときは closed_by を空にする（自動で閉じた実験の id は入れない）。
            Ok(frontmatter::issue_state_updates(
                NodeStatus::Closed,
                Some(now),
                None,
                Some(reason),
            ))
        }
        ("closed", None) => Err(AppError::invalid("閉じる理由を選んでください。")),
        (other, _) => Err(AppError::invalid(format!(
            "issue の状態「{other}」はありません（open / closed）。"
        ))),
    }
}

fn validate_manual_status(node: &ExperimentNode, s: &str) -> AppResult<NodeStatus> {
    let status = NodeStatus::parse(s)
        .filter(|st| st.is_manual())
        .ok_or_else(|| {
            AppError::invalid("手で選べるステータスは draft / planned / running だけです。")
        })?;
    if node.has_results {
        return Err(AppError::invalid(
            "結果が入ったあとのステータスはアプリが決めます。「予測とのズレ」「考察」を書くと考察済みになります。",
        ));
    }
    Ok(status)
}

// ---------------------------------------------------------------------------
// config / summary / EXPERIMENTS.md

pub fn save_config(
    root: &Path,
    node_id: &str,
    content: &str,
    now: &str,
) -> AppResult<ProjectSnapshot> {
    let snapshot = load_project(root, now)?;
    let node = find_node(&snapshot, node_id)?;
    if !node.meta.has_config() {
        return Err(AppError::invalid(
            "issue ノードには条件（config.yaml）がありません。issue から実験を作って、その実験で設定してください。",
        ));
    }
    match serde_norway::from_str::<Yaml>(content) {
        Ok(Yaml::Mapping(_) | Yaml::Null) => {}
        Ok(_) => {
            return Err(AppError::parse(
                "config.yaml のいちばん外側は「キー: 値」の並びにしてください。保存していません。",
            ));
        }
        Err(e) => {
            return Err(AppError::parse(format!(
                "YAML として読めないため保存していません（{e}）。"
            )));
        }
    }
    atomic_write_in(
        root,
        &node_dir_path(root, node).join(CONFIG_YAML),
        content.as_bytes(),
    )?;
    load_project(root, now)
}

pub fn save_summary(
    root: &Path,
    node_id: &str,
    content: &str,
    now: &str,
) -> AppResult<ProjectSnapshot> {
    let snapshot = load_project(root, now)?;
    let node = find_node(&snapshot, node_id)?;
    if node.meta.is_issue() {
        return Err(AppError::invalid(
            "issue ノードには結果のサマリはありません。issue から作った実験に書いてください。",
        ));
    }
    if node.meta.is_start() {
        return Err(AppError::invalid("出発点には結果のサマリはありません。"));
    }
    atomic_write_in(
        root,
        &node_dir_path(root, node).join(SUMMARY_MD),
        content.as_bytes(),
    )?;
    load_project(root, now)
}

pub fn generate_experiments_md(
    root: &Path,
    overwrite: bool,
    now: &str,
) -> AppResult<ProjectSnapshot> {
    let path = root.join(EXPERIMENTS_FILE);
    match fs::read(&path) {
        Ok(bytes) if bytes == EXPERIMENTS_MD.as_bytes() => return load_project(root, now),
        Ok(_) if !overwrite => {
            return Err(AppError::new(
                ErrorCode::AlreadyExists,
                "EXPERIMENTS.md は内容が違うため上書きしていません。上書きするときは確認してから実行してください。",
            ));
        }
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => return Err(AppError::io("読み込み", &path, e)),
    }
    atomic_write_in(root, &path, EXPERIMENTS_MD.as_bytes())?;
    load_project(root, now)
}

// ---------------------------------------------------------------------------
// figures

/// figures/ 内の画像を data URL で返す。`dir_name` は `resolve_node_dir` で引いたノードのフォルダ名。
pub fn read_figure(root: &Path, dir_name: &str, file_name: &str) -> AppResult<String> {
    if !is_plain_file_name(file_name) || !is_image_name(file_name) {
        return Err(AppError::invalid(
            "画像のファイル名（png / jpg / jpeg / gif / webp）を指定してください。",
        ));
    }
    if parse_node_dir_name(dir_name).is_none() {
        return Err(AppError::invalid(format!(
            "{dir_name} はノードのフォルダ名ではありません。"
        )));
    }
    let path = root
        .join(NODES_DIR)
        .join(dir_name)
        .join("figures")
        .join(file_name);
    let real = fs::canonicalize(&path)
        .map_err(|_| AppError::not_found(format!("図 {file_name} が見つかりません。")))?;
    let real_root = fs::canonicalize(root).map_err(|e| AppError::io("読み込み", root, e))?;
    let meta = fs::metadata(&real).map_err(|e| AppError::io("読み込み", &path, e))?;
    if !real.starts_with(&real_root) || !meta.is_file() {
        return Err(AppError::not_found(format!(
            "図 {file_name} が見つかりません。"
        )));
    }
    if meta.len() > MAX_FIGURE_BYTES {
        return Err(AppError::invalid(format!(
            "図 {file_name} が 20MB を超えているため表示できません。"
        )));
    }
    let bytes = fs::read(&real).map_err(|e| AppError::io("読み込み", &path, e))?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{};base64,{encoded}", image_mime(file_name)))
}

fn image_mime(name: &str) -> &'static str {
    let ext = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    match ext.as_str() {
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        _ => "image/jpeg",
    }
}

/// 書き出した Markdown を保存する（保存先は人間がダイアログで選んだパス）。
pub fn write_export(path: &Path, content: &str) -> AppResult<()> {
    atomic_write(path, content.as_bytes())
}
