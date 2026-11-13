//! 受け入れ条件以外の操作（メタ更新・config / summary 保存・EXPERIMENTS.md・図）。

mod common;

use common::{NOW, node_md, sample_copy, write};
use e_note_lib::error::ErrorCode;
use e_note_lib::model::{ExperimentsMdState, NodeMetaPatch, NodeStatus, NodeType, ProjectSnapshot};
use e_note_lib::ops;
use e_note_lib::reconcile::load_project;
use e_note_lib::templates::EXPERIMENTS_MD;
use std::fs;

fn status_of(s: &ProjectSnapshot, id: &str) -> NodeStatus {
    s.node(id).unwrap().meta.status
}

#[test]
fn update_meta_changes_only_given_fields() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let before = node_md(&root, "0003-temp-low");
    let patch = NodeMetaPatch {
        title: Some(" 温度を 0.2 に ".into()),
        diff_override_reason: Some("env は CI の都合で変わった".into()),
        status: Some("running".into()),
        ..Default::default()
    };
    let s = ops::update_node_meta(&root, "0003", &patch, NOW).unwrap();
    let n = s.node("0003").unwrap();
    assert_eq!(n.meta.title, "温度を 0.2 に");
    assert_eq!(
        n.meta.diff_override_reason.as_deref(),
        Some("env は CI の都合で変わった")
    );
    assert_eq!(n.meta.status, NodeStatus::Running);
    assert_eq!(n.dir_name, "0003-temp-low");
    let after = node_md(&root, "0003-temp-low");
    let changed = before
        .lines()
        .zip(after.lines())
        .filter(|(a, b)| a != b)
        .count();
    assert_eq!(changed, 3);

    let clear = NodeMetaPatch {
        diff_override_reason: Some("  ".into()),
        ..Default::default()
    };
    let s = ops::update_node_meta(&root, "0003", &clear, NOW).unwrap();
    assert!(s.node("0003").unwrap().meta.diff_override_reason.is_none());
    assert!(node_md(&root, "0003-temp-low").contains("diff_override_reason: null\n"));
}

