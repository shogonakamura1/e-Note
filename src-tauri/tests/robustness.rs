//! レビューで見つかった壊れ方への備え（frontmatter の検証、外部編集との競合、上限、空の metrics.json）。

mod common;

use common::{LATER, NOW, node_md, sample_copy, write};
use e_note_lib::error::ErrorCode;
use e_note_lib::model::{NodeStatus, PredictionState, Severity};
use e_note_lib::ops;
use e_note_lib::reconcile::load_project;
use std::fs;

/// 0002 の frontmatter を想定外の書式にしてから、書き換えが必要な操作をして、
/// ファイルが 1 バイトも変わらずエラーになることを確かめる。
fn assert_save_refused(from: &str, to: &str, key: &str) {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let md = node_md(&root, "0002-list-format").replacen(from, to, 1);
    assert_ne!(
        md,
        node_md(&root, "0002-list-format"),
        "置き換え対象がない: {from}"
    );
    write(&root, "nodes/0002-list-format/node.md", &md);
    // gap と discussion を書くと status: reviewed への書き換えが要る
    let gap = ops::save_section(&root, "0002", "gap", "ズレ", NOW).unwrap();
    let after_gap = node_md(&root, "0002-list-format");
    let err = ops::save_section(&root, "0002", "discussion", "考察", LATER);
    let s = load_project(&root, LATER).unwrap();
    let issue = s
        .issues
        .iter()
        .find(|i| i.path == "nodes/0002-list-format/node.md" && i.severity == Severity::Error)
        .unwrap_or_else(|| panic!("issue が無い: {:?} / {err:?} / {gap:?}", s.issues));
    assert!(
        issue.message.contains("手で整えてください"),
        "{}",
        issue.message
    );
    assert!(issue.message.contains(key), "{}", issue.message);
    // 本文の保存はできるが、frontmatter は 1 バイトも変わらない
    let after = node_md(&root, "0002-list-format");
    let fm = |t: &str| t[..t.find("\n---\n").unwrap()].to_string();
    assert_eq!(fm(&after), fm(&md));
    assert_eq!(fm(&after_gap), fm(&md));
}

#[test]
fn meta_update_refuses_quoted_string_continued_at_column0() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let md = node_md(&root, "0002-list-format").replacen(
        "rationale: ベースラインの取りこぼしが「複数化合物の文」に集中していたので、出力形式だけ変えて切り分ける\n",
        "rationale: \"長い説明\n続き\"\n",
        1,
    );
    write(&root, "nodes/0002-list-format/node.md", &md);
    let patch = e_note_lib::model::NodeMetaPatch {
        rationale: Some("短く".into()),
        ..Default::default()
    };
    let err = ops::update_node_meta(&root, "0002", &patch, NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::Parse);
    assert!(err.message.contains("rationale") && err.message.contains("手で整えてください"));
    assert_eq!(node_md(&root, "0002-list-format"), md, "1 バイトも変えない");
    // 隣のキー（status）の差し替えは YAML を壊さないので通る
    ops::save_section(&root, "0002", "gap", "ズレ", NOW).unwrap();
    let s = ops::save_section(&root, "0002", "discussion", "考察", NOW).unwrap();
    assert_eq!(s.node("0002").unwrap().meta.status, NodeStatus::Reviewed);
    assert_eq!(
        s.node("0002").unwrap().meta.rationale.as_deref(),
        Some("長い説明 続き")
    );
}

#[test]
fn reconcile_refuses_space_before_colon() {
    assert_save_refused("status: done\n", "status : done\n", "status");
}

#[test]
fn reconcile_refuses_quoted_key() {
    assert_save_refused("status: done\n", "\"status\": done\n", "status");
}

#[test]
fn reconcile_refuses_skip_block_split_by_comment() {
    // skip ブロックの途中に 0 桁目のコメント。書いて解消（resolved_at の追記）は読み戻しで確かめられる
    // ので通るが、ブロックを丸ごと書き直す操作（新しい skip）は拒否される。
    let (_tmp, root) = sample_copy();
    let md = node_md(&root, "0002-list-format").replace(
        "skip: null\n",
        "skip:\n  reason: 前の理由\n# メモ\n  trigger: { type: next_child }\n  created_at: 2026-11-12T00:00:00+09:00\n",
    );
    write(&root, "nodes/0002-list-format/node.md", &md);
    load_project(&root, NOW).unwrap();
    let before = node_md(&root, "0002-list-format");
    let input = e_note_lib::model::CreateNodeInput {
        parent_id: Some("0002".into()),
        title: "子".into(),
        slug: "child".into(),
        node_type: "experiment".into(),
        rationale: "r".into(),
        parent_skip: Some(e_note_lib::model::ParentSkipInput {
            reason: "新しい理由".into(),
            trigger_type: "next_child".into(),
        }),
        body: String::new(),
        closes: false,
        config_from: None,
    };
    let err = ops::create_node(&root, &input, NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::Parse);
    assert!(err.message.contains("skip"), "{}", err.message);
    assert_eq!(node_md(&root, "0002-list-format"), before);
    assert!(!root.join("nodes/0005-child").exists(), "子は取り消される");
}

