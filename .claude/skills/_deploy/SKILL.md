---
description: Despliega main a producción (Hetzner, app.botlya.com) y verifica que quedó sano. Solo cuando el usuario pide desplegar.
argument-hint: "(sin argumentos: despliega origin/main)"
---

# Deploy

Despliega `origin/main` al servidor de producción y comprueba que la nueva versión sirve bien. Producción es real: esta skill solo corre cuando el usuario pide desplegar (con `/_deploy` o en palabras), nunca por iniciativa propia ni como paso de otra skill.

## Datos

- Servidor: `deploy@37.27.222.223`, app en `/opt/botlya`.
- Compose en el servidor: `C="docker compose -f docker-compose.prod.yml --env-file .env.prod"` (desde `/opt/botlya`).
- Script: `/opt/botlya/deploy/deploy.sh` (pull ff-only de `main`, build, release step con checks + migraciones mientras la versión anterior sigue sirviendo, `up --wait`, cron/logrotate). Detalle en `docs/DEPLOY.md`.
- Nunca mostrar valores de `.env.prod` ni de `.env.backup`; como mucho nombres de claves.

## Workflow

### 1. Qué se va a desplegar

1. `git fetch origin main` en local.
2. Versión en producción: `ssh deploy@37.27.222.223 'git -C /opt/botlya rev-parse --short HEAD'`.
3. Commits pendientes: `git log --oneline <live>..origin/main`.
   - Si no hay ninguno: dilo y para. No hay nada que desplegar.
4. Archivos del rango: `git diff --name-only <live>..origin/main`.
   - **Migraciones** (`*/migrations/*.py`): corren mientras la versión anterior sigue sirviendo. Léelas; si alguna borra o renombra columnas o tablas, o añade un `NOT NULL` sin default, **para y pregunta** al usuario (la versión vieja rompería durante el deploy). Si solo añaden, sigue.
   - `deploy/`, `docker-compose.prod.yml`, `.env.prod.example`: si `.env.prod.example` añade claves nuevas, comprueba que existen en el `.env.prod` del servidor (solo nombres: `grep -c '^CLAVE=' /opt/botlya/.env.prod`). Si falta alguna, para y dile al usuario cuál tiene que añadir.
5. Enseña al usuario la lista de commits en una línea cada uno y sigue, sin pedir confirmación (ya la pidió al invocar la skill), salvo en los casos de parada de arriba.

### 2. Desplegar

```
ssh deploy@37.27.222.223 /opt/botlya/deploy/deploy.sh
```

Timeout largo (10 min). Si falla, ve al paso 4 sin reintentar.

### 3. Verificar

Todo tiene que pasar:

1. **Versión**: el `==> deployed <sha>` del script coincide con `git rev-parse --short origin/main`.
2. **Servicios**: `ssh deploy@37.27.222.223 'cd /opt/botlya && docker compose -f docker-compose.prod.yml --env-file .env.prod ps --format "{{.Service}} {{.State}} {{.Health}}"'`: todos `running`, y `healthy` los que tienen healthcheck.
3. **HTTP desde fuera**:
   - `curl -s -o /dev/null -w '%{http_code}' https://app.botlya.com/` → `200`.
   - `curl -s -o /dev/null -w '%{http_code}' https://app.botlya.com/api/auth/csrf/` → `200`.
   - El `index.html` servido referencia un bundle que existe: saca el `/assets/index-*.js` del HTML y comprueba que devuelve `200`.
4. **Logs**: `... logs --since 10m backend caddy` sin `Traceback`, `ERROR` ni 5xx nuevos.
5. Si el rango tocaba algo concreto (emails, idiomas, una pantalla), una comprobación puntual de eso mismo si se puede hacer sin datos de usuarios (p. ej. `render_email` en el shell del backend, o buscar una cadena nueva en el bundle).

### 4. Si algo falla

- **No arregles nada en el servidor** (ni editar archivos, ni migraciones a mano, ni reiniciar en bucle).
- Si el script paró en el release step, la versión anterior sigue sirviendo: dilo claramente.
- Enseña la salida del script y las últimas líneas de logs del servicio que falla.
- Propón la causa y el arreglo (normalmente un PR). Si producción quedó rota, propón el rollback de `docs/DEPLOY.md` (checkout del sha anterior + build + up) y **ejecútalo solo si el usuario lo aprueba**; avisa si el rango incluía migraciones, que no se revierten solas.

### 5. Resumen

- Sha desplegado y commits incluidos.
- Resultado de cada verificación del paso 3.
- Avisos: migraciones aplicadas, claves de entorno nuevas, lo que no se pudo comprobar.
