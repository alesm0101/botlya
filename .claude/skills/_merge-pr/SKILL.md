---
description: Merges a PR with squash and marks the ClickUp ticket as completed
argument-hint: "[pr | url | clickup-task]"
---

# Merge PR

Merges a Pull Request using squash merge and updates the associated ClickUp ticket to completed.

## Arguments

Takes as argument one of the following formats:

- **PR number**: `5`
- **GitHub PR URL**: `https://github.com/alesm0101/botlya/pull/5`
- **ClickUp ticket URL**: `https://app.clickup.com/t/86c8rp2rf`
- **ClickUp ticket ID**: `86c8rp2rf`

## No argument

If no argument is provided:
1. List the open PRs using `gh pr list`.
2. Show the list to the user with number, title and branch.
3. Ask the user which one they want to merge. **NEVER assume which one to merge**.

## Workflow

### If the argument is a PR number or GitHub URL:

1. **Read the PR** using `gh pr view <pr>` to get title, body and branch.
2. **Extract the ClickUp task ID** from the PR body (look in the "ClickUp Task" section for the URL with the ID).
3. **Merge the PR** with squash: `gh pr merge <pr> --squash --delete-branch`.
4. **Change the ticket status** in ClickUp to `completed` using `mcp__clickup__update_task_status`.
5. **Update local main**: `git checkout main && git pull origin main`.
6. **Show summary**.

### If the argument is a ClickUp URL or ID:

1. **Extract the task ID** from the URL (last segment after `/t/`).
2. **Find associated PRs** using `gh pr list` and filtering by branches that contain the task ID in their name (e.g., `86c8rp2rf/catalog-app`).
3. **If there is a single PR**: continue with the normal workflow (steps 1-6 above).
4. **If there are multiple PRs**: list all the PRs found and ask the user which one to merge.
5. **If there are no open PRs**: inform the user that no PRs associated with the ticket were found.

## Final summary

Show:

- Merged PR (number and title)
- Deleted branch
- ClickUp task ID and new status (completed)
