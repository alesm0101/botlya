# Frontend Guide

## Metodología
- Siempre usar TDD (Test-Driven Development): escribir los tests primero, verificar que fallan, luego implementar el código para que pasen.

## Dependencias
- En package.json usar siempre versiones fijas (sin `^` ni `~`). Ejemplo: `"react": "19.1.0"` en vez de `"react": "^19.1.0"`.

## Componentes UI (shadcn/ui)
- **SIEMPRE** preferir componentes de shadcn/ui sobre soluciones custom.
- Antes de implementar UI manualmente (tooltip, dialog, dropdown, popover, sheet, etc.), verificar si existe en shadcn/ui en https://ui.shadcn.com/docs/components.
- Si existe, instalarlo con `pnpm dlx shadcn@latest add <component>` y usarlo.
- Solo construir custom cuando shadcn no ofrezca esa funcionalidad o cuando se necesite una variante muy específica que no se puede lograr componiendo los primitivos.
- Razones: accesibilidad (ARIA, keyboard, focus), consistencia visual, mantenibilidad, menos código que probar.

## Formularios (react-hook-form + zod)
- TODOS los formularios DEBEN usar `react-hook-form` con un schema `zod` (vía `@hookform/resolvers/zod`) y el componente shadcn `Form`.
- NUNCA usar `useState` manual por campo ni validación manual.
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
- Mensajes de validación SIEMPRE vía i18n (`t('auth.validation.emailInvalid')`, etc.).
- `FormMessage` muestra automáticamente los errores de zod.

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
- Archivos de traducción en `src/i18n/locales/{lang}.json` (en, es).
- Estructura de claves: `{module}.{section}.{key}` (e.g., `auth.login.title`).
- Al crear una nueva página o componente con texto, agregar las claves en todos los archivos de idioma.
