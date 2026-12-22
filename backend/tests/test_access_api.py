"""
Tests the document and login endpoints as different users, with an in-memory document list.
Run: python tests/test_access_api.py
"""
import os
import sys
import tempfile
from pathlib import Path

STORAGE = tempfile.mkdtemp()
os.environ.update(JWT_SECRET_KEY="test-only", LOCAL_STORAGE_PATH=STORAGE, RESTRICT_BY_DEPARTMENT="true")
sys.path.insert(0, str(Path(__file__).parent.parent))

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.infrastructure.storage.local import auth_store
from app.presentation.api import auth, chat, ingest

DOCS = {}
JOBS = {}
PUBLISHED = []


def reset():
    DOCS.clear()
    for doc_id, folder, level in (("hr", "HR", "internal"), ("hr-secret", "HR", "secret"), ("sales", "Sales", "internal"),
                                  ("shared", "Shared", "internal"), ("shared-conf", "Shared", "confidential")):
        path = Path(STORAGE) / f"{doc_id}.txt"
        path.write_text(doc_id)
        DOCS[doc_id] = {"document_id": doc_id, "collection": folder, "sensitivity": level, "source": f"{doc_id}.txt", "file_path": str(path)}


def folders():
    return [{"name": c, "doc_count": 1} for c in sorted({d["collection"] for d in DOCS.values()})]


def access_of(doc_id):
    d = DOCS.get(doc_id)
    return d and {"collection": d["collection"], "sensitivity": d["sensitivity"], "filename": d["source"]}


def same_name(folder, filename, exclude_document_id=None):
    return [i for i, d in DOCS.items() if d["collection"] == folder and d["source"] == filename and i != exclude_document_id]


auth.list_collections = ingest.list_collections = folders
ingest.list_documents = lambda cols=None: [d for d in DOCS.values() if not cols or d["collection"] in cols]
ingest.get_document_access = access_of
ingest.get_document_file_path = lambda i: DOCS[i]["file_path"]
ingest.delete_document = lambda i: DOCS.pop(i, None)
ingest.move_document_collection = lambda i, c: DOCS[i].update(collection=c)
ingest.set_document_sensitivity = lambda i, s: DOCS[i].update(sensitivity=s) or 1
ingest.relink_document_file = lambda i, p: 1
ingest.find_duplicate_document = lambda c, h: None
ingest.find_documents_by_filename = same_name
ingest.publish = lambda q, m: PUBLISHED.append(m)
ingest.set_job_status = lambda job_id, **k: JOBS.setdefault(job_id, {}).update({a: b for a, b in k.items() if b is not None})
ingest.get_job_status = lambda job_id: JOBS.get(job_id, {})
asked = {}


def fake_ask(question, active, hybrid, model, api_key, history, notes, user_id, can_see, effort):
    asked.update(folders=active, can_see=can_see)
    yield 'data: {"type": "done"}\n\n'


chat.stream_ask = fake_ask

app = FastAPI()
for router in (auth.router, chat.router, ingest.router):
    app.include_router(router)
client = TestClient(app)
PASSWORD = "sample-pass-1"
for name, role, department, head in (("admin", "admin", None, False), ("hrhead", "user", "HR", True), ("hr", "user", "HR", False),
                                     ("saleshead", "user", "Sales", True), ("guest", "user", None, False)):
    auth_store.create_user(f"{name}@test.local", PASSWORD, role, department, head)


def login(name, password=PASSWORD):
    return client.post("/auth/login", json={"email": f"{name}@test.local", "password": password})


TOKENS = {n: login(n).json()["access_token"] for n in ("admin", "hrhead", "hr", "saleshead", "guest")}
failures = 0


def call(name, method, url, **kwargs):
    return client.request(method, url, headers={"Authorization": f"Bearer {TOKENS[name]}"}, **kwargs)


def check(name, actual, expected):
    global failures
    ok = actual == expected
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + ("" if ok else f"  got {actual!r}, want {expected!r}"))


def ids(name):
    return sorted(d["document_id"] for d in call(name, "GET", "/ingest/documents").json())


reset()
check("guest sees shared documents only", ids("guest"), ["shared"])
check("hr member sees internal hr documents", ids("hr"), ["hr", "shared"])
check("hr head sees secret hr documents", ids("hrhead"), ["hr", "hr-secret", "shared", "shared-conf"])
check("admin sees everything", len(ids("admin")), 5)
check("no server path in the list", "file_path" in call("admin", "GET", "/ingest/documents").json()[0], False)
check("guest does not learn folder names", [c["name"] for c in call("guest", "GET", "/ingest/collections").json()], ["Shared"])

for who, doc, code in (("guest", "hr", 404), ("saleshead", "hr", 404), ("hr", "hr-secret", 404), ("guest", "shared-conf", 404),
                       ("hr", "hr", 200), ("hrhead", "hr-secret", 200), ("guest", "missing", 404)):
    check(f"{who} opens the file of {doc}", call(who, "GET", f"/ingest/documents/{doc}/file").status_code, code)

