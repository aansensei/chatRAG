"""
Tests for password reset, CSV user import, and login sessions.
Run: python tests/test_accounts.py
"""
import os
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

STORAGE = tempfile.mkdtemp()
os.environ.update(JWT_SECRET_KEY="test-only", LOCAL_STORAGE_PATH=STORAGE, RESTRICT_BY_DEPARTMENT="true")
sys.path.insert(0, str(Path(__file__).parent.parent))

from fastapi import FastAPI
from fastapi.testclient import TestClient
from jose import jwt

from app.infrastructure.storage.local import auth_store
from app.infrastructure.storage.local.password_reset_store import list_open_reset_codes, mark_reset_code_used, store_reset_code
from app.presentation.api import auth
from app.presentation.api.auth.user_csv import csv_safe_cell, write_csv

app = FastAPI()
app.include_router(auth.router)
client = TestClient(app)

PASSWORD = "sample-pass-1"
auth_store.create_user("admin@test.local", PASSWORD, "admin")
auth_store.create_user("hr@test.local", PASSWORD, "user", "HR")
HR_ID = auth_store.get_user_by_email("hr@test.local")["id"]

failures = 0


def check(name, actual, expected):
    global failures
    ok = actual == expected
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + ("" if ok else f"  got {actual!r}, want {expected!r}"))


def login(email, password=PASSWORD, ua="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0"):
    return client.post("/auth/login", json={"email": email, "password": password}, headers={"User-Agent": ua})


def auth_header(token):
    return {"Authorization": f"Bearer {token}"}


admin_token = login("admin@test.local").json()["access_token"]
hr_token = login("hr@test.local").json()["access_token"]

# PATCH /auth/me returns a new access token the client must save.
changed = client.patch("/auth/me", headers=auth_header(hr_token), json={"current_password": PASSWORD, "new_password": "sample-pass-2"})
check("password change succeeds", changed.status_code, 200)
check("password change returns a new access_token", "access_token" in changed.json(), True)
check("the old token stops working", client.get("/auth/me", headers=auth_header(hr_token)).status_code, 401)
hr_token = changed.json()["access_token"]
check("the new token keeps the current session", client.get("/auth/me", headers=auth_header(hr_token)).status_code, 200)
PASSWORD_HR = "sample-pass-2"

# Reset code is stored hashed, single use, and expires.
issued = client.post(f"/auth/users/{HR_ID}/reset-code", headers=auth_header(admin_token))
check("admin can issue a reset code", issued.status_code, 200)
code = issued.json()["code"]
conn = sqlite3.connect(Path(STORAGE) / "users.db")
stored = conn.execute("SELECT code_hash, used, expires_at FROM password_reset_codes WHERE user_id = ?", (HR_ID,)).fetchone()
conn.close()
check("the reset code is not stored in plain text", stored[0] != code and code not in stored[0], True)
check("the stored value is a password hash", stored[0].startswith("$2"), True)
check("a fresh code is unused", stored[1], 0)
check("the code expires in 30 minutes", 29 * 60 <= stored[2] - int(time.time()) <= 30 * 60, True)

other_token = login("hr@test.local", PASSWORD_HR).json()["access_token"]
reset = client.post("/auth/reset-password", json={"email": "hr@test.local", "code": code, "new_password": "sample-pass-3"})
check("a valid reset code sets the password", reset.status_code, 200)
check("reset ends the previous session", client.get("/auth/me", headers=auth_header(hr_token)).status_code, 401)
check("reset ends the other device too", client.get("/auth/me", headers=auth_header(other_token)).status_code, 401)
check("the same code cannot be used twice", client.post("/auth/reset-password", json={"email": "hr@test.local", "code": code, "new_password": "sample-pass-4"}).status_code, 401)
check("the new password logs in", login("hr@test.local", "sample-pass-3").status_code, 200)
PASSWORD_HR = "sample-pass-3"

