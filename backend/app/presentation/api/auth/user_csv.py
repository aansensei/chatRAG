"""CSV helpers for admin user import and export."""
import csv
import io
import re
from datetime import datetime, timezone

from app.infrastructure.storage.local.auth_store import get_user_by_email
from app.shared.security.permissions import canonical_department

REQUIRED_COLUMNS = ("email", "role", "department")
OPTIONAL_COLUMNS = ("is_department_head", "expires_at")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_TRUE = {"1", "true", "yes", "y"}
_FALSE = {"0", "false", "no", "n", ""}
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def csv_safe_cell(value) -> str:
    """Prefix cells a spreadsheet would treat as a formula."""
    text = "" if value is None else str(value)
    if text[:1] in _FORMULA_PREFIXES:
        return "'" + text
    return text


def write_csv(headers: list[str], rows: list[list]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow([csv_safe_cell(h) for h in headers])
    for row in rows:
        writer.writerow([csv_safe_cell(cell) for cell in row])
    return buffer.getvalue()


def parse_expires_at(raw: str) -> tuple[int | None, str | None]:
    text = (raw or "").strip()
    if not text:
        return None, None
    if text.isdigit():
        return int(text), None
    try:
        day = datetime.strptime(text, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        return int(day.timestamp()), None
    except ValueError:
        return None, "expires_invalid"


def parse_bool(raw: str) -> tuple[bool | None, str | None]:
    text = (raw or "").strip().lower()
    if text in _TRUE:
        return True, None
    if text in _FALSE:
        return False, None
    return None, "bool_invalid"


def _decode_csv(data: bytes) -> str:
    for encoding in ("utf-8-sig", "cp1258", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return data.decode("latin-1", errors="replace")


def preview_user_csv(data: bytes) -> dict:
    """Validate every row. Creates nothing. Errors are codes that the UI translates."""
    text = _decode_csv(data)
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        return {"ok": False, "rows": [], "errors": ["no_header"]}
    headers = [((h or "").strip().lower()) for h in reader.fieldnames]
    missing = [name for name in REQUIRED_COLUMNS if name not in headers]
    if missing:
        return {"ok": False, "rows": [], "errors": [f"missing_columns:{', '.join(missing)}"]}

    raw_rows = []
    for index, raw in enumerate(reader, start=2):
        normalized = {((k or "").strip().lower()): (v or "").strip() for k, v in raw.items()}
        raw_rows.append((index, normalized))

    emails_in_file: dict[str, list[int]] = {}
    for index, row in raw_rows:
        email = row.get("email", "").lower()
        if email:
            emails_in_file.setdefault(email, []).append(index)

    preview_rows = []
    for index, row in raw_rows:
        errors: list[str] = []
        email = row.get("email", "").lower()
        role = row.get("role", "").lower()
        department_raw = row.get("department", "")
        head_raw = row.get("is_department_head", "")
        expires_raw = row.get("expires_at", "")

        if not email:
            errors.append("email_required")
        elif not _EMAIL_RE.match(email):
            errors.append("email_invalid")
        elif get_user_by_email(email):
            errors.append("email_exists")
        if email and len(emails_in_file.get(email, [])) > 1:
            errors.append("email_duplicated")

        if role not in ("admin", "user"):
            errors.append("role_invalid")

        department = None
        if department_raw:
            department = canonical_department(department_raw)
            if department is None:
                errors.append("department_unknown")

        is_head, head_error = parse_bool(head_raw)
        if head_error:
            errors.append(head_error)
            is_head = False
        if is_head and department is None:
            errors.append("head_needs_department")

        expires_at, expires_error = parse_expires_at(expires_raw)
        if expires_error:
            errors.append(expires_error)

        preview_rows.append({
            "line": index,
            "email": email,
            "role": role,
            "department": department if department_raw and department else (department_raw or None),
            "department_canonical": department,
            "is_department_head": bool(is_head) and department is not None,
            "expires_at": expires_at,
            "errors": errors,
            "ok": not errors,
        })

    ok = bool(preview_rows) and all(r["ok"] for r in preview_rows)
    file_errors = [] if preview_rows else ["no_rows"]
    return {"ok": ok and not file_errors, "rows": preview_rows, "errors": file_errors}