move = lambda who, doc, to: call(who, "PATCH", f"/ingest/documents/{doc}/collection", json={"collection": to}).status_code
check("guest cannot move a shared document", move("guest", "shared", "Sales"), 403)
check("guest cannot move a hidden document", move("guest", "hr", "Shared"), 404)
check("a head cannot publish outside the department", move("hrhead", "hr", "Shared"), 403)
check("admin moves into the existing folder in any case", (move("admin", "shared", "sales"), DOCS["shared"]["collection"]), (200, "Sales"))
reset()

upload = lambda who, folder, name="new.pdf": call(who, "POST", "/ingest/upload", data={"collection": folder}, files={"file": (name, b"x" * 40)})
check("guest cannot upload into a department", upload("guest", "HR").status_code, 403)
check("letter case does not get around that", upload("guest", "hr").status_code, 403)
check("an upload lands in the existing folder", (upload("hr", "hr").status_code, PUBLISHED[-1]["collection"]), (200, "HR"))
upload("hr", "HR", "hr.txt".replace(".txt", ".pdf"))
DOCS["hr"]["source"] = "plan.pdf"
job = upload("hr", "HR", "plan.pdf").json()
check("a member's new version does not remove the old one", PUBLISHED[-1]["replaces_document_ids"], [])
upload("hrhead", "HR", "plan.pdf")
check("a head's new version replaces it", PUBLISHED[-1]["replaces_document_ids"], ["hr"])
check("another user cannot see the job", call("guest", "GET", f"/ingest/jobs/{job['job_id']}").status_code, 404)
check("another user cannot cancel the job", call("guest", "DELETE", f"/ingest/jobs/{job['job_id']}").status_code, 404)
check("the uploader sees the job", call("hr", "GET", f"/ingest/jobs/{job['job_id']}").status_code, 200)

request = next(r for r in call("hrhead", "GET", "/ingest/rename-requests").json() if r["document_id"] == job["document_id"])
approve = lambda who, r: call(who, "POST", f"/ingest/rename-requests/{r['id']}/approve").status_code
check("an unfinished upload cannot be approved", approve("hrhead", request), 409)
DOCS[job["document_id"]] = {**DOCS["hr"], "document_id": job["document_id"]}
check("another head cannot approve", approve("saleshead", request), 403)
check("approving retires the old version", (approve("hrhead", request), "hr" in DOCS, job["document_id"] in DOCS), (200, False, True))
reset()

ask_delete = lambda who, body: call(who, "POST", "/ingest/delete-requests", json=body)
check("a request for a hidden document is refused", ask_delete("saleshead", {"collection": "Sales", "document_id": "hr"}).status_code, 404)
forged = ask_delete("hr", {"collection": "Sales", "document_id": "hr"}).json()
check("the folder in a request comes from the document", forged["collection"], "HR")
check("the wrong head cannot approve it", (approve("saleshead", forged), "hr" in DOCS), (403, True))
check("a member cannot delete", call("hr", "DELETE", "/ingest/documents/hr").status_code, 403)
check("a member cannot lower the sensitivity", call("hr", "PATCH", "/ingest/documents/hr/sensitivity", json={"sensitivity": "public"}).status_code, 403)
check("a member cannot replace the file", call("hr", "POST", "/ingest/documents/hr/relink", files={"file": ("a.pdf", b"x")}).status_code, 403)

chat_as = lambda who, cols=None: call(who, "POST", "/chat", json={"question": "hi", "collections": cols}).status_code and asked["folders"]
check("a question stays inside the allowed folders", chat_as("guest"), ["Shared", "default"])
check("a folder is found in any case", chat_as("hr", ["hr"]), ["HR"])
check("a forbidden folder gives nothing", chat_as("guest", ["HR"]), ["__no_access__"])
secret = {"collection": "HR", "metadata": {"sensitivity": "secret"}}
chat_as("hr")
check("secret excerpts are hidden from members", asked["can_see"](secret), False)
chat_as("hrhead")
check("and visible to the head", asked["can_see"](secret), True)

new = call("hr", "PATCH", "/auth/me", json={"current_password": PASSWORD, "new_password": "sample-pass-2"}).json()
check("a new password ends old sessions", call("hr", "GET", "/auth/me").status_code, 401)
TOKENS["hr"] = new["access_token"]
check("and keeps the current one", call("hr", "GET", "/auth/me").status_code, 200)
sales = auth_store.get_user_by_email("saleshead@test.local")["id"]
moved = call("admin", "PATCH", f"/auth/users/{sales}/department", json={"department": "finance"}).json()
check("a new department ends the head role", (moved["department"], moved["is_department_head"]), ("Finance", False))
check("an unknown department is refused", call("admin", "PATCH", f"/auth/users/{sales}/department", json={"department": "Finanse"}).status_code, 400)
check("emails work in any case", login("GUEST").status_code, 200)
codes = [login("guest", "wrong").status_code for _ in range(auth._MAX_FAILED_LOGINS + 1)]
check("guessing a password is stopped", (codes[0], codes[-1], login("guest").status_code), (401, 429, 429))

print(f"\n{failures} failed")
sys.exit(1 if failures else 0)
