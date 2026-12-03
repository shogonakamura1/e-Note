//! 予測ロックとステータスの自動更新（読み込みのたびに実行。冪等）。
//! 規則は docs/architecture.md 3.3。ファイルへの反映は frontmatter のキー単位の差し替え。

use crate::error::AppResult;
use crate::fm_edit;
use crate::frontmatter::{self, FmValue};
use crate::fsutil::{rel_path, write_if_unchanged};
use crate::model::{
    ExperimentNode, GateState, IssueCloseReason, NodeMeta, NodeSections, NodeStatus,
    PredictionState, ProjectIssue, ProjectSnapshot, SkipInfo, SkipTriggerType,
};
use crate::scan::{self, ScanOutput};
use crate::sections::normalize;
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::path::Path;

/// 正規化した予測の sha256（hex）。
pub fn prediction_hash(prediction: &str) -> String {
    Sha256::digest(normalize(prediction).as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// 空文字列の sha256。「ロック時に予測が無かった」印。
pub fn empty_hash() -> String {
    prediction_hash("")
}

fn is_blank(s: &str) -> bool {
    normalize(s).is_empty()
}

/// 「予測とのズレ」「考察」が両方書かれている。
pub fn is_reviewed(sections: &NodeSections) -> bool {
    !is_blank(&sections.gap) && !is_blank(&sections.discussion)
}

/// 3.3 の規則 1〜5 を順に当てた新しいメタ。experiment だけに当てる（issue・start はそのまま返す）。
pub fn apply_rules(
    meta: &NodeMeta,
    sections: &NodeSections,
    has_results: bool,
    now: &str,
) -> NodeMeta {
    let mut m = meta.clone();
    if !m.is_experiment() {
        return m;
    }
    let current_hash = prediction_hash(&sections.prediction);
    let reviewed = is_reviewed(sections);
    if has_results && m.prediction_locked_at.is_none() {
        m.prediction_locked_at = Some(now.to_string());
        m.prediction_hash = Some(current_hash.clone());
    }
    if m.prediction_locked_at.is_some() && m.prediction_hash.is_none() {
        m.prediction_hash = Some(current_hash);
    }
    if m.prediction_locked_at.is_some() && m.prediction_hash.as_deref() == Some(&empty_hash()) {
        m.prediction_late = !is_blank(&sections.prediction);
    }
    if reviewed && let Some(skip) = m.skip.as_mut().filter(|s| s.is_active()) {
        skip.resolved_at = Some(now.to_string());
    }
    if has_results {
        m.status = status_with_results(reviewed, m.active_skip().is_some());
    }
    m
}

/// 結果が入ったあとのステータスは、書かれた内容から一意に決まる（人間が手で選ぶ余地はない）。
fn status_with_results(reviewed: bool, has_active_skip: bool) -> NodeStatus {
    match (reviewed, has_active_skip) {
        (true, _) => NodeStatus::Reviewed,
        (false, true) => NodeStatus::Skipped,
        (false, false) => NodeStatus::Done,
    }
}

/// 変わったキーだけを frontmatter の書き込みに直す。
pub fn meta_updates(before: &NodeMeta, after: &NodeMeta) -> Vec<(&'static str, FmValue)> {
    let mut out = Vec::new();
    if before.prediction_locked_at != after.prediction_locked_at {
        out.push((
            "prediction_locked_at",
            frontmatter::string_value(after.prediction_locked_at.as_deref()),
        ));
    }
    if before.prediction_hash != after.prediction_hash {
        out.push((
            "prediction_hash",
            frontmatter::string_value(after.prediction_hash.as_deref()),
        ));
    }
    if before.prediction_late != after.prediction_late {
        out.push((
            "prediction_late",
            frontmatter::plain_value(frontmatter::bool_str(after.prediction_late)),
        ));
    }
    if before.status != after.status {
        out.push(("status", frontmatter::plain_value(after.status.as_str())));
    }
    if before.skip != after.skip {
        out.push(("skip", skip_update(before, after)));
    }
    out
}

/// skip の解消（`resolved_at` が付いただけ）は既存ブロックへの 1 行追記にし、規約外のキーや
/// 行末コメントを残す。それ以外の変化はブロックを丸ごと書く。
fn skip_update(before: &NodeMeta, after: &NodeMeta) -> FmValue {
    if let (Some(b), Some(a)) = (&before.skip, &after.skip)
        && let (None, Some(resolved_at)) = (&b.resolved_at, &a.resolved_at)
        && is_same_skip(b, a)
    {
        return frontmatter::skip_resolution_value(b, resolved_at);
    }
    frontmatter::skip_value(after.skip.as_ref())
}

/// `resolved_at` 以外が同じ skip か。
fn is_same_skip(a: &SkipInfo, b: &SkipInfo) -> bool {
    a.reason == b.reason
        && a.trigger_raw == b.trigger_raw
        && a.trigger_type == b.trigger_type
        && a.created_at == b.created_at
}

/// 予測欄の状態と子ノードゲート（ファイルには書かない値）を計算して埋める。
pub fn derive_states(node: ExperimentNode) -> ExperimentNode {
    let prediction_state = prediction_state(&node.meta, &node.sections);
    let gate = gate_state(&node.meta, &node.sections);
    ExperimentNode {
        prediction_state,
        gate,
        ..node
    }
}

pub fn prediction_state(meta: &NodeMeta, sections: &NodeSections) -> PredictionState {
    if !meta.is_experiment() || meta.prediction_locked_at.is_none() {
        return PredictionState::Open;
    }
    let hash = meta.prediction_hash.as_deref();
    if hash == Some(empty_hash().as_str()) {
        return if is_blank(&sections.prediction) {
            PredictionState::Missing
        } else {
            PredictionState::Late
        };
    }
    if hash == Some(prediction_hash(&sections.prediction).as_str()) {
        PredictionState::Locked
    } else {
        PredictionState::Tampered
    }
}

/// issue と start は常に clear（ゲートを持たない）。
pub fn gate_state(meta: &NodeMeta, sections: &NodeSections) -> GateState {
    if !meta.is_experiment() || is_reviewed(sections) {
        return GateState::Clear;
    }
    match meta.active_skip().map(|s| s.trigger_type) {
        Some(SkipTriggerType::Presentation) => GateState::Deferred,
        _ => GateState::Required,
    }
}

/// スキャンして reconcile を当て、変更があれば書いて読み直す。アプリが開いたときと同じ処理。
pub fn load_project(root: &Path, now: &str) -> AppResult<ProjectSnapshot> {
    let first = scan::scan(root)?;
    let (written, mut write_issues) = reconcile_files(root, &first, now);
    let mut snapshot = if written {
        scan::scan(root)?.snapshot
    } else {
        first.snapshot
    };
    snapshot.issues.append(&mut write_issues);
    Ok(snapshot)
}

/// 各ノードに規則を当てて node.md を書き換える。(何か書いたか, 書けなかったノードの issue)。
/// 書く直前に読み直し、スキャン時から変わっていたら今回は書かない（外部エディタの保存を上書きしない。
/// その変更で監視イベントが来るので、次の読み込みでもう一度かかる）。
fn reconcile_files(root: &Path, scanned: &ScanOutput, now: &str) -> (bool, Vec<ProjectIssue>) {
    let mut written = false;
    let mut issues = Vec::new();
    let mut closed: HashSet<&str> = HashSet::new();
    for node in &scanned.snapshot.nodes {
        let after = apply_rules(&node.meta, &node.sections, node.has_results, now);
        let updates = meta_updates(&node.meta, &after);
        if updates.is_empty() {
            continue;
        }
        match write_node(root, scanned, &node.id, &updates) {
            Ok(false) => {}
            Ok(true) => {
                written = true;
                // 規則 6：reviewed に「変わった」ときだけ（状態ではなく出来事）。
                let target = became_reviewed(&node.meta, &after)
                    .then(|| issue_to_close(&scanned.snapshot, &after))
                    .flatten()
                    .filter(|issue| closed.insert(issue.id.as_str()));
                if let Some(issue) = target {
                    let updates = frontmatter::issue_state_updates(
                        NodeStatus::Closed,
                        Some(now),
                        Some(&node.id),
                        Some(IssueCloseReason::Completed),
                    );
                    match write_node(root, scanned, &issue.id, &updates) {
                        Ok(_) => {}
                        Err(e) => issues.push(e),
                    }
                }
            }
            Err(e) => issues.push(e),
        }
    }
    (written, issues)
}

/// スキャン時のテキストに検証つきの差し替えを当て、ファイルがスキャン時のままなら書く。書いたら true。
fn write_node(
    root: &Path,
    scanned: &ScanOutput,
    id: &str,
    updates: &[(&str, FmValue)],
) -> Result<bool, ProjectIssue> {
    let Some(file) = scanned.files.get(id) else {
        return Ok(false);
    };
    let rel = rel_path(root, &file.path);
    let text = fm_edit::apply_verified(&file.text, updates)
        .map_err(|e| ProjectIssue::error(Some(id), &rel, e.message()))?;
    if text == file.text {
        return Ok(false);
    }
    write_if_unchanged(root, &file.path, &file.text, &text).map_err(|e| {
        ProjectIssue::error(
            Some(id),
            &rel,
            format!(
                "予測ロック・ステータスを書き込めませんでした: {}",
                e.message
            ),
        )
    })
}

fn became_reviewed(before: &NodeMeta, after: &NodeMeta) -> bool {
    before.status != NodeStatus::Reviewed && after.status == NodeStatus::Reviewed
}

/// `closes: true` の実験の親が open の issue なら、その issue。
fn issue_to_close<'a>(snapshot: &'a ProjectSnapshot, exp: &NodeMeta) -> Option<&'a ExperimentNode> {
    if !exp.closes {
        return None;
    }
    let parent = snapshot.node(exp.parent.as_deref()?)?;
    (parent.meta.is_issue() && parent.meta.status == NodeStatus::Open).then_some(parent)
}

