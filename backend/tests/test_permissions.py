"""
Tests for who may read and manage which documents.
Run: python tests/test_permissions.py
"""
import os
import sys
from pathlib import Path

os.environ["RESTRICT_BY_DEPARTMENT"] = "true"
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.shared.security import permissions as p

ADMIN = {"role": "admin"}
BOARD = {"role": "user", "department": "Ban Giám đốc"}
HR_HEAD = {"role": "user", "department": "HR", "is_department_head": True}
HR = {"role": "user", "department": "HR"}
SALES_HEAD = {"role": "user", "department": "Sales", "is_department_head": True}
GUEST = {"role": "user", "department": None}
# The head flag without a department gives nothing.
LOOSE_HEAD = {"role": "user", "department": None, "is_department_head": True}

# user, folder, sensitivity, may read
READ = [
    (ADMIN, "Finance", "secret", True), (BOARD, "Finance", "secret", True),
    (HR, "HR", "internal", True), (HR, "HR", "confidential", False), (HR, "HR", "secret", False),
    (HR_HEAD, "HR", "confidential", True), (HR_HEAD, "HR", "secret", True),
    (SALES_HEAD, "HR", "internal", False), (SALES_HEAD, "HR", "confidential", False),
    (SALES_HEAD, "Shared", "confidential", True), (SALES_HEAD, "Shared", "secret", False),
    (GUEST, "Shared", "internal", True), (GUEST, "HR", "public", False), (GUEST, "Shared", "confidential", False),
    (LOOSE_HEAD, "Shared", "confidential", False),
    # letter case, spaces and subfolders do not open a department folder
    (GUEST, "hr", "internal", False), (GUEST, " Hr ", "internal", False), (GUEST, "Docs/HR/Contracts", "internal", False),
    ({"role": "user", "department": "hr"}, "Docs/HR/Contracts", "internal", True),
    (GUEST, "Shared", "Confidential", False), (GUEST, "Shared", "top-secret", False), (GUEST, "Shared", None, True),
]
WRITE = [
    (ADMIN, "Shared", True), (BOARD, "HR", True), (HR_HEAD, "Docs/hr", True), (HR_HEAD, "Sales", False),
    (HR_HEAD, "Shared", False), (HR, "HR", False), (LOOSE_HEAD, "Shared", False),
]
failures = 0


def check(name, actual, expected):
    global failures
    ok = actual == expected
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}".encode("ascii", "replace").decode())


for user, folder, level, expected in READ:
    check(f"read {expected}: {user} {folder!r} {level}", p.can_read_document(user, folder, level), expected)
for user, folder, expected in WRITE:
    check(f"manage {expected}: {user} {folder!r}", p.has_write_authority(user, folder), expected)

check("an existing folder is found in any case", p.match_collection(" docs / hr ", ["Docs/HR", "Shared"]), "Docs/HR")
check("a new folder keeps its spelling", p.match_collection("New Folder", ["Docs/HR"]), "New Folder")
check("department spelling", p.canonical_department("ban giám đốc"), "Ban Giám đốc")

p._RESTRICT_BY_DEPARTMENT = False
check("open mode shows internal documents", p.can_read_document(GUEST, "HR", "internal"), True)
check("open mode still hides confidential ones", p.can_read_document(SALES_HEAD, "HR", "confidential"), False)

print(f"\n{failures} failed")
sys.exit(1 if failures else 0)
