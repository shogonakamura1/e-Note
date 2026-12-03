/**
 * 人がキャンバスを動かしている間（ドラッグ・ホイール・ピンチ）と、止めてから少しのあいだだけ地図を出す。
 * こちらで寄せる動き（カードを開いたときなど）は React Flow から event が null で届くので、出さない。
 */
import { useCallback, useEffect, useRef, useState } from "react";

/** 止めてから地図を消すまで。 */
export const MINIMAP_HIDE_AFTER_MS = 900;

export interface MoveIndicator {
  /** 人が動かしている最中か。 */
  moving: { readonly current: boolean };
  visible: boolean;
  onMoveStart: (event: MouseEvent | TouchEvent | null) => void;
  onMoveEnd: () => void;
}

export function useMoveIndicator(): MoveIndicator {
  const moving = useRef(false);
  const timer = useRef<number | null>(null);
  const [visible, setVisible] = useState(false);

  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  const onMoveStart = useCallback((event: MouseEvent | TouchEvent | null) => {
    if (event === null) return;
    moving.current = true;
    clearTimer();
    setVisible(true);
  }, []);

  const onMoveEnd = useCallback(() => {
    if (!moving.current) return;
    moving.current = false;
    clearTimer();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setVisible(false);
    }, MINIMAP_HIDE_AFTER_MS);
  }, []);

  useEffect(() => clearTimer, []);

  return { moving, visible, onMoveStart, onMoveEnd };
}
