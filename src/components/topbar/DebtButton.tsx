/**
 * 考察負債：有効な skip を持つノード数。0 のときは静か、1 以上で朱。押すと一覧、選ぶとそのノードへ。
 */
import type { ExperimentNode } from "../../lib/types";
import { selectNode } from "../../state/projectActions";
import { TRIGGER_LABELS, formatMonthDay } from "../ui/format";
import { Popover } from "../ui/Popover";

export interface DebtButtonProps {
  debtNodes: readonly ExperimentNode[];
}

export function DebtButton({ debtNodes }: DebtButtonProps) {
  const n = debtNodes.length;
  return (
    <Popover
      align="end"
      buttonClassName={`topbar__button debt-button ${n > 0 ? "is-owing" : "is-clear"}`}
      ariaLabel={`考察負債 ${n} 件`}
      panelClassName="menu menu--wide"
      label={
        <>
          <span className="debt-button__label">考察負債</span>
          <span className="debt-button__count" data-testid="debt-count">
            {n}
          </span>
        </>
      }
    >
      {(close) =>
        n === 0 ? (
          <p className="menu__empty">スキップしたままの考察はありません。</p>
        ) : (
          <>
            <p className="menu__heading">考察をスキップしたままのノード（古い順）</p>
            <ul className="menu__list">
              {debtNodes.map((node) => (
                <li key={node.id}>
                  <button
                    type="button"
                    className="menu__item debt-item"
                    onClick={() => {
                      close();
                      void selectNode(node.id);
                    }}
                  >
                    <span className="debt-item__title">
                      <span className="debt-item__id">{node.id}</span> {node.meta.title}
                    </span>
                    <span className="debt-item__reason">{node.meta.skip?.reason}</span>
                    <span className="debt-item__meta">
                      {formatMonthDay(node.meta.skip?.createdAt ?? null)} にスキップ／再通知：
                      {node.meta.skip ? TRIGGER_LABELS[node.meta.skip.triggerType] ?? node.meta.skip.triggerType : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )
      }
    </Popover>
  );
}
