/**
 * 作成フォーム：種別（実験 / 疑問）、タイトル、スラッグ（タイトルから候補。手で直したら追従をやめる）、次の判断（必須）。
 * Enter での送信は、変換中の Enter を除いて明示的に扱う（フォームの暗黙の送信には頼らない）。
 */
import { useId, useState } from "react";
import type { KeyboardEvent } from "react";
import { isValidSlug, suggestSlug } from "../../lib/slug";
import type { ExperimentNode, NodeType, ParentSkipInput } from "../../lib/types";
import { AutoTextarea } from "../ui/AutoTextarea";
import { TRIGGER_LABELS } from "../ui/format";
import { isCommitEnter } from "../ui/keys";

export interface CreateFormValues {
  nodeType: NodeType;
  title: string;
  slug: string;
  rationale: string;
}

export interface CreateFormProps {
  parent: ExperimentNode | null;
  parentSkip: ParentSkipInput | null;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: CreateFormValues) => void;
}

interface Validation {
  title: string | null;
  slug: string | null;
  rationale: string | null;
}

function validate(v: CreateFormValues): Validation {
  const title = v.title.trim();
  return {
    title: title === "" ? "タイトルを書いてください。" : title.length > 120 ? "タイトルは 120 文字までです。" : null,
    slug: isValidSlug(v.slug) ? null : "英小文字・数字・ハイフンで、先頭は英数字（40 文字まで）。例：temp-low",
    rationale: v.rationale.trim() === "" ? "なぜこのノードを作るのかを書いてください。" : null,
  };
}

interface KindChoiceProps {
  value: NodeType;
  onChange: (kind: NodeType) => void;
}

function KindChoice({ value, onChange }: KindChoiceProps) {
  return (
    <fieldset className="kind-choice">
      <legend className="field-label">種別</legend>
      {(["experiment", "question"] as const).map((kind) => (
        <label key={kind} className={`kind-choice__item ${value === kind ? "is-checked" : ""}`}>
          <input type="radio" name="node-kind" checked={value === kind} onChange={() => onChange(kind)} />
          {kind === "experiment" ? "実験" : "疑問（確かめていないこと）"}
        </label>
      ))}
    </fieldset>
  );
}

interface ErrorTextProps {
  message: string | null;
}

function ErrorText({ message }: ErrorTextProps) {
  return message ? <p className="field-error">{message}</p> : null;
}

function useCreateFormState() {
  const [values, setValues] = useState<CreateFormValues>({ nodeType: "experiment", title: "", slug: "", rationale: "" });
  const [slugTouched, setSlugTouched] = useState(false);
  const set = (patch: Partial<CreateFormValues>) => setValues((v) => ({ ...v, ...patch }));
  const setTitle = (title: string) =>
    setValues((v) => ({ ...v, title, slug: slugTouched ? v.slug : suggestSlug(title) }));
  const setSlug = (slug: string) => {
    setSlugTouched(true);
    set({ slug });
  };
  return { values, slugTouched, set, setTitle, setSlug };
}

export function CreateForm({ parent, parentSkip, submitting, onCancel, onSubmit }: CreateFormProps) {
  const { values, slugTouched, set, setTitle, setSlug } = useCreateFormState();
  const [tried, setTried] = useState(false);
  const ids = { title: useId(), slug: useId(), rationale: useId() };
  const errors = validate(values);
  const shown = (key: keyof Validation) => (tried ? errors[key] : null);
  const slugHint = !slugTouched && values.title !== "" && values.slug === "";

  const submit = () => {
    setTried(true);
    if (errors.title || errors.slug || errors.rationale || submitting) return;
    onSubmit({ ...values, title: values.title.trim() });
  };
  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!isCommitEnter(event)) return;
    event.preventDefault();
    submit();
  };

  return (
    <form className="create-form" onSubmit={(e) => e.preventDefault()} noValidate>
      {parentSkip && parent ? (
        <p className="create-form__skip">
          {parent.id} の考察はスキップとして記録されます（再通知：{TRIGGER_LABELS[parentSkip.triggerType]}）。
        </p>
      ) : null}
      <KindChoice value={values.nodeType} onChange={(nodeType) => set({ nodeType })} />

      <label className="field-label" htmlFor={ids.title}>
        タイトル
      </label>
      <input
        id={ids.title}
        className="pen-line"
        value={values.title}
        data-autofocus
        aria-invalid={Boolean(shown("title"))}
        placeholder="例：temperatureを下げる"
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={onEnter}
      />
      <ErrorText message={shown("title")} />

      <label className="field-label" htmlFor={ids.slug}>
        フォルダ名 <span className="field-label__sub">nodes/（番号）-</span>
      </label>
      <input
        id={ids.slug}
        className="tool-input tool-input--mono"
        value={values.slug}
        aria-invalid={Boolean(shown("slug"))}
        placeholder="temp-low"
        spellCheck={false}
        autoCapitalize="off"
        onChange={(e) => setSlug(e.target.value)}
        onKeyDown={onEnter}
      />
      <ErrorText message={shown("slug")} />
      {!shown("slug") && slugHint ? <p className="field-help">日本語だけのタイトルからは作れないので、英小文字で付けてください。</p> : null}

      <label className="field-label" htmlFor={ids.rationale}>
        {parent ? `次の判断（${parent.id} の結果を見て、なぜこれをやるか）` : "なぜここから始めるか"}
      </label>
      <AutoTextarea
        id={ids.rationale}
        className="pen-input pen-input--boxed"
        value={values.rationale}
        minRows={2}
        aria-invalid={Boolean(shown("rationale"))}
        placeholder="例：seed間のばらつきがサンプリング由来か確かめたい"
        onChange={(e) => set({ rationale: e.target.value })}
      />
      <ErrorText message={shown("rationale")} />

      <p className="create-form__note">
        {values.nodeType === "question"
          ? "疑問ノードは葉になります（下に子ノードは作れません）。config.yaml は作りません。"
          : parent
            ? `${parent.id} の config.yaml をコピーします。変えたいキーだけ、作ったあとに書き換えてください。`
            : "推奨カテゴリの雛形で config.yaml を作ります。"}
      </p>
      <div className="modal__actions">
        <button type="button" className="btn btn--quiet" onClick={onCancel}>
          やめる
        </button>
        <button type="button" className="btn btn--primary" disabled={submitting} onClick={submit}>
          {parent ? "子ノードを作る" : "最初のノードを作る"}
        </button>
      </div>
    </form>
  );
}