/// いまのローカル時刻（RFC 3339・秒精度・ローカルのオフセット）。
pub fn now_rfc3339() -> String {
    chrono::Local::now()
        .format("%Y-%m-%dT%H:%M:%S%:z")
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::NodeType;

    const NOW: &str = "2026-11-13T12:00:00+09:00";

    fn meta() -> NodeMeta {
        NodeMeta {
            id: "0001".into(),
            title: "t".into(),
            parent: None,
            status: NodeStatus::Planned,
            node_type: NodeType::Experiment,
            created_at: None,
            rationale: None,
            diff_override_reason: None,
            prediction_locked_at: None,
            prediction_hash: None,
            prediction_late: false,
            skip: None,
            closes: false,
            closed_at: None,
            closed_by: None,
            close_reason: None,
            rows: crate::layout::default_rows(),
            hidden: Vec::new(),
            kinds: Default::default(),
        }
    }

    fn sections(prediction: &str, gap: &str, discussion: &str) -> NodeSections {
        NodeSections {
            question: "q".into(),
            prediction: prediction.into(),
            gap: gap.into(),
            discussion: discussion.into(),
            ..Default::default()
        }
    }

    fn skip(trigger: SkipTriggerType) -> SkipInfo {
        SkipInfo {
            reason: "r".into(),
            trigger_type: trigger,
            created_at: NOW.into(),
            resolved_at: None,
            trigger_raw: trigger.as_str().into(),
        }
    }

    #[test]
    fn results_lock_prediction_and_mark_done() {
        let after = apply_rules(&meta(), &sections("p", "", ""), true, NOW);
        assert_eq!(after.prediction_locked_at.as_deref(), Some(NOW));
        assert_eq!(after.prediction_hash, Some(prediction_hash("p")));
        assert_eq!(after.status, NodeStatus::Done);
    }

    #[test]
    fn rules_are_idempotent() {
        let s = sections("p", "g", "d");
        let once = apply_rules(&meta(), &s, true, NOW);
        let twice = apply_rules(&once, &s, true, "2030-01-01T00:00:00+09:00");
        assert_eq!(once, twice);
        assert_eq!(once.status, NodeStatus::Reviewed);
    }

    #[test]
    fn skip_turns_results_into_skipped_and_resolves_when_written() {
        let m = NodeMeta {
            skip: Some(skip(SkipTriggerType::NextChild)),
            ..meta()
        };
        let after = apply_rules(&m, &sections("p", "", ""), true, NOW);
        assert_eq!(after.status, NodeStatus::Skipped);
        let resolved = apply_rules(&after, &sections("p", "g", "d"), true, NOW);
        assert_eq!(resolved.status, NodeStatus::Reviewed);
        assert_eq!(resolved.skip.unwrap().resolved_at.as_deref(), Some(NOW));
    }

    #[test]
    fn reviewed_falls_back_to_done_when_emptied() {
        let m = NodeMeta {
            status: NodeStatus::Reviewed,
            prediction_locked_at: Some(NOW.into()),
            prediction_hash: Some(prediction_hash("p")),
            ..meta()
        };
        assert_eq!(
            apply_rules(&m, &sections("p", "g", ""), true, NOW).status,
            NodeStatus::Done
        );
    }

    #[test]
    fn status_with_results_follows_what_is_written() {
        let active = Some(skip(SkipTriggerType::Presentation));
        let cases = [
            (NodeStatus::Done, active.clone(), "", NodeStatus::Skipped),
            (NodeStatus::Skipped, None, "", NodeStatus::Done),
            (
                NodeStatus::Reviewed,
                active.clone(),
                "",
                NodeStatus::Skipped,
            ),
            (NodeStatus::Running, None, "d", NodeStatus::Reviewed),
        ];
        for (status, skip, discussion, expected) in cases {
            let m = NodeMeta {
                status,
                skip,
                ..meta()
            };
            let after = apply_rules(&m, &sections("p", "g", discussion), true, NOW);
            assert_eq!(after.status, expected, "from {status:?}");
        }
    }

    #[test]
    fn status_without_results_is_left_to_the_human() {
        for status in [NodeStatus::Draft, NodeStatus::Planned, NodeStatus::Reviewed] {
            let m = NodeMeta { status, ..meta() };
            let after = apply_rules(&m, &sections("p", "g", "d"), false, NOW);
            assert_eq!(after.status, status);
        }
    }

    #[test]
    fn prediction_states_cover_all_cases() {
        let s = sections("p", "", "");
        assert_eq!(prediction_state(&meta(), &s), PredictionState::Open);
        let locked = apply_rules(&meta(), &s, true, NOW);
        assert_eq!(prediction_state(&locked, &s), PredictionState::Locked);
        assert_eq!(
            prediction_state(&locked, &sections("changed", "", "")),
            PredictionState::Tampered
        );
        let empty = apply_rules(&meta(), &sections("", "", ""), true, NOW);
        assert_eq!(
            prediction_state(&empty, &sections(" \n", "", "")),
            PredictionState::Missing
        );
        assert_eq!(prediction_state(&empty, &s), PredictionState::Late);
        assert!(apply_rules(&empty, &s, true, NOW).prediction_late);
    }

    #[test]
    fn gate_depends_on_type_sections_and_trigger() {
        let empty = sections("p", "", "");
        assert_eq!(gate_state(&meta(), &empty), GateState::Required);
        assert_eq!(
            gate_state(&meta(), &sections("p", "g", "d")),
            GateState::Clear
        );
        let q = NodeMeta {
            node_type: NodeType::Issue,
            ..meta()
        };
        assert_eq!(gate_state(&q, &empty), GateState::Clear);
        let deferred = NodeMeta {
            skip: Some(skip(SkipTriggerType::Presentation)),
            ..meta()
        };
        assert_eq!(gate_state(&deferred, &empty), GateState::Deferred);
        let later = NodeMeta {
            skip: Some(skip(SkipTriggerType::Date)),
            ..meta()
        };
        assert_eq!(gate_state(&later, &empty), GateState::Required);
    }

    #[test]
    fn rules_do_not_touch_issues() {
        let issue = NodeMeta {
            node_type: NodeType::Issue,
            status: NodeStatus::Open,
            skip: Some(skip(SkipTriggerType::NextChild)),
            ..meta()
        };
        let s = sections("", "g", "d");
        assert_eq!(apply_rules(&issue, &s, true, NOW), issue);
        assert_eq!(prediction_state(&issue, &s), PredictionState::Open);
        assert_eq!(gate_state(&issue, &sections("", "", "")), GateState::Clear);
    }

    #[test]
    fn rules_do_not_touch_starts() {
        let start = NodeMeta {
            node_type: NodeType::Start,
            status: NodeStatus::Start,
            ..meta()
        };
        let s = sections("", "", "");
        assert_eq!(apply_rules(&start, &s, true, NOW), start);
        assert_eq!(prediction_state(&start, &s), PredictionState::Open);
        assert_eq!(gate_state(&start, &s), GateState::Clear);
    }

    #[test]
    fn hash_ignores_surrounding_whitespace_and_crlf() {
        assert_eq!(prediction_hash("\r\n a\r\nb \n"), prediction_hash("a\nb"));
        assert_eq!(
            empty_hash(),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
    }
}
