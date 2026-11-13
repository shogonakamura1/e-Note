/**
 * 条件（印字紙）。子は親との diff、ルートは全キーの一覧、疑問ノードは条件なし。
 * diff・対照チェック・必須キーの判定は src/lib/configDiff の結果をそのまま使う。
 */
import { useMemo, useState } from "react";
import { findMissingRequired, flattenConfig, formatConfigValue, type ConfigDiffResult } from "../../lib/configDiff";
import type { ExperimentNode, ProjectSnapshot } from "../../lib/types";
import { PageRow } from "../node-page/PageRow";
import { ConfigEditor } from "./ConfigEditor";
import { ControlCheckBand } from "./ControlCheckBand";
import { DiffEntryRow } from "./DiffEntryRow";

export interface ConfigRowProps {
  node: ExperimentNode;
  parent: ExperimentNode | null;
  diff: ConfigDiffResult | null;
  template: ProjectSnapshot["template"];
  onSaveConfig: (content: string) => Promise<void>;
  onSaveReason: (value: string) => Promise<void>;
}

interface DiffViewProps {
  diff: ConfigDiffResult;
}

interface ListingProps {
  node: ExperimentNode;
}

type ConfigSlipProps = Pick<ConfigRowProps, "node" | "parent" | "diff">;

function Unchanged({ diff }: DiffViewProps) {
  const [open, setOpen] = useState(false);
  if (diff.unchanged.length === 0) return null;
  return (
    <div className="diff-unchanged">
      <button type="button" className="diff-unchanged__toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="diff-unchanged__chevron" aria-hidden="true" />
        変更なし {diff.unchanged.length} キー
      </button>
      {open ? (
        <ul className="diff-list diff-list--unchanged">
          {diff.unchanged.map((entry) => (
            <DiffEntryRow key={entry.key} entry={entry} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function DiffBody({ diff }: DiffViewProps) {
  return (
    <>
      {diff.changes.length === 0 ? (
        <p className="slip__empty">親と同じ設定です。何も変えていません。</p>
      ) : (
        <ul className="diff-list">
          {diff.changes.map((entry) => (
            <DiffEntryRow key={entry.key} entry={entry} />
          ))}
        </ul>
      )}
      <Unchanged diff={diff} />
    </>
  );
}

function Listing({ node }: ListingProps) {
  const leaves = useMemo(() => flattenConfig(node.config), [node.config]);
  if (leaves.length === 0) return <p className="slip__empty">config.yaml にキーがありません。</p>;
  return (
    <ul className="diff-list diff-list--listing">
      {leaves.map(([key, value]) => (
        <li key={key} className="diff-entry diff-entry--listing">
          <span className="diff-key">{key}</span>
          <span className={`diff-value diff-value--same ${formatConfigValue(value).includes("\n") ? "is-multiline" : ""}`}>
            {formatConfigValue(value)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ConfigSlip({ node, parent, diff }: ConfigSlipProps) {
  if (node.configError) {
    return (
      <>
        <p className="slip__error" role="alert">{node.configError}</p>
        <pre className="slip__raw">{node.configRaw}</pre>
      </>
    );
  }
  if (node.configRaw === null) return <p className="slip__empty">config.yaml がありません。「config.yaml を編集」で作れます。</p>;
  if (diff && parent) return <DiffBody diff={diff} />;
  return <Listing node={node} />;
}

export function ConfigRow({ node, parent, diff, template, onSaveConfig, onSaveReason }: ConfigRowProps) {
  const [editing, setEditing] = useState(false);
  const missing = useMemo(() => findMissingRequired(node.config, template), [node.config, template]);

  if (node.meta.type === "question") {
    return (
      <PageRow label="条件" voice="slip">
        <p className="page-row__quiet">疑問ノードに条件はありません。確かめると決めたら「実験にする」で実験ノードにできます。</p>
      </PageRow>
    );
  }

  const caption = parent && diff ? `config.yaml　親 ${parent.id} との差分` : "config.yaml";
  return (
    <PageRow label="条件" voice="slip" note={diff ? `変更 ${diff.countedChangeCount} キー` : null}>
      {diff?.needsControlReason ? (
        <ControlCheckBand diff={diff} reason={node.meta.diffOverrideReason} onSave={onSaveReason} />
      ) : null}
      {missing.length > 0 ? (
        <p className="config-missing">
          必須のキーが空です：
          {missing.map((k) => (
            <code key={k}>{k}</code>
          ))}
        </p>
      ) : null}
      <div className="slip slip--config">
        <div className="slip__caption">
          <span>{caption}</span>
          {!editing ? (
            <button type="button" className="slip__action" onClick={() => setEditing(true)}>
              config.yaml を編集
            </button>
          ) : null}
        </div>
        {editing ? (
          <ConfigEditor
            raw={node.configRaw ?? ""}
            hasResults={node.hasResults}
            onSave={onSaveConfig}
            onClose={() => setEditing(false)}
          />
        ) : (
          <ConfigSlip node={node} parent={parent} diff={diff} />
        )}
      </div>
    </PageRow>
  );
}
