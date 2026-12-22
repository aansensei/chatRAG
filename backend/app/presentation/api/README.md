# presentation/api

FastAPI routers. Mounted in `main.py`.

| Folder | Prefix | Status | Notes |
|---|---|---|---|
| `auth/` | `/auth` | **Active** | Login, JWT, current user, and admin user management. `get_collections` and `get_current_user` are used by the other routers. |
| `chat/` | `/chat` | **Active** | RAG endpoint, suggestions, models, sessions, translation, and feedback |
| `ingest/` | `/ingest` | **Active** | Upload, job status, knowledge base management, file viewer, and approval requests |
| `memory/` | `/memory` | **Active** | Per user memories stored as JSON under `LOCAL_STORAGE_PATH` |
| `metrics/` | `/metrics` | **Active** | Admin dashboards for query volume, query audit, and admin action audit |

See each folder's `README.md` for the endpoints.
