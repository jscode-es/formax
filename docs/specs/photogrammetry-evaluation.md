# Evaluación: fotogrametría y reconstrucción 3D en ForMax

> Informe técnico (sin implementación). Fecha: 2026-12-03. Estado del repositorio analizado: commit `4f5cf82`.
> Distingue **[confirmado]** (comprobado en el código, la documentación o una fuente oficial) de **[hipótesis]** (supuesto que hay que validar).

## Resumen ejecutivo

- **Clasificación: Complementaria**, con una **prueba de concepto experimental** previa. No se recomienda como funcionalidad estratégica nativa ahora.
- **Sí se recomienda ya**, con independencia de la fotogrametría, completar B10.4 (limpieza de nubes de puntos, normales y reconstrucción de superficie) y B10.1 (reducción de polígonos). Sirven a los escaneos importados, a la IA y a cualquier motor futuro.
- **Camino recomendado si se aprueba:** un **motor de reconstrucción intercambiable dentro del runtime de IA gestionado que ya existe**, empezando por modelos *feed-forward* con licencia comercial (MapAnything en Apache 2.0, π³ en BSD-2, VGGT-1B-Commercial). Nada de un módulo paralelo, y la fotogrametría clásica completa (COLMAP + MVS) solo como motor opcional posterior.
- **Hallazgo crítico ajeno a la fotogrametría:** la licencia de **Hunyuan3D-2**, el proveedor local por defecto y el de texturizado, **excluye la Unión Europea, el Reino Unido y Corea del Sur**. Además, el postprocesado de **TRELLIS** depende de librerías de NVIDIA y del rasterizador de Gaussian Splatting de Inria, ambos **no comerciales**. Hay que resolverlo antes de cualquier distribución comercial (ver §6).

---

## 1. Estado actual del proyecto [confirmado]

| Área | Estado | Dónde |
|---|---|---|
| Arquitectura | Electron 45 + Next 16 + TS; capas separadas (núcleo puro, motor, geometría, IA); IPC tipado con Zod | `AGENTS.md`, ADR 0001–0005 |
| Generación con IA | Imagen → 3D (Hunyuan3D-2 mini, TRELLIS) e imagen multivista → 3D (TRELLIS); texturizar una malla (Hunyuan3D-2 Paint) | `src/lib/ai/`, `resources/ai-engines/` |
| Runtime de IA | La app instala uv, Python, venv, PyTorch **según el hardware** (CUDA 12.8/12.6, ROCm, MPS, CPU) y los pesos; motores Python persistentes por **stdio JSON-lines**, con etapas, progreso real, puntos intermedios y cancelación | `electron/main/ai/runtime/`, `shared/ai/engine-protocol.ts` |
| Hardware | Detección de SO, CPU, RAM, disco, GPU y compilador/CUDA Toolkit; evaluación pura ok / limitado / no compatible | `electron/main/system/hardware.ts`, `shared/ai/compatibility.ts` |
| Nubes de puntos | Nodo `points` (posiciones, color, normales), importación PLY/XYZ/PTS/CSV/glTF, guardado `.formax`, exportación, tamaño de punto, modo de vista nube de puntos | `src/geometry/points/`, B3.7, B16.6 |
| Previsualización progresiva | Capa `GenerationPreview` (un `THREE.Points` en GPU, 200 k puntos máx.) para vóxeles y gaussianas reales | `src/engine/viewport/generation-preview.ts` |
| Mallas / materiales | Mallas indexadas, modo edición (extruir, insertar, bucle, bisel, cuchillo), booleanas, modificadores, texturas PBR en el documento | `src/geometry/`, `src/core/` |
| UV | Desplegado inteligente y empaquetado (en worker); vista de cuadros | `src/geometry/uv/unwrap.ts` |
| Trabajos | Cola con progreso/cancelación; pool de Web Workers | `src/core/jobs`, `src/lib/jobs/` |
| **Pendiente** | Reducción de polígonos (B10.1), remallado (B10.2), retopología (B10.3), **reconstrucción de superficie desde nube (B10.4)**, editor UV (B7.2), baking (B7.3), selección/edición de puntos, cámaras con intrínsecos | `docs/progress.md` |

