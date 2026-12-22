import os
import sqlite3
import time
import uuid
from pathlib import Path

from passlib.context import CryptContext

_STORAGE_DIR = Path(os.environ.get("LOCAL_STORAGE_PATH", "./storage"))
_DB_PATH = _STORAGE_DIR / "users.db"

_pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def _connect() -> sqlite3.Connection:
    _STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(_DB_PATH)
    conn.execute(
        "CREATE TABLE IF NOT EXISTS users ("
        "id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, "
        "role TEXT NOT NULL DEFAULT 'user', created_at INTEGER NOT NULL"
        ")"
    )
    existing_cols = {row[1] for row in conn.execute("PRAGMA table_info(users)").fetchall()}
    if "department" not in existing_cols:
        conn.execute("ALTER TABLE users ADD COLUMN department TEXT")
    if "is_department_head" not in existing_cols:
        conn.execute("ALTER TABLE users ADD COLUMN is_department_head INTEGER NOT NULL DEFAULT 0")
    if "expires_at" not in existing_cols:
        conn.execute("ALTER TABLE users ADD COLUMN expires_at INTEGER")
    # Written into every login token. Raising it ends all sessions of that user.
    if "token_version" not in existing_cols:
        conn.execute("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0")
    return conn


def hash_password(password: str) -> str:
    return _pwd_context.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    return _pwd_context.verify(password, password_hash)


def create_user(email: str, password: str, role: str = "user", department: str | None = None, is_department_head: bool = False, expires_at: int | None = None) -> dict:
    conn = _connect()
    try:
        user_id = str(uuid.uuid4())
        created_at = int(time.time())
        conn.execute(
            "INSERT INTO users (id, email, password_hash, role, created_at, department, is_department_head, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (user_id, email.lower().strip(), hash_password(password), role, created_at, department, int(is_department_head), expires_at),
        )
        conn.commit()
        return {"id": user_id, "email": email.lower().strip(), "role": role, "created_at": created_at, "department": department, "is_department_head": is_department_head, "expires_at": expires_at}
    finally:
        conn.close()


def get_user_by_email(email: str) -> dict | None:
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT id, email, password_hash, role, created_at, department, is_department_head, expires_at FROM users WHERE email = ?",
            (email.lower().strip(),),
        ).fetchone()
        if not row:
            return None
        return {"id": row[0], "email": row[1], "password_hash": row[2], "role": row[3], "created_at": row[4], "department": row[5], "is_department_head": bool(row[6]), "expires_at": row[7]}
    finally:
        conn.close()


def get_user_by_id(user_id: str) -> dict | None:
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT id, email, role, created_at, department, is_department_head, expires_at FROM users WHERE id = ?", (user_id,)
        ).fetchone()
        if not row:
            return None
        return {"id": row[0], "email": row[1], "role": row[2], "created_at": row[3], "department": row[4], "is_department_head": bool(row[5]), "expires_at": row[6]}
    finally:
        conn.close()


def get_token_version(user_id: str) -> int:
    conn = _connect()
    try:
        row = conn.execute("SELECT token_version FROM users WHERE id = ?", (user_id,)).fetchone()
        return row[0] if row else 0
    finally:
        conn.close()


def list_users() -> list[dict]:
    conn = _connect()
    try:
        rows = conn.execute(
            "SELECT id, email, role, created_at, department, is_department_head, expires_at FROM users ORDER BY created_at ASC"
        ).fetchall()
        return [{"id": r[0], "email": r[1], "role": r[2], "created_at": r[3], "department": r[4], "is_department_head": bool(r[5]), "expires_at": r[6]} for r in rows]
    finally:
        conn.close()


def update_user(user_id: str, email: str | None = None, password: str | None = None) -> dict | None:
    conn = _connect()
    try:
        sets: list[str] = []
        params: list[str] = []
        if email is not None:
            sets.append("email = ?")
            params.append(email.lower().strip())
        if password is not None:
            sets.append("token_version = token_version + 1")
            sets.append("password_hash = ?")
            params.append(hash_password(password))
        if not sets:
            return get_user_by_id(user_id)
        params.append(user_id)
        conn.execute(f"UPDATE users SET {', '.join(sets)} WHERE id = ?", params)
        conn.commit()
        return get_user_by_id(user_id)
    finally:
        conn.close()


def set_user_department(user_id: str, department: str | None) -> dict | None:
    """Moving to another department ends the head role, which was given for the old one."""
    conn = _connect()
    try:
        conn.execute(
            "UPDATE users SET is_department_head = CASE WHEN department IS ? THEN is_department_head ELSE 0 END, "
            "department = ? WHERE id = ?",
            (department, department, user_id),
        )
        conn.commit()
        return get_user_by_id(user_id)
    finally:
        conn.close()


def set_user_expiry(user_id: str, expires_at: int | None) -> dict | None:
    conn = _connect()
    try:
        conn.execute("UPDATE users SET expires_at = ? WHERE id = ?", (expires_at, user_id))
        conn.commit()
        return get_user_by_id(user_id)
    finally:
        conn.close()


def set_department_head(user_id: str, is_department_head: bool) -> dict | None:
    conn = _connect()
    try:
        conn.execute("UPDATE users SET is_department_head = ? WHERE id = ?", (int(is_department_head), user_id))
        conn.commit()
        return get_user_by_id(user_id)
    finally:
        conn.close()


def delete_user(user_id: str) -> int:
    conn = _connect()
    try:
        cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()


def count_users() -> int:
    conn = _connect()
    try:
        return conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    finally:
        conn.close()
