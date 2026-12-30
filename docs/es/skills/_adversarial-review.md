---
description: Adversarial multi-agent code review (FE React, BE Django, security/infra, fullstack) with refute-first verification
argument-hint: "[pr | branch]"
---

# Adversarial Review

Cuatro revisores hostiles (frontend, backend, seguridad e integración) revisan el mismo cambio en paralelo. Después, cada hallazgo crítico o alto lo examina un verificador nuevo que intenta **rebatirlo**, así que solo llegan al informe los que resisten. Lo ejecuta el workflow `.claude/workflows/adversarial-review.js`; esta skill prepara el alcance y redacta el informe.

Invocar esta skill es la petición explícita del usuario de usar ese workflow.

## Argumentos

Uno de estos (opcional):

- **Número o URL de PR**: `61`, `https://github.com/alesm0101/botlya/pull/61`
- **Branch**: `86c9h1ymp/gallery-image-upload`
- **Sin argumento**: la branch actual contra `main`.

## 1. Resolver el alcance

- **PR**: `gh pr view <num> --json title,body,files,headRefName` → `diffCmd = "gh pr diff <num>"`, `target = "PR #<num>: <title>"`.
- **Branch**: `git diff --name-only main...<branch>` → `diffCmd = "git diff main...<branch>"`, `target = "branch <branch>"`.
- **Sin argumento**: lo mismo con `git branch --show-current`.
- Si la branch empieza por un ID de ClickUp y existe `docs/plans/<id>.md`, pásalo como `plan`.
- Si el diff está vacío, dilo y no lances el workflow.

## 2. Lanzar el workflow

`Workflow({ name: "adversarial-review", args: { target, diffCmd, files, plan } })`. `files` es un array JSON real, no un string. Opcional: `maxVerify` (por defecto 6) si el usuario pide verificar más.

Corre en segundo plano; espera la notificación. Mientras, el usuario puede ver el progreso en `/workflows`.

## 3. Informe

Con lo que devuelve (`confirmed`, `plausible`, `refuted`, `unverified_serious`, `unverified_other`, `clean`, `failed_lenses`), escribe en la conversación, en el idioma en que escribe el usuario (también los títulos):

```markdown
# Adversarial Review — <target>

**Alcance:** N archivos. **Revisores:** Frontend/React, Backend/Django, Security/Infra, Fullstack. **Verificados:** X de Y críticos/altos.

## 🔴 Confirmados
### `path/file.py:42` — título (gravedad tras verificar)
- **[revisores]** descripción · **Escenario:** … 
- **Prueba:** evidencia del verificador (file:line)
- **Arreglo:** …

## 🟠 Plausibles (no se pudieron descartar)
…

## 🟡 Sin verificar
- Críticos/altos por encima del límite, y medios/bajos, agrupados por archivo.

## ✅ Limpios
- <revisor>: <nota>

<details><summary>Refutados (N)</summary>
- `file:line` — título: motivo del verificador en una línea
</details>
```

- Si un verificador cambió la gravedad, o dos revisores no coincidían (`severity_disagreement`), menciónalo.
- Si falló algún revisor (`failed_lenses`), dilo al principio: esa parte no está revisada.
- Si no hay nada confirmado, plausible ni sin verificar: "✅ Los cuatro revisores no encontraron problemas que resistan la verificación."

## Notas

- Solo lectura: ni el workflow ni esta skill modifican código ni comentan en el PR. Si el usuario quiere publicar el informe en GitHub, lo pedirá.
- Coste: 4 revisores + hasta 6 verificadores. Pensado para antes de mergear, no para cada commit.
- Para iterar tras un fix, vuelve a lanzarlo: los agentes leen el diff actual.
