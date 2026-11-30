/**
 * 保存できなかった入力（src/state/orphanDrafts.ts）があるときだけ出す。押すと一覧で、本文をコピーできる。
 * ノードが戻ってこなくても取り出せるようにするためのもの。注意の黄で、朱は使わない。
 */
import { openCard } from "../../state/projectActions";
import { useOrphanDraftStore, type OrphanDraft } from "../../state/orphanDrafts";
import { useProjectStore } from "../../state/projectStore";
import { CopyButton } from "../ui/CopyButton";
import { formatDateTime } from "../ui/format";
import { Popover } from "../ui/Popover";

interface DraftItemProps {
  draft: OrphanDraft;
  title: string | null;
  close: () => void;
}

function DraftItem({ draft, title, close }: DraftItemProps) {
  const dismiss = useOrphanDraftStore((s) => s.dismiss);
  return (
    <li className="orphan-item">
      <p className="orphan-item__head">
        <span className="orphan-item__id">{draft.nodeId}</span> {title ?? "（いまは読めないノード）"}　{draft.label}
      </p>
      <p className="orphan-item__meta">{formatDateTime(draft.savedAt)} に保存できなかった入力</p>
      <p className="orphan-item__text">{draft.text}</p>
      <div className="orphan-item__actions">
        <CopyButton text={draft.text} />
        {title !== null ? (
          <button
            type="button"
            className="btn btn--quiet btn--small"
            onClick={() => {
              close();
              void openCard(draft.nodeId);
            }}
          >
            カードを開く
          </button>
        ) : null}
        <button type="button" className="btn btn--quiet btn--small" onClick={() => dismiss(draft.key)}>
          消す
        </button>
      </div>
    </li>
  );
}

export function OrphanDraftsButton() {
  const drafts = useOrphanDraftStore((s) => s.drafts);
  const snapshot = useProjectStore((s) => s.snapshot);
  if (drafts.length === 0) return null;
  const titleOf = (d: OrphanDraft) =>
    snapshot && snapshot.root === d.root ? (snapshot.nodes.find((n) => n.id === d.nodeId)?.meta.title ?? null) : null;
  return (
    <Popover
      align="end"
      buttonClassName="topbar__button orphan-button"
      ariaLabel={`保存できなかった入力 ${drafts.length} 件`}
      panelClassName="menu menu--wide"
      label={
        <>
          保存できなかった入力
          <span className="orphan-button__count">{drafts.length}</span>
        </>
      }
    >
      {(close) => (
        <>
          <p className="menu__heading">ファイルに入らなかった入力。アプリを閉じると消えます。必要なものはコピーして書き直してください。</p>
          <ul className="orphan-list">
            {drafts.map((d) => (
              <DraftItem key={d.key} draft={d} title={titleOf(d)} close={close} />
            ))}
          </ul>
        </>
      )}
    </Popover>
  );
}
