---
description: Convenciones del frontend React de Botlya (estructura por funcionalidad y reglas de importación, tests con MSW, shadcn, formularios, toasts, clientes de API tipados, i18n, a11y, clase cmp-). Usar al escribir o revisar código del frontend.
paths: "frontend/src/**"
---

# Frontend Guide

## Estructura por funcionalidad

`frontend/src` se organiza por funcionalidad (feature-first, una versión ligera de Feature-Sliced Design). Lo que pertenece a una funcionalidad (cliente de API, tipos, componentes, hooks, páginas y tests) vive junto, en su carpeta.

```
src/
├── main.tsx            # entrada de Vite: providers y el router
├── app/                # cableado: router, AuthGuard, PlaceholderPage; layout/ (DashboardLayout, AuthLayout…) y stores/ de la shell
├── features/<name>/    # una carpeta por funcionalidad
│   ├── api.ts          # cliente de API + tipos propios de la funcionalidad
│   ├── <X>Page.tsx     # páginas de ruta, en la raíz de la funcionalidad
│   ├── components/     # sus componentes y diálogos
│   └── hooks/, lib/, …  # subcarpetas solo si hacen falta (p. ej. pages/blocks/, services/public/)
├── shared/             # lo compartido de verdad
│   ├── ui/             # primitivos de shadcn (alias `ui` de components.json)
│   ├── components/     # componentes usados por varias funcionalidades o por la shell
│   ├── api/            # `client.ts` (apiFetch, errores) y los clientes de recursos que usan varias funcionalidades
│   ├── lib/  hooks/  stores/  config/  i18n/
└── test/               # infraestructura de tests (MSW, factorías, helpers)
```

Funcionalidades: `account` (login, registro, contraseña, email, 2FA, sesiones, perfil, aceptar invitación), `team`, `workspaces` (ajustes del workspace, crear, editar, archivo, elegir tenant), `pages` (incluye el sistema de bloques), `services` (incluye el catálogo público en `public/`) y `dashboard`.

**Reglas de importación** (las comprueba Oxlint con `no-restricted-imports` en `.oxlintrc.json`, así que `pnpm lint` falla si se rompen):
- Una funcionalidad importa de `@/shared/...` y de sí misma. **Nunca** de otra funcionalidad ni de `@/app`. Dentro de la funcionalidad, imports relativos (`./components/X`, `../api`); un relativo que sale de su carpeta también falla.
- `shared/` nunca importa de `features/` ni de `app/`.
- `app/` puede importar de cualquier sitio: es quien monta las páginas y la shell.
- `test/` puede importar tipos de las funcionalidades (factorías).

**Dónde va un archivo nuevo:**
- Lo usa una sola funcionalidad → en esa funcionalidad.
- Lo necesitan dos o más (o `app/` y una funcionalidad no le basta) → a `shared/`. Un cliente de API pasa a `shared/api/<recurso>.ts` en cuanto lo usa una segunda funcionalidad (por eso viven ahí `auth`, `workspaces`, `services`, `team`, `twoFactor` y `audit`).
- Si dos funcionalidades parecen necesitarse entre sí, la frontera está mal: mueve la pieza común a `shared/` en vez de saltarte la regla. Nada de excepciones en el lint.
- Un componente o hook genérico, sin dominio, va a `shared/` aunque hoy lo use una sola funcionalidad (`useDraftField` solo lo usa `pages` y `useOpenCount` solo `account`).
- Una funcionalidad nueva: carpeta nueva en `features/`, y su ruta en `app/router.tsx`.
- Los tests van junto al archivo que prueban. Si un test de algo de `shared/` necesita datos de una funcionalidad, el test vive en esa funcionalidad.

## Metodología
- Siempre usar TDD (Test-Driven Development): escribir los tests primero, verificar que fallan, luego implementar el código para que pasen.

## Tests

Cada ticket añade o actualiza tests que cubren la funcionalidad que entrega: un PR sin tests no está terminado.

