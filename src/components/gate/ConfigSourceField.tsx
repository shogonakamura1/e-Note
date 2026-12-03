/**
 * 出発点の config.yaml の始め方：雛形から、または既存の実験・出発点のコピー（createNode の configFrom）。
 */
import type { ExperimentNode } from "../../lib/types";

export interface ConfigSourceFieldProps {
  id: string;
  /** コピーできるノード（新しい順）。 */
  sources: readonly ExperimentNode[];
  value: string | null;
  onChange: (value: string | null) => void;
}

export function ConfigSourceField({ id, sources, value, onChange }: ConfigSourceFieldProps) {
  return (
    <>
      <label className="field-label" htmlFor={id}>
        config.yaml
      </label>
      <select id={id} className="tool-input" value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}>
        <option value="">雛形から始める</option>
        {sources.map((n) => (
          <option key={n.id} value={n.id}>
            {n.id} {n.meta.title} をコピー
          </option>
        ))}
      </select>
    </>
  );
}
