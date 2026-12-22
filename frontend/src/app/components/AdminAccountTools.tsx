import { useRef, useState } from "react";
import { downloadTextFile } from "../authSession";

type PreviewRow = {
  line: number;
  email: string;
  role: string;
  department: string | null;
  errors: string[];
  ok: boolean;
};

type Preview = {
  ok: boolean;
  rows: PreviewRow[];
  errors: string[];
};

type CreatedUser = {
  email: string;
  temporary_password: string;
  role: string;
  department?: string | null;
};

type Labels = {
  csvImportTitle: string;
  csvImportHint: string;
  csvChooseFile: string;
  csvPreview: string;
  csvConfirm: string;
  csvLine: string;
  csvOk: string;
  csvNoFile: string;
  csvPreviewFailed: string;
  csvConfirmFailed: string;
  csvCreated: string;
  csvTempPassword: string;
  csvDownloadPasswords: string;
  csvHeaderEmail: string;
  csvHeaderRole: string;
  csvHeaderDepartment: string;
  csvHeaderErrors: string;
  csvFileErrors: string;
  csvExportUsers: string;
  csvExportFailed: string;
  csvErrEmailRequired: string;
  csvErrEmailInvalid: string;
  csvErrEmailExists: string;
  csvErrEmailDuplicated: string;
  csvErrRole: string;
  csvErrDepartment: string;
  csvErrHeadValue: string;
  csvErrHeadNeedsDepartment: string;
  csvErrExpires: string;
  csvErrNoHeader: string;
  csvErrMissingColumns: string;
  csvErrNoRows: string;
  csvErrTooLarge: string;
  csvErrTooManyRows: string;
  cancelBtn: string;
  closePanel: string;
};

const CSV_ERROR_KEYS: Record<string, keyof Labels> = {
  email_required: "csvErrEmailRequired",
  email_invalid: "csvErrEmailInvalid",
  email_exists: "csvErrEmailExists",
  email_duplicated: "csvErrEmailDuplicated",
  role_invalid: "csvErrRole",
  department_unknown: "csvErrDepartment",
  bool_invalid: "csvErrHeadValue",
  head_needs_department: "csvErrHeadNeedsDepartment",
  expires_invalid: "csvErrExpires",
  no_header: "csvErrNoHeader",
  missing_columns: "csvErrMissingColumns",
  no_rows: "csvErrNoRows",
  csv_too_large: "csvErrTooLarge",
  csv_too_many_rows: "csvErrTooManyRows",
};

/** Server error codes such as "missing_columns:role" in the selected language. */
export function csvErrorText(code: string, labels: Labels): string {
  const [name, extra] = code.split(":");
  const key = CSV_ERROR_KEYS[name];
  if (!key) return code;
  return extra ? `${labels[key]}: ${extra}` : labels[key];
}

