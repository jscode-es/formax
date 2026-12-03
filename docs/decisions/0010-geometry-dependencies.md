# 0010 — Dependencias de procesamiento geométrico

- **Estado:** aceptada
- **Fecha:** 2026-12-03
- **Origen:** [evaluación de escultura](../specs/sculpting-evaluation.md)

## Decisión
- **meshoptimizer** (MIT, WASM incrustado en el JS): decimación y LOD. Atribución en los créditos. *Añadida en B10.1.*
- **Manifold** (`manifold-3d`, Apache 2.0, WASM): booleanas robustas y reparación, como motor alternativo a three-bvh-csg tras su PoC. Liberar memoria con `delete()`.
- **three-mesh-bvh** (MIT, ya instalada): base espacial.
- **Retopología en quads**: QuadriFlow / Instant Meshes / AutoRemesher como binarios nativos opcionales descargados por la app (versión fija y suma de verificación), elegidos tras la PoC.
- **Descartadas:** CGAL (GPL o licencia comercial), React Three Fiber, Blender como dependencia. OpenVDB y libigl aplazadas.
- Cada dependencia se instala solo cuando su tarea lo requiera, con su justificación.

## Consecuencias
- Todo es local y compatible con distribución comercial.
- El tamaño de los WASM se mide antes de incorporarlos.
