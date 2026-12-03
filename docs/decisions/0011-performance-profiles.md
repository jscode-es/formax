# 0011 — Perfiles de rendimiento por hardware

- **Estado:** aceptada
- **Fecha:** 2026-12-03
- **Origen:** [evaluación de escultura](../specs/sculpting-evaluation.md)

## Decisión
- Los límites de escultura y procesamiento (triángulos máximos, memoria del deshacer, calidad del visor durante el trazo) se derivan del perfil de hardware ya detectado (ADR 0005), con una evaluación pura similar a `shared/ai/compatibility.ts`.
- Al superar el límite: aviso y propuesta de decimar o remallar; durante el trazo se desactivan efectos caros.
- Ninguna cifra se publica sin benchmark reproducible.

## Consecuencias
- La app sigue siendo usable en equipos modestos; los equipos potentes no se limitan de más.