- **Tests de funcionalidad, no de UI.** Se comprueba lo que hace el usuario o la API, no cómo se pinta: texto visible, roles, callbacks llamados, peticiones enviadas, estado resultante. Nada de snapshots, comparación de píxeles, tests de "renders correctly" ni asserts sobre la estructura del DOM o clases: son frágiles y no detectan regresiones.
- **Ubicación:** junto al archivo que prueban, como `*.test.ts` / `*.test.tsx`.
- **Componentes:** `@testing-library/react` + `@testing-library/user-event`, con queries por rol, label o texto (`getByRole('button', { name: /Zeta/ })`). Nunca por `cmp-*`, clases o selectores CSS.
- **Mock en el borde de red, con MSW.** El servidor de `src/test/server.ts` (`msw/node`) intercepta las peticiones, y todo lo de arriba corre de verdad (`apiFetch`, clientes de `api`, stores). Cada test añade sus handlers con `server.use(http.post('/api/...', () => HttpResponse.json(...)))`; se resetean tras cada test. Tras cada test, `setup.ts` desmonta, espera a que terminen las peticiones en curso (las de efectos, las de desmontaje y las fire-and-forget) y hace fallar ese test si una petición no tenía handler o su handler lanzó una excepción, aunque el código de la app capture el error. Si al cabo de 2 s sigue habiendo peticiones en curso (un handler con `delay('infinite')`, polling) el test falla y las nombra. Lo que dejan los `beforeAll`/`afterAll` del archivo o de un `describe`, o una petición tardía del test anterior, se reporta antes del test siguiente, con un mensaje que lo indica. Límites: una petición lanzada con un retraso (`setTimeout(fetch, 50)`) puede salir cuando ya corre el test siguiente (en el test, esperar a que ocurra), y si la app cancela una petición cuyo handler lanza después, el error aparece en el test siguiente. Para comprobar qué se envió: el body y las cabeceras dentro del handler, o `recordRequests()` para la lista de peticiones (por ejemplo, que no se hizo ninguna). No mockear componentes, hooks ni stores del propio código.
- **Textos:** el texto esperado se construye con `i18n.t('clave', {...})`, nunca copiando el literal de `en.json`. Una clave que no existe en `en` (o que apunta a un grupo de claves, no a un texto) hace fallar el test, también si se usa al cargar el archivo. No se detectan las llamadas con `defaultValue` explícito (o `defaultValue_one`/`_other`) (la app lo usa a propósito para valores del backend, como ``t(`audit.action.${a}`, { defaultValue: a })``) ni las claves que solo faltan en `es`, porque los tests corren en `en`.
- **Avisos (sonner):** se pintan en un macrotask posterior. Para comprobar que uno aparece, `await screen.findByText(...)`; para comprobar que *no* aparece, `vi.spyOn(toast, 'success')` + `not.toHaveBeenCalled()` (un `queryByText` justo después pasaría siempre).
- **Estado:** `src/test/setup.ts` limpia tras cada test el DOM, los handlers de MSW, los mocks y espías (`vi.restoreAllMocks`), los timers falsos (activarlos en el test o en `beforeEach`, no en `beforeAll`: tras el primer test vuelven a ser reales), los globals, `localStorage`, la clase `dark`, el idioma (vuelve a `en`) y los stores de Zustand. Para preparar un caso, `useXStore.setState({...})`.
- **Datos:** usar `makeWorkspace` / `makeUser` / `tenantEntry` (y para contenido `makePage` / `makePageTranslation` / `makeBlock` / `makeBlockTranslation` / `makeService` / `makeServiceTranslation`, y `makeMember` para el equipo) de `src/test/factories.ts` (objetos completos y tipados; `makeUser(overrides, { activeWorkspace, member })` rellena los campos de workspace y tenant como el backend tras una activación; el `role` va en `overrides`) y tipar las respuestas simuladas con el tipo del cliente (`HttpResponse.json<ActivateWorkspaceResponse>(...)`). Las respuestas simuladas deben copiar el contrato real del backend (ruta, status y forma); un mock inventado prueba un camino que no existe.
- **Helpers de test:** `noSession` (`src/test/server.ts`, el `/auth/me/` de un visitante sin sesión), `captureJson(method, path, reply)` (mismo archivo: responde a una ruta y devuelve la lista de bodies JSON recibidos), `LocationProbe` (`src/test/router.tsx`, pinta la ruta actual para comprobar a dónde navegó la app: ruta `*` + `findByTestId('location')`) y `completeTwoFactorSetup` (`src/test/twoFactor.ts`, recorre `Setup2FAModal`) y `confirmStepUp` (`src/test/stepUp.ts`, responde al diálogo de contraseña de `useStepUp`).
- **Ejemplos a seguir:** `src/shared/api/client.test.ts` (lógica), `src/features/workspaces/hooks/useSwitchTenant.test.tsx` (hook) y `src/features/workspaces/components/StaffPickTenant.test.tsx` (interacción).
- **Ejecutar** (en el contenedor): `docker compose exec frontend pnpm test` (`test:run` es lo mismo). Variantes: `test:watch` y `test:coverage`, que genera el informe en `frontend/coverage/` y falla si la cobertura baja de los umbrales de `vitest.config.ts` (un suelo global justo por debajo de lo medido, más uno propio para `shared/lib/permissions.ts` y `shared/api/client.ts`). Es lo que se corre antes de commitear.
- **Tras un pull que cambie dependencias:** el contenedor guarda `node_modules` en un volumen anónimo que `docker compose up --build` conserva. Usar `docker compose up -d --build -V frontend` (`-V` recrea ese volumen; indicar siempre el servicio) o `docker compose exec frontend pnpm install`.

