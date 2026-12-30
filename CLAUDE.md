# Botlya - Claude Instructions

## Language

- All generated code (variables, functions, classes, comments, commits, etc.) MUST be in English.

## Tech Stack

### Backend
- Django (API REST)
- Django Allauth
- django-axes (brute force protection: 5 attempts per 30 min per user+IP)
- PostgreSQL

### General
- Always use pnpm as the package manager (never npm or yarn).
- Use Docker for the development environment.
- All dependencies MUST use pinned (exact) versions — no `^`, `~`, or ranges. Applies to both `package.json` and `requirements.txt`.

### Frontend
- React
- TypeScript
- React Router
- Zustand
- shadcn/ui — **ALWAYS** prefer shadcn components over custom ones. If a piece of UI functionality (tooltip, dialog, dropdown, etc.) is available in shadcn/ui, install it via `pnpm dlx shadcn@latest add <component>` and use it instead of building a custom one. Only build custom when shadcn doesn't offer it.
- react-hook-form + zod (with `@hookform/resolvers/zod`) — all forms MUST use `react-hook-form` with a `zod` schema and the shadcn `Form` component. No manual `useState` per field, no manual validation.
- Tailwind CSS — **ALWAYS** use shadcn/ui semantic color classes (`bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-muted`, `bg-accent`, `hover:bg-accent`) instead of hardcoded Tailwind colors (`bg-white`, `bg-slate-50`, `text-slate-900`, etc.). This ensures dark mode works automatically. Only use hardcoded colors for brand/accent elements (indigo, emerald, etc.) that should stay the same in both themes.
- Vite 8 (Rolldown)
- Oxlint + ESLint — `pnpm lint` runs `oxlint && eslint .`. Oxlint (`.oxlintrc.json`) owns the general, type-aware TypeScript and jsx-a11y rules; ESLint keeps the React rules (`react-hooks`, `react-refresh`) and skips everything Oxlint checks (`eslint-plugin-oxlint`).
- Vitest
- React Testing Library
- Playwright (not set up yet — E2E is a separate task)
- Lucide React (only icon library — never use other icon packages)
- Structure by feature: `src/features/<name>/` (each feature's API client, pages, components and hooks), `src/shared/` (ui, shared components, API client, stores, i18n…) and `src/app/` (router and layout shell). A feature never imports another feature or `app/`; `shared/` never imports either. Oxlint enforces it. Details in `_frontend-guide` → Structure by feature.
- react-i18next + i18next (all user-facing text MUST use translation keys, never hardcode strings). Spanish copy is Castilian Spanish with **tú** (never voseo: "Introduce", "Puedes" — not "Ingresá", "Podés").

## Development Guides
- Backend (.py): follow the `_backend-guide` skill (`.claude/skills/_backend-guide/`).
- Frontend (.ts, .tsx, .css, .js, .jsx): follow the `_frontend-guide` skill (`.claude/skills/_frontend-guide/`).
- Project skills live in `.claude/skills/<name>/SKILL.md` (one folder per skill; supporting files go next to `SKILL.md`).
- Skills are written in English. Each one has a Spanish copy for the user's quick reference in `docs/es/skills/<name>.md`. Whenever a `SKILL.md` is created, changed or removed, update its Spanish copy in the same commit so both say the same thing (Castilian Spanish with tú). The copy is reference only: agents follow `SKILL.md`.

## Git

- All commits MUST follow the [Conventional Commits](https://www.conventionalcommits.org/) format: `type(scope): description` (e.g., `feat: add user model`, `fix(auth): resolve login redirect`, `docs: update README`).
- Common types: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `ci`, `build`, `perf`.

## Worktrees (parallel work)

- To work in a separate worktree, ALWAYS create it with `scripts/worktree.sh up <branch> [base]` (from the main checkout) — never with plain `git worktree add` nor Claude's built-in worktree tool. The script gives the worktree its own Docker stack (own ports, own empty DB), so tests and the dev server run that worktree's code.
- Inside the worktree, run every `docker compose` command from the worktree folder. Never run its tests through another folder's stack.
- Open its app at `http://127.0.0.1:<port>` (printed by the script), not `localhost`.
- When done, remove it ONLY with `scripts/worktree.sh down <branch>` — never `rm -rf` or `git worktree remove`, which leave the containers running.

## Documentation

- **`docs/plans/`** — Implementation plans for each ClickUp task. These serve as LLM context for future sessions. Always read existing plans before starting a new task to understand prior decisions and project state.
- **`docs/ARCHITECTURE.md`** — Living document with technical decisions, project structure, and patterns. Must be updated whenever a task introduces architectural changes (new apps, models, middleware, etc.).

## Permissions & Claude settings
- `.claude/settings.json` is committed and shared: generic permissions and project config only — **never** secrets.
- `.claude/settings.local.json` is gitignored and personal: secrets (e.g. `env.CLICKUP_MCP_API_KEY`), machine-specific paths, one-off commands, and MCP approvals (`enabledMcpjsonServers`).
- Whenever the user approves a tool permission, automatically add it to `permissions.allow` in `.claude/settings.json` if it is generic (e.g. `Bash(pnpm test *)`), or in `.claude/settings.local.json` if it contains absolute paths, secrets, or is a one-off command.
- MCP servers are declared in `.mcp.json` (committed) and read secrets via `${VAR}` expansion — never hardcode keys there.
