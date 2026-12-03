//! 出発点ノード（type: start）。新しい木の最初に置き、「なぜここから始めるか」と出発時の条件を持つ。

mod common;

use common::{NOW, node_md, sample_copy, write};
use e_note_lib::error::ErrorCode;
use e_note_lib::model::{
    CreateNodeInput, GateState, IssueStatePatch, NodeMetaPatch, NodeStatus, NodeType,
    ParentSkipInput, PredictionState, ProjectSnapshot, Severity,
};
use e_note_lib::ops;
use e_note_lib::reconcile::load_project;
use e_note_lib::templates::ROOT_CONFIG;
use std::fs;
use std::path::Path;

const WHY: &str = "新しい評価データが届いた。\nいまの設定のまま測り直す";

fn start_input(slug: &str) -> CreateNodeInput {
    CreateNodeInput {
        parent_id: None,
        title: "  新しいデータで測り直す  ".to_string(),
        slug: slug.to_string(),
        node_type: "start".to_string(),
        rationale: String::new(),
        body: WHY.to_string(),
        parent_skip: None,
        closes: false,
        config_from: None,
    }
}

fn child_input(parent: &str, node_type: &str, slug: &str) -> CreateNodeInput {
    CreateNodeInput {
        parent_id: Some(parent.to_string()),
        title: "温度を下げる".to_string(),
        slug: slug.to_string(),
        node_type: node_type.to_string(),
        rationale: "最初に温度の効きを確かめる".to_string(),
        body: String::new(),
        parent_skip: None,
        closes: false,
        config_from: None,
    }
}

/// サンプルに出発点 0005 を作る。
fn start_0005(root: &Path) -> ProjectSnapshot {
    ops::create_node(root, &start_input("new-data"), NOW)
        .unwrap()
        .snapshot
}

fn config_of(root: &Path, dir: &str) -> Vec<u8> {
    fs::read(root.join("nodes").join(dir).join("config.yaml")).unwrap()
}

fn has_issue(s: &ProjectSnapshot, sev: Severity, path: &str) -> bool {
    s.issues.iter().any(|i| i.severity == sev && i.path == path)
}

// IPC ----------------------------------------------------------------------

#[test]
fn start_type_and_status_serialize_as_start() {
    assert_eq!(serde_json::to_value(NodeType::Start).unwrap(), "start");
    assert_eq!(serde_json::to_value(NodeStatus::Start).unwrap(), "start");
    assert_eq!(NodeType::parse("start"), Some(NodeType::Start));
    assert_eq!(NodeStatus::parse("start"), Some(NodeStatus::Start));
    assert!(!NodeStatus::Start.is_manual());
}

// 作成 ----------------------------------------------------------------------

#[test]
fn new_start_md_follows_convention() {
    let (_tmp, root) = sample_copy();
    // rationale / closes / parentSkip は出発点では無視する
    let input = CreateNodeInput {
        rationale: "書いても使わない".into(),
        closes: true,
        parent_skip: Some(ParentSkipInput {
            reason: "r".into(),
            trigger_type: "next_child".into(),
        }),
        ..start_input("new-data")
    };
    let r = ops::create_node(&root, &input, NOW).unwrap();
    assert_eq!(r.node_id, "0005");
    let expected = "---\nid: \"0005\"\ntitle: 新しいデータで測り直す\nparent: null\nstatus: start\ntype: start\ncreated_at: 2026-11-13T12:34:56+09:00\n---\n\n## 問い\n新しい評価データが届いた。\nいまの設定のまま測り直す\n\n## 予測\n\n## 予測とのズレ\n\n## 考察\n";
    assert_eq!(node_md(&root, "0005-new-data"), expected);
    assert_eq!(config_of(&root, "0005-new-data"), ROOT_CONFIG.as_bytes());
    assert!(!root.join("nodes/0005-new-data/runs").exists());
    assert!(!root.join("nodes/0005-new-data/summary.md").exists());

    let n = r.snapshot.node("0005").unwrap();
    assert_eq!(n.meta.node_type, NodeType::Start);
    assert_eq!(n.meta.status, NodeStatus::Start);
    assert_eq!(n.meta.parent, None);
    assert_eq!(n.meta.rationale, None);
    assert!(n.meta.skip.is_none() && !n.meta.closes);
    assert_eq!(n.sections.question, WHY);
    assert_eq!(n.gate, GateState::Clear);
    assert_eq!(n.prediction_state, PredictionState::Open);
    assert!(n.config.is_some() && !n.has_results);
    // どこにもゲートをかけない（0002 は考察が空でも skip を書かない）
    assert!(r.snapshot.node("0002").unwrap().meta.skip.is_none());
    assert!(r.snapshot.issues.is_empty(), "{:?}", r.snapshot.issues);
}

