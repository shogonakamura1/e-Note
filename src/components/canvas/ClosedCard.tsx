/**
 * 閉じたカード（概要）。表紙に置いた無地のインデックスカード。読むだけで、ここでは編集しない。
 * クリック・Enter・Space で開く。矢印キーで隣のカードへ。docs/architecture.md 6.4。
 */
import type { KeyboardEvent } from "react";
import { useId, useMemo } from "react";
import { buildStripCharts } from "../../lib/resultChart";
import type { ExperimentNode } from "../../lib/types";
import { ResultStrip } from "../charts/ResultStrip";
import { deriveProject } from "../../hooks/useProjectDerived";
import { focusCard, openCard } from "../../state/projectActions";
import { useProjectStore } from "../../state/projectStore";
import { STATUS_LABELS, formatStampDate, issueStateText } from "../ui/format";
import { buildCardSummary, type CardSummary, type SummaryMark } from "./cardSummary";
import { keyToDirection, neighborCard } from "./cardKeyboard";

export interface ClosedCardProps {
  node: ExperimentNode;
  /** フォーカスしたカードが画面の外なら寄せる。 */
  onFocusCard: (id: string) => void;
}

const MARK_TEXT: Record<SummaryMark["kind"], string> = {
  locked: "予測確定",
  missing: "予測なし",
  late: "後付け",
  tampered: "ロック後に変更",
  reflection: "考察まだ",
  debt: "負債",
};

interface MarksProps {
  marks: readonly SummaryMark[];
  id: string;
}

function Marks({ marks, id }: MarksProps) {
  if (marks.length === 0) return null;
  return (
    <span className="closed-card__marks" id={id}>
      {marks.map((m) =>
        m.kind === "locked" ? (
          <span key={m.kind} className="mini-stamp" title={`予測確定 ${m.date ?? ""}`}>
            <span className="sr-only">予測確定 </span>
            {formatStampDate(m.date)}
          </span>
        ) : (
          <span key={m.kind} className={`card-mark card-mark--${m.kind}`}>
            {MARK_TEXT[m.kind]}
          </span>
        ),
      )}
    </span>
  );
}

interface ConditionsProps {
  summary: CardSummary;
}

function Conditions({ summary }: ConditionsProps) {
  const { conditions } = summary;
  if (conditions.mode === "none") return null;
  if (conditions.mode === "text") {
    return conditions.text ? <span className="closed-card__conditions closed-card__conditions--text">{conditions.text}</span> : null;
  }
  if (conditions.rows.length === 0) {
    return <span className="closed-card__conditions is-empty">{conditions.mode === "diff" ? "親と同じ条件" : "条件なし"}</span>;
  }
  return (
    <span className={`closed-card__conditions ${conditions.caution ? "is-caution" : ""}`}>
      {conditions.rows.map((row) => (
        <span key={row.fullKey} className={`card-cond card-cond--${row.keyClass}`} title={`${row.fullKey}: ${row.text}`}>
          <span className="card-cond__key">{row.key}</span>
          <span className="card-cond__value">{row.text}</span>
        </span>
      ))}
      {conditions.more > 0 ? <span className="card-cond card-cond--more">ほか {conditions.more} キー</span> : null}
    </span>
  );
}

