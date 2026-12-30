---
description: Adversarial multi-agent code review (FE React, BE Django, security/infra, fullstack) with refute-first verification
argument-hint: "[pr | branch]"
---

# Adversarial Review

Four hostile reviewers (frontend, backend, security and integration) review the same change in parallel. Then each critical or high finding is examined by a fresh verifier that tries to **refute** it, so only the ones that hold up reach the report. The workflow `.claude/workflows/adversarial-review.js` runs it; this skill prepares the scope and writes the report.

Invoking this skill is the user's explicit request to use that workflow.

## Arguments

One of these (optional):

- **PR number or URL**: `61`, `https://github.com/alesm0101/botlya/pull/61`
- **Branch**: `86c9h1ymp/gallery-image-upload`
- **No argument**: the current branch against `main`.

## 1. Resolve the scope

- **PR**: `gh pr view <num> --json title,body,files,headRefName` → `diffCmd = "gh pr diff <num>"`, `target = "PR #<num>: <title>"`.
- **Branch**: `git diff --name-only main...<branch>` → `diffCmd = "git diff main...<branch>"`, `target = "branch <branch>"`.
- **No argument**: the same with `git branch --show-current`.
- If the branch starts with a ClickUp ID and `docs/plans/<id>.md` exists, pass it as `plan`.
- If the diff is empty, say so and do not launch the workflow.

## 2. Launch the workflow

`Workflow({ name: "adversarial-review", args: { target, diffCmd, files, plan } })`. `files` is a real JSON array, not a string. Optional: `maxVerify` (default 6) if the user asks to verify more.

It runs in the background; wait for the notification. Meanwhile, the user can see progress in `/workflows`.

## 3. Report

With what it returns (`confirmed`, `plausible`, `refuted`, `unverified_serious`, `unverified_other`, `clean`, `failed_lenses`), write in the conversation, in the language the user writes in (headings included):

```markdown
# Adversarial Review — <target>

**Scope:** N files. **Reviewers:** Frontend/React, Backend/Django, Security/Infra, Fullstack. **Verified:** X of Y critical/high.

## 🔴 Confirmed
### `path/file.py:42` — title (severity after verification)
- **[reviewers]** description · **Scenario:** … 
- **Proof:** verifier's evidence (file:line)
- **Fix:** …

## 🟠 Plausible (could not be ruled out)
…

## 🟡 Unverified
- Critical/high above the limit, and medium/low, grouped by file.

## ✅ Clean
- <reviewer>: <note>

<details><summary>Refuted (N)</summary>
- `file:line` — title: verifier's reason in one line
</details>
```

- If a verifier changed the severity, or two reviewers disagreed (`severity_disagreement`), mention it.
- If any reviewer failed (`failed_lenses`), say so at the top: that part is not reviewed.
- If there is nothing confirmed, plausible or unverified: "✅ The four reviewers found no issues that hold up under verification."

## Notes

- Read-only: neither the workflow nor this skill modifies code or comments on the PR. If the user wants to post the report on GitHub, they will ask.
- Cost: 4 reviewers + up to 6 verifiers. Meant for before merging, not for every commit.
- To iterate after a fix, launch it again: the agents read the current diff.
