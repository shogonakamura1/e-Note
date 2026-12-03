//! experiment のページの欄（rows / hidden / kinds）、`## 条件`・足した欄の本文、実行の記録（run-notes.md）。

mod common;

use common::{NOW, node_md, sample_copy, write};
use e_note_lib::error::ErrorCode;
use e_note_lib::layout::default_rows;
use e_note_lib::model::{
    ConditionsKind, CreateNodeInput, ExtraSection, NodeLayoutInput, NodeMetaPatch, ParentSkipInput,
    ResultsKind, RowKindsInput, Severity,
};
use e_note_lib::ops;
use e_note_lib::reconcile::load_project;
use std::path::Path;

fn layout(rows: &[&str], hidden: &[&str], conditions: &str, results: &str) -> NodeMetaPatch {
    NodeMetaPatch {
        layout: Some(NodeLayoutInput {
            rows: rows.iter().map(|s| s.to_string()).collect(),
            hidden: hidden.iter().map(|s| s.to_string()).collect(),
            kinds: RowKindsInput {
                conditions: conditions.into(),
                results: results.into(),
            },
        }),
        ..Default::default()
    }
}

const WITH_PROMPT: [&str; 8] = [
    "rationale",
    "question",
    "prediction",
    "conditions",
    "使ったプロンプト",
    "results",
    "gap",
    "discussion",
];

fn default_layout() -> NodeMetaPatch {
    layout(
        &default_rows()
            .iter()
            .map(String::as_str)
            .collect::<Vec<_>>(),
        &[],
        "config",
        "runs",
    )
}

fn set_layout(root: &Path, id: &str, patch: &NodeMetaPatch) -> e_note_lib::model::ProjectSnapshot {
    ops::update_node_meta(root, id, patch, NOW).unwrap()
}

fn child(parent: &str, slug: &str) -> CreateNodeInput {
    CreateNodeInput {
        parent_id: Some(parent.into()),
        title: "子".into(),
        slug: slug.into(),
        node_type: "experiment".into(),
        rationale: "次を確かめる".into(),
        body: String::new(),
        parent_skip: Some(ParentSkipInput {
            reason: "先に作る".into(),
            trigger_type: "next_child".into(),
        }),
        closes: false,
        config_from: None,
    }
}

// 読み取り --------------------------------------------------------------------

#[test]
fn sample_nodes_read_the_default_layout() {
    let (_tmp, root) = sample_copy();
    let s = load_project(&root, NOW).unwrap();
    for n in &s.nodes {
        assert_eq!(n.meta.rows, default_rows(), "{}", n.id);
        assert!(n.meta.hidden.is_empty());
        assert_eq!(n.meta.kinds.conditions, ConditionsKind::Config);
        assert_eq!(n.meta.kinds.results, ResultsKind::Runs);
        assert!(n.sections.conditions.is_empty() && n.sections.extra.is_empty());
        assert!(n.run_notes.is_none());
    }
    let json = serde_json::to_value(s.node("0002").unwrap()).unwrap();
    assert_eq!(
        json["meta"]["kinds"],
        serde_json::json!({"conditions": "config", "results": "runs"})
    );
    assert_eq!(json["meta"]["hidden"], serde_json::json!([]));
    assert_eq!(json["sections"]["conditions"], "");
    assert_eq!(json["sections"]["extra"], serde_json::json!([]));
    assert!(json["runNotes"].is_null());
}

#[test]
fn layout_in_the_file_is_repaired_with_warnings() {
    let (_tmp, root) = sample_copy();
    let md = node_md(&root, "0003-temp-low").replace(
        "skip: null\n",
        "skip: null\nrows: [question, メモ, question, discussion]\nhidden: [gap, メモ]\nkinds: { conditions: prose }\n",
    );
    write(&root, "nodes/0003-temp-low/node.md", &md);
    let s = load_project(&root, NOW).unwrap();
    let m = &s.node("0003").unwrap().meta;
    assert_eq!(
        m.rows,
        ["question", "prediction", "gap", "メモ", "discussion"]
    );
    assert_eq!(m.hidden, ["メモ"]);
    assert_eq!(m.kinds.conditions, ConditionsKind::Config);
    let warnings = s
        .issues
        .iter()
        .filter(|i| i.severity == Severity::Warning && i.path == "nodes/0003-temp-low/node.md")
        .count();
    assert_eq!(warnings, 5, "{:?}", s.issues);
    assert_eq!(
        node_md(&root, "0003-temp-low"),
        md,
        "読むだけで書き換えない"
    );
}

