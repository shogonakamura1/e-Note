/*
 * issue（docs/architecture.md 6.6）：実験の途中でも issue を書け（ゲートなし）、issue から実験を生やすときだけ
 * issue の親の実験のゲートがかかる。生やした実験が考察済みになったら issue が閉じる（Closes）。
 *
 * run.py との合図: name が "WAIT_EXTERNAL_RUN_0006" の行を出したら、run.py が 0006 に metrics.json を置く。
 */
const plus = (id) => one(`[data-add-child="${id}"]`);
const menuItem = (text) => withText('[role="menuitem"]', text);
const firstSnapshot = await (async () => {
  await booted();
  return snapshot();
})();
const root = firstSnapshot.root;

// 1. 考察が空の 0002 を開いたまま、＋ →「issue を書く」。ゲートは出ない
await selectNode("0002");
plus("0002").click();
(await until(() => menuItem("issue を書く"))).click();
await until(() => labelled("タイトル", dialog()));
const firstDialogTitle = dialog()?.querySelector("h2, h1")?.textContent;
type(labelled("タイトル", dialog()), "few-shotも試したい");
type(labelled("内容", dialog()), "例示を足せば複数化合物でも取りこぼさないか");
withText("button", "issue を書く", dialog()).click();
const afterIssue = await untilSnapshot((s) => s.nodes.some((n) => n.meta.type === "issue" && n.meta.title === "few-shotも試したい"));
const issue = afterIssue?.nodes.find((n) => n.meta.title === "few-shotも試したい");
await until(() => !dialog(), 3000);
await report("issue: 考察が空でもゲートなしで書け、元のカードは開いたまま", issue && openedPage("0002"), {
  dialogTitle: firstDialogTitle,
  issue: issue && { id: issue.id, dir: issue.dirName, status: issue.meta.status, body: issue.sections.question },
  parentSkip: afterIssue && nodeOf(afterIssue, "0002").meta.skip,
  debt: one('[data-testid="debt-count"]')?.textContent,
});

// 2. issue の＋ → 0002 のゲートが出る → 理由を書いてスキップ → 実験を作る（closes は既定で入っている）
const issueId = issue.id;
plus(issueId).click();
const gate = await until(dialog);
const gateTitle = gate?.textContent.slice(0, 40);
withText("button", "理由を書いてスキップ", gate).click();
await until(() => labelled("考察を書かない理由", dialog()));
type(labelled("考察を書かない理由", dialog()), "実機確認：issue から先に試す");
one('input[type="radio"][value="next_child"]', dialog()).click();
withText("button", "この理由でスキップする", dialog()).click();
await until(() => labelled("フォルダ名", dialog()));
const closesBox = dialog()?.querySelector('input[type="checkbox"]');
type(labelled("タイトル", dialog()), "few-shot例を3つ足す");
type(labelled("フォルダ名", dialog()), "few-shot");
type(labelled("次の判断", dialog()), `#${issueId} を確かめる`);
withText("button", "実験を作る", dialog()).click();
const afterExp = await untilSnapshot((s) => s.nodes.some((n) => n.meta.parent === issueId && n.meta.type === "experiment"));
const exp = afterExp?.nodes.find((n) => n.meta.parent === issueId && n.meta.type === "experiment");
await until(() => exp && openedPage(exp.id));
await report("issue → 実験: issue の親 0002 のゲートが出て、スキップは 0002 に記録", exp && nodeOf(afterExp, "0002").meta.skip, {
  gateTitle,
  closesDefault: closesBox?.checked,
  exp: exp && { id: exp.id, parent: exp.meta.parent, closes: exp.meta.closes },
  skip: afterExp && nodeOf(afterExp, "0002").meta.skip,
  caption: one(".slip--config .slip__caption")?.textContent,
});

// 3. 結果を置き、ズレと考察を書く → 実験が考察済み → issue が閉じる
await report("WAIT_EXTERNAL_RUN_0006", true, { node: exp.id });
await untilSnapshot((s) => nodeOf(s, exp.id).hasResults);
type(one("#field-gap"), "実機確認：ほぼ予測どおり");
type(one("#field-discussion"), "実機確認：例示で取りこぼしが減った");
const closed = await untilSnapshot((s) => nodeOf(s, issueId).meta.status === "closed");
await report("Closes: 生やした実験が考察済みになると issue が閉じる", closed && nodeOf(closed, issueId).meta.closedBy === exp.id, {
  issue: closed && nodeOf(closed, issueId).meta,
  expStatus: closed && nodeOf(closed, exp.id).meta.status,
});

// 4. issue を開き直す → 読み直しても閉じ直さない
const reopened = await rejectionOf(
  invoke("update_node_meta", { root, nodeId: issueId, patch: { issueState: { status: "open" } } }),
);
await sleep(1500);
const afterReopen = await snapshot();
await report("Closes: 開き直したあとは閉じ直さない", !reopened && nodeOf(afterReopen, issueId).meta.status === "open", {
  error: reopened,
  status: nodeOf(afterReopen, issueId).meta.status,
});
