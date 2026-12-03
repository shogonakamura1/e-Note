//! ノードの削除。子は消したノードの親につなぎ直し、フォルダはゴミ箱へ移す（テストでは一時フォルダへ）。

mod common;

use common::{NOW, node_md, read_tree, sample_copy};
use e_note_lib::error::ErrorCode;
use e_note_lib::model::{CreateNodeInput, NodeType, ParentSkipInput, ProjectSnapshot};
use e_note_lib::ops;
use e_note_lib::reconcile::load_project;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

fn input(parent: Option<&str>, node_type: &str, slug: &str) -> CreateNodeInput {
    CreateNodeInput {
        parent_id: parent.map(str::to_string),
        title: format!("{slug} のノード"),
        slug: slug.to_string(),
        node_type: node_type.to_string(),
        rationale: "次に確かめたい".to_string(),
        body: "なぜここから".to_string(),
        parent_skip: None,
        closes: false,
        config_from: None,
    }
}

fn create(root: &Path, i: CreateNodeInput) -> String {
    ops::create_node(root, &i, NOW).unwrap().node_id
}

fn with_skip(i: CreateNodeInput) -> CreateNodeInput {
    CreateNodeInput {
        parent_skip: Some(ParentSkipInput {
            reason: "先に子を作る".into(),
            trigger_type: "next_child".into(),
        }),
        ..i
    }
}

/// ゴミ箱の代わりに `trash` フォルダへ移す。
fn fake_trash(trash: &Path) -> impl FnOnce(&Path) -> io::Result<()> + use<> {
    let trash = trash.to_path_buf();
    move |dir: &Path| {
        fs::create_dir_all(&trash)?;
        fs::rename(dir, trash.join(dir.file_name().unwrap()))
    }
}

fn trash_dir(root: &Path) -> PathBuf {
    root.parent().unwrap().join("trash")
}

fn delete(root: &Path, id: &str) -> ProjectSnapshot {
    ops::delete_node_with(root, id, NOW, fake_trash(&trash_dir(root))).unwrap()
}

fn never_called(_: &Path) -> io::Result<()> {
    panic!("検証で止まるはずなので、ゴミ箱には移さない")
}

fn parent_of(s: &ProjectSnapshot, id: &str) -> Option<String> {
    s.node(id).unwrap().meta.parent.clone()
}

// つなぎ直し ------------------------------------------------------------------

#[test]
fn deleting_a_middle_experiment_reconnects_children_to_its_parent() {
    let (_tmp, root) = sample_copy();
    let middle = create(&root, input(Some("0001"), "experiment", "middle"));
    let exp = create(
        &root,
        with_skip(input(Some(&middle), "experiment", "below")),
    );
    let issue = create(&root, input(Some(&middle), "issue", "idea"));
    let before_exp = node_md(&root, "0006-below");
    let before_issue = node_md(&root, "0007-idea");
    assert!(
        load_project(&root, NOW)
            .unwrap()
            .node(&middle)
            .unwrap()
            .meta
            .skip
            .is_some()
    );

    let s = delete(&root, &middle);
    assert!(s.node(&middle).is_none());
    assert!(!root.join("nodes/0005-middle").exists());
    assert!(
        trash_dir(&root).join("0005-middle/node.md").is_file(),
        "ゴミ箱に移る"
    );
    assert_eq!(parent_of(&s, &exp).as_deref(), Some("0001"));
    assert_eq!(parent_of(&s, &issue).as_deref(), Some("0001"));
    // 変えるのは parent の行だけ
    assert_eq!(
        node_md(&root, "0006-below"),
        before_exp.replace("parent: \"0005\"", "parent: \"0001\"")
    );
    assert_eq!(
        node_md(&root, "0007-idea"),
        before_issue.replace("parent: \"0005\"", "parent: \"0001\"")
    );
    // 消したノードに付いていた skip（考察負債）は一緒に消える
    assert!(s.nodes.iter().all(|n| n.meta.active_skip().is_none()));
    assert!(s.issues.is_empty(), "{:?}", s.issues);
}

#[test]
fn deleting_a_root_experiment_makes_its_children_roots() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let before: Vec<String> = ["0002-list-format", "0003-temp-low", "0004-q-iupac"]
        .iter()
        .map(|d| node_md(&root, d))
        .collect();
    let s = delete(&root, "0001");
    assert!(s.node("0001").is_none());
    for id in ["0002", "0003", "0004"] {
        assert_eq!(parent_of(&s, id), None, "{id}");
    }
    let issue = s.node("0004").unwrap();
    assert_eq!(
        issue.meta.node_type,
        NodeType::Issue,
        "親のない issue になる"
    );
    let after: Vec<String> = ["0002-list-format", "0003-temp-low", "0004-q-iupac"]
        .iter()
        .map(|d| node_md(&root, d))
        .collect();
    for (b, a) in before.iter().zip(&after) {
        assert_eq!(*a, b.replace("parent: \"0001\"", "parent: null"));
    }
    assert!(s.issues.is_empty(), "{:?}", s.issues);
}

