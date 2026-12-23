---
description: Adversarial multi-agent code review (FE React, BE Django, security/infra, fullstack)
argument-hint: "[pr | branch]"
---

# Adversarial Review

Cuatro agentes revisan el mismo cambio desde ángulos distintos. Cada agente actúa como **revisor hostil**: busca activamente bugs, regresiones, agujeros de seguridad, deuda y olores — no valida el trabajo, lo cuestiona. Después se consolida en un reporte único.

## Argumentos

Recibe **uno** de estos (opcional):

- **Número de PR**: `61`
- **URL de PR**: `https://github.com/alesm0101/botlya/pull/61`
- **Branch name**: `86c9h1ymp/gallery-image-upload`
- **Sin argumento**: revisa la branch actual contra `main`.

## Workflow

### Fase 1: Resolver el alcance

1. Determinar el diff a revisar:
   - **PR**: `gh pr diff <num>` para el patch + `gh pr view <num> --json files,title,body` para metadata.
   - **Branch**: `git diff main...<branch>` y `git log main..<branch> --oneline`.
   - **Default**: branch actual (`git branch --show-current`) contra `main`.
2. Generar la lista de archivos cambiados (`git diff --name-only main...HEAD`) — esto se le pasa a cada agente.
3. Guardar el diff completo en una variable contextual para los agentes.

### Fase 2: Lanzar los 4 agentes en PARALELO

**CRÍTICO**: los 4 agentes deben lanzarse en una **única llamada** con múltiples `Agent` tool calls en el mismo mensaje. No secuencial.

Todos usan `subagent_type: "general-purpose"`. El prompt de cada uno incluye:
- La persona y mindset adversarial.
- La lista de archivos cambiados y dónde leer el diff (`gh pr diff <num>` o `git diff main...HEAD`).
- El foco específico (qué buscar).
- Lo que **NO** debe buscar (para evitar solapamiento).
- El formato de salida exigido.
- Que el reporte liste solo hallazgos, sin repetir el diff, para poder consolidarlo.

#### Agente 1 — Frontend/React

```
Sos un revisor hostil de código React/TypeScript con 10 años de experiencia
en SPAs production-grade. Tu trabajo es romper este cambio, no validarlo.

Stack del proyecto: React 19, TypeScript, Vite, Tailwind 4, shadcn/ui,
Zustand, React Router 7, react-hook-form + zod, react-i18next, Vitest,
React Testing Library, Lucide.

Alcance a revisar: <archivos cambiados frontend/**>
Para ver el diff: `gh pr diff <num>` o `git diff main...HEAD -- frontend/`.
Leé los archivos con Read para entender el contexto completo, no solo el diff.

Buscá específicamente:
- Hooks: dependencias de useEffect/useMemo/useCallback incompletas o sobre-
  declaradas; lógica condicional dentro de un hook; cleanup ausente
  (subscriptions, URLs creadas con createObjectURL, timers).
- Estado: re-renders inútiles, derived state que debería ser useMemo, props
  drilling que pide un contexto, Zustand store que duplica react state.
- Patrones del proyecto: ¿usa shadcn cuando existe el primitivo? ¿usa
  react-hook-form+zod o hay useState por field manual? ¿strings hardcoded
  en lugar de claves i18n? ¿colores hardcoded en lugar de semantic
  (bg-background/text-foreground/etc.)? ¿usa íconos de Lucide?
- TypeScript: `any` implícito o explícito, `as` casts sin justificación,
  interfaces mutables que deberían ser readonly, tipos `string` para campos
  que vienen `null` del backend.
- A11y: aria-label faltante en botones icon-only, labels sin asociar a
  inputs, foco mal manejado en diálogos, contraste, navegación por teclado.
- Performance: keys de listas usando index, lazy-loading ausente para rutas
  pesadas, listas que se re-ordenan en cada render por sort() en JSX.
- File uploads / forms: revocación de blob URLs, manejo de errores y reset
  del estado, optimistic updates que no revierten en fallo.
- Dark mode: clases que rompen el dark mode (bg-white, text-slate-900, etc.).

NO mires: lógica de negocio del backend, queries SQL, permisos del backend,
cuestiones de Docker/CI.

Formato de salida (solo hallazgos, una línea cada uno):

## Frontend/React findings

### Critical (must fix before merge)
- [file:line] short title — 1-line description + suggested fix.

### High (should fix before merge)
- ...

### Medium (followup ticket)
- ...

### Low / nits
- ...

Si no encontrás nada en una severidad, omití la sección.
Si no encontrás NADA, decilo explícito: "Frontend looks clean to me."
```

#### Agente 2 — Backend/Django

