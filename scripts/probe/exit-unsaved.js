/*
 * config.yaml を編集中（保存していない）に ⌘Q。勝手に保存も破棄もせず、確認を出すこと。
 * 「戻って確認する」で編集が残り、もう一度 ⌘Q →「保存せずに終了」で終了する（config は変わらない）。
 */
const UNSAVED_TITLE = "保存されていない入力";
const unsavedDialog = () => {
  const d = dialog();
  return d && d.textContent.includes(UNSAVED_TITLE) ? d : null;
};
const configEditor = () => one('textarea[aria-label="config.yaml"]');

await booted();
await selectNode("0003");
withText("button", "config.yaml を編集").click();
const editor = await until(configEditor);
type(editor, editor.value.replace("temperature: 0.2", "temperature: 0.9"));

await invoke("probe_request_quit");
const first = await until(unsavedDialog, 6000);
await report("exit-unsaved: 未保存の編集があると終了せず確認が出る", first, {
  text: first?.textContent.slice(0, 160),
});

withText("button", "戻って確認する", dialog()).click();
await until(() => !dialog(), 3000);
await report(
  "exit-unsaved: 戻ると編集がそのまま残る",
  configEditor()?.value.includes("temperature: 0.9"),
);

await invoke("probe_request_quit");
const second = await until(unsavedDialog, 6000);
await report("exit-unsaved: もう一度終了しようとすると、また確認が出る", second);
withText("button", "保存せずに終了", dialog()).click();
await sleep(8000);
await report("exit-unsaved: 「保存せずに終了」で終了しなかった", false);