#[test]
fn deleting_an_issue_reconnects_its_experiments_and_clears_closes() {
    let (_tmp, root) = sample_copy();
    let issue = create(&root, input(Some("0001"), "issue", "idea"));
    let closing = create(
        &root,
        CreateNodeInput {
            closes: true,
            ..input(Some(&issue), "experiment", "closing")
        },
    );
    let plain = create(&root, input(Some(&issue), "experiment", "plain"));
    let before_closing = node_md(&root, "0006-closing");
    let before_plain = node_md(&root, "0007-plain");
    assert!(before_closing.contains("closes: true\n"));

    let s = delete(&root, &issue);
    assert!(s.node(&issue).is_none());
    let c = s.node(&closing).unwrap();
    assert_eq!(c.meta.parent.as_deref(), Some("0001"));
    assert!(!c.meta.closes, "親が issue でなくなるので closes は false");
    assert_eq!(
        node_md(&root, "0006-closing"),
        before_closing
            .replace("parent: \"0005\"", "parent: \"0001\"")
            .replace("closes: true\n", "closes: false\n")
    );
    assert_eq!(
        node_md(&root, "0007-plain"),
        before_plain.replace("parent: \"0005\"", "parent: \"0001\"")
    );
    assert_eq!(parent_of(&s, &plain).as_deref(), Some("0001"));
}

#[test]
fn deleting_a_start_makes_its_experiments_root_experiments() {
    let (_tmp, root) = sample_copy();
    let start = create(&root, input(None, "start", "new-data"));
    let exp = create(&root, input(Some(&start), "experiment", "first"));
    let before = node_md(&root, "0006-first");
    let s = delete(&root, &start);
    assert!(s.node(&start).is_none());
    let e = s.node(&exp).unwrap();
    assert_eq!(e.meta.parent, None);
    assert_eq!(e.meta.node_type, NodeType::Experiment);
    assert!(e.config.is_some(), "条件はそのまま読める");
    assert_eq!(
        node_md(&root, "0006-first"),
        before.replace("parent: \"0005\"", "parent: null")
    );
}

#[test]
fn deleting_a_leaf_just_moves_its_folder() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let mut before = read_tree(&root);
    let s = delete(&root, "0003");
    assert!(s.node("0003").is_none());
    before.retain(|(p, _)| !p.starts_with("nodes/0003-temp-low/"));
    assert_eq!(read_tree(&root), before);
}

// 拒否 ----------------------------------------------------------------------

#[test]
fn issue_child_cannot_move_under_an_issue() {
    let (_tmp, root) = sample_copy();
    let issue = create(&root, input(Some("0001"), "issue", "idea"));
    let exp = create(&root, input(Some(&issue), "experiment", "try"));
    let child = create(&root, input(Some(&exp), "issue", "follow-up"));
    load_project(&root, NOW).unwrap();
    let before = read_tree(&root);
    let err = ops::delete_node_with(&root, &exp, NOW, never_called).unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidInput);
    assert_eq!(
        err.message,
        format!("{exp} を消すと、issue {child} が issue の下に入るので消せません。")
    );
    assert_eq!(read_tree(&root), before);
}

#[test]
fn issue_child_cannot_move_under_a_start() {
    let (_tmp, root) = sample_copy();
    let start = create(&root, input(None, "start", "new-data"));
    let exp = create(&root, input(Some(&start), "experiment", "first"));
    let child = create(&root, input(Some(&exp), "issue", "idea"));
    load_project(&root, NOW).unwrap();
    let before = read_tree(&root);
    let err = ops::delete_node_with(&root, &exp, NOW, never_called).unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidInput);
    assert_eq!(
        err.message,
        format!("{exp} を消すと、issue {child} が出発点の下に入るので消せません。")
    );
    assert_eq!(read_tree(&root), before);
}

#[test]
fn unknown_id_is_not_found() {
    let (_tmp, root) = sample_copy();
    let err = ops::delete_node_with(&root, "0099", NOW, never_called).unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound);
}

// 失敗したら元に戻す ------------------------------------------------------------

#[test]
fn failing_to_move_to_trash_restores_the_children() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let before = read_tree(&root);
    let err = ops::delete_node_with(&root, "0001", NOW, |_| {
        Err(io::Error::other("ゴミ箱に移せない"))
    })
    .unwrap_err();
    assert_eq!(err.code, ErrorCode::Io);
    assert!(err.message.contains("ゴミ箱に移せない"), "{}", err.message);
    assert_eq!(read_tree(&root), before, "子の parent は元に戻る");
}

#[cfg(unix)]
#[test]
fn failing_to_write_a_child_restores_the_ones_already_written() {
    use std::os::unix::fs::PermissionsExt;
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let before = read_tree(&root);
    // 子は 0002 → 0003 → 0004 の順に書く。0003 を読み取り専用にして途中で失敗させる
    let locked = root.join("nodes/0003-temp-low/node.md");
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o444)).unwrap();
    let err = ops::delete_node_with(&root, "0001", NOW, never_called).unwrap_err();
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o644)).unwrap();
    assert_eq!(err.code, ErrorCode::Io);
    assert_eq!(read_tree(&root), before, "書き換え済みの 0002 も元に戻る");
}
