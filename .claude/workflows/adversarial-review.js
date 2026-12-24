export const meta = {
  name: 'adversarial-review',
  description: 'Hostile 4-lens review of a PR or branch, then refute-first verification of critical/high findings',
  whenToUse: 'Deep review before merging a PR (launched by the /_adversarial-review skill)',
  phases: [
    { title: 'Review', detail: 'frontend, backend, security and integration reviewers in parallel' },
    { title: 'Verify', detail: 'one fresh skeptic per critical/high finding tries to refute it' },
  ],
}

// args (prepared by the /_adversarial-review skill):
//   target:     label of what is reviewed, e.g. "PR #61" or "branch 86c9h1ymp/gallery"
//   diffCmd:    command that prints the diff, e.g. "gh pr diff 61" or "git diff main...HEAD"
//   files:      changed file paths
//   plan:       optional docs/plans/<id>.md for the change
//   maxVerify:  optional cap on verifications (default 6)
const target = (args && args.target) || 'the current branch against main'
const diffCmd = (args && args.diffCmd) || 'git diff main...HEAD'
const files = (args && args.files) || []
const plan = args && args.plan
const MAX_VERIFY = (args && args.maxVerify) || 6

const SEVERITIES = ['critical', 'high', 'medium', 'low']
const RANK = { critical: 0, high: 1, medium: 2, low: 3 }

const FINDINGS = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string', description: 'repo-relative path' },
          line: { type: 'integer', description: '1-indexed line in the current file; 0 if not tied to a line' },
          title: { type: 'string', description: 'short claim, under 80 chars' },
          description: { type: 'string', description: 'what is wrong and why' },
          failure_scenario: { type: 'string', description: 'concrete inputs/role/state that produce the wrong behaviour' },
          severity: { type: 'string', enum: SEVERITIES },
          fix: { type: 'string', description: 'suggested fix' },
        },
        required: ['file', 'line', 'title', 'description', 'failure_scenario', 'severity', 'fix'],
      },
    },
    clean_note: { type: 'string', description: 'one line when there are no findings, else empty' },
  },
  required: ['findings', 'clean_note'],
}

const VERDICT = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['CONFIRMED', 'PLAUSIBLE', 'REFUTED'] },
    evidence: { type: 'string', description: 'file:line references and the reasoning that decides it' },
    severity: { type: 'string', enum: SEVERITIES, description: 'severity after checking (may differ from the claim)' },
  },
  required: ['verdict', 'evidence', 'severity'],
}

const COMMON = `You are a hostile reviewer: your job is to break this change, not to approve it.
Target: ${target}. Read the diff with \`${diffCmd}\` and read the touched files in full for context.
Changed files:\n${files.map((f) => `- ${f}`).join('\n') || '- (run the diff command to list them)'}
${plan ? `Approved plan for this change: ${plan}\n` : ''}This is read-only: never edit files, commit, or post comments.
Every finding needs a concrete failure scenario (inputs, role, state). Do not report style preferences or things the diff does not touch.
Return only findings; if there are none, return an empty list and a one-line clean_note.`

const LENSES = [
  {
    key: 'frontend',
    label: 'Frontend/React',
    prompt: `${COMMON}

Lens: React 19 / TypeScript SPA (Vite, Tailwind 4, shadcn/ui on Base UI, Zustand, React Router 7, react-hook-form + zod, react-i18next, Vitest + MSW).
Look for: hook dependency and cleanup bugs (effects, object URLs, timers); derived state kept in effects; project rules broken (shadcn when a primitive exists, react-hook-form + zod for forms, i18n keys instead of literals, semantic colour classes, Lucide icons, typed lib/ clients instead of raw apiFetch); \`any\` or unjustified \`as\`; nullable backend fields typed as non-null; a11y (icon-only buttons without aria-label, unlabeled inputs, dialog focus); list keys by index; optimistic updates that do not revert; missing or UI-structure-only tests.
Skip: backend logic, SQL, backend permissions, Docker/CI.`,
  },
  {
    key: 'backend',
    label: 'Backend/Django',
    prompt: `${COMMON}

Lens: Django 6 / DRF multi-tenant API (PostgreSQL 17, allauth, axes, django-otp, drf-spectacular). Patterns are in docs/ARCHITECTURE.md (TenantMixin/WorkspaceMixin, SoftDeleteMixin, IsTenantViewer/Editor/Admin, TenantPermissionMixin, WorkspaceViewSetMixin, core.AuditLog).
Look for: N+1 queries, all_objects used by accident; migrations without needed indexes, irreversible or long-locking ALTERs, NOT NULL without default; on_delete that contradicts the domain, missing UniqueConstraint; serializers with mass assignment or missing read_only/validation; get_queryset not scoped to tenant/workspace, perform_create not setting workspace, custom @action permissions shadowed by TenantPermissionMixin.get_permissions; wrong role for an action; multi-row writes without atomic(), missing select_for_update; mutations without log_action; tests that only check the happy path or only the status code.
Skip: React, UI, i18n copy, CSS, Node deps, secrets/firewall.`,
  },
  {
    key: 'security',
    label: 'Security/Infra',
    prompt: `${COMMON}

Lens: attacker against a multi-tenant SaaS (Django + allauth + axes + otp + hijack, signed tokens, Fernet-wrapped secrets, public API-key endpoints; SPA with session cookie + CSRF; Docker/Caddy deploy). Review the whole diff including Docker, CI, settings.py and env examples.
Look for: endpoints with missing or weak auth (AllowAny where it should not be, anonymous POST without CsrfEnforced), over-broad staff/owner bypasses, cross-tenant access or enumerable ids, internal ids or personal data in public responses; unvalidated uploads (type, size, path), unsafe URL fields; injection (raw SQL, mark_safe, dangerouslySetInnerHTML); CSRF/CORS gaps; secrets or tokens in code, logs or tests; new endpoints without throttling on login/OTP/reset/invite surfaces; identity or ownership changes allowed while hijacked; headers/cookie flags; images running as root, unpinned base images; error messages that leak internals or user existence.
Skip: style, naming, performance, missing tests unrelated to security.`,
  },
  {
    key: 'integration',
    label: 'Fullstack/Integration',
    prompt: `${COMMON}

Lens: the seam between the Django API and the React client (types in frontend/src/shared/api/*.ts and frontend/src/features/**/api.ts).
Look for: serializer fields vs TypeScript interfaces (missing, extra, optionality, number vs string, null vs undefined); naming mismatches; error shapes ({"detail"}, {"code"}, field errors) the client does not unpack; status codes the client assumes wrongly; optimistic updates without rollback; N requests where one would do, or responses that force a refetch; public vs private endpoint mix-ups, slug vs UUID; locale handling and fallbacks across the boundary; one side tested and the other not; ${plan ? 'parts of the plan not implemented or implemented differently' : 'behaviour the PR description promises but the code does not deliver'}.
Skip: issues fully inside one side that the other three lenses cover.`,
  },
]