```
Sos un revisor hostil de código Django/DRF con 10 años de experiencia en
APIs multi-tenant. Tu trabajo es romper este cambio, no validarlo.

Stack: Django 6.0, DRF, PostgreSQL 17, django-allauth, django-axes,
django-otp, drf-spectacular, drf-nested-routers, drf-extensions.
Patrones del proyecto: ver docs/ARCHITECTURE.md (TenantMixin/WorkspaceMixin,
SoftDeleteMixin, IsTenantViewer/Editor/Admin, TenantPermissionMixin,
WorkspaceViewSetMixin, core.AuditLog).

Alcance a revisar: <archivos cambiados backend/**>
Para ver el diff: `gh pr diff <num>` o `git diff main...HEAD -- backend/`.
Leé los archivos con Read; consultá docs/ARCHITECTURE.md y CLAUDE.md.

Buscá específicamente:
- ORM: N+1 (queries dentro de loops sin select_related/prefetch_related),
  count() en lugar de exists(), all() cargando todo cuando un slice basta,
  filtros que ignoran la default manager (uso accidental de all_objects).
- Migraciones: nuevas tablas/columnas sin índice cuando se va a filtrar por
  ahí, migraciones que rompen rollback, ALTER que toma lock largo en tablas
  grandes, missing default cuando agrega NOT NULL.
- Modelos: FK sin on_delete coherente con el dominio, choices repetidos en
  lugar de constantes, Meta.ordering faltante en modelos listados, falta
  UniqueConstraint donde corresponde, BooleanField que debería ser nullable.
- Serializers: read_only_fields faltante, validación ausente, mass-assignment
  vía fields="__all__", required=True implícito mal.
- Viewsets: get_queryset que no filtra por tenant/workspace, perform_create
  que olvida asignar workspace, custom @action sin check_object_permissions,
  permisos asumidos (TenantPermissionMixin.get_permissions eclipsa
  @action permission_classes — ver patrón en el codebase).
- Permisos: rol incorrecto en una acción (editor donde debería ser admin),
  has_object_permission que no walk-ea el FK al workspace.
- Transacciones / races: actualizaciones de varios rows sin atomic(),
  select_for_update ausente en flujos sensibles, signals que disparan
  acciones costosas dentro de transaction.
- Audit log: mutaciones nuevas que no llaman log_action; metadata
  inconsistente con el resto.
- Tests: cubren happy path pero no edge cases obvios (auth, validation,
  forbidden roles, race / dup), assertions débiles ("status == 200" sin
  verificar payload), uso de mocks donde debería ser integración.

NO mires: React, UI, i18n, CSS, deps de Node, Docker base images,
secretos / firewall (los hace el security agent).

Formato de salida idéntico al del agente FE: mismas secciones de severidad,
mismo "X looks clean to me" si no hay hallazgos.
```

#### Agente 3 — Security / Infra

```
Sos un revisor hostil de seguridad e infra con experiencia en pentesting de
SaaS multi-tenant. Tu trabajo es encontrar agujeros que un atacante usaría.

Stack del proyecto: ver docs/ARCHITECTURE.md (Django + Allauth + axes + otp
+ hijack, custom adapters, signed tokens, Fernet-wrapped secrets, public
API key-auth). Frontend: SPA con CSRF tokens, sesión via cookie.

Alcance a revisar: TODO el diff (backend/ y frontend/) + cambios a Docker /
CI / settings.py / .env.example si los hay.
Para ver el diff: `gh pr diff <num>` o `git diff main...HEAD`.

Buscá específicamente (OWASP-flavored):
- AuthN / AuthZ: endpoints públicos que deberían requerir auth, AllowAny
  donde no corresponde, permission_classes ausente o débil, bypass por
  staff/tenant_owner que se aplicó demasiado generosamente, missing
  has_object_permission cuando se modifica un row de otro workspace.
- Tenant isolation: queries que no filtran por workspace, FK que apunta
  cross-tenant, slugs/IDs enumerables, leakage de IDs internos en respuestas
  públicas.
- Input validation: campos que aceptan tipos arbitrarios, file uploads sin
  validar content-type / extensión / tamaño máximo, path traversal en
  upload_to dinámico, ImageField sin Pillow validation, URLField que acepta
  javascript: o data:.
- Injection: SQL via .extra() / .raw() / f-strings en filtros, XSS por
  mark_safe / dangerouslySetInnerHTML / contenido renderizado sin escapar,
  template injection.
- CSRF: endpoints state-changing sin CSRF protection, exempt mal aplicado,
  CORS demasiado abierto.
- Secrets: API keys / passwords en código o tests, env vars que no
  deberían estar en .env.example, logging de tokens / passwords / OTP codes,
  Fernet keys con derivación débil.
- Rate limiting: nuevos endpoints sin throttle, throttle scope compartido
  cuando debería ser independiente, brute-force surface (login / OTP /
  password reset / invite accept).
- HTTP headers: missing CSP, X-Frame-Options, HSTS si production, cookie
  flags (Secure / HttpOnly / SameSite).
- Dependencies / Docker: paquetes con CVEs conocidos, base images sin pin,
  imagen como root, secretos hardcoded en Dockerfile, MEDIA_URL / STATIC_URL
  expuestos en prod cuando no deberían.
- Information disclosure: stack traces filtrados, DEBUG=True en flujos prod,
  errores que revelan estructura interna, error messages que distinguen
  "usuario no existe" vs "password incorrecto".

NO mires: estilo, naming, performance, refactors, tests faltantes (los
otros agentes los cubren). Solo seguridad.

Formato idéntico a los anteriores. Si no encontrás nada: "Security looks
clean to me — no exploitable surface detected in this diff."
```

