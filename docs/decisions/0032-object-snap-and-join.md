# 0032 — Ajuste a vértice, arista o cara y unir mallas

- **Estado:** implementada (2026-12-07). Probado en la app (ajuste a cara y unir, con deshacer)
- **Fecha:** 2026-12-07

## Contexto
El usuario quiere colocar un modelo pegado a otro («por borde, vértice…») y, opcionalmente, unirlos en una sola malla. Solo existía el ajuste por incrementos de la cuadrícula.

## Decisión
- **Ajustar a** (Modelado › Pivote y ajuste): incrementos, vértice, arista o cara, junto al interruptor «Ajuste» y con un botón de imán en la barra del visor. Solo actúa al **mover un único objeto** con el gizmo (no en modo edición ni con varios seleccionados).
- **Cómo se pega** (`src/engine/viewport/object-snap.ts`): un rayo desde el puntero busca otro objeto. Vértice: la esquina más cercana del triángulo tocado; arista: el punto más cercano de sus aristas. El vértice del objeto arrastrado más cercano a ese punto se coloca encima. Cara: el punto más bajo del objeto según la normal de la cara va al punto tocado, así el objeto se apoya en la superficie. Se prueban como mucho 20 000 vértices del objeto arrastrado.
- **Unir mallas** (Modelado › Booleanas › Unir, Ctrl+Mayús+J; Ctrl+J ya alterna el panel inferior): las mallas seleccionadas pasan a la activa, en su espacio local y con su material; los modificadores se aplican antes. Con «Distancia de soldadura al unir» > 0 se fusionan los vértices de objetos distintos que se tocan; los de un mismo objeto nunca, para no cerrar sus costuras UV. Un paso de deshacer. Geometría pura en `src/geometry/mesh/join.ts`, comando `joinMeshNodes`.

## Limitaciones conocidas
- Las aristas incluyen la diagonal interna de los quads (se puede pegar a ella).
- Unir conserva un solo material (el del objeto activo); las mallas con esqueleto no se unen.
- Sin alineación de rotación con la cara (el objeto no gira al apoyarse).
