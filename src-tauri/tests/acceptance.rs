//! 受け入れ条件（サンプルを一時フォルダにコピーして開いたとき）。

mod common;

use common::{LATER, NOW, node_md, read_tree, sample_copy, sample_dir, write};
use e_note_lib::error::ErrorCode;
use e_note_lib::model::{
    CreateNodeInput, ExperimentNode, GateState, NodeStatus, NodeType, ParentSkipInput,
    PredictionState, ProjectSnapshot, Severity, SkipTriggerType,
};
use e_note_lib::ops;
use e_note_lib::reconcile::{empty_hash, load_project, prediction_hash};
use std::fs;

fn node<'a>(s: &'a ProjectSnapshot, id: &str) -> &'a ExperimentNode {
    s.node(id).unwrap_or_else(|| panic!("node {id} がない"))
}

fn child_input(parent: &str, slug: &str, skip: Option<(&str, &str)>) -> CreateNodeInput {
    CreateNodeInput {
        parent_id: Some(parent.to_string()),
        title: "  top_p を下げる  ".to_string(),
        slug: slug.to_string(),
        node_type: "experiment".to_string(),
        rationale: "温度ではなく top_p の効きを見たい".to_string(),
        parent_skip: skip.map(|(reason, trigger)| ParentSkipInput {
            reason: reason.to_string(),
            trigger_type: trigger.to_string(),
        }),
        body: String::new(),
        closes: false,
        config_from: None,
    }
}

// 1 ------------------------------------------------------------------------

#[test]
fn ac1_baseline_adopts_hash_and_changes_only_that_line() {
    let (_tmp, root) = sample_copy();
    let before = node_md(&root, "0001-baseline");
    let s = load_project(&root, NOW).unwrap();
    let n = node(&s, "0001");
    assert!(n.has_results);
    assert_eq!(
        n.meta.prediction_locked_at.as_deref(),
        Some("2026-11-10T11:30:00+09:00")
    );
    assert_eq!(
        n.meta.prediction_hash,
        Some(prediction_hash(&n.sections.prediction))
    );
    assert_eq!(n.prediction_state, PredictionState::Locked);
    assert_eq!(n.meta.status, NodeStatus::Reviewed);
    assert_eq!(n.gate, GateState::Clear);

    let after = node_md(&root, "0001-baseline");
    let (b, a): (Vec<&str>, Vec<&str>) = (before.lines().collect(), after.lines().collect());
    assert_eq!(b.len(), a.len());
    let changed: Vec<usize> = (0..b.len()).filter(|&i| b[i] != a[i]).collect();
    assert_eq!(changed.len(), 1);
    assert_eq!(b[changed[0]], "prediction_hash: null");
    assert_eq!(
        a[changed[0]],
        format!(
            "prediction_hash: {}",
            prediction_hash(&n.sections.prediction)
        )
    );
    assert_eq!(before.replace(b[changed[0]], a[changed[0]]), after);
}

// 2 / 3 / 4 ----------------------------------------------------------------

#[test]
fn ac2_to_4_sample_nodes_have_expected_states() {
    let (_tmp, root) = sample_copy();
    let s = load_project(&root, NOW).unwrap();

    let n2 = node(&s, "0002");
    assert!(n2.meta.prediction_hash.is_some());
    assert_eq!(n2.prediction_state, PredictionState::Locked);
    assert_eq!(n2.meta.status, NodeStatus::Done);
    assert_eq!(n2.gate, GateState::Required);

    let n3 = node(&s, "0003");
    assert!(!n3.has_results);
    assert_eq!(n3.prediction_state, PredictionState::Open);
    assert_eq!(n3.meta.status, NodeStatus::Planned);
    assert_eq!(n3.gate, GateState::Required);
    let config = n3.config.as_ref().unwrap();
    assert_eq!(config["generation"]["temperature"], serde_json::json!(0.2));
    assert_eq!(config["env"]["git_commit"], serde_json::json!("e4f5a6b"));
    assert!(n3.config_error.is_none());

    let n4 = node(&s, "0004");
    assert_eq!(n4.meta.node_type, NodeType::Issue);
    assert_eq!(n4.meta.status, NodeStatus::Open);
    assert_eq!(n4.gate, GateState::Clear);
    assert!(!n4.has_results && n4.runs.is_empty());
    assert!(n4.config_raw.is_none() && n4.config.is_none());

    assert!(s.issues.is_empty(), "{:?}", s.issues);
    assert_eq!(
        s.nodes.iter().map(|n| n.id.as_str()).collect::<Vec<_>>(),
        ["0001", "0002", "0003", "0004"]
    );
}

