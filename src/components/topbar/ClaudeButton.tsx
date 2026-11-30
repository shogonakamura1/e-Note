/** 上部バーの「Claude」：右のパネルを開け閉めする。動いているあいだは小さな印を付ける。 */
import { isClaudeRunning, toggleClaudePanel, useClaudeStore } from "../../state/claudeStore";

export function ClaudeButton() {
  const open = useClaudeStore((s) => s.open);
  const running = useClaudeStore((s) => isClaudeRunning(s.turns));
  return (
    <button
      type="button"
      className={`topbar__button claude-button ${open ? "is-open" : ""}`}
      aria-pressed={open}
      aria-controls="claude-panel"
      onClick={toggleClaudePanel}
    >
      Claude
      {running ? <span className="claude-button__dot" aria-label="実行中" /> : null}
    </button>
  );
}