#[test]
fn update_meta_rejects_status_and_type_changes_after_results() {
    let (_tmp, root) = sample_copy();
    let status = NodeMetaPatch {
        status: Some("draft".into()),
        ..Default::default()
    };
    assert_eq!(
        ops::update_node_meta(&root, "0002", &status, NOW)
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
    let auto = NodeMetaPatch {
        status: Some("done".into()),
        ..Default::default()
    };
    assert_eq!(
        ops::update_node_meta(&root, "0003", &auto, NOW)
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
    let to_q = NodeMetaPatch {
        node_type: Some("question".into()),
        ..Default::default()
    };
    assert_eq!(
        ops::update_node_meta(&root, "0002", &to_q, NOW)
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
}

#[test]
fn question_with_children_cannot_be_made_and_experiment_gets_parent_config() {
    let (_tmp, root) = sample_copy();
    // 0003 は結果が無く、子も無い → question にできる
    let to_q = NodeMetaPatch {
        node_type: Some("question".into()),
        ..Default::default()
    };
    let s = ops::update_node_meta(&root, "0003", &to_q, NOW).unwrap();
    assert_eq!(s.node("0003").unwrap().meta.node_type, NodeType::Question);
    // 0004 を実験にすると親 0001 の config.yaml がコピーされる
    let to_e = NodeMetaPatch {
        node_type: Some("experiment".into()),
        ..Default::default()
    };
    let s = ops::update_node_meta(&root, "0004", &to_e, NOW).unwrap();
    assert_eq!(s.node("0004").unwrap().meta.node_type, NodeType::Experiment);
    assert_eq!(
        fs::read(root.join("nodes/0004-q-iupac/config.yaml")).unwrap(),
        fs::read(root.join("nodes/0001-baseline/config.yaml")).unwrap()
    );
}

#[test]
fn save_config_keeps_raw_text_and_rejects_bad_yaml() {
    let (_tmp, root) = sample_copy();
    let raw = "# コメントは残る\nmodel:\n  name: x   # 行末\n";
    let s = ops::save_config(&root, "0003", raw, NOW).unwrap();
    assert_eq!(s.node("0003").unwrap().config_raw.as_deref(), Some(raw));
    assert_eq!(
        fs::read_to_string(root.join("nodes/0003-temp-low/config.yaml")).unwrap(),
        raw
    );
    let err = ops::save_config(&root, "0003", "a: [", NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::Parse);
    assert_eq!(
        ops::save_config(&root, "0003", "- a\n", NOW)
            .unwrap_err()
            .code,
        ErrorCode::Parse
    );
    assert_eq!(
        fs::read_to_string(root.join("nodes/0003-temp-low/config.yaml")).unwrap(),
        raw
    );
    assert!(ops::save_config(&root, "0003", "", NOW).is_ok());
    assert_eq!(
        ops::save_config(&root, "0004", "a: 1", NOW)
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
}

#[test]
fn save_summary_creates_file() {
    let (_tmp, root) = sample_copy();
    let s = ops::save_summary(&root, "0003", "# 結果\n", NOW).unwrap();
    assert_eq!(s.node("0003").unwrap().summary.as_deref(), Some("# 結果\n"));
}

#[test]
fn experiments_md_generation_respects_existing_file() {
    let (_tmp, root) = sample_copy();
    assert_eq!(
        load_project(&root, NOW).unwrap().experiments_md,
        ExperimentsMdState::Missing
    );
    let s = ops::generate_experiments_md(&root, false, NOW).unwrap();
    assert_eq!(s.experiments_md, ExperimentsMdState::Current);
    assert_eq!(
        fs::read_to_string(root.join("EXPERIMENTS.md")).unwrap(),
        EXPERIMENTS_MD
    );
    write(&root, "EXPERIMENTS.md", "手で書き換えた\n");
    assert_eq!(
        load_project(&root, NOW).unwrap().experiments_md,
        ExperimentsMdState::Outdated
    );
    let err = ops::generate_experiments_md(&root, false, NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::AlreadyExists);
    let s = ops::generate_experiments_md(&root, true, NOW).unwrap();
    assert_eq!(s.experiments_md, ExperimentsMdState::Current);
}

#[test]
fn figures_are_listed_and_read_as_data_urls() {
    let (_tmp, root) = sample_copy();
    write(&root, "nodes/0001-baseline/figures/plot10.png", "png");
    write(&root, "nodes/0001-baseline/figures/plot2.PNG", "png2");
    write(&root, "nodes/0001-baseline/figures/notes.txt", "x");
    let s = load_project(&root, NOW).unwrap();
    assert_eq!(s.node("0001").unwrap().figures, ["plot2.PNG", "plot10.png"]);
    let dir = ops::resolve_node_dir(&root, "0001", None).unwrap();
    assert_eq!(dir, "0001-baseline");
    let url = ops::read_figure(&root, &dir, "plot10.png").unwrap();
    assert_eq!(url, "data:image/png;base64,cG5n");
    for bad in ["../node.md", "notes.txt", "x/plot10.png", "missing.png"] {
        assert!(ops::read_figure(&root, &dir, bad).is_err(), "{bad}");
    }
    assert!(ops::read_figure(&root, "../x", "plot10.png").is_err());
}

#[test]
fn node_dir_resolution_uses_known_name_then_folder_names() {
    let (_tmp, root) = sample_copy();
    assert_eq!(
        ops::resolve_node_dir(&root, "0002", Some("0002-list-format")).unwrap(),
        "0002-list-format"
    );
    // 知っていた名前が消えていたらフォルダ名から引き直す
    assert_eq!(
        ops::resolve_node_dir(&root, "0002", Some("0002-renamed")).unwrap(),
        "0002-list-format"
    );
    let err = ops::resolve_node_dir(&root, "0099", None).unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound);
}

#[test]
fn section_save_rejects_heading_lines_and_unknown_sections() {
    let (_tmp, root) = sample_copy();
    let err = ops::save_section(&root, "0002", "gap", "a\n## 考察\nb", NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidInput);
    let err = ops::save_section(&root, "0002", "summary", "x", NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidInput);
    let err = ops::save_section(&root, "0099", "gap", "x", NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound);
}

#[test]
fn missing_heading_is_rebuilt_on_save() {
    let (_tmp, root) = sample_copy();
    let md = node_md(&root, "0003-temp-low").replace("## 予測とのズレ\n\n", "");
    write(&root, "nodes/0003-temp-low/node.md", &md);
    let s = ops::save_section(&root, "0003", "gap", "ズレ", NOW).unwrap();
    assert_eq!(s.node("0003").unwrap().sections.gap, "ズレ");
    assert!(node_md(&root, "0003-temp-low").ends_with("## 予測とのズレ\nズレ\n\n## 考察\n"));
    assert_eq!(status_of(&s, "0003"), NodeStatus::Planned);
}

#[test]
fn heading_hidden_behind_lone_cr_is_rejected() {
    let (_tmp, root) = sample_copy();
    let before = node_md(&root, "0002-list-format");
    let err = ops::save_section(&root, "0002", "gap", "x\r## 考察\ny", NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidInput);
    assert!(
        node_md(&root, "0002-list-format").contains(&before[before.find("## 問い").unwrap()..])
    );
}

#[test]
fn question_to_experiment_writes_node_md_before_config() {
    let (_tmp, root) = sample_copy();
    // frontmatter が想定外の書式（type の前に空白）で書き換えられないなら、config.yaml も作らない
    let md = node_md(&root, "0004-q-iupac").replace("type: question", "type : question");
    write(&root, "nodes/0004-q-iupac/node.md", &md);
    let to_e = NodeMetaPatch {
        node_type: Some("experiment".into()),
        ..Default::default()
    };
    let err = ops::update_node_meta(&root, "0004", &to_e, NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::Parse);
    assert!(err.message.contains("type"));
    assert!(!root.join("nodes/0004-q-iupac/config.yaml").exists());
    assert_eq!(node_md(&root, "0004-q-iupac"), md);
}
