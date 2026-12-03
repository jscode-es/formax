# Evaluación: escultura digital y procesamiento geométrico inspirados en ZBrush

> Informe técnico (sin implementación). Fecha: 2026-12-03 · repositorio en `bc9db54`.
> **[confirmado]** = comprobado en el código o en una fuente oficial · **[hipótesis]** = por validar con una prueba de concepto (PoC).
> No se usa ni se reproduce código o tecnología propietaria de ZBrush: solo se toman como referencia *capacidades funcionales* públicamente conocidas.

## 0. Resumen ejecutivo

1. **Encaje: alto.** La escultura cierra el hueco más visible del flujo «IA → asset terminado»: los modelos generados por IA salen con artefactos (superficies blandas, flotantes, asimetrías) que hoy no se pueden corregir a mano en ForMax. El espacio de trabajo *Escultura* ya existe en la UI, pero vacío (B9).
2. **La arquitectura actual NO soporta escultura de alta densidad tal cual** [confirmado], por dos motivos estructurales:
   - **Historial por instantáneas:** cada paso guarda el `Project` anterior. Con un trazo de escultura que sustituye una malla de 1 M triángulos, cada trazo copiaría decenas de MB, y el límite es de 200 pasos.
   - **`EditMesh` usa `number[]`** (arrays de JS) y reconstruye estructuras completas en cada operación. Sirve para modelado poligonal ligero, no para millones de vértices.
   
   El resto (motor imperativo sin React, `MeshData` con *typed arrays*, `three-mesh-bvh` ya instalado, workers con buffers transferibles, cola de trabajos, runtime nativo gestionado, compatibilidad de hardware, herramientas para agentes) **sí es una base sólida**.
3. **Propuesta:** un **modo escultura con sesión propia** (`SculptSession`), fuera del estado reactivo:
   - Buffers tipados, BVH con *refit* parcial, normales locales y actualización parcial de la GPU.
   - Un **historial de escultura por diferencias** (como el *sculpt undo* de Blender) que se consolida en **un único comando del documento** al salir del modo.
   - Un **motor de pinceles** con contratos puros y registrables por plugins.
4. **Librerías recomendadas** (licencias compatibles con distribución comercial): **meshoptimizer** (MIT) para decimación y LOD, **Manifold** (Apache 2.0, WASM) para booleanas robustas y reparación, **three-mesh-bvh** (ya presente) para consultas espaciales, y **QuadriFlow / Instant Meshes / AutoRemesher** para retopología en quads como motores nativos opcionales tras una PoC.
5. **Descartados:** CGAL (GPL), React Three Fiber, Blender como dependencia, NanoVDB/GPU volumétrico por ahora, y clonar la UI de ZBrush.
6. **Nada se implementa hasta superar las PoC de F0:** latencia de pincel, undo por diferencias y remallado por vóxeles.

---

## 1. Auditoría del estado actual [confirmado]

| Sistema | Estado | Relevancia para escultura |
|---|---|---|
| Arquitectura | Electron 45 + Next 16 + TS estricto; núcleo puro (`src/core`, `src/geometry`), motor imperativo `ViewportEngine` (sin React), IPC tipado con Zod | ✅ Separación correcta: React nunca toca vértices |
| Renderizado | Three.js r187, WebGL2; `SceneSync` cachea `BufferGeometry` por `MeshData` (diff por referencia); modos de sombreado (puntos, alambre, sólido, normales, UV, textura, luces) | ⚠️ Cada cambio de `MeshData` crea una geometría nueva: hace falta una ruta de **actualización parcial in situ** |
| Geometría | `MeshData` = typed arrays (posiciones, normales, UV, índices); `EditMesh` = `number[]` + polígonos `number[][]`; operaciones de extruir, insertar, bucle, bisel, cuchillo, borrar y desplegar UV | ✅ `MeshData` reutilizable · ❌ `EditMesh` no escala |
| Espacial | `three-mesh-bvh` 0.10 instalado (lo usa `three-bvh-csg`); el picking usa raycast de Three sin BVH | ✅ Dependencia ya aprobada |
| Historial | Comandos puros + instantáneas con estructura compartida, fusión por `mergeKey` (1 s), grupos (`Command.group`), 200 pasos | ❌ Instantáneas = copias completas de mallas modificadas |
| Workers | Pool de Web Workers con *transferables*; tareas puras registradas (`src/workers/tasks.ts`) | ✅ Base para remallado, decimación y baking |
| Procesos nativos | Runtime gestionado (uv/Python/PyTorch por hardware), motores stdio, instalación con compilación nativa comprobada (compilador / CUDA Toolkit) | ✅ Patrón reutilizable para motores geométricos nativos |
| Booleanas | `three-bvh-csg` (MIT) en un trabajo | ⚠️ Sin garantía de malla *manifold* |
| Modificadores | Espejo y subdivisión Loop no destructivos (con límite de triángulos) | ✅ Reutilizable para multiresolución parcial |
| Nubes de puntos / volumen | Nodo `points`, previsualización progresiva; sin volúmenes | — |
| Materiales / texturas / UV | PBR con mapas en el documento, desplegado inteligente y empaquetado propios | ✅ Base para pintura y *baking* |
| Pintura | Ninguna (B8.2) | ❌ |
| Escultura | Espacio de trabajo con barra lateral (8 pinceles, simetría, remallar, multirres) y opciones (radio, fuerza, caída, dyntopo, vóxel) **sin implementar** | UI ya prevista: reutilizar |
| Plugins | `src/plugins/{api,loader}` vacíos (B17) | Necesario para pinceles de terceros |
| Agentes IA | 17 herramientas MCP de escena; sesión = un paso de deshacer (B6.6) | ✅ Los agentes podrán invocar reparación, decimación y remallado |
| Testing | Vitest, 151 tests; sin benchmarks ni regresión visual | ❌ Falta infraestructura de benchmarks |

