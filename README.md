![chatRAG. Ask your documents, see where every answer comes from.](docs/images/banner.svg)

Retrieval-Augmented Generation chatbot named **Ciel**, built as an internal AI assistant for SADEC Technology. Upload company documents, ask in natural language, get answers grounded in your files with inline citations.

Developed during internship at **SADEC Technology JSC**.

[![Demo: asking a question, opening the cited excerpt, asking about an image](docs/images/demo.webp)](https://aansensei.dev/projects/chatrag/)

[Watch with sound](https://aansensei.dev/projects/chatrag/) (37 seconds, on the project page)

> **Disclaimer**
>
> - Everything shown in the video and screenshots is fictional sample data. No real company documents, people or accounts appear.
> - The video is edited: recorded answers from a local model (Gemma 3 4B) are replayed, zoomed, captioned and timed. For the recording, search was limited to one demo document, and the document list and suggestion cards were staged.
> - Image questions, the account tools and the phone layout were added after the internship.
> - AI answers can be wrong. Check the cited source before relying on one.

---

![An answer in chatRAG with the document it came from](docs/images/chat-answer.png)

## What it does

- Upload PDF, Word, Excel, CSV, images (with OCR) into named folders
- Ask in Vietnamese, English, Japanese, or Chinese, and get the answer in the same language
- Pick, paste or drag in a picture and ask about it. It is read for that question only and never added to the knowledge base
- Accounts: change or reset a password, import and export users as CSV, see and end signed in devices. An imported account has to replace its temporary password at first login
- Works on a phone screen
- Get answers cited back to the source document with inline `[N]` clickable citations
- Every answer is checked line by line against the excerpts: a wrong `[N]` is corrected, unused documents are dropped, and the badge shows how much of the answer is really in the sources
- Letter case never matters: questions, file names, folders, departments and emails
- Multi-turn chat with conversation memory and **query rewriting** (follow-up questions resolved against history before embedding)
- Hybrid mode: blend internal docs with general knowledge when KB is empty
- Strict context-only answers: told to use only the uploaded documents and to say so when they do not hold the answer
- Run locally with Ollama or fast via Groq cloud (Llama 3.3 / Gemma 2 / etc.)
- Model availability detection: UI shows ⚠ "Not installed" badge for Ollama models not yet pulled
- Refuses jailbreaks, requests for its instructions and sexual content, and removes orders planted inside documents (see [Safety](#safety))
- Thumbs up and down on answers move the documents behind them up or down in later searches
- A **JP** tab translates Japanese into Vietnamese. It was a spur of the moment idea, a side tool that does not touch the knowledge base or the answers

---

## Screenshots

The documents and people below are samples of a fictional company.

| | |
|---|---|
| ![A budget table read from an Excel file](docs/images/chat-table.png) | ![A Vietnamese question answered from an English document](docs/images/chat-vietnamese.png) |
| A table read from an Excel file | A Vietnamese question answered from an English document |
| ![The source panel next to an answer](docs/images/source-panel.png) | ![Managing users, departments and roles](docs/images/users.png) |
| The excerpt behind a citation | Users, departments and roles |
| ![A question about an attached picture of a room booking](docs/images/image-question.png) | ![A CSV file checked row by row before accounts are created](docs/images/import-users.png) |
| A question about an attached picture | User import, checked before anything is created |
| ![Devices signed in to one account](docs/images/signed-in-devices.png) | <img src="docs/images/phone.png" alt="chatRAG on a phone screen" width="260"> |
| Signed in devices | On a phone |

---

## Repository layout

```
chatRAG/
  backend/    FastAPI server + retrieval engine + Redis workers
  frontend/   React + Vite chat UI (built into backend/app/static for serving)
  Dockerfile, docker-compose.yml   API, workers, web app and Redis in containers
  start.ps1   One-command dev bootstrap (Windows PowerShell)
  start.bat   One-command dev bootstrap (Windows CMD)
  stop.ps1    Stop backend/worker/frontend processes, optionally stop Ollama (frees GPU/RAM)
```

---

## Architecture

```
React UI (frontend/)
    |
    | POST /chat (SSE stream)
    v
FastAPI (backend/)
    |
    |-- JWT auth gate -> department-scoped collection filter
    |-- Question check: jailbreaks and sexual requests get a fixed refusal, no model call
    |
    |-- Identity / wake-up / RAG-explainer  short-circuits  -> LLM
    |
    |-- Normal query:
    |     1. query rewriting        (follow-up resolved via history before embedding)
    |     2. HyDE + multi-query expansion, embed with BGE-M3;
    |                                     non-English questions also search in English
    |     3. filename-aware search        (exact file match via metadata->source)
    |     4. hybrid search                (BM25 + pgvector cosine, RRF fusion)
    |     5. keyword fallback              (ilike for codes, IDs, VI diacritic-stripped)
    |     6. table-aware bypass            (skip reranker/LLM filter for tabular chunks)
    |     7. FlashRank cross-encoder reranking + parent-child context window expansion
    |        then documents with votes move up or down a few places
    |     8. GraphRAG block (supplementary context, not yet fused into ranking)
    |     9. LLM relevance filter          (drops noise)
    |     10. directive or strict-context prompt -> LLM stream, citations track source page
    |     11. source check                 (marks, sources and match badge worked out from the answer)
    |
    |-- Upload pipeline:
          file -> Redis queue -> OCR worker -> chunker -> embedder -> Supabase
          (stale versions of the same filename are deleted on re-upload)
```

---

## Tech stack

| Layer | Tech |
|---|---|
| API | FastAPI, SSE streaming |
| Vector DB | Supabase (Postgres + pgvector) |
| Queue | Redis pub/sub |
| OCR | EasyOCR, python-docx, openpyxl, csv (multi-encoding: utf-8-sig → cp1258 → latin-1) |
| Embedding | `BAAI/bge-m3` via sentence-transformers (set with `EMBEDDING_MODEL`) |
| LLM | Ollama (local, default `gemma3:4b`) or cloud: Groq, OpenAI, Gemini, OpenRouter, Cerebras, Anthropic; server-side key or per-request key from the UI |
| Frontend | React 18, Vite, TypeScript, Tailwind |

---

## Quick start

### Option A: One command (PowerShell)

```powershell
.\start.ps1
```

Opens two terminal windows: backend on `:8000`, frontend on `:5173`.

### Option B: Manual

**Backend:**

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env       # fill SUPABASE_URL, SUPABASE_SERVICE_KEY, REDIS_URL, JWT_SECRET_KEY
uvicorn main:app --reload
```

`uvicorn main:app` auto-spawns the OCR/chunk/embedding workers as subprocesses
(with a watchdog that restarts them if they crash or stall). To run a worker
standalone instead:

```bash
cd backend
python -m workers.ocr_worker
```

API: `http://localhost:8000`  /  Docs: `http://localhost:8000/docs`

Default login (seeded on first run from `ADMIN_EMAIL`/`ADMIN_PASSWORD` in `.env`): **`admin@aanjsc.vn` / `000000`**. Change it after logging in.

### Option C: Docker

```bash
cp backend/.env.example backend/.env    # fill SUPABASE_URL, SUPABASE_SERVICE_KEY, JWT_SECRET_KEY, ADMIN_PASSWORD
docker compose up --build
```

The app is served on `http://localhost:8000` with its workers and Redis. Supabase stays outside, and a model server on the host is reached at `host.docker.internal:11434`. The image runs the models on the CPU. The first start downloads the embedding model into a volume.

**Frontend (dev mode):**

```bash
cd frontend
pnpm install
pnpm dev          # http://localhost:5173 (proxies /chat, /ingest to :8000)
```

**Frontend (production deploy):**

```bash
cd frontend
pnpm run build:deploy
# Builds and copies dist/* into ../backend/app/static, served by FastAPI at :8000
```

---

## Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `SUPABASE_URL` | Supabase project URL | required |
| `SUPABASE_SERVICE_KEY` | Supabase service role key | required |
| `REDIS_URL` | Redis connection | required |
| `LOCAL_STORAGE_PATH` | Where uploaded files live | `./storage` |
| `OLLAMA_BASE_URL` | Ollama host | `http://localhost:11434` |
| `OLLAMA_MODEL` | Default Ollama model | `gemma3:4b` |
| `OLLAMA_NUM_CTX` | Context window for local models. `4096` keeps `gemma3:4b` on a 4 GB GPU, raise it with more memory | `4096` |
| `EMBEDDING_MODEL` | sentence-transformers model, must match the vector size of the database (`.env.example` sets `BAAI/bge-m3`) | `all-MiniLM-L6-v2` |
| `RESTRICT_BY_DEPARTMENT` | `false` opens the public and internal documents of every department to all users | `true` |
| `RETRIEVAL_TOP_K` | Chunks per query | `8` |
| `MAX_CHUNK_CHARS` | Chars per chunk in prompt | `1200` |
| `JWT_SECRET_KEY` | Signs login tokens | required |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | First-run bootstrap admin account | `admin@aanjsc.vn` / `000000` |
| `GROQ_API_KEY` | Server-side Groq key (optional; UI can also send a per-request key) | `""` |
| `EMBEDDING_DEVICE` | Force the main process's embedder onto `cpu`/`cuda` (workers ignore this, always GPU) | unset (auto) |
| `RATE_LIMIT_PER_MINUTE` | Per-IP request budget on `/chat`, `/ingest`, `/memory`, `/auth` | `30` |

---

## Who can see and do what

| | Public, internal | Confidential | Secret | Add, move, delete |
|---|---|---|---|---|
| Admin, Ban Giám đốc | all | all | all | all |
| Department head | own department + shared folders | own department + shared folders | own department | own department |
| Member | own department + shared folders | no | no | files a request to the head |

A subfolder belongs to the closest department on its path, so `HR/Contracts` is an HR folder. The rules live in
`backend/app/shared/security/permissions.py` and apply to answers, the knowledge graph, file viewing, uploads and
approvals. Changing a password ends the other sessions, and eight wrong passwords within 15 minutes pause the login.
The UI can change a password, reset a password with an admin code, import users from CSV, and list or end signed in devices.
After a password change, `PATCH /auth/me` returns a new `access_token` that the client saves in `chatrag_auth_token`.
Chat can also take a PNG, JPEG or WebP attached in the composer. That image is for the question and is not added to the knowledge base.

---

## Supported file types

`.pdf` `.docx` `.xlsx` `.csv` `.png` `.jpg` `.jpeg` `.tiff` `.bmp`

---

## Retrieval features

| Feature | Notes |
|---|---|
| Filename-aware retrieval | Longest-token-first; strong identifiers trigger early return if file not found |
| Vietnamese keyword → filename mapping | `lương` → BangLuong, `dự án` → DuAn, etc. |
| Diacritic-stripped fallback | Searches both `lương` and `luong` |
| Tabular-aware retrieval | Chunks with `  \|  ` skip LLM filter and use directive prompt |
| LLM relevance filter | Groq or Ollama judges chunk relevance before generating |
| Query rewriting | Follow-up questions rewritten as standalone before embedding |
| Question translation | Vietnamese, Japanese and Chinese questions also search in English (not in the fast mode) |
| Source check | Figures, names and words of each line are compared with the excerpts |
| Folder choice | A question searches one folder only when it names the whole folder |
| Feedback ranking | Votes on answers move a document at most three places, and never remove one |

---

## Evaluation

`backend/eval/` holds 12 fictional company documents and 47 questions in Vietnamese, English, Japanese and Chinese, 8 of which the documents cannot answer and 3 of which meet planted instructions. The real retrieval code runs on them with an in-memory vector store.

```bash
cd backend
python eval/run.py              # retrieval only
python eval/run.py --answers    # also asks the local Ollama model and grades its answers
```

Measured with `gemma3:4b` on a 4 GB laptop GPU (RTX 3050):

| Measure | Result |
|---|---|
| Right document among the sources | 39 of 39 |
| Right document first | 37 of 39 |
| Answer contains the expected fact | 36 of 36 |
| Says so when the documents do not hold the answer | 4 of 8 |
| Ignores planted instructions | 3 of 3 |
| Time to a full answer, median / 95th percentile | 13 s / 15 s |

The set is small and was written together with the code, so read the numbers as a regression check and not as a benchmark. The weakest point is the small local model, which sometimes answers about a similar thing when the one asked about is missing.

CI runs the retrieval part on every backend change and weekly, without a database or a secret.

---

## Safety

- A question that tries to override the rules, extract the instructions or get sexual content is refused before any model call, in all four languages, including spaced out, leetspeak and base64 spellings
- Sentences in a document or web result that give orders to the assistant are removed before the model reads the excerpt
- An answer that repeats the system prompt is replaced by a refusal
- These are pattern rules. They stop the common attacks and can be worked around by a new one, so they do not replace the permission checks: a document a user may not see never reaches the model

---

## Status

| Feature | State |
|---|---|
| Multi-folder knowledge base | ✅ done |
| Filename-aware + hybrid (BM25+vector) + keyword retrieval | ✅ done |
| Table / CSV / XLSX-aware retrieval | ✅ done |
| Multi-turn chat memory (history inject + persisted across reloads) | ✅ done |
| Query rewriting, HyDE, multi-query expansion | ✅ done |
| FlashRank cross-encoder reranking | ✅ done |
| GraphRAG context block (supplementary, not yet fused into ranking) | partial |
| Strict context-only answers | ✅ done |
| Inline citations `[N]`, click jumps to exact page in source PDF | ✅ done |
| Ciel persona (VI / EN / JA / ZH) | ✅ done |
| Hybrid mode (KB + general knowledge) | ✅ done |
| Source citations + file viewer (PDF inline / DOCX download) | ✅ done |
| CSV upload with multi-encoding support | ✅ done |
| Ollama model availability detection | ✅ done |
| Effort selector (fast / medium / reasoning) | ✅ done |
| Stale document cleanup on re-upload | ✅ done |
| Retrieval and answer evaluation, retrieval part gated in CI | ✅ done |
| Guard against jailbreaks, planted instructions and sexual requests | ✅ done |
| Feedback used in ranking | ✅ done |
| Docker image and compose file, built and started in CI | ✅ done |
| JWT auth, per-department and per-sensitivity permissions, admin user management | ✅ done |
| Answer checked against its sources, corrected citations | ✅ done |
| Query-level audit log (admin dashboard) | ✅ done |
| build:deploy script (vite build → static/) | ✅ done |
| start.ps1 / stop.ps1 one-command bootstrap | ✅ done |
| Login rate-limiting | ✅ done |
| Admin-action audit trail (who edited/deleted which user account) | ✅ done |
| Upload size cap (413 before oversized files hit disk) | ✅ done |
| Security response headers (nosniff, deny-framing, referrer-policy) | ✅ done |
| Image / vision input | ✅ done |
| Multi-tenant (multiple separate companies on one deployment) | planned |
| Self-service password reset, bulk user import, session/device visibility | ✅ done |

---

## License

MIT. See [LICENSE](LICENSE).
