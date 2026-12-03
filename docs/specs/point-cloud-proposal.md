# B6.5 — Auditoría y propuesta técnica: nube de puntos y visualización progresiva

> Estado: **propuesta pendiente de aprobación**. Especificación de origen: [point-cloud-progressive.md](point-cloud-progressive.md).
> Fecha: 2026-12-03.

## 1. Auditoría del proyecto (fase 1)

### Motor y visor
| Pieza | Situación | Reutilizable para B6.5 |
|---|---|---|
| `ViewportEngine` (`src/engine/viewport/viewport-engine.ts`) | Three.js (WebGL), cámaras perspectiva/ortográfica, `OrbitControls`, gizmo, overlay de edición, ciclo de render propio | **Sí**: cámara, controles y bucle de render. La nube de puntos es una capa más de la escena; no hace falta un segundo motor |
| `SceneSync` (`src/engine/scene/scene-sync.ts`) | Documento inmutable → objetos Three por referencia, caché de geometrías y liberación de GPU | **Sí** para el modelo final; la previsualización progresiva **no** debe entrar en el documento (no es un dato del usuario ni debe ir al historial de deshacer) |
| Modos de sombreado (`src/engine/scene/shading.ts`) | Alambre, sólido, normales, textura, luces | **Sí**: añadir un modo «nube de puntos» reutiliza el mismo mecanismo (B16.6) |
| `EditOverlay` | Dibuja `THREE.Points` y `LineSegments` superpuestos | Patrón de capa superpuesta reutilizable |
| `MeshSurfaceSampler` (three/addons) | Ya disponible con `three` | **Sí** para muestreo de superficies (estrategia B) sin dependencias nuevas |

No existe React Three Fiber ni Drei en el proyecto: el motor es imperativo y desacoplado de React por diseño (ADR 0003, reglas de arquitectura en `AGENTS.md`). **Añadirlos contradiría la arquitectura** y duplicaría el motor.

### Generación con IA
| Pieza | Situación |
|---|---|
| Proveedores | `src/ai/providers/registry.ts`: Hunyuan3D-2 mini y TRELLIS (locales, gestionados por la app); Tripo/Meshy/Rodin pendientes |
| Motores | `electron/main/ai/runtime`: la app instala Python + dependencias + pesos y arranca **los servidores originales** (`api_server.py`, `app.py`) |
| Adaptadores | `electron/main/ai/hunyuan.ts` (`/send` + sondeo de `/status`), `trellis.ts` (Gradio `/image_to_3d` + `/extract_glb`) |
| Progreso | IPC `ai:progress` con `{ jobId, progress: number \| null, stageKey }`; cola de trabajos con progreso real o indeterminado |
| Resultado | GLB → `importModel` → comando `importContent` → biblioteca |

**Limitación detectada:** los servidores originales solo devuelven el resultado final. Hoy no hay forma de obtener ni progreso por paso ni geometría intermedia.

### Capacidades reales de los modelos
| Modelo | Etapas internas | Geometría intermedia real | Progreso real |
|---|---|---|---|
| **TRELLIS** | preprocesado → condicionamiento (DINOv2) → `sample_sparse_structure` → `sample_slat` → `decode_slat` (`mesh`, `gaussian`, `radiance_field`) | **Sí**: `sample_sparse_structure` devuelve las coordenadas de los vóxeles ocupados (nube de puntos real de la forma); `decode_slat('gaussian')` da gaussianas con posición y color | Por etapas (las etapas son públicas y se pueden llamar por separado); sin callback por paso |
| **Hunyuan3D-2** | condicionamiento → bucle de eliminación de ruido (N pasos, flow matching) → decodificación VAE → marching cubes | **No** directamente: los latentes no son geometría. Se puede decodificar un latente intermedio a baja resolución, con coste de GPU | **Sí**: `callback` + `callback_steps` por paso del bucle |

### Comunicación, procesos y recursos
- IPC tipado y validado con Zod; el renderer no toca la red ni procesos.
- Pool de Web Workers con buffers transferibles (`src/lib/jobs/worker-pool.ts`) para muestreo/decimado sin bloquear la UI.
- La IA y el visor comparten la GPU: el motor de IA ocupa casi toda la VRAM durante la inferencia.