## 2. Análisis funcional y clasificación

Leyenda: **IMPLEMENTAR · AMPLIAR · REUTILIZAR · INVESTIGAR · POSPONER · DESCARTAR**. Prioridad P0 (fundamental) – P3. Complejidad S/M/L/XL.

### 2.1 Escultura

| Capacidad | Decisión | P / C | Justificación |
|---|---|---|---|
| Escultura sobre superficies, modificación directa de vértices | IMPLEMENTAR | P0 / L | Núcleo del valor (refinar modelos de IA). Requiere `SculptSession` (§4) |
| Pinceles configurables | IMPLEMENTAR | P0 / M | Motor de pinceles (§5) |
| Simetría axial | IMPLEMENTAR | P0 / S | Dabs reflejados; espejo topológico en una fase posterior |
| Simetría radial | POSPONER | P2 / S | Útil en *hard surface*; trivial sobre la misma base |
| Máscaras de protección | IMPLEMENTAR | P0 / S | Atributo `Float32` por vértice; pincel *Mask* + invertir/difuminar/limpiar |
| Selección de regiones (por máscara y por grupos) | IMPLEMENTAR | P1 / M | Depende de PolyGroups (2.4) |
| Texturas Alpha | IMPLEMENTAR | P1 / M | Muestreo en el plano tangente del dab; las alphas se guardan como `TextureAsset` |
| Presión de tableta | IMPLEMENTAR | P0 / S | `PointerEvent.pressure`, `tiltX/Y` (Chromium; Windows Ink / macOS) [hipótesis: validar con tabletas Wacom/Huion] |
| Capas de escultura no destructivas | POSPONER | P2 / L | Desplazamientos por capa = memoria × capas; valorar tras la multiresolución |
| Subdivisión multinivel (multires) | INVESTIGAR | P2 / XL | Alto valor, pero exige estructura jerárquica y reproyección; el voxel remesh + decimación cubre el 80 % del caso inicial |
| Proyección de detalles entre mallas | IMPLEMENTAR (con *baking*) | P1 / M | Ray casting con BVH alta → baja; lo mismo sirve para *bake* de normales (B7.3) |
| Alta densidad (1–10 M triángulos) | INVESTIGAR | P1 / XL | Límites reales por hardware tras las PoC 1–5 y degradación controlada |

### 2.2 Pinceles

| Pincel | Decisión | Notas de implementación (algoritmo público estándar) |
|---|---|---|
| Draw / Standard | IMPLEMENTAR P0 | Desplazamiento según la normal media del área × caída × fuerza |
| Clay / Clay Buildup | IMPLEMENTAR P0 | Plano de referencia (normal y centro medios), acerca los vértices al plano desplazado; Buildup acumula sin límite |
| Smooth | IMPLEMENTAR P0 | Laplaciano (media de vecinos) con *taubin* opcional para no encoger |
| Move / Grab | IMPLEMENTAR P0 | Selección congelada al inicio del trazo + traslación |
| Inflate | IMPLEMENTAR P0 | Desplazamiento por la normal de cada vértice |
| Flatten | IMPLEMENTAR P0 | Proyección al plano medio |
| Pinch | IMPLEMENTAR P0 | Atracción hacia el eje del trazo / centro |
| Crease | IMPLEMENTAR P1 | Draw negativo + Pinch |
| Carve | IMPLEMENTAR P1 | Draw invertido con perfil de caída afilado |
| Scrape / Trim | IMPLEMENTAR P1 | Flatten que solo actúa sobre el lado positivo (Scrape) o negativo (Fill) del plano |
| Polish | IMPLEMENTAR P2 | Flatten + Smooth con conservación de bordes duros |
| Snake Hook | POSPONER P2 | Sin topología dinámica estira triángulos; depende de dyntopo o remallado frecuente |
| Mask | IMPLEMENTAR P0 | Pinta el atributo de máscara |
| Paint (color de vértice) | IMPLEMENTAR P1 | Mismo motor; atributo de color por vértice (PolyPaint básico) |

