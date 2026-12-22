"""Single source of truth for who may read and manage which documents.

Every endpoint asks the functions below instead of comparing roles, departments or
sensitivity levels itself.

Reading a document needs both:
  1. its folder: shared folders are open to every signed-in user, a department folder
     (and everything under it) only to that department, admins and Ban Giám đốc;
  2. its sensitivity: public and internal follow the folder rule, confidential needs a
     department head, secret needs the head of the owning department. Admins and
     Ban Giám đốc read everything.

Managing a document (delete, move, relabel, replace the file) needs write authority over
its folder: admins and Ban Giám đốc anywhere, a department head in their own department.

Names are compared without regard to letter case, accents encoding or stray spaces, so
"hr", "HR" and " Hr " are the same department.
"""
import os
import unicodedata

# Department folders. Any other folder (default, project folders, shared resources) is
# not owned by a department. Keep in sync with DEPARTMENT_OPTIONS in the frontend.
RESTRICTED_DEPARTMENTS = {"Engineering", "Executive", "Finance", "HR", "IT", "Marketing", "Sales"}
LEADERSHIP_DEPARTMENT = "Ban Giám đốc"

# RESTRICT_BY_DEPARTMENT=false opens the internal documents of every department to all
# signed-in users, for testing. Confidential and secret documents stay restricted.
_RESTRICT_BY_DEPARTMENT = os.environ.get("RESTRICT_BY_DEPARTMENT", "true").lower() != "false"

OPEN_LEVELS = {"public", "internal"}
SENSITIVITY_LEVELS = OPEN_LEVELS | {"confidential", "secret"}


def name_key(name: str | None) -> str:
    """The form in which folder and department names are compared."""
    return " ".join(unicodedata.normalize("NFC", name or "").split()).casefold()


_DEPARTMENT_BY_KEY = {name_key(d): d for d in RESTRICTED_DEPARTMENTS | {LEADERSHIP_DEPARTMENT}}


def canonical_department(name: str | None) -> str | None:
    """The official spelling of a department, or None if there is no such department."""
    return _DEPARTMENT_BY_KEY.get(name_key(name))


def clean_collection(name: str) -> str:
    """A folder path without empty segments or stray spaces."""
    parts = (" ".join(unicodedata.normalize("NFC", p).split()) for p in (name or "").replace("\\", "/").split("/"))
    return "/".join(p for p in parts if p)


def match_collection(name: str, existing: list[str]) -> str:
    """The existing folder with this name in any letter case, or the cleaned name if it is new."""
    cleaned = clean_collection(name)
    if cleaned in existing:
        return cleaned
    return next((c for c in existing if name_key(c) == name_key(cleaned)), cleaned)


def owning_department(collection: str | None) -> str | None:
    """The department that owns a folder: the closest department name on its path. A
    subfolder such as AanJSC_Documents/HR/Contracts belongs to HR. None means shared."""
    for part in reversed((collection or "").split("/")):
        department = canonical_department(part)
        if department in RESTRICTED_DEPARTMENTS:
            return department
    return None


def is_admin_or_leadership(user: dict) -> bool:
    return user.get("role") == "admin" or canonical_department(user.get("department")) == LEADERSHIP_DEPARTMENT


def is_department_head(user: dict) -> bool:
    """Being a head only counts together with a real department."""
    return bool(user.get("is_department_head")) and canonical_department(user.get("department")) is not None


def has_write_authority(user: dict, collection: str | None) -> bool:
    if is_admin_or_leadership(user):
        return True
    owner = owning_department(collection)
    return owner is not None and is_department_head(user) and canonical_department(user.get("department")) == owner


def can_read_collection(user: dict, collection: str | None) -> bool:
    if not _RESTRICT_BY_DEPARTMENT or is_admin_or_leadership(user):
        return True
    owner = owning_department(collection)
    return owner is None or canonical_department(user.get("department")) == owner


def can_read_document(user: dict, collection: str | None, sensitivity: str | None) -> bool:
    if is_admin_or_leadership(user):
        return True
    if not can_read_collection(user, collection):
        return False
    level = name_key(sensitivity) or "internal"
    if level in OPEN_LEVELS:
        return True
    if not is_department_head(user):
        return False
    owner = owning_department(collection)
    if owner is None:
        return level == "confidential"
    # An unknown level is treated like secret.
    return canonical_department(user.get("department")) == owner
