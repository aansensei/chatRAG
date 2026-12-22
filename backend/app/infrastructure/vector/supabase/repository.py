import os
import re
from collections.abc import Callable

from supabase import Client, create_client

from app.shared.security.permissions import name_key

# PDF text extraction leaves standalone page-marker chunks (e.g. "[Page 1]")
# with no real content — dropping them here stops them from being surfaced
# as citable sources with a misleading confidence score.
_JUNK_CONTENT_RE = re.compile(r"^\s*\[?page\s*\d+\]?\s*$", re.IGNORECASE)


def _is_junk_chunk(content: str | None) -> bool:
    text = (content or "").strip()
    return len(text) < 20 or bool(_JUNK_CONTENT_RE.match(text))


def _get_client() -> Client:
    url = os.environ["SUPABASE_URL"]
    key = os.environ["SUPABASE_SERVICE_KEY"]
    return create_client(url, key)


def list_collections() -> list[dict]:
    client = _get_client()
    result = client.table("chunks").select("collection, document_id").limit(10000).execute()
    cols: dict[str, set] = {}
    for row in result.data:
        col = row.get("collection") or "default"
        doc_id = row.get("document_id", "")
        if col not in cols:
            cols[col] = set()
        if doc_id:
            cols[col].add(doc_id)
    return [{"name": k, "doc_count": len(v)} for k, v in sorted(cols.items()) if k != "default"]


def rename_collection(old_name: str, new_name: str) -> None:
    _get_client().table("chunks").update({"collection": new_name}).eq("collection", old_name).execute()


def delete_collection_docs(name: str) -> None:
    _get_client().table("chunks").delete().eq("collection", name).execute()


def move_document_collection(document_id: str, new_collection: str) -> None:
    _get_client().table("chunks").update({"collection": new_collection}).eq("document_id", document_id).execute()


def find_duplicate_document(collection: str, content_hash: str) -> dict | None:
    """Checks for a prior upload with identical file bytes in the same folder —
    content_hash is stamped into every chunk's metadata at ingest time (see
    ocr_worker.py). Different folders are allowed to hold the same file
    (e.g. a shared policy doc filed under two departments)."""
    result = (
        _get_client().table("chunks")
        .select("document_id, metadata")
        .eq("collection", collection)
        .filter("metadata->>content_hash", "eq", content_hash)
        .limit(1)
        .execute()
    )
    rows = result.data or []
    if not rows:
        return None
    meta = rows[0].get("metadata") or {}
    return {"document_id": rows[0]["document_id"], "filename": meta.get("source", "")}


def find_documents_by_filename(collection: str, filename: str, exclude_document_id: str | None = None) -> list[str]:
    """Finds every existing document with the same filename in the same
    folder, regardless of content — used to detect "this upload is a new
    version of an existing document" (edited content, same name) so stale
    chunks can be retired once the new version's chunks are confirmed
    persisted, instead of old versions lingering side by side forever.
    Returns every match, not just one — a document can have accumulated more
    than one stale prior version (e.g. a re-upload that itself was never
    cleaned up before this function existed).

    Matches on basename, not an exact string match on the stored "source"
    value — older documents (ingested via the original bulk-seeding script)
    have the full "Collection/Sub/file.xlsx" path stamped as source, while
    uploads through the API store just the bare filename. A plain equality
    check silently misses every one of those older documents."""
    rows = (
        _get_client().table("chunks")
        .select("document_id, metadata")
        .eq("collection", collection)
        .filter("metadata->>source", "ilike", f"%{filename}")
        .limit(50)
        .execute()
        .data or []
    )
    matches: set[str] = set()
    for row in rows:
        if row["document_id"] == exclude_document_id:
            continue
        source = (row.get("metadata") or {}).get("source", "")
        if name_key(source.split("/")[-1].split("\\")[-1]) == name_key(filename):
            matches.add(row["document_id"])
    return list(matches)


