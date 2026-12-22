import logging
import os
import time
from collections import defaultdict

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from jose import JWTError, jwt
from pydantic import BaseModel

from app.infrastructure.storage.local.admin_audit_store import log_admin_action
from app.infrastructure.storage.local.auth_store import (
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
from app.infrastructure.vector.supabase.repository import list_collections
from app.shared.security.permissions import canonical_department, can_read_collection, is_admin_or_leadership

logger = logging.getLogger(__name__)

_JWT_SECRET = os.environ["JWT_SECRET_KEY"]
_JWT_ALGORITHM = os.environ.get("JWT_ALGORITHM", "HS256")
_JWT_EXPIRE_MINUTES = int(os.environ.get("JWT_EXPIRE_MINUTES", "1440"))

router = APIRouter(prefix="/auth", tags=["auth"])


def bootstrap_admin() -> None:
    # First run only: with no users yet there's no way to log in and create one, so
    # seed a single admin account from .env. Logged once so AanSensei knows to change it.
    if count_users() > 0:
        return
    email = os.environ.get("ADMIN_EMAIL", "admin@aanjsc.vn")
    password = os.environ.get("ADMIN_PASSWORD", "")
    if not password:
        logger.warning("[auth] No users exist and ADMIN_PASSWORD is not set — set it in .env and restart.")
        return
    create_user(email, password, role="admin")
    logger.warning(f"[auth] Bootstrapped admin account: {email} — change the password after first login.")


def _is_expired(user: dict) -> bool:
    expires_at = user.get("expires_at")
    return expires_at is not None and expires_at < int(time.time())


def _create_access_token(user: dict) -> str:
    payload = {
        "sub": user["id"],
        "email": user["email"],
        "role": user["role"],
        "ver": get_token_version(user["id"]),
        "exp": int(time.time()) + _JWT_EXPIRE_MINUTES * 60,
    }
    return jwt.encode(payload, _JWT_SECRET, algorithm=_JWT_ALGORITHM)


async def get_current_user(authorization: str = Header(default="")) -> dict:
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
    if _is_expired(user):
        raise HTTPException(status_code=401, detail="Tài khoản đã hết hạn — liên hệ admin để gia hạn")
    return user


async def require_admin(user: dict = Depends(get_current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return user


async def require_admin_or_executive(user: dict = Depends(get_current_user)) -> dict:
    """Renaming a shared KB folder is restricted to admins and Ban Giám đốc —
    everyone else should go through the approval workflow instead."""
    if not is_admin_or_leadership(user):
        raise HTTPException(status_code=403, detail="Admin or Ban Giám đốc access required")
    return user


async def get_collections(user: dict = Depends(get_current_user)) -> list[str] | None:
    """None means unrestricted (admin/Ban Giám đốc — sees every collection).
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


# Wrong passwords per address and account. Kept in memory, like the request limiter.
_MAX_FAILED_LOGINS = 8
_FAILED_LOGIN_WINDOW = 15 * 60
_failed_logins: dict[tuple[str, str], list[float]] = defaultdict(list)
# Checked when the email is unknown, so both cases take the same time to answer.
_UNKNOWN_USER_HASH = hash_password(os.urandom(16).hex())


@router.post("/login")
def login(body: LoginBody, request: Request):
    now = time.time()
    key = (request.client.host if request.client else "unknown", body.email.lower().strip())
    recent = [t for t in _failed_logins.pop(key, []) if now - t < _FAILED_LOGIN_WINDOW]
    if recent:
        _failed_logins[key] = recent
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
    public_user = {"id": user["id"], "email": user["email"], "role": user["role"], "created_at": user["created_at"], "department": user.get("department"), "is_department_head": user.get("is_department_head", False), "expires_at": user.get("expires_at")}
    return {"access_token": _create_access_token(user), "token_type": "bearer", "user": public_user}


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
    updated = update_user(user["id"], email=body.new_email, password=body.new_password)
    # A new password ends every other session. This one continues with a fresh token.
    return {**updated, "access_token": _create_access_token(updated)} if body.new_password else updated


def _valid_department(name: str | None) -> str | None:
    """The official spelling, so that a typo never creates a department nobody checks for."""
    if not name or not name.strip():
        return None
    department = canonical_department(name)
    if department is None:
        raise HTTPException(status_code=400, detail="Phòng ban không tồn tại")
    return department


@router.get("/users")
def get_users(_admin: dict = Depends(require_admin)):
    return list_users()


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
    log_admin_action(admin, "delete_user", user_id, target["email"])
    return {"ok": True}