No existe ningún código de SfM, MVS, estimación de cámaras ni proyección de texturas desde fotos.

## 2. Encaje con los objetivos

**Objetivo del producto [confirmado]:** «transformar una idea, un dibujo o una imagen en un recurso terminado y preparado para producción», local primero y en cualquier equipo.

| Pregunta | Valoración |
|---|---|
| ¿Aporta algo que no tengamos? | **Sí, fidelidad a un objeto real.** La IA generativa (Hunyuan, TRELLIS) *inventa* una forma plausible; la reconstrucción *mide* la forma observada. Son resultados distintos aunque las dos partan de fotos. |
| ¿Duplica algo? | Parcialmente: la entrada multivista de TRELLIS ya acepta varias fotos, pero no estima cámaras ni garantiza fidelidad métrica. |
| ¿Para quién? [hipótesis] | Impresión 3D (réplicas y piezas), indies que escanean props, artistas que capturan texturas reales. **No hay datos de usuarios que lo confirmen**: validar antes de invertir. |
| ¿Es prioritario? | No frente a huecos básicos del roadmap (reducción, retopología, rigging, animación), que afectan a *todos* los flujos. |
| Reconstrucción visual vs. geometría editable | **NeRF y 3D Gaussian Splatting producen representaciones de render, no mallas editables.** Extraer una malla limpia de ellos es costoso y frágil. Para ForMax (editar y exportar a motores o a impresión) el resultado útil es la **malla**: NeRF/3DGS quedan fuera del alcance como motor principal. |

## 3. Funcionalidades reutilizables

- **Runtime gestionado + recetas + revisión/variante de PyTorch + comprobación de compatibilidad:** un motor de reconstrucción es simplemente otra receta (`electron/main/ai/runtime/models.ts`).
- **Protocolo stdio:** basta con extenderlo; ya transporta etapas, progreso real y puntos (`source: voxels | gaussians | surface`).
- **Nodo `points` + `GenerationPreview`:** visualización progresiva de nubes dispersas y densas sin un segundo motor gráfico.
- **Entrada multivista** (`src/workspaces/ai/AiReferences.tsx`): base del asistente de importación de fotos.
- **Cola de trabajos, cancelación y workers;** desplegado UV; texturas PBR en el documento; exportación con perfiles.
- **Asistente IA local:** puede guiar la captura y sugerir el siguiente paso (limpiar, reconstruir, reducir).

## 4. Comparativa de tecnologías

### 4.1 Fotogrametría clásica (SfM + MVS)

| Motor | Qué produce | Licencia [confirmado] | Hardware | Valoración |
|---|---|---|---|---|
| **COLMAP** (con GLOMAP integrado en 4.0) | Cámaras + nube dispersa; MVS denso + malla (Poisson/Delaunay) | BSD. **Ojo:** la compilación con SiftGPU incluye un componente con licencia no comercial; usar la extracción SIFT por CPU u otra alternativa | SfM en CPU (cualquier equipo); MVS denso solo con CUDA | Referencia de calidad y precisión; integrar como **binario externo** opcional |
| **OpenMVS** | Densificación, malla, refinado y **textura** desde cámaras | **AGPL-3.0** | CPU (lento) / CUDA | **No apto** para distribución comercial cerrada sin una revisión legal |
| **AliceVision / Meshroom** | Pipeline completo hasta malla texturizada | MPL-2.0 | Los mapas de profundidad **requieren NVIDIA CUDA**; sin ella solo «Draft Meshing», de baja calidad | Licencia viable; dependencia CUDA fuerte; pesado de empaquetar |
| **OpenMVG** | SfM (sin MVS) | MPL-2.0 | CPU | Superado por COLMAP/GLOMAP en uso real |
| **PCL** | Procesado de nubes en C++ | BSD | CPU | Poco activo y pesado de integrar; Open3D cubre el caso |
| **Open3D** | Normales, filtrado, Poisson, ball pivoting, alpha shapes | MIT | CPU (wheels para Windows/macOS/Linux) | **Recomendado** para B10.4, dentro del runtime Python gestionado |

