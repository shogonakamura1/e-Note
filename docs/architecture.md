# e-Note 設計書（フェーズ1 / MVP）

要件は `docs/requirements.md`、フォルダ規約は `docs/folder-convention.md`、プロジェクトの原則は `CLAUDE.md`。
この文書はそれらを「どう実装するか」に落としたもの。要件と食い違ったら要件が正。

## 1. 全体像

```
┌─ フロント（React + TypeScript） ────────────────────────────┐
│ src/components/  画面                                          │
│ src/state/       画面の状態（zustand）                          │
│ src/lib/         純粋ロジック（diff・ツリー・集計・書き出し）       │
│ src/lib/api.ts   バックエンド呼び出しの唯一の入口                 │
│ src/mocks/       ブラウザ確認用の開発モック（本番に含めない）       │
└──────────────── invoke / event ────────────────────────────┘
┌─ バックエンド（Rust / Tauri v2） src-tauri/src/ ─────────────┐
│ フォルダの読み書き・frontmatter/YAML パース・ファイル監視          │
│ 予測ロックとステータスの自動更新（reconcile）                     │
└────────────────────────────────────────────────────────────┘
        プロジェクトフォルダ（ファイルが唯一の正。DB は持たない）
```

- **判定はバックエンド、表示はフロント**。予測ロック・ステータス遷移・子ノードゲートの判定は Rust が行い、
  結果（`predictionState` / `gate` / `status`）をスナップショットに載せる。フロントは同じ判定を再実装しない。
- config の diff・対照チェック・ツリー構築・Markdown 書き出しは表示のためのロジックなので `src/lib/` に置く。
- 変更系コマンドはすべて最新の `ProjectSnapshot` を返す。フロントは受け取ったスナップショットで状態を丸ごと置き換える。

## 2. ファイルの読み書きの原則

人間がエディタで読めて、Git の差分が読めることを最優先にする。

1. **再シリアライズしない**。`node.md` も `config.yaml` も、パース結果から全体を書き直すことはしない。
   変更したキー・セクションの行だけを差し替え、それ以外は 1 バイトも変えない。
2. **`config.yaml` は実験で使った設定そのもの**。子ノード作成時は親のファイルをバイト単位でコピーする。
   アプリ内の編集も生テキストの保存で、コメントや並び順を保つ。
3. **書き込みは原子的に**。同じフォルダに一時ファイルを書いてから rename する。既存ファイルの権限は保つ。
   読み取り専用のファイルは上書きしない。シンボリックリンクはリンクを保ったままリンク先に書き、
   リンク先がプロジェクトフォルダの外なら書かない。
4. **フロントからパスを受け取らない**。ノードは id で指定し、Rust が `nodes/<id>-*` を引く。
   スラッグ・ファイル名は検証し、プロジェクトフォルダの外には書かない。
5. **書いた結果を確かめてから置く**。frontmatter を差し替えたら必ず読み直し、「YAML として読める」
   「対象キーが意図した値になっている」「他のキーと本文が変わっていない」を確かめる。1 つでも外れたら書かずに、
   どのキーで失敗したかを伝える（想定外の書式の node.md を壊すより、手で整えてもらう）。
6. **外部の保存を上書きしない**。書く直前に読み直し、読んだときから内容が変わっていたら今回は書かない
   （アプリの自動書き込み）か、新しい内容に編集をかけ直す（ユーザーの保存）。

### 2.1 node.md の frontmatter

読み取り（寛容に）：

- `id` / `parent` は文字列でも整数でも受ける（`id: 0002` → `"0002"`、4 桁ゼロ埋め）。
- 無いキーの既定値：`parent: null`、`status: draft`、`type: experiment`、`prediction_late: false`、他は `null`。
- 未知の `status` / `type` は既定値として扱い、issue（warning）を出す。
- `skip` は `null` か `{ reason, trigger: { type }, created_at, resolved_at? }`。
- 規約に無いキーは無視する（書き込みで消えない。下記のとおり行単位で触るため）。

書き込み（行単位の差し替え）：

- トップレベルキー `K` の範囲は「`K:` で始まる行から、次に 0 桁目が空白でも改行でもない行の手前まで」。
  その範囲を新しい行で置き換える。キーが無ければ frontmatter の末尾に足す。
- 元の行が「プレーンな 1 行スカラー + 行末コメント」のとき、コメントは残す
  （例: `status: done            # draft | planned | ...`）。
