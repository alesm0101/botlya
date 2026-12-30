---
description: Implements a ClickUp task with the full workflow
argument-hint: "[clickup-task]"
---

# ClickUp Fix Task

Full workflow to implement a ClickUp task: analyze, plan, approve and implement.

## Arguments

Takes a **task ID** or **ClickUp URL** as argument (e.g., `86c8rp2kk` or `https://app.clickup.com/t/86c8rp2kk`).

## Workflow

### Phase 1: Setup

1. **Read the task** using `mcp__clickup__get_task` with the given ID.
2. **Change status** to `IN DEVELOPMENT` using `mcp__clickup__update_task_status`.
3. **Create branch** from an up-to-date `main`:
   ```
   git checkout main && git pull origin main
   git checkout -b <task_id>/<short-description>
   ```
   - The branch name must start with the task ID followed by a short kebab-case description.
   - Example: `86c8rp2kk/init-django-project`

### Phase 2: Analysis and Plan

4. **Read prior context**:
   - Read `docs/ARCHITECTURE.md` to understand the current architecture.
   - Read the existing plans in `docs/plans/` to understand prior decisions and project state.
5. **Analyze the task**: read the current codebase, understand the context, identify affected files and dependencies.
6. **Create an implementation plan** in a markdown file:
   - Path: `docs/plans/<task_id>.md`
   - Plan structure:
     ```markdown
     # Plan: [Task Title]

     **Task ID:** [id]
     **Branch:** [branch_name]
     **Status:** PENDING APPROVAL

     ## Summary
     [Brief description of what will be implemented]

     ## Steps
     1. [Step 1 with details]
     2. [Step 2 with details]
     ...

     ## Files to create/modify
     - `path/to/file.py` — [what changes]
     ...

     ## Dependencies
     - [New packages if any]

     ## Risks / Considerations
     - [Anything to watch out for]
     ```

7. **Show the plan to the user** and ask for explicit approval.

### Phase 3: Approval

8. **If the user asks for changes**: update the plan in the MD, show the changes and ask for approval again.
9. **If the user approves**: mark the plan as `APPROVED` in the MD and continue.

### Phase 4: Update ClickUp

10. **Update the ticket** in ClickUp using `mcp__clickup__create_task_comment` with the technical details. Do NOT overwrite the existing description. Use a comment with the format:
   ```
   🤖 Technical Details (updated by AI)

   Branch: <branch_name>
   Plan: docs/plans/<task_id>.md

   Steps:
   1. [summary of each plan step]
   ```

### Phase 5: Implementation

11. **Implement** following the approved plan step by step.
    - Follow the project conventions (see CLAUDE.md).
    - Tests first (TDD), not at the end: backend per `/_backend-guide` → Testing; frontend per `/_frontend-guide` → Tests (every ticket that touches `frontend/` adds or updates tests).
    - For backend files (.py), follow the instructions in `/_backend-guide`.
    - For frontend files (.ts, .tsx, .css, .js, .jsx), follow the instructions in `/_frontend-guide`.
    - All code in English.
    - If you create endpoints with `@api_view` (function-based views), add drf-spectacular's `@extend_schema` so they show up in Swagger (`/api/docs/`). ViewSets show up automatically.
    - Do not ask for approval for each individual change; implement the whole plan.

### Phase 6: Simplification, Validation, Commit, Push and Review

12. **Simplify**: run `/simplify` on the change, without asking. It applies the fixes itself (reuse, leftover code, efficiency); the step 13 validations also cover whatever it touches. If a fix changes behavior or goes beyond the plan, undo it.

