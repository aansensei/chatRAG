import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { passwordLongEnough, passwordsMatch, saveAccessToken } from "../authSession";

type Labels = {
  changePasswordTitle: string;
  changePasswordSubtitle: string;
  changePasswordForced: string;
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  changePasswordBtn: string;
  changePasswordLoading: string;
  changePasswordMismatch: string;
  changePasswordTooShort: string;
  changePasswordWrong: string;
  changePasswordFailed: string;
  showPassword: string;
  hidePassword: string;
  cancelBtn: string;
  logoutBtn: string;
  changePasswordSame: string;
  passwordMinHint: string;
};

export function ChangePasswordScreen({
  labels,
  forced,
  onChanged,
  onCancel,
}: {
  labels: Labels;
  forced?: boolean;
  onChanged: (token: string, user: Record<string, unknown>) => void;
  onCancel?: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorKey, setErrorKey] = useState<keyof Labels | "">("");
  const [errorDetail, setErrorDetail] = useState("");
  const error = errorKey ? labels[errorKey] : errorDetail;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!passwordLongEnough(newPassword)) {
      setErrorKey("changePasswordTooShort");
      setErrorDetail("");
      return;
    }
    if (!passwordsMatch(newPassword, confirmPassword)) {
      setErrorKey("changePasswordMismatch");
      setErrorDetail("");
      return;
    }
    if (forced && newPassword === currentPassword) {
      setErrorKey("changePasswordSame");
      setErrorDetail("");
      return;
    }
    setLoading(true);
    setErrorKey("");
    setErrorDetail("");
    try {
      const res = await fetch("/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) setErrorKey("changePasswordWrong");
        else if (typeof data?.detail === "string") setErrorDetail(data.detail);
        else setErrorKey("changePasswordFailed");
        setLoading(false);
        return;
      }
      if (typeof data.access_token === "string" && data.access_token) {
        saveAccessToken(data.access_token);
      }
      onChanged(data.access_token || "", data);
    } catch {
      setErrorKey("changePasswordFailed");
      setLoading(false);
    }
  };

  const fieldStyle: React.CSSProperties = {
    background: "#19191c",
    border: "1px solid rgba(255,255,255,0.08)",
    color: "#F5F5F7",
    borderRadius: "var(--radius-control)",
  };

  return (
    <div className={forced ? "w-screen h-screen flex items-center justify-center" : ""} style={forced ? { background: "var(--background)" } : undefined}>
      <form
        onSubmit={submit}
        className="w-full flex flex-col gap-4 p-6"
        style={{
          maxWidth: 400,
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-card)",
        }}
      >
        <div>
          <h1 className="text-[18px] font-semibold" style={{ color: "var(--foreground)" }}>{labels.changePasswordTitle}</h1>
          <p className="text-[12.5px] mt-1" style={{ color: "var(--muted-foreground)" }}>
            {forced ? labels.changePasswordForced : labels.changePasswordSubtitle}
          </p>
        </div>
        <label className="flex flex-col gap-1 text-[12px]" style={{ color: "var(--text-secondary)" }}>
          {labels.currentPassword}
          <input
            type={show ? "text" : "password"}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full text-[13px] px-3 py-2 outline-none"
            style={fieldStyle}
            autoComplete="current-password"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px]" style={{ color: "var(--text-secondary)" }}>
          {labels.newPassword}
          <input
            type={show ? "text" : "password"}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full text-[13px] px-3 py-2 outline-none"
            style={fieldStyle}
            autoComplete="new-password"
          />
        </label>
        <label className="flex flex-col gap-1 text-[12px]" style={{ color: "var(--text-secondary)" }}>
          {labels.confirmPassword}
          <input
            type={show ? "text" : "password"}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full text-[13px] px-3 py-2 outline-none"
            style={fieldStyle}
            autoComplete="new-password"
          />
        </label>
        <p className="text-[11px]" style={{ color: "var(--muted-foreground)" }}>{labels.passwordMinHint}</p>
        <button
          type="button"
          className="ui-text-hover self-start text-[12px] flex items-center gap-1"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? labels.hidePassword : labels.showPassword}
        >
          {show ? <EyeOff size={13} /> : <Eye size={13} />}
          {show ? labels.hidePassword : labels.showPassword}
        </button>
        {error && <p className="text-[12px]" style={{ color: "#f87171" }}>{error}</p>}
        <div className="flex gap-2">
          {onCancel && (
            <button type="button" onClick={onCancel} className="flex-1 py-2 text-[13px]" style={{ background: "rgba(255,255,255,0.06)", color: "var(--text-secondary)", borderRadius: "var(--radius-control)" }}>
              {forced ? labels.logoutBtn : labels.cancelBtn}
            </button>
          )}
          <button
            type="submit"
            disabled={loading || !currentPassword || !newPassword || !confirmPassword}
            className="btn-accent flex-1 py-2 text-[13px] font-semibold"
          >
            {loading ? labels.changePasswordLoading : labels.changePasswordBtn}
          </button>
        </div>
      </form>
    </div>
  );
}
