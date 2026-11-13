/** 画面下のトースト。エラーは閉じるまで残し、お知らせは数秒で消える。 */
import { useEffect } from "react";
import { useToastStore, type Toast } from "../../state/toastStore";

const INFO_DURATION_MS = 5000;

interface ToastItemProps {
  toast: Toast;
  onDismiss: (id: number) => void;
}

function ToastItem({ toast, onDismiss }: ToastItemProps) {
  useEffect(() => {
    if (toast.kind !== "info") return undefined;
    const timer = setTimeout(() => onDismiss(toast.id), INFO_DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  return (
    <li className={`toast toast--${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>
      <span className="toast__message">{toast.message}</span>
      <button type="button" className="toast__close" onClick={() => onDismiss(toast.id)}>
        閉じる
      </button>
    </li>
  );
}

export function Toasts() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);
  return (
    // 読み上げは各トーストの role（エラーは alert、お知らせは status）に任せる。ここに aria-live を重ねない
    <ol className="toasts">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
      ))}
    </ol>
  );
}
