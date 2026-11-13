/*
 * 入力した直後に赤ボタン（ウィンドウを閉じる）。保存を済ませてから終了すること。
 */
await booted();
await selectNode("0002");
type(one("#field-gap"), "終了直前の入力：赤ボタンでも消えない");
await report("exit-close: 入力した直後にウィンドウを閉じる要求を出した", true);
await invoke("probe_close_window");
await sleep(8000);
await report("exit-close: 終了しなかった", false);
