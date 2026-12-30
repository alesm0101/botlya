---
description: Implementa una tarea de ClickUp con workflow completo
argument-hint: "[clickup-task]"
---

# ClickUp Fix Task

Workflow completo para implementar una tarea de ClickUp: analizar, planificar, aprobar e implementar.

## Argumentos

Recibe como argumento un **task ID** o **URL de ClickUp** (e.g., `86c8rp2kk` o `https://app.clickup.com/t/86c8rp2kk`).

## Workflow

### Fase 1: Setup

1. **Leer la tarea** usando `mcp__clickup__get_task` con el ID proporcionado.
2. **Cambiar estado** a `IN DEVELOPMENT` usando `mcp__clickup__update_task_status`.
3. **Crear branch** desde `main` actualizado:
   ```
   git checkout main && git pull origin main
   git checkout -b <task_id>/<short-description>
   ```
   - El nombre de la branch debe comenzar con el task ID seguido de una descripción corta en kebab-case.
   - Ejemplo: `86c8rp2kk/init-django-project`

### Fase 2: Análisis y Plan

4. **Leer contexto previo**:
   - Leer `docs/ARCHITECTURE.md` para entender la arquitectura actual.
   - Leer los plans existentes en `docs/plans/` para entender decisiones previas y estado del proyecto.
5. **Analizar la tarea**: leer el codebase actual, entender el contexto, identificar archivos afectados y dependencias.
6. **Crear plan de implementación** en un archivo markdown:
   - Ruta: `docs/plans/<task_id>.md`
   - Estructura del plan:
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

7. **Mostrar el plan al usuario** y pedir aprobación explícita.

### Fase 3: Aprobación

8. **Si el usuario pide cambios**: actualizar el plan en el MD, mostrar los cambios y volver a pedir aprobación.
9. **Si el usuario aprueba**: marcar el plan como `APPROVED` en el MD y continuar.

### Fase 4: Actualizar ClickUp

10. **Actualizar el ticket** en ClickUp usando `mcp__clickup__create_task_comment` con los detalles técnicos. NO sobrescribir la descripción existente. Usar un comentario con el formato:
   ```
   🤖 Technical Details (updated by AI)

   Branch: <branch_name>
   Plan: docs/plans/<task_id>.md

   Steps:
   1. [resumen de cada step del plan]
   ```

### Fase 5: Implementación

11. **Implementar** siguiendo el plan aprobado paso a paso.
    - Seguir las convenciones del proyecto (ver CLAUDE.md).
    - Tests primero (TDD), no al final: backend según `/_backend-guide` → Testing; frontend según `/_frontend-guide` → Tests (todo ticket que toque `frontend/` añade o actualiza tests).
    - Para archivos backend (.py), seguir las instrucciones de `/_backend-guide`.
    - Para archivos frontend (.ts, .tsx, .css, .js, .jsx), seguir las instrucciones de `/_frontend-guide`.
    - Todo el código en inglés.
    - Si se crean endpoints con `@api_view` (function-based views), agregar `@extend_schema` de drf-spectacular para que aparezcan en Swagger (`/api/docs/`). Los ViewSets aparecen automáticamente.
    - No pedir aprobación para cada cambio individual, implementar todo el plan.

### Fase 6: Simplificación, Validación, Commit, Push y Revisión

12. **Simplificar**: lanza `/simplify` sobre el cambio, sin preguntar. Aplica él mismo los arreglos (reutilización, código sobrante, eficiencia); las validaciones del paso 13 cubren también lo que toque. Si un arreglo cambia el comportamiento o se sale del plan, deshazlo.

13. **Antes de commitear**, ejecutar validaciones:
    - Backend (si el ticket toca `backend/`): `docker compose exec backend python manage.py test`.
    - Frontend (si el ticket toca `frontend/`): `docker compose exec frontend pnpm test:coverage` (los tests más los umbrales mínimos de cobertura de `vitest.config.ts`; si el PR añade tests, sube el umbral global a lo medido), `docker compose exec frontend pnpm exec tsc -b --noEmit`, `docker compose exec frontend pnpm lint` (Oxlint + ESLint) y `docker compose exec frontend pnpm build` (atrapa lo que tsc no ve: imports, alias, configuración de Vite). Todo ticket de frontend añade o actualiza tests (ver `/_frontend-guide` → Tests).
    - Si los tests, el type-check, el linter o el build fallan, corregir los errores y volver a validar hasta que pasen.