#[test]
fn start_in_empty_project_writes_template_and_skeleton() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let r = ops::create_node(root, &start_input("first"), NOW).unwrap();
    assert_eq!(r.node_id, "0001");
    assert!(r.snapshot.template_exists);
    assert_eq!(config_of(root, "0001-first"), ROOT_CONFIG.as_bytes());
    assert_eq!(
        r.snapshot.node("0001").unwrap().meta.node_type,
        NodeType::Start
    );
}

#[test]
fn start_can_copy_config_from_an_experiment_or_a_start() {
    let (_tmp, root) = sample_copy();
    let from_experiment = CreateNodeInput {
        config_from: Some("0002".into()),
        ..start_input("new-data")
    };
    let r = ops::create_node(&root, &from_experiment, NOW).unwrap();
    assert_eq!(
        config_of(&root, "0005-new-data"),
        config_of(&root, "0002-list-format")
    );
    // コピー元は親ではないので、考察が空でもゲートはかからず、skip も書かない
    assert!(r.snapshot.node("0002").unwrap().meta.skip.is_none());

    ops::save_config(&root, "0005", "model:\n  name: 新しいモデル\n", NOW).unwrap();
    let from_start = CreateNodeInput {
        config_from: Some("0005".into()),
        ..start_input("again")
    };
    ops::create_node(&root, &from_start, NOW).unwrap();
    assert_eq!(
        config_of(&root, "0006-again"),
        config_of(&root, "0005-new-data")
    );
    // 親のない実験（従来のルート）も出発点からコピーできる
    let root_experiment = CreateNodeInput {
        parent_id: None,
        config_from: Some("0005".into()),
        ..child_input("x", "experiment", "legacy-root")
    };
    ops::create_node(&root, &root_experiment, NOW).unwrap();
    assert_eq!(
        config_of(&root, "0007-legacy-root"),
        config_of(&root, "0005-new-data")
    );
}

#[test]
fn start_input_is_validated() {
    let (_tmp, root) = sample_copy();
    let invalid = [
        // 出発点は親を持てない
        CreateNodeInput {
            parent_id: Some("0001".into()),
            ..start_input("x")
        },
        // なぜここから始めるかは必須
        CreateNodeInput {
            body: "  \n \n".into(),
            ..start_input("x")
        },
        CreateNodeInput {
            body: "a\n## 考察\nb".into(),
            ..start_input("x")
        },
        // issue はコピー元にできない
        CreateNodeInput {
            config_from: Some("0004".into()),
            ..start_input("x")
        },
    ];
    for input in &invalid {
        let err = ops::create_node(&root, input, NOW).unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidInput, "{input:?}");
    }
    let missing = CreateNodeInput {
        config_from: Some("0099".into()),
        ..start_input("x")
    };
    assert_eq!(
        ops::create_node(&root, &missing, NOW).unwrap_err().code,
        ErrorCode::NotFound
    );
    assert!(!root.join("nodes/0005-x").exists());
}

#[test]
fn experiment_under_start_copies_its_config_and_has_no_gate() {
    let (_tmp, root) = sample_copy();
    start_0005(&root);
    let config = "# 新しいデータ\nmodel:\n  name: gpt\ndata:\n  dataset: v2\n";
    ops::save_config(&root, "0005", config, NOW).unwrap();

    // 出発点の「考察」は空だが、ゲートは無い（parentSkip なしで作れる）
    let r = ops::create_node(&root, &child_input("0005", "experiment", "temp"), NOW).unwrap();
    assert_eq!(r.node_id, "0006");
    assert_eq!(config_of(&root, "0006-temp"), config.as_bytes());
    let s = &r.snapshot;
    let exp = s.node("0006").unwrap();
    assert_eq!(exp.meta.node_type, NodeType::Experiment);
    assert_eq!(exp.meta.parent.as_deref(), Some("0005"));
    assert_eq!(exp.meta.status, NodeStatus::Draft);
    let start = s.node("0005").unwrap();
    assert!(start.meta.skip.is_none(), "出発点に skip は書かない");
    assert_eq!(start.gate, GateState::Clear);

    // その下の実験には、ふつうどおり 0006 のゲートがかかる
    let err = ops::create_node(&root, &child_input("0006", "experiment", "next"), NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::GateRequired);
    assert!(err.message.contains("0006"), "{}", err.message);
}

