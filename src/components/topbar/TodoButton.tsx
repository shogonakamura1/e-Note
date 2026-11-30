/**
 * やること：手が止まっている実験（考察待ち・予測待ち・実行中）。数日空けて戻ったときに、どこから再開するかを示す。
 * 押すと一覧、選ぶとそのカードを開く。1 件以上でインクの色（朱は使わない。朱はブレーキだけ）。
 * 一覧は src/lib/todo.ts。スキップ中のノードは考察負債の一覧に任せる。
 */
import type { ExperimentNode } from "../../lib/types";
import type { TodoList } from "../../lib/todo";
import { openCard } from "../../state/projectActions";
import { STATUS_LABELS } from "../ui/format";
import { Popover } from "../ui/Popover";

export interface TodoButtonProps {
  todos: TodoList;
}

type GroupKey = "reflect" | "predict" | "running";

const GROUPS: ReadonlyArray<{ key: GroupKey; heading: string; hint: string }> = [
  { key: "reflect", heading: "考察を書く", hint: "結果が出ています。予測とのズレと考察がまだです" },
  { key: "predict", heading: "予測を書く", hint: "結果が入る前に書かないと「予測なし」になります" },
  { key: "running", heading: "実行中", hint: "結果待ち。止まっていないか確かめましょう" },
];

interface GroupProps {
  heading: string;
  hint: string;
  groupKey: GroupKey;
  nodes: readonly ExperimentNode[];
  close: () => void;
}

function Group({ heading, hint, groupKey, nodes, close }: GroupProps) {
  if (nodes.length === 0) return null;
  return (
    <section className={`todo-group todo-group--${groupKey}`} aria-label={heading}>
      <p className="menu__heading">
        {heading} <span className="todo-group__count">{nodes.length}</span>
      </p>
      <p className="todo-group__hint">{hint}</p>
      <ul className="menu__list">
        {nodes.map((node) => (
          <li key={node.id}>
            <button
              type="button"
              className="menu__item todo-item"
              onClick={() => {
                close();
                void openCard(node.id);
              }}
            >
              <span className="todo-item__id">{node.id}</span>
              <span className="todo-item__title">{node.meta.title}</span>
              <span className="todo-item__status">{STATUS_LABELS[node.meta.status]}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TodoButton({ todos }: TodoButtonProps) {
  const n = todos.total;
  return (
    <Popover
      align="end"
      buttonClassName={`topbar__button todo-button ${n > 0 ? "is-pending" : "is-clear"}`}
      ariaLabel={`やること ${n} 件`}
      panelClassName="menu menu--wide"
      label={
        <>
          <span className="todo-button__label">やること</span>
          <span className="todo-button__count" data-testid="todo-count">
            {n}
          </span>
        </>
      }
    >
      {(close) =>
        n === 0 ? (
          <p className="menu__empty">手が止まっている実験はありません。</p>
        ) : (
          GROUPS.map((group) => (
            <Group
              key={group.key}
              groupKey={group.key}
              heading={group.heading}
              hint={group.hint}
              nodes={todos[group.key]}
              close={close}
            />
          ))
        )
      }
    </Popover>
  );
}