14. **Verificación visual (opcional).** Hazla solo si el cambio altera lo que se ve (pantalla nueva, layout, estilos, estados vacíos/error) o si el usuario la pide; sáltala en cambios de lógica, backend o tooling.
    - Arranca la app de la branch (skill `run`; en un worktree, su puerto en `http://127.0.0.1:<port>`) y entra con un usuario de desarrollo. Si no hay ninguno o la pantalla necesita datos que no existen, sáltala y dilo en el resumen.
    - Con el navegador integrado o Chrome, captura cada pantalla tocada: escritorio y móvil (~390 px), claro y oscuro.
    - Revisa las capturas: textos sin traducir o cortados, desbordes, contraste en oscuro, foco visible. Lo que esté mal se arregla y se vuelve al paso 13.
    - Las capturas van al scratchpad, nunca al repo. En el resumen, sus rutas completas y lo que encontraste.

15. **Actualizar `docs/ARCHITECTURE.md`** si la tarea introdujo cambios arquitectónicos (nuevas apps, modelos, middleware, patrones, decisiones técnicas). Si no hubo cambios arquitectónicos, omitir este paso.

16. **Actualizar API docs para LLM** si la tarea creó o modificó endpoints de la API. Solo actualizar los archivos `llm-api.md` de las apps afectadas (e.g., si solo cambió blog, solo regenerar `backend/blog/llm-api.md`). Si se agregó una nueva app con endpoints, crear su `llm-api.md` y agregarla al índice `docs/llm-apis.md`. Seguir el formato de `/_apis-for-llm`. Si no hubo cambios en endpoints, omitir este paso.

17. **Al pasar todas las validaciones**, sin pedir aprobación:
    - Actualizar el status del plan en el MD a `IMPLEMENTED`.
    - Stage all relevant files.
    - Commit con formato semántico: `feat(<scope>): <description>` referenciando el task ID en el body.
      ```
      feat(tenants): add tenant model and base infrastructure

      Implements ClickUp task 86c8rp2n9

      <trailer Co-Authored-By que indique la sesión>
      ```
    - Push la branch al remote.

18. **Crear Pull Request** usando `gh pr create`:
    - Title: el commit message principal (sin el body)
    - Body con formato:
      ```
      ## Summary
      - [bullet points del plan]

      ## ClickUp Task
      [URL del task]

      ## Test plan
      - [ ] Backend tests pass (if `backend/` changed)
      - [ ] Frontend tests added/updated for the feature (if `frontend/` changed)
      - [ ] Frontend tests, type-check, lint and build pass (if `frontend/` changed)
      - [ ] Visual check (if done): screens and findings

      🤖 Generated with [Claude Code](https://claude.com/claude-code)
      ```

19. **Revisión según el riesgo.** Mira los archivos del PR (`gh pr diff <num> --name-only`). Si alguno toca una zona sensible, lanza `/_adversarial-review <num>` sin preguntar; invocar esta skill cuenta como petición del usuario para usar ese workflow. Zonas sensibles:
    - autenticación, 2FA, sesiones, hijack y permisos (`backend/accounts/`, `backend/core/` en lo de permisos/hijack/csrf, vistas `views_auth*`/`views_2fa*`, clases de permiso, `get_queryset`/`get_permissions`);
    - endpoints públicos o con API key (`views_public*`, serializers públicos);
    - `backend/config/settings.py`, `.env*.example`;
    - despliegue: `deploy/`, `docker-compose*.yml`, `Dockerfile`, Caddy;
    - migraciones (`*/migrations/*.py`);
    - subida o servido de archivos (uploads, `MEDIA_*`).

    Con el informe:
    - **Confirmados**: arréglalos en la misma branch, vuelve a pasar las validaciones del paso 13, commit y push.
    - **Plausibles** y **sin verificar**: no los toques; van en el resumen para que el usuario decida.
    - Añade al body del PR una línea `Adversarial review: N confirmados (arreglados en <hash>), M plausibles`.

    Si no toca ninguna zona sensible, lanza en su lugar `/code-review medium <num>` sin preguntar. Arregla los hallazgos que sean bugs reales en la misma branch, vuelve a pasar las validaciones del paso 13, commit y push; los dudosos van al resumen. Añade al body del PR una línea `Code review: N arreglados (<hash>), M pendientes`. En el resumen, ofrece la revisión adversarial en una línea por si el usuario la quiere igualmente.

20. **Cambiar estado** del ticket a `IN REVIEW` usando `mcp__clickup__update_task_status`.

21. **Mostrar al usuario un resumen final**, empezando por la URL del PR:
    - URL del PR
    - Branch name
    - Commit hash
    - Files changed
    - Link al task de ClickUp
    - Revisión (adversarial o `/code-review`): arreglados, pendientes de decidir y, si fue `/code-review`, la oferta de la adversarial.
    - Verificación visual: rutas de las capturas y hallazgos, o por qué se saltó.

## Notas importantes

- NUNCA sobrescribir la descripción del ticket en ClickUp, solo agregar comentarios.
- NUNCA hacer merge a main, solo push de la branch.
- Si algo falla durante la implementación, informar al usuario y no dejar el código en un estado roto.
- El plan MD debe quedar commiteado junto con el código.
