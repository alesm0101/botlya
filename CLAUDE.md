# Botlya - Claude Instructions

## Language

- All generated code (variables, functions, classes, comments, commits, etc.) MUST be in English.

## Tech Stack

### Backend
- Django (API REST)
- Django Allauth
- PostgreSQL

### General
- Always use pnpm as the package manager (never npm or yarn).
- Use Docker for the development environment.

### Frontend
- React
- TypeScript
- React Router
- Zustand
- shadcn/ui
- Tailwind CSS
- Vite (Rolldown-Vite)
- OXC
- Vitest
- React Testing Library
- Playwright

## Frontend
- When working with frontend files (.ts, .tsx, .css, .js, .jsx), follow the instructions from `/frontend-guide`.

## Permissions
- Whenever the user approves a tool permission, automatically add it to `.claude/settings.local.json` under `permissions.allow` so it won't be requested again in future sessions.