// 5 ------------------------------------------------------------------------

#[test]
fn ac5_second_open_changes_nothing() {
    let (_tmp, root) = sample_copy();
    let first = load_project(&root, NOW).unwrap();
    let tree = read_tree(&root);
    let second = load_project(&root, LATER).unwrap();
    assert_eq!(read_tree(&root), tree);
    assert_eq!(first, second);
}

#[test]
fn opening_never_touches_the_original_sample() {
    let before = read_tree(&sample_dir());
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    assert_eq!(read_tree(&sample_dir()), before);
}

// 6 ------------------------------------------------------------------------

#[test]
fn ac6_child_of_unreviewed_parent_needs_gate() {
    let (_tmp, root) = sample_copy();
    let err = ops::create_node(&root, &child_input("0002", "top-p", None), NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::GateRequired);
    assert!(!root.join("nodes/0005-top-p").exists());
}

#[test]
fn ac6_skip_with_next_child_creates_child_and_records_skip() {
    let (_tmp, root) = sample_copy();
    let input = child_input(
        "0002",
        "top-p",
        Some(("兄弟と比べてから考察したい", "next_child")),
    );
    let result = ops::create_node(&root, &input, NOW).unwrap();
    assert_eq!(result.node_id, "0005");
    let s = &result.snapshot;
    let child = node(s, "0005");
    assert_eq!(child.dir_name, "0005-top-p");
    assert_eq!(child.meta.title, "top_p を下げる");
    assert_eq!(child.meta.parent.as_deref(), Some("0002"));
    assert_eq!(child.meta.status, NodeStatus::Draft);
    assert_eq!(
        fs::read(root.join("nodes/0005-top-p/config.yaml")).unwrap(),
        fs::read(root.join("nodes/0002-list-format/config.yaml")).unwrap()
    );
    let parent = node(s, "0002");
    assert_eq!(parent.meta.status, NodeStatus::Skipped);
    let skip = parent.meta.skip.as_ref().unwrap();
    assert_eq!(skip.reason, "兄弟と比べてから考察したい");
    assert_eq!(skip.trigger_type, SkipTriggerType::NextChild);
    assert_eq!(skip.created_at, NOW);
    assert!(skip.resolved_at.is_none());
    assert_eq!(parent.gate, GateState::Required);
    assert!(s.issues.is_empty(), "{:?}", s.issues);
    assert!(!root.join("nodes/.tmp-0005-top-p").exists());

    // next_child は次の子作成でもう一度聞く
    let again = ops::create_node(&root, &child_input("0002", "other", None), LATER).unwrap_err();
    assert_eq!(again.code, ErrorCode::GateRequired);
}

#[test]
fn ac6_skip_with_presentation_defers_gate() {
    let (_tmp, root) = sample_copy();
    let input = child_input(
        "0002",
        "top-p",
        Some(("発表前にまとめて書く", "presentation")),
    );
    let s = ops::create_node(&root, &input, NOW).unwrap().snapshot;
    let parent = node(&s, "0002");
    assert_eq!(parent.gate, GateState::Deferred);
    assert_eq!(parent.meta.status, NodeStatus::Skipped);
    // deferred なら skip なしで次の子が作れ、skip は上書きされない
    let next = ops::create_node(&root, &child_input("0002", "second", None), LATER).unwrap();
    assert_eq!(next.node_id, "0006");
    let skip = node(&next.snapshot, "0002").meta.skip.clone().unwrap();
    assert_eq!(skip.created_at, NOW);
}

#[test]
fn new_node_md_follows_convention() {
    let (_tmp, root) = sample_copy();
    ops::create_node(&root, &child_input("0001", "top-p", None), NOW).unwrap();
    let expected = "---\nid: \"0005\"\ntitle: top_p を下げる\nparent: \"0001\"\nstatus: draft\ntype: experiment\ncreated_at: 2026-11-13T12:34:56+09:00\nrationale: 温度ではなく top_p の効きを見たい\ndiff_override_reason: null\nprediction_locked_at: null\nprediction_hash: null\nprediction_late: false\nskip: null\ncloses: false\n---\n\n## 問い\n\n## 予測\n\n## 予測とのズレ\n\n## 考察\n";
    assert_eq!(node_md(&root, "0005-top-p"), expected);
}

