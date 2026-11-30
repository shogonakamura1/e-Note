# e-Note — 実験の判断過程を記録するデスクトップアプリ

## これは何か
LLM実験を「理解を超えたスピード」で回してしまい、発表で議論できない問題を防ぐための自分専用アプリ。
実験1つ＝木構造の1ノード。各ノードに「問い・予測・条件・結果・予測とのズレ・考察・次の判断」を記録し、
**考察を書かないと次の実験に進みにくくする（ブレーキ）**のが本体。単なるノートアプリにしないこと。

詳細な要件は `docs/requirements.md`、フォルダ規約は `docs/folder-convention.md`。
動作確認用のサンプルプロジェクトは `samples/llm-prompt-study/`。

## 技術スタック（決定済み）
- Tauri v2（Rust + TypeScript/React + Vite）。macOS専用、iPad対応はしない
- フロント：React + TypeScript、ツリー表示は React Flow（@xyflow/react）、diffは行diffライブラリ（diff / diff2html等）
- Rust側の責務：プロジェクトフォルダの読み書き、`notify` crateでのファイル監視、YAML/frontmatterのパース、`claude -p` 子プロセス起動
- データはすべてプロジェクトフォルダ内のファイル。DBは持たない（ファイルが唯一の正）
- 日本語入力（IME）を壊さないこと。テキスト欄はネイティブの textarea / contenteditable ベースで

## 開発
設計は `docs/architecture.md`（ファイルの書き方の原則、Rust のモジュールと規則、IPC 契約、UI、テスト）。
IPC の型とコマンドは `src/lib/types.ts` / `src/lib/api.ts` が正で、Rust の `src-tauri/src/model.rs` / `commands.rs` をこれに合わせる。

```bash
npm run tauri dev                 # アプリを起動（Rust + フロントのホットリロード）
npm run dev                       # ブラウザで画面だけ確認（http://localhost:1420、開発用モックで動く）
npm run tauri build               # リリースビルド → src-tauri/target/release/bundle/macos/e-Note.app

npm run typecheck                 # tsc
npm test                          # vitest（src/lib のロジック、ストア、フック、モック）
npm run e2e                       # Playwright（Chrome、開発用モックに対する画面の E2E）
(cd src-tauri && cargo test)      # Rust（frontmatter / sections / scan / reconcile / ops）
(cd src-tauri && cargo clippy --all-targets -- -D warnings)

npm run tauri build -- --debug && python3 scripts/probe/run.py   # 実機（WKWebView）での結合確認
```

- 判定（予測ロック・ステータス・ゲート）は Rust、表示用のロジック（diff・ツリー・書き出し）は `src/lib/`。画面側で同じ判定を書き直さない
- `node.md` / `config.yaml` はパース結果から書き直さない。変えた行だけ差し替え、書いた結果を読み直して確かめる
- `samples/` はテストから書き換えない（一時フォルダへコピーして使う）。アプリで開くと `prediction_hash` などが書き込まれる
- YAML は `serde_norway`（`serde_yaml` は非推奨のため、互換の保守フォーク）

## MVP（フェーズ1）でやること
1. プロジェクトフォルダを開く（最近開いたものを記憶）
2. `nodes/*/node.md` を読み、frontmatter の `parent` からツリーを構築して表示
3. ノード詳細画面：問い→予測→条件diff→結果→予測とのズレ→考察 の順に縦に並べて編集
4. 子ノード作成：親の `config.yaml` を丸ごとコピーして新ノードを作り、親とのdiffを表示
5. config diff（GitHub風）：キー単位で 変更=赤(旧)/緑(新)、追加=緑、削除=赤取り消し線。未変更キーは折りたたみ。長文値は行diff
6. 対照チェック：変更キーが2つ以上なら警告（`config.template.yaml` の `ignore_in_diff` は除外）。env系の差分は別色
7. 予測ロック：`runs/` に結果が入った時点で予測をロック（`prediction_locked_at` と `prediction_hash` を書く）。予測なしで結果が入ったら「予測なし」バッジ
8. 子ノードゲート：親の「予測とのズレ」「考察」が空なら、子作成時にモーダル（書く or スキップ）。スキップは理由＋トリガー必須
9. 考察負債：スキップ中ノード数を画面上部に表示
10. ファイル監視：外部（Claude Code等）の変更を即反映
11. Markdownエクスポート（ルート→選択ノードのパス）
12. 「EXPERIMENTS.md を生成」ボタン（AI向け配置ルール。テンプレは docs/folder-convention.md 内）

フェーズ1でのスキップトリガーは `next_child` と `presentation` のみ実装。

## 後のフェーズ（今はやらない）
- フェーズ2：任意2ノード比較、run集計（平均±std、seedばらつき内なら警告）、残りのトリガー、発表準備モード
- フェーズ3：Claude連携。`claude -p "<質問>" --output-format stream-json` を子プロセス起動（cwd=プロジェクトフォルダ）。
  質問モードは Read 系ツールのみ許可、結果配置モードは `runs/` と `summary.md` のみ書き込み可。
  サブスクのCLIを起動するだけ。OAuthトークンを抜き出してAPIを直接叩くことはしない。
  GUIアプリはPATHを引き継がないので `claude` はフルパス指定かログインシェル経由で起動
  - 2026-11-30：質問・結果サマリの下書き・条件の変更案は実装済み（`src-tauri/src/claude.rs`、右のパネル）。
    Claude は読むだけで、下書きを書くのはアプリ（人が保存を押したとき）。結果配置モードは未実装。
    本物の CLI での確認：`(cd src-tauri && cargo test --test claude_runner -- --ignored)`（サブスクの枠を少し使う）

## 守るべき設計原則
- 問い・予測・考察は人間だけが書く欄。AIが書いた欄（条件・結果・サマリ）は見た目で区別できるようにする
- ノード画面は「考えるときはこの画面だけ見ればいい」状態を目指す。情報を別ウィンドウに散らさない
- ブレーキは完全ブロックにしない。理由付きでスキップでき、その記録が残る
- ファイル形式は人間がエディタで読めて、Gitで差分が読めること
