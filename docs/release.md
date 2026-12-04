# Publicar una versión (B18.2)

## Instaladores

- **En tu equipo:** `npm run dist` compila la interfaz (exportación estática de Next en `out/`), el proceso principal (`dist-electron/`) y genera el instalador del sistema en el que estás en `release/`:
  - Windows: instalador NSIS (`ForMax Setup x.y.z.exe`), con opción de elegir carpeta.
  - macOS: `ForMax-x.y.z.dmg`.
  - Linux: `ForMax-x.y.z.AppImage`.
- **En GitHub:** al subir una etiqueta de versión, el flujo `.github/workflows/release.yml` genera los tres instaladores y los adjunta a un **borrador** de release para revisarlo y publicarlo a mano:

  ```bash
  npm version 0.2.0            # actualiza package.json y crea la etiqueta v0.2.0
  git push && git push --tags
  ```

La configuración de electron-builder está en `package.json` → `build` (icono, carpeta `resources/` copiada junto a la app, categorías).

## Actualizaciones

- «Ayuda › Buscar actualizaciones» consulta la última release publicada en GitHub y, si es más nueva, ofrece abrir su página de descarga. No descarga ni instala nada por su cuenta.
- «Ajustes › General › Buscar actualizaciones al iniciar» está **desactivado por defecto**: ForMax nunca se conecta a internet sin que el usuario lo pida.
- Pendiente: actualización automática dentro de la app (descargar e instalar). Necesitaría `electron-updater` (MIT) y firmar los instaladores; se decidirá junto con la firma.

## Firma de código (pendiente)

Los instaladores salen **sin firmar**: Windows SmartScreen y macOS Gatekeeper mostrarán un aviso al instalarlos. Para distribuir comercialmente:

- Windows: certificado de firma de código (OV/EV) en `CSC_LINK` / `CSC_KEY_PASSWORD` como secretos del repositorio.
- macOS: cuenta de Apple Developer, certificado «Developer ID Application» y notarización (`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`).

Con esos secretos, basta quitar `CSC_IDENTITY_AUTO_DISCOVERY: 'false'` del flujo de release.
