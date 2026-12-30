---
description: Generates or updates the API reference for LLMs
argument-hint: "[app ...]"
---

# APIs for LLM

Generates or updates the `llm-api.md` files inside each backend app, and the index in `docs/llm-apis.md`. These files serve as quick context so Claude knows the available APIs without having to analyze the code.

## File structure

```
backend/<app>/llm-api.md      ← endpoint reference per app
docs/llm-apis.md              ← index with links to each app
```

## Format per endpoint

```
### [METHOD] [URL]
- Auth: [required permission]
- Request: [body fields or query params]
- Response 200: [main response fields]
- Response 201: [fields if applicable]
- Response 400: [validation error example]
- Response 403: {"detail": "..."}
- Response 404: {"detail": "Not found."}
- Notes: [relevant notes, e.g., "auto-sets tenant", "paginated"]
```

## Arguments (optional)

If invoked with an argument, only update the given apps. Examples:
- `/_apis-for-llm blog` — only regenerates `backend/blog/llm-api.md`
- `/_apis-for-llm blog pages` — regenerates blog and pages
- `/_apis-for-llm` (no arguments) — regenerates ALL apps

## Instructions

1. **Read** `backend/api/urls.py` to get the registered endpoints (of the apps in scope).
2. **Read** `backend/api/serializers.py` to learn the input and output fields.
3. **Read** `backend/api/viewsets.py` to learn the permissions, custom actions and special behavior.
4. **Read** `backend/config/settings.py` to get the DRF configuration (pagination, authentication).
5. **For each app in scope**:
   - **If `backend/<app>/llm-api.md` does not exist**: create it with all the endpoints of that app.
   - **If it already exists**: update it with the changes (add new endpoints, modify changed ones, delete removed ones).
6. **Update `docs/llm-apis.md`** only if a new app was added — add the link to the index.

## Rules

- The file must be in **English**.
- Include ALL endpoints of each app, including nested ones and custom actions.
- Document the permissions of each endpoint (IsTenantViewer, IsTenantEditor, IsTenantAdmin).
- Document the read_only fields and the auto-assigned ones (tenant, author, slug).
- Document ALL possible response codes on each endpoint (200/201, 400, 403, 404).
- Include the base URL of the interactive documentation (Swagger, ReDoc) in the index.
- Add a header with the last-updated date in each file.
- When adding a new app, also add it to the index in `docs/llm-apis.md`.
