import { type Lang, UI_STRINGS } from "../uiStrings";
import { MarkdownRenderer, SourceIcon, matchColor } from "./Markdown";
import { type Source } from "../types";
import { SourceDrawer } from "./SourceDrawer";
import { useEffect, useState } from "react";

export const _SOURCE_SENSITIVITY_BADGE: Record<string, { label: string; color: string; bg: string }> = {
  public: { label: "Public", color: "#86efac", bg: "rgba(34,197,94,0.12)" },
  confidential: { label: "Confidential", color: "#fcd34d", bg: "rgba(245,158,11,0.15)" },
  secret: { label: "Secret", color: "#f87171", bg: "rgba(239,68,68,0.15)" },
};

export function SourcePanel({ source, uiLang = "vi", onClose, onOpenDoc, onViewInApp }: { source: Source; uiLang?: Lang; onClose: () => void; onOpenDoc?: (title: string) => void; onViewInApp?: (doc: { document_id: string; source: string; openAtPage?: number }) => void }) {
  const [note, setNote] = useState<{ kind: "loading" | "ready" | "error"; text?: string }>({ kind: "loading" });
  useEffect(() => {
    if (!source.documentId) { setNote({ kind: "error" }); return; }
    let cancelled = false;
    setNote({ kind: "loading" });
    fetch("/chat/source-summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ document_id: source.documentId, lang: uiLang }),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((data: { summary?: string }) => {
        if (!cancelled) setNote(data.summary ? { kind: "ready", text: data.summary } : { kind: "error" });
      })
      .catch(() => { if (!cancelled) setNote({ kind: "error" }); });
    return () => { cancelled = true; };
  }, [source.documentId, uiLang]);
  const S = UI_STRINGS[uiLang];
  const NS = { heading: S.summaryHeading, loading: S.summaryLoading, error: S.summaryError };
  const badge = source.sensitivity && source.sensitivity !== "internal" && _SOURCE_SENSITIVITY_BADGE[source.sensitivity]
    ? {
        ..._SOURCE_SENSITIVITY_BADGE[source.sensitivity],
        label: source.sensitivity === "public" ? S.sensitivityPublic : source.sensitivity === "confidential" ? S.sensitivityConfidential : S.sensitivitySecret,
      }
    : source.sensitivity === "internal"
      ? { label: S.sensitivityInternal, color: "#93c5fd", bg: "rgba(59,130,246,0.12)" }
      : null;
  return (
    <SourceDrawer
      source={source}
      labels={{
        close: S.closePanel,
        page: S.pageLabel,
        matchBar: S.sourceMatchBar,
        matchHint: S.sourceMatchHint,
        excerpt: S.retrievedExcerpt,
        openFull: S.openFullDocument,
        copy: S.copyExcerpt,
        copied: S.copiedExcerpt,
        summaryHeading: NS.heading,
        summaryLoading: NS.loading,
        summaryError: NS.error,
      }}
      icon={<SourceIcon type={source.type} />}
      matchColor={matchColor}
      sensitivityBadge={badge}
      note={note}
      onClose={onClose}
      onOpenDoc={onOpenDoc}
      onViewInApp={onViewInApp}
      renderNote={(content) => <MarkdownRenderer content={content} onSourceClick={() => {}} />}
    />
  );
}