def set_document_sensitivity(document_id: str, sensitivity: str) -> int:
    """Sensitivity lives inside each chunk's metadata JSON (no dedicated documents
    table exists), so this patches every chunk belonging to the document."""
    client = _get_client()
    rows = client.table("chunks").select("id, metadata").eq("document_id", document_id).execute().data
    for row in rows:
        meta = row.get("metadata") or {}
        meta["sensitivity"] = sensitivity
        client.table("chunks").update({"metadata": meta}).eq("id", row["id"]).execute()
    return len(rows)


def list_documents(collections: list[str] | None = None) -> list[dict]:
    from pathlib import Path as _P
    q = _get_client().table("chunks").select("document_id, metadata, chunk_index, collection").order("chunk_index").limit(10000)
    if collections:
        q = q.in_("collection", collections)
    result = q.execute()
    seen: dict[str, dict] = {}
    for row in result.data:
        doc_id = row["document_id"]
        if doc_id not in seen:
            meta = row.get("metadata") or {}
            fp = meta.get("file_path") or ""
            has_file = bool(fp) and _P(fp).exists()
            seen[doc_id] = {
                "document_id": doc_id,
                "source": meta.get("source", ""),
                "file_path": fp,
                "has_file": has_file,
                "pages": meta.get("pages"),
                "collection": row.get("collection", "default"),
                "sensitivity": meta.get("sensitivity", "internal"),
                "chunk_count": 0,
            }
        seen[doc_id]["chunk_count"] += 1
    return list(seen.values())


def relink_document_file(document_id: str, new_file_path: str) -> int:
    """Update metadata.file_path for all chunks of document_id. Returns affected rows."""
    client = _get_client()
    rows = client.table("chunks").select("id, metadata").eq("document_id", document_id).execute().data or []
    if not rows:
        return 0
    for r in rows:
        meta = r.get("metadata") or {}
        meta["file_path"] = new_file_path
        client.table("chunks").update({"metadata": meta}).eq("id", r["id"]).execute()
    return len(rows)


def delete_document(document_id: str) -> None:
    _get_client().table("chunks").delete().eq("document_id", document_id).execute()


def get_document_access(document_id: str) -> dict | None:
    """What the permission checks need to know about a document. None if it does not exist."""
    rows = _get_client().table("chunks").select("collection, metadata").eq("document_id", document_id).limit(1).execute().data
    if not rows:
        return None
    meta = rows[0].get("metadata") or {}
    return {
        "collection": rows[0].get("collection") or "default",
        "sensitivity": meta.get("sensitivity", "internal"),
        "filename": (meta.get("source") or "").split("/")[-1].split("\\")[-1],
    }


def get_document_file_path(document_id: str) -> str | None:
    result = (
        _get_client().table("chunks")
        .select("metadata")
        .eq("document_id", document_id)
        .limit(1)
        .execute()
    )
    if result.data:
        meta = result.data[0].get("metadata") or {}
        return meta.get("file_path") or None
    return None


def get_document_content(document_id: str) -> tuple[str, str | None, str] | None:
    """Returns (full_text, collection, sensitivity) for a document, chunks joined
    in reading order. None if the document doesn't exist."""
    result = (
        _get_client().table("chunks")
        .select("content, collection, metadata, chunk_index")
        .eq("document_id", document_id)
        .order("chunk_index")
        .execute()
    )
    rows = result.data or []
    if not rows:
        return None
    text = "\n\n".join(r.get("content") or "" for r in rows)
    collection = rows[0].get("collection")
    sensitivity = (rows[0].get("metadata") or {}).get("sensitivity", "internal")
    return text, collection, sensitivity


def upsert_chunks(rows: list[dict]) -> None:
    """
    rows: list of dicts with keys:
      id, document_id, chunk_index, content, section_title, token_count, metadata, embedding
    """
    _get_client().table("chunks").upsert(rows).execute()