**Parámetros comunes:** radio (en píxeles o en unidades de escena), intensidad, dureza, curva de caída (presets más curva editable), presión (sobre radio y/o intensidad), espaciado (en % del radio), simetría, alpha, dirección, inversión (Ctrl), suavizado temporal (Shift = Smooth, como convención de la industria) y restricciones (solo caras frontales, respetar la máscara, conectividad).

### 2.3 Topología y procesamiento

| Capacidad | Decisión | P / C | Cómo |
|---|---|---|---|
| Remallado por vóxeles (equivalente funcional a DynaMesh) | INVESTIGAR → IMPLEMENTAR | P1 / L | SDF con signo desde la malla (BVH: punto más cercano + signo por *winding*/paridad) + **SurfaceNets** o *dual contouring* en worker (TS → WASM si hace falta). OpenVDB solo si la PoC lo justifica |
| Teselación dinámica (dyntopo / Sculptris Pro) | POSPONER (INVESTIGAR en F3) | P2 / XL | Partición/colapso de aristas en tiempo real con BVH dinámico: lo más complejo del sistema |
| Retopología automática en quads | INVESTIGAR | P1 / L | Motores nativos opcionales (QuadriFlow, Instant Meshes, AutoRemesher) vía el runtime gestionado |
| Retopología manual / asistida | POSPONER | P2 / L | Herramienta de dibujo de quads sobre la superficie (B10.3); después de lo automático |
| Subdivisión | REUTILIZAR | — | Modificador Loop existente; Catmull-Clark para quads → AMPLIAR P2 |
| Decimación / simplificación con preservación de detalles y UV | IMPLEMENTAR | P0 / S | **meshoptimizer** `simplify` / `simplifyWithAttributes` (WASM, MIT) en worker = B10.1 |
| LOD | IMPLEMENTAR | P1 / S | Cadenas de decimación con error objetivo; perfiles de exportación |
| Transferencia de detalles | IMPLEMENTAR | P1 / M | Proyección con BVH (ver 2.1) |
| Reparación: non-manifold, duplicados, agujeros, normales | IMPLEMENTAR / AMPLIAR | P0 / M | `mergeByDistance` ya existe (AMPLIAR); detección non-manifold, orientación coherente y cierre de agujeros en TS puro; **Manifold** para el caso robusto |
| Autointersecciones | INVESTIGAR | P2 / M | Detección por pares de triángulos con BVH; corrección vía Manifold/remallado |
| Optimización de modelos IA | IMPLEMENTAR | P0 / M | Cadena automática: limpieza → reparación → decimación → UV (§8) |

### 2.4 Modelado avanzado

| Capacidad | Decisión | Notas |
|---|---|---|
| Extrusión, bevel, inset, booleanas, mirror, modificadores, edición de vértices/aristas/caras | REUTILIZAR | Ya existen (B5) |
| Bridge | IMPLEMENTAR P2 | Nueva operación de `EditMesh` |
| Booleanas robustas | AMPLIAR P1 | Manifold como motor alternativo (garantiza salida *manifold*) |
| Deformadores (curva, lattice, twist/bend) | POSPONER P3 | Modificadores no destructivos nuevos |
| Separar / unir geometrías | IMPLEMENTAR P1 | Separar por islas conectadas / unir mallas (necesario tras booleanas y remallado) |
| Piezas independientes (equivalente a SubTools) | REUTILIZAR | Los objetos del documento (outliner) ya son piezas independientes; la escultura actúa sobre el objeto activo |
| Grupos de polígonos (equivalente a PolyGroups) | IMPLEMENTAR P1 | Atributo `Uint16` por cara: selección, máscaras por grupo, costuras UV y guía de retopología |

### 2.5 Pintura y texturizado

| Capacidad | Decisión | Notas |
|---|---|---|
| Vertex painting | IMPLEMENTAR P1 | Mismo motor de pinceles; atributo `color` |
| Texture painting con capas y máscaras | POSPONER → F5 (B8.2) | Pintura en espacio UV por GPU (render-to-texture con proyección desde la vista); capas como texturas |
| Pintura por proyección / pinceles de materiales | POSPONER F5 | Sobre la misma infraestructura de capas |
| PBR, UV, empaquetado | REUTILIZAR / AMPLIAR | Ya existen; editor UV = B7.2 |
| Baking (Base Color, Normal, AO, Curvature, Height/Displacement, Opacity) | IMPLEMENTAR P1 (B7.3) | Raycast BVH en worker; AO por muestreo hemisférico (WebGPU compute como mejora posterior); curvatura desde la malla |

## 3. Tecnologías: matriz comparativa

