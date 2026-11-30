/*
 * 実機確認シナリオの共通の道具。run.py が各シナリオの前に連結して、アプリのメインウィンドウで実行する。
 *
 * 報告の形式: {"name": "...", "ok": true|false, "detail": ...}（1 行ずつ標準出力に出る）
 *
 * 待ちに setTimeout を使わないこと。ウィンドウが見えていない（他のアプリの後ろ・ディスプレイが消えている）と
 * 画面側のタイマーは間引かれ、シナリオが止まったようになる。待ちは Rust 側（probe_sleep）に任せる。
 * 同じ理由で、アプリの自動保存（入力が止まって 800ms 後）も遅れることがあるので、
 * 「何秒待つ」ではなく「保存されるまで待つ」（untilSnapshot）で確かめる。
 */
const tauri = window.__TAURI_INTERNALS__;
const invoke = (cmd, args) => tauri.invoke(cmd, args);
const report = (name, ok, detail = null) =>
  invoke("probe_report", { line: JSON.stringify({ name, ok: Boolean(ok), detail }) });

const sleep = (ms) => invoke("probe_sleep", { ms });
const until = async (probe, timeoutMs = 8000) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const value = probe();
      if (value) return value;
    } catch {
      // まだ描画されていないだけ。次の周回で見る
    }
    await sleep(100);
  }
  return null;
};
const one = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const withText = (selector, text, root = document) =>
  all(selector, root).find((el) => el.textContent.includes(text)) ?? null;
const dialog = () => one("dialog[open]");
const labelled = (text, root = document) => {
  const label = withText("label", text, root);
  return label && label.htmlFor ? document.getElementById(label.htmlFor) : null;
};
/** React の制御された入力欄に、人が打ったのと同じ経路（input イベント）で値を入れる。 */
const type = (el, value) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
const snapshot = () => invoke("get_snapshot");
/** バックエンドのスナップショットが条件を満たすまで待つ。満たしたスナップショットか、時間切れなら null。 */
const untilSnapshot = async (predicate, timeoutMs = 60000) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const snap = await snapshot();
    if (snap && predicate(snap)) return snap;
    await sleep(300);
  }
  return null;
};
const nodeOf = (snap, id) => snap.nodes.find((n) => n.id === id);
/** カードを開く（キャンバス上の閉じたカードを押す）。すでに開いていればそのページを返す。 */
const openedPage = (id) => one(`.node-page[aria-label^="${id} "]`);
const selectNode = async (id) => {
  if (openedPage(id)) return openedPage(id);
  const card = await until(() => one(`[data-card-id="${id}"]`));
  card?.click();
  return until(() => openedPage(id));
};
const rejectionOf = async (promise) => {
  try {
    await promise;
    return null;
  } catch (error) {
    return error;
  }
};
/** キャンバスがカードを測り終えて並んだ（閉じたカードか開いたカードが見えている）。 */
const booted = () => until(() => one(".canvas.is-settled [data-card-id], .canvas.is-settled .open-card"), 10000);
