import { describe, expect, it } from "vitest";
import {
  isPasswordConfirmRequest,
  isPublicAuthRequest,
  isWrongCurrentPassword,
  passwordLongEnough,
  passwordsMatch,
  shouldForceRelogin,
} from "./authSession";

describe("auth session helpers", () => {
  it("does not treat login or reset failures as a signed-in session expiry", () => {
    expect(isPublicAuthRequest("/auth/login", "POST")).toBe(true);
    expect(isPublicAuthRequest("/auth/reset-password", "POST")).toBe(true);
    expect(shouldForceRelogin("/auth/login", 401, "POST")).toBe(false);
    expect(shouldForceRelogin("/auth/reset-password", 401, "POST")).toBe(false);
  });

  it("asks the user to sign in again when a stored token is rejected", () => {
    expect(shouldForceRelogin("/auth/me", 401, "GET")).toBe(true);
    expect(shouldForceRelogin("/chat/sessions", 401, "GET")).toBe(true);
    expect(shouldForceRelogin("/auth/sessions", 401, "GET")).toBe(true);
    expect(shouldForceRelogin("/auth/me", 200, "GET")).toBe(false);
  });

  it("keeps a wrong current password as a form error", () => {
    expect(isPasswordConfirmRequest("/auth/me", "PATCH")).toBe(true);
    expect(isWrongCurrentPassword("Mật khẩu hiện tại không đúng")).toBe(true);
    expect(shouldForceRelogin("/auth/me", 401, "PATCH", "Mật khẩu hiện tại không đúng")).toBe(false);
    expect(shouldForceRelogin("/auth/me", 401, "PATCH", "Session ended, please log in again")).toBe(true);
  });

  it("requires matching passwords of at least 8 characters", () => {
    expect(passwordLongEnough("1234567")).toBe(false);
    expect(passwordLongEnough("12345678")).toBe(true);
    expect(passwordsMatch("abcdefgh", "abcdefgh")).toBe(true);
    expect(passwordsMatch("abcdefgh", "abcdefgH")).toBe(false);
  });
});
