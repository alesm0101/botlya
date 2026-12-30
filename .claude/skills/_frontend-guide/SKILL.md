---
description: Botlya's React frontend conventions (structure by feature and import rules, tests with MSW, shadcn, forms, toasts, typed API clients, i18n, a11y, cmp- class). Use when writing or reviewing frontend code.
paths: "frontend/src/**"
---

# Frontend Guide

## Structure by feature

`frontend/src` is organized by feature (feature-first, a lightweight version of Feature-Sliced Design). What belongs to a feature (API client, types, components, hooks, pages and tests) lives together, in its folder.

```
src/
├── main.tsx            # Vite entry point: providers and the router
├── app/                # wiring: router, AuthGuard, PlaceholderPage; the shell's layout/ (DashboardLayout, AuthLayout…) and stores/
├── features/<name>/    # one folder per feature
│   ├── api.ts          # API client + the feature's own types
│   ├── <X>Page.tsx     # route pages, at the feature root
│   ├── components/     # its components and dialogs
│   └── hooks/, lib/, …  # subfolders only when needed (e.g. pages/blocks/, services/public/)
├── shared/             # what is truly shared
│   ├── ui/             # shadcn primitives (`ui` alias in components.json)
│   ├── components/     # components used by several features or by the shell
│   ├── api/            # `client.ts` (apiFetch, errors) and the resource clients used by several features
│   ├── lib/  hooks/  stores/  config/  i18n/
└── test/               # test infrastructure (MSW, factories, helpers)
```

Features: `account` (login, signup, password, email, 2FA, sessions, profile, accept invitation), `team`, `workspaces` (workspace settings, create, edit, archive, pick tenant), `pages` (includes the block system), `services` (includes the public catalog in `public/`) and `dashboard`.

**Import rules** (Oxlint checks them with `no-restricted-imports` in `.oxlintrc.json`, so `pnpm lint` fails if they are broken):
- A feature imports from `@/shared/...` and from itself. **Never** from another feature or from `@/app`. Inside the feature, use relative imports (`./components/X`, `../api`); a relative import that leaves its folder also fails.
- `shared/` never imports from `features/` or `app/`.
- `app/` can import from anywhere: it mounts the pages and the shell.
- `test/` can import types from the features (factories).