#[test]
fn conditions_and_listed_custom_rows_are_headings_only_in_experiments() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let exp = node_md(&root, "0003-temp-low");
    write(
        &root,
        "nodes/0003-temp-low/node.md",
        &format!("{exp}\n## 条件\nこのプロンプトを使った\n\n## メモ\nm\n"),
    );
    let issue = node_md(&root, "0004-q-iupac");
    write(
        &root,
        "nodes/0004-q-iupac/node.md",
        &format!("{issue}\n## 条件\nx\n"),
    );
    let s = load_project(&root, NOW).unwrap();
    let e = &s.node("0003").unwrap().sections;
    assert_eq!(
        e.conditions, "このプロンプトを使った\n\n## メモ\nm",
        "メモは rows に無いので中身"
    );
    assert!(
        s.node("0004")
            .unwrap()
            .sections
            .discussion
            .ends_with("## 条件\nx")
    );

    let s = set_layout(
        &root,
        "0003",
        &layout(
            &WITH_PROMPT.map(|r| {
                if r == "使ったプロンプト" {
                    "メモ"
                } else {
                    r
                }
            }),
            &[],
            "config",
            "runs",
        ),
    );
    let e = &s.node("0003").unwrap().sections;
    assert_eq!(e.conditions, "このプロンプトを使った");
    assert_eq!(
        e.extra,
        vec![ExtraSection {
            label: "メモ".into(),
            content: "m".into()
        }]
    );
}

// 欄の並びの書き込み ------------------------------------------------------------

#[test]
fn layout_change_writes_only_the_changed_keys_and_reverts_byte_for_byte() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let before = node_md(&root, "0002-list-format");
    let s = set_layout(
        &root,
        "0002",
        &layout(&WITH_PROMPT, &["question"], "text", "runs"),
    );
    let m = &s.node("0002").unwrap().meta;
    assert_eq!(m.rows, WITH_PROMPT);
    assert_eq!(m.hidden, ["question"]);
    assert_eq!(m.kinds.conditions, ConditionsKind::Text);
    let after = node_md(&root, "0002-list-format");
    let expected = before.replace(
        "skip: null\n---\n",
        "skip: null\nrows: [rationale, question, prediction, conditions, 使ったプロンプト, results, gap, discussion]\nhidden: [question]\nkinds: { conditions: text }\n---\n",
    );
    assert_eq!(after, expected);
    println!("--- 0002 after layout change ---\n{after}");

    // 種類だけ戻す → kinds の行だけ消える
    set_layout(
        &root,
        "0002",
        &layout(&WITH_PROMPT, &["question"], "config", "runs"),
    );
    assert_eq!(
        node_md(&root, "0002-list-format"),
        expected.replace("kinds: { conditions: text }\n", "")
    );
    // 全部戻す（足した欄は空なので外せる）→ 元のバイト列
    set_layout(&root, "0002", &default_layout());
    assert_eq!(node_md(&root, "0002-list-format"), before);
}

