/*
 * 主な流れ：開く → 表示の土台 → 規約の警告 → 図 → 自動保存 → ゲート → スキップ → 子作成 → config 編集 →
 * ステータス・対照チェック → ファイル監視での予測ロック → バックエンドの拒否 → EXPERIMENTS.md → 考察済み。
 *
 * run.py との合図: name が "WAIT_EXTERNAL_RUN" の行を出したら、run.py が 0003 に metrics.json を置く。
 */
const violations = [];
document.addEventListener("securitypolicyviolation", (e) =>
  violations.push(`${e.violatedDirective} ${e.blockedURI}`),
);

// 1. 起動：最近開いたプロジェクトが自動で開き、キャンバスにカードが並んでいる
const page = await booted();
const first = await snapshot();
await report("boot: プロジェクトが自動で開く", page && first, {
  cards: all(".react-flow__node").length,
  openCard: one(".node-page")?.getAttribute("aria-label") ?? null,
  revision: first?.revision,
  states: first?.nodes.map((n) => `${n.id}:${n.meta.status}:${n.predictionState}:${n.gate}`),
});
const root = first.root;

// 2. 見た目の土台：スタイルシートと書体が当たっている（CSP に止められていない）。
//    カードを開くと、その場で広がって等倍に寄る（入力欄が拡大縮小されていない）
await selectNode("0001");
await sleep(500);
await report("canvas: 開いたカードは等倍", /scale\(1\)$/.test(one(".react-flow__viewport")?.style.transform ?? ""), {
  transform: one(".react-flow__viewport")?.style.transform,
  openCardWidth: one(".canvas-card.is-open")?.offsetWidth,
});
const pen = one("#field-question");
const bar = one("[data-tauri-drag-region]");
await report("style: トークン・書体・ドラッグ領域", pen && bar, {
  body: getComputedStyle(document.body).backgroundColor,
  penFont: pen && getComputedStyle(pen).fontFamily,
  kleeAvailable: document.fonts.check('17px "Klee"'),
  stylesheets: document.styleSheets.length,
});

// 3. 規約違反の一覧（run.py が不正な名前のフォルダを置いている）
await report("issues: 規約の警告が出る", withText("button", "規約"), {
  issues: first.issues.map((i) => `${i.severity} ${i.path}`),
});

// 4. 図（run.py が 0001/figures に png を置いている）→ read_figure が data URL を返す
await selectNode("0001");
const figure = await until(() => one('.node-page img[src^="data:image/png"]'));
await report("figure: read_figure の画像が表示される", figure, { stamp: Boolean(one(".date-stamp")) });

// 5. 0002：長文 diff が出ている。予測とのズレを入力 → 800ms 後に自動保存される
await selectNode("0002");
const diffKeys = all(".diff-entry").map((e) => e.textContent.slice(0, 40));
type(one("#field-gap"), "実機確認：ほぼ予測どおりだった。");
const afterGap = await untilSnapshot((s) => nodeOf(s, "0002").sections.gap === "実機確認：ほぼ予測どおりだった。");
await report("save_section: 入力が自動保存される", afterGap, {
  diffKeys,
  status: afterGap && nodeOf(afterGap, "0002").meta.status,
  fieldStillHasText: one("#field-gap").value,
});

// 6. ゲート → 理由付きスキップ → 子ノード作成
withText("button", "実験を作る").click();
const gate = await until(dialog);
const gateTitle = gate?.textContent.slice(0, 60);
withText("button", "理由を書いてスキップ", gate).click();
await until(() => labelled("考察を書かない理由", dialog()));
type(labelled("考察を書かない理由", dialog()), "実機確認：兄弟ノードの結果と並べてから考察する");
one('input[type="radio"][value="next_child"]', dialog()).click();
withText("button", "この理由でスキップする", dialog()).click();
await until(() => labelled("タイトル", dialog()));
type(labelled("タイトル", dialog()), "few-shot例を3つ足す");
type(labelled("フォルダ名", dialog()), "few-shot");
type(labelled("次の判断", dialog()), "リスト形式で上がったので、例示でさらに上がるか見たい");
withText("button", "実験を作る", dialog()).click();
// 作った子のカードが開いた状態になる
const created = await until(() => openedPage("0005"));
const afterCreate = await snapshot();
await report("create_node: ゲート → スキップ → 子ができ、負債が増える", created && nodeOf(afterCreate, "0005"), {
  gateTitle,
  debt: one('[data-testid="debt-count"]')?.textContent,
  parentStatus: nodeOf(afterCreate, "0002").meta.status,
  parentSkip: nodeOf(afterCreate, "0002").meta.skip,
  selectedPage: one(".node-page")?.getAttribute("aria-label"),
});

