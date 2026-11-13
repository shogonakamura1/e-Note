/**
 * 開始画面：ノートの表紙に貼ったラベル。「フォルダを開く」と最近開いたプロジェクト。
 * 存在しないフォルダは薄く表示し、一覧から外せる。
 */
import { useEffect } from "react";
import type { RecentProject } from "../../lib/types";
import { forgetRecent, openProject, pickAndOpenProject, refreshRecent } from "../../state/projectActions";
import { useProjectStore } from "../../state/projectStore";
import { formatDate } from "../ui/format";

interface RecentRowProps {
  project: RecentProject;
}

function RecentRow({ project }: RecentRowProps) {
  return (
    <li className={`recent__item ${project.exists ? "" : "is-missing"}`}>
      <button
        type="button"
        className="recent__open"
        disabled={!project.exists}
        onClick={() => void openProject(project.path)}
        title={project.path}
      >
        <span className="recent__name">{project.name}</span>
        <span className="recent__path">{project.exists ? project.path : `見つかりません　${project.path}`}</span>
      </button>
      <span className="recent__date">{formatDate(project.openedAt)}</span>
      <button
        type="button"
        className="recent__forget"
        onClick={() => void forgetRecent(project.path)}
        aria-label={`${project.name} を一覧から外す`}
        title="一覧から外す（フォルダは消えません）"
      >
        外す
      </button>
    </li>
  );
}

export function Welcome() {
  const recent = useProjectStore((s) => s.recent);
  useEffect(() => {
    void refreshRecent();
  }, []);

  return (
    <div className="welcome" data-tauri-drag-region>
      <div className="welcome__drag" data-tauri-drag-region />
      <main className="welcome__label" aria-labelledby="welcome-title">
        <p className="welcome__kicker">実験の判断過程を記録するノート</p>
        <h1 id="welcome-title" className="welcome__title">
          e-Note
        </h1>
        <p className="welcome__lead">
          1 つの実験を 1 ページに。問いと予測を先に書き、結果が入ったら予測に日付印が押されます。考察を書かずに次へ進もうとすると、いったん止まります。
        </p>
        <button type="button" className="btn btn--primary btn--large" onClick={() => void pickAndOpenProject()}>
          フォルダを開く
        </button>
        <section className="recent" aria-labelledby="recent-title">
          <h2 id="recent-title" className="recent__title">
            最近開いたプロジェクト
          </h2>
          {recent.length === 0 ? (
            <p className="recent__empty">まだありません。研究プロジェクトのフォルダを開くと、ここに並びます。</p>
          ) : (
            <ul className="recent__list">
              {recent.map((p) => (
                <RecentRow key={p.path} project={p} />
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
