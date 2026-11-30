/**
 * issue の作成フォーム（docs/architecture.md 6.6）。軽く：タイトル（必須）と内容（任意・複数行）だけ。
 * フォルダ名は自動（suggestSlug(title)、作れなければ issue）。Enter では作らず、「issue を書く」ボタンで作る。
 */
import { useId, useState } from "react";
import { isValidSlug, suggestSlug } from "../../lib/slug";
import type { ExperimentNode } from "../../lib/types";
import { AutoTextarea } from "../ui/AutoTextarea";

export interface IssueFormValues {
  title: string;
  slug: string;
  body: string;
}

export interface IssueFormProps {
  /** 思いついた実験。null ならどの実験にも属さない issue。 */
  parent: ExperimentNode | null;
  submitting: boolean;
  onCancel: () => void;
  onSubmit: (values: IssueFormValues) => void;
}

/** タイトルからフォルダ名を作る。作れなければ issue。 */
export function issueSlug(title: string): string {
  const slug = suggestSlug(title);
  return isValidSlug(slug) ? slug : "issue";
}

export function IssueForm({ parent, submitting, onCancel, onSubmit }: IssueFormProps) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tried, setTried] = useState(false);
  const ids = { title: useId(), body: useId() };
  const titleError = title.trim() === "" ? "タイトルを書いてください。" : title.trim().length > 120 ? "タイトルは 120 文字までです。" : null;

  const submit = () => {
    setTried(true);
    if (titleError || submitting) return;
    onSubmit({ title: title.trim(), slug: issueSlug(title), body });
  };

  return (
    <form className="create-form issue-form" onSubmit={(e) => e.preventDefault()} noValidate>
      <p className="create-form__note issue-form__lead">
        {parent
          ? `${parent.id}「${parent.meta.title}」の途中で思いついたことを書き留めます。いまのカードは開いたままです。`
          : "どの実験にも属さない、先の話を書き留めます。"}
        実験を作るのはあとで、この issue から。
      </p>
      <label className="field-label" htmlFor={ids.title}>
        タイトル
      </label>
      <input
        id={ids.title}
        className="pen-line"
        value={title}
        data-autofocus
        aria-invalid={tried && Boolean(titleError)}
        placeholder="例：few-shotも試したい"
        onChange={(e) => setTitle(e.target.value)}
      />
      {tried && titleError ? <p className="field-error">{titleError}</p> : null}
      <label className="field-label" htmlFor={ids.body}>
        内容（任意）
      </label>
      <AutoTextarea
        id={ids.body}
        className="pen-input pen-input--boxed"
        value={body}
        minRows={3}
        placeholder="やりたいこと・疑問。なぜそう思ったか。"
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="modal__actions">
        <button type="button" className="btn btn--quiet" onClick={onCancel}>
          やめる
        </button>
        <button type="button" className="btn btn--primary" disabled={submitting} onClick={submit}>
          issue を書く
        </button>
      </div>
    </form>
  );
}
