import logging
import os
import secrets
import string
import time
from collections import defaultdict

from fastapi import APIRouter, Depends, File, Header, HTTPException, Request, UploadFile
from fastapi.responses import PlainTextResponse
from jose import JWTError, jwt
from pydantic import BaseModel

from app.infrastructure.storage.local.admin_audit_store import log_admin_action
from app.infrastructure.storage.local.auth_store import (
    bump_token_version,
    count_users,
    create_user,
    delete_user,
    get_token_version,
    get_user_by_email,
    get_user_by_id,
    hash_password,
    list_users,
    set_department_head,
    set_user_department,
    set_user_expiry,
    update_user,
    verify_password,
)
from app.infrastructure.storage.local.password_reset_store import (
    RESET_CODE_TTL_SECONDS,
    list_open_reset_codes,
    mark_reset_code_used,
    store_reset_code,
)
from app.infrastructure.storage.local.session_store import (
    create_session,
    get_active_session,
    list_sessions,
    revoke_all_sessions,
    revoke_other_sessions,
    revoke_session,
    touch_session,
)
from app.infrastructure.vector.supabase.repository import list_collections
from app.presentation.api.auth.user_csv import preview_user_csv, write_csv
from app.shared.security.permissions import canonical_department, can_read_collection, is_admin_or_leadership

logger = logging.getLogger(__name__)

_JWT_SECRET = os.environ["JWT_SECRET_KEY"]
_JWT_ALGORITHM = os.environ.get("JWT_ALGORITHM", "HS256")
_JWT_EXPIRE_MINUTES = int(os.environ.get("JWT_EXPIRE_MINUTES", "1440"))

router = APIRouter(prefix="/auth", tags=["auth"])

_RESET_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_TEMP_PASSWORD_ALPHABET = string.ascii_letters + string.digits
_MAX_CSV_BYTES = 1_000_000
_MAX_CSV_ROWS = 500


def bootstrap_admin() -> None:
    # First run only: with no users yet there's no way to log in and create one, so
    # seed a single admin account from .env. Logged once so AanSensei knows to change it.
    if count_users() > 0:
        return
    email = os.environ.get("ADMIN_EMAIL", "admin@aanjsc.vn")
    password = os.environ.get("ADMIN_PASSWORD", "")
    if not password:
        logger.warning("[auth] No users exist and ADMIN_PASSWORD is not set. Set it in .env and restart.")
        return
    create_user(email, password, role="admin")
    logger.warning(f"[auth] Bootstrapped admin account: {email}. Change the password after first login.")


def _is_expired(user: dict) -> bool:
    expires_at = user.get("expires_at")
    return expires_at is not None and expires_at < int(time.time())


def _client_label(user_agent: str) -> str:
    ua = user_agent or ""
    browser = "Browser"
    for token, name in (("Edg", "Edge"), ("Chrome", "Chrome"), ("Firefox", "Firefox"), ("Safari", "Safari")):
        if token in ua:
            browser = name
            break
    os_name = "Unknown"
    # iPhone and iPad agents also say "Mac OS", and Android agents also say "Linux".
    for token, name in (("iPhone", "iOS"), ("iPad", "iOS"), ("Android", "Android"), ("Windows", "Windows"), ("Mac OS", "macOS"), ("Linux", "Linux")):
        if token in ua:
            os_name = name
            break
    return f"{browser} on {os_name}"


def _public_user(user: dict) -> dict:
    return {
        "id": user["id"],
        "email": user["email"],
        "role": user["role"],
        "created_at": user["created_at"],
        "department": user.get("department"),
        "is_department_head": user.get("is_department_head", False),
        "expires_at": user.get("expires_at"),
        "must_change_password": bool(user.get("must_change_password", False)),
    }


def _create_access_token(user: dict, session_id: str) -> str:
    payload = {
        "sub": user["id"],
        "email": user["email"],
        "role": user["role"],
        "ver": get_token_version(user["id"]),
        "sid": session_id,
        "exp": int(time.time()) + _JWT_EXPIRE_MINUTES * 60,
    }
    return jwt.encode(payload, _JWT_SECRET, algorithm=_JWT_ALGORITHM)


