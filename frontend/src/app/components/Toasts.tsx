import { AlertCircle, CheckCircle, Loader, X } from "lucide-react";
import { type Lang, UI_STRINGS } from "../uiStrings";
import { type Toast } from "../types";

export function ToastContainer({ toasts, onDismiss, uiLang }: { toasts: Toast[]; onDismiss: (id: string) => void; uiLang: Lang }) {
  const S = UI_STRINGS[uiLang];
  return (
    <div className="fixed bottom-6 right-6 z-[100] flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="animate-toast-in flex items-center gap-2.5 px-4 py-3 pointer-events-auto"
          style={{
            background: "var(--card)",
            border: `1px solid ${t.type === "success" ? "rgba(16,185,129,0.35)" : t.type === "error" ? "rgba(239,68,68,0.35)" : "rgba(59,130,246,0.35)"}`,
            borderRadius: "var(--radius-card)",
          }}
        >
          {t.type === "success"
            ? <CheckCircle size={14} style={{ color: "#10b981", flexShrink: 0 }} />
            : t.type === "error"
            ? <AlertCircle size={14} style={{ color: "#ef4444", flexShrink: 0 }} />
            : <Loader size={14} className="animate-spin shrink-0" style={{ color: "var(--primary)" }} />}
          <span className="text-[12px] font-medium" style={{ color: "var(--foreground)" }}>
            {t.msg}
          </span>
          <button type="button" onClick={() => onDismiss(t.id)} aria-label={S.closePanel} className="ui-icon-btn ml-2 shrink-0 w-6 h-6">
            <X size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}