## Dependencias
- En package.json usar siempre versiones fijas (sin `^` ni `~`). Ejemplo: `"react": "19.1.0"` en vez de `"react": "^19.1.0"`.

### Dependabot / vulns en deps transitivas

Cuando aparezca una vulnerabilidad en una dep (directa o transitiva), seguir este orden — **no usar `pnpm.overrides` salvo último recurso**:

1. **Ver de dónde viene**: `pnpm why <package>`. Identificar qué dep directa la pulls (ej: postcss vía shadcn / vite).
2. **Probar regenerar el lockfile**: `pnpm install --no-frozen-lockfile`. Si la dep directa ya pide `^X.Y.Z` con un rango que cubre la versión patched, pnpm la levanta solo. Sin override, sin upgrade — el lockfile estaba frozen en una versión vieja, nada más.
3. **Si el rango no cubre la versión patched**: actualizar la dep directa (subir shadcn / vite / etc.) a una versión cuyo rango sí incluya el fix. Verificar breaking changes antes (CHANGELOG, release notes). Si hay breaking, **avisar al user antes de avanzar** y decidir juntos si vale la pena el upgrade o si hay alternativa.
4. **Si la versión patched es < 14 días** y se traba en `minimumReleaseAge`: **avisar al user** antes de agregarla a `minimumReleaseAgeExclude` en `pnpm-workspace.yaml`. El cooldown existe a propósito (window para detectar paquetes comprometidos); saltearlo es una decisión consciente, no un default.
5. **Si no hay otra opción que `pnpm.overrides`**: **avisar al user** explicando por qué (ej: el parent quedó abandonado, breaking changes inviables, fix solo en un fork). El user decide si meter override o aceptar la vuln.

Comando de diagnóstico de release: para confirmar si una versión patched ya superó el cooldown:
```
curl -s 'https://registry.npmjs.org/<package>' | python3 -c "import json,sys; d=json.load(sys.stdin); print(d['time'].get('<version>', '?'))"
```

## Componentes UI (shadcn/ui)
- **SIEMPRE** preferir componentes de shadcn/ui sobre soluciones custom.
- Antes de implementar UI manualmente (tooltip, dialog, dropdown, popover, sheet, etc.), verificar si existe en shadcn/ui en https://ui.shadcn.com/docs/components.
- Si existe, instalarlo y usarlo. Dentro del contenedor:
  ```
  docker compose exec -e npm_config_store_dir=/pnpm/store frontend pnpm dlx shadcn@latest add <component>
  ```
  - `npm_config_store_dir` es necesario: sin él, el `pnpm add` que lanza shadcn falla con `ERR_PNPM_UNEXPECTED_STORE` (los `node_modules` del contenedor se instalaron desde `/pnpm/store`).
  - El archivo se crea en `src/shared/ui/` (alias de `components.json`).
  - **Revisar lo que añade antes de commitear.** Desde noviembre de 2026 el registro de shadcn genera `import { cn } from "cn"` y añade la dependencia `cn` (el paquete propio de shadcn que sustituye a `clsx` + `tailwind-merge`) con un rango `^`. Aquí `cn` vive en `@/shared/lib/utils`: cambia el import a `import { cn } from "@/shared/lib/utils"` y quita `cn` de `package.json` (luego `pnpm install`). Adoptar el paquete `cn` sería una decisión aparte, con versión fija.
  - Cualquier otra dependencia que añada shadcn se fija a versión exacta (sin `^`), como manda CLAUDE.md.