#[test]
fn create_node_validates_input() {
    let (_tmp, root) = sample_copy();
    let cases = [
        CreateNodeInput {
            slug: "Bad".into(),
            ..child_input("0001", "x", None)
        },
        CreateNodeInput {
            title: "  ".into(),
            ..child_input("0001", "x", None)
        },
        CreateNodeInput {
            title: "a\nb".into(),
            ..child_input("0001", "x", None)
        },
        CreateNodeInput {
            title: "あ".repeat(121),
            ..child_input("0001", "x", None)
        },
        CreateNodeInput {
            rationale: " ".into(),
            ..child_input("0001", "x", None)
        },
        CreateNodeInput {
            node_type: "issue".into(),
            ..child_input("0004", "x", None)
        },
        child_input("0002", "x", Some(("  ", "next_child"))),
        child_input("0002", "x", Some(("r", "date"))),
    ];
    for input in &cases {
        let err = ops::create_node(&root, input, NOW).unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidInput, "{input:?}");
    }
    let err = ops::create_node(&root, &child_input("0099", "x", None), NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound);
}

#[test]
fn root_node_in_empty_project_writes_template_and_skeleton() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    let s = load_project(root, NOW).unwrap();
    assert!(s.nodes.is_empty() && !s.template_exists);
    let input = CreateNodeInput {
        parent_id: None,
        ..child_input("x", "baseline", None)
    };
    let result = ops::create_node(root, &input, NOW).unwrap();
    assert_eq!(result.node_id, "0001");
    assert!(result.snapshot.template_exists);
    assert_eq!(result.snapshot.template.ignore_in_diff, vec!["run.seeds"]);
    let config = node(&result.snapshot, "0001").config.as_ref().unwrap();
    let keys: Vec<&String> = config.as_object().unwrap().keys().collect();
    assert_eq!(
        keys,
        [
            "model",
            "generation",
            "prompt",
            "data",
            "retrieval",
            "eval",
            "run",
            "env"
        ]
    );
}

#[test]
fn new_root_can_copy_config_from_an_existing_experiment() {
    let (_tmp, root) = sample_copy();
    let input = CreateNodeInput {
        parent_id: None,
        config_from: Some("0002".into()),
        ..child_input("x", "new-data", None)
    };
    let result = ops::create_node(&root, &input, NOW).unwrap();
    assert_eq!(result.node_id, "0005");
    assert_eq!(
        fs::read(root.join("nodes/0005-new-data/config.yaml")).unwrap(),
        fs::read(root.join("nodes/0002-list-format/config.yaml")).unwrap()
    );
    assert_eq!(node(&result.snapshot, "0005").meta.parent, None);
    // コピー元は親ではないので、考察が空でもゲートはかからず、skip も書かない
    assert!(node(&result.snapshot, "0002").meta.skip.is_none());
}

#[test]
fn config_from_is_only_for_new_root_experiments() {
    let (_tmp, root) = sample_copy();
    let invalid = [
        // 親があるときは親からコピーする
        CreateNodeInput {
            config_from: Some("0002".into()),
            ..child_input("0001", "x", None)
        },
        // issue はコピー元にできない
        CreateNodeInput {
            parent_id: None,
            config_from: Some("0004".into()),
            ..child_input("x", "x", None)
        },
        // issue には config が無い
        CreateNodeInput {
            parent_id: None,
            node_type: "issue".into(),
            rationale: String::new(),
            config_from: Some("0002".into()),
            ..child_input("x", "x", None)
        },
    ];
    for input in &invalid {
        let err = ops::create_node(&root, input, NOW).unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidInput, "{input:?}");
    }
    let missing = CreateNodeInput {
        parent_id: None,
        config_from: Some("0099".into()),
        ..child_input("x", "x", None)
    };
    assert_eq!(
        ops::create_node(&root, &missing, NOW).unwrap_err().code,
        ErrorCode::NotFound
    );
    assert!(!root.join("nodes/0005-x").exists());
}

#[test]
fn next_id_counts_unreadable_folders() {
    let (_tmp, root) = sample_copy();
    fs::create_dir_all(root.join("nodes/0009_broken")).unwrap();
    let r = ops::create_node(&root, &child_input("0001", "after", None), NOW).unwrap();
    assert_eq!(r.node_id, "0010");
}

// 7 ------------------------------------------------------------------------

