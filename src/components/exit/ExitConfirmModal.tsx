/** 終了しようとしたときに、保存できていない入力が残っていたら出す確認。 */
import { answerExit, useExitStore } from "../../state/exitGuard";
import { Modal } from "../ui/Modal";

export function ExitConfirmModal() {
  const unsaved = useExitStore((s) => s.unsaved);
  if (!unsaved) return null;
  return (
    <Modal title="保存されていない入力があります" onClose={() => answerExit(false)}>
      <p className="modal__text">このまま終了すると、次の入力はファイルに残りません。</p>
      <ul className="exit-list" aria-label="保存されていない入力">
        {unsaved.map((item, i) => (
          <li key={`${item.label}-${i}`} className="exit-list__item">
            {item.message}
          </li>
        ))}
      </ul>
      <div className="modal__actions">
        <button type="button" className="btn btn--quiet" onClick={() => answerExit(true)}>
          保存せずに終了
        </button>
        <button type="button" className="btn btn--primary" data-autofocus onClick={() => answerExit(false)}>
          戻って確認する
        </button>
      </div>
    </Modal>
  );
}
