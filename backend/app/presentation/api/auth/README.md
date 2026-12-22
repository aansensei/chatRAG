# presentation/api/auth

JWT auth and user management. Mounted at `/auth`.

The UI now has change password, reset, CSV import, and session screens that call the endpoints below.

## Endpoints

| Method | Path | Access | Purpose |
|---|---|---|---|
| POST | `/auth/login` | public | Email and password. Returns `{access_token, token_type, user}`. Creates a session row and puts its id in the JWT as `sid`. |
| POST | `/auth/logout` | any logged-in user | Ends the current session |
| GET | `/auth/me` | any logged-in user | Current user profile, including `must_change_password` and `session_id` |
| PATCH | `/auth/me` | any logged-in user | Self-service email or password change. Requires `current_password`. A new password ends other sessions and returns a new `access_token` that the client must save. |
| POST | `/auth/reset-password` | public | Email, one time code, and new password. Ends every session of that user. |
| GET | `/auth/sessions` | any logged-in user | Signed in devices with last activity |
| DELETE | `/auth/sessions/{id}` | any logged-in user | End one session |
| POST | `/auth/sessions/end-others` | any logged-in user | End every session except the current one |
| POST | `/auth/sessions/end-all` | any logged-in user | End every session, including the current one |
| GET | `/auth/users` | admin | List all users |
| GET | `/auth/users/export` | admin | CSV of users. Cells that start with `=`, `+`, `-`, or `@` are prefixed so a spreadsheet does not treat them as formulas. |
| POST | `/auth/users` | admin | Create a user (email, password, role, department, expiry) |
| POST | `/auth/users/import/preview` | admin | CSV preview. Returns per row errors and creates nothing. |
| POST | `/auth/users/import/confirm` | admin | Revalidates the same CSV, then creates users with temporary passwords and `must_change_password`. |
| POST | `/auth/users/{id}/reset-code` | admin | Issue a one time reset code. Shown once. Stored hashed. Valid 30 minutes. |
| PATCH | `/auth/users/{id}/expiry` | admin | Set or clear account expiry |
| PATCH | `/auth/users/{id}/department` | admin | Assign department (scopes which folders the user can see) |
| PATCH | `/auth/users/{id}/department-head` | admin | Toggle department-head flag |
| DELETE | `/auth/users/{id}` | admin | Remove a user (cannot self-delete) |

Every admin action on another user's account is logged via
`admin_audit_store.log_admin_action`. See `GET /metrics/admin-audit`.

## `PATCH /auth/me`

Request body:

```
{ "current_password": "...", "new_email": optional, "new_password": optional }
```

If `new_password` is set, it must be at least 8 characters. The response is the updated user plus `access_token`. The frontend must write that token to `chatrag_auth_token`. Other devices lose access because `token_version` rises and their session rows are revoked. The current session continues.

If only the email changes, the response is the updated user and there is no new token.

## Password reset

No SMTP. An admin generates a code with `POST /auth/users/{id}/reset-code`. The response includes `code` once. The database stores only a bcrypt hash, the user id, expiry, and a used flag.

The user submits `POST /auth/reset-password` with `{email, code, new_password}`. A successful reset marks the code used, sets the new password, and ends every session.

Code generation is limited to 5 per admin in 15 minutes. Code use is limited to 8 attempts per email and address in 15 minutes.

## CSV import

Required columns: `email`, `role`, `department`. Optional: `is_department_head`, `expires_at`.

Preview never creates users. Confirm refuses the whole file if any row still has errors. Departments go through `canonical_department`. An empty department is allowed. Temporary passwords are 12 characters and must be changed at first login. Confirm returns the created users with `temporary_password` and a formula safe `csv` string.

## Auth model

- Tokens: HS256 JWT, `JWT_SECRET_KEY` / `JWT_ALGORITHM` / `JWT_EXPIRE_MINUTES`. No refresh endpoint. Each token carries `ver` (`token_version`) and `sid` (session id).
- Sessions live in `users.db` table `login_sessions`. Every authenticated request checks that the session row exists and is not revoked, then updates last activity. Tokens issued before this change have no `sid` and are rejected.
- Passwords: bcrypt via `passlib`, 8 character minimum.
- First run: `bootstrap_admin()` seeds one admin account from `ADMIN_EMAIL` / `ADMIN_PASSWORD` if `users.db` is empty.
- Permissions: `get_collections` (used by `/chat`, `/ingest`) resolves to `None` (unrestricted) for admins and Ban Giám đốc, otherwise the caller's department folder plus shared folders. Sensitivity is checked per document, see `shared/security/permissions.py`.
- Rate-limited: `/auth/*` shares the same per-IP budget as `/chat` / `/ingest` / `/memory` (`presentation/middleware/rate_limit.py`), and eight wrong passwords for one email from one address within 15 minutes pause that login (429).

## Known gaps

There is still no cascade cleanup when a department or folder is deleted while users still reference it.