phase('Review')
const reviews = await parallel(
  LENSES.map((lens) => () =>
    agent(lens.prompt, { label: `review:${lens.key}`, phase: 'Review', schema: FINDINGS }).then((r) =>
      r ? { lens, r } : null,
    ),
  ),
)

// Barrier is deliberate: duplicates across lenses must merge before verification is paid for.
const clean = []
const merged = []
for (const entry of reviews) {
  if (!entry) continue
  const { lens, r } = entry
  if (!r.findings.length) clean.push({ lens: lens.label, note: r.clean_note })
  for (const f of r.findings) {
    const dup = merged.find(
      (m) => m.file === f.file && (m.line === f.line || (m.line > 0 && f.line > 0 && Math.abs(m.line - f.line) <= 3)),
    )
    if (dup) {
      dup.lenses.push(lens.label)
      dup.angles.push({ lens: lens.label, title: f.title, description: f.description })
      if (RANK[f.severity] < RANK[dup.severity]) {
        dup.severity_disagreement = `${lens.label} rated ${f.severity}, earlier rated ${dup.severity}`
        dup.severity = f.severity
      }
    } else {
      merged.push({ ...f, lenses: [lens.label], angles: [] })
    }
  }
}
const failedLenses = LENSES.filter((l) => !reviews.some((e) => e && e.lens.key === l.key)).map((l) => l.label)
if (failedLenses.length) log(`No result from: ${failedLenses.join(', ')}`)

merged.sort((a, b) => RANK[a.severity] - RANK[b.severity])
const serious = merged.filter((f) => f.severity === 'critical' || f.severity === 'high')
const toVerify = serious.slice(0, MAX_VERIFY)
const overCap = serious.slice(MAX_VERIFY)
if (overCap.length) log(`${overCap.length} critical/high findings over the cap of ${MAX_VERIFY} stay unverified`)
log(`${merged.length} findings after dedup; verifying ${toVerify.length}`)

phase('Verify')
const verdicts = await parallel(
  toVerify.map((f, i) => () =>
    agent(
      `A reviewer claims there is a defect in ${target}. Try to REFUTE it. You have not seen the reviewer's reasoning; judge only the claim against the code.

Claim (${f.severity}): ${f.title}
Location: ${f.file}${f.line ? `:${f.line}` : ''}
Details: ${f.description}
Failure scenario: ${f.failure_scenario}

Diff: \`${diffCmd}\`. Read the real code, not only the diff: follow the full path (views, permissions, querysets, serializers, middleware, client code) and look for a guard in another layer that already prevents it, a test that already covers the case, or a reason the scenario cannot happen with real roles and data. Read-only: do not edit, commit or run anything that writes.
Verdict: CONFIRMED only with the exact file:line that allows the failure; REFUTED only with the file:line or reason that prevents it; otherwise PLAUSIBLE. Adjust severity to what you found.`,
      { label: `verify:${i + 1}:${f.file.split('/').pop()}`, phase: 'Verify', schema: VERDICT },
    ).then((v) => ({ ...f, verification: v || { verdict: 'PLAUSIBLE', evidence: 'verifier returned no result', severity: f.severity } })),
  ),
)

const verified = verdicts.filter(Boolean)
return {
  target,
  lenses: LENSES.map((l) => l.label),
  failed_lenses: failedLenses,
  confirmed: verified.filter((f) => f.verification.verdict === 'CONFIRMED'),
  plausible: verified.filter((f) => f.verification.verdict === 'PLAUSIBLE'),
  refuted: verified.filter((f) => f.verification.verdict === 'REFUTED'),
  unverified_serious: overCap,
  unverified_other: merged.filter((f) => f.severity === 'medium' || f.severity === 'low'),
  clean,
}