#[test]
fn custom_rows_are_written_and_removed_with_their_heading() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let before = node_md(&root, "0002-list-format");
    set_layout(&root, "0002", &layout(&WITH_PROMPT, &[], "text", "runs"));
    let s = ops::save_section(&root, "0002", "使ったプロンプト", "JSON で返して", NOW).unwrap();
    let s2 = ops::save_section(&root, "0002", "conditions", "temperature 0", NOW).unwrap();
    assert_eq!(
        s.node("0002").unwrap().sections.extra[0].content,
        "JSON で返して"
    );
    assert_eq!(
        s2.node("0002").unwrap().sections.conditions,
        "temperature 0"
    );
    let md = node_md(&root, "0002-list-format");
    assert!(
        md.ends_with("## 考察\n\n## 使ったプロンプト\nJSON で返して\n\n## 条件\ntemperature 0\n"),
        "{md}"
    );

    // 中身があれば並びから外せない（隠す）
    let err = ops::update_node_meta(&root, "0002", &default_layout(), NOW).unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidInput);
    assert_eq!(
        err.message,
        "「使ったプロンプト」は中身があるので、消すのではなく隠してください。"
    );
    assert_eq!(node_md(&root, "0002-list-format"), md, "何も書かない");
    set_layout(
        &root,
        "0002",
        &layout(&WITH_PROMPT, &["使ったプロンプト"], "text", "runs"),
    );

    // 空にすれば、並びからも本文の見出しからも取り除く
    ops::save_section(&root, "0002", "使ったプロンプト", "", NOW).unwrap();
    ops::save_section(&root, "0002", "conditions", "", NOW).unwrap();
    set_layout(&root, "0002", &default_layout());
    let back = node_md(&root, "0002-list-format");
    assert_eq!(
        back,
        format!("{before}\n## 条件\n"),
        "空の条件の見出しは残る（決まった欄）"
    );
}

#[test]
fn layout_patches_are_validated() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let before = node_md(&root, "0002-list-format");
    let all = ["prediction", "gap", "discussion"];
    let bad = [
        layout(&["prediction", "gap"], &[], "config", "runs"),
        layout(
            &["prediction", "gap", "discussion", "gap"],
            &[],
            "config",
            "runs",
        ),
        layout(
            &["prediction", "gap", "discussion", "考察"],
            &[],
            "config",
            "runs",
        ),
        layout(
            &["prediction", "gap", "discussion", "#x"],
            &[],
            "config",
            "runs",
        ),
        layout(&all, &["discussion"], "config", "runs"),
        layout(&all, &["question"], "config", "runs"),
        layout(&all, &[], "yaml", "runs"),
        layout(&all, &[], "config", "table"),
    ];
    for p in &bad {
        let err = ops::update_node_meta(&root, "0002", p, NOW).unwrap_err();
        assert_eq!(err.code, ErrorCode::InvalidInput, "{p:?}");
    }
    assert_eq!(node_md(&root, "0002-list-format"), before);
    // issue・出発点には欄の並びが無い
    assert_eq!(
        ops::update_node_meta(&root, "0004", &default_layout(), NOW)
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
    // 決まった欄（rationale / question / conditions / results）は並びから外せる
    let s = set_layout(&root, "0002", &layout(&all, &[], "config", "text"));
    let m = &s.node("0002").unwrap().meta;
    assert_eq!(m.rows, all);
    assert_eq!(m.kinds.results, ResultsKind::Text);
    // 欄を外しても中身は消えない
    assert_eq!(
        s.node("0002").unwrap().sections.question,
        "出力形式をJSONリストに強制すると、複数化合物の取りこぼしは減るか。"
    );
}

// 本文の保存 ------------------------------------------------------------------

#[test]
fn sections_are_saved_by_key_or_listed_label() {
    let (_tmp, root) = sample_copy();
    // 条件の文章は、種類が config のままでも保存できる（表示だけが変わる）
    let s = ops::save_section(&root, "0003", "conditions", "プロンプト A", NOW).unwrap();
    assert_eq!(s.node("0003").unwrap().sections.conditions, "プロンプト A");
    for (id, section) in [("0003", "メモ"), ("0004", "conditions"), ("0004", "メモ")] {
        assert_eq!(
            ops::save_section(&root, id, section, "x", NOW)
                .unwrap_err()
                .code,
            ErrorCode::InvalidInput,
            "{id} {section}"
        );
    }
    set_layout(
        &root,
        "0003",
        &layout(
            &WITH_PROMPT.map(|r| {
                if r == "使ったプロンプト" {
                    "メモ"
                } else {
                    r
                }
            }),
            &[],
            "config",
            "runs",
        ),
    );
    // そのノードで見出しとして読む行は本文に書けない
    for content in ["a\n## 条件\nb", "a\n## メモ"] {
        assert_eq!(
            ops::save_section(&root, "0003", "question", content, NOW)
                .unwrap_err()
                .code,
            ErrorCode::InvalidInput,
            "{content}"
        );
    }
    // issue では `## 条件` は見出しではないので書ける
    let s = ops::save_section(&root, "0004", "question", "a\n## 条件\nb", NOW).unwrap();
    assert_eq!(s.node("0004").unwrap().sections.question, "a\n## 条件\nb");
}