### 4.2 Reconstrucción con IA *feed-forward* (fotos → cámaras + puntos en segundos)

| Modelo | Salida | Licencia [confirmado] | Notas |
|---|---|---|---|
| **MapAnything** (Meta/CMU, 3DV 2026) | Cámaras, profundidad y puntos **métricos**; acepta poses o intrínsecos opcionales | **Variante Apache 2.0** de los pesos | Mejor candidato inicial: licencia limpia y métrico (útil para impresión 3D) |
| **π³ / Pi3X** (Shanghai AI Lab) | Cámaras + mapas de puntos, sin vista de referencia fija | Pesos en Hugging Face como **BSD-2-Clause** (verificar repo y checkpoint de Pi3X) | Robusto al orden de las fotos; acepta vídeo |
| **VGGT** (Meta, CVPR 2025) | Cámaras, profundidad, mapas de puntos y tracks | Código comercial desde 07/2025; **solo el checkpoint `VGGT-1B-Commercial` permite uso comercial** (el original es CC BY-NC) | Excluido el uso militar; VGGT-Ω es no comercial |
| **DUSt3R / MASt3R** (Naver) | Mapas de puntos por pares + alineación global | **CC BY-NC-SA 4.0** + datasets restrictivos | **Descartados** para un producto comercial |
| **Depth Anything V2** | Profundidad monocular | Small: Apache 2.0; Base/Large/Giant: CC BY-NC | Solo Small es usable; útil para profundidad por imagen, no para reconstruir |

**Limitaciones comunes [confirmado/hipótesis]:**
- Requieren GPU para ser prácticos; en CPU funcionan, pero lentos [hipótesis: medir].
- La memoria crece con el número de fotos, así que hay que limitar o trocear las secuencias.
- La precisión es inferior a la de un SfM con ajuste de haces para capturas grandes. Se puede refinar con un ajuste posterior (COLMAP como motor opcional).

### 4.3 Radiance fields

| Tecnología | Licencia | Valoración |
|---|---|---|
| 3D Gaussian Splatting original (Inria) | **No comercial** | Descartado |
| gsplat / Nerfstudio | Apache 2.0 | Viable para *visualizar* capturas fotorrealistas, pero **no produce geometría editable**. Aplazado; quizá como visor en el futuro. |

### 4.4 ¿Algún motor da directamente una malla?

Sí. COLMAP, OpenMVS y Meshroom llegan hasta la malla, aunque con tiempos de minutos a horas, dependencia CUDA en la parte densa y licencias desiguales. Los modelos *feed-forward* llegan hasta **puntos con cámaras**: la malla sale de **Poisson (Open3D)**, que es precisamente B10.4, pendiente igualmente.

## 5. Limitaciones técnicas y de hardware

- **Cualquier equipo (principio 8):** el SfM clásico por CPU funciona en todas partes; el MVS denso y los modelos *feed-forward* necesitan, en la práctica, NVIDIA (o MPS, de forma experimental). La evaluación de compatibilidad existente lo gestiona: se declaran `requirements` por receta.
- **Datos:** 20–200 fotos de 12–24 MP suponen varios GB intermedios. Hace falta reescalar al importar y una **caché por proyecto**.
- **Vídeo:** se puede extraer fotogramas con el decodificador de Chromium (`<video>` + canvas) **sin añadir ffmpeg** [hipótesis: validar los códecs soportados].
- **Escala:** la reconstrucción sin referencia no tiene escala real, salvo MapAnything (métrico). Para impresión 3D hace falta una medida de referencia.
- **Partes no vistas:** la reconstrucción deja huecos. Completarlos con IA es posible, pero esa geometría debe **marcarse como inferida**, no observada (ver §7).

