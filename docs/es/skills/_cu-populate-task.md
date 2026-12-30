---
description: Crea o actualiza tareas en ClickUp
argument-hint: "[título | task-id]"
---

# ClickUp Populate Task

Crea o actualiza una tarea en ClickUp basándose en el contexto del proyecto actual.

## Idioma

Todo el contenido creado o editado en ClickUp (títulos, descripciones, comentarios) DEBE estar en inglés, independientemente del idioma en que el usuario haga la petición.

## Instrucciones

Cuando el usuario invoque este skill, sigue estos pasos:

### 1. Recopilar información

Pregunta al usuario lo siguiente (si no lo proporcionó como argumento):
- **Título** de la tarea
- **Descripción** (opcional)
- **Lista** donde crear la tarea — default: **"Multi-tenant SaaS"** (ID: `901521544262`, carpeta "Proyectos", espacio "Espacio del equipo [ES]")
- **Prioridad** (1=urgente, 2=alta, 3=normal, 4=baja) — default: 3 (normal)
- **Task ID** (solo si quiere actualizar una tarea existente)

### 1.1. Reglas sobre listas

- **NUNCA** crear una lista nueva salvo que el usuario lo pida explícitamente.
- **NUNCA** usar la lista "Get Started with ClickUp".
- Si el usuario no especifica lista, usar siempre la lista por defecto: **"Multi-tenant SaaS"** (ID: `901521544262`).

### 2. Estados disponibles

Los estados válidos del workflow son:

**Sin iniciar:**
- `TO DO`

**Activa:**
- `PLANNING`
- `READY FOR DESIGN`
- `IN DESIGN`
- `READY TO DEVELOPMENT`
- `IN DEVELOPMENT`
- `IN REVIEW`
- `READY FOR QA`

**Cerrada:**
- `COMPLETED`

### 3. Crear o Actualizar

#### Si es una tarea NUEVA (sin task_id):
1. Usa `mcp__clickup__create_task` con el título, descripción, lista y prioridad proporcionados.
2. El estado por defecto al crear es `TO DO`.
3. Si el usuario especifica un estado diferente, después de crear la tarea usa `mcp__clickup__update_task_status` para cambiarlo.
4. Muestra al usuario el resultado con el ID de la tarea creada.

#### Si es una ACTUALIZACIÓN (con task_id):
1. Usa `mcp__clickup__update_task` para actualizar los campos proporcionados (título, descripción, prioridad).
2. Si el usuario quiere cambiar el estado, usa `mcp__clickup__update_task_status` con uno de los estados válidos listados arriba.
3. Muestra al usuario el resultado confirmando la actualización.

### 4. Formato de respuesta

Al terminar, muestra un resumen:
```
Tarea: [título]
ID: [task_id]
Estado: [status]
Lista: [list_name]
Prioridad: [prioridad]
```
