//! ノード作成（子ノードゲートと親への skip の記録を含む）。docs/architecture.md 3.4 create_node。

use crate::error::{AppError, AppResult, ErrorCode};
use crate::frontmatter::{self, FmValue};
use crate::fsutil::{
    atomic_write_in, is_hidden_name, is_valid_slug, leading_number, write_new_synced,
};
use crate::layout::Layout;
use crate::model::{
    CreateNodeInput, CreateNodeResult, ExperimentNode, GateState, NodeMeta, NodeStatus, NodeType,
    ParentSkipInput, ProjectSnapshot, SkipInfo, SkipTriggerType,
};
use crate::ops::{find_node, inherited_config, rewrite_node_md, set_keys_or_err, validate_title};
use crate::reconcile::load_project;
use crate::scan::{CONFIG_YAML, NODE_MD, NODES_DIR, TEMPLATE_YAML};
use crate::sections::{self, HeadingSet};
use crate::templates::DEFAULT_CONFIG_TEMPLATE;
use std::fs;
use std::path::Path;

const MAX_NODE_NUMBER: u32 = 9999;

/// 検証済みの入力。
struct NewNode {
    title: String,
    slug: String,
    /// issue では任意。start では書かない（None）。
    rationale: Option<String>,
    node_type: NodeType,
    /// issue・start の本文（`## 問い`）。experiment では空。
    body: String,
}

pub fn create_node(root: &Path, input: &CreateNodeInput, now: &str) -> AppResult<CreateNodeResult> {
    let new = validate_input(input)?;
    let snapshot = load_project(root, now)?;
    let parent = match input.parent_id.as_deref() {
        Some(pid) => Some(check_parent(&snapshot, pid, new.node_type)?),
        None => None,
    };
    // ゲートを持つノード：作る実験の親が experiment ならその親、issue ならその祖先の実験（出発点で止まる）。
    // issue・start にはゲートなし。
    let carrier = match new.node_type {
        NodeType::Experiment => parent.and_then(|p| nearest_experiment(&snapshot, p)),
        NodeType::Issue | NodeType::Start => None,
    };
    let skip = match carrier {
        Some(c) if c.gate == GateState::Required => {
            Some(skip_for_carrier(c, input.parent_skip.as_ref(), now)?)
        }
        _ => None,
    };
    // config.yaml のコピー元：親がいればいちばん近い条件の持ち主（experiment か start）、
    // 親がなければ選んだノード（無ければ雛形）
    let config_source = match input.config_from.as_deref() {
        Some(source_id) => Some(config_source_for_root(&snapshot, source_id, &new, parent)?),
        None => parent.and_then(|p| nearest_config_holder(&snapshot, p)),
    };
    if parent.is_none() {
        ensure_project_files(root)?;
    }
    let nodes_dir = root.join(NODES_DIR);
    fs::create_dir_all(&nodes_dir).map_err(|e| AppError::io("作成", &nodes_dir, e))?;
    let id = next_id(&nodes_dir)?;
    let config = match new.node_type {
        NodeType::Experiment | NodeType::Start => Some(inherited_config(root, config_source)?),
        NodeType::Issue => None,
    };
    let closes = input.closes && parent.is_some_and(|p| p.meta.is_issue());
    // 欄の並びは、ゲートを持つノード（＝条件を比べる相手のいちばん近い実験）から写す。
    // 写す相手がいない実験（出発点の下・親なし）は、欄を空で始める（種類は「まだ選んでいない」）
    let layout = match (new.node_type, carrier) {
        (NodeType::Experiment, Some(c)) => Layout::of(&c.meta),
        (NodeType::Experiment, None) => Layout::for_new_node(),
        (NodeType::Issue | NodeType::Start, _) => Layout::default(),
    };
    let node_md = render_node_md(
        &id,
        &new,
        parent.map(|p| p.id.as_str()),
        closes,
        &layout,
        now,
    );
    let dir_name = format!("{id}-{}", new.slug);
    write_node_dir(&nodes_dir, &dir_name, &node_md, config.as_deref())?;
    if let (Some(c), Some(skip)) = (carrier, skip)
        && let Err(e) = record_skip(root, c, &skip)
    {
        return Err(roll_back(&nodes_dir, &dir_name, e));
    }
    Ok(CreateNodeResult {
        snapshot: load_project(root, now)?,
        node_id: id,
    })
}