| Tecnología | Licencia [confirmado salvo nota] | Estado | Encaje | Bindings | Decisión |
|---|---|---|---|---|---|
| **three-mesh-bvh** | MIT | Activo; ya en el proyecto | Excelente (Three r187, *refit*, *shapecast*, workers) | TS nativo | **REUTILIZAR** (base espacial) |
| **SculptGL** | MIT | **Archivado** (el autor trabaja en Nomad Sculpt) | Referencia de algoritmos (pinceles, multires, voxel remesh con SurfaceNets, dyntopo) | JS | **Adaptar ideas/algoritmos** respetando MIT; no depender del código |
| **meshoptimizer** | MIT (atribución en créditos) | Muy activo | Decimación, LOD, optimización de buffers; módulo JS `MeshoptSimplifier` | WASM/TS | **IMPLEMENTAR** |
| **Manifold** (`manifold-3d`) | Apache 2.0 | Activo | Booleanas con salida garantizada *manifold*, reparación, SDF→malla | WASM/TS | **INVESTIGAR** (PoC frente a `three-bvh-csg`) |
| **OpenVDB / NanoVDB** | Apache 2.0 (desde la v12; antes MPL-2.0) | Activo (ASWF) | Volúmenes potentes, pero C++ pesado sin WASM oficial | C++/Python | **POSPONER** (solo si SurfaceNets propio no basta) |
| **QuadriFlow** | MIT (+ Boost; LGPL en Eigen salvo `BUILD_FREE_LICENSE`) | Poco activo (lo usa Blender) | Quads robustos y rápidos | C++ (binario) | **INVESTIGAR** como motor nativo |
| **Instant Meshes** | BSD-like con cláusula de mejoras | Sin cambios desde 2022 | Quads muy rápidos; huecos ocasionales | C++ (binario) | **INVESTIGAR** |
| **AutoRemesher** | **MIT desde la 1.0** (antes GPLv3) | Activo (2026) | Buen flujo de aristas; dependencias pesadas | C++ (binario) | **INVESTIGAR** |
| **xatlas** | MIT [hipótesis: verificar el fork WASM] | Estable | Desplegado UV de calidad; comparar con el propio | WASM | **INVESTIGAR** (benchmark frente a `smartUnwrap`) |
| **libigl** | MPL-2.0 en el núcleo; subcarpetas *copyleft* (CGAL, etc.) | Activo | Algoritmos de investigación en C++ | C++/Python | **POSPONER** (solo el núcleo MPL, vía runtime Python si hace falta) |
| **CGAL** | GPL/LGPL o licencia comercial | Activo | Muy potente, pero GPL en los algoritmos de alto nivel | C++ | **DESCARTAR** (incompatible sin licencia comercial) |
| **Geometry Central** | MIT [conocido] | Activo | Remallado isotrópico, geodésicas, parametrización | C++ | **POSPONER** (compilar a WASM solo para necesidades concretas) |
| **OpenMesh** | BSD-3 [conocido] | Activo | Half-edge en C++ | C++ | **DESCARTAR** (estructura propia en TS/WASM) |
| **Open3D** | MIT | Activo | Poisson y nubes (ya propuesto en la evaluación de fotogrametría) | Python | **REUTILIZAR** vía runtime gestionado (B10.4) |
| **React Three Fiber** | MIT | Activo | **No encaja**: el motor es imperativo y no debe vivir en React | — | **DESCARTAR** |
| **Blender (bpy)** | GPL | Activo | Dependencia enorme y GPL; solo como integración externa opcional | Python | **DESCARTAR** como dependencia (posible plugin «enviar a Blender») |
| **WebGPU** | — | Disponible en Chromium/Electron 45 [hipótesis: validar adaptadores por SO] | Compute para baking/AO y pinceles masivos | WGSL | **INVESTIGAR** (PoC 12); renderizador WebGPU de Three: POSPONER |
| **WASM (Rust/C++)** | — | — | Núcleos calientes (SurfaceNets, dyntopo) si TS no llega | — | **INVESTIGAR** tras medir TS |
| **SharedArrayBuffer** | — | Requiere *cross-origin isolation* (COOP/COEP) | Memoria compartida renderer ↔ worker sin copias | — | **INVESTIGAR** (cabeceras en `app://` y en el servidor de desarrollo) |

**Usar, adaptar o implementar:**
- **Usar directamente:** three-mesh-bvh, meshoptimizer, Manifold (si pasa la PoC).
- **Adaptar algoritmos (licencias permisivas):** SculptGL (pinceles, SurfaceNets) y Laplaciano de Taubin, citando el origen.
- **Implementación propia:** la `SculptSession`, el historial por diferencias, el motor de pinceles y la reparación básica, que son específicos de nuestra arquitectura.
- **Binarios nativos gestionados:** remallado en quads, como hoy se gestionan uv y Python.

## 4. Arquitectura del motor geométrico

### 4.1 Principio
La escultura no puede pasar cada pincelada por el documento inmutable (copiaría la malla) ni por React. Durante el modo escultura la malla vive en una **sesión mutable fuera del estado reactivo**; el documento solo recibe el resultado consolidado.