#[test]
fn ac7_results_arriving_lock_prediction_and_mark_done() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    write(
        &root,
        "nodes/0003-temp-low/runs/seed0/metrics.json",
        r#"{"metrics":{"exact_match":0.6}}"#,
    );
    let s = load_project(&root, LATER).unwrap();
    let n = node(&s, "0003");
    assert!(n.has_results);
    assert_eq!(n.meta.prediction_locked_at.as_deref(), Some(LATER));
    assert_eq!(
        n.meta.prediction_hash,
        Some(prediction_hash(&n.sections.prediction))
    );
    assert_eq!(n.prediction_state, PredictionState::Locked);
    assert_eq!(n.meta.status, NodeStatus::Done);
    assert_eq!(
        n.runs[0].metrics.as_ref().unwrap()["exact_match"],
        serde_json::json!(0.6)
    );
}

#[test]
fn ac7_text_result_in_summary_also_locks_prediction() {
    // 数値でない結果（文章）は summary.md に書く。書いた時点で結果が入ったとして予測をロックする
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let s = ops::save_summary(&root, "0003", "  \n", NOW).unwrap();
    assert!(!node(&s, "0003").has_results, "空白だけなら結果ではない");
    let s = ops::save_summary(
        &root,
        "0003",
        "部品は試料名・実験の種類・装置名の 3 つ",
        LATER,
    )
    .unwrap();
    let n = node(&s, "0003");
    assert!(n.has_results);
    assert!(n.runs.is_empty());
    assert_eq!(n.meta.prediction_locked_at.as_deref(), Some(LATER));
    assert_eq!(n.prediction_state, PredictionState::Locked);
    assert_eq!(n.meta.status, NodeStatus::Done);
}

// 8 ------------------------------------------------------------------------

#[test]
fn ac8_writing_gap_and_discussion_marks_reviewed() {
    let (_tmp, root) = sample_copy();
    ops::save_section(&root, "0002", "gap", "0.68 で予測より少し上。", NOW).unwrap();
    let s = ops::save_section(&root, "0002", "discussion", "リスト強制が効いた。", NOW).unwrap();
    let n = node(&s, "0002");
    assert_eq!(n.meta.status, NodeStatus::Reviewed);
    assert_eq!(n.gate, GateState::Clear);
    assert_eq!(n.sections.gap, "0.68 で予測より少し上。");
    let md = node_md(&root, "0002-list-format");
    assert!(
        md.ends_with("## 予測とのズレ\n0.68 で予測より少し上。\n\n## 考察\nリスト強制が効いた。\n"),
        "{md}"
    );
}

#[test]
fn ac8_writing_resolves_skip() {
    let (_tmp, root) = sample_copy();
    let input = child_input("0002", "top-p", Some(("後で書く", "next_child")));
    ops::create_node(&root, &input, NOW).unwrap();
    ops::save_section(&root, "0002", "gap", "ズレ", LATER).unwrap();
    let s = ops::save_section(&root, "0002", "discussion", "考察", LATER).unwrap();
    let n = node(&s, "0002");
    assert_eq!(n.meta.status, NodeStatus::Reviewed);
    let skip = n.meta.skip.as_ref().unwrap();
    assert_eq!(skip.resolved_at.as_deref(), Some(LATER));
    assert!(!skip.is_active());
    assert!(
        node_md(&root, "0002-list-format").contains("  resolved_at: 2026-11-14T09:00:00+09:00\n")
    );
}

// 9 ------------------------------------------------------------------------

#[test]
fn ac9_locked_prediction_cannot_be_saved() {
    let (_tmp, root) = sample_copy();
    let before = node_md(&root, "0001-baseline");
    let err = ops::save_section(&root, "0001", "prediction", "書き換え", NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::PredictionLocked);
    // reconcile による hash の引き取り以外は変わっていない
    assert!(node_md(&root, "0001-baseline").contains(&before[before.find("## 問い").unwrap()..]));
}

#[test]
fn tampered_prediction_is_detected_and_locked() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let md = node_md(&root, "0001-baseline").replace("正解率は6割前後", "正解率は9割");
    write(&root, "nodes/0001-baseline/node.md", &md);
    let s = load_project(&root, LATER).unwrap();
    assert_eq!(node(&s, "0001").prediction_state, PredictionState::Tampered);
    let err = ops::save_section(&root, "0001", "prediction", "戻す", LATER).unwrap_err();
    assert_eq!(err.code, ErrorCode::PredictionLocked);
}

// 10 -----------------------------------------------------------------------

