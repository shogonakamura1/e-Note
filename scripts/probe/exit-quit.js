/*
 * 入力した直後（自動保存の待ち時間のうち）に ⌘Q。保存を済ませてから終了すること。
 * 終了すればここから先は実行されない。終了しなかったときだけ、最後の報告が出る。
 */
await booted();
await selectNode("0002");
type(one("#field-gap"), "終了直前の入力：⌘Q でも消えない");
await report("exit-quit: 入力した直後に終了を要求した", true);
await invoke("probe_request_quit");
await sleep(8000);
await report("exit-quit: 終了しなかった", false);
