---
id: "0001"
title: ベースライン（zero-shot）
parent: null
status: reviewed
type: experiment
created_at: 2026-11-10T10:00:00+09:00
rationale: null
diff_override_reason: null
prediction_locked_at: 2026-11-10T11:30:00+09:00
prediction_hash: null
prediction_late: false
skip: null
---

## 問い
zero-shotのままで、実験記録からの化合物名抽出はどの程度できるか。

## 予測
正解率は6割前後。表記ゆれ（略称・IUPAC名）で取りこぼすはず。

## 予測とのズレ
正解率は0.58でほぼ予測通り。ただし取りこぼしの多くは表記ゆれではなく、1文に複数の化合物がある場合だった。

## 考察
抽出対象が複数あると最初の1つで打ち切っている可能性がある。出力形式をリストに強制すれば改善するか確かめたい。