expired = client.post(f"/auth/users/{HR_ID}/reset-code", headers=auth_header(admin_token)).json()
conn = sqlite3.connect(Path(STORAGE) / "users.db")
conn.execute("UPDATE password_reset_codes SET expires_at = ? WHERE user_id = ? AND used = 0", (int(time.time()) - 1, HR_ID))
conn.commit()
conn.close()
check("an expired code is rejected", client.post("/auth/reset-password", json={"email": "hr@test.local", "code": expired["code"], "new_password": "sample-pass-5"}).status_code, 401)

# Rate limit: five codes per admin in 15 minutes, then 429. Two were already issued.
for _ in range(3):
    client.post(f"/auth/users/{HR_ID}/reset-code", headers=auth_header(admin_token))
limited = client.post(f"/auth/users/{HR_ID}/reset-code", headers=auth_header(admin_token))
check("reset code generation is rate limited", limited.status_code, 429)

# Reset use is also rate limited after repeated bad codes.
for _ in range(auth._MAX_RESET_ATTEMPTS):
    client.post("/auth/reset-password", json={"email": "hr@test.local", "code": "WRONGCOD", "new_password": "sample-pass-5"})
check("reset code use is rate limited", client.post("/auth/reset-password", json={"email": "hr@test.local", "code": "WRONGCOD", "new_password": "sample-pass-5"}).status_code, 429)

# CSV preview reports row errors and creates nothing.
before = len(auth_store.list_users())
bad_csv = (
    "email,role,department,is_department_head\n"
    "new.hr@test.local,user,hr,true\n"
    "bad.dept@test.local,user,Finanse,false\n"
    "dup@test.local,user,Sales,false\n"
    "dup@test.local,user,Sales,false\n"
    "admin@test.local,user,IT,false\n"
    "no-at,user,HR,false\n"
)
preview = client.post("/auth/users/import/preview", headers=auth_header(admin_token), files={"file": ("users.csv", bad_csv, "text/csv")})
check("preview succeeds as a response", preview.status_code, 200)
body = preview.json()
check("preview does not accept a file with row errors", body["ok"], False)
check("preview creates nothing", len(auth_store.list_users()), before)
errors_by_email = {row["email"]: row["errors"] for row in body["rows"]}
check("an unknown department is a row error", any("department" in e for e in errors_by_email["bad.dept@test.local"]), True)
check("a duplicate email in the file is a row error", any("duplicated" in e for e in errors_by_email["dup@test.local"]), True)
check("an email that already exists is a row error", any("email_exists" in e for e in errors_by_email["admin@test.local"]), True)
good_row = next(row for row in body["rows"] if row["email"] == "new.hr@test.local")
check("department names are canonicalized", good_row["department_canonical"], "HR")
check("a known department in any case is accepted", good_row["ok"], True)

confirm_bad = client.post("/auth/users/import/confirm", headers=auth_header(admin_token), files={"file": ("users.csv", bad_csv, "text/csv")})
check("confirm refuses a file that still has errors", confirm_bad.status_code, 400)
check("a refused confirm still creates nothing", len(auth_store.list_users()), before)

good_csv = (
    "email,role,department,is_department_head\n"
    "import.hr@test.local,user, hr ,true\n"
    "import.guest@test.local,user,,false\n"
)
preview_ok = client.post("/auth/users/import/preview", headers=auth_header(admin_token), files={"file": ("users.csv", good_csv, "text/csv")}).json()
check("a clean file passes preview", preview_ok["ok"], True)
check("preview still creates nothing", len(auth_store.list_users()), before)
created = client.post("/auth/users/import/confirm", headers=auth_header(admin_token), files={"file": ("users.csv", good_csv, "text/csv")})
check("confirm creates the users", created.status_code, 200)
imported = {row["email"]: row for row in created.json()["created"]}
check("imported department uses the official spelling", imported["import.hr@test.local"]["department"], "HR")
check("imported users must change the temporary password", imported["import.hr@test.local"]["must_change_password"], True)
temp = imported["import.hr@test.local"]["temporary_password"]
first_login = login("import.hr@test.local", temp).json()
check("login reports that the password must be changed", first_login["user"]["must_change_password"], True)

