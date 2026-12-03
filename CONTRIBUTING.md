# e-Note への貢献

## はじめに

- 誤字や小さなバグの修正は、そのまま Pull Request を送ってください。
- 大きな変更や新しい機能は、先に Issue を立てて相談してください。

## 開発の準備

必要なものと起動のしかたは [README](README.md) にあります。
設計は [docs/architecture.md](docs/architecture.md)、要件は [docs/requirements.md](docs/requirements.md) を見てください。

確認に使うコマンドです。

```bash
npm run typecheck                                          # tsc
npm test                                                   # vitest
npm run e2e                                                # Playwright（システムの Chrome で動く）
(cd src-tauri && cargo test)
(cd src-tauri && cargo clippy --all-targets -- -D warnings)
```

## 設計の約束

e-Note の目的に関わる決まりです。これを崩す変更は、基本的に取り込みません。

- 問い・予測・予測とのズレ・考察・判断理由は人が書く欄。AI に代筆させる機能は入れない。AI が関わる欄（条件・結果・サマリ）は見た目で区別できるようにする
- Claude 連携は、利用者自身がインストールしてログインした公式の Claude Code CLI を起動するだけ。ログイン情報・トークンに触れない。API を直接呼ばない。Claude は読むだけで、ファイルに書くのは人が保存を押したときだけ
- 予測は結果が入った時点でロックする。結果のあとに書いた予測は「後付け」として残る
- ブレーキは止めるが塞がない。考察が空でも、理由を書けばスキップでき、その記録が残る。ブレーキを弱める変更（例：ゲートを既定でオフにする）は入れない。単なるノートアプリにしない
- ファイルが唯一の正（DB を持たない）。人がエディタで読めて、Git で差分が読める形式にする。`node.md` / `config.yaml` はパース結果から書き直さず、変えた行だけ差し替える
- 判定（予測ロック・ステータス・ゲート）は Rust、表示用のロジックは `src/lib/`。画面側で同じ判定を書き直さない。IPC の型は `src/lib/types.ts` と `src/lib/api.ts` が正で、Rust 側を合わせる
- 日本語入力（IME）を壊さない。入力欄はネイティブの textarea、変換中の Enter / Esc を横取りしない
- ノードの画面は「考えるときはこの画面だけ見ればいい」状態にする。情報を別のウィンドウに散らさない
- 画面の文言は短く。説明は 1 文まで。理由や心構えの念押しは書かない。同じ注意は 1 か所でだけ言う

## テスト

- 新しいロジックには単体テストを付ける。`src/lib`・ストア・フックは vitest、Rust は `cargo test`
- 画面の振る舞いは Playwright の E2E で確かめる。E2E は開発用モック（`npm run dev`）に対して動く
- `samples/` はテストから書き換えない。一時フォルダにコピーして使う
- アプリで `samples/` を開くと `prediction_hash` などが書き込まれる。その変更はコミットに含めない
- Pull Request を出す前に、上のコマンドがすべて通ることを確かめる

必要に応じて、次の確認もできます。

```bash
npm run tauri build -- --debug && python3 scripts/probe/run.py         # 実機（WKWebView）での結合確認
(cd src-tauri && cargo test --test claude_runner -- --ignored)         # 本物の Claude Code CLI での確認（自分の利用枠を少し使う）
```

## データとプライバシー

- サンプルとテストでは架空の名前だけを使う
- 自分の研究データ、データセット名、マシン名、プロジェクトフォルダはコミットしない
- API キーやトークンを含めない
- Pull Request に貼るスクリーンショットも、`samples/llm-prompt-study` などの架空のデータで撮る

## コミットと Pull Request

- コミットメッセージは Conventional Commits の形にする（`feat` / `fix` / `docs` / `refactor` / `test` / `chore`）。例：`fix: 長いタイトルを折り返す`
- 本文には「なぜ」変えたかを書く
- Pull Request は小さく保つ。1 つの Pull Request で 1 つのことをする
- 画面を変えたときは、スクリーンショットを付ける
- AI の手を借りたかどうかを書くのは任意