- 値の書式：
  - `id` / `parent`：ダブルクォート（`"0002"`）か `null`
  - 文字列（`title` / `rationale` / `diff_override_reason` / `skip.reason` / `prediction_hash`）：
    そのままプレーンで書いて YAML として読み戻したとき同じ文字列になるならプレーン、
    ならなければダブルクォート（JSON 文字列のエスケープ）
  - 日時：RFC 3339・秒精度・ローカルのオフセット（`2026-11-13T12:34:56+09:00`）
  - `skip`：
    ```yaml
    skip:
      reason: 兄弟ノードの結果と比べてから考察したい
      trigger: { type: next_child }
      created_at: 2026-11-13T12:34:56+09:00
      resolved_at: 2026-11-14T09:00:00+09:00   # 解消されたときだけ
    ```
    解消のときはブロックを書き直さず、末尾に `resolved_at` の 1 行を足すだけにする
    （規約に無いキーや行末コメントを消さない）。

新規ノードの node.md は `docs/folder-convention.md` のキー順で、行末コメントなしで書く。

### 2.2 node.md の本文

- 区切りになるのは、行全体（行末の空白を除く）が `## 問い` / `## 予測` / `## 予測とのズレ` / `## 考察` に一致する行だけ。
  それ以外の `## ...` はセクションの中身として扱う。
- 中身は次の見出しまでの行で、前後の空行を除いたもの。同じ見出しが 2 回あれば最初を使い、issue（warning）を出す。
- 保存は対象セクションの行だけ差し替える：`## 見出し` の次の行から、内容、空行 1 つ（最後のセクションは無し）。
  内容が空なら見出しの直後が空行になる。
- 4 見出しのどれかが欠けているファイルに保存するときだけ、本文を正規形（前置き + 4 セクションを規約の順）に組み直す。

### 2.3 予測のハッシュ

- 正規化：改行を LF にし、前後の空白・空行を除く。
- `prediction_hash` はロック時点の正規化した予測の sha256（hex）。**予測が空でも空文字列のハッシュを書く**。
  これで「ロック時に予測が無かった」ことをファイルだけから判別できる。
- 手書きなどで `prediction_locked_at` があるのに `prediction_hash` が `null` のノードは、
  読み込み時にいまの予測のハッシュを書き込む（ロック済みとして引き取る）。

## 3. バックエンド（Rust）

### 3.1 モジュール

| ファイル | 役割 |
|---|---|
| `lib.rs` | Tauri の組み立て、コマンド登録 |
| `commands.rs` | `#[tauri::command]`。薄く保ち、処理は下のモジュールへ |
| `state.rs` | 開いているプロジェクト（ルート・監視ハンドル・最後に送ったスナップショットのハッシュ） |
| `model.rs` | IPC に載る型（`src/lib/types.ts` と対応） |
| `error.rs` | `AppError`（`{ code, message }` にシリアライズ。message は日本語） |
| `frontmatter.rs` | frontmatter の読み取りと行単位の差し替え |
| `fm_edit.rs` | 差し替えた結果の検証（読み直して確かめてから返す） |
| `sections.rs` | 本文セクションの読み取りと差し替え |
| `yaml_value.rs` | YAML → JSON 値の変換、スカラーの書式 |
| `scan.rs` | プロジェクトフォルダ → `ProjectSnapshot` + issues |
| `reconcile.rs` | 予測ロックとステータスの自動更新 |
| `ops.rs` / `ops_create.rs` | セクション保存・メタ更新・config/summary 保存・EXPERIMENTS.md 生成 / ノード作成 |
| `watcher.rs` | `notify` によるファイル監視とイベント送出 |
| `app_menu.rs` | メニューと、保存を待ってから終了する段取り（3.6） |
| `recent.rs` | 最近開いたプロジェクト（アプリ設定フォルダの `recent.json`） |
| `fsutil.rs` | 原子的書き込み、パス検証 |
| `probe.rs` | 実機確認用のフック。**デバッグビルドのみ**（9 章） |

Tauri に依存しない部分（frontmatter / sections / scan / reconcile / ops）は、
フォルダのパスを受け取る普通の関数にして、`tempfile` で作ったフォルダに対する単体テストを書く。

### 3.2 スキャン

`<root>/nodes/` 直下のフォルダを名前順に読む（隠しフォルダは無視）。

