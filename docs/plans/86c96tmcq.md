# Plan: Frontend setup - React app, auth pages, and empty Dashboard shell

**Task ID:** 86c96tmcq
**Branch:** 86c96tmcq/frontend-setup
**Status:** IMPLEMENTED

## Summary

Initialize the React + TypeScript + Vite frontend project. Implement Login and Create Account pages with the two-panel split layout. Set up routing, Zustand auth store, and API client. Create auth API endpoints in the backend (login, register, logout, current user). Build an empty authenticated Dashboard shell.

## Steps

1. **Init Vite + React + TypeScript** in `frontend/` using pnpm
2. **Install dependencies**: React Router, Zustand, Tailwind CSS, shadcn/ui, lucide-react
3. **Add backend auth API endpoints** — DRF views for login, register, logout, get current user (session-based)
4. **Create API client** — fetch-based with `/api/` base, `credentials: "include"` for session cookies
5. **Create Zustand auth store** — user state, login/register/logout actions, loading state
6. **Create auth layout** — two-panel split component (left form panel, right decorative panel)
7. **Implement Login page** — email, password, "keep me logged in", error state with red banner
8. **Implement Create Account page** — first/last name, email, password, confirm password
9. **Create auth guard** — redirect to /login if not authenticated
10. **Create empty Dashboard shell** — sidebar placeholder, header, main content area
11. **Set up routing** — /login, /register, / (protected dashboard)
12. **Configure Vite proxy** — `/api/` → Django backend
13. **Update Dockerfile** — handle dev mode properly
14. **Add tests** — backend auth endpoints, frontend component tests (basic)

## Files to create/modify

### Backend (auth endpoints)
- `backend/api/views_auth.py` — Login, Register, Logout, CurrentUser views (new)
- `backend/api/urls.py` — Add auth routes
- `backend/api/tests/test_auth_api.py` — Auth endpoint tests (new)
- `backend/config/settings.py` — CORS settings for frontend

### Frontend (new project)
- `frontend/package.json`
- `frontend/tsconfig.json`
- `frontend/vite.config.ts`
- `frontend/tailwind.config.ts` / `frontend/postcss.config.js`
- `frontend/index.html`
- `frontend/src/main.tsx`
- `frontend/src/App.tsx`
- `frontend/src/lib/api.ts` — API client
- `frontend/src/stores/auth.ts` — Zustand auth store
- `frontend/src/components/auth/AuthLayout.tsx` — Two-panel layout
- `frontend/src/pages/LoginPage.tsx`
- `frontend/src/pages/RegisterPage.tsx`
- `frontend/src/pages/DashboardPage.tsx`
- `frontend/src/components/auth/AuthGuard.tsx`
- `frontend/src/router.tsx` — React Router config

### Config
- `docker-compose.yml` — May need frontend env/proxy updates
- `frontend/Dockerfile` — Update for dev mode

## Dependencies

### Backend
- `django-cors-headers` — CORS for frontend ↔ backend

### Frontend (pnpm)
- react, react-dom
- react-router (v7)
- zustand
- tailwindcss, @tailwindcss/vite
- lucide-react
- shadcn/ui components (button, input, checkbox, label, card)

## Risks / Considerations

- Backend uses SessionAuthentication with CSRF — frontend needs to handle CSRF token
- Vite dev server proxies `/api/` to Django to avoid CORS in dev
- In production, CORS headers needed via django-cors-headers
- Google sign-in button is visual only (not functional yet)
- Dashboard shell is intentionally empty — content is a separate ticket
