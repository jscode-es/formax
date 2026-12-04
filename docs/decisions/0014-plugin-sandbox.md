# 0014 — Plugins aislados en Web Workers

- **Estado:** aceptada
- **Fecha:** 2026-12-04

## Contexto
B17.1 pide una API de plugins. Un plugin es código de terceros: no debe poder leer archivos, usar la red, tocar Electron ni bloquear la interfaz, y sus cambios en la escena deben poder deshacerse. No queremos dependencias nuevas.

## Decisión
- Un plugin es una carpeta con `plugin.json` (validado con Zod, `shared/types/plugin.ts`) y un script. Se buscan en `resources/plugins` (incluidos) y en `userData/plugins` (del usuario).
- El proceso principal solo **lee** las carpetas (manifiesto válido, script dentro de la carpeta, máx. 2 MB); nunca ejecuta el código.
- El renderer ejecuta cada plugin en **su propio Web Worker** creado desde un Blob: código de arranque (`src/plugins/protocol.ts`) + script. El arranque quita `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource` e `importScripts`. Un worker no tiene DOM, ni `window.formax`, ni Node.
- El plugin solo ve el objeto `formax` (comandos, escena, avisos). Cada llamada es un mensaje que el host (`src/plugins/host.ts`) comprueba contra los **permisos declarados** (`scene:read`, `scene:write`) y valida (mallas: tipos, valores finitos, índices en rango, tamaño).
- Solo se registran los comandos que declara el manifiesto; aparecen en la paleta como `plugin.<id>.<comando>`. Cada ejecución es **un paso de deshacer** (grupo del historial). Si tarda más de 60 s, el plugin se detiene.
- Ajustes › Plugins: interruptor general, uno por plugin, abrir carpeta y recargar.

## Consecuencias
- Sin dependencias ni servicios externos; un plugin que falla o se cuelga no tumba la app.
- La API v1 es pequeña (selección, leer/reemplazar/añadir malla, avisos). Crecerá por permisos nuevos, no abriendo acceso general.
- Las mallas viajan por copia (structured clone): bien hasta millones de vértices, pero no es memoria compartida.
- Pendiente: mover herramientas internas a plugins incluidos, firma/verificación de plugins y el marketplace (`plugins.formax3d.app`, ADR 0013).
