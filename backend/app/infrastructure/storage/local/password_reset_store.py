import os
import sqlite3
import time
import uuid
from pathlib import Path

_STORAGE_DIR = Path(os.environ.get("LOCAL_STORAGE_PATH", "./storage"))
_DB_PATH = _STORAGE_DIR / "users.db"

RESET_CODE_TTL_SECONDS = 30 * 60


def _connect() -> sqlite3.Connection:
    _STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(_DB_PATH)
    conn.execute(
        "CREATE TABLE IF NOT EXISTS password_reset_codes ("
        "id TEXT PRIMARY KEY, user_id TEXT NOT NULL, code_hash TEXT NOT NULL, "
        "expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL"
        ")"
    )
    return conn


def store_reset_code(user_id: str, code_hash: str, expires_at: int) -> dict:
    """Keep only the hash. A new code retires any unused code for the same user."""
    conn = _connect()
    try:
        now = int(time.time())
        conn.execute(
            "UPDATE password_reset_codes SET used = 1 WHERE user_id = ? AND used = 0",
            (user_id,),
        )
        code_id = str(uuid.uuid4())
        conn.execute(
            "INSERT INTO password_reset_codes (id, user_id, code_hash, expires_at, used, created_at) "
            "VALUES (?, ?, ?, ?, 0, ?)",
            (code_id, user_id, code_hash, expires_at, now),
        )
        conn.commit()
        return {"id": code_id, "user_id": user_id, "expires_at": expires_at, "used": False, "created_at": now}
    finally:
        conn.close()


def list_open_reset_codes(user_id: str) -> list[dict]:
    conn = _connect()
    try:
        rows = conn.execute(
            "SELECT id, user_id, code_hash, expires_at, used, created_at FROM password_reset_codes "
            "WHERE user_id = ? AND used = 0",
            (user_id,),
        ).fetchall()
        return [
            {"id": r[0], "user_id": r[1], "code_hash": r[2], "expires_at": r[3], "used": bool(r[4]), "created_at": r[5]}
            for r in rows
        ]
    finally:
        conn.close()


def mark_reset_code_used(code_id: str) -> bool:
    """Spend a code. False when another request already spent it."""
    conn = _connect()
    try:
        cur = conn.execute("UPDATE password_reset_codes SET used = 1 WHERE id = ? AND used = 0", (code_id,))
        conn.commit()
        return cur.rowcount == 1
    finally:
        conn.close()
