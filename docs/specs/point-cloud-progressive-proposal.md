# B6.5 — Auditoría y propuesta técnica: nube de puntos y visualización progresiva

- **Estado:** propuesta (fases 1–3 de [la especificación](point-cloud-progressive.md)). Pendiente de aprobación; no hay código.
- **Fecha:** 2026-12-08

## 1. Auditoría: qué hay ya

La mayor parte de la especificación ya está construida y probada en la app.

| Pieza | Dónde | Estado |
|---|---|---|
| Contrato de eventos tipado y validado (Zod) entre el motor y la app: `stage` con progreso real o `null`, y `points` con `source: voxels \| gaussians \| surface` y posiciones en binario (base64 → `Float32Array`) | `shared/ai/engine-protocol.ts`, `resources/ai-engines/formax_protocol.py` | Hecho |
| Controlador independiente del proveedor. Observa sin bloquear la generación: si falla, el trabajo sigue | `src/lib/ai/preview-controller.ts`, `src/lib/ai/generate.ts` | Hecho |
| Visor de partículas en GPU con un solo `THREE.Points` y `ShaderMaterial` (morph con desfase por punto, tamaño según la distancia, fundido) y un límite de 200 000 puntos | `src/engine/viewport/generation-preview.ts` | Hecho |
| Representación honesta: `visual` (partículas decorativas, que solo avanzan con el progreso real) o `geometry` (datos reales, o muestras de la malla final con `MeshSurfaceSampler` para la transición a sólido) | Ídem | Hecho (estrategia D, híbrida) |
| Puntos reales de **TRELLIS** (vóxeles 64³ y después gaussianas con color) y de **TripoSG** (superficie estimada en 8 momentos de la difusión, en una rejilla de 64³) | `trellis_engine.py`, `triposg_engine.py` | Hecho |
| Colocación de los puntos donde caerá el modelo | `src/core/ai/preview-place.ts` | Hecho |
| Modos de visualización: puntos, alámbrico, sólido, normales, UV, textura, iluminado y rayos X (Alt+Z) | `src/engine/scene/shading.ts`, `viewport-store` | Hecho |
| Nubes de puntos en el documento (importar, reconstruir superficie) y comparación original/optimizada | `src/geometry/points/*`, Retopología › Comparar | Hecho |
| Nube de proveedores en la nube (sin datos intermedios): mensaje de «generando en la nube» con su porcentaje, sin inventar fases | `generate.ts` | Hecho |

**Lo que falta:**
1. **Hunyuan3D-2 (ForMax Shape Medium), el generador por defecto desde el 2026-12-07 (ADR 0025), no envía geometría.** Solo informa del progreso de la difusión, así que el usuario ve partículas decorativas hasta el final. Es el hueco que más se nota.
2. La verificación B6.5.4 (fluidez, consumo de CPU, GPU, RAM y VRAM, liberación de recursos) nunca se ha medido de forma sistemática.

## 2. Propuesta

### 2.1 Forma estimada durante la difusión de Hunyuan3D-2 (geometría real)
Es la misma técnica que ya usa TripoSG:
- En algunos pasos (unos 8 por generación) se estima el latente final: `x0 = latente + σ_siguiente · velocidad`. El callback de Hunyuan da el latente pero no la velocidad. Para obtenerla se envuelve `scheduler.step` (se guarda la salida del modelo en ese paso), sin tocar el pipeline.
- Ese `x0` se decodifica con el VAE (`vae(latents)` y después `geo_decoder` sobre una rejilla de 64³ ≈ 262 000 consultas). Se toman las celdas de superficie y se envían como `job.points("surface", …, resolution=64)`.
- No hace falta nada en la app: el contrato, el controlador y el visor ya aceptan `surface`.

**Coste previsto:** unas 8 decodificaciones a 64³. En TripoSG, cada una tarda una fracción de segundo en una GPU doméstica. Con 30 pasos supondría un 3–8 % más de tiempo total. La VRAM extra es la de una decodificación pequeña, que se libera enseguida.

**Protecciones:**
- Se omite si queda poca VRAM libre (`torch.cuda.mem_get_info`), con un umbral configurable en la receta.
- Se omite si el callback o el scheduler no tienen la forma esperada: en ese caso se registra en el log y se queda el modo `visual`.
- Cualquier excepción dentro de la vista previa se registra y nunca interrumpe la generación.

### 2.2 Verificación B6.5.4 (en tu equipo, con la RTX 5070)
- **Fluidez:** medir los FPS del visor durante una generación con Hunyuan, TRELLIS y TripoSG. Usar el monitor del sistema que ya existe en Ajustes › Rendimiento.
- **Recursos:** comparar VRAM y RAM antes, durante y después. Comprobar que al terminar o cancelar se liberan los buffers (`dispose` del `BufferGeometry` y del material) y que el número de geometrías de `renderer.info` vuelve al valor inicial.
- **Cancelación y errores:** cancelar a mitad de la difusión y forzar un error del motor. La nube debe desaparecer y el visor quedar como estaba.

### 2.3 Alternativas descartadas
- **React Three Fiber / Drei:** el visor es Three.js puro dentro de `ViewportEngine` (ADR del motor). Añadir R3F supondría un segundo motor gráfico.
- **WebGPU/TSL:** la app usa WebGL 2. Las partículas ya se animan en la GPU y 200 000 puntos no lo necesitan.
- **Open3D/Trimesh en la app:** la reconstrucción y el muestreo ya existen en TS (`reconstruct.ts`, `MeshSurfaceSampler`). En Python solo se usa lo que ya traen los motores.
- **Más pasos o resolución en la vista previa:** compiten por la GPU con la generación (punto 9 de la especificación). 64³ y unos 8 momentos bastan para ver la silueta.

### 2.4 Archivos
- **Modificar:**
  - `resources/ai-engines/hunyuan_engine.py`: envoltorio del scheduler, `send_preview_shape` y constantes de la vista previa.
  - `electron/main/ai/runtime/models.ts`: indicar en la receta de Hunyuan que transmite geometría (`streamsGeometry`), para que la app pase a modo `geometry` en cuanto lleguen los puntos.
- **Documentación:** ADR 0039 y `docs/progress.md`.
- **Sin dependencias nuevas.**

### 2.5 Riesgos
- La versión fijada de `hy3dgen` podría no exponer `scheduler.step` con la firma esperada. Mitigación: comprobarlo al arrancar el motor y, si no encaja, quedarse en modo `visual` (ya es el comportamiento actual).
- Una superficie estimada al principio es solo una mancha. Se aplica el mismo filtro que en TripoSG: no se envía nada con menos de 32 celdas de superficie ni cuando la mancha llena la caja.

### 2.6 Criterios de aceptación
1. Con Hunyuan3D-2, la silueta real del objeto aparece en el visor antes del 50 % de la difusión y se va definiendo hasta el final.
2. El tiempo de generación sube como mucho un 10 % y no hay errores de falta de memoria con 12 GB de VRAM.
3. Cancelar o fallar deja el visor limpio, y la memoria de geometrías vuelve al valor inicial.
4. Sin cambios en el aspecto ni en el comportamiento con TRELLIS, TripoSG ni los proveedores en la nube.

## 3. Validación (fase 3)
La propuesta encaja con la arquitectura actual:
- Motor propio con protocolo JSON por stdio (ADR 0004).
- Visor sin React (`ViewportEngine`).
- Funciona en cualquier equipo (ADR 0005): la vista previa se desactiva sola si falta VRAM.
- Progreso real, sin inventar fases.

No hay conflictos que resolver.
