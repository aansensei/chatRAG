export const AUTH_TOKEN_KEY = "chatrag_auth_token";
export const AUTH_USER_KEY = "chatrag_auth_user";

export function requestPath(input: string): string {
  try {
    if (input.startsWith("http://") || input.startsWith("https://")) {
      return new URL(input).pathname;
    }
  } catch {
    return input;
  }
  return input.split("?")[0];
}

export function isPublicAuthRequest(url: string, method = "GET"): boolean {
  const path = requestPath(url);
  const verb = method.toUpperCase();
  if (path === "/auth/login" && verb === "POST") return true;
  if (path === "/auth/reset-password" && verb === "POST") return true;
  return false;
}

export function isPasswordConfirmRequest(url: string, method = "GET"): boolean {
  return requestPath(url) === "/auth/me" && method.toUpperCase() === "PATCH";
}

const SESSION_ENDED_DETAILS = [
  "Missing or invalid Authorization header",
  "Invalid or expired token",
  "User no longer exists",
  "Session ended, please log in again",
];

export function isWrongCurrentPassword(detail: unknown): boolean {
  return detail === "Mật khẩu hiện tại không đúng";
}

export function isSessionEndedDetail(detail: unknown): boolean {
  if (typeof detail !== "string") return false;
  if (SESSION_ENDED_DETAILS.includes(detail)) return true;
  return detail.includes("hết hạn");
}

export function shouldForceRelogin(url: string, status: number, method = "GET", detail?: unknown): boolean {
  if (status !== 401) return false;
  if (isPublicAuthRequest(url, method)) return false;
  if (isPasswordConfirmRequest(url, method) && isWrongCurrentPassword(detail)) return false;
  return true;
}

export function saveAccessToken(token: string): void {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function passwordsMatch(next: string, confirm: string): boolean {
  return next.length > 0 && next === confirm;
}

export function passwordLongEnough(password: string): boolean {
  return password.length >= 8;
}

export function formatLastActivity(ts: number, locale: string): string {
  if (!ts) return "";
  return new Date(ts * 1000).toLocaleString(locale);
}

export function downloadTextFile(filename: string, body: string, mime = "text/csv"): void {
  const blob = new Blob([body], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
