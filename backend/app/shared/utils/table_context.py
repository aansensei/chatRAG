"""Lays out spreadsheet and table rows for the answer prompt.

Extractors store a table row as cells joined with "  |  ". Small local models lose
rows when a table arrives in that raw form (the last row most often), so every row
gets a number and the block states how many lines it holds.
"""

CELL_SEPARATOR = "  |  "


def has_table(text: str | None) -> bool:
    return CELL_SEPARATOR in (text or "")


def number_table_rows(text: str) -> str:
    """Numbers each run of table rows and leaves all other text as it is."""
    output: list[str] = []
    rows: list[str] = []

    def flush() -> None:
        if len(rows) == 1:
            output.append(rows[0])
        elif rows:
            output.append(f"[table, {len(rows)} lines]")
            output.extend(f"line {n}: {row}" for n, row in enumerate(rows, 1))
        rows.clear()

    for line in text.splitlines():
        if has_table(line):
            rows.append(line.strip())
        elif line.strip() or not rows:
            flush()
            output.append(line)
    flush()
    return "\n".join(output)


def cut_at_line(text: str, max_chars: int) -> str:
    """Shortens text without leaving half a row or half a number at the end."""
    if len(text) <= max_chars:
        return text
    cut = text[:max_chars]
    return cut[:cut.rfind("\n")] if "\n" in cut else cut


def fit_chunks(chunks: list[dict], max_chars: int, chunk_chars: int) -> list[dict]:
    """Keeps the best ranked chunks that fit into max_chars, and always at least one."""
    kept: list[dict] = []
    used = 0
    for chunk in chunks:
        size = min(len(chunk.get("content") or ""), chunk_chars)
        if kept and used + size > max_chars:
            break
        kept.append(chunk)
        used += size
    return kept
