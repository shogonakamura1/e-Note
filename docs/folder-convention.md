# プロジェクトフォルダ規約

e-Note が開く「研究プロジェクトフォルダ」の構成。アプリと、結果を置くAI（Claude Code等）の両方がこの規約に従う。

```
<project>/
  EXPERIMENTS.md          # AI向けの配置ルール（アプリが生成。下のテンプレート）
  config.template.yaml    # 必須キーと diff 除外キーの定義
  nodes/
    0001-baseline/
      node.md             # frontmatter + 人間が書く本文
      config.yaml         # 実験で実際に使った設定ファイルそのもの
      summary.md          # 結果サマリ（AIが書いてよい）。数値で測らない実験は、ここに結果を文章で書く
      run-notes.md        # 実行の記録（Claude が実験コードを読んでまとめ、人が保存したもの。任意）
      figures/            # 画像（png/jpg）
      runs/
        seed0/
          metrics.json
          outputs/        # 生成物（任意）
        seed1/...
```

- ノードフォルダ名は `<4桁連番>-<スラッグ>`。フラットに置き、親子は frontmatter の `parent` で表す
- ルートノードは `parent: null`

## node.md

```markdown
---
id: "0002"
title: temperatureを下げる
parent: "0001"
status: done            # draft | planned | running | done | reviewed | skipped
type: experiment        # experiment | issue | start（下の「issue ノード」「出発点ノード」）
created_at: 2026-11-12T10:00:00+09:00
rationale: 親の結果で出力のばらつきが大きかったので、サンプリングの影響を切り分けたい
diff_override_reason: null   # 変更キー2つ以上で続行したときの理由
prediction_locked_at: null
prediction_hash: null        # 予測本文の sha256
prediction_late: false       # 結果が入った後に予測を書いた場合 true
skip: null
# skip:
#   reason: 兄弟ノードの結果と比べてから考察したい
#   trigger: { type: next_child }   # next_child | presentation | date | after_n_nodes | sibling_result
#   created_at: ...
closes: false                # 親が issue のとき、この実験が考察済みになったらその issue を閉じる
---

## 問い

## 予測

## 予測とのズレ

## 考察
```

本文は H2 見出し（`## 問い` など）で区切ってパースする。

### 欄の設定（任意。2026-12-03）

実験のページに出す欄は、ノードごとに変えられる。既定と同じならキーは書かない。

```yaml
rows: [rationale, question, prediction, conditions, results, 使ったプロンプト, gap, discussion]  # 並び（足した欄を含む）
hidden: [question]           # 消した（隠した）欄。中身は残る
kinds: { conditions: text }  # 条件：config（既定）| text、結果：runs（既定）| text
```

- 決まった欄：rationale（判断）・question（問い）・prediction（予測）・conditions（条件）・results（結果）・gap（予測とのズレ）・discussion（考察）。
  prediction・gap・discussion は消せない。
- 条件をテキストにしたときの文章は本文の `## 条件`。足した欄の中身は本文の `## <名前>`（rows に書いた名前だけを見出しとして読む）。
- それ以外の `## …` の行は、ひとつ前の欄の中身として読む。

## issue ノード

実験の途中でも書ける「次にやりたいこと・疑問」。そこから実験を生やす（GitHub の issue → PR と同じ流れ）。
実験と同じく `nodes/<4桁連番>-<スラッグ>/node.md` に置く。config.yaml・runs/ は持たない。

```markdown
---
id: "0006"
title: few-shotも試したい
parent: "0003"          # 思いついた実験。どの実験にも属さないなら null
status: open            # open | closed
type: issue
created_at: 2026-11-13T15:00:00+09:00
rationale: null         # 任意
closed_at: null
closed_by: null         # 自動で閉じたときの実験の id
close_reason: null      # completed（解決した）| not_planned（やらないと決めた）
---

## 問い
（issue の内容。やりたいこと・疑問を書く）

## 予測

## 予測とのズレ

## 考察
```

- issue の下には実験だけを置ける（issue の下に issue は置かない）。issue から生やした実験は `parent` が issue になる。
- 実験の `config.yaml` と親との差分は、いちばん近い祖先の**実験**（issue を飛ばす）と比べる。
- 旧名 `type: question` は issue として読む（ファイルは書き換えない）。そのときの status は `closed` 以外を `open` として扱う。

## 出発点ノード

新しい木の最初に置く「なぜここから始めるか」（2026-12-03）。新しいデータが届いた、別の視点から始める、などのときに作る。
`nodes/<4桁連番>-<スラッグ>/` に `node.md` と `config.yaml`（出発時の条件）を置く。runs/・summary.md は持たない。

```markdown
---
id: "0005"
title: 新しいデータで測り直す
parent: null            # 出発点は親を持たない
status: start           # 常に start
type: start
created_at: 2026-12-03T12:00:00+09:00
---

## 問い
（なぜここから始めるか）

## 予測

## 予測とのズレ

## 考察
```

- 出発点の下には実験だけを置ける。出発点の下の実験は、出発点の `config.yaml` をコピーし、出発点と比べた差分を出す。
- 出発点には予測のロック・ゲート・考察負債が無い。出発点の下の最初の実験にもゲートはかからない。
- 親を持たない実験（出発点より前に作ったルートの実験）も、そのまま読める。

## metrics.json

```json
{ "metrics": { "accuracy": 0.72, "avg_tokens": 312 } }
```

- 指標名は自由。値は数値のみのフラットなマップ
- seed等の run 固有情報は `runs/<run名>/` のフォルダ名か、任意の `run.json` に置く

## config.template.yaml

```yaml
required:          # 空だとアプリが警告するキー（ドット区切り）
  - model.name
  - generation.temperature
  - data.dataset
  - eval.metric
ignore_in_diff:    # 対照チェックの変更数に数えないキー
  - run.seeds
env_keys:          # 「意図しない差分」として別色にするキー
  - env.git_commit
  - env.libs
```

---

## EXPERIMENTS.md テンプレート（アプリが生成するもの）

```markdown
# 実験結果の配置ルール（AI向け）

このフォルダは e-Note で管理している。実験を実行・結果を配置するときは以下に従うこと。

- 対象ノードは `nodes/<id>-<slug>/`。新しいノードを勝手に作らない（人間が e-Note で作る）
- `type: issue`（次にやりたいこと・疑問）と `type: start`（出発点）のノードには結果を置かない。結果を置くのは `type: experiment` のノードだけ
- 実験に使った設定は、そのノードの `config.yaml` をそのまま使う。変更が必要なら実行前に人間に確認する
- 結果は `runs/<run名>/metrics.json`（`{"metrics": {...}}` 形式、数値のみ）と `runs/<run名>/outputs/` に置く
- 図は `figures/` に png で置く
- 結果の要約は `summary.md` に書いてよい（事実のみ。解釈や考察は書かない）
- `node.md` は編集しない。特に「問い・予測・予測とのズレ・考察」は人間だけが書く欄
```
