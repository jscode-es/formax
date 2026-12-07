# Publicar una versión (B18.2)

## Instaladores

- **En tu equipo:** `npm run dist` compila la interfaz (exportación estática de Next en `out/`), el proceso principal (`dist-electron/`) y genera el instalador del sistema en el que estás en `release/`:
  - Windows: instalador NSIS (`ForMax Setup x.y.z.exe`), con opción de elegir carpeta.
  - macOS: `ForMax-x.y.z.dmg`.
  - Linux: `ForMax-x.y.z.AppImage`.
- **En GitHub:** al subir una etiqueta de versión, el flujo `.github/workflows/release.yml` genera los tres instaladores, los adjunta a un **borrador** de release y los sube al CDN (ver «CDN» más abajo):

  ```bash
  npm version 0.2.0            # actualiza package.json y crea la etiqueta v0.2.0
  git push && git push --tags
  ```

La configuración de electron-builder está en `package.json` → `build` (icono, carpeta `resources/` copiada junto a la app, categorías).

## Changelog y versión

Antes de etiquetar: `node scripts/changelog.mjs 0.2.0` añade al principio de `CHANGELOG.md` la sección de esa versión con los commits `feat`, `fix`, `perf` y `refactor` desde la última etiqueta `v*` (si la sección ya existe, la regenera). Después `npm version 0.2.0` y push con etiquetas.

## Actualizaciones

- La app lee `https://cdn.formax3d.app/app/latest.json` (ADR 0030). «Ayuda › Buscar actualizaciones» lo consulta siempre; al iniciar, como mucho una vez cada 24 h («Ajustes › General › Buscar actualizaciones al iniciar», **activado por defecto**). Sin conexión no dice nada.
- Si hay una versión nueva, muestra las notas y descarga el instalador de la plataforma a la carpeta Descargas (se puede cancelar y continuar) y solo lo ofrece cuando su SHA-256 coincide. Si no hay instalador para la plataforma, abre la página de descarga.
- Si la versión instalada es menor que `minSupportedVersion` (`cdn/app.json`), el aviso es obligatorio: el diálogo no se puede cerrar.
- **En desarrollo** (`npm run dev`) no se busca al iniciar y el aviso nunca es obligatorio; «Ayuda › Buscar actualizaciones» sigue funcionando. Para probar el comportamiento real en desarrollo, arranca con la variable de entorno `FORMAX_UPDATES_DEV=1`.
- Pendiente: instalar la actualización sin salir de la app (`electron-updater`), cuando los instaladores estén firmados. No cambia `latest.json`: usa los `latest*.yml` que ya genera `electron-builder`.

## CDN (Cloudflare R2)

Las direcciones están en `shared/cdn/config.ts`. En el CDN solo cambian dos archivos (`app/latest.json` y `models/manifest.json`); todo lo demás se publica una vez y no se toca.

**Configuración en GitHub** (una vez): variables `R2_BUCKET` y `R2_ENDPOINT` (`https://<cuenta>.r2.cloudflarestorage.com`), secretos `R2_ACCESS_KEY_ID` y `R2_SECRET_ACCESS_KEY` (un token de R2 con permiso de escritura en el bucket) y un entorno llamado `cdn` (con revisores obligatorios si quieres aprobar cada publicación). Sin `R2_BUCKET`, el flujo de release no sube nada al CDN.

**Publicar una versión de la app:**

1. `node scripts/changelog.mjs 1.1.0`, `npm version 1.1.0`, `git push && git push --tags`.
2. `release.yml` genera los instaladores, calcula su tamaño y SHA-256 (`scripts/cdn/build-latest.mjs`) y sube `app/1.1.0/` con su `latest.json` candidato (las notas salen de la sección de esa versión en `CHANGELOG.md`). Todavía no la ve nadie.
3. Prueba los instaladores. Cuando estén bien: *Actions › Publish to CDN › Run workflow* con la versión `1.1.0`. Copia `app/1.1.0/latest.json` a `app/latest.json` y las apps instaladas empiezan a avisar.
4. Para forzar la actualización de versiones antiguas, sube `minSupportedVersion` en `cdn/app.json` **antes** de etiquetar.

**Publicar o actualizar pesos de un modelo** (se hace en un equipo que tenga el modelo instalado: los pesos son varios GB y no están en git):

1. Edita `cdn/models.config.json`: carpetas de pesos que se alojan, `version` (súbela siempre que cambien los archivos), `required` y `minAppVersion`. Solo carpetas permitidas por `docs/legal/licensing.md` (sección 6).
2. Con la AWS CLI instalada y `R2_BUCKET`, `R2_ENDPOINT`, `AWS_ACCESS_KEY_ID` y `AWS_SECRET_ACCESS_KEY` en el entorno:

   ```bash
   node scripts/cdn/build-manifest.mjs --weights "%APPDATA%/ForMax/ai/weights" --upload
   ```

   Calcula el SHA-256 de cada archivo, sube los que falten a `models/<id>/<versión>/…` y escribe `cdn/models/manifest.json`. Se niega a reemplazar un archivo ya publicado con otro contenido.
3. Confirma `cdn/models/manifest.json` y súbelo a `main`: `cdn-publish.yml` comprueba que cada archivo está en el CDN con su tamaño y publica `models/manifest.json`.

## Firma de código (pendiente)

Los instaladores salen **sin firmar**: Windows SmartScreen y macOS Gatekeeper mostrarán un aviso al instalarlos. Para distribuir comercialmente:

- Windows: certificado de firma de código (OV/EV) en `CSC_LINK` / `CSC_KEY_PASSWORD` como secretos del repositorio.
- macOS: cuenta de Apple Developer, certificado «Developer ID Application» y notarización (`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`).

Con esos secretos, basta quitar `CSC_IDENTITY_AUTO_DISCOVERY: 'false'` del flujo de release.