```
React (panel, barra de pinceles, opciones)  ──estado ligero──►  sculpt-store (zustand: pincel, radio, simetría…)
        │ eventos de puntero (con presión)
        ▼
SculptController (src/lib/sculpt)           orquesta trazo → dabs → sesión → historial
        │
        ▼
SculptSession (src/geometry/sculpt)  ── TS puro, sin Three ni React ───────────────────────────────
  positions/normals/colors/mask: Float32Array (se modifican in situ)
  indices: Uint32Array · adyacencia vértice→triángulos (CSR) · vecinos (CSR)
  BVH (three-mesh-bvh sobre la geometría compartida) con refit parcial
  dirty set (vértices / triángulos / nodos BVH)
  Brush registry ─► apply(dab, ctx) puras
  SculptUndo: diffs dispersos {índices, valores anteriores} por trazo
        │ rangos sucios
        ▼
ViewportEngine.sculptLayer: BufferAttribute.addUpdateRange + needsUpdate (sin recrear la geometría)
        │ al salir del modo / al guardar / cada N trazos
        ▼
Documento: replaceNodeMesh(...) = 1 comando «Esculpir» (deshacer global)
```

### 4.2 Decisiones clave

| Tema | Propuesta | Alternativa / condición |
|---|---|---|
| Dónde corre el pincel | **Hilo del renderer** con algoritmos incrementales (enfoque de SculptGL/Nomad): solo se tocan los vértices del dab | Mover a un worker con **SharedArrayBuffer** si la PoC 1 supera el presupuesto (latencia > 16 ms con 1 M triángulos) |
| Estructura | Triángulos indexados + adyacencia CSR (typed arrays); **no half-edge** salvo para dyntopo | Half-edge en WASM solo si se aborda dyntopo |
| BVH | `three-mesh-bvh`: `shapecast` para la esfera del dab, `refit` de los nodos afectados; reconstrucción completa solo tras cambios topológicos | BVH propio si el *refit* parcial no rinde |
| Normales | Recalcular solo los triángulos y vértices del área sucia | — |
| GPU | `addUpdateRange` sobre posición, normal, color y máscara; un solo `BufferGeometry` por sesión | WebGPU *compute* (POSPONER) |
| Historial | **Pila de escultura por diferencias** (índices + valores previos, comprimibles) con límite en MB, no en pasos; consolidación en un solo comando del documento | Integrar los diffs en el historial global como `Command` con *payload* binario (más complejo: ADR-P2) |
| Operaciones pesadas | Remallado, decimación, retopología, baking y reparación en **workers** (TS/WASM) o **motores nativos** gestionados, como trabajos cancelables con progreso | — |
| API geométrica | Interfaces `MeshProcessor` (decimate, remesh, repair, quadRemesh, bake) con implementaciones intercambiables (TS, WASM, nativo) registradas como los proveedores de IA | — |
| Plugins | Pinceles y procesadores se registran con la API de B17 | B17 pasa a ser dependencia de F2 |

### 4.3 Reparto CPU / GPU / workers / nativo

| Operación | Dónde |
|---|---|
| Dab de pincel, normales locales, *refit* BVH | Renderer (o worker + SAB tras la PoC) |
| Smooth global, relajar, máscaras globales (difuminar, invertir) | Worker |
| Voxel remesh (SDF + SurfaceNets), decimación (meshoptimizer), reparación, separar islas | Worker (TS/WASM) |
| Retopología en quads | Proceso nativo gestionado (binario) |
| Baking normal/AO/curvatura | Worker (BVH); WebGPU compute en una fase posterior |
| Pintura de texturas | GPU (WebGL2 render-to-texture) |

## 5. Diseño del motor de pinceles

```ts
// Contratos (TS puro, src/geometry/sculpt/brush.ts) — propuesta
interface BrushParams { radius: number; strength: number; hardness: number; falloff: FalloffCurve; spacing: number; invert: boolean; alpha?: AlphaSampler; frontFacesOnly: boolean; useMask: boolean }
interface Dab { center: Vec3; normal: Vec3; pressure: number; tilt?: [number, number]; strokeDir: Vec3; mirror?: 'x' | 'y' | 'z' }
interface BrushContext { mesh: SculptMeshView; verts: Uint32Array /* bajo el dab */; weights: Float32Array /* caída × máscara × alpha × presión */; area: { center: Vec3; normal: Vec3; plane?: Plane }; stroke: StrokeState }
interface Brush {
  id: string; labelKey: string; icon: string; category: 'sculpt' | 'mask' | 'paint'
  defaults: Partial<BrushParams>
  /** Opcional: estado al empezar el trazo (p. ej. Grab congela la selección). */
  beginStroke?(ctx: BrushContext): void
  /** Pura sobre los buffers de la sesión; devuelve qué atributos ensució. */
  apply(ctx: BrushContext, dab: Dab, params: BrushParams): DirtyAttributes
}
```

- **Pipeline por dab:** espaciado → raycast BVH (punto y normal) → *shapecast* de la esfera → pesos (caída, máscara, alpha, presión y opción de solo caras frontales) → `brush.apply` → normales locales → *refit* → rango sucio a la GPU → diff al historial (primer toque de cada vértice en el trazo).
- **Simetría:** se generan dabs reflejados (eje del objeto) en el mismo *tick*.
- **Registro:** `registerBrush(brush)` vía la API de plugins (B17). Los pinceles internos usan la misma API.
- **Tests:** cada pincel se prueba sobre mallas sintéticas (plano o esfera), comprobando el sentido del desplazamiento, la ausencia de NaN, el respeto de la máscara y la simetría exacta.

