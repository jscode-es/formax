# 0042 — Endurecimiento de la app: CSP, permisos y fuses de Electron

- **Estado:** implementada (2026-12-08). Tiene tests la política; falta comprobar en la app que la CSP no bloquea nada (consola en desarrollo) y probar los fuses con `npm run dist`
- **Fecha:** 2026-12-08

## Contexto
El propietario preguntó cómo protege ForMax el código (ingeniería inversa, ofuscación). Por ahora será gratuita, pero podría ser de pago.

Ya había:
- Ventana con `contextIsolation`, `sandbox` y sin `nodeIntegration`, con un puente de IPC validado con zod.
- Acceso a disco solo a lo que el usuario elige o a la carpeta de datos.
- Navegación y ventanas nuevas bloqueadas, y claves cifradas con el llavero del sistema.
- Plugins en workers sin red y con firma (ADR 0014, 0018).

Faltaban la CSP, el control de permisos del navegador y los fuses de Electron.

## Decisión
- **Content Security Policy** (`electron/main/security/policy.ts`, con tests):
  - En la app empaquetada se pone como cabecera de las páginas `app://`; en desarrollo, en la respuesta del servidor de Next, con lo que este necesita (eval, su origen HTTP y WebSocket). Así los fallos de la política salen ya en desarrollo.
  - El código solo viene de la propia app. `connect-src` no admite ningún origen remoto: la página no puede enviar datos a ningún sitio salvo por el proceso principal. Esto también cubre los workers de los plugins, que heredan la política.
  - Se permiten scripts y estilos en línea (los escribe la exportación estática de Next), WebAssembly (booleanas, Draco) y workers y medios desde `blob:`.
- **Permisos del navegador:** solo portapapeles, notificaciones, pantalla completa y bloqueo del puntero. Cámara, micrófono, ubicación, USB, serie, MIDI y el resto se rechazan sin preguntar.
- **Enlaces externos:** solo `https:`, `http:` y `mailto:` se abren en el navegador del sistema; nunca `file:`, `javascript:` ni esquemas propios de otras apps.
- **Sin `<webview>`:** se impide adjuntar cualquiera.
- **Fuses de Electron** (`build.electronFuses`, se aplican al empaquetar):
  - Se desactivan `NODE_OPTIONS` y los argumentos `--inspect`.
  - Se activan la integridad del `.asar` incrustada, la carga solo desde el `.asar` y el cifrado de cookies. Se quitan los privilegios extra de `file://`.
  - **`runAsNode` se queda activado** porque el puente MCP de los agentes externos (B6.6) ejecuta `ForMax.exe` con `ELECTRON_RUN_AS_NODE`. Pendiente: que el puente arranque como modo propio de la app (`--mcp-bridge`) y desactivar este fuse.

## Ofuscación e ingeniería inversa
- En Electron el código siempre se puede extraer del `.asar`. Ofuscar (javascript-obfuscator) o compilar a bytecode (bytenode) solo lo encarece. Además, ralentiza la app y complica los informes de Sentry. No se hace mientras la app sea gratuita.
- La protección real es no guardar secretos en el cliente: licencias, pagos y claves propias se validan en un servidor.
- **Licencia:** el repositorio es MIT, que permite copiar, modificar y vender ForMax. Si va a ser de pago, conviene cambiarla antes de publicar más versiones, porque las ya publicadas con MIT no se pueden retirar. Decisión del propietario.
- **Si pasa a ser de pago:**
  1. Cambiar la licencia (propietaria o de código visible).
  2. Firma de código e instalador firmado (B18.2).
  3. Minificar el código empaquetado.
  4. Ofuscar o compilar a bytecode solo los módulos sensibles (licencias).
  5. Licencias validadas en formax3d.app, con comprobación periódica y uso sin conexión limitado.