#[test]
fn issue_under_start_is_rejected() {
    let (_tmp, root) = sample_copy();
    start_0005(&root);
    let input = CreateNodeInput {
        rationale: String::new(),
        body: "few-shot も試したい".into(),
        ..child_input("0005", "issue", "idea")
    };
    let err = ops::create_node(&root, &input, NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidInput);
    assert!(!root.join("nodes/0006-idea").exists());
    // 出発点の下に出発点も作れない
    let nested = CreateNodeInput {
        parent_id: Some("0005".into()),
        ..start_input("nested")
    };
    assert_eq!(
        ops::create_node(&root, &nested, NOW).unwrap_err().code,
        ErrorCode::InvalidInput
    );
}

#[test]
fn hand_written_issue_under_start_is_warned_and_experiments_below_copy_the_start() {
    let (_tmp, root) = sample_copy();
    start_0005(&root);
    ops::save_config(&root, "0005", "model:\n  name: start\n", NOW).unwrap();
    let issue = node_md(&root, "0004-q-iupac")
        .replace("id: \"0004\"", "id: \"0006\"")
        .replace("parent: \"0001\"", "parent: \"0005\"");
    write(&root, "nodes/0006-by-hand/node.md", &issue);
    let s = load_project(&root, NOW).unwrap();
    assert!(
        has_issue(&s, Severity::Warning, "nodes/0006-by-hand/node.md"),
        "{:?}",
        s.issues
    );
    // issue を飛ばして、いちばん近い条件の持ち主（出発点）からコピーする。ゲートは無い
    ops::create_node(&root, &child_input("0006", "experiment", "below"), NOW).unwrap();
    assert_eq!(
        config_of(&root, "0007-below"),
        config_of(&root, "0005-new-data")
    );
}

// 編集 ----------------------------------------------------------------------

#[test]
fn start_accepts_only_the_question_section() {
    let (_tmp, root) = sample_copy();
    start_0005(&root);
    let s = ops::save_section(&root, "0005", "question", "書き直した理由", NOW).unwrap();
    assert_eq!(s.node("0005").unwrap().sections.question, "書き直した理由");
    for section in ["prediction", "gap", "discussion"] {
        assert_eq!(
            ops::save_section(&root, "0005", section, "x", NOW)
                .unwrap_err()
                .code,
            ErrorCode::InvalidInput,
            "{section}"
        );
    }
}

#[test]
fn start_meta_accepts_only_the_title() {
    let (_tmp, root) = sample_copy();
    start_0005(&root);
    let before = node_md(&root, "0005-new-data");
    let title = NodeMetaPatch {
        title: Some("v2 データで測り直す".into()),
        ..Default::default()
    };
    let s = ops::update_node_meta(&root, "0005", &title, NOW).unwrap();
    assert_eq!(s.node("0005").unwrap().meta.title, "v2 データで測り直す");
    assert_eq!(
        node_md(&root, "0005-new-data"),
        before.replace(
            "title: 新しいデータで測り直す",
            "title: v2 データで測り直す"
        )
    );

    let others = [
        NodeMetaPatch {
            rationale: Some("x".into()),
            ..Default::default()
        },
        NodeMetaPatch {
            diff_override_reason: Some("x".into()),
            ..Default::default()
        },
        NodeMetaPatch {
            status: Some("planned".into()),
            ..Default::default()
        },
        NodeMetaPatch {
            closes: Some(false),
            ..Default::default()
        },
        NodeMetaPatch {
            issue_state: Some(IssueStatePatch {
                status: "open".into(),
                reason: None,
            }),
            ..Default::default()
        },
        NodeMetaPatch {
            title: Some("タイトルも一緒に".into()),
            rationale: Some("x".into()),
            ..Default::default()
        },
    ];
    let after_title = node_md(&root, "0005-new-data");
    for p in &others {
        assert_eq!(
            ops::update_node_meta(&root, "0005", p, NOW)
                .unwrap_err()
                .code,
            ErrorCode::InvalidInput,
            "{p:?}"
        );
    }
    assert_eq!(node_md(&root, "0005-new-data"), after_title, "何も書かない");
}

