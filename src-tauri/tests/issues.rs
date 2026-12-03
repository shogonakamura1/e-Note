//! issue ノード（次にやりたいこと・疑問）と、そこから生やす実験・Closes。

mod common;

use common::{LATER, NOW, node_md, read_tree, sample_copy, write};
use e_note_lib::error::ErrorCode;
use e_note_lib::model::{
    CreateNodeInput, GateState, IssueCloseReason, IssueStatePatch, NodeMetaPatch, NodeStatus,
    NodeType, ParentSkipInput, PredictionState, ProjectSnapshot, Severity,
};
use e_note_lib::ops;
use e_note_lib::reconcile::load_project;
use std::fs;
use std::path::Path;

const LATEST: &str = "2026-11-15T10:00:00+09:00";

fn input(parent: Option<&str>, node_type: &str, slug: &str) -> CreateNodeInput {
    CreateNodeInput {
        parent_id: parent.map(str::to_string),
        title: "few-shot も試したい".to_string(),
        slug: slug.to_string(),
        node_type: node_type.to_string(),
        rationale: if node_type == "issue" {
            String::new()
        } else {
            "issue から始める".to_string()
        },
        body: if node_type == "issue" {
            "例を 3 つ入れたら複数化合物が取れるか".to_string()
        } else {
            String::new()
        },
        parent_skip: None,
        closes: false,
        config_from: None,
    }
}

fn with_skip(mut i: CreateNodeInput, trigger: &str) -> CreateNodeInput {
    i.parent_skip = Some(ParentSkipInput {
        reason: "issue を先に立てておく".into(),
        trigger_type: trigger.into(),
    });
    i
}

fn debt(s: &ProjectSnapshot) -> usize {
    s.nodes
        .iter()
        .filter(|n| n.meta.active_skip().is_some())
        .count()
}

/// 0002（考察が空、gate required）の下に issue 0005 を作る。
fn issue_under_0002(root: &Path) -> ProjectSnapshot {
    ops::create_node(root, &input(Some("0002"), "issue", "few-shot"), NOW)
        .unwrap()
        .snapshot
}

fn review(root: &Path, id: &str, now: &str) -> ProjectSnapshot {
    ops::save_section(root, id, "gap", "ズレ", now).unwrap();
    ops::save_section(root, id, "discussion", "考察", now).unwrap()
}

fn add_results(root: &Path, dir: &str) {
    write(
        root,
        &format!("nodes/{dir}/runs/seed0/metrics.json"),
        r#"{"metrics":{"exact_match":0.7}}"#,
    );
}

// 作成 ----------------------------------------------------------------------

#[test]
fn issue_can_be_written_under_unreviewed_experiment_without_gate() {
    let (_tmp, root) = sample_copy();
    let before = load_project(&root, NOW).unwrap();
    let s = issue_under_0002(&root);
    let issue = s.node("0005").unwrap();
    assert_eq!(issue.meta.node_type, NodeType::Issue);
    assert_eq!(issue.meta.status, NodeStatus::Open);
    assert_eq!(issue.meta.rationale, None);
    assert_eq!(
        issue.sections.question,
        "例を 3 つ入れたら複数化合物が取れるか"
    );
    assert_eq!(issue.gate, GateState::Clear);
    assert_eq!(issue.prediction_state, PredictionState::Open);
    assert!(!issue.has_results);
    let parent = s.node("0002").unwrap();
    assert!(parent.meta.skip.is_none(), "親に skip は書かない");
    assert_eq!(parent.meta.status, NodeStatus::Done);
    assert_eq!(debt(&s), debt(&before));
    assert!(!root.join("nodes/0005-few-shot/config.yaml").exists());
    assert!(!root.join("nodes/0005-few-shot/runs").exists());
}

