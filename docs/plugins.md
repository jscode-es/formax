# Plugins de ForMax

Un plugin es una carpeta con dos archivos dentro de la carpeta de plugins (Ajustes › Plugins › Abrir carpeta). Después de copiarla, pulsa **Recargar**.

```
mi-plugin/
  plugin.json
  main.js
```

## plugin.json

```json
{
  "id": "yo.mi-plugin",
  "name": { "es": "Mi plugin", "en": "My plugin" },
  "version": "1.0.0",
  "description": "Qué hace",
  "author": "Tu nombre",
  "main": "main.js",
  "permissions": ["scene:read", "scene:write"],
  "contributes": { "commands": [{ "id": "hola", "title": "Saludar" }] }
}
```

- `id`: minúsculas, números, `.`, `_` o `-`; único.
- `name`, `description` y `title`: un texto o uno por idioma.
- `permissions`: `scene:read` (selección y leer mallas) y `scene:write` (reemplazar o añadir mallas). Sin permiso, la llamada falla.
- Solo se pueden registrar los comandos listados en `contributes.commands`. Aparecen en la paleta de comandos (Ctrl+Shift+P).

## API (`formax`)

| Llamada | Permiso | Devuelve |
| --- | --- | --- |
| `formax.commands.register(id, async () => {})` | — | — |
| `formax.scene.selection()` | `scene:read` | ids de los nodos seleccionados |
| `formax.scene.getMesh(nodeId)` | `scene:read` | `{ positions, indices, normals?, uvs?, colors? }` (`Float32Array`/`Uint32Array`, espacio local) o `null` |
| `formax.scene.replaceMesh(nodeId, mesh)` | `scene:write` | `true` si se aplicó |
| `formax.scene.addMesh(nombre, mesh)` | `scene:write` | id del nodo nuevo |
| `formax.ui.toast(texto, 'info' \| 'success' \| 'error')` | — | — |

Todo es asíncrono. Lo que hace un comando en la escena es **un solo paso de deshacer**.

Atributos opcionales al reemplazar (`normals` 3 por vértice, `uvs` 2, `colors` 3; números finitos o se rechaza la malla):
- Si el plugin los envía, se usan tal cual.
- Si no los envía y el número de vértices no cambia, se **conservan** los UV, colores y costuras del original; si además los índices son idénticos, también los grupos y los quads.
- Las normales que falten se recalculan.

## Herramientas del núcleo como plugins

Las funciones del núcleo se escriben como plugins integrados cuando la API basta (principio 6). Ejemplo: `resources/plugins/formax.shading/` (sombreado suave y plano). Los comandos de la app (`modeling.smoothNormals`, `modeling.flatNormals`) llaman al plugin si está activo y, si no, a la implementación interna en un worker: desactivar un plugin integrado nunca deja una herramienta sin funcionar. Lo pesado (remallado, booleanas, IA) sigue en `electron/workers`.

## Límites
- El plugin corre en un worker aislado: sin red, sin archivos, sin acceso a la interfaz.
- Si un comando tarda más de 60 s, el plugin se detiene (se reactiva con Recargar).
- Ejemplo completo: `resources/plugins/formax.mesh-tools/`.

## Firma (ADR 0018)

Un plugin del usuario puede llevar `plugin.sig` junto a `plugin.json`. La firma (Ed25519) cubre el id, la versión y el contenido exacto de `plugin.json` y del script: si se cambia un solo byte, ForMax **no carga** el plugin y lo explica en Ajustes › Plugins.

```bash
node scripts/sign-plugin.mjs keygen acme                       # acme.private.pem (secreta) y acme.public.pem
node scripts/sign-plugin.mjs sign ruta/al/plugin acme.private.pem acme
```

Para confiar en un autor, añade su clave pública a `userData/plugins/trusted-keys.json`:

```json
{ "acme": "-----BEGIN PUBLIC KEY-----\n...\n-----END PUBLIC KEY-----\n" }
```

Ajustes › Plugins muestra el estado de cada plugin del usuario: «firmado por …», «firmado por … (clave no reconocida)» o «sin firmar». Los plugins incluidos con la app no necesitan firma: van dentro de la app, que se firma entera.

## Catálogo de plugins

En **Ajustes › Plugins › Catálogo de plugins**, «Ver catálogo» lista los plugins publicados en [jscode-es/formax-plugins](https://github.com/jscode-es/formax-plugins). Desde ahí se instalan, actualizan o desinstalan sin copiar carpetas (ADR 0021).

- Antes de instalar se muestran los permisos que pide el plugin y si viene firmado.
- La app descarga los archivos solo de `raw.githubusercontent.com` y comprueba su tamaño y su SHA-256. Después comprueba que el manifiesto coincide con el catálogo (id, versión y permisos) y valida la firma, si la hay.
- El catálogo solo se consulta cuando lo abres. Sin conexión, los plugins instalados siguen funcionando.
- Para publicar un plugin, sigue el README del repositorio del catálogo. En resumen: carpeta `plugins/<id>/`, `node scripts/build-catalog.mjs` y commit.
