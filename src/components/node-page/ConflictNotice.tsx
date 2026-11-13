/** 編集中に外部（エディタや AI）で同じ欄が書き換えられたときの選択肢。 */

export interface ConflictNoticeProps {
  external: string;
  onAccept: () => void;
  onKeepMine: () => void;
}

const PREVIEW_LENGTH = 120;

export function ConflictNotice({ external, onAccept, onKeepMine }: ConflictNoticeProps) {
  const preview = external.trim() === "" ? "（空）" : external.trim();
  const clipped = preview.length > PREVIEW_LENGTH ? `${preview.slice(0, PREVIEW_LENGTH)}…` : preview;
  return (
    <div className="conflict" role="alert">
      <p className="conflict__title">この欄はファイルの側でも変更されました</p>
      <p className="conflict__preview">{clipped}</p>
      <div className="conflict__actions">
        <button type="button" className="btn btn--quiet" onClick={onAccept}>
          ファイルの内容を読み込む
        </button>
        <button type="button" className="btn btn--quiet" onClick={onKeepMine}>
          いまの入力で上書きする
        </button>
      </div>
    </div>
  );
}
