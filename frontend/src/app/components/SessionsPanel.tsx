import { useCallback, useEffect, useState } from "react";
import { Monitor, X } from "lucide-react";
import { formatLastActivity } from "../authSession";

type SessionRow = {
  id: string;
  created_at: number;
  last_activity: number;
  user_agent: string;
  client_label: string;
  current: boolean;
};

type Labels = {
  sessionsTitle: string;
  sessionsLastActivity: string;
  sessionsCurrent: string;
  sessionsEnd: string;
  sessionsEndOthers: string;
  sessionsEndAll: string;
  sessionsEmpty: string;
  sessionsLoading: string;
  sessionsFailed: string;
  closePanel: string;
};

export function SessionsPanel({
  labels,
  locale,
  onClose,
  onSignedOut,
}: {
  labels: Labels;
  locale: string;
  onClose: () => void;
  onSignedOut: () => void;
}) {
  const [rows, setRows] = useState<SessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/auth/sessions");
      if (!res.ok) {
        setError(labels.sessionsFailed);
        setRows([]);
        return;
      }
      const data = await res.json();
      setRows(Array.isArray(data) ? data : []);
    } catch {
      setError(labels.sessionsFailed);
    } finally {
      setLoading(false);
    }
  }, [labels.sessionsFailed]);

  useEffect(() => { load(); }, [load]);

  const endOne = async (id: string, current: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/auth/sessions/${id}`, { method: "DELETE" });
      if (!res.ok) {
        setError(labels.sessionsFailed);
        return;
      }
      if (current) {
        onSignedOut();
        return;
      }
      await load();
    } finally {
      setBusy(false);
    }
  };

  const endOthers = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/auth/sessions/end-others", { method: "POST" });
      if (!res.ok) setError(labels.sessionsFailed);
      else await load();
    } finally {
      setBusy(false);
    }
  };

  const endAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/auth/sessions/end-all", { method: "POST" });
      if (!res.ok) {
        setError(labels.sessionsFailed);
        return;
      }
      onSignedOut();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center ui-dialog-backdrop" onClick={onClose}>
      <div
        className="flex flex-col"
        style={{ width: 440, maxWidth: "92vw", maxHeight: "80vh", background: "var(--card)", border: "1px solid var(--border)", borderRadius: "var(--radius-card)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: "1px solid var(--border)" }}>
          <div className="flex items-center gap-2">
            <Monitor size={15} style={{ color: "var(--primary)" }} />
            <h2 className="text-[13px] font-semibold" style={{ color: "var(--foreground)" }}>{labels.sessionsTitle}</h2>
          </div>
          <button type="button" className="ui-icon-btn w-7 h-7" onClick={onClose} aria-label={labels.closePanel} title={labels.closePanel}>
            <X size={14} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto scrollbar-thin px-5 py-4 flex flex-col gap-2">
          {loading ? (
            <p className="text-[12px]" style={{ color: "var(--muted-foreground)" }}>{labels.sessionsLoading}</p>
          ) : rows.length === 0 ? (
            <p className="text-[12px]" style={{ color: "var(--muted-foreground)" }}>{labels.sessionsEmpty}</p>
          ) : rows.map((row) => (
            <div key={row.id} className="flex items-start justify-between gap-3 px-3 py-2" style={{ background: "rgba(255,255,255,0.03)", borderRadius: "var(--radius-control)" }}>
              <div className="min-w-0">
                <p className="text-[12px] font-medium truncate" style={{ color: "var(--foreground)" }}>
                  {row.client_label}
                  {row.current ? ` · ${labels.sessionsCurrent}` : ""}
                </p>
                <p className="text-[11px] mt-0.5" style={{ color: "var(--muted-foreground)" }}>
                  {labels.sessionsLastActivity}: {formatLastActivity(row.last_activity, locale)}
                </p>
              </div>
              <button
                type="button"
                className="text-[11px] shrink-0"
                style={{ color: "#f87171" }}
                disabled={busy}
                onClick={() => endOne(row.id, row.current)}
              >
                {labels.sessionsEnd}
              </button>
            </div>
          ))}
          {error && <p className="text-[12px]" style={{ color: "#f87171" }}>{error}</p>}
        </div>
        <div className="px-5 py-3 flex flex-wrap gap-2" style={{ borderTop: "1px solid var(--border)" }}>
          <button type="button" className="px-3 py-1.5 text-[12px]" style={{ background: "rgba(255,255,255,0.06)", color: "var(--text-secondary)", borderRadius: "var(--radius-control)" }} disabled={busy} onClick={endOthers}>
            {labels.sessionsEndOthers}
          </button>
          <button type="button" className="px-3 py-1.5 text-[12px]" style={{ background: "rgba(239,68,68,0.16)", color: "#fecaca", borderRadius: "var(--radius-control)" }} disabled={busy} onClick={endAll}>
            {labels.sessionsEndAll}
          </button>
        </div>
      </div>
    </div>
  );
}
