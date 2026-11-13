/**
 * EXPERIMENTS.md：missing →「EXPERIMENTS.md を生成」、outdated →「EXPERIMENTS.md を更新」（上書き確認あり）、
 * current → 最新である旨を静かに出す。
 */
import { useState } from "react";
import { api } from "../../lib/api";
import type { ExperimentsMdState } from "../../lib/types";
import { runCommand } from "../../state/projectActions";
import { notify } from "../../state/toastStore";
import { Modal } from "../ui/Modal";

export interface ExperimentsMdButtonProps {
  /** 書き込み先のプロジェクト。 */
  root: string;
  state: ExperimentsMdState;
}

async function generate(root: string, overwrite: boolean): Promise<void> {
  if (await runCommand(() => api.generateExperimentsMd(root, overwrite))) {
    notify("EXPERIMENTS.md を書きました。AI に結果を置かせるときはこのファイルを読ませてください。");
  }
}

export function ExperimentsMdButton({ root, state }: ExperimentsMdButtonProps) {
  const [confirming, setConfirming] = useState(false);
  if (state === "current") {
    return (
      <span className="topbar__quiet" title="EXPERIMENTS.md は規約のテンプレートと同じ内容です">
        EXPERIMENTS.md は最新
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        className="topbar__button"
        title="AI（Claude Code 等）向けの結果の置き方をプロジェクトフォルダに書きます"
        onClick={() => (state === "missing" ? void generate(root, false) : setConfirming(true))}
      >
        {state === "missing" ? "EXPERIMENTS.md を生成" : "EXPERIMENTS.md を更新"}
      </button>
      {confirming ? (
        <Modal title="EXPERIMENTS.md を更新" onClose={() => setConfirming(false)}>
          <p className="modal__text">
            いまの EXPERIMENTS.md は規約のテンプレートと内容が違います。テンプレートで上書きすると、手で足した内容は消えます。
          </p>
          <div className="modal__actions">
            <button type="button" className="btn btn--quiet" data-autofocus onClick={() => setConfirming(false)}>
              やめる
            </button>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setConfirming(false);
                void generate(root, true);
              }}
            >
              上書きする
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