| 状況 | 扱い |
|---|---|
| フォルダ名が `^\d{4}-[a-z0-9][a-z0-9-]*$` でない | issue(error)、そのノードは読まない |
| `node.md` が無い / frontmatter が読めない | issue(error)、読まない |
| frontmatter の `id` がフォルダ名の番号と違う | issue(warning)、frontmatter の `id` を採用 |
| `id` が重複 | issue(error)、名前順で先のものを採用 |
| `parent` が存在しない id / 親子が循環 | issue(warning)。ノードは読む（フロントがルート扱いにする） |
| `config.yaml` が YAML として読めない | `configError` に入れ、issue(error) |
| `metrics.json` が `{"metrics": {...}}` でない・数値以外を含む | `RunData.error` に入れ、issue(warning)。数値の指標は読む |
| `metrics.json` が 0 バイト | まだ結果が無い run として扱う（`metrics: null`）。実行開始時にファイルを開くだけのスクリプトで予測が早期ロックされないように |
| node.md / config.yaml / summary.md / metrics.json が 5MB 超 | 読まずに issue。node.md ならそのノードは読まない |
| `nodes/` が無い | ノード 0 件の正常なプロジェクト |
| `config.template.yaml` が無い | 3 リストとも空、`templateExists: false` |

- run は `runs/` 直下のフォルダ。自然順（`seed2` < `seed10`）。`metrics.json` が無い run は `metrics: null`。
  `outputs/` の中身は読まない（有無だけ見る）。
- `hasResults` = 読めた（中身のある）`runs/<run>/metrics.json` が 1 つでもある。
- `figures` = `figures/` 内の png / jpg / jpeg / gif / webp のファイル名。
- YAML → JSON：文字列でないキーは文字列化、NaN/Inf は文字列化、タグは捨てる。
- `experimentsMd`：ファイル無し=`missing`、テンプレートと同一=`current`、違う=`outdated`。

### 3.3 reconcile（読み込みのたびに実行。冪等）

スキャンの直後に各ノードへ適用し、変更があれば node.md を書き換えて読み直す。
「いま空か」は正規化後の本文で判定する。

1. **ロック**：`hasResults` かつ `prediction_locked_at` が null → `prediction_locked_at = いま`、
   `prediction_hash = sha256(予測)`。
2. **引き取り**：`prediction_locked_at` があり `prediction_hash` が null → `prediction_hash = sha256(予測)`。
3. **後付けの同期**：ロック済みで `prediction_hash` が空文字列のハッシュのとき、
   `prediction_late` = 「いまの予測が空でない」。
4. **負債の解消**：有効な skip があり、「予測とのズレ」「考察」が両方空でない → `skip.resolved_at = いま`。
5. **結果が入ったあとのステータス**：`hasResults` なら、書かれた内容から一意に決める（手で選べない）。
   - 「予測とのズレ」「考察」が両方空でない → `reviewed`
   - どちらかが空で、有効な skip がある → `skipped`
   - どちらかが空で、有効な skip が無い → `done`

「有効な skip」= `skip` があり `resolved_at` が無い。
`hasResults` でないあいだの status（draft / planned / running）は人間が選び、アプリは変えない。

その後に計算する（ファイルには書かない）：

- `predictionState`
  - `prediction_locked_at` が null → `open`
  - `prediction_hash` が空文字列のハッシュ → 予測が空なら `missing`、空でなければ `late`
  - `prediction_hash` がいまの予測のハッシュと一致 → `locked`
  - それ以外 → `tampered`
- `gate`（experiment ノードのみ。question は常に `clear`）
  - 「予測とのズレ」「考察」が両方空でない → `clear`
  - どちらかが空で、有効な skip の trigger が `presentation` → `deferred`
  - それ以外 → `required`（`next_child` でスキップ済みでも、次の子作成でもう一度聞く）

### 3.4 コマンド

名前と引数は `src/lib/api.ts` の `tauriBackend` が正。引数は JS 側 camelCase（Tauri の既定）。

書き込み系（`create_node` / `save_section` / `update_node_meta` / `save_config` / `save_summary` /
`generate_experiments_md`）は第 1 引数に宛先のプロジェクト `root`（スナップショットの `root`）を取る。
いま開いているプロジェクトと違えば、何も書かずに `project_changed` で失敗する。ノードは id だけで指すので、
プロジェクトを切り替えた瞬間に残っていた保存が、別プロジェクトの同じ id のノードへ届くのを防ぐため。

| コマンド | 内容 |
|---|---|
| `pick_project_folder` | フォルダ選択ダイアログ。パスか null |
| `open_project(path)` | フォルダであることを確認 → 監視を張り替え → recent に記録 → スナップショット |
| `get_snapshot` | 開いていれば読み直して返す。開いていなければ null |
| `close_project` | 監視を止めて状態を空にする |
| `list_recent_projects` / `forget_recent_project(path)` | 最大 10 件、新しい順。`exists` はフォルダの有無 |
| `create_node(root, input)` | 下記 |
| `save_section(root, nodeId, section, content)` | 下記 |
| `update_node_meta(root, nodeId, patch)` | 下記 |
| `save_config(root, nodeId, content)` | YAML として読めて、トップレベルがマッピングか空のときだけ保存。experiment のみ |
| `save_summary(root, nodeId, content)` | `summary.md` を保存（無ければ作る） |
| `generate_experiments_md(root, overwrite)` | テンプレートを書く。内容の違うファイルがあり overwrite=false なら `already_exists` |
| `export_markdown(suggestedName, content)` | 保存ダイアログ（既定の場所はプロジェクトフォルダ）を出して書く。パスか null |
| `read_figure(nodeId, fileName)` | data URL。ファイル名に区切り文字を許さない。拡張子は画像のみ。20MB まで |
| `reveal_in_finder(nodeId \| null)` | Finder で表示 |
| `quit_app` / `cancel_quit` | 終了の段取り（3.6）。画面が保存を済ませたら `quit_app`、やめたら `cancel_quit` |

