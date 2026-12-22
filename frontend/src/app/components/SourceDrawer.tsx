import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, X } from "lucide-react";

type DrawerSource = {
  id: string;
  title: string;
  type: "pdf" | "database" | "doc";
  excerpt: string;
  page?: number;
  confidence: number;
  documentId?: string;
  filename?: string;
  sensitivity?: "public" | "internal" | "confidential" | "secret";
};

const FOCUSABLE = "button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])";

export function SourceDrawer({
  source,
  labels,
  icon,
  matchColor,
  sensitivityBadge,
  note,
  onClose,
  onOpenDoc,
  onViewInApp,
  renderNote,
}: {
  source: DrawerSource;
  labels: {
    close: string;
    page: (n: number) => string;
    matchBar: string;
    matchHint: string;
    excerpt: string;
    openFull: string;
    copy: string;
    copied: string;
    summaryHeading: string;
    summaryLoading: string;
    summaryError: string;
  };
  icon: ReactNode;
  matchColor: (value: number) => string;
  sensitivityBadge?: { label: string; color: string; bg: string } | null;
  note: { kind: "loading" | "ready" | "error"; text?: string };
  onClose: () => void;
  onOpenDoc?: (title: string) => void;
  onViewInApp?: (doc: { document_id: string; source: string; openAtPage?: number }) => void;
  renderNote: (text: string) => ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  // The parent passes a new function on every render. Reading it from a ref keeps
  // the focus handling below tied to opening and closing only.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const nodes = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => !el.hasAttribute("disabled") && el.tabIndex !== -1
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previouslyFocused?.focus();
    };
  }, [source.id]);

  const copyExcerpt = () => {
    navigator.clipboard.writeText(source.excerpt || "").then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-end ui-dialog-backdrop"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="source-drawer-title"
        className="source-drawer-panel w-[480px] h-full flex flex-col overflow-hidden animate-slide-in"
        style={{
          background: "var(--card)",
          borderLeft: "1px solid var(--border)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-6 py-4 shrink-0"
          style={{ borderBottom: "1px solid var(--border)" }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-7 h-7 flex items-center justify-center shrink-0"
              style={{ background: "rgba(59,130,246,0.12)", border: "1px solid rgba(59,130,246,0.2)", borderRadius: "var(--radius-control)" }}
            >
              {icon}
            </div>
            <div className="min-w-0">
              <p id="source-drawer-title" className="text-[13px] font-medium truncate max-w-[300px]" style={{ color: "var(--foreground)" }}>
                {source.title}
              </p>
              <p className="text-[11px] flex items-center gap-1.5" style={{ color: "var(--muted-foreground)" }}>
                {source.page ? labels.page(source.page) : ""}
                {sensitivityBadge && (
                  <span
                    className="text-[9px] font-medium px-1.5 py-0.5"
                    style={{ color: sensitivityBadge.color, background: sensitivityBadge.bg, borderRadius: "var(--radius-control)" }}
                  >
                    {sensitivityBadge.label}
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={labels.close}
            className="ui-icon-btn w-7 h-7"
          >
            <X size={14} />
          </button>
        </div>

        <div className="px-6 py-3 shrink-0" style={{ borderBottom: "1px solid var(--border)" }}>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px]" style={{ color: "var(--muted-foreground)" }} title={labels.matchHint}>{labels.matchBar}</span>
            <span className="text-[11px] font-medium" style={{ color: matchColor(source.confidence) }}>
              {source.confidence}%
            </span>
          </div>
          <div className="h-1" style={{ background: "rgba(255,255,255,0.06)", borderRadius: "var(--radius-control)" }}>
            <div
              className="h-1 origin-left"
              style={{
                width: "100%",
                transform: `scaleX(${Math.max(0, Math.min(100, source.confidence)) / 100})`,
                background: matchColor(source.confidence),
                borderRadius: "var(--radius-control)",
              }}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin px-6 py-5">
          <p className="text-[11px] font-medium uppercase tracking-widest mb-3" style={{ color: "var(--muted-foreground)" }}>
            {labels.excerpt}
          </p>
          <div
            className="selectable-text p-4 text-sm leading-relaxed"
            style={{
              background: "rgba(255,255,255,0.03)",
              border: "1px solid var(--border)",
              color: "var(--text-secondary)",
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: "12.5px",
              lineHeight: "1.75",
              borderRadius: "var(--radius-card)",
            }}
          >
            {source.excerpt}
          </div>

          <div className="mt-6 flex gap-2">
            <button
              type="button"
              onClick={() => {
                if (source.documentId && onViewInApp) {
                  onViewInApp({ document_id: source.documentId, source: source.filename || source.title, openAtPage: source.page });
                  onClose();
                } else {
                  onOpenDoc?.(source.title);
                  onClose();
                }
              }}
              className="ui-chip flex-1 py-2.5 text-xs font-medium"
              style={{
                background: "rgba(59,130,246,0.12)",
                border: "1px solid rgba(59,130,246,0.2)",
                color: "var(--foreground)",
                borderRadius: "var(--radius-control)",
              }}
            >
              {labels.openFull}
            </button>
            <button
              type="button"
              onClick={copyExcerpt}
              className="ui-chip px-4 py-2.5 text-xs font-medium flex items-center gap-1.5"
              style={{
                background: copied ? "rgba(16,185,129,0.12)" : "rgba(255,255,255,0.04)",
                border: `1px solid ${copied ? "rgba(16,185,129,0.25)" : "var(--border)"}`,
                color: copied ? "#10b981" : "var(--muted-foreground)",
                borderRadius: "var(--radius-control)",
              }}
            >
              {copied ? <><Check size={11} />{labels.copied}</> : <><Copy size={11} />{labels.copy}</>}
            </button>
          </div>

          <div className="mt-6">
            <p className="text-[11px] font-medium uppercase tracking-widest mb-3" style={{ color: "var(--muted-foreground)" }}>
              {labels.summaryHeading}
            </p>
            <div
              className="p-4 text-sm leading-relaxed"
              style={{
                background: "rgba(245,197,66,0.05)",
                border: "1px solid rgba(245,197,66,0.15)",
                color: "#e8dcc0",
                borderRadius: "var(--radius-card)",
              }}
            >
              {note.kind === "loading" ? (
                <span className="flex items-center gap-2 text-[12.5px]" style={{ color: "var(--muted-foreground)" }}>
                  {labels.summaryLoading}
                </span>
              ) : note.kind === "error" ? (
                <span className="text-[12.5px]" style={{ color: "var(--muted-foreground)" }}>{labels.summaryError}</span>
              ) : (
                <div className="selectable-text text-[12.5px]">{renderNote(note.text || "")}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
