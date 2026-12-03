//! ノードの削除。消したノードの子は、消したノードの親につなぎ直す。フォルダはゴミ箱に移す（完全には消さない）。
//! 子の node.md は parent（と closes）の行だけを差し替え、ゴミ箱に移せなかったら元に戻す。

use crate::error::{AppError, AppResult};
use crate::frontmatter::{self, FmValue};
use crate::fsutil::write_if_unchanged;
use crate::model::{ExperimentNode, NodeType, ProjectSnapshot};
use crate::ops::{find_node, node_dir_path, rewrite_file, set_keys_or_err};
use crate::reconcile::load_project;
use crate::scan::NODE_MD;
use std::io;
use std::path::{Path, PathBuf};

/// ノードを消す。フォルダは macOS のゴミ箱に移す。
pub fn delete_node(root: &Path, node_id: &str, now: &str) -> AppResult<ProjectSnapshot> {
    delete_node_with(root, node_id, now, move_to_trash)
}

/// ノードを消す。フォルダは `remove` で移す（テストではゴミ箱の代わりに一時フォルダへ）。
/// 子を全部確かめてから書き、途中で失敗したら書き換えた子を元に戻してエラーを返す。
pub fn delete_node_with(
    root: &Path,
    node_id: &str,
    now: &str,
    remove: impl FnOnce(&Path) -> io::Result<()>,
) -> AppResult<ProjectSnapshot> {
    let snapshot = load_project(root, now)?;
    let node = find_node(&snapshot, node_id)?;
    let plans = plan_children(&snapshot, node)?;
    let mut written = Vec::new();
    for plan in &plans {
        match rewrite_child(root, plan) {
            Ok(Some(w)) => written.push(w),
            Ok(None) => {}
            Err(e) => return Err(restore(root, &written, e)),
        }
    }
    let dir = node_dir_path(root, node);
    if let Err(e) = remove(&dir) {
        return Err(restore(
            root,
            &written,
            AppError::io("ゴミ箱に移動", &dir, e),
        ));
    }
    load_project(root, now)
}

/// 子 1 つ分の書き換え。`originals` は元に戻すときの値。
struct ChildPlan<'a> {
    child: &'a ExperimentNode,
    updates: Vec<(&'static str, FmValue)>,
    originals: Vec<(&'static str, FmValue)>,
}

/// 書いた子。`before` / `after` は書く前・書いた後の node.md。
struct Written<'p, 'a> {
    plan: &'p ChildPlan<'a>,
    path: PathBuf,
    before: String,
    after: String,
}

/// `node` の子を、`node` の親（無ければ親なし）へつなぎ直す計画。書く前に全部を確かめる。
fn plan_children<'a>(
    snapshot: &'a ProjectSnapshot,
    node: &ExperimentNode,
) -> AppResult<Vec<ChildPlan<'a>>> {
    // 自分を親に書いていた（循環）なら、親なしとして扱う
    let new_parent = node.meta.parent.as_deref().filter(|p| *p != node.id);
    snapshot
        .nodes
        .iter()
        .filter(|c| c.id != node.id && c.meta.parent.as_deref() == Some(node.id.as_str()))
        .map(|child| plan_child(snapshot, node, child, new_parent))
        .collect()
}

fn plan_child<'a>(
    snapshot: &ProjectSnapshot,
    node: &ExperimentNode,
    child: &'a ExperimentNode,
    new_parent: Option<&str>,
) -> AppResult<ChildPlan<'a>> {
    // 子自身が新しい親になる（親子が循環していた）なら、親なしにする
    let new_parent = new_parent.filter(|p| *p != child.id);
    let parent_type = new_parent
        .and_then(|p| snapshot.node(p))
        .map(|p| p.meta.node_type);
    if child.meta.is_issue()
        && let Some(place) = parent_type.and_then(no_issue_under)
    {
        return Err(AppError::invalid(format!(
            "{} を消すと、issue {} {place}に入るので消せません。",
            node.id, child.id
        )));
    }
    let mut updates = vec![("parent", frontmatter::id_value(new_parent))];
    let mut originals = vec![(
        "parent",
        frontmatter::id_value(child.meta.parent.as_deref()),
    )];
    // closes は親が issue のときだけ意味を持つ
    if child.meta.is_experiment() && child.meta.closes && parent_type != Some(NodeType::Issue) {
        updates.push(("closes", frontmatter::plain_value("false")));
        originals.push(("closes", frontmatter::plain_value("true")));
    }
    Ok(ChildPlan {
        child,
        updates,
        originals,
    })
}

/// issue を置けない親の種別なら、その場所の言い方（「が issue の下」のように助詞から）。
fn no_issue_under(parent_type: NodeType) -> Option<&'static str> {
    match parent_type {
        NodeType::Issue => Some("が issue の下"),
        NodeType::Start => Some("が出発点の下"),
        NodeType::Experiment => None,
    }
}

fn rewrite_child<'p, 'a>(
    root: &Path,
    plan: &'p ChildPlan<'a>,
) -> AppResult<Option<Written<'p, 'a>>> {
    let path = node_dir_path(root, plan.child).join(NODE_MD);
    let texts = rewrite_file(root, &path, |text| set_keys_or_err(text, &plan.updates))?;
    Ok(texts.map(|(before, after)| Written {
        plan,
        path,
        before,
        after,
    }))
}

/// 書き換えた子を元に戻して `err` を返す。戻せなかった子があれば、そのことをメッセージに添える。
fn restore(root: &Path, written: &[Written], err: AppError) -> AppError {
    let failed: Vec<String> = written
        .iter()
        .rev()
        .filter_map(|w| {
            restore_one(root, w)
                .err()
                .map(|e| format!("{}: {}", w.plan.child.id, e.message))
        })
        .collect();
    if failed.is_empty() {
        return err;
    }
    AppError::new(
        err.code,
        format!(
            "{}（つなぎ直した子を元に戻せませんでした。{}）",
            err.message,
            failed.join(" / ")
        ),
    )
}

/// 書いた後のままならバイト単位で戻す。外部で変わっていたら parent・closes の行だけ元の値に戻す。
fn restore_one(root: &Path, w: &Written) -> AppResult<()> {
    if write_if_unchanged(root, &w.path, &w.after, &w.before)? {
        return Ok(());
    }
    rewrite_file(root, &w.path, |text| {
        set_keys_or_err(text, &w.plan.originals)
    })
    .map(|_| ())
}

fn move_to_trash(path: &Path) -> io::Result<()> {
    trash_context().delete(path).map_err(io::Error::other)
}

/// macOS は NSFileManager で移す。既定の Finder 経由（osascript）は、アプリに Finder を操作する
/// 許可が要り、配布したアプリでは拒まれうるため。ゴミ箱からはドラッグで戻せる。
#[cfg(target_os = "macos")]
fn trash_context() -> trash::TrashContext {
    use trash::macos::{DeleteMethod, TrashContextExtMacos};
    let mut ctx = trash::TrashContext::default();
    ctx.set_delete_method(DeleteMethod::NsFileManager);
    ctx
}

#[cfg(not(target_os = "macos"))]
fn trash_context() -> trash::TrashContext {
    trash::TrashContext::default()
}