13. **Before committing**, run validations:
    - Backend (if the ticket touches `backend/`): `docker compose exec backend python manage.py test`.
    - Frontend (if the ticket touches `frontend/`): `docker compose exec frontend pnpm test:coverage` (the tests plus the minimum coverage thresholds in `vitest.config.ts`; if the PR adds tests, raise the global threshold to the measured value), `docker compose exec frontend pnpm exec tsc -b --noEmit`, `docker compose exec frontend pnpm lint` (Oxlint + ESLint) and `docker compose exec frontend pnpm build` (catches what tsc doesn't see: imports, aliases, Vite config). Every frontend ticket adds or updates tests (see `/_frontend-guide` → Tests).
    - If the tests, type-check, linter or build fail, fix the errors and validate again until they pass.

14. **Visual check (optional).** Do it only if the change alters what is seen (new screen, layout, styles, empty/error states) or if the user asks for it; skip it for logic, backend or tooling changes.
    - Start the branch's app (`run` skill; in a worktree, its port at `http://127.0.0.1:<port>`) and log in with a development user. If there is none or the screen needs data that doesn't exist, skip it and say so in the summary.
    - With the built-in browser or Chrome, capture each touched screen: desktop and mobile (~390 px), light and dark.
    - Review the screenshots: untranslated or truncated text, overflow, contrast in dark mode, visible focus. Whatever is wrong gets fixed, then go back to step 13.
    - Screenshots go to the scratchpad, never to the repo. In the summary, their full paths and what you found.

15. **Update `docs/ARCHITECTURE.md`** if the task introduced architectural changes (new apps, models, middleware, patterns, technical decisions). If there were no architectural changes, skip this step.

16. **Update the LLM API docs** if the task created or modified API endpoints. Only update the `llm-api.md` files of the affected apps (e.g., if only blog changed, only regenerate `backend/blog/llm-api.md`). If a new app with endpoints was added, create its `llm-api.md` and add it to the `docs/llm-apis.md` index. Follow the `/_apis-for-llm` format. If there were no endpoint changes, skip this step.

17. **Once all validations pass**, without asking for approval:
    - Update the plan status in the MD to `IMPLEMENTED`.
    - Stage all relevant files.
    - Commit with semantic format: `feat(<scope>): <description>` referencing the task ID in the body.
      ```
      feat(tenants): add tenant model and base infrastructure

      Implements ClickUp task 86c8rp2n9

      <Co-Authored-By trailer identifying the session>
      ```
    - Push the branch to the remote.

18. **Create Pull Request** using `gh pr create`:
    - Title: the main commit message (without the body)
    - Body with format:
      ```
      ## Summary
      - [plan bullet points]

      ## ClickUp Task
      [task URL]

      ## Test plan
      - [ ] Backend tests pass (if `backend/` changed)
      - [ ] Frontend tests added/updated for the feature (if `frontend/` changed)
      - [ ] Frontend tests, type-check, lint and build pass (if `frontend/` changed)
      - [ ] Visual check (if done): screens and findings

      🤖 Generated with [Claude Code](https://claude.com/claude-code)
      ```

19. **Risk-based review.** Look at the PR's files (`gh pr diff <num> --name-only`). If any touches a sensitive area, run `/_adversarial-review <num>` without asking; invoking this skill counts as a user request to use that workflow. Sensitive areas:
    - authentication, 2FA, sessions, hijack and permissions (`backend/accounts/`, `backend/core/` for permissions/hijack/csrf, `views_auth*`/`views_2fa*` views, permission classes, `get_queryset`/`get_permissions`);
    - public or API-key endpoints (`views_public*`, public serializers);
    - `backend/config/settings.py`, `.env*.example`;
    - deployment: `deploy/`, `docker-compose*.yml`, `Dockerfile`, Caddy;
    - migrations (`*/migrations/*.py`);
    - file upload or serving (uploads, `MEDIA_*`).

    With the report:
    - **Confirmed**: fix them on the same branch, rerun the step 13 validations, commit and push.
    - **Plausible** and **unverified**: don't touch them; they go in the summary for the user to decide.
    - Add a line `Adversarial review: N confirmed (fixed in <hash>), M plausible` to the PR body.

    If it touches no sensitive area, run `/code-review medium <num>` instead, without asking. Fix the findings that are real bugs on the same branch, rerun the step 13 validations, commit and push; the doubtful ones go in the summary. Add a line `Code review: N fixed (<hash>), M pending` to the PR body. In the summary, offer the adversarial review in one line in case the user wants it anyway.

20. **Change the ticket status** to `IN REVIEW` using `mcp__clickup__update_task_status`.

21. **Show the user a final summary**, starting with the PR URL:
    - PR URL
    - Branch name
    - Commit hash
    - Files changed
    - Link to the ClickUp task
    - Review (adversarial or `/code-review`): fixed, pending decision and, if it was `/code-review`, the offer of the adversarial one.
    - Visual check: screenshot paths and findings, or why it was skipped.

## Important notes

- NEVER overwrite the ticket description in ClickUp, only add comments.
- NEVER merge to main, only push the branch.
- If something fails during implementation, inform the user and don't leave the code in a broken state.
- The plan MD must be committed along with the code.