// 子の実験 --------------------------------------------------------------------

#[test]
fn a_child_experiment_copies_the_layout_but_not_the_custom_text() {
    let (_tmp, root) = sample_copy();
    set_layout(
        &root,
        "0002",
        &layout(
            &WITH_PROMPT,
            &["question", "使ったプロンプト"],
            "text",
            "text",
        ),
    );
    ops::save_section(&root, "0002", "使ったプロンプト", "JSON で返して", NOW).unwrap();
    let r = ops::create_node(&root, &child("0002", "next"), NOW).unwrap();
    let m = &r.snapshot.node(&r.node_id).unwrap().meta;
    assert_eq!(m.rows, WITH_PROMPT);
    assert_eq!(m.hidden, ["question", "使ったプロンプト"]);
    assert_eq!(m.kinds.conditions, ConditionsKind::Text);
    assert_eq!(m.kinds.results, ResultsKind::Text);
    let md = node_md(&root, "0005-next");
    assert!(
        md.contains("closes: false\nrows: [rationale, question, prediction, conditions, 使ったプロンプト, results, gap, discussion]\nhidden: [question, 使ったプロンプト]\nkinds: { conditions: text, results: text }\n---\n"),
        "{md}"
    );
    assert!(
        md.ends_with("## 考察\n"),
        "足した欄の見出しは保存したときに足す: {md}"
    );
    assert_eq!(
        r.snapshot.node("0005").unwrap().sections.extra[0].content,
        ""
    );

    // issue を挟んでも、いちばん近い実験から写す
    let issue = CreateNodeInput {
        node_type: "issue".into(),
        rationale: String::new(),
        body: "気になる".into(),
        parent_skip: None,
        ..child("0002", "idea")
    };
    ops::create_node(&root, &issue, NOW).unwrap();
    let r = ops::create_node(&root, &child("0006", "from-idea"), NOW).unwrap();
    assert_eq!(r.snapshot.node("0007").unwrap().meta.rows, WITH_PROMPT);
}

#[test]
fn experiments_under_a_start_start_with_empty_rows() {
    let (_tmp, root) = sample_copy();
    let start = CreateNodeInput {
        parent_id: None,
        node_type: "start".into(),
        body: "新しいデータ".into(),
        parent_skip: None,
        ..child("x", "new-data")
    };
    ops::create_node(&root, &start, NOW).unwrap();
    let r = ops::create_node(&root, &child("0005", "first"), NOW).unwrap();
    let m = &r.snapshot.node("0006").unwrap().meta;
    assert_eq!(m.rows, default_rows());
    assert_eq!(m.kinds.conditions, ConditionsKind::Unset);
    assert_eq!(m.kinds.results, ResultsKind::Unset);
    // 引き継ぐ欄の設定が無いので、種類は「まだ選んでいない」を明示して書く（rows・hidden は既定なので書かない）
    let expected = "---\nid: \"0006\"\ntitle: 子\nparent: \"0005\"\nstatus: draft\ntype: experiment\ncreated_at: 2026-11-13T12:34:56+09:00\nrationale: 次を確かめる\ndiff_override_reason: null\nprediction_locked_at: null\nprediction_hash: null\nprediction_late: false\nskip: null\ncloses: false\nkinds: { conditions: none, results: none }\n---\n\n## 問い\n\n## 予測\n\n## 予測とのズレ\n\n## 考察\n";
    assert_eq!(node_md(&root, "0006-first"), expected);
    let json = serde_json::to_value(r.snapshot.node("0006").unwrap().meta.kinds).unwrap();
    assert_eq!(
        json,
        serde_json::json!({"conditions": "none", "results": "none"})
    );

    // その子は「まだ選んでいない」を写す
    let r = ops::create_node(&root, &child("0006", "second"), NOW).unwrap();
    assert_eq!(r.snapshot.node("0007").unwrap().meta.kinds, m.kinds);
    assert!(
        node_md(&root, "0007-second")
            .contains("closes: false\nkinds: { conditions: none, results: none }\n---\n")
    );
}