**create_node**

- 検証：`title` は前後空白を除いて 1〜120 文字・改行なし。`slug` は `^[a-z0-9][a-z0-9-]{0,39}$`。`rationale` は空でない。
- 親あり：親は存在し、`type: experiment` であること（question は葉。子は作れない → `invalid_input`）。
  親の `gate` が `required` で `parentSkip` が無ければ `gate_required`。
  `required` で `parentSkip` があれば、親に `skip = { reason, trigger: { type }, created_at: いま }` を書く
  （前の skip は上書き）。reason は空でないこと。`gate` が `required` 以外なら `parentSkip` は無視する。
- 親なし：ルートを作る。`nodes/` が無ければ作る。`config.template.yaml` が無ければ既定の内容
  （`docs/folder-convention.md` の例）で作る。
- 新しい id = `nodes/` 内のフォルダ名先頭 4 桁の最大値 + 1（読めなかったフォルダも数える）。
- experiment：親の `config.yaml` があればコピー。ルートは推奨カテゴリ
  （model / generation / prompt / data / retrieval / eval / run / env）の雛形を書く。question：config は作らない。
- `nodes/.tmp-<id>-<slug>/` に書いてから rename する。status は `draft`。

**save_section**

- `prediction` で `predictionState` が `locked` / `tampered` → `prediction_locked`。
- 書いたあと reconcile をかけて返す（考察済みへの昇格、負債の解消、後付けの記録がここで起きる）。

**update_node_meta**

- `title`：create_node と同じ検証。フォルダ名（スラッグ）は変えない。
- `rationale` / `diffOverrideReason`：前後空白を除く。空文字なら `null`。
- `status`：draft / planned / running のみ。`hasResults` なら `invalid_input`（結果が入ったあとはアプリが決める）。
- `nodeType`：`hasResults` なら `invalid_input`。question → experiment で `config.yaml` が無ければ親のものをコピーする。
  子を持つノードは question にできない。

### 3.5 監視

- プロジェクトフォルダを再帰的に監視し、300ms でまとめる（`notify-debouncer-full`）。
- 変化があったらスキャン + reconcile し、前回送ったスナップショットと違うときだけ `project-changed` を送る。
  コマンドが返したスナップショットも「送ったもの」として覚えておき、自分の書き込みで同じ内容を二重に送らない。
- 隠しファイル（`.git`、一時ファイル）と `runs/<run>/outputs/` より深い場所だけの変化は無視する
  （出力を書き続ける実験の間、全体を読み直し続けないため）。
- スキャンと書き込みは 1 つのロックで直列にする。
- スナップショットには、ロックの中で単調に増える通し番号 `revision` を付ける。コマンドの応答とイベントは
  届く順序が保証されないので、フロントは手元より `revision` が小さいものを捨てる。

### 3.6 終了

入力は止まってから少し待って自動保存するので、そのまま終了すると直前の入力が保存されない。
終了の操作はいったん画面に渡し、保存を済ませてから終了する。

- **⌘Q**：既定の「終了」ではなく自前のメニュー項目にしてある。押されたら `quit-requested` を画面に送る。
- **赤ボタン・⌘W**：画面側の `onCloseRequested` が受ける。
- 画面（`api.onExitRequested` のハンドラ）は保留中の保存を済ませ、全部保存できたら `quit_app` を呼ぶ。
  保存できないもの（外部変更との衝突中の欄、保存していない config.yaml / summary.md の編集、保存の失敗）が
  残っていれば「保存されていない入力があります」と確認し、「戻って確認する」なら `cancel_quit`、
  「保存せずに終了」なら `quit_app`。
- 画面が応答しないときのために、返事を待っている間にもう一度 ⌘Q が来たらそのまま終了する。
- Dock からの終了など、この経路を通らない終了への保険として、ウィンドウがフォーカスを失ったときにも保存する。

## 4. IPC 契約

