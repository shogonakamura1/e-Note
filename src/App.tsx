/**
 * e-Note の画面の入口。起動時：getSnapshot → 最近開いたうち最新のフォルダを自動で開く → 開始画面。
 */
import { useEffect } from "react";
import { Workspace } from "./components/Workspace";
import { ExitConfirmModal } from "./components/exit/ExitConfirmModal";
import { Toasts } from "./components/ui/Toasts";
import { Welcome } from "./components/welcome/Welcome";
import { installExitGuard } from "./state/exitGuard";
import { boot } from "./state/projectActions";
import { useProjectStore } from "./state/projectStore";

let booted = false;

export default function App() {
  const phase = useProjectStore((s) => s.phase);

  useEffect(() => {
    // StrictMode の二重実行で二度開かないように
    if (booted) return;
    booted = true;
    void installExitGuard();
    void boot();
  }, []);

  return (
    <>
      {phase === "booting" ? <div className="booting" data-tauri-drag-region aria-busy="true" /> : null}
      {phase === "welcome" ? <Welcome /> : null}
      {phase === "open" ? <Workspace /> : null}
      <ExitConfirmModal />
      <Toasts />
    </>
  );
}
