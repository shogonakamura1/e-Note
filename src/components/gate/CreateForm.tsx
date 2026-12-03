/**
 * 実験の作成フォーム（docs/architecture.md 6.6）：タイトル、スラッグ（タイトルから候補。手で直したら追従をやめる）、
 * 次の判断（必須）。issue から作るときは issue のタイトルと内容を上に見せ、「考察済みになったら #issue を閉じる」
 * （closes。既定で入れる）を置く。新しい木は出発点から始めるので、ここで親なしの実験は作らない（StartForm）。
 * Enter での送信は、変換中の Enter を除いて明示的に扱う。
 */
import { useId, useState } from "react";
import type { KeyboardEvent } from "react";
import { isValidSlug, suggestSlug } from "../../lib/slug";
import type { ExperimentNode, ParentSkipInput } from "../../lib/types";
import { AutoTextarea } from "../ui/AutoTextarea";
import { TRIGGER_LABELS } from "../ui/format";
import { isCommitEnter } from "../ui/keys";

export interface CreateFormValues {
  title: string;
  slug: string;
  rationale: string;
  closes: boolean;
}

export interface CreateFormProps {
  /** 親（実験か issue）。null ならルート。 */
  parent: ExperimentNode | null;
  /** ゲートを持つノード（config のコピー元でもある）。 */
  carrier: ExperimentNode | null;
  parentSkip: ParentSkipInput | null;
  submitting: boolean;
  /** 親なしで作るときのボタンの名前（API の後方互換。画面からは使わない）。 */
  rootLabel?: string;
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
    rationale: v.rationale.trim() === "" ? "なぜこの実験をするのかを書いてください。" : null,
  };
}

interface ErrorTextProps {
  message: string | null;
}

function ErrorText({ message }: ErrorTextProps) {
  return message ? <p className="field-error">{message}</p> : null;
}

interface IssueQuoteProps {
  issue: ExperimentNode;
}

/** issue から作るとき、その issue のタイトルと内容を見せる。 */
function IssueQuote({ issue }: IssueQuoteProps) {
  return (
    <div className="issue-quote">
      <p className="issue-quote__head">
        <span className="issue-quote__id">#{issue.id}</span> {issue.meta.title}
      </p>
      {issue.sections.question.trim() ? <p className="issue-quote__body">{issue.sections.question}</p> : null}
    </div>
  );
}

function useCreateFormState(fromIssue: boolean) {
  const [values, setValues] = useState<CreateFormValues>({ title: "", slug: "", rationale: "", closes: fromIssue });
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

function rationaleLabel(parent: ExperimentNode | null): string {
  if (!parent) return "なぜここから始めるか";
  if (parent.meta.type === "start") return "最初の判断（何を確かめるか）";
  if (parent.meta.type === "issue") return `次の判断（#${parent.id} をどう確かめるか）`;
  return `次の判断（${parent.id} の結果を見て、なぜこれをやるか）`;
}

/** config.yaml をどこからコピーするか（出発点の下なら出発点、ほかはゲートを持つノード）。 */
function configNote(parent: ExperimentNode | null, carrier: ExperimentNode | null): string {
  if (parent?.meta.type === "start") return `出発点 ${parent.id} の config.yaml をコピーします。`;
  return carrier ? `${carrier.id} の config.yaml をコピーします。` : "推奨カテゴリの雛形で config.yaml を作ります。";
}

export function CreateForm({
  parent,
  carrier,
  parentSkip,
  submitting,
  rootLabel = "最初のノードを作る",
  onCancel,
  onSubmit,
}: CreateFormProps) {
  const fromIssue = parent?.meta.type === "issue";
  const { values, slugTouched, set, setTitle, setSlug } = useCreateFormState(fromIssue);
  const [tried, setTried] = useState(false);
  const ids = { title: useId(), slug: useId(), rationale: useId(), closes: useId() };
  const errors = validate(values);
  const shown = (key: keyof Validation) => (tried ? errors[key] : null);
  const slugHint = !slugTouched && values.title !== "" && values.slug === "";

  const submit = () => {
    setTried(true);
    if (errors.title || errors.slug || errors.rationale || submitting) return;
    onSubmit({ ...values, title: values.title.trim(), closes: fromIssue && values.closes });
  };
  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!isCommitEnter(event)) return;
    event.preventDefault();
    submit();
  };

  return (
    <form className="create-form" onSubmit={(e) => e.preventDefault()} noValidate>
      {parentSkip && carrier ? (
        <p className="create-form__skip">
          {carrier.id} の考察はスキップとして記録されます（再通知：{TRIGGER_LABELS[parentSkip.triggerType]}）。
        </p>
      ) : null}
      {fromIssue && parent ? <IssueQuote issue={parent} /> : null}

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
      {!shown("slug") && slugHint ? <p className="field-help">英小文字で付けてください。</p> : null}

      <label className="field-label" htmlFor={ids.rationale}>
        {rationaleLabel(parent)}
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

      {fromIssue && parent ? (
        <label className="check-line" htmlFor={ids.closes}>
          <input id={ids.closes} type="checkbox" checked={values.closes} onChange={(e) => set({ closes: e.target.checked })} />
          この実験が考察済みになったら #{parent.id} を閉じる
        </label>
      ) : null}

      <p className="create-form__note">{configNote(parent, carrier)}</p>
      <div className="modal__actions">
        <button type="button" className="btn btn--quiet" onClick={onCancel}>
          やめる
        </button>
        <button type="button" className="btn btn--primary" disabled={submitting} onClick={submit}>
          {parent ? "実験を作る" : rootLabel}
        </button>
      </div>
    </form>
  );
}
