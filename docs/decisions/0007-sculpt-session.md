# 0007 — Sesión de escultura mutable fuera del documento

- **Estado:** aceptada
- **Fecha:** 2026-12-03
- **Origen:** [evaluación de escultura](../specs/sculpting-evaluation.md)

## Contexto
El documento es inmutable y el historial guarda instantáneas: cada pincelada que sustituyera la malla copiaría decenas de MB con mallas de 1 M triángulos. React no puede contener millones de vértices.

## Decisión
- En modo escultura la malla vive en una `SculptSession` (`src/geometry/sculpt`, TS puro): typed arrays modificados in situ, adyacencia CSR, BVH de `three-mesh-bvh` con *refit* parcial y conjunto de elementos sucios.
- El visor actualiza solo los rangos sucios (`addUpdateRange`) de una geometría propia de la sesión, sin pasar por `SceneSync`.
- El documento recibe el resultado como **un comando** (`replaceNodeMesh`) al salir del modo, al guardar o cada N trazos.
- React solo guarda estado ligero (pincel, radio, simetría) en un store.

## Consecuencias
- Pinceladas sin copias ni re-render de React.
- Hay que consolidar antes de guardar, exportar, ejecutar herramientas de agente o cambiar de objeto.
- Cambios topológicos (remallado) reconstruyen la sesión.