export function ClosedCard({ node, onFocusCard }: ClosedCardProps) {
  const uid = useId();
  const ids = { id: `${uid}-id`, title: `${uid}-title`, status: `${uid}-status`, marks: `${uid}-marks`, result: `${uid}-result` };
  const snapshot = useProjectStore((s) => s.snapshot);
  const derived = snapshot ? deriveProject(snapshot) : null;
  const diff = derived?.diffs.get(node.id) ?? null;
  const template = snapshot?.template;
  const summary = useMemo(() => {
    if (!template || !derived) return null;
    const item = derived.tree.byId.get(node.id);
    const parent = item?.parentId ? (derived.byId.get(item.parentId) ?? null) : null;
    const children = (item?.childIds ?? []).flatMap((id) => derived.byId.get(id) ?? []);
    return buildCardSummary(node, diff, template, { parent, children });
  }, [node, diff, template, derived]);
  // 結果の図（最初の指標だけ）。比較相手の行があるときだけ出す。目盛りの無い小さな図で 1 行だけだと、
  // 自分の値の幅に合わせて広がり、ばらつきが大きく見えてしまうため
  const metric = summary?.result?.metric ?? null;
  const baseId = derived?.diffBase.get(node.id) ?? null;
  const base = baseId === null ? null : (derived?.byId.get(baseId) ?? null);
  const miniChart = useMemo(() => {
    if (metric === null || summary?.issue || base === null || !base.hasResults) return null;
    const [chart] = buildStripCharts(node.runs, node.id, { id: base.id, runs: base.runs }, metric);
    return chart !== undefined && chart.rows.length === 2 ? chart : null;
  }, [metric, summary?.issue, base, node.runs, node.id]);
  if (!summary || !derived) return null;
  const isIssue = summary.issue !== null;
  const isStart = summary.start !== null;
  const status = summary.issue ? `issue-${summary.issue.state}` : node.meta.status;
  const statusLabel = summary.issue
    ? `issue　${issueStateText(summary.issue.state, summary.issue.closedBy)}`
    : STATUS_LABELS[node.meta.status];

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const direction = keyToDirection(event.key);
    if (!direction) return;
    event.preventDefault();
    const target = neighborCard(derived.tree, node.id, direction);
    if (target) {
      onFocusCard(target);
      focusCard(target);
    }
  };

  return (
    <button
      type="button"
      className={`closed-card closed-card--${status} ${isIssue ? "is-issue" : ""} ${isStart ? "is-start" : ""} ${summary.issue && summary.issue.state !== "open" ? "is-closed-issue" : ""}`}
      data-card-id={node.id}
      // 名前は id とタイトル、説明はステータス・印・結果（中身から作り、読み上げで印が落ちないように）
      aria-labelledby={`${ids.id} ${ids.title}`}
      aria-describedby={[ids.status, summary.marks.length > 0 ? ids.marks : null, ids.result].filter(Boolean).join(" ")}
      onClick={() => void openCard(node.id)}
      onKeyDown={onKeyDown}
      onFocus={() => onFocusCard(node.id)}
    >
      <span className="closed-card__head">
        <span className={`status-mark status-mark--${status}`} aria-hidden="true">
          {isIssue ? "#" : null}
        </span>
        <span className="closed-card__id" id={ids.id}>
          {node.id}
        </span>
        <span className="closed-card__status" id={ids.status}>
          {statusLabel}
        </span>
        <Marks marks={summary.marks} id={ids.marks} />
      </span>
      <span className="closed-card__title" id={ids.title}>
        {node.meta.title}
      </span>
      {summary.fromIssue ? (
        <span className="closed-card__from">
          #{summary.fromIssue.id} から
          {summary.fromIssue.closes ? <span className="closed-card__closes">考察済みで閉じる</span> : null}
        </span>
      ) : null}
      <Conditions summary={summary} />
      {summary.question ? <span className="closed-card__question">{summary.question}</span> : null}
      {summary.start ? (
        <span className="closed-card__result closed-card__spawned" id={ids.result}>
          {summary.start.experiments.total === 0
            ? "まだ実験はありません"
            : `実験 ${summary.start.experiments.total}：考察済み ${summary.start.experiments.reviewed}`}
        </span>
      ) : summary.issue ? (
        <span className="closed-card__result closed-card__spawned" id={ids.result}>
          {summary.issue.spawned.total === 0
            ? "まだ実験はありません"
            : `実験 ${summary.issue.spawned.total}：考察済み ${summary.issue.spawned.reviewed}`}
        </span>
      ) : (
        <span className="closed-card__result" id={ids.result}>
          {summary.textResult ? (
            <span className="closed-card__text-result">{summary.textResult}</span>
          ) : summary.result ? (
            <>
              <span className="closed-card__metric">{summary.result.metric}</span> {summary.result.value}
              <span className="closed-card__runs">{summary.result.runs} run</span>
            </>
          ) : (
            <span className="closed-card__none">結果なし</span>
          )}
        </span>
      )}
      {miniChart ? (
        <span className="closed-card__chart">
          <ResultStrip chart={miniChart} variant="mini" />
        </span>
      ) : null}
    </button>
  );
}
