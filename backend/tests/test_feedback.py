"""
Tests for ranking by thumbs up and down.
Run: python tests/test_feedback.py
"""
import os
import sys
import tempfile
from pathlib import Path

os.environ["LOCAL_STORAGE_PATH"] = tempfile.mkdtemp()
sys.path.insert(0, str(Path(__file__).parent.parent))

from app.shared.utils.feedback import document_scores, log_feedback, rank_by_feedback

failures = 0


def expect(label, got, wanted):
    global failures
    failures += got != wanted
    print(f"  [{'PASS' if got == wanted else 'FAIL'}] {label}: {got}")


chunks = [{"document_id": d} for d in ("a", "b", "c", "d")]
order = lambda found: [c["document_id"] for c in found]

expect("no ratings, order kept", order(rank_by_feedback(chunks)), ["a", "b", "c", "d"])
for _ in range(20):
    log_feedback("one person", "q", "answer", "down", None, ["a"])
expect("repeat clicks count once", document_scores()["a"], -0.25)
expect("one person moves a file by less than a place", order(rank_by_feedback(chunks)), ["a", "b", "c", "d"])
for person in ("p2", "p3", "p4", "p5", "p6"):
    log_feedback(person, "q", "answer", "down", None, ["a"])
expect("many people move it down", order(rank_by_feedback(chunks)), ["b", "a", "c", "d"])
for person in ("p1", "p2", "p3", "p4", "p5", "p6"):
    log_feedback(person, "q", "answer", "up", None, ["d"])
expect("a liked file moves up, nothing is dropped", order(rank_by_feedback(chunks)), ["b", "d", "a", "c"])
log_feedback("p2", "q", "answer", "up", None, ["a"])
expect("a changed mind replaces the old vote", round(document_scores()["a"], 3), round((1 - 5) / (6 + 3), 3))

print(f"\n{failures} failed")
sys.exit(1 if failures else 0)
