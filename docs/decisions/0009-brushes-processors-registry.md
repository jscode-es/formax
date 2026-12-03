# 0009 — Pinceles y procesadores geométricos registrables

- **Estado:** aceptada
- **Fecha:** 2026-12-03
- **Origen:** [evaluación de escultura](../specs/sculpting-evaluation.md)

## Decisión
- Contratos puros: `Brush` (`beginStroke?`, `apply(ctx, dab, params)` → atributos sucios) y `MeshProcessor` (decimar, remallar, reparar, quads, baking: async, cancelable, con progreso).
- Registro por id; los pinceles y procesadores internos usan la misma API que usarán los plugins (B17).
- Cada procesador puede tener varias implementaciones (TS, WASM, binario nativo) elegidas por compatibilidad de hardware.

## Consecuencias
- Terceros pueden añadir pinceles y motores sin tocar el núcleo.
- Los mismos procesadores se exponen como herramientas MCP para los agentes.