export function AdminAccountTools({ labels }: { labels: Labels }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [created, setCreated] = useState<CreatedUser[] | null>(null);
  const [csvBody, setCsvBody] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const exportUsers = async () => {
    setError("");
    try {
      const res = await fetch("/auth/users/export");
      if (!res.ok) {
        setError(labels.csvExportFailed);
        return;
      }
      const body = await res.text();
      downloadTextFile("users.csv", body);
    } catch {
      setError(labels.csvExportFailed);
    }
  };

  const runPreview = async (nextFile: File) => {
    setBusy(true);
    setError("");
    setCreated(null);
    setCsvBody("");
    try {
      const form = new FormData();
      form.append("file", nextFile);
      const res = await fetch("/auth/users/import/preview", { method: "POST", body: form });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setPreview(null);
        setError(typeof data?.detail === "string" ? csvErrorText(data.detail, labels) : labels.csvPreviewFailed);
        return;
      }
      setPreview(data);
    } catch {
      setError(labels.csvPreviewFailed);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/auth/users/import/confirm", { method: "POST", body: form });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (data?.detail && typeof data.detail === "object" && Array.isArray(data.detail.rows)) {
          setPreview(data.detail);
        }
        setError(labels.csvConfirmFailed);
        return;
      }
      setCreated(Array.isArray(data?.created) ? data.created : []);
      setCsvBody(typeof data?.csv === "string" ? data.csv : "");
      setPreview(null);
    } catch {
      setError(labels.csvConfirmFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 pt-2" style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
      <p className="text-[12px] font-medium" style={{ color: "var(--foreground)" }}>{labels.csvImportTitle}</p>
      <p className="text-[11px] leading-relaxed" style={{ color: "var(--muted-foreground)" }}>{labels.csvImportHint}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="px-3 py-1.5 text-[11px]" style={{ background: "rgba(255,255,255,0.06)", color: "var(--text-secondary)", borderRadius: "var(--radius-control)" }} onClick={exportUsers}>
          {labels.csvExportUsers}
        </button>
        <button type="button" className="px-3 py-1.5 text-[11px]" style={{ background: "rgba(255,255,255,0.06)", color: "var(--text-secondary)", borderRadius: "var(--radius-control)" }} onClick={() => fileRef.current?.click()}>
          {labels.csvChooseFile}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const next = e.target.files?.[0] || null;
            setFile(next);
            setPreview(null);
            setCreated(null);
            if (next) runPreview(next);
            e.target.value = "";
          }}
        />
      </div>
      {file && <p className="text-[11px]" style={{ color: "var(--text-secondary)" }}>{file.name}</p>}
      {!file && !preview && <p className="text-[11px]" style={{ color: "var(--muted-foreground)" }}>{labels.csvNoFile}</p>}
      {preview && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px]" style={{ color: "var(--text-secondary)" }}>{labels.csvPreview}</p>
          {preview.errors?.length > 0 && (
            <p className="text-[11px]" style={{ color: "#f87171" }}>{labels.csvFileErrors}: {preview.errors.map((code) => csvErrorText(code, labels)).join("; ")}</p>
          )}
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-[10px]" style={{ color: "var(--text-secondary)" }}>
              <thead>
                <tr>
                  <th className="text-left py-1 pr-2">{labels.csvLine}</th>
                  <th className="text-left py-1 pr-2">{labels.csvHeaderEmail}</th>
                  <th className="text-left py-1 pr-2">{labels.csvHeaderRole}</th>
                  <th className="text-left py-1 pr-2">{labels.csvHeaderDepartment}</th>
                  <th className="text-left py-1">{labels.csvHeaderErrors}</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row) => (
                  <tr key={row.line}>
                    <td className="py-1 pr-2">{row.line}</td>
                    <td className="py-1 pr-2">{row.email}</td>
                    <td className="py-1 pr-2">{row.role}</td>
                    <td className="py-1 pr-2">{row.department || ""}</td>
                    <td className="py-1" style={{ color: row.ok ? "#86efac" : "#f87171" }}>{row.ok ? labels.csvOk : row.errors.map((code) => csvErrorText(code, labels)).join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            className="btn-accent py-1.5 text-[12px] font-semibold"
            disabled={!preview.ok || busy}
            onClick={confirm}
          >
            {labels.csvConfirm}
          </button>
        </div>
      )}
      {created && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[11px]" style={{ color: "var(--foreground)" }}>{labels.csvCreated}</p>
          {created.map((user) => (
            <p key={user.email} className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
              {user.email}: {labels.csvTempPassword} {user.temporary_password}
            </p>
          ))}
          {csvBody && (
            <button
              type="button"
              className="px-3 py-1.5 text-[11px] self-start"
              style={{ background: "rgba(255,255,255,0.06)", color: "var(--text-secondary)", borderRadius: "var(--radius-control)" }}
              onClick={() => downloadTextFile("temporary-passwords.csv", csvBody)}
            >
              {labels.csvDownloadPasswords}
            </button>
          )}
        </div>
      )}
      {error && <p className="text-[11px]" style={{ color: "#f87171" }}>{error}</p>}
    </div>
  );
}

export function ResetCodeDialog({
  email,
  code,
  expiresAt,
  labels,
  locale,
  onClose,
}: {
  email: string;
  code: string;
  expiresAt: number;
  labels: { resetCodeTitle: string; resetCodeHint: string; resetCodeExpires: string; copyResetCode: string; resetCodeCopied: string; closePanel: string };
  locale: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="fixed inset-0 z-[220] flex items-center justify-center ui-dialog-backdrop" onClick={onClose}>
      <div
        className="p-5 flex flex-col gap-3"
        style={{ width: 360, background: "var(--card)", border: "1px solid var(--border)", borderRadius: "var(--radius-card)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-[13px] font-semibold" style={{ color: "var(--foreground)" }}>{labels.resetCodeTitle}</h2>
        <p className="text-[12px]" style={{ color: "var(--text-secondary)" }}>{email}</p>
        <p className="text-[11px] leading-relaxed" style={{ color: "var(--muted-foreground)" }}>{labels.resetCodeHint}</p>
        <p className="text-[18px] font-semibold tracking-widest" style={{ color: "var(--foreground)", fontFamily: "JetBrains Mono, ui-monospace, monospace" }}>{code}</p>
        <p className="text-[11px]" style={{ color: "var(--muted-foreground)" }}>
          {labels.resetCodeExpires}: {new Date(expiresAt * 1000).toLocaleString(locale)}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn-accent flex-1 py-2 text-[12px] font-semibold"
            onClick={() => {
              navigator.clipboard.writeText(code);
              setCopied(true);
            }}
          >
            {copied ? labels.resetCodeCopied : labels.copyResetCode}
          </button>
          <button type="button" className="flex-1 py-2 text-[12px]" style={{ background: "rgba(255,255,255,0.06)", color: "var(--text-secondary)", borderRadius: "var(--radius-control)" }} onClick={onClose}>
            {labels.closePanel}
          </button>
        </div>
      </div>
    </div>
  );
}
