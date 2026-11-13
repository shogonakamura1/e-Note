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
      summary.md          # 結果サマリ（AIが書いてよい）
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
type: experiment        # experiment | question（未解決の疑問の葉ノード）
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
---

## 問い

## 予測

## 予測とのズレ

## 考察
```

本文は H2 見出し（`## 問い` など）で区切ってパースする。見出し名は固定。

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
- 実験に使った設定は、そのノードの `config.yaml` をそのまま使う。変更が必要なら実行前に人間に確認する
- 結果は `runs/<run名>/metrics.json`（`{"metrics": {...}}` 形式、数値のみ）と `runs/<run名>/outputs/` に置く
- 図は `figures/` に png で置く
- 結果の要約は `summary.md` に書いてよい（事実のみ。解釈や考察は書かない）
- `node.md` は編集しない。特に「問い・予測・予測とのズレ・考察」は人間だけが書く欄
```
