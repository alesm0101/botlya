---
description: Mergea un PR con squash y marca el ticket de ClickUp como completed
argument-hint: "[pr | url | clickup-task]"
---

# Merge PR

Mergea un Pull Request usando squash merge y actualiza el ticket de ClickUp asociado a completed.

## Argumentos

Recibe como argumento uno de los siguientes formatos:

- **Número de PR**: `5`
- **URL de PR de GitHub**: `https://github.com/alesm0101/botlya/pull/5`
- **URL de ticket de ClickUp**: `https://app.clickup.com/t/86c8rp2rf`
- **ID de ticket de ClickUp**: `86c8rp2rf`

## Sin argumento

Si no se proporciona argumento:
1. Listar los PRs abiertos usando `gh pr list`.
2. Mostrar la lista al usuario con número, título y branch.
3. Preguntar al usuario cuál quiere mergear. **NUNCA asumir cuál mergear**.

## Workflow

### Si el argumento es un número de PR o URL de GitHub:

1. **Leer el PR** usando `gh pr view <pr>` para obtener título, body y branch.
2. **Extraer el ClickUp task ID** del body del PR (buscar en la sección "ClickUp Task" la URL con el ID).
3. **Mergear el PR** con squash: `gh pr merge <pr> --squash --delete-branch`.
4. **Cambiar estado del ticket** en ClickUp a `completed` usando `mcp__clickup__update_task_status`.
5. **Actualizar main local**: `git checkout main && git pull origin main`.
6. **Mostrar resumen**.

### Si el argumento es una URL o ID de ClickUp:

1. **Extraer el task ID** de la URL (último segmento después de `/t/`).
2. **Buscar PRs asociados** usando `gh pr list` y filtrando por branches que contengan el task ID en su nombre (e.g., `86c8rp2rf/catalog-app`).
3. **Si hay un solo PR**: continuar con el workflow normal (paso 1-6 de arriba).
4. **Si hay múltiples PRs**: listar todos los PRs encontrados y preguntar al usuario cuál mergear.
5. **Si no hay PRs abiertos**: informar al usuario que no se encontraron PRs asociados al ticket.

## Resumen final

Mostrar:

- PR mergeado (número y título)
- Branch eliminada
- ClickUp task ID y nuevo estado (completed)
