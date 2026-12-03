/** プロジェクト名のメニュー：別のフォルダを開く / 最近開いたプロジェクト / Finder で表示 / 閉じる。 */
import type { RecentProject } from "../../lib/types";
import { closeProject, openProject, pickAndOpenProject, revealInFinder } from "../../state/projectActions";
import { startCreateStart, startWriteIssue } from "../../state/createFlowStore";
import { useProjectStore } from "../../state/projectStore";
import { Popover } from "../ui/Popover";
import { clearCodeDir, pickCodeDir, useCodeDir } from "../../state/settingsStore";

export interface ProjectMenuProps {
  name: string;
  root: string;
}

interface RecentItemsProps {
  recent: readonly RecentProject[];
  root: string;
  close: () => void;
}

function RecentItems({ recent, root, close }: RecentItemsProps) {
  const others = recent.filter((r) => r.path !== root);
  if (others.length === 0) return <p className="menu__empty">ほかに最近開いたプロジェクトはありません</p>;
  return (
    <ul className="menu__list">
      {others.map((r) => (
        <li key={r.path}>
          <button
            type="button"
            className={`menu__item ${r.exists ? "" : "is-missing"}`}
            disabled={!r.exists}
            title={r.exists ? r.path : `見つかりません：${r.path}`}
            onClick={() => {
              close();
              void openProject(r.path);
            }}
          >
            <span>{r.name}</span>
            <span className="menu__path">{r.exists ? r.path : "フォルダが見つかりません"}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ProjectMenu({ name, root }: ProjectMenuProps) {
  const codeDir = useCodeDir();
  const recent = useProjectStore((s) => s.recent);
  return (
    <Popover
      label={
        <>
          <span className="project-menu__name">{name}</span>
          <span className="project-menu__caret" aria-hidden="true" />
        </>
      }
      buttonClassName="topbar__button project-menu__button"
      ariaLabel={`プロジェクト ${name} のメニュー`}
      panelClassName="menu"
    >
      {(close) => (
        <div className="menu__inner">
          <p className="menu__root" title={root}>
            {root}
          </p>
          <button
            type="button"
            className="menu__item"
            onClick={() => {
              close();
              void startCreateStart();
            }}
          >
            新しい出発点を作る
          </button>
          <button
            type="button"
            className="menu__item"
            onClick={() => {
              close();
              void startWriteIssue(null);
            }}
          >
            issue を書く
            <span className="menu__path">どの実験にも属さない、先の話</span>
          </button>
          <hr className="menu__rule" />
          <button
            type="button"
            className="menu__item"
            onClick={() => {
              close();
              void pickCodeDir(root);
            }}
          >
            実験コードのフォルダ
            <span className="menu__path">{codeDir ?? "未設定（Claude が実行の記録をまとめるときに読む）"}</span>
          </button>
          {codeDir ? (
            <button
              type="button"
              className="menu__item"
              onClick={() => {
                close();
                void clearCodeDir(root);
              }}
            >
              実験コードのフォルダを外す
            </button>
          ) : null}
          <hr className="menu__rule" />
          <button type="button" className="menu__item" onClick={() => { close(); void pickAndOpenProject(); }}>
            別のフォルダを開く
          </button>
          <button type="button" className="menu__item" onClick={() => { close(); void revealInFinder(null); }}>
            Finder で表示
          </button>
          <p className="menu__heading">最近開いたプロジェクト</p>
          <RecentItems recent={recent} root={root} close={close} />
          <hr className="menu__rule" />
          <button type="button" className="menu__item" onClick={() => { close(); void closeProject(); }}>
            プロジェクトを閉じる
          </button>
        </div>
      )}
    </Popover>
  );
}
