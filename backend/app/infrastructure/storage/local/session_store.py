import os
import sqlite3
import time
import uuid
from pathlib import Path

_STORAGE_DIR = Path(os.environ.get("LOCAL_STORAGE_PATH", "./storage"))
_DB_PATH = _STORAGE_DIR / "users.db"


def _connect() -> sqlite3.Connection:
    _STORAGE_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(_DB_PATH)
    conn.execute(
        "CREATE TABLE IF NOT EXISTS login_sessions ("
        "id TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, "
        "last_activity INTEGER NOT NULL, user_agent TEXT, client_label TEXT, "
        "revoked INTEGER NOT NULL DEFAULT 0"
        ")"
    )
    return conn


def _row_to_dict(row) -> dict:
    return {
        "id": row[0],
        "user_id": row[1],
        "created_at": row[2],
        "last_activity": row[3],
        "user_agent": row[4],
        "client_label": row[5],
        "revoked": bool(row[6]),
    }


def create_session(user_id: str, user_agent: str | None, client_label: str) -> dict:
    conn = _connect()
    try:
        session_id = str(uuid.uuid4())
        now = int(time.time())
        conn.execute(
            "INSERT INTO login_sessions (id, user_id, created_at, last_activity, user_agent, client_label, revoked) "
            "VALUES (?, ?, ?, ?, ?, ?, 0)",
            (session_id, user_id, now, now, user_agent or "", client_label),
        )
        conn.commit()
        return {
            "id": session_id,
            "user_id": user_id,
            "created_at": now,
            "last_activity": now,
            "user_agent": user_agent or "",
            "client_label": client_label,
            "revoked": False,
        }
    finally:
        conn.close()


def get_active_session(session_id: str, user_id: str) -> dict | None:
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT id, user_id, created_at, last_activity, user_agent, client_label, revoked "
            "FROM login_sessions WHERE id = ? AND user_id = ? AND revoked = 0",
            (session_id, user_id),
        ).fetchone()
        return _row_to_dict(row) if row else None
    finally:
        conn.close()


def touch_session(session_id: str) -> None:
    conn = _connect()
    try:
        conn.execute(
            "UPDATE login_sessions SET last_activity = ? WHERE id = ? AND revoked = 0",
            (int(time.time()), session_id),
        )
        conn.commit()
    finally:
        conn.close()


def list_sessions(user_id: str) -> list[dict]:
    conn = _connect()
    try:
        rows = conn.execute(
            "SELECT id, user_id, created_at, last_activity, user_agent, client_label, revoked "
            "FROM login_sessions WHERE user_id = ? AND revoked = 0 ORDER BY last_activity DESC",
            (user_id,),
        ).fetchall()
        return [_row_to_dict(r) for r in rows]
    finally:
        conn.close()


def revoke_session(session_id: str, user_id: str) -> bool:
    conn = _connect()
    try:
        cur = conn.execute(
            "UPDATE login_sessions SET revoked = 1 WHERE id = ? AND user_id = ? AND revoked = 0",
            (session_id, user_id),
        )
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()


def revoke_other_sessions(user_id: str, keep_session_id: str) -> int:
    conn = _connect()
    try:
        cur = conn.execute(
            "UPDATE login_sessions SET revoked = 1 WHERE user_id = ? AND id != ? AND revoked = 0",
            (user_id, keep_session_id),
        )
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()


def revoke_all_sessions(user_id: str) -> int:
    conn = _connect()
    try:
        cur = conn.execute(
            "UPDATE login_sessions SET revoked = 1 WHERE user_id = ? AND revoked = 0",
            (user_id,),
        )
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()
