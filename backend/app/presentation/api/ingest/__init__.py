import hashlib
import os
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.infrastructure.queue.redis.publisher import publish, set_job_status, get_job_status
from app.infrastructure.storage.local.admin_audit_store import log_admin_action
from app.infrastructure.storage.local.rename_requests_store import (
    create_request, get_request, list_requests, resolve_request,
)
from app.infrastructure.vector.supabase.repository import (
    list_documents, delete_document, list_collections,
    rename_collection, delete_collection_docs, move_document_collection,
    get_document_file_path, relink_document_file, get_document_access,
    set_document_sensitivity, find_duplicate_document, find_documents_by_filename,
)
from app.presentation.api.auth import get_collections, get_current_user, require_admin_or_executive
from app.shared.security.permissions import (
    canonical_department, can_read_collection, can_read_document, clean_collection,
    has_write_authority, is_admin_or_leadership, is_department_head, match_collection, owning_department,
)

router = APIRouter(prefix="/ingest", tags=["ingest"], dependencies=[Depends(get_current_user)])

STORAGE_PATH = Path(os.environ.get("LOCAL_STORAGE_PATH", "./storage"))
ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".tiff", ".bmp", ".docx", ".xlsx", ".csv"}
MAX_UPLOAD_BYTES = int(os.environ.get("MAX_UPLOAD_MB", "50")) * 1024 * 1024
ALLOWED_SENSITIVITY = {"public", "internal", "confidential", "secret"}


@router.post("/upload")
async def upload(
    file: UploadFile = File(...),
    collection: str = Form(default="default"),
    sensitivity: str = Form(default="internal"),
    force: bool = Form(default=False),
    user: dict = Depends(get_current_user),
):
    ext = Path(file.filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail=f"File type {ext} not supported")
    if sensitivity not in ALLOWED_SENSITIVITY:
        raise HTTPException(status_code=400, detail=f"sensitivity must be one of {sorted(ALLOWED_SENSITIVITY)}")
    collection = _existing_folder(collection) or "default"
    if not can_read_collection(user, collection):
        raise HTTPException(status_code=403, detail="Không có quyền tải tài liệu vào thư mục này")
    has_authority = has_write_authority(user, collection)

    job_id = str(uuid.uuid4())
    document_id = str(uuid.uuid4())

    STORAGE_PATH.mkdir(parents=True, exist_ok=True)
    file_path = STORAGE_PATH / f"{job_id}{ext}"

    # Read in chunks and abort as soon as the cap is exceeded, instead of buffering
    # an arbitrarily large upload fully into memory before checking its size.
    content = bytearray()
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        content.extend(chunk)
        if len(content) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"File quá lớn (giới hạn {MAX_UPLOAD_BYTES // (1024 * 1024)}MB)",
            )

    content_hash = hashlib.sha256(bytes(content)).hexdigest()
    if not force:
        existing = find_duplicate_document(collection, content_hash)
        if existing:
            raise HTTPException(
                status_code=409,
                detail={
                    "message": "duplicate",
                    "document_id": existing["document_id"],
                    "filename": existing["filename"],
                },
            )

    file_path.write_bytes(bytes(content))

    # Same filename, different content (an edited re-upload, not a byte-identical
    # duplicate) — the old version's chunks would otherwise linger in the KB
    # forever alongside the new ones, answering questions with stale info. Mark
    # it for cleanup once the new version's chunks are confirmed persisted (see
    # embedding_worker.py) rather than deleting it up front, so a failed
    # re-upload doesn't leave zero copies of the document behind.
    # Without authority over the folder the old version stays until a reviewer approves the new one.
    replaces_document_ids = (
        find_documents_by_filename(collection, file.filename, exclude_document_id=document_id) if has_authority else []
    )

    set_job_status(job_id, status="queued", step="ocr", progress=0, owner=user["id"])
    publish("queue:ocr", {
        "job_id": job_id,
        "document_id": document_id,
        "file_path": str(file_path),
        "original_filename": file.filename,
        "collection": collection,
        "sensitivity": sensitivity,
        "content_hash": content_hash,
        "replaces_document_ids": replaces_document_ids,
    })

    # Uploads go live immediately (no upload-blocking review), but anyone without
    # direct authority over this folder still needs someone to sign off after the
    # fact — rejecting removes the document again.
    if not has_authority:
        create_request(user["id"], user["email"], "add", collection, document_id=document_id, filename=file.filename)

    return {"job_id": job_id, "document_id": document_id, "status": "queued"}


