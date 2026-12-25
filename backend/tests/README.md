# tests

Pytest suite — runs in `.github/workflows/ci.yml` on every push/PR against a
clean runner (no live Supabase/Redis; standalone unit tests only).

Retrieval and answer quality are measured separately by `eval/run.py`, on its own fictional
documents, see `.github/workflows/retrieval-eval.yml`.