#[test]
fn start_keeps_a_config_but_no_summary() {
    let (_tmp, root) = sample_copy();
    start_0005(&root);
    let s = ops::save_config(&root, "0005", "data:\n  dataset: v2\n", NOW).unwrap();
    assert_eq!(
        s.node("0005").unwrap().config_raw.as_deref(),
        Some("data:\n  dataset: v2\n")
    );
    assert_eq!(
        ops::save_summary(&root, "0005", "x", NOW).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    assert!(!root.join("nodes/0005-new-data/summary.md").exists());
}

// 読み取り --------------------------------------------------------------------

#[test]
fn results_and_summary_under_a_start_are_ignored_with_a_warning() {
    let (_tmp, root) = sample_copy();
    start_0005(&root);
    write(
        &root,
        "nodes/0005-new-data/runs/seed0/metrics.json",
        r#"{"metrics":{"exact_match":0.7}}"#,
    );
    write(
        &root,
        "nodes/0005-new-data/summary.md",
        "置き間違えたサマリ\n",
    );
    let before = node_md(&root, "0005-new-data");
    let s = load_project(&root, NOW).unwrap();
    let n = s.node("0005").unwrap();
    assert!(!n.has_results && n.runs.is_empty());
    assert!(n.summary.is_none());
    assert_eq!(n.meta.status, NodeStatus::Start);
    assert!(n.meta.prediction_locked_at.is_none());
    assert_eq!(n.prediction_state, PredictionState::Open);
    assert_eq!(n.gate, GateState::Clear);
    assert!(n.config.is_some(), "条件は読む");
    assert_eq!(
        node_md(&root, "0005-new-data"),
        before,
        "1 バイトも変えない"
    );
    assert!(has_issue(&s, Severity::Warning, "nodes/0005-new-data/runs"));
    assert!(has_issue(
        &s,
        Severity::Warning,
        "nodes/0005-new-data/summary.md"
    ));
}

#[test]
fn hand_written_start_reads_back_and_a_parent_is_warned() {
    let (_tmp, root) = sample_copy();
    let md = "---\nid: \"0005\"\ntitle: 手で書いた出発点\nparent: null\ntype: start\n---\n\n## 問い\n別の視点から\n\n## 予測\n\n## 予測とのズレ\n\n## 考察\n";
    write(&root, "nodes/0005-by-hand/node.md", md);
    let with_parent = md
        .replace("\"0005\"", "\"0006\"")
        .replace("parent: null", "parent: \"0001\"");
    write(&root, "nodes/0006-with-parent/node.md", &with_parent);
    let odd_status = md
        .replace("\"0005\"", "\"0007\"")
        .replace("type: start", "type: start\nstatus: draft");
    write(&root, "nodes/0007-odd-status/node.md", &odd_status);

    let s = load_project(&root, NOW).unwrap();
    let n = s.node("0005").unwrap();
    assert_eq!(n.meta.node_type, NodeType::Start);
    assert_eq!(n.meta.status, NodeStatus::Start, "status が無くても start");
    assert_eq!(n.gate, GateState::Clear);
    assert_eq!(n.sections.question, "別の視点から");
    assert!(
        !s.issues
            .iter()
            .any(|i| i.node_id.as_deref() == Some("0005")),
        "{:?}",
        s.issues
    );

    // 親が書かれていたら規約の警告。読めるところは読む
    let p = s.node("0006").unwrap();
    assert_eq!(p.meta.node_type, NodeType::Start);
    assert_eq!(p.meta.parent.as_deref(), Some("0001"));
    assert!(has_issue(
        &s,
        Severity::Warning,
        "nodes/0006-with-parent/node.md"
    ));
    // start 以外の status は start として読み、警告する
    assert_eq!(s.node("0007").unwrap().meta.status, NodeStatus::Start);
    assert!(has_issue(
        &s,
        Severity::Warning,
        "nodes/0007-odd-status/node.md"
    ));

    assert_eq!(node_md(&root, "0005-by-hand"), md, "開いても書き換えない");
    assert_eq!(node_md(&root, "0006-with-parent"), with_parent);
}

#[test]
fn gate_and_config_stop_at_a_start_even_if_it_has_a_parent() {
    let (_tmp, root) = sample_copy();
    // 0002 は考察が空（gate required）。その下に手で書かれた出発点 0005
    let md = "---\nid: \"0005\"\ntitle: 手で書いた出発点\nparent: \"0002\"\nstatus: start\ntype: start\n---\n\n## 問い\n別の視点から\n\n## 予測\n\n## 予測とのズレ\n\n## 考察\n";
    write(&root, "nodes/0005-by-hand/node.md", md);
    write(
        &root,
        "nodes/0005-by-hand/config.yaml",
        "model:\n  name: start\n",
    );
    let r = ops::create_node(&root, &child_input("0005", "experiment", "below"), NOW).unwrap();
    assert!(r.snapshot.node("0002").unwrap().meta.skip.is_none());
    assert_eq!(config_of(&root, "0006-below"), b"model:\n  name: start\n");
}