`src/lib/types.ts`（型）と `src/lib/api.ts`（コマンド）が正。Rust の `model.rs` はこれに合わせる。
エラーは `{ code, message }` で reject される。

## 5. フロントのロジック層（`src/lib/`）

シグネチャは各ファイルのスタブが正。すべて純粋関数で、入力を書き換えない。

### configDiff.ts

- `flattenConfig`：オブジェクトはドット区切りで潜る。配列・スカラー・null・空オブジェクトは葉。順序は元のキー順。
- `matchesKeyPattern(key, pattern)`：同じキーか、`pattern + "."` で始まるキー。
- `classifyKey`：`ignoreInDiff` に一致 → `ignored`、`envKeys` に一致 → `env`、他は `normal`。
- `diffConfigs`：葉を深い等価で比べる。`changed` / `added` / `removed` / `unchanged`。
  - どちらかが改行を含む文字列、または `LONG_TEXT_LENGTH` を超える文字列の `changed` は、`diff` パッケージの
    `diffLines` で `lines` を作る。削除行と追加行が同数で隣り合うときは `diffChars` で `segments` を付ける
    （日本語は単語区切りが無いので文字単位）。
  - `countedChangeCount` は `ignored` 以外の変更数（**env は数える**。サンプル 0003 は temperature と
    env.git_commit の 2 キーで警告になる）。
- `findMissingRequired`：`required` のうち、キーが無い・null・空文字のもの。

### tree.ts

- `buildTree`：子は id 昇順。親が存在しない・自分自身・循環に含まれるノードは `isOrphan: true` でルートに置く。
  どんな入力でも全ノードをちょうど 1 回含め、無限ループしない。
- `layoutTree`：インデント型（x = depth × indent、y = 行番号 × rowHeight）。

### stats.ts / slug.ts / debt.ts

スタブのコメントのとおり。`formatMetric` の例：`0.58` → `0.58`、`0.666666` → `0.6667`、`312` → `312`、`0.000012345` → `0.00001235`。

### exportMarkdown.ts

ルート→対象ノードの各ノードについて、次の順で出す。空欄は `（未記入）` と明記する（隠さない）。

```markdown
# <プロジェクト名>：<対象ノードのタイトル> までの判断過程

書き出し: 2026-11-13 12:34 ／ 経路: 0001 → 0002 → 0005

## 0002 出力をJSONリストに強制

- 状態: done ／ 種別: experiment ／ 作成: 2026-11-11
- なぜやったか: <rationale>
- 考察スキップ中: <理由>（再通知: 次の子ノード作成時）   ← 有効な skip があるときだけ

### 問い
### 予測
（予測ロック: 2026-11-11 13:00）／（予測なしで結果が入った）／（後付け）／（ロック後に変更あり）
### 条件（親 0001 との差分）
- 変更 `generation.temperature`: 0.7 → 0.2
- 変更 `prompt.template`:（```diff ブロックで行 diff）
- 追加 / 削除 …
- [env] 変更 `env.git_commit`: a1b2c3d → e4f5a6b
- 対照チェック: 変更 2 キー（理由: <diff_override_reason> ／ 理由なし）   ← 2 キー以上のときだけ
ルートは「条件（ルート）」として config.yaml 全文を ```yaml で出す。
### 結果
| run | exact_match | avg_tokens |（平均 ± std の行を最後に）
<summary.md の本文>
### 予測とのズレ
### 考察
```

## 6. UI

### 6.1 画面構成

```
┌──────────────────────────────────────────────────────────────────────┐
│ ●●●  llm-prompt-study ▾          考察負債 1  規約 2  [書き出す] [EXPERIMENTS.md] │ 上部バー（表紙色・ドラッグ可）
├──────────────┬───────────────────────────────────────────────────────┤
│ ツリー（表紙） │ ノードのページ（方眼紙）                                    │
│              │  0002  出力をJSONリストに強制            状態 ○─○─○─●─○   │
│ ● 0001 …     │  親 0001 からの判断: ……                                    │
│ ├ ● 0002 … Δ1│                                                         │
│ ├ ○ 0003 … Δ2│  問い      │ ペンの文字                                    │
│ └ ? 0004     │  予測      │ ペンの文字                      （日付印）      │
│              │  条件      │ ┌ 印字紙：親との diff ┐                       │
│              │  ─────────── 結果が入った 2026-11-11 13:00 ───────────    │
│              │  結果      │ ┌ 印字紙：runs の表・サマリ・図 ┐                │
│              │  予測とのズレ│ ペンの文字                                    │
│              │  考察      │ ペンの文字                                    │
│              │            │ [子ノードを作る]                              │
└──────────────┴───────────────────────────────────────────────────────┘
```

