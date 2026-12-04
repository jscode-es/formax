# 0013 — Dominio formax3d.app e identificador de la aplicación

- **Estado:** aceptada
- **Fecha:** 2026-12-04

## Contexto
Se ha comprado el dominio `formax3d.app`. La app usaba como identificador `es.jscode.formax`, sin relación con un dominio propio del producto.

## Decisión
- El identificador de la app (`appId` de electron-builder y `AppUserModelId` en Windows) pasa a ser `app.formax3d.desktop`.
- Reparto previsto de subdominios:
  - `formax3d.app`: landing y descargas.
  - `docs.formax3d.app`: documentación de usuario y API de plugins.
  - `updates.formax3d.app`: feed de actualizaciones automáticas (electron-updater).
  - `plugins.formax3d.app`: marketplace de plugins y recursos.
  - `api.formax3d.app`: servicios opcionales en la nube (proxy de IA).
- Protocolo de deep links: `formax3d://`.

## Consecuencias
- `.app` exige HTTPS (HSTS preload): todos los servicios necesitan TLS.
- Cambiar el `appId` modifica la carpeta de datos y la identidad en Windows; se hace ahora, antes de cualquier release, para no romper instalaciones.
- Los subdominios y el protocolo son un plan: se implementan cuando llegue cada funcionalidad.
