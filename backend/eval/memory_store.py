"""A Supabase client that keeps the chunks in memory, so the real retrieval code runs without a database."""
from __future__ import annotations

import copy
import re
import uuid
from pathlib import Path
from types import SimpleNamespace


class Query:
    def __init__(self, rows: list[dict]):
        self.rows = rows

    def _keep(self, test):
        return Query([r for r in self.rows if test(r)])

    @staticmethod
    def _value(row: dict, column: str):
        if "->>" in column:
            outer, inner = column.split("->>")
            return (row.get(outer) or {}).get(inner)
        return row.get(column)

    @staticmethod
    def _like(value, pattern: str) -> bool:
        regex = ".*".join(re.escape(part) for part in pattern.split("%"))
        return re.fullmatch(regex, str(value or ""), re.IGNORECASE | re.DOTALL) is not None

    def select(self, *_args, **_kwargs):
        return self

    def eq(self, column, value):
        return self._keep(lambda r: self._value(r, column) == value)

    def in_(self, column, values):
        return self._keep(lambda r: self._value(r, column) in values)

    def gte(self, column, value):
        return self._keep(lambda r: self._value(r, column) >= value)

    def lte(self, column, value):
        return self._keep(lambda r: self._value(r, column) <= value)

    def ilike(self, column, pattern):
        return self._keep(lambda r: self._like(self._value(r, column), pattern))

    def filter(self, column, operator, value):
        return self.ilike(column, value) if operator == "ilike" else self.eq(column, value)

    def order(self, column, **_kwargs):
        return Query(sorted(self.rows, key=lambda r: self._value(r, column)))

    def limit(self, count):
        return Query(self.rows[:count])

    def execute(self):
        return SimpleNamespace(data=copy.deepcopy([{k: v for k, v in r.items() if k != "embedding"} for r in self.rows]))


class MemoryClient:
    def __init__(self, chunks: list[dict]):
        self.chunks = chunks

    def table(self, name: str) -> Query:
        return Query(self.chunks if name == "chunks" else [])

    def rpc(self, name: str, params: dict):
        if name != "match_chunks":
            return Query([])
        query = params["query_embedding"]
        folders = params.get("filter_collections")

        def cosine(vector):
            dot = sum(a * b for a, b in zip(query, vector))
            norms = sum(a * a for a in query) ** 0.5 * sum(b * b for b in vector) ** 0.5
            return dot / norms if norms else 0.0

        scored = [
            {**row, "similarity": cosine(row["embedding"])}
            for row in self.chunks
            if not folders or row["collection"] in folders
        ]
        scored = [r for r in scored if r["similarity"] > params["match_threshold"]]
        scored.sort(key=lambda r: r["similarity"], reverse=True)
        return Query(scored[: params["match_count"]])


def load_corpus(folder: Path) -> list[dict]:
    """Chunks and embeds every file, one collection per subfolder, the way the ingest workers do."""
    from app.shared.utils.chunkers import ChunkConfig, chunk_text
    from app.shared.utils.embedders.text_embedder import embed_chunks

    rows: list[dict] = []
    for path in sorted(folder.glob("*/*.md")):
        document_id = uuid.uuid5(uuid.NAMESPACE_URL, path.name)
        chunks = chunk_text(path.read_text(encoding="utf-8"), document_id, ChunkConfig())
        for chunk, vector in zip(chunks, embed_chunks(chunks)):
            rows.append({
                "id": str(uuid.uuid5(document_id, str(chunk.chunk_index))),
                "document_id": str(document_id),
                "chunk_index": chunk.chunk_index,
                "content": chunk.content,
                "section_title": chunk.section_title,
                "metadata": {"source": path.name, "sensitivity": "internal"},
                "collection": path.parent.name,
                "embedding": vector,
            })
    return rows


def install(rows: list[dict]) -> None:
    from app.infrastructure.vector.supabase import graph_repository, repository

    client = MemoryClient(rows)
    repository._get_client = lambda: client
    graph_repository._get_client = lambda: client