- 右の比較パネルはフェーズ2。フェーズ1では作らない。
- ツリー幅はドラッグで変えられ、`localStorage` に覚える。最後に選んだノードもプロジェクトごとに覚える。
- 起動時：`getSnapshot` → 無ければ最近開いたうち最新のフォルダが存在すれば自動で開く → それも無ければ開始画面。

### 6.2 開始画面

「フォルダを開く」と最近開いたプロジェクトの一覧。存在しないフォルダは薄く表示し、一覧から外せる。

### 6.3 上部バー

- プロジェクト名（メニュー：別のフォルダを開く / 最近開いたプロジェクト / Finder で表示 / 閉じる）
- **考察負債**：有効な skip を持つノード数。0 のときは静かに、1 以上で朱色。押すと一覧（理由・再通知の条件・日付）、選ぶとそのノードへ。
- **規約の警告**：`issues` があるときだけ出す。押すと一覧。
- **書き出す**：選択中ノードまでの経路を Markdown に。押すとまず確認ダイアログ：
  経路と、経路上で「予測とのズレ」「考察」が空のノード（`listPresentationReminders`）を赤で並べる。
  ここが `presentation` トリガーの再通知。項目を選ぶとそのノードへ移動、「このまま書き出す」で保存ダイアログへ。
- **EXPERIMENTS.md**：`missing` →「EXPERIMENTS.md を生成」、`outdated` →「EXPERIMENTS.md を更新」（上書き確認あり）、`current` → 最新である旨を静かに表示。

### 6.4 ツリー（React Flow）

- インデント型レイアウト。ノードはドラッグ不可・接続不可。スクロールでパン、ピンチでズーム。初期表示は等倍・左上寄せ。
- カード：ステータスの印、id、タイトル、**親から変えたキー**（例: `temperature`、複数なら `temperature +1`）。
  変更 2 キー以上で理由が無ければ注意色。負債中は朱の印。予測なしは印。question は「？」と破線。
- エッジ：親の左下から子の左へ折れ線。ラベルに変更キー数（`Δ2`）。
- 選択中のカードはページと同じ紙色にして、右のページとつながって見えるようにする。
- キーボード：カードは Tab で到達でき、Enter / Space で選択。上下キーで行移動。

### 6.5 ノードのページ

上から順に。人間が書く欄はペンの声、機械が書く欄は印字紙。

1. **見出し**：id、タイトル（その場で編集）、種別、ステータス。
   ステータスは draft → planned → running → done → reviewed の並びで現在地を示す。結果が無いあいだは最初の 3 つを手で選べる。
   skipped は done の位置に朱で示す。question ノードには「実験にする」。「Finder で表示」。
2. **判断理由**（rationale）：ルートは「なぜここから始めるか」、子は「親 0001 からの判断」。編集可。親へのリンク。
3. skip の記録があれば帯で表示：有効なら理由・再通知の条件・日付。解消済みなら小さく「一度スキップして ◯月◯日に書いた」。
4. **問い**（ペン）
5. **予測**（ペン）＋状態：
   | predictionState | 表示 |
   |---|---|
   | open | 編集可。「結果が入るとロックされます」 |
   | locked | 読み取り専用。日付印（ロック日） |
   | missing | 編集可。角印「予測なし」。「いま書くと後付けとして記録されます」 |
   | late | 編集可。角印「後付け」 |
   | tampered | 読み取り専用。角印「ロック後に変更」 |
6. **条件**（印字紙）：親との diff。
   - 変更=赤(旧)/緑(新)、追加=緑、削除=赤の取り消し線。env 系は紫で「環境の差分」と添える。`ignored` は薄く。
   - 長文は行 diff（`lines`、文字単位の強調つき）。
   - 未変更キーは「変更なし 14 キー」に畳み、開ける。
   - 対照チェック：`needsControlReason` で `diffOverrideReason` が無いとき注意帯
     「変更キーが N 個あります。1 つずつ変えないと、どれが効いたか切り分けられません」＋理由の入力欄。
     理由があれば帯は静かになり、理由を表示（編集可）。
   - `findMissingRequired` があれば注意。`configError` があればエラーと生テキスト。
   - 「config.yaml を編集」で生 YAML のテキスト欄（保存 / やめる。読めない YAML はエラーを出して保存しない）。
     結果が入っているノードでは「結果を出した設定と食い違います」と注意を添える。
   - ルートは diff が無いので全キーを一覧。question は「疑問ノードに条件はありません」。
7. **結果の境界線**：結果が入っていればロック日時、無ければ
   「まだ結果はありません。`runs/<run名>/metrics.json` を置くと取り込まれます」。
