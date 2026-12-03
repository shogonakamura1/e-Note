/**
 * 右側の Claude のパネル。サブスクの claude CLI を起動して、読むだけで手伝ってもらう（docs/architecture.md 6.9）。
 *
 * - 対象は開いているカード。カードが無ければプロジェクト全体についての質問だけ
 * - ボタン：結果サマリの下書き（結果があるとき）／条件の変更案（結果がまだで、判断理由があるとき）
 * - 問い・予測・予測とのズレ・考察・判断理由は人間の欄。Claude には書かせない（ボタンも出さない）
 */
import { useEffect, useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import { deriveProject } from "../../hooks/useProjectDerived";
import type { ExperimentNode, ProjectSnapshot } from "../../lib/types";
import {
  cancelClaude,
  closeClaudePanel,
  draftConfig,
  draftRunNotes,
  draftSummary,
  isClaudeRunning,
  refreshClaudeStatus,
  useClaudeStore,
} from "../../state/claudeStore";
import { useProjectStore } from "../../state/projectStore";
import { pickCodeDir, useCodeDir, useSettingsStore } from "../../state/settingsStore";
import { Composer, isComposing } from "./Composer";
import { PanelResizer } from "./PanelResizer";
import { TurnView } from "./TurnView";

interface ActionAvailability {
  summary: string | null;
  config: string | null;
}

/** ボタンが使えない理由（使えるなら null）。 */
function availability(node: ExperimentNode): ActionAvailability {
  const summary = node.hasResults ? null : "結果が入ると使えます";
  const config = node.hasResults
    ? "結果が入ったあとは変えられません"
    : (node.meta.rationale ?? "").trim() === ""
      ? "先に判断理由を書いてください"
      : node.configRaw === null
        ? "config.yaml がありません"
        : null;
  return { summary, config };
}

interface TargetProps {
  snapshot: ProjectSnapshot;
  node: ExperimentNode | null;
  base: ExperimentNode | null;
  disabled: boolean;
  /** 実験コードのフォルダ（未設定なら null）。 */
  codeDir: string | null;
}

/** 実験コードのフォルダが未設定なら、まず選んでもらってから頼む（選ばなければ何もしない）。 */
async function runNotes(root: string, node: ExperimentNode, codeDir: string | null): Promise<void> {
  if (codeDir === null) {
    await pickCodeDir(root);
    const picked = useSettingsStore.getState().codeDir;
    if (picked === null) return;
    return draftRunNotes(root, node, picked);
  }
  return draftRunNotes(root, node, codeDir);
}

function Target({ snapshot, node, base, disabled, codeDir }: TargetProps) {
  if (node === null || node.meta.type !== "experiment") {
    return (
      <section className="claude-target" aria-label="対象">
        <p className="claude-target__none">
          {node === null
            ? "実験のカードを開くと、そのノードの結果サマリや条件の変更案を頼めます。"
            : `${node.meta.type === "start" ? "出発点" : "issue"} には下書きを頼めません。質問はできます。`}
        </p>
      </section>
    );
  }
  const reasons = availability(node);
  return (
    <section className="claude-target" aria-label="対象">
      <p className="claude-target__line">
        対象 <span className="claude-target__id">{node.id}</span> {node.meta.title}
      </p>
      <div className="claude-target__actions">
        <button
          type="button"
          className="btn btn--small"
          disabled={disabled || reasons.summary !== null}
          title={reasons.summary ?? "runs/ と図を読んで、事実だけの要約を下書きします"}
          onClick={() => void draftSummary(snapshot.root, node, base)}
        >
          結果サマリを下書き
        </button>
        <button
          type="button"
          className="btn btn--small"
          disabled={disabled || reasons.config !== null}
          title={reasons.config ?? "判断理由に沿って config.yaml を書き換えた案を作ります"}
          onClick={() => void draftConfig(snapshot.root, node, base)}
        >
          条件の変更案
        </button>
        <button
          type="button"
          className="btn btn--small"
          disabled={disabled}
          title={codeDir ? `${codeDir} とこのノードのファイルを読んで、実行した内容をまとめます` : "実験コードのフォルダを選んでから、実行した内容をまとめます"}
          onClick={() => void runNotes(snapshot.root, node, codeDir)}
        >
          実行の記録をまとめる
        </button>
      </div>
      {reasons.summary && reasons.config ? null : (
        <p className="claude-target__hint">{reasons.summary ?? reasons.config}</p>
      )}
    </section>
  );
}

function Unavailable({ message }: { message: string | null }) {
  return (
    <div className="claude-panel__unavailable" role="note">
      <p>{message ?? "claude CLI が見つかりません。"}</p>
      <button type="button" className="btn btn--small" onClick={() => void refreshClaudeStatus()}>
        もう一度探す
      </button>
    </div>
  );
}

export function ClaudePanel() {
  const snapshot = useProjectStore((s) => s.snapshot);
  const openId = useProjectStore((s) => s.openId);
  const status = useClaudeStore((s) => s.status);
  const allTurns = useClaudeStore((s) => s.turns);
  const sessions = useClaudeStore((s) => s.sessions);
  const panelWidth = useClaudeStore((s) => s.panelWidth);
  const listRef = useRef<HTMLOListElement>(null);
  const root = snapshot?.root ?? null;
  const turns = useMemo(() => allTurns.filter((t) => t.root === root), [allTurns, root]);
  const running = isClaudeRunning(allTurns);
  const codeDir = useCodeDir();
  const lastText = turns[turns.length - 1]?.text ?? "";

  // 新しいやり取りや続きが届いたら、いちばん下を見せる
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length, lastText]);

  if (snapshot === null || root === null) return null;
  const { byId, diffBase } = deriveProject(snapshot);
  const node = openId === null ? null : (byId.get(openId) ?? null);
  const baseId = node === null ? null : (diffBase.get(node.id) ?? null);
  const base = baseId === null ? null : (byId.get(baseId) ?? null);
  const unavailable = status !== null && !status.available;

  return (
    <aside
      className="claude-panel"
      id="claude-panel"
      aria-label="Claude"
      style={{ "--claude-panel-w": `${panelWidth}px` } as CSSProperties}
      onKeyDown={(event) => {
        // Esc で中断。パネルの中の Esc はここで受け、キャンバス（開いたカードを閉じる）には渡さない
        if (event.key !== "Escape" || isComposing(event)) return;
        event.preventDefault();
        if (running) void cancelClaude();
      }}
    >
      <PanelResizer />
      <header className="claude-panel__head">
        <div>
          <h2 className="claude-panel__title">Claude</h2>
        </div>
        <button type="button" className="btn btn--quiet btn--small" onClick={closeClaudePanel}>
          閉じる
        </button>
      </header>
      {unavailable ? <Unavailable message={status.message} /> : null}
      <Target snapshot={snapshot} node={node} base={base} disabled={running || unavailable} codeDir={codeDir} />
      <ol className="claude-transcript" ref={listRef} aria-label="Claude とのやり取り">
        {turns.length === 0 ? (
          <li className="claude-transcript__empty">
            結果の数字や条件の違いについて聞けます。
          </li>
        ) : (
          turns.map((turn) => (
            <TurnView key={turn.runId} turn={turn} node={turn.nodeId === null ? null : (byId.get(turn.nodeId) ?? null)} />
          ))
        )}
      </ol>
      <Composer
        root={root}
        context={node}
        running={running}
        disabled={unavailable}
        hasConversation={sessions[root] !== undefined || turns.length > 0}
      />
    </aside>
  );
}