#[test]
fn new_issue_md_follows_convention() {
    let (_tmp, root) = sample_copy();
    let mut i = input(Some("0003"), "issue", "few-shot");
    i.rationale = "  temperature の次に  ".into();
    ops::create_node(&root, &i, NOW).unwrap();
    let expected = "---\nid: \"0005\"\ntitle: few-shot も試したい\nparent: \"0003\"\nstatus: open\ntype: issue\ncreated_at: 2026-11-13T12:34:56+09:00\nrationale: temperature の次に\nclosed_at: null\nclosed_by: null\nclose_reason: null\n---\n\n## 問い\n例を 3 つ入れたら複数化合物が取れるか\n\n## 予測\n\n## 予測とのズレ\n\n## 考察\n";
    assert_eq!(node_md(&root, "0005-few-shot"), expected);
}

#[test]
fn new_experiment_md_ends_with_closes() {
    let (_tmp, root) = sample_copy();
    issue_under_0002(&root);
    let mut i = with_skip(
        input(Some("0005"), "experiment", "three-shot"),
        "next_child",
    );
    i.closes = true;
    ops::create_node(&root, &i, NOW).unwrap();
    let md = node_md(&root, "0006-three-shot");
    assert!(
        md.contains("prediction_late: false\nskip: null\ncloses: true\n---\n"),
        "{md}"
    );
    // 親が issue でなければ closes は false で書く
    let mut j = input(Some("0001"), "experiment", "plain");
    j.closes = true;
    ops::create_node(&root, &j, NOW).unwrap();
    assert!(node_md(&root, "0007-plain").contains("skip: null\ncloses: false\n---\n"));
}

#[test]
fn experiment_under_issue_is_gated_by_the_issues_parent_experiment() {
    let (_tmp, root) = sample_copy();
    issue_under_0002(&root);
    let err =
        ops::create_node(&root, &input(Some("0005"), "experiment", "three-shot"), NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::GateRequired);
    assert!(err.message.contains("0002"), "{}", err.message);
    assert!(!root.join("nodes/0006-three-shot").exists());

    let r = ops::create_node(
        &root,
        &with_skip(
            input(Some("0005"), "experiment", "three-shot"),
            "presentation",
        ),
        NOW,
    )
    .unwrap();
    let s = &r.snapshot;
    let carrier = s.node("0002").unwrap();
    let skip = carrier
        .meta
        .skip
        .as_ref()
        .expect("ゲートを持つノード 0002 に skip");
    assert_eq!(skip.reason, "issue を先に立てておく");
    assert_eq!(carrier.meta.status, NodeStatus::Skipped);
    assert_eq!(carrier.gate, GateState::Deferred);
    assert!(
        s.node("0005").unwrap().meta.skip.is_none(),
        "issue には書かない"
    );
    assert_eq!(s.node("0006").unwrap().meta.parent.as_deref(), Some("0005"));
}

#[test]
fn experiment_under_issue_copies_config_from_nearest_experiment() {
    let (_tmp, root) = sample_copy();
    ops::create_node(&root, &input(Some("0001"), "issue", "few-shot"), NOW).unwrap();
    ops::create_node(&root, &input(Some("0005"), "experiment", "three-shot"), NOW).unwrap();
    assert_eq!(
        fs::read(root.join("nodes/0006-three-shot/config.yaml")).unwrap(),
        fs::read(root.join("nodes/0001-baseline/config.yaml")).unwrap()
    );
}

#[test]
fn experiment_under_root_issue_has_no_gate_and_skeleton_config() {
    let (_tmp, root) = sample_copy();
    ops::create_node(&root, &input(None, "issue", "idea"), NOW).unwrap();
    // 考察が空の実験がたくさんあっても、ルートの issue から作る実験にはゲートが無い
    let r = ops::create_node(&root, &input(Some("0005"), "experiment", "from-idea"), NOW).unwrap();
    let config = fs::read_to_string(root.join("nodes/0006-from-idea/config.yaml")).unwrap();
    assert_eq!(config, e_note_lib::templates::ROOT_CONFIG);
    assert_eq!(debt(&r.snapshot), 0);
}

#[test]
fn issue_under_issue_is_rejected() {
    let (_tmp, root) = sample_copy();
    let err = ops::create_node(&root, &input(Some("0004"), "issue", "nested"), NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidInput);
    assert!(!root.join("nodes/0005-nested").exists());
}