8. **結果**（印字紙）：runs の表（平均 ± std の行つき。pending / error は印を付ける）、
   summary.md（react-markdown で表示、編集可。リンクは開かない）、figures のサムネイル（押すと拡大）。
9. **予測とのズレ**（ペン）
10. **考察**（ペン）
11. **この先**：子ノードの一覧（id・タイトル・その rationale ＝ このノードから見た「次の判断」）と「子ノードを作る」。
    question ノードには出さない。

### 6.6 子ノードゲートと作成

「子ノードを作る」を押したら、未保存の入力を保存し終えてから親の `gate` を見る。

- `required` → **ゲート**。何が空か（予測とのズレ / 考察）、結果がまだ無いならその旨、前回のスキップ理由、現在の考察負債数を見せる。
  - 「考察を書く」：閉じて、最初の空欄にフォーカス（主ボタン）
  - 「理由を書いてスキップ」：理由（必須）と再通知（必須・どちらか）
    - 次に子ノードを作るとき、もう一度聞く（`next_child`）
    - 発表準備（書き出し）のときまで聞かない（`presentation`）
- `clear` / `deferred`、またはスキップ入力後 → **作成フォーム**：種別（実験 / 疑問）、タイトル、スラッグ
  （タイトルから候補を出す。手で直したら追従をやめる）、次の判断（必須）。
  実験なら「親の config.yaml をコピーします」と添える。
- スキップは子ノードが実際に作られるときに `createNode` の `parentSkip` で一緒に記録する（途中でやめたら記録しない）。
- 作成後は新しいノードを選択する。
- ノードが 0 件のプロジェクトでは、ページの位置に「最初のノードを作る」を出す（同じ作成フォーム、ゲートなし）。

### 6.7 テキスト入力（IME を壊さない）

- 入力欄は素の `<textarea>` / `<input>`。値を途中で変換・整形しない。
- 下書きはコンポーネントのローカル状態。入力が止まって 800ms 後とフォーカスを外したときに保存する。
  ノードを切り替えるとき・ゲート判定の前は、保留中の保存を待つ。
- スナップショットが届いたとき：その欄が未編集（下書き＝最後に同期した値）なら新しい値を採用。
  編集中なら下書きを保ち、外部の値が「最後に同期した値」とも下書きとも違うときだけ
  「外部で変更されました」と出して、読み込むか自分の内容で上書きするかを選ばせる。
- **変換中（composition 中）は外から値を差し替えない。保存もしない**（`compositionend` 後に行う）。
- Enter で確定・送信する処理は `event.nativeEvent.isComposing || event.keyCode === 229` のとき何もしない
  （WKWebView は変換確定の Enter で `isComposing` が false になることがある）。
- 高さは内容に合わせて JS で伸ばす（アニメーションしない）。
- 保存は、その欄を描いた時点のプロジェクト（`root`）宛てに送る。ページの key に `root` を含め、
  プロジェクトが変わったら作り直す（前のプロジェクトの下書きを持ち越さない）。
- **保存できていない入力を残したまま先へ進まない**。ノードの切り替え・プロジェクトの切り替え・書き出し・終了の前に
  保留中の保存を待ち、次のどれかが残っていたら止まって、どの欄かを伝える：
  保存の失敗、外部変更との衝突中（どちらを残すか選んでいない）、保存していない config.yaml / summary.md / タイトルの編集。
- 保存に失敗した欄には、欄のそばに「未保存」の印を出す（押すと保存し直す）。
- 予測を打っている最中に結果が届いてロックされたら、拒否されると分かっている保存は送らず、
  間に合わなかった入力を「ロックに間に合わなかった入力」として薄く残す（選択してコピーできる）。

### 6.8 エラーと空の状態

- コマンドの失敗は画面下のトーストで `message` を出す。握りつぶさない。
- 空の状態は次の行動を書く（例：結果が無い → どこに何を置けばよいか）。

## 7. 開発用モック（`src/mocks/`）

`npm run dev` をブラウザで開いたとき（Tauri の外）だけ使う。目的は見た目の確認と E2E。

- 初期データは `samples/llm-prompt-study/` と同じ内容（4 ノード）。
- `Backend` の全メソッドをメモリ上で実装する。reconcile・ゲート・予測ロックは 3.3 / 3.4 の規則を簡略に再現する。
- `window.__enoteMock` に、外部変更を模す操作を出す：
  `addRun(nodeId, runName?, metrics?)`（結果の到着 → `onProjectChanged` が飛ぶ）、`reset()`。

## 8. デザイン方針

題材は **実験ノート**。研究室のノート（方眼・クロス装の表紙・貼り込んだ印字・日付印）の語彙で組む。