## 6. Procesamiento geométrico

- **API `MeshProcessor`** con operaciones *async* cancelables `(mesh, options, progress, signal) → mesh`, implementaciones intercambiables y elección según la compatibilidad de hardware ya existente.
- **Análisis de calidad (`analyzeMesh`, puro):** non-manifold, bordes abiertos, componentes, flotantes, triángulos degenerados, duplicados, orientación incoherente, autointersecciones (opcional, BVH) y densidad. Lo consumen el visor (modo «errores»), el asistente, la impresión 3D (B14.1) y los agentes.
- **Reparación automática:** fusionar duplicados → eliminar degenerados y flotantes → orientar → cerrar agujeros pequeños → (opcional) pasar por Manifold o por remallado por vóxeles.

## 7. Experiencia de usuario

- **Espacio de trabajo *Escultura* existente:** se reutilizan la barra lateral (pinceles en rejilla, simetría, topología) y el panel de opciones. Sin menús propios estilo ZBrush.
- **Biblioteca de pinceles** con buscador y favoritos, reutilizando la paleta de comandos y la biblioteca. Previsualización del trazo sobre una esfera (miniatura generada).
- **Cursor del pincel:** anillo orientado a la normal con el radio real y un indicador de la caída. Al pulsar F + arrastrar se cambia el radio (convención extendida) y con Shift + F la fuerza.
- **Atajos:**
  - Durante el trazo: Shift = Smooth, Ctrl = invertir, Alt = máscara.
  - Configurables vía el `KEYMAP` con `when: 'sculptMode'` (ya existe el patrón `when`).
- **Menú radial:** POSPONER, solo si las pruebas con usuarios lo piden.
- **Modos de vista:**
  - **MatCap** (IMPLEMENTAR, trivial con `MeshMatcapMaterial`, modo por defecto en Escultura).
  - Alambre (REUTILIZAR).
  - Normales (REUTILIZAR).
  - **Densidad poligonal** y **errores topológicos** (IMPLEMENTAR como modos de sombreado).
  - **Antes/después** (comparar con la malla al entrar en el modo).
- **Historial visible**, trabajos con progreso y cancelación (REUTILIZAR la cola), y el asistente con sugerencias, por ejemplo: «malla de 2 M triángulos: decimar», «12 agujeros: reparar».

## 8. Integración con IA

Flujo adaptado (no todas las etapas para todos los modelos):

```
Imágenes ─► Hunyuan/TRELLIS (malla directa)  ─┐
Fotos  ─► [reconstrucción, si se aprueba] ─► nube ─► Poisson (B10.4) ─┤
                                                                       ▼
                         analyzeMesh ─► reparación automática ─► (opcional) voxel remesh
                                                                       ▼
                  escultura manual (refinar) ─► retopología quads / decimación+LOD ─► UV ─► textura/baking ─► exportar
```

| Funcionalidad asistida | Decisión | Cómo (local) |
|---|---|---|
| Detección de defectos y reparación | IMPLEMENTAR | Determinista (`analyzeMesh` + reparación), sin IA; el asistente lo sugiere y los agentes lo invocan como herramienta MCP |
| Optimización automática (presets: juego, web, impresión) | IMPLEMENTAR | Cadena de procesadores con perfiles |
| Corrección de simetría | INVESTIGAR | Estimación del plano de simetría (PCA + ajuste) y simetrización por proyección |
| Segmentación de partes y máscaras | INVESTIGAR | Modelos de segmentación 3D locales; **verificar licencias** antes (lección de la evaluación de fotogrametría) |
| Refinamiento de detalles con IA | POSPONER | Depende de modelos con licencia comercial |
| Retopología asistida por IA | POSPONER | El estado del arte cambia rápido; QuadriFlow y Instant Meshes cubren el caso |
| Comparar con las imágenes originales | INVESTIGAR | Render desde la vista estimada + IoU de silueta / diferencia perceptual (local, sin IA generativa) |
| Agentes CLI (B6.6) | REUTILIZAR | Añadir herramientas MCP: `analyze_mesh`, `repair_mesh`, `decimate`, `voxel_remesh`, `apply_brush_stroke` (opcional) |

## 9. Rendimiento y escalabilidad

**No se promete rendimiento sin benchmarks.** Escenarios de evaluación (10 k / 100 k / 500 k / 1 M / 5 M / 10 M triángulos) con métricas:
- FPS del visor.
- Latencia del pincel (puntero → píxel) y tiempo por dab.
- Tiempo de *refit* y subida a la GPU.
- RAM y VRAM (estimada a partir de los buffers).
- Remallado, decimación y UV.
- Coste del undo en MB y en ms.
- Estabilidad en sesiones de 30 min.

Hardware: RTX 50 (el del desarrollador), una GPU de 6–8 GB, Apple Silicon y una integrada Intel.

