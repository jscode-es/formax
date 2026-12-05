# Resultados de la F0 de escultura (PoC 1, 2, 4, 5 y 8 — parte CPU)

> 2026-12-03 · Plan: [sculpting-evaluation.md](sculpting-evaluation.md) §11 · ADR 0007–0011.
> **Equipo de medida:** VM Linux de la app de escritorio en el equipo del usuario, **2 núcleos y 4 GB de RAM**, Node 22 (V8, el mismo motor que el renderer de Electron). Es un entorno modesto: en el equipo completo los tiempos deberían ser iguales o mejores [hipótesis, falta medir].
> **Parte GPU medida el 2026-12-05** en el equipo del usuario (Windows, WebGL 2), con el contador del visor: ver *Medición en el visor*.

## Qué se ha construido (reutilizable para S1–S3)

`src/geometry/sculpt/` (TS puro, sin Three ni React):
- `sculpt-mesh.ts`: malla soldada (las costuras UV no se rompen al esculpir), adyacencia CSR vértice→triángulos y vértice→vecinos, normales parciales y vuelta al layout original.
- `spatial-grid.ts`: rejilla con *hash* espacial de 3 niveles y actualización O(1) por vértice.
- `brush.ts`: contrato `Brush` (desplazamientos puros), caída, pinceles Draw, Inflate y Smooth (Jacobi).
- `undo.ts`: deshacer por diferencias con presupuesto en bytes.
- `session.ts`: `SculptSession` — dabs con simetría (los espejos leen el mismo estado y se aplican juntos), deshacer y rehacer, consolidación.
- Tests: `tests/unit/geometry/sculpt.test.ts` (8). Bancos: `scripts/bench/sculpt-bench.mts` y `decimate-uv.mts`.

## Resultados

Malla: esfera UV con topología simétrica. Trazo = 60 dabs con simetría X activa. Pincel «pequeño» = radio del 10 % del objeto; «grande» = 30 %. Tiempos por dab, en ms (media / p95).

| Triángulos | Construcción | Memoria sesión* | Draw pequeño | Smooth pequeño | Draw grande | Smooth grande | Undo/trazo | Undo | Simetría (error máx.) |
|---|---|---|---|---|---|---|---|---|---|
| 100 k | 75 ms | 5 MB | 0,40 / 1,1 (169 v) | 0,21 / 0,5 | 0,50 / 0,9 (1,4 k v) | 0,93 / 1,7 | 0,03 MB | 2 ms | 3,7e-16 |
| 500 k | 0,20 s | 27 MB | 0,99 / 2,5 (848 v) | 0,80 / 1,5 | 2,3 / 3,2 (7,2 k v) | 1,8 / 2,6 | 0,15 MB | 7 ms | 3,7e-16 |
| 1 M | 0,36 s | 53 MB | 1,2 / 4,5 (1,7 k v) | 1,1 / 2,1 | 5,5 / 12,8 (14 k v) | 4,0 / 5,5 | 0,30 MB | 15 ms | 3,7e-16 |
| 5 M | 1,8 s | 267 MB | 4,8 / 9,8 (8,5 k v) | 3,1 / 6,9 | **33 / 36** (72 k v) | **25 / 30** | 1,5 MB | **67 ms** | 7,9e-6 |
| 10 M+ | no medido (la VM tiene 4 GB) | ~530 MB estimado | — | — | — | — | — | — | — |

\* Buffers de la malla y adyacencia. La rejilla de 3 niveles añade ~60 bytes por vértice (≈ 30 MB con 1 M de triángulos, ≈ 150 MB con 5 M): **reducible** a 2 niveles o a índices de 16 bits por nivel.

Otros resultados:
- **Deshacer exacto:** restauración bit a bit en todos los tamaños; sin NaN tras todos los trazos.
- **Consolidación** al layout original: 8 ms con 1 M y 34 ms con 5 M.
- **BVH (three-mesh-bvh), PoC 2:** construcción 0,42 s y *shapecast* 0,9 ms con 1 M, pero el **`refit` completo cuesta 38 ms con 1 M** (18 ms con 500 k): inviable por dab.
- **Decimación (meshoptimizer), PoC 8:** 1 M → 50 k en **1,08 s** (error relativo 2,7e-4); **con UV** (`simplifyWithAttributes`) en **1,54 s**, conservando la costura. 5 M → 50 k en 6,5 s.