- **3 つの声**（トークンは `src/styles/tokens.css`）
  - ペン：人間が書く欄。Klee（ペン字の書体、macOS 同梱）＋ブルーブラックのインク。方眼紙に直接書く。枠で囲まない。
  - 印字：機械が書く欄。等幅＋白い紙片。ノートに貼り込んだ印字紙として、紙から少し浮かせる。
  - 道具：アプリの操作部品。ヒラギノ角ゴ。目立たせない。
  「AI が書いた欄を見た目で区別する」という原則を、ラベルではなく素材の違いで示す。
- **朱はブレーキだけ**。予測ロックの印、ゲート、考察負債。装飾や通常のボタンには使わない。
- **主役は 1 つ：予測ロックの日付印**。丸い日付印（上段「予測」、中段に日付、下段「確定」）。
  ファイル監視で結果の到着を検知してロックされた瞬間に、印が押される動きを 1 回だけ入れる
  （`prefers-reduced-motion` では動かさない）。「予測なし」「後付け」は角印。
- **表紙とページ**：ツリーと上部バーは濃い緑の表紙、ノードは方眼紙のページ。選択中のツリーカードは紙色。
- 動きは操作への応答（開く・畳む・確定）と上の印だけ。入場アニメーションを各所に付けない。
- 避けるもの：全部同じ角丸と影のカード、英大文字の見出しラベル、中黒で繋いだメタ情報、ボタン末尾の矢印、
  見出しの一語だけ色を変える装飾、意味のない連番。
- 文言は日本語・短く・何が起きるかを書く。ボタンは動作を言う（「子ノードを作る」「このまま書き出す」）。
  同じ操作は最後まで同じ名前で呼ぶ。エラーは謝らず、何が起きたかと直し方を書く。
- 最小ウィンドウ幅 980px。それより狭いブラウザ幅（確認用）ではツリーを畳めればよい。
- キーボードのフォーカスは必ず見える。モーダルはフォーカスを閉じ込め、Esc で閉じる。

## 9. テスト

| 層 | 道具 | 対象 |
|---|---|---|
| Rust | `cargo test` | frontmatter / sections の差し替え、スキャン、reconcile、ops（サンプルのコピーに対して） |
| lib | `vitest` | configDiff / tree / stats / slug / debt / exportMarkdown |
| 画面 | Playwright（Chrome、モック） | 開く → ゲート → スキップ → 子作成、対照チェック、予測ロック、考察済みへの昇格、config 編集、IME |
| 実機 | `scripts/probe/run.py`（デバッグビルド） | 実際の WKWebView・IPC・ファイル書き込み・ファイル監視・CSP を通した同じ流れ（`main`）、入力直後の ⌘Q／赤ボタンで保存されること（`exit-quit` / `exit-close`）、未保存の編集があるときの終了確認（`exit-unsaved`）、ネイティブダイアログを出しても固まらないこと（`dialogs`）。最後にディスク上のファイルも確かめる |

- テストは実装より先に書く。名前は振る舞いを書く。
- `samples/` は書き換えない。テストは一時フォルダへコピーして使う。
- macOS では Tauri アプリを WebDriver で操作できない。実機の確認はデバッグビルドにだけ入る `probe.rs` で行う：
  環境変数 `ENOTE_PROBE_SCRIPT` の JS をメインウィンドウで実行し、`probe_report` で結果を標準出力に返す。
  `ENOTE_CONFIG_DIR` で「最近開いた一覧」の置き場を差し替えられる（ユーザーの設定を汚さない）。
  どちらもリリースビルドには含まれない。
- 実機シナリオの待ちに `setTimeout` を使わない。ウィンドウが見えていない（他のアプリの後ろ、ディスプレイが消えている）と
  画面側のタイマーは macOS / WebKit に間引かれる。待ちは Rust 側（`probe_sleep`）に任せ、
  「何秒待つ」ではなく「保存されるまで待つ」で確かめる。
- 自動では確かめられないもの：ネイティブのダイアログの中の操作（フォルダを選ぶ・保存先を選ぶ）、
  実際の日本語入力（IME）、ウィンドウの見た目（信号機ボタンとの重なり、ドラッグ）。

## 10. フェーズ1 でやらないこと

任意 2 ノード比較（右パネル）、seed ばらつきとの比較警告、`date` / `after_n_nodes` / `sibling_result` トリガー、
発表準備モード、考察負債の上限による作成ブロック、画像のペースト／ドラッグ保存、Claude 連携（`claude -p`）。
手書きの `skip.trigger.type` にフェーズ2 のトリガーが入っていても壊れないこと（読めて、ゲートは `required` 扱い）。
