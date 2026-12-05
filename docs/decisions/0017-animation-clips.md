# 0017 — Clips de animación

- **Estado:** aceptada
- **Fecha:** 2026-12-05

## Contexto
La animación por fotogramas clave (B12) guardaba una sola animación por escena (`Scene.animation.tracks`). Un personaje de videojuego necesita varias (reposo, andar, correr, saltar) y los motores (Unity, Unreal, Godot) las importan como acciones separadas de un mismo GLB. El botón «Nuevo clip» de Animación no hacía nada.

## Opciones
1. **Lista de clips con un índice al activo** (`clips: Clip[]`, `activeClip: id`) y que todo el código lea `clips[activo].tracks`. Obliga a tocar cada función que edita claves, la línea de tiempo, el editor de curvas, los movimientos procedurales y la captura de movimiento.
2. **El activo sigue en `tracks`; los demás esperan en `clips`.** Cambiar de clip intercambia los datos. Todo lo que ya edita fotogramas clave sigue igual.

## Decisión
Opción 2. `AnimationData` gana `clipId`, `clipName` y `clips?: StoredClip[]` (`src/core/animation/clips.ts`, puro y con tests). Los archivos anteriores siguen siendo válidos: sin `clipId` son un único clip llamado «Clip 1». Las operaciones (nuevo, cambiar, renombrar, eliminar) son comandos del documento (`animation-commands.ts`) y se deshacen. Los ids se crean fuera de `apply()`, así que rehacer da los mismos.

- Al borrar nodos, `pruneAnimation` limpia también sus pistas en los clips guardados.
- Eliminar el último clip lo vacía en lugar de quitarlo: siempre hay un clip.
- La exportación glTF/GLB escribe una animación por clip, con su nombre.
- La UI es un menú «Clip» en la barra de la línea de tiempo y el botón «Nuevo clip» de la barra lateral.

## Consecuencias
- Cero cambios en la edición de claves; los cambios de clip pasan por el historial como cualquier otra edición.
- Los clips solo guardan pistas de transformación; los marcadores y el rango de la línea de tiempo son comunes a todos.
- Un clip inactivo no se puede editar sin activarlo, como en Blender con las acciones.
