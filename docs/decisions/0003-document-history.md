# 0003 — Documento inmutable y deshacer por instantáneas

- **Estado:** aceptada
- **Fecha:** 2026-12-03

## Contexto
ForMax necesita deshacer/rehacer fiable para todas las operaciones (transformar, editar mallas, materiales…), agrupar pasos continuos (arrastrar un gizmo, un deslizador) y que el visor se actualice de forma eficiente.

## Decisión
- El documento (`Project` → `Scene`) es **inmutable con estructura compartida**: cada edición devuelve un objeto nuevo que reutiliza las partes no modificadas (las mallas, que son lo pesado, no se copian si no cambian).
- Un **comando** es una función pura `apply(scene) → scene` con metadatos (etiqueta, `mergeKey`, selección resultante).
- El **historial** guarda la versión anterior del proyecto en cada paso; deshacer = volver a esa referencia. Comandos con el mismo `mergeKey` en menos de 1 s se fusionan en un paso. Límite: 200 pasos.
- El motor (`SceneSync`) compara por referencia para actualizar solo lo que cambió.

## Consecuencias
- Deshacer es trivial y no requiere escribir la operación inversa de cada comando.
- Las operaciones de malla deben devolver `MeshData` nuevos (no mutar arrays). Para ediciones muy grandes y frecuentes (escultura) habrá que medir memoria y, si hace falta, guardar solo diferencias por bloques.
- `src/core` y `src/geometry` son TypeScript puro y se prueban con Vitest sin interfaz.