def _issue_session_token(user: dict, request: Request) -> str:
    user_agent = request.headers.get("user-agent", "")
    session = create_session(user["id"], user_agent, _client_label(user_agent))
    return _create_access_token(user, session["id"])


def _end_all_sessions(user_id: str) -> None:
    revoke_all_sessions(user_id)
    bump_token_version(user_id)


# The only calls open to an account that still has its temporary password.
_OPEN_BEFORE_PASSWORD_CHANGE = {("GET", "/auth/me"), ("PATCH", "/auth/me"), ("POST", "/auth/logout")}


async def get_current_user(request: Request, authorization: str = Header(default="")) -> dict:
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")
    token = authorization[len("Bearer "):]
    try:
        payload = jwt.decode(token, _JWT_SECRET, algorithms=[_JWT_ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    user = get_user_by_id(payload.get("sub", ""))
    if not user:
        raise HTTPException(status_code=401, detail="User no longer exists")
    if payload.get("ver", 0) != get_token_version(user["id"]):
        raise HTTPException(status_code=401, detail="Session ended, please log in again")
    session_id = payload.get("sid")
    if not session_id or not get_active_session(session_id, user["id"]):
        raise HTTPException(status_code=401, detail="Session ended, please log in again")
    touch_session(session_id)
    if _is_expired(user):
        raise HTTPException(status_code=401, detail="Tài khoản đã hết hạn — liên hệ admin để gia hạn")
    if user.get("must_change_password") and (request.method, request.url.path) not in _OPEN_BEFORE_PASSWORD_CHANGE:
        raise HTTPException(status_code=403, detail="Password change required")
    user["session_id"] = session_id
    return user


async def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return user


async def require_admin_or_executive(user: dict = Depends(get_current_user)) -> dict:
    """Renaming a shared KB folder is restricted to admins and Ban Giám đốc.
    Everyone else should go through the approval workflow instead."""
    if not is_admin_or_leadership(user):
        raise HTTPException(status_code=403, detail="Admin or Ban Giám đốc access required")
    return user


async def get_collections(user: dict = Depends(get_current_user)) -> list[str] | None:
    """None means unrestricted (admin or Ban Giám đốc sees every collection).
    Otherwise, the exact set of collections this user may query or list
    documents from: their own department's folder plus every non-department
    (shared/general) folder."""
    if is_admin_or_leadership(user):
        return None
    allowed = [c["name"] for c in list_collections() if can_read_collection(user, c["name"])]
    allowed.append("default")
    return allowed


class LoginBody(BaseModel):
    email: str
    password: str


class CreateUserBody(BaseModel):
    email: str
    password: str
    role: str = "user"
    department: str | None = None
    is_department_head: bool = False
    expires_at: int | None = None


class UpdateMeBody(BaseModel):
    current_password: str
    new_email: str | None = None
    new_password: str | None = None


class UpdateDepartmentBody(BaseModel):
    department: str | None = None


class UpdateDepartmentHeadBody(BaseModel):
    is_department_head: bool


class UpdateExpiryBody(BaseModel):
    expires_at: int | None = None


class ResetPasswordBody(BaseModel):
    email: str
    code: str
    new_password: str


# Wrong passwords per address and account. Kept in memory, like the request limiter.
_MAX_FAILED_LOGINS = 8
_FAILED_LOGIN_WINDOW = 15 * 60
_failed_logins: dict[tuple[str, str], list[float]] = defaultdict(list)
# Checked when the email is unknown, so both cases take the same time to answer.
_UNKNOWN_USER_HASH = hash_password(os.urandom(16).hex())

_MAX_RESET_GENERATIONS = 5
_MAX_RESET_ATTEMPTS = 8
_RESET_WINDOW = 15 * 60
_reset_generations: dict[str, list[float]] = defaultdict(list)
_reset_attempts: dict[tuple[str, str], list[float]] = defaultdict(list)


def _recent(bucket: dict, key, now: float, window: int) -> list[float]:
    recent = [t for t in bucket.pop(key, []) if now - t < window]
    if recent:
        bucket[key] = recent
    return recent


def _client_host(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.post("/login")
def login(body: LoginBody, request: Request):
    now = time.time()
    key = (_client_host(request), body.email.lower().strip())
    recent = _recent(_failed_logins, key, now, _FAILED_LOGIN_WINDOW)
    if len(recent) >= _MAX_FAILED_LOGINS:
        raise HTTPException(status_code=429, detail="Sai mật khẩu quá nhiều lần, thử lại sau 15 phút")
    user = get_user_by_email(body.email)
    password_ok = verify_password(body.password, user["password_hash"] if user else _UNKNOWN_USER_HASH)
    if user and password_ok:
        _failed_logins.pop(key, None)
    else:
        _failed_logins[key].append(now)
        raise HTTPException(status_code=401, detail="Sai email hoặc mật khẩu")
    if _is_expired(user):
        raise HTTPException(status_code=403, detail="Tài khoản đã hết hạn — liên hệ admin để gia hạn")
    return {"access_token": _issue_session_token(user, request), "token_type": "bearer", "user": _public_user(user)}


@router.post("/logout")
def logout(user: dict = Depends(get_current_user)):
    revoke_session(user["session_id"], user["id"])
    return {"ok": True}


@router.get("/me")
def me(user: dict = Depends(get_current_user)):
    return user


@router.patch("/me")
def update_me(body: UpdateMeBody, user: dict = Depends(get_current_user)):
    full_user = get_user_by_email(user["email"])
    if not full_user or not verify_password(body.current_password, full_user["password_hash"]):
        raise HTTPException(status_code=401, detail="Mật khẩu hiện tại không đúng")
    if body.new_email and get_user_by_email(body.new_email) and body.new_email.lower().strip() != user["email"]:
        raise HTTPException(status_code=409, detail="Email đã tồn tại")
    if body.new_password and len(body.new_password) < 8:
        raise HTTPException(status_code=400, detail="Mật khẩu phải có ít nhất 8 ký tự")
    if body.new_password and user.get("must_change_password") and body.new_password == body.current_password:
        raise HTTPException(status_code=400, detail="Mật khẩu mới phải khác mật khẩu tạm")
    updated = update_user(user["id"], email=body.new_email, password=body.new_password)
    if not body.new_password:
        return {**updated, "session_id": user["session_id"]}
    # A new password ends every other session. This one continues with a fresh token.
    revoke_other_sessions(user["id"], user["session_id"])
    return {**updated, "session_id": user["session_id"], "access_token": _create_access_token(updated, user["session_id"])}


@router.post("/reset-password")
def reset_password(body: ResetPasswordBody, request: Request):
    now = time.time()
    email = body.email.lower().strip()
    key = (_client_host(request), email)
    recent = _recent(_reset_attempts, key, now, _RESET_WINDOW)
    if len(recent) >= _MAX_RESET_ATTEMPTS:
        raise HTTPException(status_code=429, detail="Too many reset attempts, try again in 15 minutes")
    if len(body.new_password) < 8:
        raise HTTPException(status_code=400, detail="Mật khẩu phải có ít nhất 8 ký tự")
    user = get_user_by_email(email)
    code = body.code.strip().upper()
    open_codes = [r for r in list_open_reset_codes(user["id"]) if r["expires_at"] >= int(now)] if user else []
    matched = next((r for r in open_codes if verify_password(code, r["code_hash"])), None)
    if not open_codes:
        # Takes the same time whether or not a code is waiting for this email.
        verify_password(code, _UNKNOWN_USER_HASH)
    if not matched or not mark_reset_code_used(matched["id"]):
        _reset_attempts[key].append(now)
        raise HTTPException(status_code=401, detail="Invalid or expired reset code")
    _reset_attempts.pop(key, None)
    update_user(user["id"], password=body.new_password)
    _end_all_sessions(user["id"])
    return {"ok": True}


@router.get("/sessions")
def get_my_sessions(user: dict = Depends(get_current_user)):
    rows = []
    # A session idle for longer than a token lives can no longer be used.
    oldest_usable = int(time.time()) - _JWT_EXPIRE_MINUTES * 60
    for session in list_sessions(user["id"]):
        if session["last_activity"] < oldest_usable:
            continue
        rows.append({
            "id": session["id"],
            "created_at": session["created_at"],
            "last_activity": session["last_activity"],
            "user_agent": session["user_agent"],
            "client_label": session["client_label"],
            "current": session["id"] == user["session_id"],
        })
    return rows


@router.delete("/sessions/{session_id}")
def end_session(session_id: str, user: dict = Depends(get_current_user)):
    if not revoke_session(session_id, user["id"]):
        raise HTTPException(status_code=404, detail="Session not found")
    return {"ok": True, "ended_current": session_id == user["session_id"]}


@router.post("/sessions/end-others")
def end_other_sessions(user: dict = Depends(get_current_user)):
    ended = revoke_other_sessions(user["id"], user["session_id"])
    return {"ok": True, "ended": ended}


@router.post("/sessions/end-all")
def end_all_sessions(user: dict = Depends(get_current_user)):
    _end_all_sessions(user["id"])
    return {"ok": True}


def _valid_department(name: str | None) -> str | None:
    """The official spelling, so that a typo never creates a department nobody checks for."""
    if not name or not name.strip():
        return None
    department = canonical_department(name)
    if department is None:
        raise HTTPException(status_code=400, detail="Phòng ban không tồn tại")
    return department


def _generate_reset_code() -> str:
    return "".join(secrets.choice(_RESET_CODE_ALPHABET) for _ in range(8))


def _generate_temp_password() -> str:
    while True:
        password = "".join(secrets.choice(_TEMP_PASSWORD_ALPHABET) for _ in range(12))
        if any(c.islower() for c in password) and any(c.isupper() for c in password) and any(c.isdigit() for c in password):
            return password


def _read_csv_upload(file: UploadFile) -> bytes:
    data = file.file.read(_MAX_CSV_BYTES + 1)
    if len(data) > _MAX_CSV_BYTES:
        raise HTTPException(status_code=413, detail="csv_too_large")
    return data


@router.get("/users")
def get_users(_admin: dict = Depends(require_admin)):
    return list_users()


@router.get("/users/export")
def export_users(_admin: dict = Depends(require_admin)):
    rows = [
        [u["email"], u["role"], u.get("department") or "", int(bool(u.get("is_department_head"))), u.get("expires_at") or "", int(bool(u.get("must_change_password")))]
        for u in list_users()
    ]
    body = write_csv(["email", "role", "department", "is_department_head", "expires_at", "must_change_password"], rows)
    return PlainTextResponse(body, media_type="text/csv", headers={"Content-Disposition": "attachment; filename=users.csv"})


@router.post("/users")
def add_user(body: CreateUserBody, admin: dict = Depends(require_admin)):
    if get_user_by_email(body.email):
        raise HTTPException(status_code=409, detail="Email đã tồn tại")
    if body.role not in ("admin", "user"):
        raise HTTPException(status_code=400, detail="role phải là 'admin' hoặc 'user'")
    if len(body.password) < 8:
        raise HTTPException(status_code=400, detail="Mật khẩu phải có ít nhất 8 ký tự")
    department = _valid_department(body.department)
    created = create_user(body.email, body.password, body.role, department, body.is_department_head and department is not None, body.expires_at)
    log_admin_action(admin, "create_user", created["id"], created["email"], {"role": body.role, "department": department})
    return created


@router.post("/users/import/preview")
def preview_user_import(file: UploadFile = File(...), _admin: dict = Depends(require_admin)):
    preview = preview_user_csv(_read_csv_upload(file))
    if len(preview["rows"]) > _MAX_CSV_ROWS:
        raise HTTPException(status_code=400, detail="csv_too_many_rows")
    return preview


@router.post("/users/import/confirm")
def confirm_user_import(file: UploadFile = File(...), admin: dict = Depends(require_admin)):
    preview = preview_user_csv(_read_csv_upload(file))
    if len(preview["rows"]) > _MAX_CSV_ROWS:
        raise HTTPException(status_code=400, detail="csv_too_many_rows")
    if not preview["ok"]:
        raise HTTPException(status_code=400, detail=preview)
    created = []
    for row in preview["rows"]:
        password = _generate_temp_password()
        user = create_user(
            row["email"],
            password,
            row["role"],
            row["department_canonical"],
            row["is_department_head"],
            row["expires_at"],
            must_change_password=True,
        )
        log_admin_action(admin, "create_user", user["id"], user["email"], {"role": row["role"], "department": row["department_canonical"], "source": "csv_import"})
        created.append({**user, "temporary_password": password})
    csv_rows = [[item["email"], item["temporary_password"], item["role"], item.get("department") or ""] for item in created]
    csv_body = write_csv(["email", "temporary_password", "role", "department"], csv_rows)
    return {"created": created, "csv": csv_body}


@router.post("/users/{user_id}/reset-code")
def generate_reset_code(user_id: str, admin: dict = Depends(require_admin)):
    now = time.time()
    recent = _recent(_reset_generations, admin["id"], now, _RESET_WINDOW)
    if len(recent) >= _MAX_RESET_GENERATIONS:
        raise HTTPException(status_code=429, detail="Too many reset codes, try again in 15 minutes")
    target = get_user_by_id(user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    code = _generate_reset_code()
    expires_at = int(now) + RESET_CODE_TTL_SECONDS
    stored = store_reset_code(target["id"], hash_password(code), expires_at)
    _reset_generations[admin["id"]].append(now)
    log_admin_action(admin, "generate_reset_code", target["id"], target["email"], {"expires_at": expires_at})
    return {"code": code, "expires_at": expires_at, "user_id": target["id"], "email": target["email"], "id": stored["id"]}


@router.patch("/users/{user_id}/expiry")
def update_user_expiry(user_id: str, body: UpdateExpiryBody, admin: dict = Depends(require_admin)):
    updated = set_user_expiry(user_id, body.expires_at)
    if not updated:
        raise HTTPException(status_code=404, detail="User not found")
    log_admin_action(admin, "update_expiry", user_id, updated["email"], {"expires_at": body.expires_at})
    return updated


@router.patch("/users/{user_id}/department")
def update_user_department(user_id: str, body: UpdateDepartmentBody, admin: dict = Depends(require_admin)):
    department = _valid_department(body.department)
    updated = set_user_department(user_id, department)
    if not updated:
        raise HTTPException(status_code=404, detail="User not found")
    log_admin_action(admin, "update_department", user_id, updated["email"], {"department": department})
    return updated


@router.patch("/users/{user_id}/department-head")
def update_user_department_head(user_id: str, body: UpdateDepartmentHeadBody, admin: dict = Depends(require_admin)):
    target = get_user_by_id(user_id)
    if body.is_department_head and target and not target.get("department"):
        raise HTTPException(status_code=400, detail="Chọn phòng ban trước khi đặt làm trưởng phòng")
    updated = set_department_head(user_id, body.is_department_head)
    if not updated:
        raise HTTPException(status_code=404, detail="User not found")
    log_admin_action(admin, "update_department_head", user_id, updated["email"], {"is_department_head": body.is_department_head})
    return updated


@router.delete("/users/{user_id}")
def remove_user(user_id: str, admin: dict = Depends(require_admin)):
    if user_id == admin["id"]:
        raise HTTPException(status_code=400, detail="Không thể tự xóa tài khoản đang đăng nhập")
    target = get_user_by_id(user_id)
    if not target or delete_user(user_id) == 0:
        raise HTTPException(status_code=404, detail="User not found")
    revoke_all_sessions(user_id)
    log_admin_action(admin, "delete_user", user_id, target["email"])
    return {"ok": True}