def _own_job(job_id: str, user: dict) -> dict:
    """An upload job is visible to the person who started it and to admins."""
    status = get_job_status(job_id)
    if not status or (status.get("owner") != user["id"] and user["role"] != "admin"):
        raise HTTPException(status_code=404, detail="Job not found")
    return {k: v for k, v in status.items() if k != "owner"}


@router.get("/jobs/{job_id}")
def job_status(job_id: str, user: dict = Depends(get_current_user)):
    return _own_job(job_id, user)


@router.delete("/jobs/{job_id}")
def cancel_job(job_id: str, user: dict = Depends(get_current_user)):
    status = _own_job(job_id, user)
    if status.get("status") in ("completed", "failed"):
        raise HTTPException(status_code=409, detail="Job already finished")
    set_job_status(job_id, status="failed", error="Cancelled by user")
    return {"ok": True}


@router.get("/documents")
def documents(collections: list[str] | None = Depends(get_collections), user: dict = Depends(get_current_user)):
    # The path on the server's disk stays on the server.
    return [
        {k: v for k, v in d.items() if k != "file_path"}
        for d in list_documents(collections) if can_read_document(user, d.get("collection"), d.get("sensitivity"))
    ]


def _document_or_404(document_id: str, user: dict) -> dict:
    """Where a document is filed and how sensitive it is. A document the user may not read
    looks the same as one that does not exist."""
    access = get_document_access(document_id)
    if not access or not can_read_document(user, access["collection"], access["sensitivity"]):
        raise HTTPException(status_code=404, detail="Document not found")
    return access


def _managed_document(document_id: str, user: dict, detail: str) -> dict:
    access = _document_or_404(document_id, user)
    if not has_write_authority(user, access["collection"]):
        raise HTTPException(status_code=403, detail=detail)
    return access


def _existing_folder(name: str) -> str:
    """The folder to use for a name typed or sent in any letter case."""
    return match_collection(name, ["default"] + [c["name"] for c in list_collections()])


def _log(user: dict, action: str, **details) -> None:
    log_admin_action(user, action, details=details)


@router.delete("/documents/{document_id}")
def delete_doc(document_id: str, user: dict = Depends(get_current_user)):
    access = _managed_document(document_id, user, "Không có quyền xóa trực tiếp, hãy gửi yêu cầu xóa")
    delete_document(document_id)
    _log(user, "delete_document", document_id=document_id, filename=access["filename"], collection=access["collection"])
    return {"ok": True}


class SensitivityBody(BaseModel):
    sensitivity: str


@router.patch("/documents/{document_id}/sensitivity")
def update_document_sensitivity(document_id: str, body: SensitivityBody, user: dict = Depends(get_current_user)):
    if body.sensitivity not in ALLOWED_SENSITIVITY:
        raise HTTPException(status_code=400, detail=f"sensitivity must be one of {sorted(ALLOWED_SENSITIVITY)}")
    access = _managed_document(document_id, user, "Không có quyền đổi mức độ bảo mật tài liệu này")
    affected = set_document_sensitivity(document_id, body.sensitivity)
    _log(user, "change_sensitivity", document_id=document_id, filename=access["filename"],
         before=access["sensitivity"], after=body.sensitivity)
    return {"ok": True, "chunks_updated": affected}


@router.get("/collections")
def get_kb_collections(user: dict = Depends(get_current_user)):
    return [c for c in list_collections() if can_read_collection(user, c["name"])]


class RenameCollectionBody(BaseModel):
    new_name: str


class MoveDocumentBody(BaseModel):
    collection: str


