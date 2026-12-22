"""
Tests for the table layout sent to the model.
Run: python tests/test_table_context.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from app.shared.utils.table_context import cut_at_line, fit_chunks, number_table_rows

SHEET = "Project  |  Owner  |  Spent\n\nAtlas  |  Engineering  |  96500\n\nMeridian  |  Finance  |  0"
failures = 0


def check(name, actual, expected):
    global failures
    ok = actual == expected
    failures += not ok
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + ("" if ok else f"\n    got  {actual!r}\n    want {expected!r}"))


check("every row is numbered and counted", number_table_rows(SHEET),
      "[table, 3 lines]\nline 1: Project  |  Owner  |  Spent\nline 2: Atlas  |  Engineering  |  96500\nline 3: Meridian  |  Finance  |  0")
check("plain text is unchanged", number_table_rows("First line.\n\nSecond line."), "First line.\n\nSecond line.")
check("text around a table stays", number_table_rows("Intro\na  |  b\nc  |  d\nOutro"),
      "Intro\n[table, 2 lines]\nline 1: a  |  b\nline 2: c  |  d\nOutro")
check("a single row is not a table", number_table_rows("a  |  b"), "a  |  b")
check("short text is not cut", cut_at_line("a\nb", 10), "a\nb")
check("a cut never leaves half a row", cut_at_line("row one\nrow two\nrow three", 19), "row one\nrow two")
check("text without line breaks is still cut", cut_at_line("abcdef", 3), "abc")
long = [{"id": n, "content": "x" * 100} for n in range(5)]
check("chunks stop at the limit", [c["id"] for c in fit_chunks(long, 250, 1000)], [0, 1])
check("one chunk is always kept", [c["id"] for c in fit_chunks(long, 10, 1000)], [0])
check("long chunks count at their cut size", len(fit_chunks(long, 250, 50)), 5)

print(f"\n{failures} failed")
sys.exit(1 if failures else 0)