def filename_search_chunks(
    name_tokens: list[str],
    collections: list[str] | None = None,
    can_see: Callable[[dict], bool] | None = None,
) -> list[dict]:
    """
    Fetch chunks from documents whose filename (metadata->source) matches a token.
    Tries tokens from most specific (longest) to least specific (shortest).
    Stops at the first token that returns results to avoid mixing unrelated docs.
    E.g. 'Cam7 test 2 writing task 2' is tried before 'Cam7', so only the
    specific file is returned, not all Cam7 documents.
    """
    client = _get_client()
    for token in sorted(set(name_tokens), key=len, reverse=True):
        if len(token) < 3:
            continue
        q = (
            client.table("chunks")
            .select("id, document_id, chunk_index, content, section_title, metadata, collection")
            .filter("metadata->>source", "ilike", f"%{token}%")
            .order("chunk_index")
            .limit(500)
        )
        if collections:
            q = q.in_("collection", collections)
        rows = q.execute().data or []
        if can_see:
            rows = [r for r in rows if can_see(r)]
        if not rows:
            continue
        # A token matching this many distinct documents isn't actually naming a
        # specific file — it's a generic word (e.g. "báo cáo" -> "BaoCao") that
        # happens to be a shared prefix across dozens of unrelated reports. Treat
        # it as a miss so the caller falls back to ranked semantic search instead
        # of returning an arbitrary, unranked slice of mostly-unrelated documents.
        if len({r.get("document_id") for r in rows if r.get("document_id")}) > 3:
            continue
        results = []
        seen_ids: set = set()
        for row in rows:
            chunk_id = row.get("id")
            if chunk_id and chunk_id not in seen_ids:
                row["similarity"] = 0.88
                results.append(row)
                seen_ids.add(chunk_id)
        return results
    return []


def keyword_search_chunks(
    keywords: list[str],
    match_count: int = 6,
    collections: list[str] | None = None,
    can_see: Callable[[dict], bool] | None = None,
) -> list[dict]:
    """Full-text ilike search for exact codes/identifiers that semantic search misses."""
    client = _get_client()
    results = []
    seen_ids: set = set()
    for kw in keywords:
        if len(kw) < 3:
            continue
        q = client.table("chunks").select(
            "id, document_id, chunk_index, content, section_title, metadata, collection"
        ).ilike("content", f"%{kw}%").limit(match_count)
        if collections:
            q = q.in_("collection", collections)
        rows = q.execute().data or []
        for row in rows:
            if row.get("id") not in seen_ids and (can_see is None or can_see(row)):
                row["similarity"] = 0.5
                results.append(row)
                seen_ids.add(row["id"])
    return results


def search_chunks(
    query_vector: list[float],
    match_count: int = 15,
    threshold: float = 0.3,
    collections: list[str] | None = None,
    can_see: Callable[[dict], bool] | None = None,
    expand_context: bool = True,
) -> list[dict]:
    params = {
        "query_embedding": query_vector,
        "match_threshold": threshold,
        "match_count": match_count,
        "filter_collections": collections if collections else None,
    }
    client = _get_client()
    result = client.rpc("match_chunks", params).execute()
    hits = result.data
    if not hits:
        return hits or []

    # Enforce collection filter client-side — defense against the RPC ignoring it.
    if collections:
        # Asked by chunk id, so a document with many chunks cannot push the others out of the result.
        hit_ids = [h["id"] for h in hits if h.get("id")]
        rows = client.table("chunks").select("id, collection").in_("id", hit_ids).execute().data or []
        folder_of = {r["id"]: r.get("collection") for r in rows}
        hits = [{**h, "collection": folder_of[h["id"]]} for h in hits if folder_of.get(h.get("id")) in collections]
        if not hits:
            return []

    # Drop hits the user may not read before the section/neighbor expansion below,
    # so a doc the user can't see never pulls in extra chunks through it either.
    if can_see:
        hits = [h for h in hits if can_see(h)]
        if not hits:
            return []

    if not expand_context:
        return [c for c in hits if not _is_junk_chunk(c.get("content"))]

    # Expand hits: for each hit, fetch all chunks in the same section (same doc + section_title).
    # Falls back to fetching neighbors (+1..+5) when section_title is None. This is the single
    # biggest latency cost in retrieval — up to 5 extra sequential queries PER hit with no
    # section_title — so "fast" mode (expand_context=False) skips it entirely above.
    existing_ids = {c.get("id") for c in hits if c.get("id")}
    extras: list[dict] = []

    # Group hits by (doc_id, section_title) to batch section fetches
    section_keys: set[tuple[str, str]] = set()
    fallback_ids: set[tuple[str, int]] = set()

    for c in hits:
        doc_id = c.get("document_id")
        section = c.get("section_title")
        idx = c.get("chunk_index")
        if doc_id and section:
            section_keys.add((doc_id, section))
        elif doc_id and idx is not None:
            for offset in range(1, 6):
                fallback_ids.add((doc_id, idx + offset))

    for doc_id, section in section_keys:
        r = (
            client.table("chunks")
            .select("id, document_id, chunk_index, content, section_title, metadata, collection")
            .eq("document_id", doc_id)
            .eq("section_title", section)
            .order("chunk_index")
            .execute()
        )
        for row in r.data:
            if row.get("id") not in existing_ids:
                row["similarity"] = 0.0
                extras.append(row)
                existing_ids.add(row["id"])

    for doc_id, idx in fallback_ids:
        if any(c.get("document_id") == doc_id and c.get("chunk_index") == idx for c in hits + extras):
            continue
        r = (
            client.table("chunks")
            .select("id, document_id, chunk_index, content, section_title, metadata, collection")
            .eq("document_id", doc_id)
            .eq("chunk_index", idx)
            .execute()
        )
        for row in r.data:
            if row.get("id") not in existing_ids:
                row["similarity"] = 0.0
                extras.append(row)
                existing_ids.add(row["id"])

    return [c for c in hits + extras if not _is_junk_chunk(c.get("content"))]