// 7. 新しい子の config.yaml を編集 → 親との diff に出る
await selectNode("0005");
withText("button", "config.yaml を編集").click();
const editor = await until(() => one('textarea[aria-label="config.yaml"]'));
type(editor, editor.value.replace("max_tokens: 512", "max_tokens: 1024"));
withText("button", "config.yaml を保存").click();
const changed = await until(() => withText(".diff-entry", "generation.max_tokens"));
await report("save_config: 編集が親との diff に出る", changed, { entry: changed?.textContent.slice(0, 80) });

// 8. 0003：ステータスを手で変える。対照チェックの警告に理由を書く
await selectNode("0003");
withText(".status-step__button", "実行中").click();
await until(() => one(".status-step--running.is-current"));
const bandBefore = one(".control-band")?.className;
type(one("#field-diff-override"), "実機確認：git_commit はログ修正だけ");
const afterMeta = await untilSnapshot(
  (s) => nodeOf(s, "0003").meta.status === "running" && nodeOf(s, "0003").meta.diffOverrideReason,
);
await until(() => one(".control-band.is-settled"));
await report(
  "update_node_meta: ステータスと対照チェックの理由",
  afterMeta,
  {
    bandBefore,
    bandAfter: one(".control-band")?.className,
    env: one(".diff-entry--class-env")?.textContent.slice(0, 60),
  },
);

// 9. ファイル監視：外部で結果が置かれる → 予測がロックされ、日付印が出る
const readonlyBefore = one("#field-prediction").getAttribute("aria-readonly");
await report("WAIT_EXTERNAL_RUN", true, { node: "0003" });
const stamp = await until(() => one(".date-stamp"), 20000);
const afterRun = await snapshot();
await report("watcher: 外部の結果で予測がロックされ日付印が出る", stamp && nodeOf(afterRun, "0003").predictionState === "locked", {
  readonlyBefore,
  readonlyAfter: one("#field-prediction")?.getAttribute("aria-readonly"),
  state: nodeOf(afterRun, "0003").predictionState,
  status: nodeOf(afterRun, "0003").meta.status,
  boundary: one(".results-boundary")?.textContent.slice(0, 40),
  runsTable: one(".node-page table")?.textContent.slice(0, 80),
});

// 10. バックエンドの最後の砦：ロック済みの予測、別プロジェクト宛ての保存は拒否される
const locked = await rejectionOf(
  invoke("save_section", { root, nodeId: "0001", section: "prediction", content: "書き換え" }),
);
const stale = await rejectionOf(
  invoke("save_section", { root: "/somewhere/else", nodeId: "0001", section: "question", content: "x" }),
);
await report(
  "guards: prediction_locked と project_changed",
  locked?.code === "prediction_locked" && stale?.code === "project_changed",
  { locked, stale },
);

// 11. EXPERIMENTS.md を生成
withText("button", "EXPERIMENTS.md を生成").click();
const current = await until(() => withText(".topbar__quiet", "EXPERIMENTS.md は最新"));
await report("generate_experiments_md: 生成して最新表示になる", current);

// 12. ズレと考察を両方書く → 考察済みになり、負債が解消される
await selectNode("0002");
type(one("#field-discussion"), "実機確認：リスト化で複数化合物の取りこぼしが減った。");
const afterReview = await untilSnapshot((s) => nodeOf(s, "0002").meta.status === "reviewed");
await until(() => one('[data-testid="debt-count"]')?.textContent === "0");
await report("reconcile: 両方書くと考察済みになり負債が消える", afterReview, {
  skip: afterReview && nodeOf(afterReview, "0002").meta.skip,
  gate: afterReview && nodeOf(afterReview, "0002").gate,
  debt: one('[data-testid="debt-count"]')?.textContent,
});

await report("csp: 違反なし", violations.length === 0, { violations });