@router.patch("/collections/{name:path}")
def rename_collection_route(name: str, body: RenameCollectionBody, user: dict = Depends(require_admin_or_executive)):
    new_name = clean_collection(body.new_name)
    if not new_name:
        raise HTTPException(status_code=400, detail="new_name cannot be empty")
    rename_collection(name, new_name)
    _log(user, "rename_folder", before=name, after=new_name)
    return {"ok": True}


@router.delete("/collections/{name:path}")
def delete_collection_route(name: str, user: dict = Depends(get_current_user)):
    if not has_write_authority(user, name):
        raise HTTPException(status_code=403, detail="Không có quyền xóa trực tiếp, hãy gửi yêu cầu xóa")
    delete_collection_docs(name)
    _log(user, "delete_folder", collection=name)
    return {"ok": True}


@router.patch("/documents/{document_id}/collection")
def move_document_route(document_id: str, body: MoveDocumentBody, user: dict = Depends(get_current_user)):
    target = _existing_folder(body.collection)
    if not target:
        raise HTTPException(status_code=400, detail="collection cannot be empty")
    # Moving takes a document out of one folder and publishes it in another, so both count.
    access = _managed_document(document_id, user, "Không có quyền chuyển tài liệu này")
    if not has_write_authority(user, target):
        raise HTTPException(status_code=403, detail="Không có quyền chuyển tài liệu vào thư mục đó")
    move_document_collection(document_id, target)
    _log(user, "move_document", document_id=document_id, filename=access["filename"],
         before=access["collection"], after=target)
    return {"ok": True}


class RenameRequestBody(BaseModel):
    collection: str
    new_name: str


class DeleteRequestBody(BaseModel):
    collection: str
    document_id: str | None = None  # None means "delete the entire folder"
    filename: str | None = None


class RejectRequestBody(BaseModel):
    reason: str


@router.post("/rename-requests")
def create_rename_request(body: RenameRequestBody, user: dict = Depends(get_current_user)):
    new_name = clean_collection(body.new_name)
    if not new_name:
        raise HTTPException(status_code=400, detail="new_name cannot be empty")
    if not can_read_collection(user, body.collection):
        raise HTTPException(status_code=404, detail="Folder not found")
    return create_request(user["id"], user["email"], "rename", body.collection, new_name=new_name)


@router.post("/delete-requests")
def create_delete_request(body: DeleteRequestBody, user: dict = Depends(get_current_user)):
    if body.document_id:
        # The folder decides who may approve, so it comes from the document and not from the request.
        access = _document_or_404(body.document_id, user)
        return create_request(user["id"], user["email"], "delete", access["collection"],
                              document_id=body.document_id, filename=access["filename"])
    if not can_read_collection(user, body.collection):
        raise HTTPException(status_code=404, detail="Folder not found")
    return create_request(user["id"], user["email"], "delete", body.collection)


@router.get("/rename-requests")
def get_kb_requests(user: dict = Depends(get_current_user)):
    # Admins and Ban Giám đốc see every request. A department head additionally
    # sees every request for their own department (not just ones they filed).
    # Everyone else only sees their own, to check on status/reason.
    if is_admin_or_leadership(user):
        return list_requests()
    own = list_requests(requester_id=user["id"])
    if not is_department_head(user):
        return own
    dept = canonical_department(user.get("department"))
    all_requests = list_requests()
    own_ids = {r["id"] for r in own}
    return own + [r for r in all_requests if r["id"] not in own_ids and owning_department(r["collection"]) == dept]


def _require_reviewer(user: dict, req: dict) -> None:
    """The reviewer needs authority where the document is now, not only where it was when
    the request was filed."""
    access = get_document_access(req["document_id"]) if req["document_id"] else None
    folders = {req["collection"], access["collection"] if access else req["collection"]}
    if not all(has_write_authority(user, folder) for folder in folders):
        raise HTTPException(status_code=403, detail="Không có quyền duyệt yêu cầu này")