fn validate_input(input: &CreateNodeInput) -> AppResult<NewNode> {
    let title = validate_title(&input.title)?;
    if !is_valid_slug(&input.slug) {
        return Err(AppError::invalid(
            "スラッグは小文字英数字とハイフンで、先頭は英数字、40 文字以内にしてください（例: temp-low）。",
        ));
    }
    let node_type = NodeType::parse(&input.node_type)
        .ok_or_else(|| AppError::invalid(format!("種別「{}」はありません。", input.node_type)))?;
    if node_type == NodeType::Start && input.parent_id.is_some() {
        return Err(AppError::invalid("出発点は親を持てません。"));
    }
    let rationale = match node_type {
        NodeType::Start => None,
        NodeType::Experiment | NodeType::Issue => {
            Some(input.rationale.trim().to_string()).filter(|r| !r.is_empty())
        }
    };
    if node_type == NodeType::Experiment && rationale.is_none() {
        return Err(AppError::invalid(
            "「次の判断」（なぜこのノードを作るか）を書いてください。",
        ));
    }
    let body = match node_type {
        NodeType::Issue | NodeType::Start => sections::prepare_content(&input.body),
        NodeType::Experiment => String::new(),
    };
    if node_type == NodeType::Start && body.trim().is_empty() {
        return Err(AppError::invalid(
            "「なぜここから始めるか」を書いてください。",
        ));
    }
    if let Some(h) = sections::forbidden_heading(&body, &HeadingSet::core()) {
        return Err(AppError::invalid(format!(
            "本文に見出しと同じ行「{h}」は書けません。別の書き方にしてください。"
        )));
    }
    Ok(NewNode {
        title,
        slug: input.slug.clone(),
        rationale,
        node_type,
        body,
    })
}

/// 親子の組み合わせ：experiment の親は experiment / issue / start、issue の親は experiment だけ。
/// start は親を持たない（`validate_input` で拒む）。
fn check_parent<'a>(
    snapshot: &'a ProjectSnapshot,
    pid: &str,
    child_type: NodeType,
) -> AppResult<&'a ExperimentNode> {
    let parent = find_node(snapshot, pid)?;
    if child_type != NodeType::Issue {
        return Ok(parent);
    }
    match parent.meta.node_type {
        NodeType::Issue => Err(AppError::invalid(
            "issue の下に issue は作れません。実験の下か、どこにも属さない issue として作ってください。",
        )),
        NodeType::Start => Err(AppError::invalid("出発点の下には実験だけを作れます。")),
        NodeType::Experiment => Ok(parent),
    }
}

/// 親のないノード（start と、従来のルートの実験）の config.yaml のコピー元（experiment か start）。
/// 親がある・issue を作る・コピー元が issue なら拒む。コピー元は親ではないので、そのゲートも見ない。
fn config_source_for_root<'a>(
    snapshot: &'a ProjectSnapshot,
    source_id: &str,
    new: &NewNode,
    parent: Option<&ExperimentNode>,
) -> AppResult<&'a ExperimentNode> {
    if new.node_type == NodeType::Issue {
        return Err(AppError::invalid("issue には config.yaml がありません。"));
    }
    if parent.is_some() {
        return Err(AppError::invalid(
            "親のある実験は、親の config.yaml をコピーします。",
        ));
    }
    let source = find_node(snapshot, source_id)?;
    if source.meta.is_issue() {
        return Err(AppError::invalid(
            "issue は config.yaml のコピー元にできません。",
        ));
    }
    Ok(source)
}

/// `node` 自身か、いちばん近い祖先で config.yaml を持つノード（experiment か start。issue を飛ばす）。
/// 循環していても止まる。
pub(crate) fn nearest_config_holder<'a>(
    snapshot: &'a ProjectSnapshot,
    node: &'a ExperimentNode,
) -> Option<&'a ExperimentNode> {
    let mut current = node;
    for _ in 0..=snapshot.nodes.len() {
        if current.meta.has_config() {
            return Some(current);
        }
        current = snapshot.node(current.meta.parent.as_deref()?)?;
    }
    None
}

/// `node` 自身か、いちばん近い祖先の実験（issue を飛ばす）。出発点で止まる（出発点の下の最初の実験に
/// ゲートは無い）。
pub(crate) fn nearest_experiment<'a>(
    snapshot: &'a ProjectSnapshot,
    node: &'a ExperimentNode,
) -> Option<&'a ExperimentNode> {
    nearest_config_holder(snapshot, node).filter(|n| n.meta.is_experiment())
}

/// skip を書けなかったときに作ったばかりの子を消す。
/// 子だけ残ると「スキップの記録なしで子ができた」状態になるため。
fn roll_back(nodes_dir: &Path, dir_name: &str, e: AppError) -> AppError {
    match fs::remove_dir_all(nodes_dir.join(dir_name)) {
        Ok(()) => e,
        Err(re) => AppError::new(
            e.code,
            format!(
                "{}（作りかけの {dir_name} も消せませんでした: {re}）",
                e.message
            ),
        ),
    }
}

/// ゲートを持つノードの gate が required のとき、記録する skip を作る。入力が無ければ gate_required。
fn skip_for_carrier(
    carrier: &ExperimentNode,
    input: Option<&ParentSkipInput>,
    now: &str,
) -> AppResult<SkipInfo> {
    let Some(input) = input else {
        return Err(AppError::new(
            ErrorCode::GateRequired,
            format!(
                "実験 {} の「予測とのズレ」「考察」がまだ空です。書くか、理由を付けてスキップしてください。",
                carrier.id
            ),
        ));
    };
    let reason = input.reason.trim();
    if reason.is_empty() {
        return Err(AppError::invalid("スキップする理由を書いてください。"));
    }
    let trigger = SkipTriggerType::parse_phase1(&input.trigger_type).ok_or_else(|| {
        AppError::invalid(
            "再通知のタイミングは「次の子ノード作成時」か「発表準備のとき」から選んでください。",
        )
    })?;
    Ok(SkipInfo {
        reason: reason.to_string(),
        trigger_type: trigger,
        created_at: now.to_string(),
        resolved_at: None,
        trigger_raw: trigger.as_str().to_string(),
    })
}

