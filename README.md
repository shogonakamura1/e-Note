# e-Note

LLM の実験を、判断の過程ごと残すための macOS のデスクトップアプリです。
実験 1 つが木の 1 ノードになり、問い・予測・条件・結果・予測とのズレ・考察を 1 ページに書きます。

A macOS desktop app for keeping a notebook of LLM experiments: one experiment per node in a tree,
with the question, prediction, config diff, results, and reflection on a single page. The UI is in Japanese.

## できること

- **実験の木**：親の `config.yaml` をコピーして子を作り、親との差分を GitHub 風に見せる。変えたキーが 2 つ以上なら注意を出す
- **予測のロック**：`runs/` に結果が入った時点で予測を固定する。予測を書かないまま結果が入ると「予測なし」の印が付く
- **考察のブレーキ**：親の考察が空のまま次の実験を作ろうとすると、いったん止まる（理由を書けばスキップできる）
- **ファイルが正**：データはすべてプロジェクトフォルダのファイル（`node.md` / `config.yaml` / `runs/*/metrics.json`）。エディタでも Git でも読める
- **Claude 連携（任意）**：自分の Claude Code に、結果の確認やサマリの下書きを頼める

## 動かす

必要なもの：macOS、Node.js 20.19 以上、Rust（stable）、Xcode Command Line Tools

```bash
npm install
npm run tauri dev      # アプリを起動
npm run dev            # 画面だけをブラウザで（開発用のモックで動く。http://localhost:1420）
npm run tauri build    # リリースビルド
```

`samples/llm-prompt-study` を開くと、ひととおりの動きを確かめられます。

## Claude 連携について

- 各自がインストールしてログインした公式の Claude Code（`claude` コマンド）を、手元で起動するだけです。e-Note はログイン情報やトークンに触れません
- 使う分は、各自の Claude のプランの利用枠から消費されます。Anthropic の利用規約に従って使ってください
- Claude が書くのは結果のサマリと条件の変更案の下書きまでで、保存するかは人が決めます。問い・予測・考察は人が書く欄です
- Claude Code が無くても、ほかの機能はすべて使えます
- e-Note は Anthropic とは関係のないプロジェクトです

## 資料

- [docs/requirements.md](docs/requirements.md)：要件
- [docs/architecture.md](docs/architecture.md)：設計（ファイルの書き方、Rust と画面の分担、IPC、テスト）
- [docs/folder-convention.md](docs/folder-convention.md)：プロジェクトフォルダの決まり

## 開発

```bash
npm run typecheck
npm test                                                   # vitest
npm run e2e                                                # Playwright（Chrome）
(cd src-tauri && cargo test)
(cd src-tauri && cargo clippy --all-targets -- -D warnings)
```

Issue や Pull Request を歓迎します。

## ライセンス

[MIT](LICENSE)