#[test]
fn experiment_needs_rationale_but_issue_does_not() {
    let (_tmp, root) = sample_copy();
    let mut e = input(Some("0001"), "experiment", "no-why");
    e.rationale = "  ".into();
    assert_eq!(
        ops::create_node(&root, &e, NOW).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    let mut i = input(Some("0001"), "issue", "heading");
    i.body = "a\n## 考察\nb".into();
    assert_eq!(
        ops::create_node(&root, &i, NOW).unwrap_err().code,
        ErrorCode::InvalidInput
    );
}

// Closes --------------------------------------------------------------------

/// 0001（考察済み）の下に issue 0005、そこから closes の実験 0006 を作る。
fn issue_with_closing_experiment(root: &Path, closes: bool) {
    ops::create_node(root, &input(Some("0001"), "issue", "few-shot"), NOW).unwrap();
    let mut e = input(Some("0005"), "experiment", "three-shot");
    e.closes = closes;
    ops::create_node(root, &e, NOW).unwrap();
    add_results(root, "0006-three-shot");
}

#[test]
fn reviewed_experiment_closes_its_issue() {
    let (_tmp, root) = sample_copy();
    issue_with_closing_experiment(&root, true);
    let s = load_project(&root, NOW).unwrap();
    assert_eq!(s.node("0006").unwrap().meta.status, NodeStatus::Done);
    assert_eq!(s.node("0005").unwrap().meta.status, NodeStatus::Open);

    let s = review(&root, "0006", LATER);
    let exp = s.node("0006").unwrap();
    assert_eq!(exp.meta.status, NodeStatus::Reviewed);
    let issue = s.node("0005").unwrap();
    assert_eq!(issue.meta.status, NodeStatus::Closed);
    assert_eq!(issue.meta.closed_at.as_deref(), Some(LATER));
    assert_eq!(issue.meta.closed_by.as_deref(), Some("0006"));
    assert_eq!(issue.meta.close_reason, Some(IssueCloseReason::Completed));
    assert!(s.issues.is_empty(), "{:?}", s.issues);
}

#[test]
fn reopened_issue_is_not_closed_again_until_next_review() {
    let (_tmp, root) = sample_copy();
    issue_with_closing_experiment(&root, true);
    review(&root, "0006", LATER);
    let reopen = NodeMetaPatch {
        issue_state: Some(IssueStatePatch {
            status: "open".into(),
            reason: None,
        }),
        ..Default::default()
    };
    let s = ops::update_node_meta(&root, "0005", &reopen, LATER).unwrap();
    let issue = s.node("0005").unwrap();
    assert_eq!(issue.meta.status, NodeStatus::Open);
    assert!(
        issue.meta.closed_at.is_none()
            && issue.meta.closed_by.is_none()
            && issue.meta.close_reason.is_none()
    );

    // 実験は reviewed のまま。読み直しても閉じ直さない
    let tree = read_tree(&root);
    let s = load_project(&root, LATEST).unwrap();
    assert_eq!(s.node("0005").unwrap().meta.status, NodeStatus::Open);
    assert_eq!(read_tree(&root), tree);

    // 考察を消して done → もう一度書いて reviewed になれば、また閉じる
    let s = ops::save_section(&root, "0006", "discussion", "", LATEST).unwrap();
    assert_eq!(s.node("0006").unwrap().meta.status, NodeStatus::Done);
    assert_eq!(s.node("0005").unwrap().meta.status, NodeStatus::Open);
    let s = ops::save_section(&root, "0006", "discussion", "書き直した考察", LATEST).unwrap();
    let issue = s.node("0005").unwrap();
    assert_eq!(issue.meta.status, NodeStatus::Closed);
    assert_eq!(issue.meta.closed_at.as_deref(), Some(LATEST));
}

#[test]
fn experiment_without_closes_leaves_issue_open() {
    let (_tmp, root) = sample_copy();
    issue_with_closing_experiment(&root, false);
    let s = review(&root, "0006", LATER);
    assert_eq!(s.node("0006").unwrap().meta.status, NodeStatus::Reviewed);
    assert_eq!(s.node("0005").unwrap().meta.status, NodeStatus::Open);
}

#[test]
fn closing_an_issue_keeps_its_other_lines() {
    let (_tmp, root) = sample_copy();
    issue_with_closing_experiment(&root, true);
    let md = node_md(&root, "0005-few-shot")
        .replace("status: open\n", "status: open      # open | closed\n");
    write(&root, "nodes/0005-few-shot/node.md", &md);
    review(&root, "0006", LATER);
    let after = node_md(&root, "0005-few-shot");
    assert!(
        after.contains("status: closed    # open | closed\n"),
        "{after}"
    );
    assert!(after.contains("closed_by: \"0006\"\n"));
    assert!(after.contains("close_reason: completed\n"));
    assert_eq!(
        after[after.find("\n## 問い").unwrap()..],
        md[md.find("\n## 問い").unwrap()..]
    );
}

// 旧形式 --------------------------------------------------------------------

#[test]
fn legacy_question_files_read_as_open_issues_without_rewriting() {
    let (_tmp, root) = sample_copy();
    let legacy = "---\nid: \"0005\"\ntitle: 旧形式の疑問\nparent: \"0001\"\nstatus: draft\ntype: question\ncreated_at: 2026-11-10T12:00:00+09:00\nrationale: null\ndiff_override_reason: null\nprediction_locked_at: null\nprediction_hash: null\nprediction_late: false\nskip: null\n---\n\n## 問い\n昔の疑問\n\n## 予測\n\n## 予測とのズレ\n\n## 考察\n";
    write(&root, "nodes/0005-legacy/node.md", legacy);
    write(
        &root,
        "nodes/0006-legacy-closed/node.md",
        &legacy
            .replace("\"0005\"", "\"0006\"")
            .replace("status: draft", "status: closed"),
    );
    let s = load_project(&root, NOW).unwrap();
    let n = s.node("0005").unwrap();
    assert_eq!(n.meta.node_type, NodeType::Issue);
    assert_eq!(n.meta.status, NodeStatus::Open);
    assert_eq!(n.gate, GateState::Clear);
    assert_eq!(s.node("0006").unwrap().meta.status, NodeStatus::Closed);
    assert!(s.issues.is_empty(), "{:?}", s.issues);
    assert_eq!(node_md(&root, "0005-legacy"), legacy, "1 バイトも変えない");
}

#[test]
fn results_under_an_issue_are_ignored_with_a_warning() {
    let (_tmp, root) = sample_copy();
    add_results(&root, "0004-q-iupac");
    let before = node_md(&root, "0004-q-iupac");
    let s = load_project(&root, NOW).unwrap();
    let n = s.node("0004").unwrap();
    assert!(!n.has_results && n.runs.is_empty());
    assert_eq!(n.meta.status, NodeStatus::Open);
    assert!(n.meta.prediction_locked_at.is_none());
    assert_eq!(node_md(&root, "0004-q-iupac"), before);
    assert!(
        s.issues
            .iter()
            .any(|i| i.severity == Severity::Warning && i.path == "nodes/0004-q-iupac/runs")
    );
}

// update_node_meta / 保存 -----------------------------------------------------

#[test]
fn issue_state_closes_and_reopens_by_hand() {
    let (_tmp, root) = sample_copy();
    let close = NodeMetaPatch {
        issue_state: Some(IssueStatePatch {
            status: "closed".into(),
            reason: Some("not_planned".into()),
        }),
        ..Default::default()
    };
    let s = ops::update_node_meta(&root, "0004", &close, NOW).unwrap();
    let m = &s.node("0004").unwrap().meta;
    assert_eq!(m.status, NodeStatus::Closed);
    assert_eq!(m.closed_at.as_deref(), Some(NOW));
    assert_eq!(m.closed_by, None);
    assert_eq!(m.close_reason, Some(IssueCloseReason::NotPlanned));
    assert!(
        node_md(&root, "0004-q-iupac").contains("closed_by: null\nclose_reason: not_planned\n")
    );

    let reopen = NodeMetaPatch {
        issue_state: Some(IssueStatePatch {
            status: "open".into(),
            reason: None,
        }),
        ..Default::default()
    };
    let s = ops::update_node_meta(&root, "0004", &reopen, NOW).unwrap();
    assert_eq!(s.node("0004").unwrap().meta.status, NodeStatus::Open);
    assert!(node_md(&root, "0004-q-iupac").contains("status: open\n"));

    for bad in [
        IssueStatePatch {
            status: "closed".into(),
            reason: None,
        },
        IssueStatePatch {
            status: "closed".into(),
            reason: Some("someday".into()),
        },
        IssueStatePatch {
            status: "draft".into(),
            reason: None,
        },
    ] {
        let p = NodeMetaPatch {
            issue_state: Some(bad),
            ..Default::default()
        };
        assert_eq!(
            ops::update_node_meta(&root, "0004", &p, NOW)
                .unwrap_err()
                .code,
            ErrorCode::InvalidInput
        );
    }
}

#[test]
fn closes_can_be_toggled_only_under_an_issue() {
    let (_tmp, root) = sample_copy();
    ops::create_node(&root, &input(Some("0001"), "issue", "few-shot"), NOW).unwrap();
    ops::create_node(&root, &input(Some("0005"), "experiment", "three-shot"), NOW).unwrap();
    let on = NodeMetaPatch {
        closes: Some(true),
        ..Default::default()
    };
    let s = ops::update_node_meta(&root, "0006", &on, NOW).unwrap();
    assert!(s.node("0006").unwrap().meta.closes);
    let off = NodeMetaPatch {
        closes: Some(false),
        ..Default::default()
    };
    assert!(
        !ops::update_node_meta(&root, "0006", &off, NOW)
            .unwrap()
            .node("0006")
            .unwrap()
            .meta
            .closes
    );
    // 親が実験なら true は拒否、false は受け付ける
    assert_eq!(
        ops::update_node_meta(&root, "0003", &on, NOW)
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
    assert!(ops::update_node_meta(&root, "0003", &off, NOW).is_ok());
}

#[test]
fn fields_of_the_other_type_are_rejected() {
    let (_tmp, root) = sample_copy();
    let for_experiments = [
        NodeMetaPatch {
            closes: Some(false),
            ..Default::default()
        },
        NodeMetaPatch {
            status: Some("planned".into()),
            ..Default::default()
        },
        NodeMetaPatch {
            diff_override_reason: Some("x".into()),
            ..Default::default()
        },
    ];
    for p in &for_experiments {
        assert_eq!(
            ops::update_node_meta(&root, "0004", p, NOW)
                .unwrap_err()
                .code,
            ErrorCode::InvalidInput,
            "{p:?}"
        );
    }
    let for_issues = NodeMetaPatch {
        issue_state: Some(IssueStatePatch {
            status: "open".into(),
            reason: None,
        }),
        ..Default::default()
    };
    assert_eq!(
        ops::update_node_meta(&root, "0003", &for_issues, NOW)
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
    // 共通の項目は issue にも使える
    let title = NodeMetaPatch {
        title: Some("IUPAC 名が弱い".into()),
        rationale: Some("".into()),
        ..Default::default()
    };
    let s = ops::update_node_meta(&root, "0004", &title, NOW).unwrap();
    assert_eq!(s.node("0004").unwrap().meta.title, "IUPAC 名が弱い");
    assert!(s.node("0004").unwrap().meta.rationale.is_none());
}

#[test]
fn issues_accept_only_the_question_section_and_no_config_or_summary() {
    let (_tmp, root) = sample_copy();
    let s = ops::save_section(&root, "0004", "question", "書き直した疑問", NOW).unwrap();
    assert_eq!(s.node("0004").unwrap().sections.question, "書き直した疑問");
    for section in ["prediction", "gap", "discussion"] {
        assert_eq!(
            ops::save_section(&root, "0004", section, "x", NOW)
                .unwrap_err()
                .code,
            ErrorCode::InvalidInput
        );
    }
    assert_eq!(
        ops::save_config(&root, "0004", "a: 1\n", NOW)
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
    assert_eq!(
        ops::save_summary(&root, "0004", "x", NOW).unwrap_err().code,
        ErrorCode::InvalidInput
    );
}