**Where a new file goes:**
- Used by a single feature → in that feature.
- Needed by two or more (or `app/` needs it too, so a feature folder won't do) → to `shared/`. An API client moves to `shared/api/<resource>.ts` as soon as a second feature uses it (that is why `auth`, `workspaces`, `services`, `team`, `twoFactor` and `audit` live there).
- If two features seem to need each other, the boundary is wrong: move the common piece to `shared/` instead of bypassing the rule. No lint exceptions.
- A generic, domain-free component or hook goes to `shared/` even if only one feature uses it today (`useDraftField` is only used by `pages` and `useOpenCount` only by `account`).
- A new feature: new folder in `features/`, and its route in `app/router.tsx`.
- Tests go next to the file they test. If a test for something in `shared/` needs a feature's data, the test lives in that feature.

## Methodology
- Always use TDD (Test-Driven Development): write the tests first, verify they fail, then implement the code to make them pass.

## Tests

Every ticket adds or updates tests that cover the functionality it delivers: a PR without tests is not done.

- **Functionality tests, not UI tests.** Check what the user or the API does, not how it is rendered: visible text, roles, callbacks called, requests sent, resulting state. No snapshots, pixel comparison, "renders correctly" tests, or asserts on DOM structure or classes: they are brittle and don't catch regressions.
- **Location:** next to the file they test, as `*.test.ts` / `*.test.tsx`.
- **Components:** `@testing-library/react` + `@testing-library/user-event`, with queries by role, label or text (`getByRole('button', { name: /Zeta/ })`). Never by `cmp-*`, classes or CSS selectors.
- **Mock at the network edge, with MSW.** The server in `src/test/server.ts` (`msw/node`) intercepts requests, and everything above it runs for real (`apiFetch`, `api` clients, stores). Each test adds its handlers with `server.use(http.post('/api/...', () => HttpResponse.json(...)))`; they are reset after each test. After each test, `setup.ts` unmounts, waits for in-flight requests to finish (those from effects, from unmount and fire-and-forget ones) and fails that test if a request had no handler or its handler threw an exception, even if the app code catches the error. If requests are still in flight after 2 s (a handler with `delay('infinite')`, polling) the test fails and names them. Whatever the file's or a `describe`'s `beforeAll`/`afterAll` leave behind, or a late request from the previous test, is reported before the next test, with a message saying so. Limits: a request fired with a delay (`setTimeout(fetch, 50)`) can go out when the next test is already running (in the test, wait for it to happen), and if the app aborts a request whose handler throws later, the error shows up in the next test. To check what was sent: the body and headers inside the handler, or `recordRequests()` for the list of requests (for example, that none was made). Don't mock the codebase's own components, hooks or stores.
- **Text:** build the expected text with `i18n.t('key', {...})`, never by copying the literal from `en.json`. A key that doesn't exist in `en` (or that points to a group of keys, not a text) makes the test fail, also if it is used when the file loads. Not detected: calls with an explicit `defaultValue` (or `defaultValue_one`/`_other`) (the app uses it on purpose for backend values, like ``t(`audit.action.${a}`, { defaultValue: a })``) and keys missing only in `es`, because tests run in `en`.
- **Toasts (sonner):** they render in a later macrotask. To check one appears, `await screen.findByText(...)`; to check one does *not* appear, `vi.spyOn(toast, 'success')` + `not.toHaveBeenCalled()` (a `queryByText` right after would always pass).
- **State:** after each test, `src/test/setup.ts` cleans up the DOM, MSW handlers, mocks and spies (`vi.restoreAllMocks`), fake timers (enable them in the test or in `beforeEach`, not in `beforeAll`: after the first test they are real again), globals, `localStorage`, the `dark` class, the language (back to `en`) and the Zustand stores. To set up a case, `useXStore.setState({...})`.
- **Data:** use `makeWorkspace` / `makeUser` / `tenantEntry` (and for content `makePage` / `makePageTranslation` / `makeBlock` / `makeBlockTranslation` / `makeService` / `makeServiceTranslation`, and `makeMember` for the team) from `src/test/factories.ts` (complete, typed objects; `makeUser(overrides, { activeWorkspace, member })` fills the workspace and tenant fields like the backend does after an activation; the `role` goes in `overrides`) and type the mocked responses with the client's type (`HttpResponse.json<ActivateWorkspaceResponse>(...)`). Mocked responses must copy the real backend contract (path, status and shape); a made-up mock tests a path that doesn't exist.
- **Test helpers:** `noSession` (`src/test/server.ts`, the `/auth/me/` of a visitor with no session), `captureJson(method, path, reply)` (same file: replies to a path and returns the list of JSON bodies received), `LocationProbe` (`src/test/router.tsx`, renders the current path to check where the app navigated: route `*` + `findByTestId('location')`) and `completeTwoFactorSetup` (`src/test/twoFactor.ts`, walks through `Setup2FAModal`) and `confirmStepUp` (`src/test/stepUp.ts`, answers the `useStepUp` password dialog).
- **Examples to follow:** `src/shared/api/client.test.ts` (logic), `src/features/workspaces/hooks/useSwitchTenant.test.tsx` (hook) and `src/features/workspaces/components/StaffPickTenant.test.tsx` (interaction).
- **Run** (in the container): `docker compose exec frontend pnpm test` (`test:run` is the same). Variants: `test:watch` and `test:coverage`, which generates the report in `frontend/coverage/` and fails if coverage drops below the thresholds in `vitest.config.ts` (a global floor just below what was measured, plus a dedicated one for `shared/lib/permissions.ts` and `shared/api/client.ts`). This is what you run before committing.
- **After a pull that changes dependencies:** the container keeps `node_modules` in an anonymous volume that `docker compose up --build` preserves. Use `docker compose up -d --build -V frontend` (`-V` recreates that volume; always specify the service) or `docker compose exec frontend pnpm install`.

## Dependencies
- In package.json always use pinned versions (no `^` or `~`). Example: `"react": "19.1.0"` instead of `"react": "^19.1.0"`.

### Dependabot / vulns in transitive deps

When a vulnerability shows up in a dep (direct or transitive), follow this order — **don't use `pnpm.overrides` except as a last resort**:

1. **See where it comes from**: `pnpm why <package>`. Identify which direct dep pulls it in (e.g. postcss via shadcn / vite).
2. **Try regenerating the lockfile**: `pnpm install --no-frozen-lockfile`. If the direct dep already asks for `^X.Y.Z` with a range that covers the patched version, pnpm bumps it on its own. No override, no upgrade — the lockfile was just frozen on an old version.
3. **If the range doesn't cover the patched version**: update the direct dep (bump shadcn / vite / etc.) to a version whose range does include the fix. Check for breaking changes first (CHANGELOG, release notes). If there are breaking changes, **warn the user before proceeding** and decide together whether the upgrade is worth it or whether there is an alternative.
4. **If the patched version is < 14 days old** and gets blocked by `minimumReleaseAge`: **warn the user** before adding it to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml`. The cooldown exists on purpose (a window to detect compromised packages); skipping it is a conscious decision, not a default.
5. **If there is no option other than `pnpm.overrides`**: **warn the user** explaining why (e.g. the parent was abandoned, breaking changes are unworkable, the fix is only in a fork). The user decides whether to add the override or accept the vuln.

Release diagnostic command: to confirm whether a patched version has already cleared the cooldown:
```
curl -s 'https://registry.npmjs.org/<package>' | python3 -c "import json,sys; d=json.load(sys.stdin); print(d['time'].get('<version>', '?'))"
```

## UI components (shadcn/ui)
- **ALWAYS** prefer shadcn/ui components over custom solutions.
- Before implementing UI by hand (tooltip, dialog, dropdown, popover, sheet, etc.), check whether it exists in shadcn/ui at https://ui.shadcn.com/docs/components.
- If it exists, install it and use it. Inside the container:
  ```
  docker compose exec -e npm_config_store_dir=/pnpm/store frontend pnpm dlx shadcn@latest add <component>
  ```
  - `npm_config_store_dir` is required: without it, the `pnpm add` that shadcn runs fails with `ERR_PNPM_UNEXPECTED_STORE` (the container's `node_modules` were installed from `/pnpm/store`).
  - The file is created in `src/shared/ui/` (alias from `components.json`).
  - **Review what it adds before committing.** Since November 2026 the shadcn registry generates `import { cn } from "cn"` and adds the `cn` dependency (shadcn's own package that replaces `clsx` + `tailwind-merge`) with a `^` range. Here `cn` lives in `@/shared/lib/utils`: change the import to `import { cn } from "@/shared/lib/utils"` and remove `cn` from `package.json` (then `pnpm install`). Adopting the `cn` package would be a separate decision, with a pinned version.
  - Any other dependency shadcn adds is pinned to an exact version (no `^`), as CLAUDE.md requires.
- Only build custom when shadcn doesn't offer that functionality or when you need a very specific variant that can't be achieved by composing the primitives.
- Reasons: accessibility (ARIA, keyboard, focus), visual consistency, maintainability, less code to test.

## Forms (react-hook-form + zod)
- Forms use `react-hook-form` with a `zod` schema (via `@hookform/resolvers/zod`) and the shadcn `Form` component, not `useState` per field or manual validation: that way errors and accessibility come from the same place.
- Standard structure:
  ```tsx
  const schema = z.object({ email: z.string().email(t('...')), ... })
  type FormValues = z.infer<typeof schema>
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: {...} })

  <Form {...form}>
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <FormField name="email" control={form.control} render={({ field }) => (
        <FormItem>
          <FormLabel>...</FormLabel>
          <FormControl><Input {...field} /></FormControl>
          <FormMessage />
        </FormItem>
      )} />
    </form>
  </Form>
  ```
- `FormControl` puts its own `id` on its direct child (the input, checkbox or select), so the label goes with `FormLabel`, never with your own `id` and `<Label htmlFor>`: that `id` gets lost and the label points to nothing. For the same reason, `FormControl` wraps the control, not a `div` containing it.
- Validation messages ALWAYS via i18n (`t('auth.validation.emailInvalid')`, etc.).
- `FormMessage` shows zod errors automatically.

## Notifications (toasts)

- **EVERY** user-initiated write operation (`POST`, `PATCH`, `PUT`, `DELETE`) MUST notify the result with a [sonner](https://sonner.emilkowal.ski/) toast using the shadcn `<Toaster />` component.
- Toast on success AND on error. No exceptions for "quick" or "obvious" operations.
- Reads (`GET`) do NOT trigger a toast (fetch errors are shown inline in the page/list).
- Messages ALWAYS via i18n (`t('module.toasts.action')`).
- The toast is fired in the **component** that calls the typed wrapper, not inside the API wrapper. Reason: the component knows the user's context and the right i18n texts.
- Standard pattern:
  ```ts
  import { toast } from 'sonner'
  import { useTranslation } from 'react-i18next'

  const { t } = useTranslation()

  const handleSave = async () => {
    try {
      await updateSomething(payload)
      toast.success(t('module.toasts.saved'))
    } catch (err: unknown) {
      const apiError = err as { detail?: string }
      toast.error(apiError.detail ?? t('module.toasts.error'))
    }
  }
  ```
- The global `<Toaster />` is already mounted in `main.tsx` with `position="top-center"` and `richColors`.
- For actions that affect the UI immediately (toggle active, switch workspace), notify anyway — the toast confirms the action was persisted in the backend.

## API calls (typed wrappers)

- **NEVER** call `apiFetch` directly from a component, page or store. ALWAYS create a typed function in its feature's `api.ts` (or in `src/shared/api/<resource>.ts` if several use it, see Structure by feature) and consume it from the rest of the code.
- Every API function MUST have typed interfaces for **the response** AND **the payload** (when applicable).
- Standard structure of a per-domain API client:
  ```ts
  // src/features/<name>/api.ts  (or src/shared/api/<resource>.ts)

  // 1. Types (entities + payloads + responses)
  export interface SomeEntity { id: string; name: string; ... }  // ids are UUIDs
  export interface CreateSomePayload { name: string; ... }
  export interface UpdateSomePayload { name?: string; ... }

  // 2. Typed functions that wrap apiFetch
  export async function listSomething(): Promise<SomeEntity[]> {
    return apiFetch<SomeEntity[]>('/something/')
  }

  export async function createSomething(data: CreateSomePayload): Promise<SomeEntity> {
    return apiFetch<SomeEntity>('/something/', {
      method: 'POST',
      body: JSON.stringify(data),
    })
  }
  ```
- Benefits: centralized types, easy to test, refactorable, editor autocomplete, explicit payload contracts.
- Examples in the repo: `src/features/pages/api.ts`, `src/shared/api/auth.ts`, `src/shared/api/workspaces.ts`. All of them wrap `apiFetch` from `src/shared/api/client.ts`.
- Stores (Zustand) and components consume these functions, NOT `apiFetch` directly.

## Accessibility (a11y)
- All interactive elements MUST be accessible with keyboard and screen readers.
- Buttons and inputs MUST have `aria-label` when they have no visible text.
- Groups of related controls MUST use `role="group"` with `aria-label`.
- Toggle buttons MUST use `aria-pressed` to indicate state.
- Decorative images use `aria-hidden="true"`, content images use `alt`.
- Forms: every input MUST have an associated `<Label>` (via `htmlFor`).
- Form errors MUST be announced (via `role="alert"` or `aria-live`).
- Color contrast MUST meet WCAG AA at minimum.

## Internationalization (i18n)
- All user-facing text MUST use `useTranslation()` and translation keys (`t('key')`).
- NEVER hardcode user-facing strings in components.
- Translation files in `src/shared/i18n/locales/{lang}.json`: one file per language in `UI_LANGUAGES` (`src/shared/i18n/index.ts`).
- Key structure: `{module}.{section}.{key}` (e.g., `auth.login.title`).
- When creating a new page or component with text, add the keys to all language files.
- **Spanish = Castilian Spanish from Spain, tuteo (tú)**. Never voseo: "Introduce tu email", "Puedes cambiarlo", "Pídele a un admin" — not "Ingresá", "Podés", "Pedile". Spain vocabulary ("aquí", "móvil", "sesión iniciada"; not "acá", "celular", "logueado").

## Component root identifier (`cmp-`)
- EVERY component (exported or local) MUST carry the class `cmp-<name-in-kebab-case>` on the first DOM element it renders, to identify it quickly in Inspect Element. E.g.: `WorkspaceRail` → `cmp-workspace-rail`, `Setup2FAModal` → `cmp-setup-2fa-modal`.
- It goes FIRST in `className`: `className="cmp-workspace-rail flex w-14 ..."` or `cn('cmp-workspace-rail', ...)`. Never replace or reorder the existing classes.
- It is ONLY an identifier: NEVER style it in CSS, NEVER use it as a selector in tests (use roles/labels) or from JS (`querySelector`).
- Where it goes depending on what the component renders:
  | Root | Where the class goes |
  |---|---|
  | DOM element (`div`, `li`, `nav`, `button`…) | On that element |
  | Component that forwards `className` (`Card`, `FormItem`, `Link`, `Button`…) | On its `className` prop |
  | `Fragment` | On the first DOM element inside. If the Fragment only holds sibling dialogs (opened one at a time), on EACH `*Content` |
  | `Dialog` / `AlertDialog` / `Sheet` / `Popover` / `DropdownMenu` (portal) | On the `*Content` (`DialogContent`, `SheetContent`…), not on the trigger |
  | No DOM (`Navigate`, `Outlet`, providers, `null`) | Omitted |
  | Several `return`s (loading / error / empty / main) | All those that render DOM carry the SAME class |
- Does NOT apply to `src/shared/ui/` (shadcn-generated components).
- Tip: in the Elements panel, `Cmd+F` → `cmp-` highlights all components; `cmp-workspace` filters by name.

## Links and the SPA path (`VITE_BASE_PATH`)
- The SPA can be served under a path (`/app`). `<Link to>` and `navigate()` already resolve it with the router's `basename`: use normal absolute paths (`/pages`).
- Paths STORED in content (e.g. block `/p/...` links) are stored WITHOUT the SPA prefix (portable; the client's site uses them too).
- When the SPA renders a raw link (`<a href>`, `<link href>`, `window.location`), use `spaHref(path)` / `spaAbsoluteUrl(path)` from `@/shared/lib/spaUrl`. Never concatenate `import.meta.env.BASE_URL` by hand.
- Backend routes (`/api`, `/media`, `/accounts/...`, `/hijack/...`) stay at the origin root: don't use `spaHref` for them.

## Anti-patterns (DON'T)

### React state

- **NEVER** call `setState` inside `useEffect` just to sync with props or the route. Use the "derive state during render" pattern:
  ```tsx
  // ❌ Bad — cascading renders, lint warning
  useEffect(() => {
    if (isParentActive) setOpen(true)
  }, [location.pathname, isParentActive])

  // ✅ Good — derive during render
  const [open, setOpen] = useState(isParentActive)
  const [prevPath, setPrevPath] = useState(location.pathname)
  if (location.pathname !== prevPath) {
    setPrevPath(location.pathname)
    if (isParentActive) setOpen(true)
  }
  ```
- Reference: https://react.dev/learn/you-might-not-need-an-effect

### React 19 APIs

- **NEVER** use `forwardRef` in new code. React 19 deprecated it: `ref` is now a normal prop on function components (also for shadcn/ui). `react-doctor` flags it as `no-react19-deprecated-apis`.
  ```tsx
  // ❌ Bad — React 18 pattern
  const Body = forwardRef<Handle, Props>(function Body({ onClose }, ref) {
    useImperativeHandle(ref, () => ({ requestClose }))
    return <>...</>
  })

  // ✅ Good — React 19, ref is a prop
  type BodyProps = Props & { ref?: Ref<Handle> }
  function Body({ onClose, ref }: BodyProps) {
    useImperativeHandle(ref, () => ({ requestClose }))
    return <>...</>
  }
  ```
- For context: prefer `use(SomeContext)` over `useContext(SomeContext)`. `use` works inside branches and loops (which `useContext` doesn't); both coexist but `use` is the current API.

### Fast Refresh

- **NEVER** export hooks, constants, functions or shared types in the same `.tsx` file as a component. Move them to a `.ts` sidecar (`<name>-context.ts`, `<name>-utils.ts`, `<name>-shared.ts`, etc.). Breaking this rule breaks Fast Refresh and shows the `react-refresh/only-export-components` error.
  ```tsx
  // ❌ Bad — the component + constants + type in the same .tsx
  // ServicesFilterBar.tsx
  export const ALL_STATUSES = ['draft', 'active'] as const
  export type Status = typeof ALL_STATUSES[number]
  export function ServicesFilterBar(...) { ... }

  // ✅ Good — .ts sidecar for the non-component code
  // services-filters-shared.ts
  export const ALL_STATUSES = ['draft', 'active'] as const
  export type Status = typeof ALL_STATUSES[number]

  // ServicesFilterBar.tsx
  import { ALL_STATUSES, type Status } from './services-filters-shared'
  export function ServicesFilterBar(...) { ... }
  ```
- Also applies to local helpers (`function categoryName(...)`): if another component or a test needs them, move them to `<name>-helpers.ts` in their feature or, if several use them, to `shared/lib/`.

### shadcn Form

- **NEVER** wrap a `<div>` or other container inside `<FormControl>`. It must wrap the `<Input>` (or other form element) directly so that `aria-invalid` and `aria-describedby` reach the real input and the error styling works.
  ```tsx
  // ❌ Bad — aria-invalid gets lost on the div
  <FormControl>
    <div className="relative">
      <Input {...field} />
      <button>...</button>
    </div>
  </FormControl>

  // ✅ Good — FormControl wraps only the Input, the wrapper stays outside
  <div className="relative">
    <FormControl>
      <Input {...field} />
    </FormControl>
    <button>...</button>
  </div>
  ```
- **NEVER** use `useState` per field + manual `onChange` handlers for forms — always use `react-hook-form` + `zod`.
- **NEVER** validate manually with `if` before submit — use the zod schema.

### shadcn DropdownMenu (base-ui)

- `DropdownMenuLabel` and `DropdownMenuItem` MUST live inside a `DropdownMenuGroup`. Without the group, base-ui fails with `MenuGroupRootContext is missing`.
- Use `DropdownMenuTrigger` directly with `className` and children, NOT the `render={<button>}` pattern with nested interactive elements (it breaks event handling).

### shadcn Collapsible / Sheet / other components with `open`

- When the open/close state depends on external props (e.g. active route), use the **controlled** pattern (`open` + `onOpenChange`) and NOT `defaultOpen`. base-ui emits a warning if `defaultOpen` changes between renders.

### CSS / Layout

- **NEVER** rely on the default `h-auto` when you need internal scroll. If the container must have a fixed height and scroll its content, use `!h-[XX]` (important) or make sure the parent has a flex layout with `min-h-0` on the scrollable children.
- For internal scroll inside a flex container, the scrollable children need `flex-1 min-h-0 overflow-y-auto`. Without `min-h-0` the flex item can't be smaller than its content and the scroll doesn't work.

### URL-driven modals

- **Form/edit modals** (the content matters, can be deep-linkable or bookmarkable) MUST use `useUrlModal(key)` from `frontend/src/shared/hooks/useUrlModal.ts`. The `modal=<key>` key and optionally `modal_id=<id>` control open/closed.
  ```tsx
  const modal = useUrlModal('edit-profile-name')
  <Button onClick={() => modal.openModal()}>Edit</Button>
  <Dialog open={modal.open} onOpenChange={(v) => !v && modal.closeModal()}>...</Dialog>
  // For per-entity modals:
  modal.openModal({ modalId: item.id })
  const id = modal.modalId  // string | null
  ```
- **Confirm-style modals** (delete, discard-edit, toggle-status, translate-failed, slug-warning) stay in local `useState`. Confirms are transient decisions, not worth URL-driving, and opening them via a direct URL would be surprising/confusing for the user.
- Convention: only ONE modal open at a time (the hook overwrites the previous key).
- If you need to change the URL key of an already migrated modal, check external callers that navigate directly (e.g. the pencil in PagesTreeRow that navigates to `/pages/:id?modal=edit-page-metadata`).

### Cursor on clickable elements

- EVERY clickable element MUST show `cursor: pointer` on hover — buttons, links, menu/dropdown items, switches, checkboxes, tabs, breadcrumbs, cards that navigate, clickable table rows, etc.
- There is a global rule in `src/index.css` (inside `@layer base`) that already applies it to `<button>`, `<a>` with href, `role="button"`, `<summary>`, `<label for>`, inputs of type submit/reset/button/checkbox/radio, automatically excluding disabled ones (`:disabled`, `aria-disabled="true"`).
- If a `<div>` or other non-semantic element acts as clickable, explicitly add `cursor-pointer` in the className AND also add `role="button"` + `tabIndex={0}` + a keyboard handler for a11y.
- Disabled elements (the current item's button in a menu, a form while submitting, etc.) must NOT show the pointer — the global rule already excludes them; preserve that behavior by using `disabled`/`aria-disabled` instead of just hiding the click visually.

## API Types Contract

- Every API entity MUST have TypeScript interfaces in its API client (the feature's `api.ts` or `frontend/src/shared/api/`) that match the backend serializer fields exactly.
- Two interfaces per entity: **response** (what the API returns, e.g. `Service`) and **writable** (what the frontend sends, e.g. `ServiceWritable`).
- When adding, removing or modifying a field in a Django model or DRF serializer, the corresponding TypeScript interface MUST be updated in the same commit. This includes: response, writable, public interfaces and any zod schema that validates the form.
- Nullable fields in Django (`null=True`) must be `| null` in TypeScript. Optional fields in the serializer must be `?` in the writable interface.
- Fields with `blank=True` without `null=True` (e.g. `CharField(blank=True)`) are `string` in TS (empty = `""`), NOT `| null`.
