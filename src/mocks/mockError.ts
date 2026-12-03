/** モックの失敗。本物と同じく BackendError（code と画面に出せる日本語）で reject する。 */
import type { BackendError, BackendErrorCode } from "../lib/types";

export function fail(code: BackendErrorCode, message: string): never {
  const error: BackendError = { code, message };
  throw error;
}