## 6. Riesgos, licencias y dependencias

### 6.1 Críticos — afectan a lo que ya existe [confirmado]

1. **Hunyuan3D-2 (2.0 y 2.1):** su licencia comunitaria define el territorio como el mundo **excepto la UE, el Reino Unido y Corea del Sur**, y declara no autorizado el uso fuera de él. ForMax lo usa como **proveedor local por defecto** y para texturizar. **Recomendación:** decisión legal y un ADR antes de distribuir; mientras tanto, no ofrecerlo por defecto en esos territorios y priorizar alternativas con licencia permisiva.
2. **TRELLIS:** el código y los pesos son MIT, pero su conversión a GLB usa **nvdiffrast** (licencia NVIDIA, solo uso no comercial, como se debate en el propio repositorio). Su render de gaussianas usa el rasterizador de **Inria**, también no comercial. **TRELLIS.2** sigue siendo MIT, pero mantiene la dependencia de nvdiffrast/nvdiffrec. **Recomendación:** auditar las dependencias transitivas de cada receta y sustituir el horneado por una implementación propia o permisiva.

### 6.2 De la fotogrametría

| Riesgo | Mitigación |
|---|---|
| OpenMVS es AGPL | No integrarlo; si se quisiera, solo como binario externo descargado por el usuario y tras revisión legal |
| SiftGPU (no comercial) dentro de COLMAP | Compilar o usar SIFT por CPU, o un extractor con licencia permisiva |
| Pesos con licencia NC (DUSt3R, MASt3R, VGGT original, Depth Anything L) | Lista blanca de licencias por receta (nuevo campo `license` + comprobación automática) |
| Calidad irregular según la captura | Evaluación de las fotos antes de procesar (nitidez, solape, exposición) y guía de captura en el asistente |
| Coste de mantenimiento de binarios nativos (COLMAP) | Descarga gestionada por versión fija, como uv; motor opcional |

## 7. Arquitectura propuesta (si se aprueba)

Sin arquitectura paralela: **una extensión del runtime gestionado y del protocolo existentes**.

```
UI (espacio IA › pestaña «Fotos / vídeo»)            src/workspaces/ai/…
  └─ asistente de importación + calidad de fotos     (renderer, workers para miniaturas y nitidez)
lib/ai/reconstruct.ts  → runJob → api.ai.reconstruct (IPC tipado, Zod)
electron/main/ai/runtime  → receta con task:'reconstruct' (requirements + licencia)
resources/ai-engines/<motor>_reconstruct_engine.py   (MapAnything | Pi3 | VGGT-Commercial | COLMAP-CLI)
   eventos stdio: stage · cameras · points(source:'observed', confidence) · mesh · result
geometry engine (Open3D, CPU)  → limpieza, normales, Poisson (B10.4), reutilizable sin fotos
documento: points (+confidence, origin) · cámaras de reconstrucción · malla · texturas
```

Cambios concretos (para una fase futura, **no implementados**):
- **Protocolo:** evento `cameras` (intrínsecos + extrínsecos + imagen); `points` con `confidence` opcional y `origin: observed | inferred`.
- **Documento:** `PointCloudData.confidence?` y `origin?`. Un nodo o anotación de cámara de reconstrucción (intrínsecos, imagen asociada) **separado** de la `CameraNode` de render.
- **Caché:** `userData/reconstructions/<hash(imágenes+motor+parámetros)>/` con imágenes reescaladas, `cameras.json` y `points.ply`, reanudable y con borrado desde la UI.
- **Licencias:** campo `license` en cada receta y bloqueo de uso comercial NC por política (nuevo ADR).
- **Observabilidad:** tiempos por etapa y picos de RAM/VRAM en el log del motor; panel de benchmark interno.

