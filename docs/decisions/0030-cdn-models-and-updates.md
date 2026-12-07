# 0030 — Modelos y actualizaciones desde el CDN de ForMax

- **Estado:** implementada (2026-12-07). Tests en verde; sin probar contra el CDN real (aún no hay nada publicado)
- **Fecha:** 2026-12-07

## Contexto
La app descargaba los pesos de los modelos desde Hugging Face (con `snapshot_download`, sin comprobar hashes propios ni mostrar velocidad) y consultaba las actualizaciones en las releases de GitHub, sin descargar nada. El usuario quiere un punto central propio: `https://cdn.formax3d.app` (Cloudflare R2), con dos JSON que cambian (`app/latest.json` y `models/manifest.json`) y archivos que nunca cambian (cada versión en su carpeta).

## Decisión
- **Direcciones en un único archivo:** `shared/cdn/config.ts`. Solo se descargan URL `https` del host del CDN (`isCdnUrl`): un JSON manipulado no puede apuntar a otro sitio.
- **El manifiesto lista archivos; la receta sigue en la app.** Un modelo de ForMax es un entorno de Python + código + pesos, y eso no se puede describir con una lista de archivos. El `id` del manifiesto es el de la receta (`ManagedModelId`) y cada `path` es relativo a `userData/ai/weights/` con la misma disposición que ya esperan los motores («propietario/repositorio/…»). Las carpetas de pesos que sirve el CDN sustituyen a su descarga de Hugging Face; las demás **siguen viniendo de Hugging Face** (`coversFolder`). Así se puede alojar solo lo que la licencia permite (ver `docs/legal/licensing.md`, sección 6). PyTorch y los paquetes de Python siguen saliendo de sus índices oficiales.
- **Un modelo puede no tener archivos** (`files: []`): el manifiesto lo anuncia (y puede marcarlo `required`) aunque sus pesos no se puedan alojar.
- **Descargas** (`electron/main/services/download.ts`, sin dependencias de Electron para poder probarlo): a `<archivo>.part`, reanudación con `Range`, tamaño y SHA-256 antes de mover el archivo a su sitio, hasta 3 intentos (un hash incorrecto borra el `.part`; un 4xx no se reintenta), comprobación de espacio libre con margen, y cancelar conserva el `.part` (pausa).
- **Registro local** `userData/ai/registry.json` (id, versión y hash de cada archivo verificado) y copia del último manifiesto en `manifest-cache.json` para trabajar sin conexión (`electron/main/ai/runtime/model-store.ts`). Lógica pura y probada en `shared/cdn/manifest.ts` (`planModel`: qué descargar, qué conservar y qué borrar).
- **Versiones antiguas:** como los motores leen rutas fijas, no hay una carpeta por versión en disco. Al actualizar se descargan solo los archivos cuyo hash cambia y, **cuando todos los nuevos están verificados**, se borran los que la versión nueva ya no tiene.
- **Archivos que ya estaban** (descargados de Hugging Face antes del CDN): si coinciden en tamaño y hash se adoptan sin volver a descargarlos.
- **Solo los modelos `required` se descargan solos** (decisión del usuario). Al arrancar, el renderer pregunta cuáles faltan o están atrasados en este equipo (`ai-models:required`, que descarta los que el hardware no puede ejecutar y los que piden una app más nueva) y los instala como trabajos en la cola (`src/lib/ai/required-models.ts`). Una primera instalación de un modelo con restricciones de licencia sigue pidiendo la aceptación; una actualización no. Mientras falta, la función que lo necesita responde «instálalo primero», como con cualquier modelo que falte, y el resto de la app funciona.
- **Archivos nuevos de un modelo ya instalado:** no lo bloquean. `ModelStatus.update` lo indica y el gestor ofrece «Actualizar» (solo descarga archivos, no rehace el entorno).
- **Actualizaciones de la app:** `electron/main/services/update-check.ts` lee `latest.json`. Al iniciar, como mucho una vez cada 24 h (la última respuesta se guarda en `userData/update-check.json` y se reutiliza, así un aviso obligatorio no desaparece); desde el menú Ayuda, siempre. Por debajo de `minSupportedVersion` el diálogo se abre solo y no se puede cerrar. El instalador se descarga a la carpeta Descargas solo cuando el usuario lo pide, con el mismo gestor de descargas, y solo se ofrece abrirlo con el SHA-256 correcto. «Buscar actualizaciones al iniciar» pasa a estar **activado por defecto** (decisión del usuario).
- **Sin conexión** nada de esto muestra errores: se usa lo instalado y el último manifiesto conocido.
- **CI/CD:** `release.yml` calcula tamaños y SHA-256 de los instaladores y sube `app/<versión>/` con su `latest.json` candidato; `cdn-publish.yml` lo anuncia copiándolo a `app/latest.json` (paso manual, entorno `cdn`). El manifiesto de modelos se genera con `scripts/cdn/build-manifest.mjs` donde están los pesos (son varios GB y no caben en un runner), se confirma en `cdn/models/manifest.json` y el flujo comprueba que cada archivo está en el CDN antes de publicarlo.

## Opciones descartadas
- **Describir el modelo entero en el manifiesto** (entorno, paquetes, compilaciones): convertiría un JSON remoto en algo que ejecuta código en el equipo del usuario.
- **Una carpeta por versión en disco:** obligaría a cambiar las rutas de todos los motores y duplicaría GB durante la actualización sin aportar nada a que el modelo se pueda seguir usando.
- **`electron-updater` ahora:** exige firmar los instaladores (en macOS es imprescindible) y aún no hay certificados. Cuando los haya, no hace falta cambiar `latest.json`: `electron-updater` usa sus propios `latest.yml`, `latest-mac.yml` y `latest-linux.yml`, que `electron-builder` ya genera y que se publicarían junto a los instaladores (`publish: { provider: 'generic', url: 'https://cdn.formax3d.app/app' }`). `latest.json` seguiría mandando en `minSupportedVersion` y las notas.

## Consecuencias
- Alojar pesos en el CDN es **distribuirlos**: solo se alojan los que su licencia lo permite. Hunyuan3D-2 no se aloja (su licencia limita la distribución a un territorio que excluye la UE, el Reino Unido y Corea del Sur).
- El código de los modelos sigue bajándose de la rama `main` de GitHub: fijar su commit sigue pendiente (B6.5.3).
- Linux: los datos siguen en `userData` (`~/.config/ForMax`), como el resto de la app, no en `~/.local/share`.
- El instalador descargado no está firmado todavía: Windows y macOS mostrarán su aviso al abrirlo.
