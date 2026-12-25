import json
import os
import time
from pathlib import Path

_FEEDBACK_FILE = Path(os.environ.get("LOCAL_STORAGE_PATH", "./storage")) / "feedback.jsonl"


def log_feedback(user_id: str, question: str, answer: str, rating: str, model: str | None, document_ids: list[str]) -> None:
    """Append one thumbs up/down verdict as a JSON line. Never raises — feedback
    logging must not break the chat response if the write fails."""
    try:
        _FEEDBACK_FILE.parent.mkdir(parents=True, exist_ok=True)
        entry = {
            "ts": time.time(),
            "user_id": user_id,
            "question": (question or "")[:2000],
            "answer": (answer or "")[:4000],
            "rating": rating,
            "model": model or "unknown",
            "document_ids": document_ids or [],
        }
        with open(_FEEDBACK_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except Exception:
        pass


def read_feedback() -> list[dict]:
    if not _FEEDBACK_FILE.exists():
        return []
    entries = []
    with open(_FEEDBACK_FILE, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                entries.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    return entries


# A document needs several people agreeing before its score gets near 1 or -1.
_DOUBT = 3
# The most places a document can move, up or down, when everyone agrees about it.
_PLACES = 3.0


def document_scores() -> dict[str, float]:
    """
    How people rated the answers that used each document, from -1 to 1. Only the latest verdict
    of one person on one document counts, so nobody can bury a file by clicking many times.
    """
    latest: dict[tuple[str, str], str] = {}
    for entry in read_feedback():
        for document_id in entry.get("document_ids") or []:
            latest[(entry.get("user_id", ""), document_id)] = entry.get("rating", "")
    votes: dict[str, list[int]] = {}
    for (_, document_id), rating in latest.items():
        tally = votes.setdefault(document_id, [0, 0])
        tally[0 if rating == "up" else 1] += 1
    return {doc: (up - down) / (up + down + _DOUBT) for doc, (up, down) in votes.items()}


def rank_by_feedback(chunks: list[dict], scores: dict[str, float] | None = None) -> list[dict]:
    """Nudges well rated documents up and poorly rated ones down. Nothing is ever removed."""
    scores = document_scores() if scores is None else scores
    if not scores:
        return chunks
    order = sorted(
        range(len(chunks)),
        key=lambda i: (i - _PLACES * scores.get(chunks[i].get("document_id"), 0.0), i),
    )
    return [chunks[i] for i in order]