## 2. Evaluación de estrategias

| Estrategia | Ventajas | Limitaciones | Coste | Encaje |
|---|---|---|---|---|
| **A. Nube real** | Muestra la forma verdadera mientras se genera; honesta | Solo si el modelo expone datos intermedios (TRELLIS sí, Hunyuan no) | Medio: requiere nuestro propio script de motor | **TRELLIS** |
| **B. Nube derivada** (muestreo de superficie) | Funciona con cualquier malla; útil para importar, inspeccionar y comparar | No muestra el proceso, solo el resultado (o una previsualización decodificada) | Bajo (`MeshSurfaceSampler` + worker) | Transición final de todos los modelos; previsualización opcional de Hunyuan |
| **C. Partículas visuales** | Siempre disponible; feedback inmediato | No es información geométrica: debe marcarse como tal | Bajo | Hunyuan (con progreso real por paso) y proveedores sin datos |
| **D. Híbrida** | Una sola interfaz que usa A, B o C según lo que el proveedor declare | Requiere un contrato bien definido | Medio | **Recomendada** |

## 3. Propuesta (fase 2)

### Estrategia: **D — híbrida, guiada por capacidades**
Cada proveedor declara qué puede emitir; la visualización se adapta sin conocer al proveedor:

```ts
// shared/types/ai.ts (contrato tipado, validado con Zod en main)
type GenerationEvent =
  | { type: 'stage'; stage: 'preprocess' | 'condition' | 'structure' | 'latent' | 'decode' | 'mesh' | 'texture' | 'done'; progress: number | null }
  | { type: 'points'; source: 'voxels' | 'gaussians' | 'surface'; positions: Float32Array; colors?: Float32Array; resolution?: number }
  | { type: 'preview-mesh'; glb: Uint8Array }   // opcional (decodificación a baja resolución)
  | { type: 'result'; glb: Uint8Array }
  | { type: 'error'; message: string }

interface ProviderCapabilities {
  stages: GenerationEvent['stage'][]          // solo las etapas que el modelo realmente tiene
  stepProgress: boolean                        // % real por paso
  intermediatePoints: 'voxels' | 'gaussians' | null
}
```

- **TRELLIS → A**: tras `sample_sparse_structure` se emiten las coordenadas de vóxeles (nube real) y, tras `decode_slat('gaussian')`, las posiciones y colores de las gaussianas; después la malla final.
- **Hunyuan3D-2 → C + progreso real**: partículas visuales (marcadas internamente `source: 'visual'`, nunca presentadas como geometría) que se densifican con el **% real por paso**; al terminar, muestreo de la malla final (B) para la transición partículas → malla. Opcional: previsualización decodificada a baja resolución cada N pasos (desactivada por defecto por coste de VRAM).
- **Proveedores remotos futuros**: misma interfaz; si solo dan estado, C con progreso indeterminado.

### Cambio necesario en el motor de IA: script propio por modelo
Como la app ya gestiona el entorno de Python, en lugar de los servidores originales ejecutará un **script propio** (`resources/ai-engines/<modelo>_engine.py`) que importa los pipelines oficiales, llama a sus etapas por separado y emite eventos por **líneas JSON + bloques binarios** sobre la salida estándar del proceso (o un WebSocket local). Ventajas: progreso real, datos intermedios, cancelación entre etapas y sin dependencia de la API de Gradio. Los adaptadores HTTP actuales quedan como alternativa.

### Visualización (motor existente)
- Nueva capa `GenerationPreview` en `src/engine/viewport/` (sin React), añadida a la escena del `ViewportEngine`, fuera del documento.
- `THREE.Points` + `ShaderMaterial` propio: tamaño en píxeles, atenuación por profundidad, color por altura/normal o color real (gaussianas); **toda la animación en GPU** (uniforms `uTime`, `uProgress`, `uReveal`), sin tocar buffers en CPU por frame.
- Buffers preasignados con capacidad máxima y `setDrawRange` para densificar sin realocar.
- Transiciones: dispersión → silueta (vóxeles/visual) → densificación → fundido a malla (modo alambre opcional) → sólido → textura. La malla final entra al documento con `importContent` (deshacer, biblioteca) y la capa de puntos se libera (`dispose`).
- Modo de visualización «nube de puntos» también para objetos normales (B16.6) e importación de nubes (B3.7).