def fetch_context_windows(hits: list[dict], window: int = 1) -> list[dict]:
    """Merge neighboring chunks into each hit's content (parent-child style),
    and collapse hits from the same document whose windows overlap (or touch)
    into a single citation — otherwise two closely-spaced chunks from one
    document surface as separate, near-duplicate numbered sources.
    Does one query per unique document — not one per chunk.
    """
    if not hits:
        return hits

    from collections import defaultdict
    indexed_hits = list(enumerate(hits))
    by_doc: dict[str, list[tuple[int, dict]]] = defaultdict(list)
    output: list[tuple[int, dict]] = []
    for i, h in indexed_hits:
        doc_id = h.get("document_id")
        idx = h.get("chunk_index")
        if doc_id is not None and idx is not None:
            by_doc[doc_id].append((i, h))
        else:
            output.append((i, h))

    client = _get_client()

    for doc_id, doc_hits in by_doc.items():
        indices = [h["chunk_index"] for _, h in doc_hits]
        min_idx = max(0, min(indices) - window)
        max_idx = max(indices) + window
        rows = (
            client.table("chunks")
            .select("chunk_index, content")
            .eq("document_id", doc_id)
            .gte("chunk_index", min_idx)
            .lte("chunk_index", max_idx)
            .order("chunk_index")
            .execute()
            .data or []
        )
        row_by_idx = {r["chunk_index"]: r["content"] for r in rows}

        groups: list[dict] = []
        for orig_i, h in sorted(doc_hits, key=lambda t: t[1]["chunk_index"]):
            lo, hi = h["chunk_index"] - window, h["chunk_index"] + window
            if groups and lo <= groups[-1]["hi"] + 1:
                g = groups[-1]
                g["hi"] = max(g["hi"], hi)
                g["lo"] = min(g["lo"], lo)
                if h.get("similarity", 0.0) > g["best"].get("similarity", 0.0):
                    g["best"], g["orig_i"] = h, orig_i
            else:
                groups.append({"lo": lo, "hi": hi, "best": h, "orig_i": orig_i})

        for g in groups:
            parts = [row_by_idx[i] for i in range(g["lo"], g["hi"] + 1) if i in row_by_idx]
            merged_content = "\n".join(parts) if parts else g["best"].get("content", "")
            output.append((g["orig_i"], {**g["best"], "content": merged_content}))

    output.sort(key=lambda t: t[0])
    return [h for _, h in output]
