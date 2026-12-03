# 0007 — Sesión de escultura mutable fuera del documento

- **Estado:** aceptada
- **Fecha:** 2026-12-03
- **Origen:** [evaluación de escultura](../specs/sculpting-evaluation.md)

## Contexto
El documento es inmutable y el historial guarda instantáneas: cada pincelada que sustituyera la malla copiaría decenas de MB con mallas de 1 M triángulos. React no puede contener millones de vértices.

## Decisión
- En modo escultura la malla vive en una `SculptSession` (`src/geometry/sculpt`, TS puro): typed arrays modificados in situ, adyacencia CSR y conjunto de elementos sucios.
- Las consultas de vértices bajo el pincel usan una **rejilla con hash espacial multinivel** propia (la PoC mostró que el `refit` completo del BVH cuesta 38 ms con 1 M de triángulos, y `src/geometry` no puede importar Three). El BVH de `three-mesh-bvh` queda para el raycast del cursor en el motor, con *refit* diferido. *(Actualizado tras la F0: [resultados](../specs/sculpting-poc-results.md).)*
- El visor actualiza solo los rangos sucios (`addUpdateRange`) de una geometría propia de la sesión, sin pasar por `SceneSync`.
- El documento recibe el resultado como **un comando** (`replaceNodeMesh`) al salir del modo, al guardar o cada N trazos.
- React solo guarda estado ligero (pincel, radio, simetría) en un store.

## Consecuencias
- Pinceladas sin copias ni re-render de React.
- Hay que consolidar antes de guardar, exportar, ejecutar herramientas de agente o cambiar de objeto.
- Cambios topológicos (remallado) reconstruyen la sesión.