## 8. Pipeline recomendado

| Etapa del flujo propuesto | Estado | Cómo |
|---|---|---|
| Importación de imágenes/vídeo | Parcial (slots multivista) | Ampliar a N fotos y extracción de fotogramas de vídeo con Chromium |
| Validación y preprocesado | **Nuevo** | Nitidez (varianza del laplaciano), exposición, resolución y duplicados en worker; quitar fondo opcional (ya en los motores) |
| Detección de características + cámaras + reconstrucción | **Nuevo** (motor) | *Feed-forward* (MapAnything/Pi3) en una sola pasada; COLMAP opcional para precisión |
| Nube de puntos | **Existe** | Nodo `points` + `GenerationPreview` |
| Limpieza y procesado | **Nuevo** (B10.4) | Open3D: outliers estadísticos o por radio, submuestreo por vóxel, normales; selección/borrado de puntos en el visor |
| Generación de malla | **Nuevo** (B10.4) | Screened Poisson (Open3D) con recorte por densidad |
| Retopología y optimización | Pendiente (B10.1–B10.3) | Necesario igualmente para la IA |
| UV | **Existe** | Desplegado inteligente |
| Texturizado PBR | Parcial | **Nuevo:** proyección y fusión de las fotos originales según las cámaras (albedo real); PBR completo vía IA, sujeto a §6 |
| Edición manual / validación / exportación | **Existe** | Modo edición, comprobaciones de impresión (B14), perfiles |

**Atajo recomendado:** fotos → *feed-forward* → puntos → Poisson → reducción → UV → proyección de fotos. Evita SfM y MVS clásicos en el caso común.

## 9. Impacto sobre el código existente

- **Bajo:** el protocolo, las recetas, la compatibilidad, el nodo `points`, la previsualización y la cola ya existen.
- **Nuevos módulos:** pestaña de importación, motor(es) de reconstrucción, motor de geometría (Open3D), proyección de texturas, edición de puntos y cámaras de reconstrucción.
- **Prerequisitos que el roadmap ya tiene:** B10.1, B10.4 y B7.2/B7.3.

## 10. Estrategia por fases

| Fase | Contenido | Clasificación |
|---|---|---|
| **F0 (urgente, independiente)** | Revisión de licencias de Hunyuan3D y TRELLIS; ADR de política de licencias; campo `license` en recetas | Recomendada |
| **F1** | B10.4 + B10.1: limpieza, normales, Poisson y reducción (Open3D gestionado); sirve a escaneos importados y a la IA | Recomendada |
| **F2 — PoC** | Script de benchmark fuera de la app: MapAnything (Apache), Pi3 (BSD-2) y VGGT-1B-Commercial con 5–10 capturas propias + DTU/Tanks and Temples | Experimental |
| **F3** | Si la PoC supera los criterios: motor intercambiable, pestaña «Fotos / vídeo», cámaras en el visor, previsualización progresiva | Complementaria |
| **F4** | Proyección de texturas desde las fotos; evaluación de calidad de captura con el asistente | Complementaria |
| **F5** | COLMAP como motor opcional de alta precisión (CPU para SfM; CUDA para la parte densa) | Complementaria |
| **F6** | Completar partes no vistas con IA, marcadas como `inferred` y visibles en un modo de vista | Experimental |

## 11. Pruebas y benchmarks

- **Unitarias (TS puro):** evaluación de calidad de fotos, conversión de cámaras y puntos, caché, compatibilidad y licencias.
- **Contrato del protocolo:** mensajes `cameras`/`points` con `confidence` y `origin`, validados con Zod, más un motor Python falso como ya hacemos.
- **Métricas:**
  - Error de pose (AUC@30).
  - Distancia de Chamfer y F-score frente al ground truth (DTU, Tanks and Temples).
  - Tiempo por etapa, picos de RAM/VRAM y tasa de éxito.
