/**
 * アプリの設定（機械ごと。プロジェクトのファイルには書かない）。いまは実験コードのフォルダだけ。
 * Claude に「実行の記録」をまとめてもらうときに、このフォルダを読むだけで足す（claude の --add-dir）。
 */
import { useEffect } from "react";
import { create } from "zustand";
import { api } from "../lib/api";
import type { ProjectSettings } from "../lib/types";
import { useProjectStore } from "./projectStore";
import { reportError } from "./toastStore";

interface SettingsState {
  /** 読み込んだ設定のプロジェクト。 */
  root: string | null;
  codeDir: string | null;
}

export const useSettingsStore = create<SettingsState>(() => ({ root: null, codeDir: null }));

function apply(root: string, settings: ProjectSettings): void {
  // 待っているあいだに別のプロジェクトへ切り替わっていたら捨てる
  if (useProjectStore.getState().snapshot?.root !== root) return;
  useSettingsStore.setState({ root, codeDir: settings.codeDir });
}

async function run(root: string, call: () => Promise<ProjectSettings>): Promise<void> {
  try {
    apply(root, await call());
  } catch (error) {
    reportError(error);
  }
}

export function pickCodeDir(root: string): Promise<void> {
  return run(root, () => api.pickCodeDir(root));
}

export function clearCodeDir(root: string): Promise<void> {
  return run(root, () => api.clearCodeDir(root));
}

/** 開いているプロジェクトが変わったら設定を読み直す。 */
export function useProjectSettingsLoader(): void {
  const root = useProjectStore((s) => s.snapshot?.root ?? null);
  useEffect(() => {
    if (root === null) {
      useSettingsStore.setState({ root: null, codeDir: null });
      return;
    }
    useSettingsStore.setState({ root, codeDir: null });
    void run(root, () => api.getProjectSettings(root));
  }, [root]);
}

/** いま開いているプロジェクトの実験コードのフォルダ（読み込み前・別プロジェクトのものは null）。 */
export function useCodeDir(): string | null {
  const root = useProjectStore((s) => s.snapshot?.root ?? null);
  return useSettingsStore((s) => (s.root === root ? s.codeDir : null));
}