temp_header = auth_header(first_login["access_token"])
check("a temporary password can read its own profile", client.get("/auth/me", headers=temp_header).status_code, 200)
check("a temporary password cannot use anything else", client.get("/auth/sessions", headers=temp_header).status_code, 403)
reused = client.patch("/auth/me", headers=temp_header, json={"current_password": temp, "new_password": temp})
check("the temporary password cannot be kept", reused.status_code, 400)
own = client.patch("/auth/me", headers=temp_header, json={"current_password": temp, "new_password": "sample-pass-9"})
check("choosing a new password opens the account", client.get("/auth/sessions", headers=auth_header(own.json()["access_token"])).status_code, 200)
check("the export prefixes formula cells", csv_safe_cell("=1+1"), "'=1+1")
check("plus, minus and at signs are prefixed too", [csv_safe_cell("+a"), csv_safe_cell("-a"), csv_safe_cell("@a")], ["'+a", "'-a", "'@a"])
exported = write_csv(["email", "temporary_password"], [["=cmd@test.local", "+secret"]])
check("written CSV escapes formula cells", "'=cmd@test.local" in exported and "'+secret" in exported, True)
users_export = client.get("/auth/users/export", headers=auth_header(admin_token))
check("the users export is CSV", users_export.status_code, 200)
check("the users export starts with a header", users_export.text.splitlines()[0].startswith("email,role,department"), True)

# Sessions: list, end one, and reject a revoked session on the next request.
phone = login("admin@test.local", ua="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1").json()["access_token"]
laptop = login("admin@test.local", ua="Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0").json()["access_token"]
listed = client.get("/auth/sessions", headers=auth_header(laptop)).json()
check("the session list includes last activity", all("last_activity" in row and "client_label" in row for row in listed), True)
check("the current session is marked", any(row["current"] for row in listed), True)
phone_payload = jwt.decode(phone, "test-only", algorithms=["HS256"])
ended = client.delete(f"/auth/sessions/{phone_payload['sid']}", headers=auth_header(laptop))
check("ending one session succeeds", ended.status_code, 200)
check("a revoked session is rejected on the next request", client.get("/auth/me", headers=auth_header(phone)).status_code, 401)
check("the other session still works", client.get("/auth/me", headers=auth_header(laptop)).status_code, 200)

check("an iPhone is not labelled as macOS", auth._client_label("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1"), "Safari on iOS")

stale = jwt.decode(login("admin@test.local").json()["access_token"], "test-only", algorithms=["HS256"])["sid"]
conn = sqlite3.connect(Path(STORAGE) / "users.db")
conn.execute("UPDATE login_sessions SET last_activity = ? WHERE id = ?", (int(time.time()) - auth._JWT_EXPIRE_MINUTES * 60 - 60, stale))
conn.commit()
conn.close()
listed_ids = [row["id"] for row in client.get("/auth/sessions", headers=auth_header(laptop)).json()]
check("a session whose token has expired is not listed", stale in listed_ids, False)

store_reset_code(HR_ID, "unused-hash", int(time.time()) + 60)
open_id = list_open_reset_codes(HR_ID)[0]["id"]
check("a reset code can be spent only once", [mark_reset_code_used(open_id), mark_reset_code_used(open_id)], [True, False])

# A token issued without a session id is treated as ended.
legacy = jwt.encode({"sub": auth_store.get_user_by_email("admin@test.local")["id"], "email": "admin@test.local", "role": "admin", "ver": auth_store.get_token_version(auth_store.get_user_by_email("admin@test.local")["id"]), "exp": int(time.time()) + 3600}, "test-only", algorithm="HS256")
check("a token with no session id is rejected", client.get("/auth/me", headers=auth_header(legacy)).status_code, 401)

print(f"\n{failures} failed")
sys.exit(1 if failures else 0)