#[test]
fn reconcile_refuses_indented_frontmatter() {
    let (_tmp, root) = sample_copy();
    let md = node_md(&root, "0003-temp-low");
    let (fm_end, _) = md.match_indices("\n---\n").next().unwrap();
    let indented: String = md[4..fm_end + 1]
        .lines()
        .map(|l| format!("  {l}\n"))
        .collect();
    let md = format!("---\n{indented}{}", &md[fm_end + 1..]);
    write(&root, "nodes/0003-temp-low/node.md", &md);
    write(
        &root,
        "nodes/0003-temp-low/runs/seed0/metrics.json",
        r#"{"metrics":{"a":1}}"#,
    );
    let s = load_project(&root, NOW).unwrap();
    assert_eq!(node_md(&root, "0003-temp-low"), md, "1 バイトも変えない");
    assert!(s.issues.iter().any(
        |i| i.path == "nodes/0003-temp-low/node.md" && i.message.contains("手で整えてください")
    ));
    assert_eq!(
        s.node("0003").unwrap().prediction_state,
        PredictionState::Open
    );
}

#[test]
fn skip_resolution_appends_one_line_and_keeps_extras() {
    let (_tmp, root) = sample_copy();
    let md = node_md(&root, "0002-list-format").replace(
        "skip: null\n",
        "skip:\n  reason: 後で   # 理由のメモ\n  trigger: { type: next_child }\n  created_at: 2026-11-12T00:00:00+09:00\n  asked_by: 自分\n",
    );
    write(&root, "nodes/0002-list-format/node.md", &md);
    ops::save_section(&root, "0002", "gap", "ズレ", NOW).unwrap();
    let s = ops::save_section(&root, "0002", "discussion", "考察", LATER).unwrap();
    assert_eq!(s.node("0002").unwrap().meta.status, NodeStatus::Reviewed);
    let after = node_md(&root, "0002-list-format");
    assert!(after.contains(
        "  reason: 後で   # 理由のメモ\n  trigger: { type: next_child }\n  created_at: 2026-11-12T00:00:00+09:00\n  asked_by: 自分\n  resolved_at: 2026-11-14T09:00:00+09:00\n"
    ), "{after}");
}

#[test]
fn reconcile_does_not_overwrite_a_concurrent_external_save() {
    // スキャンで読んだ内容と、書く直前のファイルが違えば書かない。
    // 実際の競合は再現しにくいので、書き込みの土台（write_if_unchanged）で確かめる。
    let (_tmp, root) = sample_copy();
    let path = root.join("nodes/0002-list-format/node.md");
    let scanned = fs::read_to_string(&path).unwrap();
    write(
        &root,
        "nodes/0002-list-format/node.md",
        "外部エディタの保存\n",
    );
    let wrote =
        e_note_lib::fsutil::write_if_unchanged(&root, &path, &scanned, "reconcile").unwrap();
    assert!(!wrote);
    assert_eq!(fs::read_to_string(&path).unwrap(), "外部エディタの保存\n");
}

#[test]
fn empty_metrics_file_does_not_count_as_results() {
    let (_tmp, root) = sample_copy();
    write(&root, "nodes/0003-temp-low/runs/seed0/metrics.json", "");
    let s = load_project(&root, NOW).unwrap();
    let n = s.node("0003").unwrap();
    assert!(!n.has_results);
    assert!(n.runs[0].metrics.is_none() && n.runs[0].error.is_none());
    assert_eq!(n.prediction_state, PredictionState::Open);
    assert_eq!(n.meta.status, NodeStatus::Planned);
    // 中身があって壊れているなら結果あり（error 付き）
    write(
        &root,
        "nodes/0003-temp-low/runs/seed0/metrics.json",
        "{oops",
    );
    let s = load_project(&root, NOW).unwrap();
    let n = s.node("0003").unwrap();
    assert!(n.has_results && n.runs[0].error.is_some());
}

#[test]
fn oversized_files_are_not_read() {
    let (_tmp, root) = sample_copy();
    let big = "a".repeat(5 * 1024 * 1024 + 1);
    write(&root, "nodes/0001-baseline/summary.md", &big);
    write(
        &root,
        "nodes/0003-temp-low/config.yaml",
        &format!("k: {big}\n"),
    );
    write(
        &root,
        "nodes/0002-list-format/runs/seed2/metrics.json",
        &big,
    );
    let md = format!("{}\n{big}\n", node_md(&root, "0004-q-iupac"));
    write(&root, "nodes/0004-q-iupac/node.md", &md);
    let s = load_project(&root, NOW).unwrap();
    let has = |path: &str| {
        s.issues
            .iter()
            .any(|i| i.path == path && i.message.contains("5MB"))
    };
    assert!(has("nodes/0001-baseline/summary.md"), "{:?}", s.issues);
    assert!(has("nodes/0003-temp-low/config.yaml"));
    assert!(has("nodes/0002-list-format/runs/seed2/metrics.json"));
    assert!(has("nodes/0004-q-iupac/node.md"));
    assert!(s.node("0004").is_none());
    assert!(s.node("0001").unwrap().summary.is_none());
    let n3 = s.node("0003").unwrap();
    assert!(n3.config_raw.is_none() && n3.config.is_none() && n3.config_error.is_some());
    let run = &s.node("0002").unwrap().runs[2];
    assert!(run.metrics.is_none() && run.error.is_some());
}

#[test]
fn snapshot_revision_is_zero_from_scan_and_ignored_by_content_comparison() {
    let (_tmp, root) = sample_copy();
    let a = load_project(&root, NOW).unwrap();
    assert_eq!(a.revision, 0);
    let b = e_note_lib::model::ProjectSnapshot {
        revision: 7,
        ..load_project(&root, LATER).unwrap()
    };
    assert!(a.same_content(&b));
    let json = serde_json::to_value(&b).unwrap();
    assert_eq!(json["revision"], serde_json::json!(7));
}