### Dependencias
- **JavaScript: ninguna nueva.** `THREE.Points`, `ShaderMaterial`, `MeshSurfaceSampler` ya vienen con `three`.
- **Python:** ninguna nueva (NumPy/PyTorch/trimesh ya están en los entornos de los modelos).
- **Descartadas:** React Three Fiber / Drei (duplicarían el motor imperativo actual), WebGPU/TSL (el renderer es WebGL; se puede reevaluar más adelante), Open3D / Poisson (no necesarios para visualizar; reconsiderar en B10.4 reconstrucción de superficie).

### Archivos
| Crear | Modificar |
|---|---|
| `resources/ai-engines/trellis_engine.py`, `hunyuan_engine.py` | `electron/main/ai/runtime/models.ts` (receta: script propio) y `engine.ts` (protocolo de eventos) |
| `electron/main/ai/engine-protocol.ts` (lectura de eventos + validación) | `electron/main/ipc/ai.ts` (reenviar eventos `ai:event` con buffers) |
| `src/engine/viewport/generation-preview.ts` + shaders | `shared/types/ai.ts` (contrato), `src/ai/providers/registry.ts` (capacidades) |
| `src/lib/ai/preview-controller.ts` (eventos → capa) | `src/lib/ai/generate.ts`, `ViewportEngine` (añadir/quitar capa), i18n |
| Tests: protocolo, controlador, muestreo | `docs/progress.md`, ADR 0004 (motor de IA propio) |

### Riesgos
1. **VRAM compartida**: la IA casi agota la GPU. Mitigación: nube con límite de puntos (p. ej. 200 k por defecto, ajustable), shaders sencillos, sin post-procesado, pausa del render a 30 fps durante la inferencia.
2. **Cambios en los repositorios de los modelos** rompen el script propio. Mitigación: fijar la versión del código descargado (commit) en la receta y mantener los adaptadores HTTP como alternativa.
3. **Plataforma**: TRELLIS en Windows sigue siendo experimental (extensiones CUDA).
4. **No verificable sin GPU** en el entorno de desarrollo de Claude: la primera validación debe hacerse en el equipo del usuario.

### Rendimiento
- Por frame: 1 draw call de puntos, uniforms actualizados; 0 escrituras de buffer salvo al llegar datos nuevos.
- Datos: `Float32Array` transferidos sin copia (IPC estructurado → renderer); muestreo de superficie en worker.
- Densidad adaptativa según `renderer.capabilities` y FPS medido; liberación explícita al terminar/cancelar.

## 4. Plan de implementación (fase 4, tras aprobación)
1. Contrato de eventos + capacidades + tests (sin cambiar los motores).
2. `GenerationPreview` en el motor + modo de partículas visuales con progreso real (Hunyuan vía callback) + transición a la malla final por muestreo.
3. Script de motor propio para Hunyuan3D-2 (progreso por paso) y para TRELLIS (vóxeles + gaussianas).
4. Modo «nube de puntos» general e importación de nubes (B16.6, B3.7).
5. Verificación de rendimiento y memoria en el equipo del usuario.

## 5. Criterios de aceptación
- Durante una generación con TRELLIS se ve la nube **real** de vóxeles y, después, las gaussianas antes de la malla.
- Con Hunyuan3D-2 la barra muestra el **% real por paso** y las partículas no se presentan como geometría real.
- Ningún porcentaje ni etapa se muestra si el proveedor no lo comunica.
- Rotar, acercar y desplazar funcionan durante la generación con los controles actuales.
- Cancelar detiene la generación, libera la capa de puntos y no deja procesos ni memoria colgados.
- La malla final entra al documento con un solo paso de deshacer y se guarda en la biblioteca.
- Sin regresiones en el visor ni en los tests existentes; nuevos tests para el protocolo y el controlador.
