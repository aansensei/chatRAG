# infrastructure

Concrete adapters for external systems.

| Folder | Status | What lives there |
|---|---|---|
| `vector/supabase/` | **Active** | `repository.py` runs pgvector, keyword, and filename queries used by retrieval and ingest. `graph_repository.py` stores GraphRAG entities and relations. |
| `queue/redis/` | **Active** | `publisher.py` does `RPUSH` and job status hashes. `consumer.py` is the `BLPOP` loop used by the workers. |
| `storage/local/` | **Active** | `local_storage.py` keeps chat sessions in SQLite. `auth_store.py` keeps users in SQLite. `session_store.py` keeps login sessions. `password_reset_store.py` keeps hashed one time reset codes. `admin_audit_store.py` appends the admin action log. `rename_requests_store.py` keeps knowledge base approval requests. Uploaded files are still written to `LOCAL_STORAGE_PATH` by `presentation/api/ingest`. |

This violates a strict reading of clean architecture. Embedding lives in `shared/utils/embedders/text_embedder.py`. OCR and parsers live in `shared/utils/extractors/`. LLM calls live in `application/retrieval/ask_question.py`. That keeps the wiring obvious at small scale.
