# Botlya - Claude Instructions

## Stack Tecnológico

### Backend
- Django (API REST)
- Django Allauth
- PostgreSQL

### General
- Usar siempre pnpm como package manager (nunca npm ni yarn).
- Usar Docker para el entorno de desarrollo.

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
- Cuando trabajes con archivos frontend (.ts, .tsx, .css, .js, .jsx), sigue las instrucciones de `/frontend-guide`.

## Permisos
- Cada vez que el usuario apruebe un permiso de herramienta, agregarlo automáticamente a `.claude/settings.local.json` en `permissions.allow` para no volver a pedirlo en futuras sesiones.