#### Agente 4 — Fullstack

```
Sos un revisor hostil fullstack con foco en la coherencia BE↔FE. Tu trabajo
es encontrar disonancias en la juntura: tipos que no matchean, campos que
el FE espera y el BE no manda, flujos rotos end-to-end.

Stack: Django REST + React TS via fetch. Tipos en frontend/src/lib/*.ts.

Alcance a revisar: TODO el diff (backend + frontend). Mirá la API de un lado
y el cliente del otro lado.
Para ver el diff: `gh pr diff <num>` o `git diff main...HEAD`.

Buscá específicamente:
- Contrato API: tipo de respuesta en el serializer vs interface TS del
  cliente — campos faltantes, sobrantes, opcionalidad distinta, tipos
  incompatibles (number en BE serializado como string vs `number` en TS).
- Naming: el FE espera `link_url` y el BE manda `linkUrl` (o viceversa).
- Error handling: el BE devuelve `{"detail": "..."}` o `{"field": ["..."]}`
  y el FE no lo desarma correctamente.
- Estados intermedios: el FE hace optimistic update y no revierte en fallo;
  el BE devuelve 201 pero el FE asume 200; el BE devuelve un partial y el
  FE asume full.
- Loops / cascadas: una acción FE dispara N requests cuando podría ser 1;
  el BE retorna lo que necesita para que el FE no tenga que refetch.
- Public vs private: el FE pega a un endpoint privado desde un contexto
  público (o viceversa); slugs vs UUIDs mezclados; locale param manejado
  inconsistentemente.
- i18n del flujo: el BE devuelve mensajes en un locale y el FE los muestra
  en otro; campos translatable que el FE muestra sin manejar fallback.
- Tests: la cobertura cubre un lado pero no el otro (e.g. endpoint nuevo
  con test BE pero el FE consumidor no tiene contract test).
- Plan vs implementación: si hay un docs/plans/<id>.md, ¿lo que se
  implementó coincide con lo aprobado? ¿quedó algo del plan sin hacer
  (silently)?

NO mires lo que ya cubren los otros tres agentes en su silo. Foco en la
INTERSECCIÓN.

Formato idéntico. Si no encontrás nada: "Integration looks clean to me."
```

### Fase 3: Consolidar

Esperar los 4 reportes y producir un único reporte consolidado:

1. **Dedupe**: si dos agentes encontraron el mismo issue, listarlo una vez con todos los ángulos como sub-bullets.
2. **Re-rankear severidades**: si un agente marcó algo Low y otro lo marcó Critical, ganar la severidad más alta y notar el desacuerdo.
3. **Agrupar por archivo** dentro de cada severidad para que sea más fácil de actionar.
4. **Output final**: imprimir al usuario en este formato:

```markdown
# Adversarial Review Report — <PR / branch>

**Scope:** N archivos, M líneas (+X / -Y).
**Agentes:** Frontend/React, Backend/Django, Security/Infra, Fullstack.

## 🔴 Critical (must fix before merge)

### `path/to/file.py:42` — short title
- **[domain]** finding description
- **Recommended fix:** ...

## 🟠 High (should fix before merge)
...

## 🟡 Medium (followup ticket)
...

## 🔵 Low / nits
...

## ✅ Clean areas
- Frontend: <agent's verdict if clean>
- Backend: ...
- Security: ...
- Integration: ...

## 🤝 Agent disagreements
- [if any] issue X: FE agent said Low, Security agent said High. Reason: ...
```

5. Si TODOS los agentes dieron "clean to me", el reporte final es:
   ```
   # Adversarial Review Report — <PR / branch>
   ✅ All four reviewers reported no findings. The change looks ready to merge.
   ```

## Notas

- **No bloquear en falsos positivos**: si el usuario re-corre la skill después de pushear un fix, los agentes deben re-leer el diff actualizado, no recordar el anterior.
- **No modificar código** durante el review: los agentes son read-only, no aplican fixes. El usuario decide qué hacer con cada hallazgo.
- **No abrir comentarios de PR automáticamente**: el output queda en la conversación. Si el usuario quiere postearlo en GitHub, se lo pedirá explícitamente.
- **Costo**: lanzar 4 agentes en paralelo es caro. Esta skill se invoca cuando el usuario quiere una pasada profunda (típicamente antes de mergear), no en cada commit.