#[test]
fn root_experiments_also_start_with_empty_rows() {
    let (_tmp, root) = sample_copy();
    for (slug, config_from) in [("plain-root", None), ("copied-root", Some("0002"))] {
        let input = CreateNodeInput {
            parent_id: None,
            parent_skip: None,
            config_from: config_from.map(str::to_string),
            ..child("x", slug)
        };
        let r = ops::create_node(&root, &input, NOW).unwrap();
        let md = node_md(&root, &format!("{}-{slug}", r.node_id));
        assert!(
            md.contains("closes: false\nkinds: { conditions: none, results: none }\n---\n"),
            "{md}"
        );
    }
    // 引き継ぐ相手がいれば、今までどおり写す（kinds の無いノードからは既定＝書かない）
    let r = ops::create_node(&root, &child("0001", "from-legacy"), NOW).unwrap();
    assert_eq!(
        r.snapshot.node(&r.node_id).unwrap().meta.kinds.conditions,
        ConditionsKind::Config
    );
    assert!(node_md(&root, &format!("{}-from-legacy", r.node_id)).contains("closes: false\n---\n"));
}

#[test]
fn layout_patch_with_none_round_trips() {
    let (_tmp, root) = sample_copy();
    load_project(&root, NOW).unwrap();
    let before = node_md(&root, "0002-list-format");
    let defaults = default_rows();
    let rows: Vec<&str> = defaults.iter().map(String::as_str).collect();
    let s = set_layout(&root, "0002", &layout(&rows, &[], "none", "text"));
    let k = s.node("0002").unwrap().meta.kinds;
    assert_eq!(
        (k.conditions, k.results),
        (ConditionsKind::Unset, ResultsKind::Text)
    );
    assert_eq!(
        node_md(&root, "0002-list-format"),
        before.replace(
            "skip: null\n---\n",
            "skip: null\nkinds: { conditions: none, results: text }\n---\n"
        )
    );
    // 結果が入ったか・予測のロックは種類に関係ない
    assert!(s.node("0002").unwrap().has_results);
    set_layout(&root, "0002", &layout(&rows, &[], "config", "runs"));
    assert_eq!(node_md(&root, "0002-list-format"), before);
}

// 実行の記録 ------------------------------------------------------------------

#[test]
fn run_notes_are_saved_for_experiments_and_do_not_count_as_results() {
    let (_tmp, root) = sample_copy();
    let s = ops::save_run_notes(&root, "0003", "python run.py --temp 0.2\n", NOW).unwrap();
    let n = s.node("0003").unwrap();
    assert_eq!(n.run_notes.as_deref(), Some("python run.py --temp 0.2\n"));
    assert!(!n.has_results, "実行の記録は結果ではない");
    assert!(n.meta.prediction_locked_at.is_none());
    assert_eq!(
        std::fs::read_to_string(root.join("nodes/0003-temp-low/run-notes.md")).unwrap(),
        "python run.py --temp 0.2\n"
    );
    assert_eq!(
        ops::save_run_notes(&root, "0004", "x", NOW)
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
    // issue のフォルダに置かれていても読まない
    write(&root, "nodes/0004-q-iupac/run-notes.md", "x");
    assert!(
        load_project(&root, NOW)
            .unwrap()
            .node("0004")
            .unwrap()
            .run_notes
            .is_none()
    );
}

#[test]
fn oversized_run_notes_are_not_read() {
    let (_tmp, root) = sample_copy();
    write(
        &root,
        "nodes/0003-temp-low/run-notes.md",
        &"a".repeat(5 * 1024 * 1024 + 1),
    );
    let s = load_project(&root, NOW).unwrap();
    assert!(s.node("0003").unwrap().run_notes.is_none());
    assert!(
        s.issues
            .iter()
            .any(|i| i.path == "nodes/0003-temp-low/run-notes.md")
    );
}
