import { Check, Eye, EyeOff, Globe } from "lucide-react";
import { type Lang, UI_STRINGS } from "../uiStrings";
import { useEffect, useRef, useState } from "react";

export type AuthUser = { id: string; email: string; role: string; created_at: number; department?: string | null; is_department_head?: boolean; expires_at?: number | null; must_change_password?: boolean };

// value must match the KB collection folder name exactly (e.g. "AanJSC_Documents/Engineering")
//, the department-head approval system compares user.department against that folder name
// directly, so a display-only Vietnamese label here would silently break authority matching.
export const DEPARTMENT_OPTIONS: { value: string; label: string }[] = [
  { value: "Ban Giám đốc", label: "Ban Giám đốc" },
  { value: "Finance", label: "Phòng Kế toán" },
  { value: "Engineering", label: "Phòng Kỹ thuật" },
  { value: "HR", label: "Phòng Nhân sự" },
  { value: "Sales", label: "Phòng Kinh doanh" },
  { value: "Marketing", label: "Phòng Marketing" },
  { value: "IT", label: "Phòng Công nghệ thông tin" },
];

export function departmentLabel(value?: string | null): string {
  return DEPARTMENT_OPTIONS.find((d) => d.value === value)?.label || value || "";
}

export function LoginScreen({ uiLang, onSetUiLang, onLogin }: { uiLang: Lang; onSetUiLang: (lang: Lang) => void; onLogin: (token: string, user: AuthUser) => void }) {
  const S = UI_STRINGS[uiLang];
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorKey, setErrorKey] = useState("");
  const [errorDetail, setErrorDetail] = useState("");
  const [resetMode, setResetMode] = useState(false);
  const [resetCode, setResetCode] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  const [resetNotice, setResetNotice] = useState(false);
  const error = errorKey ? String((S as Record<string, unknown>)[errorKey] || errorDetail) : errorDetail;
  const setError = (key: string, detail = "") => { setErrorKey(key); setErrorDetail(detail); };
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!langMenuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (langMenuRef.current?.contains(e.target as Node)) return;
      setLangMenuOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [langMenuOpen]);

  const LANG_OPTIONS: [Lang, string][] = [["vi", "Tiếng Việt"], ["en", "English"], ["zh", "中文"], ["ja", "日本語"]];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password || loading) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) setError("loginWrongCredentials");
        else if (typeof data?.detail === "string") setError("", data.detail);
        else setError("loginGenericError");
        setLoading(false);
        return;
      }
      onLogin(data.access_token, data.user);
    } catch {
      setError("loginGenericError");
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !resetCode.trim() || !resetPassword || loading) return;
    if (resetPassword.length < 8) {
      setError("changePasswordTooShort");
      return;
    }
    if (resetPassword !== resetConfirm) {
      setError("changePasswordMismatch");
      return;
    }
    setLoading(true);
    setError("");
    setResetNotice(false);
    try {
      const res = await fetch("/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), code: resetCode.trim(), new_password: resetPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429) setError("resetTooMany");
        else if (res.status === 401) setError("resetInvalid");
        else if (typeof data?.detail === "string") setError("", data.detail);
        else setError("resetFailed");
        setLoading(false);
        return;
      }
      setResetMode(false);
      setResetCode("");
      setResetPassword("");
      setResetConfirm("");
      setPassword("");
      setResetNotice(true);
      setLoading(false);
    } catch {
      setError("resetFailed");
      setLoading(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    background: "#19191c",
    border: "1px solid rgba(255,255,255,0.08)",
    color: "#F5F5F7",
    transition: "border-color 0.2s ease, background 0.2s ease",
  };
  const focusInput = (e: React.FocusEvent<HTMLInputElement>) => {
    e.currentTarget.style.borderColor = "rgba(148,163,255,0.5)";
    e.currentTarget.style.background = "#1e1e22";
  };
  const blurInput = (e: React.FocusEvent<HTMLInputElement>) => {
    e.currentTarget.style.borderColor = "rgba(255,255,255,0.08)";
    e.currentTarget.style.background = "#19191c";
  };
  const canSubmit = !!email.trim() && !!password && !loading;
  const canReset = !!email.trim() && !!resetCode.trim() && !!resetPassword && !!resetConfirm && !loading;

  return (
    <div className="w-screen h-screen flex items-center justify-center relative overflow-hidden" style={{ background: "var(--background)" }}>
      <form
        onSubmit={resetMode ? handleReset : handleSubmit}
        className="w-full flex flex-col gap-5 p-8 relative"
        style={{
          maxWidth: 380,
          background: "var(--card)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-card)",
        }}
      >
        <div className="absolute top-4 right-4" ref={langMenuRef}>
          <button
            type="button"
            onClick={() => setLangMenuOpen((o) => !o)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] transition-colors"
            style={{ color: "rgba(134,134,139,0.8)", background: "rgba(255,255,255,0.04)" }}
           
           
          >
            <Globe size={12} />
            {uiLang.toUpperCase()}
          </button>
          {langMenuOpen && (
            <div
              className="absolute right-0 top-full mt-1.5 rounded-xl overflow-hidden z-10"
              style={{ width: 140, background: "#1c1c1e", border: "1px solid rgba(255,255,255,0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }}
            >
              {LANG_OPTIONS.map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => { onSetUiLang(code); setLangMenuOpen(false); }}
                  className="ui-menu-item w-full flex items-center justify-between px-3 py-2 text-[11px] text-left"
                  style={{ color: uiLang === code ? "#f5f5f7" : "#86868B" }}
                 
                 
                >
                  <span>{label}</span>
                  {uiLang === code && <Check size={11} style={{ color: "#c7c7cc" }} />}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col items-center gap-2 mb-1">
          <h1 className="text-[21px] font-semibold tracking-tight" style={{ color: "#F5F5F7" }}>{resetMode ? S.resetTitle : S.loginTitle}</h1>
          <p className="text-[12.5px] text-center" style={{ color: "var(--muted-foreground)" }}>{resetMode ? S.resetSubtitle : S.loginSubtitle}</p>
        </div>

        <div className="flex flex-col gap-3">
          <input
            type="email"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onFocus={focusInput}
            onBlur={blurInput}
            placeholder={S.loginEmailPlaceholder}
            className="login-input w-full text-[13.5px] rounded-2xl px-4 py-3 outline-none"
            style={inputStyle}
          />
          {resetMode ? (
            <>
              <input
                type="text"
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                onFocus={focusInput}
                onBlur={blurInput}
                placeholder={S.resetCodePlaceholder}
                className="login-input w-full text-[13.5px] rounded-2xl px-4 py-3 outline-none"
                style={inputStyle}
                autoComplete="one-time-code"
              />
              <input
                type={showPassword ? "text" : "password"}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                onFocus={focusInput}
                onBlur={blurInput}
                placeholder={S.resetNewPasswordPlaceholder}
                className="login-input w-full text-[13.5px] rounded-2xl px-4 py-3 outline-none"
                style={inputStyle}
                autoComplete="new-password"
              />
              <input
                type={showPassword ? "text" : "password"}
                value={resetConfirm}
                onChange={(e) => setResetConfirm(e.target.value)}
                onFocus={focusInput}
                onBlur={blurInput}
                placeholder={S.resetConfirmPlaceholder}
                className="login-input w-full text-[13.5px] rounded-2xl px-4 py-3 outline-none"
                style={inputStyle}
                autoComplete="new-password"
              />
            </>
          ) : (
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onFocus={focusInput}
              onBlur={blurInput}
              placeholder={S.loginPasswordPlaceholder}
              className="login-input w-full text-[13.5px] rounded-2xl px-4 py-3 pr-10 outline-none"
              style={inputStyle}
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              className="ui-icon-btn absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7"
              aria-label={showPassword ? S.hidePassword : S.showPassword}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
          )}
        </div>

        {resetNotice && (
          <p className="text-[12px] px-1 -mt-1" style={{ color: "#86efac" }}>{S.resetSuccess}</p>
        )}
        {error && (
          <p className="text-[12px] px-1 -mt-1" style={{ color: "#f87171" }}>{error}</p>
        )}

        <button
          type="submit"
          disabled={resetMode ? !canReset : !canSubmit}
          className="btn-accent w-full py-3 text-[13.5px] font-semibold"
          style={{
            cursor: (resetMode ? canReset : canSubmit) ? "pointer" : "not-allowed",
          }}
        >
          {loading ? (resetMode ? S.resetLoading : S.loginLoading) : (resetMode ? S.resetBtn : S.loginBtn)}
        </button>
        <button
          type="button"
          className="ui-text-hover text-[12px] self-center"
          onClick={() => { setResetMode((v) => !v); setError(""); setResetNotice(false); }}
        >
          {resetMode ? S.backToLogin : S.forgotPassword}
        </button>
      </form>

      <style>{`
        .login-input:-webkit-autofill,
        .login-input:-webkit-autofill:hover,
        .login-input:-webkit-autofill:focus {
          -webkit-box-shadow: 0 0 0px 1000px #19191c inset;
          -webkit-text-fill-color: #F5F5F7;
          caret-color: #F5F5F7;
          transition: background-color 9999s ease-in-out 0s;
        }
      `}</style>
    </div>
  );
}
