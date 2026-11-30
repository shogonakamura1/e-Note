/**
 * config.yaml を生のテキストで編集する。保存 / やめる。読めない YAML はバックエンドが拒否し、ファイルは変わらない。
 */
import { useState } from "react";
import { useDraftField } from "../../hooks/useDraftField";
import { errorMessage } from "../../lib/types";
import { AutoTextarea } from "../ui/AutoTextarea";
import { ConflictNotice } from "../node-page/ConflictNotice";
import { useStashTarget } from "../node-page/nodePageContext";

export interface ConfigEditorProps {
  raw: string;
  hasResults: boolean;
  onSave: (content: string) => Promise<void>;
  onClose: () => void;
}

export function ConfigEditor({ raw, hasResults, onSave, onClose }: ConfigEditorProps) {
  const [error, setError] = useState<string | null>(null);
  const field = useDraftField({
    remote: raw,
    label: "config.yaml",
    autosave: false,
    stashAs: useStashTarget("config.yaml"),
    reportErrors: false,
    save: async (value) => {
      try {
        await onSave(value);
        setError(null);
      } catch (e) {
        setError(errorMessage(e));
        throw e;
      }
    },
  });

  // flush は「保存し終えて、ファイルと一致している」ときだけ true。衝突中・保存中に打ち足した分が
  // 残っているときは閉じない（入力を捨てない）
  const save = async () => {
    if (await field.flush()) onClose();
  };

  return (
    <div className="config-editor">
      {hasResults ? (
        <p className="config-editor__warn">
          このノードにはもう結果があります。ここで書き換えると、結果を出した設定と食い違います。
        </p>
      ) : null}
      <AutoTextarea
        className="config-editor__input"
        aria-label="config.yaml"
        spellCheck={false}
        minRows={8}
        {...field.inputProps}
      />
      {field.conflict !== null ? (
        <ConflictNotice external={field.conflict} onAccept={field.acceptRemote} onKeepMine={field.keepMine} />
      ) : null}
      {error ? (
        <p className="config-editor__error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="config-editor__actions">
        <button
          type="button"
          className="btn btn--quiet"
          onClick={() => {
            // 自分でやめたので、下書きは捨てる（退避しない）
            field.discard();
            onClose();
          }}
        >
          やめる
        </button>
        <button type="button" className="btn btn--primary" disabled={field.saving} onClick={() => void save()}>
          config.yaml を保存
        </button>
      </div>
    </div>
  );
}
