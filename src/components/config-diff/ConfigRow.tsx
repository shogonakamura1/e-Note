/**
 * 条件（印字紙）。いちばん近い祖先の実験との diff、比べる実験が無ければ全キーの一覧。issue のページには出さない。
 * diff・対照チェック・必須キーの判定は src/lib/configDiff の結果をそのまま使う。
 */
import { useMemo, useState } from "react";
import { findMissingRequired, flattenConfig, formatConfigValue, type ConfigDiffResult } from "../../lib/configDiff";
import type { ExperimentNode, ProjectSnapshot } from "../../lib/types";
import { OrphanNotes } from "../node-page/OrphanNotes";
import { PageRow } from "../node-page/PageRow";
import { ConfigEditor } from "./ConfigEditor";
import { ControlCheckBand } from "./ControlCheckBand";
import { DiffEntryRow } from "./DiffEntryRow";

export interface ConfigRowProps {
  node: ExperimentNode;
  /** 比べる相手（いちばん近い祖先の実験。issue から生やした実験は issue の親の実験）。無ければ null。 */
  base: ExperimentNode | null;
  /** base が表示上の親でないとき（issue を挟むとき）の issue の id。 */
  viaIssue: string | null;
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

type ConfigSlipProps = Pick<ConfigRowProps, "node" | "base" | "diff">;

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
        <p className="slip__empty">親と同じ設定です。</p>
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

function ConfigSlip({ node, base, diff }: ConfigSlipProps) {
  if (node.configError) {
    return (
      <>
        <p className="slip__error" role="alert">{node.configError}</p>
        <pre className="slip__raw">{node.configRaw}</pre>
      </>
    );
  }
  if (node.configRaw === null) return <p className="slip__empty">config.yaml がありません。「config.yaml を編集」で作れます。</p>;
  if (diff && base) return <DiffBody diff={diff} />;
  return <Listing node={node} />;
}

export type ConfigBlockProps = ConfigRowProps & {
  /** ブロックを外す（ノードのページの条件の欄で使う。出発点のページでは外さない）。 */
  onRemove?: () => void;
};

/** 条件の差分のブロック（config.yaml と比較相手との差分・対照チェック・必須キー・編集）。 */
export function ConfigBlock({ node, base, viaIssue, diff, template, onSaveConfig, onSaveReason, onRemove }: ConfigBlockProps) {
  const [editing, setEditing] = useState(false);
  const missing = useMemo(() => findMissingRequired(node.config, template), [node.config, template]);

  const caption =
    base && diff
      ? viaIssue
        ? `config.yaml　${base.id} との差分（issue #${viaIssue} を挟む）`
        : base.meta.type === "start"
          ? `config.yaml　出発点 ${base.id} との差分`
          : `config.yaml　親 ${base.id} との差分`
      : "config.yaml";
  return (
    <div className="block block--config">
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
            <span className="slip__actions">
              <button type="button" className="slip__action" onClick={() => setEditing(true)}>
                config.yaml を編集
              </button>
              {onRemove ? (
                <button type="button" className="slip__action block__remove" aria-label="条件の差分のブロックを外す" title="ブロックを外す（config.yaml は消さない）" onClick={onRemove}>
                  ×
                </button>
              ) : null}
            </span>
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
          <ConfigSlip node={node} base={base} diff={diff} />
        )}
      </div>
      <OrphanNotes field="config.yaml" />
    </div>
  );
}

/** 条件の欄（出発点のページ）：条件の差分のブロックだけ。 */
export function ConfigRow(props: ConfigRowProps) {
  const { diff } = props;
  return (
    <PageRow label="条件" voice="slip" note={diff ? `変更 ${diff.countedChangeCount} キー` : null}>
      <ConfigBlock {...props} />
    </PageRow>
  );
}