#[test]
fn ac10_missing_prediction_then_late() {
    let (_tmp, root) = sample_copy();
    ops::save_section(&root, "0003", "prediction", "", NOW).unwrap();
    write(
        &root,
        "nodes/0003-temp-low/runs/seed0/metrics.json",
        r#"{"metrics":{"exact_match":0.6}}"#,
    );
    let s = load_project(&root, NOW).unwrap();
    let n = node(&s, "0003");
    assert_eq!(n.prediction_state, PredictionState::Missing);
    assert_eq!(n.meta.prediction_hash, Some(empty_hash()));
    assert!(!n.meta.prediction_late);
    assert_eq!(n.meta.status, NodeStatus::Done);

    let s = ops::save_section(&root, "0003", "prediction", "後から書いた予測", LATER).unwrap();
    let n = node(&s, "0003");
    assert_eq!(n.prediction_state, PredictionState::Late);
    assert!(n.meta.prediction_late);
    assert!(node_md(&root, "0003-temp-low").contains("prediction_late: true\n"));
}

// 11 -----------------------------------------------------------------------

#[test]
fn ac11_trailing_comments_survive_rewrites() {
    let (_tmp, root) = sample_copy();
    let md = node_md(&root, "0002-list-format")
        .replace(
            "status: done\n",
            "status: done            # draft | planned | running | done | reviewed | skipped\n",
        )
        .replace(
            "skip: null\n",
            "skip: null\n# skip:\n#   reason: 兄弟ノードの結果と比べてから考察したい\n",
        );
    write(&root, "nodes/0002-list-format/node.md", &md);
    ops::save_section(&root, "0002", "gap", "ズレ", NOW).unwrap();
    ops::save_section(&root, "0002", "discussion", "考察", NOW).unwrap();
    let after = node_md(&root, "0002-list-format");
    assert!(
        after.contains(
            "status: reviewed        # draft | planned | running | done | reviewed | skipped\n"
        ),
        "{after}"
    );
    assert!(
        after.contains("skip: null\n# skip:\n#   reason: 兄弟ノードの結果と比べてから考察したい\n")
    );
}

// 12 -----------------------------------------------------------------------

#[test]
fn ac12_convention_violations_become_issues() {
    let (_tmp, root) = sample_copy();
    fs::create_dir_all(root.join("nodes/bad_name")).unwrap();
    fs::create_dir_all(root.join("nodes/0006-empty")).unwrap();
    let dup = node_md(&root, "0004-q-iupac").replace("id: \"0004\"", "id: \"0002\"");
    write(&root, "nodes/0007-dup/node.md", &dup);
    let orphan = node_md(&root, "0004-q-iupac")
        .replace("id: \"0004\"", "id: \"0008\"")
        .replace("parent: \"0001\"", "parent: \"0099\"");
    write(&root, "nodes/0008-orphan/node.md", &orphan);
    write(
        &root,
        "nodes/0003-temp-low/runs/seed0/metrics.json",
        "{oops",
    );
    write(&root, "nodes/0009-nofm/node.md", "frontmatter なし\n");

    let s = load_project(&root, NOW).unwrap();
    let has =
        |sev: Severity, path: &str| s.issues.iter().any(|i| i.severity == sev && i.path == path);
    assert!(has(Severity::Error, "nodes/bad_name"), "{:?}", s.issues);
    assert!(has(Severity::Error, "nodes/0006-empty/node.md"));
    assert!(has(Severity::Error, "nodes/0007-dup"));
    assert!(has(Severity::Warning, "nodes/0008-orphan/node.md"));
    assert!(has(
        Severity::Warning,
        "nodes/0003-temp-low/runs/seed0/metrics.json"
    ));
    assert!(has(Severity::Error, "nodes/0009-nofm/node.md"));

    let ids: Vec<&str> = s.nodes.iter().map(|n| n.id.as_str()).collect();
    assert_eq!(ids, ["0001", "0002", "0003", "0004", "0008"]);
    assert_eq!(node(&s, "0002").dir_name, "0002-list-format");
    let run = &node(&s, "0003").runs[0];
    assert!(run.error.is_some() && run.metrics.as_ref().unwrap().is_empty());
}

#[test]
fn broken_config_is_reported_but_node_loads() {
    let (_tmp, root) = sample_copy();
    write(
        &root,
        "nodes/0003-temp-low/config.yaml",
        "model: [unclosed\n",
    );
    let s = load_project(&root, NOW).unwrap();
    let n = node(&s, "0003");
    assert!(n.config.is_none() && n.config_error.is_some() && n.config_raw.is_some());
    assert!(
        s.issues
            .iter()
            .any(|i| i.severity == Severity::Error && i.path == "nodes/0003-temp-low/config.yaml")
    );
}