## Evaluación frente a los criterios de §11

| PoC | Criterio | Resultado | Veredicto |
|---|---|---|---|
| 1 (CPU) | < 8 ms/dab con 1 M | 1,2 ms (pequeño), 5,5 ms de media y 12,8 ms en p95 (grande) | ✅ pequeño · ⚠️ grande en p95 |
| 1 (GPU/FPS) | ≥ 50 FPS con 1 M | 123–149 FPS esculpiendo 1,45 M (165 en reposo) | ✅ |
| 2 | < 2 ms por consulta con 1 M | Rejilla: incluida en el dab (consulta + actualización < 1 ms en dabs pequeños). BVH: *shapecast* 0,9 ms pero *refit* 38 ms | ✅ con la rejilla |
| 3 | Subida proporcional al área | 25–26 KB/frame con 450 k y 43–80 KB/frame con 1,45 M (pincel de 50 px: cubre más triángulos en la malla densa) | ✅ |
| 4 | Error < 1e-5 | 3,7e-16 hasta 1 M; 7,9e-6 con 5 M | ✅ |
| 5 | < 1 MB por trazo y undo < 50 ms con 1 M | 0,3 MB y 15 ms | ✅ (con 5 M: 1,5 MB y 67 ms) |
| 8 | 1 M → 50 k en < 2 s sin romper UV | 1,08 s; con UV 1,54 s | ✅ |

## Decisiones derivadas

1. **Consultas de vértices con rejilla con *hash* espacial** en `src/geometry` (la arquitectura prohíbe Three ahí). El **BVH queda solo para el raycast** del cursor en el motor, con *refit* diferido (al terminar el trazo o por nodos) o raycast contra la rejilla. Esto ajusta ADR 0007 (que hablaba de *refit* parcial por dab).
2. **Hilo del renderer suficiente hasta ~1 M** con pinceles de tamaño normal. Para 5 M o pinceles enormes hace falta optimizar antes de pensar en un worker:
   - recalcular normales **una vez por frame** en lugar de por dab (varios dabs por frame es lo habitual);
   - limitar dabs por frame con espaciado;
   - después, WASM o worker con `SharedArrayBuffer` (PoC 12) solo si sigue sin llegar.
3. **Límite por defecto según hardware (ADR 0011):** escultura fluida garantizada hasta 1 M; 1–5 M con aviso; > 5 M propone decimar o remallar.
4. **Simetría:** el residuo de 8e-6 con 5 M viene del orden de suma en la normal media (el dab y su espejo recorren los vértices en distinto orden). Si hace falta exactitud total, se calcula el agregado del dab original y se refleja para el espejo.
5. **meshoptimizer** cumple: se añadirá como dependencia real en B10.1 (ahora solo está como dependencia transitiva de `@types/three`).

## Siguiente paso

S1: capa del visor in situ (geometría propia de la sesión con `addUpdateRange`), MatCap, cursor y raycast; ahí se mide la parte GPU de las PoC 1 y 3 en el equipo real, con un contador de FPS y de tiempo por frame en el visor.

## Medición en el visor (2026-12-05)

Equipo del usuario (Windows x64, WebGL 2), app en modo desarrollo. Esfera remallada por vóxeles y, para 1,45 M, con un modificador de subdivisión aplicado. Pincel Dibujar, radio 50 px, fuerza 0,5, simetría X. Valores del contador del visor (ventana de ~1 s) durante trazos de unos 2 s; es una medición manual, no un banco automatizado.

| Triángulos | FPS en reposo | FPS esculpiendo | ms por pincelada | Subida a la GPU |
|---|---|---|---|---|
| 450 k | 165 | 155–159 | 2,7–3,6 | 25–26 KB/frame |
| 1,45 M | 165 | 123–149 | 10,7–12,1 | 43–80 KB/frame |

Comprobado también: Ctrl+Z deshace el trazo y el pincel Agarrar funciona con 1,45 M. Observado: con simetría X, agarrar justo en el plano de simetría deja una arista viva en el centro (los dos lados tiran a la vez). Limitación encontrada: el remallado por vóxeles se queda en ~400 k triángulos por el límite de 12 M de vóxeles (para mallas más densas, Escultura › Subdividir, añadido después).
