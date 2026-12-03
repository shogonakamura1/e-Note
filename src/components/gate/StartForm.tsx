/**
 * 出発点の作成フォーム（docs/architecture.md 6.6）：タイトル、フォルダ名、なぜここから始めるか（必須）、
 * config.yaml の始め方（雛形から / 既存のノードをコピー）。新しい木はかならずここから始まる。
 */
import { useId, useState } from "react";
import type { KeyboardEvent } from "react";
import { isValidSlug, suggestSlug } from "../../lib/slug";
import type { ExperimentNode } from "../../lib/types";
import { AutoTextarea } from "../ui/AutoTextarea";
import { isCommitEnter } from "../ui/keys";
import { ConfigSourceField } from "./ConfigSourceField";

export interface StartFormValues {
  title: string;
  slug: string;
  /** なぜここから始めるか（node.md の `## 問い` に書く）。 */
  body: string;
  configFrom: string | null;
}

export interface StartFormProps {
  /** config.yaml をコピーできるノード（新しい順）。 */
  configSources: readonly ExperimentNode[];
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: StartFormValues) => void;
}

function errorsOf(v: StartFormValues) {
  const title = v.title.trim();
  return {
    title: title === "" ? "タイトルを書いてください。" : title.length > 120 ? "タイトルは 120 文字までです。" : null,
    slug: isValidSlug(v.slug) ? null : "英小文字・数字・ハイフンで、先頭は英数字（40 文字まで）。例：new-data",
    body: v.body.trim() === "" ? "なぜここから始めるかを書いてください。" : null,
  };
}

export function StartForm({ configSources, submitting, onCancel, onSubmit }: StartFormProps) {
  const [values, setValues] = useState<StartFormValues>({ title: "", slug: "", body: "", configFrom: null });
  const [slugTouched, setSlugTouched] = useState(false);
  const [tried, setTried] = useState(false);
  const ids = { title: useId(), slug: useId(), body: useId(), config: useId() };
  const errors = errorsOf(values);
  const shown = (key: keyof typeof errors) => (tried ? errors[key] : null);
  const set = (patch: Partial<StartFormValues>) => setValues((v) => ({ ...v, ...patch }));

  const submit = () => {
    setTried(true);
    if (errors.title || errors.slug || errors.body || submitting) return;
    onSubmit({ ...values, title: values.title.trim() });
  };
  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!isCommitEnter(event)) return;
    event.preventDefault();
    submit();
  };

  return (
    <form className="create-form" onSubmit={(e) => e.preventDefault()} noValidate>
      <label className="field-label" htmlFor={ids.title}>
        タイトル
      </label>
      <input
        id={ids.title}
        className="pen-line"
        value={values.title}
        data-autofocus
        aria-invalid={Boolean(shown("title"))}
        placeholder="例：新しいデータで測り直す"
        onChange={(e) => setValues((v) => ({ ...v, title: e.target.value, slug: slugTouched ? v.slug : suggestSlug(e.target.value) }))}
        onKeyDown={onEnter}
      />
      {shown("title") ? <p className="field-error">{shown("title")}</p> : null}

      <label className="field-label" htmlFor={ids.slug}>
        フォルダ名 <span className="field-label__sub">nodes/（番号）-</span>
      </label>
      <input
        id={ids.slug}
        className="tool-input tool-input--mono"
        value={values.slug}
        aria-invalid={Boolean(shown("slug"))}
        placeholder="new-data"
        spellCheck={false}
        autoCapitalize="off"
        onChange={(e) => {
          setSlugTouched(true);
          set({ slug: e.target.value });
        }}
        onKeyDown={onEnter}
      />
      {shown("slug") ? <p className="field-error">{shown("slug")}</p> : null}

      <label className="field-label" htmlFor={ids.body}>
        なぜここから始めるか
      </label>
      <AutoTextarea
        id={ids.body}
        className="pen-input pen-input--boxed"
        value={values.body}
        minRows={3}
        aria-invalid={Boolean(shown("body"))}
        placeholder="例：新しいデータが届いた。いまの設定のまま測り直して、前のデータとの違いを見たい"
        onChange={(e) => set({ body: e.target.value })}
      />
      {shown("body") ? <p className="field-error">{shown("body")}</p> : null}

      {configSources.length > 0 ? (
        <ConfigSourceField id={ids.config} sources={configSources} value={values.configFrom} onChange={(configFrom) => set({ configFrom })} />
      ) : (
        <p className="create-form__note">推奨カテゴリの雛形で config.yaml を作ります。</p>
      )}
      <div className="modal__actions">
        <button type="button" className="btn btn--quiet" onClick={onCancel}>
          やめる
        </button>
        <button type="button" className="btn btn--primary" disabled={submitting} onClick={submit}>
          出発点を作る
        </button>
      </div>
    </form>
  );
}