**Estimación de memoria [hipótesis]:** con posiciones, normales, color, máscara e índices, 1 M triángulos (~0,5 M vértices) ronda los **40–50 MB** de RAM más la VRAM equivalente, y 10 M unos **400–500 MB**. Viable en equipos medios para 1–5 M; 10 M requerirá degradación.

**Degradación controlada** (se integra en `shared/ai/compatibility.ts` como un perfil general):
- Límite de triángulos por perfil de hardware.
- Aviso y propuesta de decimar o remallar al superarlo.
- Desactivar sombras y MSAA durante el trazo.
- LOD de visualización para los objetos no activos.

## 10. Calidad, seguridad y testing

- **Geometría pura y testeable sin React ni Electron:** pinceles, análisis, reparación y diffs.
- **Tests geométricos con invariantes:** sin NaN, malla cerrada tras la reparación, simetría exacta y undo que restaura bit a bit.
- **Benchmarks reproducibles:** script con mallas sintéticas por tamaño y salida JSON comparada en CI nocturno.
- **Regresión visual:** capturas del visor con Playwright y comparación con un umbral.
- **Seguridad:**
  - Los binarios nativos se descargan con versión fija y suma de verificación, como uv.
  - Los procesos aislados se comunican por stdio con validación Zod.
  - Las mallas importadas tienen límites de tamaño.
- **Licencias:** extender la propuesta de política de licencias (evaluación de fotogrametría, F0) a dependencias npm, WASM y binarios, con atribución de meshoptimizer en los créditos.

## 11. Pruebas de concepto (F0)

| # | PoC | Objetivo | Métricas | Criterio de aceptación |
|---|---|---|---|---|
| 1 | Pincel Draw/Smooth interactivo | Validar la arquitectura de la sesión en el renderer | Latencia por dab y FPS a 100 k / 1 M / 5 M | ≥ 50 FPS y < 8 ms/dab con 1 M en GPU media |
| 2 | Selección por BVH | `shapecast` y *refit* parcial | ms por consulta y por *refit* | < 2 ms por dab con 1 M |
| 3 | Actualización parcial de GPU y normales | `addUpdateRange` frente a re-subida completa | ms por frame y ancho de banda | Subida proporcional al área tocada |
| 4 | Simetría | Dabs reflejados sin costuras | Error en el plano de simetría | Distancia < 1e-5 en una malla simétrica |
| 5 | Undo por diferencias | Diffs dispersos y consolidación | MB por trazo y ms de undo con 1 M | < 1 MB por trazo típico; undo < 50 ms |
| 6 | Remallado por vóxeles | SDF con BVH + SurfaceNets en worker | Tiempo y calidad con 3 resoluciones | < 3 s para 500 k de salida; salida *manifold* |
| 7 | Retopología automática | QuadriFlow / Instant Meshes / AutoRemesher como binarios | Tiempo, % de quads, huecos y cobertura por SO | Al menos un motor estable en Windows, macOS y Linux |
| 8 | Decimación con detalles | meshoptimizer WASM con atributos | Error de Hausdorff, tiempo y UV conservadas | 1 M → 50 k en < 2 s sin roturas de UV visibles |
| 9 | UV automáticas | `smartUnwrap` frente a xatlas | Distorsión, aprovechamiento y tiempo | Decidir con datos; mantener el propio si es competitivo |
| 10 | Pintura directa | Color de vértice con el motor de pinceles | Latencia | Igual que la PoC 1 |
| 11 | Motor geométrico externo | Protocolo stdio/JSON con binario nativo | Latencia de ida y vuelta y robustez a fallos | Cancelación < 1 s; un fallo no tumba la app |
| 12 | WASM / GPU | Núcleo caliente (SurfaceNets o smooth) en WASM y WebGPU compute | Aceleración frente a TS | Adoptar solo si mejora ≥ 3× |

## 12. ADR propuestos (se crearán como archivos al aprobarse)

- **ADR-P1 · Sesión de escultura mutable fuera del documento:** la malla esculpida vive en `SculptSession` (typed arrays in situ) y se consolida en un comando del documento al salir, guardar o cada N trazos.
- **ADR-P2 · Historial de escultura por diferencias:** pila propia, limitada en MB, con integración posterior opcional en el historial global.
- **ADR-P3 · Motor de pinceles y procesadores registrables:** contratos puros (`Brush`, `MeshProcessor`) registrados por la API de plugins; los internos usan la misma vía.
- **ADR-P4 · Dependencias geométricas:** meshoptimizer (MIT) y Manifold (Apache 2.0) como WASM; motores de quads como binarios gestionados; CGAL y R3F descartados.
- **ADR-P5 · Perfiles de rendimiento por hardware:** límites y degradación integrados en la evaluación de compatibilidad (principio 8).

## 13. Backlog técnico (propuesto para `docs/progress.md` tras la aprobación)

