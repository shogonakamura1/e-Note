/** figures/ のサムネイル。押すと拡大。画像はバックエンドから data URL で受け取る。 */
import { useEffect, useState } from "react";
import { api } from "../../../lib/api";
import { reportError } from "../../../state/toastStore";
import { Modal } from "../../ui/Modal";

export interface FiguresProps {
  nodeId: string;
  figures: readonly string[];
}

function useFigureUrls(nodeId: string, figures: readonly string[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = figures.join("\n");
  useEffect(() => {
    let cancelled = false;
    const names = key === "" ? [] : key.split("\n");
    // 1 枚読めなくても、ほかの図は出す
    void Promise.allSettled(names.map(async (name) => [name, await api.readFigure(nodeId, name)] as const)).then(
      (results) => {
        if (cancelled) return;
        const loaded = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
        setUrls(Object.fromEntries(loaded));
        const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
        if (failed) reportError(failed.reason);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [nodeId, key]);
  return urls;
}

export function Figures({ nodeId, figures }: FiguresProps) {
  const urls = useFigureUrls(nodeId, figures);
  const [zoomed, setZoomed] = useState<string | null>(null);
  if (figures.length === 0) return null;
  return (
    <>
      <ul className="figures">
        {figures.map((name) => (
          <li key={name} className="figures__item">
            <button type="button" className="figures__button" onClick={() => setZoomed(name)} aria-label={`${name} を拡大`}>
              {urls[name] ? <img src={urls[name]} alt="" width={168} height={112} /> : <span className="figures__loading" />}
            </button>
            <span className="figures__name">{name}</span>
          </li>
        ))}
      </ul>
      {zoomed ? (
        <Modal title={zoomed} onClose={() => setZoomed(null)} size="lg">
          {urls[zoomed] ? <img className="figures__zoomed" src={urls[zoomed]} alt={zoomed} /> : null}
        </Modal>
      ) : null}
    </>
  );
}