- **Matriz de hardware:** RTX 50 (la del usuario), una GPU de 6–8 GB, Apple Silicon y solo CPU.
- **Regresión:** conjunto fijo de capturas con resultados de referencia en CI nocturno, en una máquina con GPU.

## 12. Criterios de aceptación

1. Ninguna dependencia ni peso con licencia no comercial o territorial incompatible en la configuración por defecto, verificado automáticamente.
2. Con 20–60 fotos de un objeto, el modo automático produce una malla cerrada y exportable sin intervención en menos de 5 min en GPU media [hipótesis de objetivo].
3. La UI no se bloquea; cancelar libera la GPU en menos de 5 s; un fallo del motor no cierra la app y muestra la causa.
4. El progreso mostrado es solo el real; las etapas sin progreso aparecen como indeterminadas.
5. Las cámaras y la nube se ven progresivamente en el visor existente.
6. Toda geometría inferida por IA se distingue de la observada en datos y en vista.
7. Funciona o se explica en cualquier equipo: CPU con aviso de lentitud y bloqueo razonado cuando no es viable.

## 13. Recomendación final

**Complementaria, condicionada a una PoC experimental (F2).** Motivos:

- **A favor:** aporta algo que la IA generativa no da (fidelidad al objeto real). La infraestructura actual (runtime gestionado, protocolo, nubes de puntos, previsualización, compatibilidad) reduce mucho el coste. Hay modelos *feed-forward* con licencia comercial que evitan la complejidad de la fotogrametría clásica.
- **En contra de hacerlo ahora:** la demanda no está validada [hipótesis]; el roadmap tiene huecos que afectan a todos los usuarios (reducción, retopología, rigging, animación). La fotogrametría clásica completa trae dependencias CUDA y licencias problemáticas (OpenMVS AGPL, SiftGPU) sin un beneficio proporcional para la mayoría.
- **Alternativa superior a corto plazo:** invertir en **B10.4 + B10.1** (útiles en todos los casos) y en la **revisión de licencias (F0)**, que es un riesgo real y actual para la distribución en la UE.
- **Descartado:** OpenMVS, DUSt3R/MASt3R, VGGT original y 3DGS de Inria como dependencias del producto; NeRF/3DGS como motor de geometría.

## Fuentes

- COLMAP: https://colmap.github.io · https://github.com/colmap/colmap (BSD; GLOMAP integrado en 4.0) · licencias de terceros (SiftGPU) en el port de FreeBSD
- OpenMVS: https://github.com/cdcseacave/openMVS (AGPL-3.0)
- Meshroom/AliceVision: https://github.com/alicevision/Meshroom (MPL-2.0; CUDA para mapas de profundidad) · manual de requisitos
- OpenMVG: https://openmvg.readthedocs.io (MPL-2.0)
- Open3D: https://www.open3d.org (MIT; reconstrucción de superficies)
- MapAnything: https://arxiv.org/abs/2509.13414 · https://huggingface.co/facebook/map-anything-apache
- π³: https://github.com/yyfz/Pi3 · https://huggingface.co/yyfz233/Pi3
- VGGT: https://github.com/facebookresearch/vggt · https://huggingface.co/facebook/VGGT-1B-Commercial
- DUSt3R/MASt3R: https://github.com/naver/dust3r · https://github.com/naver/mast3r
- Depth Anything V2: https://github.com/DepthAnything/Depth-Anything-V2
- gsplat: https://github.com/nerfstudio-project/gsplat (Apache 2.0) · 3DGS Inria (no comercial)
- Hunyuan3D-2: https://huggingface.co/tencent/Hunyuan3D-2/blob/main/LICENSE
- TRELLIS / nvdiffrast: https://github.com/microsoft/TRELLIS/issues/298 · https://huggingface.co/microsoft/TRELLIS.2-4B