| ID | Tarea | Prioridad | Complejidad | Depende de | Riesgo | Aceptación |
|---|---|---|---|---|---|---|
| S0 | PoC 1–5 (sesión, BVH, GPU parcial, simetría, undo) | P0 | L | — | Rendimiento JS | Criterios de §11 |
| S1 | `SculptSession` + capa de visor in situ + MatCap + cursor | P0 | L | S0 | Sincronía con `SceneSync` | Esculpir 1 M a ≥ 50 FPS |
| S2 | Historial por diferencias + consolidación | P0 | M | S1 | Memoria | Undo/redo exacto; 1 paso global al salir |
| S3 | Motor de pinceles + 8 pinceles de la barra (Draw, Clay, Smooth, Flatten, Pinch, Inflate, Grab, Mask) + presión + simetría X/Y/Z | P0 | L | S1 | Calidad de los pinceles | Tests de invariantes; prueba con tableta |
| S4 | Decimación y LOD (meshoptimizer) = B10.1 | P0 | S | — | Atributos UV | PoC 8 |
| S5 | `analyzeMesh` + reparación + modo de vista de errores (y B14.1) | P0 | M | — | Casos raros | Mallas IA reales reparadas |
| S6 | Voxel remesh (SDF + SurfaceNets) | P1 | L | S0 PoC 6 | Signo en mallas abiertas | PoC 6 |
| S7 | Pinceles P1 (Crease, Carve, Scrape/Fill, Clay Buildup, Polish) + alphas + PolyGroups | P1 | M | S3 | — | Tests |
| S8 | Vertex paint | P1 | S | S3 | — | PoC 10 |
| S9 | Retopología en quads (motor nativo gestionado) = B10.2 | P1 | L | PoC 7 | Binarios por SO | PoC 7 |
| S10 | Proyección de detalles + baking normal/AO/curvatura = B7.3 | P1 | L | S4 | Rendimiento | Comparación visual |
| S11 | Herramientas MCP de procesamiento (analyze/repair/decimate/remesh) | P1 | S | S4–S6 | — | Tests de herramientas |
| S12 | Booleanas con Manifold (opción) | P2 | M | PoC | Tamaño del WASM | Salida *manifold* garantizada |
| S13 | Multiresolución / dyntopo (decisión tras la investigación) | P2 | XL | S1–S6 | Complejidad | Informe de la PoC |
| S14 | Pintura de texturas con capas = B8.2 | P2 | XL | B7.2 | GPU | — |

## 14. Roadmap adaptado

| Fase | Contenido | Relación con el plan actual |
|---|---|---|
| **F0 — Validación** | PoC 1–5 y 8 (y 6–7 en paralelo) | Antes de B9 |
| **F1 — Fundamentos** | S1, S2, S4, S5 | B9.1 (base), B10.1, B14.1 |
| **F2 — Escultura básica** | S3, S8 + atajos y UX | B9.1 |
| **F3 — Topología** | S6, S9, S13 (decisión) | B9.2, B10.2 |
| **F4 — Procesamiento profesional** | S10, S11, S12, LOD | B7.3, B6.6 |
| **F5 — Pintura y materiales** | S14, capas y máscaras | B8 |
| **F6 — IA avanzada** | Segmentación, simetrización, comparación con referencias | B6 |

## 15. Riesgos y limitaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Rendimiento JS insuficiente con 5–10 M | Alto | PoC 1 y 12; WASM/SAB solo si se demuestra la necesidad; límites por hardware |
| Complejidad de dyntopo y multires | Alto | Aplazadas tras la investigación; el remallado por vóxeles cubre la necesidad inicial |
| Memoria del historial | Alto | Diferencias más límite en MB (ADR-P2) |
| Binarios nativos por plataforma (quads) | Medio | Descarga gestionada con versión fija, opcional y con alternativa |
| Licencias de dependencias transitivas | Medio | Política de licencias (F0 de la evaluación de fotogrametría) |
| Calidad de pinceles «a la altura» del usuario profesional | Medio | Pruebas con artistas; ajustar curvas y presets |
| Tabletas y presión por SO | Bajo | Validación temprana (Windows Ink, macOS) |

## Fuentes

- SculptGL (MIT, archivado): https://github.com/stephomi/sculptgl · https://stephaneginier.com
- meshoptimizer (MIT): https://github.com/zeux/meshoptimizer · https://www.npmjs.com/package/meshoptimizer
- Manifold (Apache 2.0): https://github.com/elalish/manifold · https://www.npmjs.com/package/manifold-3d
- OpenVDB (Apache 2.0 desde la v12): https://github.com/AcademySoftwareFoundation/openvdb
- QuadriFlow (MIT): https://github.com/hjwdzh/QuadriFlow
- Instant Meshes: https://github.com/wjakob/instant-meshes
- AutoRemesher (MIT desde la 1.0): https://github.com/huxingyi/autoremesher
- libigl (MPL-2.0 + copyleft opcional): https://libigl.github.io/license
- CGAL (GPL/LGPL o comercial): https://www.cgal.org/license.html
- three-mesh-bvh (MIT, en el proyecto): https://github.com/gkjohnson/three-mesh-bvh
- Blender, resoluciones adaptativas (referencia funcional de dyntopo, voxel remesh y multires): https://docs.blender.org/manual/en/dev/sculpt_paint/sculpting/introduction/adaptive.html