/// ゲートを持つノードに skip を書く（前の skip は上書き）。status は読み直しの reconcile が決める
/// （結果が入っていれば skipped、まだなら人間が選んだまま）。
fn record_skip(root: &Path, carrier: &ExperimentNode, skip: &SkipInfo) -> AppResult<()> {
    let updates: Vec<(&str, FmValue)> = vec![("skip", frontmatter::skip_value(Some(skip)))];
    rewrite_node_md(root, carrier, |text| set_keys_or_err(text, &updates))
}

/// ルート（start か親のない実験・issue）を作るとき：config.template.yaml が無ければ既定の内容で作る。
fn ensure_project_files(root: &Path) -> AppResult<()> {
    let path = root.join(TEMPLATE_YAML);
    if path.exists() {
        return Ok(());
    }
    atomic_write_in(root, &path, DEFAULT_CONFIG_TEMPLATE.as_bytes())
}

/// `nodes/` 内のフォルダ名先頭 4 桁の最大値 + 1（読めなかったフォルダも数える）。
fn next_id(nodes_dir: &Path) -> AppResult<String> {
    let read = fs::read_dir(nodes_dir).map_err(|e| AppError::io("読み込み", nodes_dir, e))?;
    let mut max = 0;
    for entry in read {
        let entry = entry.map_err(|e| AppError::io("読み込み", nodes_dir, e))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_hidden_name(&name) || !entry.path().is_dir() {
            continue;
        }
        max = max.max(leading_number(&name).unwrap_or(0));
    }
    if max >= MAX_NODE_NUMBER {
        return Err(AppError::invalid(
            "ノード番号が 9999 に達したため、これ以上作れません。",
        ));
    }
    Ok(format!("{:04}", max + 1))
}

/// 新しい node.md。experiment の足した欄はラベルだけ（rows に入れる）で、本文の見出しは保存したときに足す。
fn render_node_md(
    id: &str,
    new: &NewNode,
    parent: Option<&str>,
    closes: bool,
    layout: &Layout,
    now: &str,
) -> String {
    let meta = NodeMeta {
        id: id.to_string(),
        title: new.title.clone(),
        parent: parent.map(str::to_string),
        status: match new.node_type {
            NodeType::Experiment => NodeStatus::Draft,
            NodeType::Issue => NodeStatus::Open,
            NodeType::Start => NodeStatus::Start,
        },
        node_type: new.node_type,
        created_at: Some(now.to_string()),
        rationale: new.rationale.clone(),
        diff_override_reason: None,
        prediction_locked_at: None,
        prediction_hash: None,
        prediction_late: false,
        skip: None,
        closes,
        closed_at: None,
        closed_by: None,
        close_reason: None,
        rows: layout.rows.clone(),
        hidden: layout.hidden.clone(),
        kinds: layout.kinds,
    };
    format!(
        "{}{}",
        frontmatter::render_new(&meta, "\n"),
        sections::core_body(&new.body, "\n")
    )
}

/// `nodes/.tmp-<id>-<slug>/` に書いてから rename する。
fn write_node_dir(
    nodes_dir: &Path,
    dir_name: &str,
    node_md: &str,
    config: Option<&[u8]>,
) -> AppResult<()> {
    let final_dir = nodes_dir.join(dir_name);
    if final_dir.exists() {
        return Err(AppError::new(
            ErrorCode::AlreadyExists,
            format!("{dir_name} はすでにあります。別のスラッグにしてください。"),
        ));
    }
    let tmp = nodes_dir.join(format!(".tmp-{dir_name}"));
    if tmp.exists() {
        fs::remove_dir_all(&tmp).map_err(|e| AppError::io("削除", &tmp, e))?;
    }
    let result = fill_dir(&tmp, node_md, config).and_then(|()| {
        fs::rename(&tmp, &final_dir).map_err(|e| AppError::io("作成", &final_dir, e))
    });
    if result.is_err() {
        // 一時フォルダの後始末。本来のエラーを返すので、ここの失敗は無視してよい。
        let _ = fs::remove_dir_all(&tmp);
    }
    result
}

fn fill_dir(dir: &Path, node_md: &str, config: Option<&[u8]>) -> AppResult<()> {
    fs::create_dir(dir).map_err(|e| AppError::io("作成", dir, e))?;
    write_new_synced(&dir.join(NODE_MD), node_md.as_bytes(), None)?;
    if let Some(bytes) = config {
        write_new_synced(&dir.join(CONFIG_YAML), bytes, None)?;
    }
    Ok(())
}
