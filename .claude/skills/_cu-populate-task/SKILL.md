---
description: Creates or updates tasks in ClickUp
argument-hint: "[title | task-id]"
---

# ClickUp Populate Task

Creates or updates a task in ClickUp based on the current project's context.

## Language

All content created or edited in ClickUp (titles, descriptions, comments) MUST be in English, regardless of the language the user makes the request in.

## Instructions

When the user invokes this skill, follow these steps:

### 1. Gather information

Ask the user the following (if not provided as an argument):
- Task **title**
- **Description** (optional)
- **List** where to create the task — default: **"Multi-tenant SaaS"** (ID: `901521544262`, folder "Proyectos", space "Espacio del equipo [ES]")
- **Priority** (1=urgent, 2=high, 3=normal, 4=low) — default: 3 (normal)
- **Task ID** (only if they want to update an existing task)

### 1.1. List rules

- **NEVER** create a new list unless the user explicitly asks for it.
- **NEVER** use the "Get Started with ClickUp" list.
- If the user does not specify a list, always use the default list: **"Multi-tenant SaaS"** (ID: `901521544262`).

### 2. Available statuses

The valid workflow statuses are:

**Not started:**
- `TO DO`

**Active:**
- `PLANNING`
- `READY FOR DESIGN`
- `IN DESIGN`
- `READY TO DEVELOPMENT`
- `IN DEVELOPMENT`
- `IN REVIEW`
- `READY FOR QA`

**Closed:**
- `COMPLETED`

### 3. Create or Update

#### If it is a NEW task (no task_id):
1. Use `mcp__clickup__create_task` with the provided title, description, list and priority.
2. The default status on creation is `TO DO`.
3. If the user specifies a different status, after creating the task use `mcp__clickup__update_task_status` to change it.
4. Show the user the result with the ID of the created task.

#### If it is an UPDATE (with task_id):
1. Use `mcp__clickup__update_task` to update the provided fields (title, description, priority).
2. If the user wants to change the status, use `mcp__clickup__update_task_status` with one of the valid statuses listed above.
3. Show the user the result confirming the update.

### 4. Response format

When done, show a summary:
```
Task: [title]
ID: [task_id]
Status: [status]
List: [list_name]
Priority: [priority]
```
