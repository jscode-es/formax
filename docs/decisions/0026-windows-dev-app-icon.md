# 0026 — Icono de la app en Windows durante el desarrollo

- **Estado:** implementada; el registro solo no bastó (probado el 2026-12-06: la barra de tareas seguía con el logo de Electron), así que se añadió el icono dentro del ejecutable de desarrollo; falta comprobarlo tras reiniciar `npm run dev`
- **Fecha:** 2026-12-06

## Contexto
En desarrollo el proceso es `electron.exe`, cuyo icono incrustado es el logo de Electron, y no hay acceso directo en el menú Inicio con nuestro AppUserModelId. El 2026-12-05 se dio a desarrollo un id propio (`app.formax3d.desktop.dev`) y la ventana declara su icono con `setAppDetails`. Funcionó, pero un día después la barra de tareas volvía a mostrar el logo de Electron sin que el código hubiera cambiado. Windows elige el icono de un id de su caché de iconos, que reconstruye de vez en cuando, y cuando no hay acceso directo puede volver a tomar el del ejecutable.

## Decisión
- Al arrancar en desarrollo (Windows, app sin empaquetar), antes de crear la primera ventana, la app registra el id en `HKCU\Software\Classes\AppUserModelId\app.formax3d.desktop.dev` con `DisplayName` («ForMax (dev)») e `IconUri` (ruta absoluta de `resources/icons/icon.png`). Es la asociación que Windows documenta para apps sin empaquetar (la usan también las notificaciones). Se reescribe en cada arranque, así sigue al proyecto si la carpeta se mueve.
- Se ejecuta `reg.exe` con lista de argumentos (sin shell), con tiempo límite de 5 s, y nunca hace fallar el arranque: si no se puede escribir, solo se pierde la mejora y queda un aviso en la consola.
- Se mantiene `setAppDetails` y, al mostrarse la ventana, se vuelve a fijar el icono con `setIcon` para que Windows refresque el botón de la barra de tareas.
- Las rutas del icono están en un solo sitio (`electron/main/app/icon.ts`).
- La app instalada no lo necesita: el acceso directo del instalador lleva el id y el ejecutable tiene el icono incrustado, así que no se escribe nada en el registro (y el desinstalador no tiene que limpiarlo).

- **Icono dentro de `electron.exe` (añadido tras probarlo):** con solo lo anterior, Windows seguía mostrando el logo de Electron, porque cuando su caché pierde el icono del id recurre al del ejecutable. `scripts/dev-electron-icon.mjs` escribe `resources/icons/icon.ico` dentro de `node_modules/electron/dist/electron.exe` con **resedit** (JavaScript puro, la misma librería que usa electron-builder para el instalador; ya estaba en `node_modules`). Se ejecuta en `npm run dev:electron` antes de `electron .`, es idempotente (un archivo marcador junto al ejecutable guarda el hash del icono y el tamaño del exe) y nunca impide arrancar: si el exe está en uso o falla, solo avisa. Comprobado sobre una copia: el grupo de iconos queda idéntico a `icon.ico` y las secciones de código no cambian. Reinstalar Electron devuelve el original y el siguiente `npm run dev` lo vuelve a poner. La firma de Electron del ejecutable deja de ser válida, lo que no afecta al desarrollo.

## Consecuencias
- El desarrollo deja una clave pequeña en `HKCU` del usuario; se puede borrar sin efectos (se vuelve a crear al arrancar).
- Si Windows ya tenía el icono antiguo en caché, puede hacer falta cerrar la app y volver a abrirla una vez para que lo refresque.