- Solo construir custom cuando shadcn no ofrezca esa funcionalidad o cuando se necesite una variante muy específica que no se puede lograr componiendo los primitivos.
- Razones: accesibilidad (ARIA, keyboard, focus), consistencia visual, mantenibilidad, menos código que probar.

## Formularios (react-hook-form + zod)
- Los formularios usan `react-hook-form` con un schema `zod` (vía `@hookform/resolvers/zod`) y el componente shadcn `Form`, no `useState` por campo ni validación manual: así los errores y la accesibilidad salen del mismo sitio.
- Estructura estándar:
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
- `FormControl` pone su propio `id` en el hijo directo (el input, checkbox o select), así que la etiqueta va con `FormLabel`, nunca con un `id` propio y `<Label htmlFor>`: ese `id` se pierde y la etiqueta no apunta a nada. Por lo mismo, `FormControl` envuelve el control, no un `div` que lo contenga.
- Mensajes de validación SIEMPRE vía i18n (`t('auth.validation.emailInvalid')`, etc.).
- `FormMessage` muestra automáticamente los errores de zod.

## Notificaciones (toasts)

- **TODA** operación de escritura iniciada por el usuario (`POST`, `PATCH`, `PUT`, `DELETE`) DEBE notificar el resultado con un toast de [sonner](https://sonner.emilkowal.ski/) usando el componente shadcn `<Toaster />`.
- Toast en éxito Y en error. Sin excepciones para "operaciones rápidas" o "obvias".
- Las lecturas (`GET`) NO disparan toast (los errores de fetch se muestran inline en la página/lista).
- Mensajes SIEMPRE vía i18n (`t('module.toasts.action')`).
- El toast se dispara en el **componente** que llama el wrapper typed, no dentro del wrapper de API. Razón: el componente conoce el contexto del usuario y los textos i18n correctos.
- Patrón estándar:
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
- El `<Toaster />` global ya está montado en `main.tsx` con `position="top-center"` y `richColors`.
- Para acciones que afectan UI inmediatamente (toggle active, switch workspace), igualmente notificar — el toast confirma que la acción se persistió en el backend.

## Llamadas a la API (typed wrappers)

- **NUNCA** llamar `apiFetch` directamente desde un componente, página o store. SIEMPRE crear una función typed en el `api.ts` de su funcionalidad (o en `src/shared/api/<recurso>.ts` si lo usan varias, ver Estructura) y consumirla desde el resto del código.
- Cada función de API DEBE tener interfaces tipadas para **el response** Y **el payload** (cuando aplique).
- Estructura estándar de un cliente de API por dominio:
  ```ts
  // src/features/<name>/api.ts  (o src/shared/api/<recurso>.ts)

  // 1. Types (entidades + payloads + responses)
  export interface SomeEntity { id: string; name: string; ... }  // ids son UUID
  export interface CreateSomePayload { name: string; ... }
  export interface UpdateSomePayload { name?: string; ... }

  // 2. Funciones typed que envuelven apiFetch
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
- Beneficios: tipos centralizados, fácil de testear, refactorizable, autocompletar en el editor, payload contracts explícitos.
- Ejemplos en el repo: `src/features/pages/api.ts`, `src/shared/api/auth.ts`, `src/shared/api/workspaces.ts`. Todos envuelven `apiFetch` de `src/shared/api/client.ts`.
- Los stores (Zustand) y los componentes consumen estas funciones, NO `apiFetch` directo.

## Accesibilidad (a11y)
- Todos los elementos interactivos DEBEN ser accesibles con teclado y screen readers.
- Botones e inputs DEBEN tener `aria-label` cuando no tienen texto visible.
- Grupos de controles relacionados DEBEN usar `role="group"` con `aria-label`.
- Botones toggle DEBEN usar `aria-pressed` para indicar estado.
- Imágenes decorativas usan `aria-hidden="true"`, imágenes con contenido usan `alt`.
- Formularios: cada input DEBE tener un `<Label>` asociado (via `htmlFor`).
- Errores de formulario DEBEN ser anunciados (via `role="alert"` o `aria-live`).
- Contraste de colores DEBE cumplir WCAG AA mínimo.

## Internacionalización (i18n)
- Todo texto visible al usuario DEBE usar `useTranslation()` y claves de traducción (`t('key')`).
- NUNCA hardcodear strings visibles al usuario en los componentes.
- Archivos de traducción en `src/shared/i18n/locales/{lang}.json`: un archivo por idioma de `UI_LANGUAGES` (`src/shared/i18n/index.ts`).
- Estructura de claves: `{module}.{section}.{key}` (e.g., `auth.login.title`).
- Al crear una nueva página o componente con texto, agregar las claves en todos los archivos de idioma.
- **Español = castellano de España, tuteo (tú)**. Nunca voseo: "Introduce tu email", "Puedes cambiarlo", "Pídele a un admin" — no "Ingresá", "Podés", "Pedile". Vocabulario de España ("aquí", "móvil", "sesión iniciada"; no "acá", "celular", "logueado").

## Identificador raíz de componentes (`cmp-`)
- TODO componente (exportado o local) DEBE llevar la clase `cmp-<nombre-en-kebab-case>` en el primer elemento del DOM que renderiza, para identificarlo rápido en Inspect Element. Ej: `WorkspaceRail` → `cmp-workspace-rail`, `Setup2FAModal` → `cmp-setup-2fa-modal`.
- Va PRIMERA en `className`: `className="cmp-workspace-rail flex w-14 ..."` o `cn('cmp-workspace-rail', ...)`. Nunca reemplazar ni reordenar las clases existentes.
- Es SOLO un identificador: NUNCA darle estilos en CSS, NUNCA usarla como selector en tests (usar roles/labels) ni desde JS (`querySelector`).
- Dónde va según lo que renderiza el componente:
  | Raíz | Dónde va la clase |
  |---|---|
  | Elemento DOM (`div`, `li`, `nav`, `button`…) | En ese elemento |
  | Componente que reenvía `className` (`Card`, `FormItem`, `Link`, `Button`…) | En su prop `className` |
  | `Fragment` | En el primer elemento DOM de adentro. Si el Fragment es solo de diálogos hermanos (se abren de a uno), en CADA `*Content` |
  | `Dialog` / `AlertDialog` / `Sheet` / `Popover` / `DropdownMenu` (portal) | En el `*Content` (`DialogContent`, `SheetContent`…), no en el trigger |
  | Sin DOM (`Navigate`, `Outlet`, providers, `null`) | Se omite |
  | Varios `return` (loading / error / empty / main) | Todos los que renderizan DOM llevan la MISMA clase |
- NO aplica a `src/shared/ui/` (componentes generados por shadcn).
- Tip: en el panel Elements, `Cmd+F` → `cmp-` resalta todos los componentes; `cmp-workspace` filtra por nombre.

## Links y el path del SPA (`VITE_BASE_PATH`)
- El SPA puede servirse bajo un path (`/app`). `<Link to>` y `navigate()` ya lo resuelven con el `basename` del router: usar paths absolutos normales (`/pages`).
- Paths GUARDADOS en contenido (p. ej. links `/p/...` de bloques) se guardan SIN el prefijo del SPA (portables; los usa también el sitio del cliente).
- Cuando el SPA renderiza un link crudo (`<a href>`, `<link href>`, `window.location`), usar `spaHref(path)` / `spaAbsoluteUrl(path)` de `@/shared/lib/spaUrl`. Nunca concatenar `import.meta.env.BASE_URL` a mano.
- Rutas del backend (`/api`, `/media`, `/accounts/...`, `/hijack/...`) quedan en la raíz del origen: no usar `spaHref` para ellas.

## Anti-patterns (NO HACER)

### React state

- **NUNCA** llamar `setState` dentro de `useEffect` solo para sincronizar con props o ruta. Usar el patrón "derive state during render":
  ```tsx
  // ❌ Mal — cascading renders, lint warning
  useEffect(() => {
    if (isParentActive) setOpen(true)
  }, [location.pathname, isParentActive])

  // ✅ Bien — derive durante render
  const [open, setOpen] = useState(isParentActive)
  const [prevPath, setPrevPath] = useState(location.pathname)
  if (location.pathname !== prevPath) {
    setPrevPath(location.pathname)
    if (isParentActive) setOpen(true)
  }
  ```
- Referencia: https://react.dev/learn/you-might-not-need-an-effect

### React 19 APIs

- **NUNCA** usar `forwardRef` en código nuevo. React 19 lo deprecó: `ref` ahora es una prop normal en componentes funcionales (también para shadcn/ui). `react-doctor` lo flagea como `no-react19-deprecated-apis`.
  ```tsx
  // ❌ Mal — patrón React 18
  const Body = forwardRef<Handle, Props>(function Body({ onClose }, ref) {
    useImperativeHandle(ref, () => ({ requestClose }))
    return <>...</>
  })

  // ✅ Bien — React 19, ref es prop
  type BodyProps = Props & { ref?: Ref<Handle> }
  function Body({ onClose, ref }: BodyProps) {
    useImperativeHandle(ref, () => ({ requestClose }))
    return <>...</>
  }
  ```
- Para context: preferir `use(SomeContext)` sobre `useContext(SomeContext)`. `use` funciona dentro de branches y loops (lo que `useContext` no); ambos coexisten pero `use` es la API actual.

### Fast Refresh

- **NUNCA** exportar hooks, constantes, funciones o tipos compartidos en el mismo archivo `.tsx` que un componente. Mover a un sidecar `.ts` (`<name>-context.ts`, `<name>-utils.ts`, `<name>-shared.ts`, etc.). Romper esta regla rompe Fast Refresh y muestra el error `react-refresh/only-export-components`.
  ```tsx
  // ❌ Mal — el componente + constantes + tipo en el mismo .tsx
  // ServicesFilterBar.tsx
  export const ALL_STATUSES = ['draft', 'active'] as const
  export type Status = typeof ALL_STATUSES[number]
  export function ServicesFilterBar(...) { ... }

  // ✅ Bien — sidecar .ts para lo no-componente
  // services-filters-shared.ts
  export const ALL_STATUSES = ['draft', 'active'] as const
  export type Status = typeof ALL_STATUSES[number]

  // ServicesFilterBar.tsx
  import { ALL_STATUSES, type Status } from './services-filters-shared'
  export function ServicesFilterBar(...) { ... }
  ```
- Aplica también a helpers locales (`function categoryName(...)`): si los necesita otro componente o test, mover a `<name>-helpers.ts` de su funcionalidad o, si lo usan varias, a `shared/lib/`.

### shadcn Form

- **NUNCA** envolver un `<div>` u otro contenedor dentro de `<FormControl>`. Debe envolver directamente el `<Input>` (u otro elemento de formulario) para que los `aria-invalid` y `aria-describedby` lleguen al input real y el estilo de error funcione.
  ```tsx
  // ❌ Mal — aria-invalid se pierde en el div
  <FormControl>
    <div className="relative">
      <Input {...field} />
      <button>...</button>
    </div>
  </FormControl>

  // ✅ Bien — FormControl envuelve solo el Input, el wrapper queda fuera
  <div className="relative">
    <FormControl>
      <Input {...field} />
    </FormControl>
    <button>...</button>
  </div>
  ```
- **NUNCA** usar `useState` por campo + handlers `onChange` manuales para formularios — usar `react-hook-form` + `zod` siempre.
- **NUNCA** validar manualmente con `if` antes del submit — usar el schema de zod.

### shadcn DropdownMenu (base-ui)

- `DropdownMenuLabel` y `DropdownMenuItem` DEBEN vivir dentro de un `DropdownMenuGroup`. Sin el group, base-ui falla con `MenuGroupRootContext is missing`.
- Usar `DropdownMenuTrigger` directo con `className` y children, NO el patrón `render={<button>}` con elementos interactivos anidados (rompe el manejo de eventos).

### shadcn Collapsible / Sheet / otros componentes con `open`

- Cuando el estado abre/cierra depende de props externas (ej. ruta activa), usar el patrón **controlado** (`open` + `onOpenChange`) y NO `defaultOpen`. base-ui emite warning si `defaultOpen` cambia entre renders.

### CSS / Layout

- **NUNCA** confiar en `h-auto` por defecto cuando se necesita scroll interno. Si el contenedor debe tener altura fija y scrollear su contenido, usar `!h-[XX]` (importante) o garantizar que el padre tenga layout flex con `min-h-0` en los hijos scrollables.
- Para scroll interno dentro de un flex container, los hijos scrollables necesitan `flex-1 min-h-0 overflow-y-auto`. Sin `min-h-0` el flex item no puede ser más chico que su contenido y el scroll no funciona.

### URL-driven modals

- **Form/edit modals** (el contenido importa, puede ser deep-linkable o bookmarkable) DEBEN usar `useUrlModal(key)` de `frontend/src/shared/hooks/useUrlModal.ts`. La clave `modal=<key>` y opcionalmente `modal_id=<id>` controlan el abierto/cerrado.
  ```tsx
  const modal = useUrlModal('edit-profile-name')
  <Button onClick={() => modal.openModal()}>Edit</Button>
  <Dialog open={modal.open} onOpenChange={(v) => !v && modal.closeModal()}>...</Dialog>
  // Para modales por entidad:
  modal.openModal({ modalId: item.id })
  const id = modal.modalId  // string | null
  ```
- **Confirm-style modals** (delete, discard-edit, toggle-status, translate-failed, slug-warning) se quedan en `useState` local. Los confirms son decisiones transitorias, no vale la pena URL-drivearlos y abrirlos via URL directa sería sorpresa/confuso para el usuario.
- Convención: solo UN modal abierto a la vez (el hook pisa la key previa).
- Si hay que cambiar el URL-key de una modal ya migrada, revisar callers externos que hagan navegación directa (ej: el lápiz de PagesTreeRow que navega a `/pages/:id?modal=edit-page-metadata`).

### Cursor en elementos clickeables

- TODO elemento clickeable DEBE mostrar `cursor: pointer` al hacer hover — botones, links, items de menú/dropdown, switches, checkboxes, tabs, breadcrumbs, cards que navegan, filas de tablas clickeables, etc.
- Hay una regla global en `src/index.css` (dentro de `@layer base`) que ya lo aplica a `<button>`, `<a>` con href, `role="button"`, `<summary>`, `<label for>`, inputs de tipo submit/reset/button/checkbox/radio, excluyendo automáticamente los deshabilitados (`:disabled`, `aria-disabled="true"`).
- Si un `<div>` u otro elemento no-semántico actúa como clickeable, agregar explícitamente `cursor-pointer` en la className Y también agregar `role="button"` + `tabIndex={0}` + handler de teclado para a11y.
- Elementos deshabilitados (botón del current item en un menú, form en submit, etc.) NO deben mostrar pointer — la regla global ya los excluye; preservar ese comportamiento usando `disabled`/`aria-disabled` en vez de solo esconder el click visualmente.

## API Types Contract

- Cada entidad de la API DEBE tener interfaces TypeScript en su cliente de API (`api.ts` de la funcionalidad o `frontend/src/shared/api/`) que coincidan exactamente con los campos del serializer del backend.
- Dos interfaces por entidad: **response** (lo que devuelve la API, ej: `Service`) y **writable** (lo que envía el frontend, ej: `ServiceWritable`).
- Al agregar, eliminar o modificar un campo en un modelo Django o serializer DRF, la interfaz TypeScript correspondiente DEBE actualizarse en el mismo commit. Esto incluye: interfaces de response, writable, interfaces públicas y cualquier schema zod que valide el formulario.
- Campos nullable en Django (`null=True`) deben ser `| null` en TypeScript. Campos opcionales en el serializer deben ser `?` en la interfaz writable.
- Campos con `blank=True` sin `null=True` (ej: `CharField(blank=True)`) son `string` en TS (vacío = `""`), NO `| null`.
