# 0029 — Informe automático de errores con Sentry

- **Estado:** implementada y probada (2026-12-06). Los source maps del renderer quedan para más adelante
- **Fecha:** 2026-12-06

## Contexto
El registro de actividad (ADR 0027) solo se ve en el equipo del usuario y «Reportar un fallo» (ADR 0028) depende de que el usuario lo envíe. Queremos enterarnos de los errores y crashes que ocurren en las instalaciones sin que nadie tenga que hacer nada.

## Opciones
- **SDK de Sentry para Next.js:** pensado para Next desplegado como web (servidor, edge y cliente). Aquí la UI es un export estático servido por `app://`, así que su instrumentación de servidor no aplica y chocaría con la de Electron.
- **`@sentry/electron`:** un único SDK para el proceso principal, el renderer y los crashes nativos (minidumps).

## Decisión
- **`@sentry/electron`** con un único proyecto de Sentry (`jscode-mu/formax`).
- **Configuración común** en `shared/sentry.ts` (DSN, que no es secreto, y `dataCollection: { userInfo: false }`: no se envían ni la IP ni identificadores del usuario).
- **Proceso principal:** `initSentry(isDev)` (`electron/main/monitoring/sentry.ts`) es lo primero de `electron/main/index.ts`, **antes** de `registerSchemePrivileges()`. Sentry registra su propio esquema privilegiado para hablar con el renderer y envuelve `protocol.registerSchemesAsPrivileged` para que nuestra llamada posterior no lo pise. `release` = `formax@<versión>`, `environment` = `development` / `production`.
- **Renderer:** `initRendererSentry()` (`src/lib/monitoring/sentry-renderer.ts`) desde `Providers`. No hace nada fuera de Electron (sin `window.formax`). Sus eventos pasan por el proceso principal, así que el interruptor `enabled` de allí manda en los dos.
- **Desarrollo:** desactivado salvo con `FORMAX_SENTRY_DEV=1`.

## Consecuencias
- Hasta subir los source maps (`npx @sentry/wizard@latest -i sourcemaps --saas --org jscode-mu --project formax`, que necesita un auth token que genera el usuario), las trazas del renderer llegan minificadas. Las del proceso principal se leen bien.
- Si en el futuro se añade otra llamada a `registerSchemesAsPrivileged`, tiene que seguir yendo después de `initSentry`.
- Hay que mencionar el envío de errores en la política de privacidad cuando exista.
