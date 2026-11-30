/** キャンバスからカードへ渡す道具（React Flow のノードの data には関数を入れない）。 */
import { createContext, useContext } from "react";

export interface CanvasTools {
  /** カードが画面の外なら、いまの倍率のまま見える位置まで寄せる。 */
  ensureVisible: (id: string) => void;
}

export const CanvasContext = createContext<CanvasTools>({ ensureVisible: () => {} });

export function useCanvasContext(): CanvasTools {
  return useContext(CanvasContext);
}
