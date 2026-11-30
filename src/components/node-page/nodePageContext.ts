/** 開いているノードのページが、中の欄に渡す情報（保存できなかった入力の退避先を作るため）。 */
import { createContext, useContext } from "react";
import type { OrphanTarget } from "../../state/orphanDrafts";

export interface NodePageInfo {
  root: string;
  nodeId: string;
}

export const NodePageContext = createContext<NodePageInfo | null>(null);

/** この欄の下書きを退避するときの宛先。ページの外（モーダルなど）では undefined。 */
export function useStashTarget(field: string): OrphanTarget | undefined {
  const info = useContext(NodePageContext);
  return info ? { root: info.root, nodeId: info.nodeId, field } : undefined;
}

export function useNodePageInfo(): NodePageInfo | null {
  return useContext(NodePageContext);
}
