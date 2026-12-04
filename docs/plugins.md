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
| `formax.scene.getMesh(nodeId)` | `scene:read` | `{ positions: Float32Array, indices: Uint32Array }` (espacio local) o `null` |
| `formax.scene.replaceMesh(nodeId, mesh)` | `scene:write` | `true` si se aplicó |
| `formax.scene.addMesh(nombre, mesh)` | `scene:write` | id del nodo nuevo |
| `formax.ui.toast(texto, 'info' \| 'success' \| 'error')` | — | — |

Todo es asíncrono. Lo que hace un comando en la escena es **un solo paso de deshacer**. Las normales se recalculan; UV y colores no se conservan al reemplazar.

## Límites
- El plugin corre en un worker aislado: sin red, sin archivos, sin acceso a la interfaz.
- Si un comando tarda más de 60 s, el plugin se detiene (se reactiva con Recargar).
- Ejemplo completo: `resources/plugins/formax.mesh-tools/`.
