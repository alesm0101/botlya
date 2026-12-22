# Plan: Security dependency upgrades (Dependabot alerts)

**Task ID:** 123nx3kydqu
**Branch:** 123nx3kydqu/security-dependency-upgrades
**Status:** IMPLEMENTED

## Summary

Clear the open Dependabot alerts on `backend/requirements.txt`,
`frontend/package.json` and `frontend/pnpm-lock.yaml`. Every version is pinned
exactly, and every frontend version is older than the 14-day
`minimumReleaseAge` cooldown in `frontend/pnpm-workspace.yaml` (no cooldown
exclusions were added).

No `pnpm.overrides` were needed. The transitive alerts went away after the
direct parents were upgraded and the lockfile was regenerated from scratch:

- `shadcn` 4.24.x no longer depends on `@modelcontextprotocol/sdk`, so the
  whole MCP / express / hono stack (`@modelcontextprotocol/sdk`, `hono`,
  `@hono/node-server`, `body-parser`, `qs`, `proxy-addr`) is gone.
- `typescript-eslint` 8.74+ requires `minimatch ^11.0.1`, which fixes the
  minimatch 10.x alerts.
- The rest (cross-spawn, fast-uri, brace-expansion, ip-address, js-yaml,
  nanoid, postcss, smol-toml, source-map-js, browserslist, semver,
  postcss-selector-parser, @humanfs/node, baseline-browser-mapping,
  @babel/core) were fixed by the existing ranges once resolved again. An
  incremental `pnpm install` failed with `ERR_PNPM_TRUST_DOWNGRADE` on
  `semver@6.3.1`, which was published without provenance after 7.x releases
  that had it. A fresh resolution picks `semver@6.3.2`, which has provenance.

### Backend

| Package | Old | New |
|---|---|---|
| Django | 6.0.4 | 6.0.11 |
| djangorestframework | 3.17.0 | 3.18.3 |
| Pillow | 12.2.0 | 13.0.0 |
| PyJWT | 2.12.1 | 2.15.1 |
| cryptography | 46.0.7 | 50.0.2 |

### Frontend (direct)

| Package | Old | New |
|---|---|---|
| vite | 8.0.5 | 8.1.7 |
| react-router | 7.14.0 | 7.18.7 (7.18.8 is still inside the 14-day cooldown) |
| zod | 4.3.6 | 4.6.7 |
| i18next | 26.0.3 | 26.7.2 |
| shadcn | 4.1.2 | 4.24.1 |
| eslint / @eslint/js | 9.39.4 | 9.39.5 |
| typescript-eslint | 8.58.0 | 8.75.0 |

### Frontend (transitive, resolved in the lockfile)

cross-spawn 7.1.2, fast-uri 3.1.9, brace-expansion 1.1.22 / 5.1.4,
ip-address 10.7.7, js-yaml 4.3.3, nanoid 3.3.20, postcss 8.5.34,
smol-toml 1.9.1, source-map-js 1.3.0, browserslist 4.29.6, semver 6.3.2 /
7.8.6, minimatch 11.0.12 (plus 3.1.5, which no alert covers),
postcss-selector-parser 7.2.1, @humanfs/node 0.16.8,
baseline-browser-mapping 2.11.43, @babel/core 7.29.17.

## Steps

1. Read the live alerts with `gh api .../dependabot/alerts` and took the
   highest `first_patched_version` for each package.
2. Backend: bumped the pins, rebuilt the dev container, then ran `pip check`,
   `manage.py check`, `makemigrations --check` and the full test suite. Built
   the `prod` image and checked the versions it imports.
3. Read the breaking changes:
   - Pillow 13 drops Python 3.10, stops clipping when I-mode images are saved
     as PNG, and removes some legacy APIs. We only use `ImageField` validation
     and `MAX_IMAGE_PIXELS`, so none of it applies.
   - cryptography 47–50 removes OpenSSL 1.1, binary EC curves, x86_64 macOS
     wheels and some deprecated type aliases. We only use `Fernet`
     (`team/views.py`), so none of it applies. Prod runs on x86_64 Linux,
     which still has wheels.
   - DRF 3.18.0 changes `many=True` validation errors to dict format. Every
     `many=True` serializer here is `read_only` or output-only, so this does
     not apply.
   - PyJWT is not imported directly. It is pulled in by allauth.
4. Frontend: bumped the direct dependencies, regenerated `pnpm-lock.yaml`
   from scratch, and bumped `typescript-eslint` for minimatch. Then ran
   `pnpm audit`, `tsc -b`, `pnpm lint`, `vitest run` and `pnpm build`, plus
   `pnpm install --frozen-lockfile` and the `spa` stage of
   `deploy/caddy/Dockerfile`.

## Files

- `backend/requirements.txt`
- `frontend/package.json`
- `frontend/pnpm-lock.yaml`
- `docs/plans/123nx3kydqu.md`

## Risks

- **Unfixed alerts:**
  - Pillow GHSA-rr9w-vmjp-9cg9 (ImageMath integer division/modulo, `<= 13.0.0`)
    has no patched release yet. We never call `ImageMath`, so we are not
    exposed.
  - PyJWT GHSA-gvp8-978c-rx2q is listed with no patch, but its range
    (`2.11.0–2.13.0`) does not include 2.15.1, so Dependabot should close it.
- The lockfile was regenerated from scratch, so many transitive packages
  moved to newer patch/minor versions inside their existing ranges. The
  typecheck, lint, tests and build all pass.
- Pillow 13 and cryptography 50 are major bumps. After deploying, check by
  hand that a logo or product image uploads and that the pending-password
  flow (Fernet) works.
- `eslint` 9.x is flagged as deprecated upstream. Moving to eslint 10 is
  separate work.
