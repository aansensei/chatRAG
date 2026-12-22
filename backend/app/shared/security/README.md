# shared/security

## `permissions.py`

The only place that decides who may read or change a document. The API, the retrieval code and the
knowledge graph all ask these functions:

- `is_admin_or_leadership(user)`: admins and Ban Giám đốc read and manage everything.
- `can_read_collection(user, collection)`: everyone else reads their own department's folders plus shared folders.
- `can_read_document(user, collection, sensitivity)`: the folder rule plus the sensitivity. Confidential needs a
  department head, secret needs the head of the owning department. An unknown sensitivity is treated as secret.
- `has_write_authority(user, collection)`: a department head manages the folders of their own department.
- `owning_department(collection)`: the closest department on the folder path, so `HR/Contracts` belongs to HR.
- `match_collection(name, existing)`: finds an existing folder whatever its letter case.

Names are compared through `name_key`, which ignores letter case, outer spaces and the Unicode form of accents.

A document the user may not read answers with 404, so its existence is not revealed.

JWT signing and verification is inline in `presentation/api/auth/__init__.py`. Each token carries the user's
`token_version` and a session id (`sid`). Changing the password raises `token_version`, which ends every older session.
Each request also checks that the session row in `users.db` is still active, so ending one device does not require a version bump.

Tests: `tests/test_permissions.py` and `tests/test_access_api.py`.
