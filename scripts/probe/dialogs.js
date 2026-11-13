/*
 * ネイティブのダイアログ（フォルダ選択・保存）。中のボタンは自動では押せないので、
 * 「出したままでもアプリが固まらない・失敗で返ってこない」ことだけを確かめる。
 * 実際にフォルダを選ぶ・保存する操作は人の目で確認する。
 */
const PENDING = Symbol("pending");
const stateOf = (promise) =>
  Promise.race([
    promise.then(
      (value) => ({ settled: "resolved", value }),
      (error) => ({ settled: "rejected", error }),
    ),
    sleep(1500).then(() => PENDING),
  ]);

await booted();

const picking = invoke("pick_project_folder");
const pickState = await stateOf(picking);
const aliveAfterPick = await snapshot();
await report("dialog: フォルダ選択を出したまま、アプリは応答する", pickState === PENDING && aliveAfterPick, {
  state: pickState === PENDING ? "開いたまま（選択待ち）" : pickState,
});

const exporting = invoke("export_markdown", { suggestedName: "probe.md", content: "# probe\n" });
const exportState = await stateOf(exporting);
const aliveAfterExport = await snapshot();
await report("dialog: 保存ダイアログを出したまま、アプリは応答する", exportState === PENDING && aliveAfterExport, {
  state: exportState === PENDING ? "開いたまま（保存先の選択待ち）" : exportState,
});