@router.post("/rename-requests/{request_id}/approve")
def approve_kb_request(request_id: str, user: dict = Depends(get_current_user)):
    req = get_request(request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    if req["status"] != "pending":
        raise HTTPException(status_code=409, detail="Request already resolved")
    if req["request_type"] == "rename":
        if not is_admin_or_leadership(user):
            raise HTTPException(status_code=403, detail="Admin or Ban Giám đốc access required")
        rename_collection(req["collection"], req["new_name"])
    elif req["request_type"] == "delete":
        _require_reviewer(user, req)
        if req["document_id"]:
            delete_document(req["document_id"])
        else:
            delete_collection_docs(req["collection"])
    elif req["request_type"] == "add":
        _require_reviewer(user, req)
        # Already live since upload time. Approving confirms it and retires older versions.
        if not get_document_access(req["document_id"]):
            raise HTTPException(status_code=409, detail="Tài liệu chưa xử lý xong")
        for old_id in find_documents_by_filename(req["collection"], req["filename"] or "", exclude_document_id=req["document_id"]):
            delete_document(old_id)
    _log(user, f"approve_{req['request_type']}", request_id=request_id, collection=req["collection"], filename=req["filename"])
    return resolve_request(request_id, "approved", user["id"])


@router.post("/rename-requests/{request_id}/reject")
def reject_kb_request(request_id: str, body: RejectRequestBody, user: dict = Depends(get_current_user)):
    if not body.reason.strip():
        raise HTTPException(status_code=400, detail="reason cannot be empty")
    req = get_request(request_id)
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    if req["status"] != "pending":
        raise HTTPException(status_code=409, detail="Request already resolved")
    if req["request_type"] == "rename":
        if not is_admin_or_leadership(user):
            raise HTTPException(status_code=403, detail="Admin or Ban Giám đốc access required")
    else:
        _require_reviewer(user, req)
        if req["request_type"] == "add" and req["document_id"]:
            # The document already went live at upload time — rejecting undoes that.
            delete_document(req["document_id"])
    _log(user, f"reject_{req['request_type']}", request_id=request_id, collection=req["collection"], filename=req["filename"])
    return resolve_request(request_id, "rejected", user["id"], body.reason.strip())


_MIME_MAP = {
    ".pdf": "application/pdf",
    ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
    ".tiff": "image/tiff", ".bmp": "image/bmp", ".gif": "image/gif",
    ".webp": "image/webp", ".txt": "text/plain; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}
_INLINE_EXTS = {".pdf", ".png", ".jpg", ".jpeg", ".tiff", ".bmp", ".gif", ".webp", ".txt", ".csv"}


@router.get("/documents/{document_id}/file")
def serve_document_file(document_id: str, user: dict = Depends(get_current_user)):
    _document_or_404(document_id, user)
    file_path = get_document_file_path(document_id)
    if not file_path:
        raise HTTPException(status_code=410, detail="Source file was not preserved on upload — re-upload to enable viewing.")
    if not Path(file_path).exists():
        raise HTTPException(status_code=410, detail=f"File missing on disk: {Path(file_path).name}. Re-upload to restore.")
    p = Path(file_path)
    ext = p.suffix.lower()
    media_type = _MIME_MAP.get(ext, "application/octet-stream")
    disposition = "inline" if ext in _INLINE_EXTS else "attachment"
    safe_name = p.name.replace('"', '')
    headers = {"Content-Disposition": f'{disposition}; filename="{safe_name}"'}
    return FileResponse(path=file_path, filename=safe_name, media_type=media_type, headers=headers)


@router.post("/documents/{document_id}/relink")
async def relink_document(document_id: str, file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    access = _managed_document(document_id, user, "Không có quyền thay file của tài liệu này")
    ext = Path(file.filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail=f"File type {ext} not supported")
    STORAGE_PATH.mkdir(parents=True, exist_ok=True)
    safe_name = f"relink-{uuid.uuid4()}{ext}"
    new_path = STORAGE_PATH / safe_name
    new_path.write_bytes(await file.read())
    affected = relink_document_file(document_id, str(new_path))
    if affected == 0:
        new_path.unlink(missing_ok=True)
        raise HTTPException(status_code=404, detail="Document not found")
    _log(user, "replace_file", document_id=document_id, filename=access["filename"], collection=access["collection"])
    return {"ok": True, "chunks_updated": affected}
