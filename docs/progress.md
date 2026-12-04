# Progreso de desarrollo — ForMax

> **Archivo de control.** Cualquier agente o persona que retome el trabajo empieza aquí:
> 1. Lee **▶ Punto de reanudación**.
> 2. Continúa por la primera tarea `[ ]` del bloque en curso.
> 3. Al terminar cada tarea: márcala `[x]`, actualiza el punto de reanudación y añade una línea al registro de sesiones.
>
> Leyenda: `[ ]` pendiente · `[~]` en curso / parcial · `[x]` hecho · `[-]` descartado (explicar por qué)

---

## ▶ Punto de reanudación

- **Bloque en curso:** B9 — Escultura (F0) y revisión de licencias
- **Siguiente tarea:** validar la escultura en el equipo del usuario (FPS y ms/pincelada en el visor con 100k–5M) Siguiente: B7.3 baking (normal/AO desde alta a baja con rayos) o B10.2 quads. `npm install` pendiente en Windows por la dependencia nueva `meshoptimizer`. La parte CPU de B9.0 está hecha (`src/geometry/sculpt`, [resultados](specs/sculpting-poc-results.md)); bancos con `node --import ./scripts/bench/register.mjs scripts/bench/sculpt-bench.mts <tris>`. Licencias: política y avisos hechos ([licensing.md](legal/licensing.md), ADR 0012); pendientes L2–L7 (proveedor por defecto sin restricciones, horneado propio sin nvdiffrast, licencia de Kivora, créditos, revisión legal). Pendiente de validar por el usuario en Windows: Copilot CLI (Claude Code ya probado), Hunyuan actualizado y Hunyuan Paint. B6.5.4 (rendimiento/VRAM) requiere su GPU. Después: B7.2 editor UV, B7.3 baking.
- **Notas para retomar:**
  - El núcleo (B1) está hecho: documento inmutable en `src/core/project`, comandos en `src/core/commands/scene-commands.ts`, historial en `src/core/history`, selección en `src/core/selection`. La UI accede vía `useDocumentStore` (`src/stores/document-store.ts`).
  - Toda acción de UI pasa por `executeCommand(id)`; los handlers se registran con `registerCommand` en `src/lib/commands/app-commands.ts`. Lo no implementado se registra en consola como "not implemented yet".
  - Visor: toda la lógica Three.js está en `ViewportEngine` (`src/engine/viewport/viewport-engine.ts`, sin React); `Viewport.tsx` solo lo conecta a los stores. Eventos del visor por `coreEvents` (`viewport:frame|view|projection`).
  - Atajos: keymap central en `src/lib/keymap/keymap.ts` (despachado por `use-global-shortcuts`).
  - Archivos: puente seguro `window.formax.fs` / `recent` / `app.getPaths` (main: `electron/main/ipc/fs.ts`). Flujo de proyecto en `src/lib/project/` (archivos, importar/exportar, versiones). Biblioteca en disco: `src/library/storage.ts` + `src/lib/library/library-service.ts`.
  - Diálogos modales globales por `useDialogStore` (confirmar, pedir nombre, cambios sin guardar, versiones) montados en `AppDialogs`. Avisos con `toast` de Kivora.
  - Comandos con argumento: `registerArgCommand('prefix', (arg) => …)` → `executeCommand('prefix:arg')`.
  - Modo edición: estado en `src/stores/edit-store.ts`, controlador en `src/lib/edit/edit-mode.ts` (cada edición = `replaceNodeMesh`, así deshacer funciona; si el documento cambia por deshacer, la malla editable se reconstruye). Motor: `EditOverlay` + picking + gizmo sobre la selección (`setEdit` en `ViewportEngine`).
  - Booleanas: `src/engine/csg/boolean.ts` (three-bvh-csg) + `src/lib/jobs/boolean-jobs.ts`. Modificadores no destructivos: `src/geometry/modifiers.ts` (espejo, subdivisión Loop), pila en `MeshNode.modifiers`, evaluados y cacheados en `SceneSync` (desactivados para el objeto en modo edición).
  - IA local **gestionada por la app** (el usuario no abre servidores): recetas de instalación en `electron/main/ai/runtime/models.ts`, instalador (`installer.ts`: uv → Python → venv → código → PyTorch CUDA → dependencias → pesos de Hugging Face, todo en `userData/ai/`) y motor (`engine.ts`: lanza el **script propio** del modelo, `resources/ai-engines/*_engine.py`, como proceso oculto persistente que habla JSON por líneas sobre stdio — contrato en `shared/ai/engine-protocol.ts`, ADR 0004 —, lo reutiliza y lo para al salir; registros en `userData/ai/logs/`). Eventos de generación por `ai:event` (etapas con progreso real y puntos intermedios) → `GenerationPreviewController` (`src/lib/ai/preview-controller.ts`) → `coreEvents` `ai:preview` → `GenerationPreview` en el motor (`src/engine/viewport/generation-preview.ts`) + `GenerationOverlay`. Gestor de modelos en la UI (`ModelsDialog`, IA › Modelos de IA…). Flujo `src/lib/ai/generate.ts`. **Sin verificar en una máquina real con GPU**: revisar recetas (paquetes, rutas de pesos `HY3DGEN_MODELS`, firma `callback` del pipeline de Hunyuan, `sample_sparse_structure`/`decode_slat` de TRELLIS) en la primera prueba.
  - **Cualquier equipo** (ADR 0005, principio 8 de AGENTS.md): hardware en `electron/main/system/hardware.ts` (IPC `app:get-hardware`), compatibilidad pura en `shared/ai/compatibility.ts`; cada receta declara `info.requirements`. Aplicarlo también a render, baking, escultura, etc.
  - Trabajos en segundo plano: `runJob(spec)` (`src/lib/jobs/queue.ts`, cola pura en `src/core/jobs`); cálculo pesado en workers con `runInWorker(task, payload, { signal, onProgress, transfer })` (`src/lib/jobs/worker-pool.ts`; tareas puras registradas en `src/workers/tasks.ts`). **Enviar siempre copias de mallas del documento** (`cloneMesh`) antes de transferir buffers.
- **Verificación:** `npm run typecheck` · `npm run lint` · `npm test`. En la VM de Claude ver *Entorno*.
- **Commits:** uno al cerrar cada bloque (o antes de cambios grandes). En la VM de Claude el hook de Husky no puede ejecutarse (binarios de Windows): validar con `node node_modules/@commitlint/cli/cli.js --edit <msg>` y hacer commit con `--no-verify`.

---

## Estado actual (hecho antes de este plan)

Shell de la aplicación (sin lógica de negocio):

- Electron: ventana sin marco, maximizada, preload seguro, IPC tipado (`shared/ipc`), protocolo `app://` para producción, icono propio.
- Next 16 + Kivora (tema mapeado a la paleta grafito) + i18n es/en.
- Pantalla de carga con pasos de arranque (`src/lib/boot`).
- Barra de título estilo VS Code (menús, buscador de comandos, toggles de paneles, controles de ventana).
- Barra de estado (espacio de trabajo, estadísticas de escena, procesos, IA, render, notificaciones).
- Workbench: barra de iconos → panel lateral por espacio de trabajo (12, declarativos en `src/workspaces/<id>/sidebar.ts`) + Biblioteca con colecciones (datos demo en memoria); visor 3D Three.js provisional con modos de sombreado; panel inferior (línea de tiempo funcional: reproducción, scrub, zoom, fotogramas clave en store); panel de opciones declarativo (`src/workspaces/<id>/options.ts`, valores en `options-store`).
- Campo numérico estilo Blender (`src/components/ui/NumberInput.tsx`).

---

## Plan por bloques

Orden pensado por dependencias: B1–B3 son la base de todo lo demás.

### B1 — Núcleo (TS puro, sin React/Three en `src/core`)
- [x] B1.1 Modelo de documento: `Project` → `Scene` → nodos (`Mesh`, `Light`, `Camera`, `Group`), transformaciones, materiales PBR, ids estables (`src/core/project`)
- [x] B1.2 Datos de malla serializables (posiciones, índices, normales, UV) + utilidades (`src/geometry/mesh`)
- [x] B1.3 Sistema de comandos con deshacer/rehacer y agrupación (`src/core/commands`, `src/core/history`)
- [x] B1.4 Selección (objetos; más adelante vértices/aristas/caras) y bus de eventos (`src/core/events`)
- [x] B1.5 Store de documento (Zustand) que expone el núcleo a la UI; deshacer/rehacer en barra de título, menú y atajos (Ctrl+Z/Y)
- [x] B1.6 Primitivas como comandos (cubo, esfera, cilindro, cono, toroide, plano) desde panel lateral y menú Añadir
- [x] B1.7 Tests unitarios del núcleo (Vitest) — 33 tests en `tests/unit`

### B2 — Motor del visor (`src/engine`)
- [x] B2.1 Sincronizar escena Three.js ← documento (añadir/quitar/actualizar nodos)
- [x] B2.2 Selección por clic (raycast) y resaltado — clic/Shift+clic, recuadro de selección (`BoxHelper`). Mejoras visuales movidas a B16.5
- [x] B2.3 Gizmos de transformación (mover/rotar/escalar) que generan comandos — `TransformControls`; herramienta activa de Modelado (W/G/R/S); ajuste y orientación desde Opciones › Pivote y ajuste; un arrastre = un paso de deshacer. Limitación: con varios objetos seleccionados solo mueve el activo
- [x] B2.4 Vistas (frontal/lateral/superior, perspectiva/ortográfica, encuadrar selección) — Num1/3/7 (+Ctrl opuestas), Num5, F; menú Ver y botón en la barra del visor
- [x] B2.5 Panel de opciones de Modelado → Transformación enlazado al objeto seleccionado — campos `vector3` con `bind` (posición, rotación en grados, escala, dimensiones)
- [x] B2.6 Outliner / jerarquía de escena (en panel lateral de Modelado) — selección, visibilidad, renombrar, plegar, arrastrar para reparentar, menú contextual, nuevo grupo
- [x] B2.7 Atajos de teclado globales (sistema central de keymaps) — `src/lib/keymap/keymap.ts` con ámbito por espacio de trabajo. Personalización por el usuario: B16.2

### B3 — Proyecto, archivos y biblioteca
- [x] B3.1 IPC de sistema de archivos seguro — `electron/main/ipc/fs.ts`: solo rutas elegidas en diálogos, recientes o `userData`; validación con Zod; escritura atómica (tmp + rename); recientes en `userData/recent.json`
- [x] B3.2 Formato de proyecto `.formax` — contenedor binario (`src/core/project/serialization.ts`); nuevo/abrir/guardar/guardar como (Ctrl+N/O/S/Shift+S); submenú Recientes; diálogo de cambios sin guardar (también al cerrar la ventana); avisos con `toast` de Kivora. Los recursos (texturas) se añadirán al bloque binario cuando existan (B8)
- [x] B3.3 Importar GLB/GLTF, OBJ, STL, PLY, FBX — `src/io/importers/import-model.ts` (Ctrl+I), un paso de deshacer. Texturas PBR importadas (bytes originales de glTF; resto vía canvas). Pendiente: varios materiales por malla, luces/cámaras/huesos del archivo (→ B8.1/B11)
- [x] B3.4 Exportar GLB/GLTF, OBJ, STL, PLY con perfiles (`src/io/exporters`, `src/io/profiles`; Ctrl+E y botón del espacio Exportación; exporta la selección o toda la escena). Pendiente: FBX, USD, 3MF (→ B14.2 para 3MF), Draco, incluir animaciones
- [x] B3.5 Biblioteca persistente en disco — `userData/library/index.json` + un `.formax` por asset; miniaturas renderizadas offscreen (`src/engine/thumbnails`); se carga al arrancar; añadir selección (cabecera y outliner), importar añade automáticamente; abrir/duplicar/renombrar/exportar/eliminar (con confirmación). Datos demo solo en navegador sin Electron
- [x] B3.6 Historial de versiones del proyecto — instantánea en cada guardado (`userData/versions/<projectId>/`, máx. 20); Archivo › Versiones… para restaurar (como cambios sin guardar)
- [x] B3.7 Importar nubes de puntos como objeto `points` (nodo propio + `scene.pointClouds`, datos en `src/geometry/points/point-cloud.ts`): PLY sin caras, `.xyz`/`.pts`/`.csv` (colores 0–255 normalizados) y primitivas de puntos glTF; se guardan en `.formax` (los archivos antiguos siguen abriéndose), se exportan a GLB/OBJ/PLY, tamaño del punto en Modelado › Nube de puntos, contador en el visor. Las herramientas de mallas las ignoran. Reconstrucción de superficie → B10.4

### B4 — Cola de trabajos y workers
- [x] B4.1 Cola de trabajos con progreso/cancelación (`src/core/jobs`) + UI (barra de estado con progreso medio, panel emergente con cancelar/limpiar, avisos)
- [x] B4.2 Workers — pool de Web Workers genérico con buffers transferibles y cancelación; primeras tareas: sombreado suave/plano y fusionar por distancia (Modelado › Limpieza). `utilityProcess` de Electron para procesos nativos (IA local) se hará en B6

### B5 — Modelado avanzado
- [x] B5.1 Estructura de malla editable y modo edición — polígonos con vértices soldados (`src/geometry/edit`), Tab, modos 1/2/3, overlay, picking, gizmo (G) sobre la selección
- [x] B5.2 Extruir (E), insertar cara (I), corte en bucle (Ctrl+R), eliminar (Supr). Biselar y cuchillo → B5.5
- [x] B5.3 Booleanas (unión/diferencia/intersección) — activo = A, resto = B; volumen verificado en tests
- [x] B5.4 Modificadores no destructivos (espejo, subdivisión) — pila por objeto en Opciones › Modificadores, aplicar a la malla
- [x] B5.5 Biselar (Ctrl+B en modo edición: aristas, o las de los vértices/caras seleccionados; ancho en Opciones; esquinas y extremos cerrados, malla cerrada y bien orientada en los tests) y cuchillo (K: corta caras entre los vértices seleccionados en orden). Atajos con contexto `when: 'editMode'` (fuera de edición Ctrl+B sigue alternando el panel). Pendiente → B16.5: bisel con varios segmentos y cuchillo interactivo dibujando en pantalla

### B6 — IA
- [x] B6.1 Arquitectura de proveedores y **gestor de modelos**: la app descarga, instala y ejecuta Hunyuan3D-2 mini y TRELLIS (experimental en Windows); remotos Tripo/Meshy/Rodin visibles como «pendiente de implementación». Pendiente de validar en un equipo con GPU NVIDIA
- [~] B6.2 Texto → 3D, imagen → 3D, multivista → 3D — hecho: imagen → 3D (Hunyuan3D-2, TRELLIS) y multivista (TRELLIS). Texto → 3D pendiente (los servidores locales no lo ofrecen; llegará con proveedores remotos o TRELLIS-text)
- [x] B6.3 Textura con IA — al generar (Hunyuan «Generar textura», TRELLIS siempre) y **sobre un modelo existente**: IA › «Texturizar la selección con IA» con la imagen de referencia → modelo gestionado **Hunyuan3D-2 Paint (turbo)** (`resources/ai-engines/hunyuan_paint_engine.py`, tarea `texture` del protocolo stdio). La malla viaja como GLB con modificadores aplicados, vuelve con UV y textura, se reajusta a su tamaño (`fitToBounds`) y se aplica en un paso de deshacer (`applyTexturedMesh`). Compila extensiones nativas: requiere NVIDIA + compilador de C++ + CUDA Toolkit 12, comprobados antes de instalar (paso «Compilando extensiones nativas»; en Windows dentro de `vcvars64`). Sin verificar en GPU real. Pendiente: PBR completo (Hunyuan3D-2.1 Paint) cuando haya VRAM
- [~] B6.6 **Agentes IA externos por MCP** (ADR 0006): Claude Code y Copilot CLI editan la escena con lenguaje natural mediante las herramientas de ForMax (`src/lib/agent/scene-tools.ts`, servidor MCP local en `electron/main/agent/`, puente stdio en `resources/agent-bridge/`); selector de motor en el panel del asistente; una sesión = un paso de deshacer. Pendiente: Codex vía `app-server`, herramientas de edición fina de malla e IA como herramientas, modo propuesta (aplicar/descartar). Probado con Claude Code en Windows (2026-12-03); Copilot CLI sin probar
- [x] B6.4 Asistente IA (panel, Ctrl+Shift+A) — local y sin modelo de lenguaje, funciona en cualquier equipo: sugerencias según la escena (escena vacía, malla pesada, sin UV, sin textura, nube de puntos, modelo de IA no instalado, sin guardar…) con botones de acción, y órdenes en lenguaje natural es/en → comandos (`src/ai/assistant/`: contexto, reglas e intenciones puras con tests; interfaz `AssistantProvider` lista para un proveedor LLM local o remoto). Nunca ejecuta nada sin un clic
- [ ] B6.5 Nube de puntos y visualización progresiva de la generación — especificación completa en [docs/specs/point-cloud-progressive.md](specs/point-cloud-progressive.md). **Empieza obligatoriamente por la auditoría y la propuesta técnica (fases 1–3) y espera la aprobación del usuario antes de escribir código.**
  - [x] B6.5.1 Auditoría del proyecto — ver [point-cloud-proposal.md](specs/point-cloud-proposal.md) (motor `ViewportEngine`/`SceneSync`, modos de sombreado, flujo `src/lib/ai/generate.ts`, IPC de progreso `ai:progress`, motores gestionados en `electron/main/ai/runtime`) y capacidades reales de Hunyuan3D-2 y TRELLIS (¿exponen geometría intermedia: latentes, vóxeles dispersos, gaussianas?)
  - [x] B6.5.2 Propuesta técnica (aprobada): estrategia (real / derivada / partículas visuales / híbrida), contrato tipado proveedor → visualización, dependencias, riesgos (GPU/VRAM compartida con la IA), plan y criterios de aceptación → **aprobación del usuario**
  - [x] B6.5.3 Implementación: contrato `shared/ai/engine-protocol.ts` + `ProviderCapabilities`; capa `GenerationPreview` (un `THREE.Points` con shader, buffers preasignados, máx. 200 k puntos; modo visual guiado solo por progreso real, modo geometría con vóxeles/gaussianas reales, transición a la superficie de la malla final con `MeshSurfaceSampler` y desvanecido); `GenerationOverlay` (etapa, % solo si es real, «visual» vs «geometría real»); motores stdio propios para Hunyuan3D-2 (callback por paso) y TRELLIS (vóxeles + gaussianas); se eliminan los adaptadores HTTP y `@gradio/client` (ADR 0004). Pendiente: fijar el commit del código de los modelos en las recetas y limitar los FPS del visor durante la inferencia.
  - [ ] B6.5.4 Verificación (en el equipo del usuario con GPU): fluidez, consumo de CPU/GPU/RAM/VRAM, liberación de recursos, regresiones, tests
- [x] B6.7 **Modelo de lenguaje local del asistente**: llama.cpp (`llama-server`, MIT) + Qwen2.5-1.5B-Instruct Q4_K_M (Apache 2.0) en `userData/ai/llm` (`electron/main/ai/llm/llm.ts`): build según el equipo (CPU, Vulkan, Metal), descarga verificada (SHA-256 fijado del runtime; tamaño + SHA-256 de Hugging Face del modelo), servidor solo en 127.0.0.1. Al iniciar se comprueba y, si falta, se descarga como trabajo en la cola (Ajustes › IA: descarga automática, descargar/eliminar). El asistente local lo usa con las herramientas de escena (sin captura del visor) y un paso de deshacer por turno; mientras no está, responde el asistente por reglas

### B7 — UV y texturas
- [~] B7.1 Desplegado automático/inteligente y por costuras — hecho: **desplegado inteligente** (`src/geometry/uv/unwrap.ts`: islas por ángulo de normales, proyección plana, rotación a la caja mínima, empaquetado con margen, separación de vértices en los bordes de isla; en worker) y **empaquetar islas**; vista «UV (cuadros)» para revisar el desplegado (B16.6). Falta: desplegado por costuras (marcar costuras → B7.2) y proyectar desde la vista
- [~] B7.2 Editor UV (islas, empaquetado, atlas) — hecho: panel junto al visor en «UV y texturas» (`src/components/uv/UvEditor.tsx`, lienzo imperativo `src/engine/uv/uv-canvas.ts`, operaciones puras `src/geometry/uv/island-ops.ts`): ver el desplegado sobre la casilla 0..1, seleccionar islas (Shift añade), arrastrar (Ctrl ajusta a 1/64), girar 90°, voltear, escalar, empaquetar, zoom y desplazamiento, % de espacio usado; cada edición es un paso de deshacer. Falta: costuras manuales (marcar en 3D + desplegar por costuras), resaltar en el visor 3D las islas seleccionadas, ver la textura de fondo
- [x] B7.3 Baking (normal, AO…) — mapas de normales (espacio tangente, convención OpenGL) y oclusión ambiental desde la malla detallada a la simplificada con UV («seleccionados a activo»; con un solo objeto, su propia AO): BVH propio `src/geometry/spatial/bvh.ts`, `src/geometry/bake/bake.ts` por franjas en varios workers, dilatación de bordes, PNG al material (copia si está compartido), un paso de deshacer. 1024 px: normales ~3 s, AO 16 muestras ~10 s con 3 workers (VM). Pendiente: curvatura, altura, sustituir `to_glb` de TRELLIS (L3)

### B8 — Pintado y materiales
- [x] B8.1 Editor de material PBR enlazado al objeto — hecho: texturas en el documento (`scene.textures`, `TextureAsset` con los bytes de la imagen; mapas albedo/normal/roughness/metallic/AO/emisión en `PbrMaterial.maps`), decodificadas en segundo plano por `SceneSync`, guardadas en `.formax`, exportadas en GLB. **Editor de material** hecho (Pintado y materiales › Material, `src/components/options/MaterialField.tsx`): color base, metálico, rugosidad, emisión e intensidad del material del objeto activo (cada arrastre es un paso de deshacer), aviso si el material es compartido, y los 7 mapas con miniatura, cargar desde imagen (PNG/JPEG/WebP, se comprueba que decodifica; si el material es compartido se copia para este objeto) y quitar
- [x] B8.2 Pintado 3D sobre el modelo con capas y máscaras — **núcleo hecho** (`src/geometry/paint/paint-session.ts`, puro, con tests): pincel esférico en espacio del objeto que rasteriza en UV los triángulos cercanos (consulta `trianglesNearSphere` del BVH), cada texel con su posición 3D, cobertura conservadora en costuras UV, opacidad por trazo (sin acumulación), borrar al estado inicial, rellenar, cuentagotas, deshacer por teselas de 64×64 con límite de memoria y exportación con margen de 4 texels en los bordes de las islas (sin tocar texels ajenos). Medido en Node (CPU de la VM): 40 k triángulos y 1024 px → 0,2–3,4 ms por toque según el radio; 640 k y 2048 → 0,2–19 ms; 2 M y 2048 → 0,1–42 ms con pincel muy grande (25 % del objeto). **Modo pintar hecho** (`src/lib/paint/paint-mode.ts`, `src/engine/viewport/paint-controller.ts`): en Pintado y materiales, con una malla con UV seleccionada, se pinta directamente en el visor (cursor en anillo sobre la superficie, rayo con el BVH de la sesión, presión de tableta, Ctrl borra, Alt orbita). Herramientas pincel, borrador, relleno y cuentagotas; canales color, rugosidad, metálico y emisión; tamaño, dureza, opacidad y resolución nueva (1024/2048/4096). La textura viva se sube por rectángulos (`copyTextureToTexture`). El canal empieza con el mapa actual por el factor del material y al escribir el factor queda neutro, así que entrar a pintar no cambia el aspecto (`paint-base.ts`, con tests). Ctrl+Z deshace trazos y después el historial; un comando «Pintar» con el PNG al salir, cambiar de objeto o canal, guardar, exportar o lanzar un agente. Decisiones sin consultar: se pinta sobre la malla sin modificadores (aviso si los tiene); normales y altura no se pintan aún; clonar y difuminar quedan pendientes (aviso). **Capas y máscaras hechas** (`src/geometry/paint/layer-stack.ts`, con tests): base opaca + capas con alfa (opacidad, visibilidad, fusión normal/multiplicar/sumar, subir/bajar, renombrar, eliminar) y máscara en grises por capa (el pincel oculta, el borrador vuelve a mostrar); cada capa es una sesión que comparte BVH y cobertura UV, deshacer en un único orden para todas, composición solo del rectángulo cambiado. Se guardan en el material (`paintLayers` por canal: base, capas y máscaras como PNG) junto al mapa aplanado, que es lo que usan visor y exportación; un mapa nuevo para el canal descarta sus capas; la recogida de texturas las respeta. Panel «Capas» en Pintado y materiales. Pendiente: validarlo en el equipo del usuario

### B9 — Escultura
> Plan aprobado: [evaluación de escultura](specs/sculpting-evaluation.md) · ADR 0007–0011. Cada tarea tiene sus criterios de aceptación en el informe (§11 y §13).
- [~] B9.0 **F0 — PoC** (parte CPU hecha: [resultados](specs/sculpting-poc-results.md); falta FPS y GPU parcial, se miden en S1) (código aislado en `src/geometry/sculpt` + bancos de pruebas, sin UI definitiva): PoC 1 pincel Draw/Smooth · PoC 2 selección por BVH y *refit* · PoC 3 actualización parcial de GPU y normales · PoC 4 simetría · PoC 5 deshacer por diferencias · PoC 8 decimación (meshoptimizer). Informe de resultados en `docs/specs/sculpting-poc-results.md`
- [~] B9.1 S1 `SculptSession` + capa del visor in situ + MatCap + cursor del pincel — hecho (`src/engine/viewport/sculpt-layer.ts`, `src/lib/sculpt/sculpt-mode.ts`); falta validarlo y medir FPS/GPU en el equipo del usuario (contador en el visor)
- [~] B9.2 S2 historial por diferencias + consolidación en un comando — hecho: Ctrl+Z deshace trazos y después el historial; un comando «Esculpir» al salir, cambiar de objeto, guardar, exportar o lanzar un agente (`flushPendingEdits`). Falta validación del usuario
- [~] B9.3 S3 motor de pinceles + Draw, Clay, Smooth, Flatten, Pinch, Inflate, Grab, Mask + presión + simetría X/Y/Z — hechos Draw, Clay, Smooth, Flatten, Pinch, Inflate, Grab (arrastre en un plano frente a la cámara, selección congelada) y Mask (pincel + invertir/quitar, se ve más oscura), presión de tableta, simetría X/Y/Z (opciones), solo caras frontales, Shift = suavizar, Ctrl = invertir. La máscara vive en la sesión (no se guarda en el documento). Falta validación del usuario
- [ ] B9.4 S7 pinceles P1 (Crease, Carve, Scrape/Fill, Clay Buildup, Polish) + alphas + grupos de polígonos
- [ ] B9.5 S8 pintura de color de vértice
- [x] B9.6 S6 remallado por vóxeles (SDF + SurfaceNets en worker) — PoC 6: `src/geometry/remesh/voxel-remesh.ts` (número de giro → une piezas solapadas, distancias solo donde SurfaceNets las lee, rejilla desplazada para evitar vértices coincidentes, límite de vóxeles que agranda el tamaño si hace falta). 488k → 385k triángulos en 3,1 s en la VM de 2 núcleos, cerrada, error de volumen 0,01 %. Escultura › Remallar, Retopología › Remallar con vóxeles, Impresión 3D › Vaciar (cáscara del SDF), herramienta MCP `voxel_remesh`. Se pierden las UV
- [ ] B9.7 S13 multiresolución / topología dinámica: decisión tras investigar

### B10 — Retopología y optimización
- [x] B10.1 Reducir polígonos (decimate), LOD — S4, meshoptimizer (ADR 0010): `src/geometry/optimization/decimate.ts` en el worker (tareas asíncronas), Retopología › Reducir polígonos y LOD (conservar %, UV, bordes; LOD ocultos «_LODn» que se exportan en glTF/GLB), «Reducir polígonos» automático tras generar con IA, herramienta MCP `decimate`. Dependencia `meshoptimizer` añadida a package.json (ejecutar `npm install` para actualizar el lock)
- [ ] B10.2 Remallado en quads automático — S9, binario nativo gestionado tras PoC 7
- [x] B10.5 S5 `analyzeMesh` + reparación automática (sirve a B14.1): `src/geometry/repair` (topología soldada por posición, las costuras UV no cuentan como agujeros), agujeros, aristas abiertas/no manifold, caras invertidas, degenerados, piezas sueltas, cerrada, volumen; reparación (degenerados y duplicados, piezas < 1 %, orientación coherente y hacia fuera, cierre de agujeros ≤ 64 aristas). Impresión 3D › Comprobaciones con informe y botón Reparar; herramientas MCP `analyze_mesh` y `repair_mesh`. Pendiente: modo de vista que resalte los errores
- [x] B10.6 S11 herramientas MCP de procesamiento — `decimate`, `analyze_mesh`, `repair_mesh`, `print_check`, `voxel_remesh`
- [ ] B10.7 S12 booleanas con Manifold (opción, tras PoC)
- [ ] B10.3 Retopología manual
- [ ] B10.4 Reconstrucción de superficie desde nube de puntos y comparación original/optimizado — relacionado con B6.5

### B11 — Rigging
- [x] B11.1 Esqueletos y huesos, modo pose — huesos como nodos de la escena (`armature` y `bone`, el hueso apunta a +Y local y mide `length`), así esquema, selección, gizmo, claves y exportación sirven igual; matemáticas puras en `src/geometry/rig/rig.ts` (de cabeza/cola a transformación local y vuelta, con tests). Añadir esqueleto/hueso (hijo en la punta del seleccionado), longitud en el panel «Hueso», reflejar .L→.R, huesos dibujados encima de la malla y con prioridad al hacer clic; herramienta «Posar» = gizmo de rotación. El gizmo ahora también funciona en Animación y Rigging (mover por defecto)
- [~] B11.2 Rig automático humanoide — hecho: 19 huesos ajustados a las medidas del modelo seleccionado (brazos en T si es más ancho que 0,6× su altura, si no colgando; lado izquierdo = +X mirando a +Z). **Ajuste a la malla** (`src/geometry/rig/fit.ts`, con test): cada articulación va al centro de la sección de la malla en su sitio (franjas horizontales para columna y piernas, verticales a lo largo del brazo en pose T; el centro del contorno, no la media, para que la cara o los dedos no tiren de ella; base del cráneo detrás de la cara). Probado con el FBX del usuario (BaseMesh_Man_Simple, 3ds Max 2014): piernas corregidas de ±16 a ±10 cm, brazos 5 cm más bajos, cuello recto; vincular calcula 27 336 vértices en 70 ms y doblar el codo izquierdo mueve solo antebrazo y mano. **Dedos, dedos del pie y nombres para motores** (`src/geometry/rig/hand.ts`, `naming.ts`, con tests): con «Huesos de dedos» cada mano lleva 15 huesos (3 por dedo y pulgar, como el humanoide de Unity/Unreal) ajustados a la malla (los 4 dedos se agrupan a lo ancho de la palma y se siguen hacia fuera, el pulgar es lo que queda delante del índice; con muy pocos vértices, proporciones de plantilla) y la mano termina en los nudillos; un hueso `Toes` por pie desde la bola del pie. La muñeca ahora se busca donde el antebrazo empieza a ensancharse (antes caía en los nudillos) y el codo a algo más de la mitad hombro→muñeca. «Nombres de huesos»: ForMax/Blender (`UpperArm.L`), Mixamo/Unity (`LeftArm`, `LeftHandIndex1`; el avatar Humanoid de Unity los reconoce) o Unreal (`upperarm_l`, `index_01_l`). Pesos: un hueso más de 1,4× lejos que el más cercano no recibe peso (el talón ya no sigue a los dedos del pie). Probado con el FBX del usuario: 51 huesos en ~0,1–0,2 s, pesos de 27 336 vértices en ~110 ms; doblar el índice mueve solo el índice y el borde de la palma, el meñique (más corto) termina donde la malla. Falta: cuadrúpedo y ajuste por IA
- [~] B11.3 Pesos automáticos y weight painting, IK — hechos los **pesos automáticos y la piel**: «Vincular malla» calcula pesos por distancia a cada hueso con suavizado sobre la malla soldada (las costuras UV no se abren), 4 influencias por vértice (`src/geometry/rig/weights.ts`, con tests); los pesos y las matrices de enlace van en `scene.skins` (binario dentro del `.formax`) y la malla se muestra como `SkinnedMesh` atada a los huesos reales, así posar o animar la deforma y el GLB la exporta con su esqueleto (comprobado en un test con three.js). Desvincular y «Volver a la pose de reposo» (los huesos guardan su pose al vincular). Decisiones: con modificadores se vincula la malla original; «Difusión de calor» y «Pesos con IA» se muestran como pendientes. Falta: weight painting e IK

### B12 — Animación
- [x] B12.1 Fotogramas clave por propiedad/objeto conectados a la línea de tiempo: claves de posición, rotación y escala por objeto en `scene.animation` (`src/core/animation/animation.ts`, puro, con tests; se guardan en `.formax`, se limpian al borrar objetos). K o el rombo de la línea de tiempo insertan/borran la clave de la selección en el fotograma actual; los rombos se arrastran para mover claves (se aplica al soltar, un paso de deshacer). El visor muestra la pose del fotograma actual sin tocar el historial y el panel de transformación sus valores. Decisión: editar un objeto ya animado (gizmo o panel) escribe la clave del fotograma actual, igual que con auto-clave, para que la animación no lo devuelva a su sitio. **Exportación**: GLB/GLTF incluyen la animación como un clip (`src/io/exporters/animation-clip.ts`): cada objeto animado se muestrea una vez por fotograma entre su primera y última clave, con el fps y el inicio de la línea de tiempo, rotación en cuaterniones; así bézier y suavizado llegan exactos a Unity, Unreal o Godot
- [x] B12.2 Interpolación y editor de curvas — interpolación por clave: bézier con tangentes automáticas sin sobrepasar extremos, lineal y constante, más suavizado (entrada, salida, ambos). **Editor de curvas** (`CurveEditor.tsx`, vista «Curvas» de la línea de tiempo o herramienta Curvas): cada componente animado como curva con su color (rotación en grados), canales que se ocultan, arrastrar una clave en vertical cambia su valor (un paso de deshacer), y la clave elegida cambia de interpolación y suavizado; clic en vacío mueve el cabezal; doble clic encaja
- [ ] B12.3 Animación con IA / captura de movimiento

### B13 — Renderizado
- [~] B13.1 Entorno HDRI, luces, cámaras — hecho: añadir luz puntual, sol, foco, iluminación de tres puntos (grupo con principal, relleno y contraluz) y cámara desde la vista actual (menú Añadir y barra de Renderizado); iconos en el visor para verlas y seleccionarlas (no se exportan); luz de entorno de estudio procedural (RoomEnvironment de three, sin archivos) con intensidad, también en el modo «Iluminado» del visor; si el documento tiene luces, las de serie se apagan. apartado «Luz o cámara seleccionada» en Renderizado (color e intensidad de la luz, ángulo de visión de la cámara). Decisión: «HDRI» usa ese estudio procedural; cargar un archivo .hdr propio queda pendiente
- [~] B13.2 Render final (rasterizado y trazado de rayos), imagen y giro 360° — hecho el rasterizado (`src/engine/viewport/final-render.ts`): renderizador WebGL propio (el visor no parpadea), desde la cámara seleccionada o la primera de la escena o la vista, resolución elegida (limitada por la GPU), ACES con exposición, sombras suaves, entorno, fondo de entorno/color/transparente, más de 4 muestras = supersampling ×2; imagen PNG y giro 360° en vídeo WebM (MediaRecorder, 30 fps, 6 s por vuelta), como trabajo en la cola con progreso y cancelar. Falta: trazado de rayos (pide una dependencia: three-gpu-pathtracer, MIT; se evaluará)

### B14 — Impresión 3D
- [x] B14.1 Comprobaciones (manifold, grosor, voladizos): `src/geometry/print/print-checks.ts` sobre la pieza en espacio mundo (`src/core/project/world.ts`), voladizos por ángulo (sin contar lo apoyado en la cama), paredes finas con rayos hacia dentro (rejilla de triángulos propia), informe en el panel; herramienta MCP `print_check`
- [~] B14.2 Reparación automática, escalado y vaciado; exportar STL/3MF — hechos reparación (B10.5), «Hacer sólido» (cierra todos los agujeros) y «Escalar al tamaño» (mm, uniforme, apoyado en la cama, un paso de deshacer). Exportar 3MF hecho (`src/io/exporters/threemf.ts` + ZIP propio sin dependencias, mallas soldadas, mm, Z arriba; perfil de impresión por defecto). Vaciado hecho con B9.6

### B15 — Diseño 2D
- [x] B15.1 Lienzo 2D con capas y herramientas de dibujo: lienzos en el documento (`scene.canvases`, capas como PNG), editor superpuesto al visor (que deja de dibujar), desplazar y zoom, pincel con presión, borrador, relleno con tolerancia, formas (rectángulo, elipse, línea), texto, cuentagotas, capas con opacidad/fusión/orden, Ctrl+Z por trazos, importar imagen, exportar PNG y «Usar como textura» del objeto; un comando «Editar lienzo» al salir o guardar. Pendiente: recortar y validación del usuario
- [ ] B15.2 Hojas de sprites y exportación de imágenes

### B16 — Experiencia general
- [x] B16.1 Paleta de comandos (Ctrl+Shift+P o F1, y el buscador de la barra de título): reúne los menús, «Ir a» cada espacio de trabajo, las herramientas y acciones de cada barra lateral y los botones del panel de opciones; solo lista comandos con implementación. Búsqueda difusa propia sin dependencias (`src/lib/commands/fuzzy.ts`, sin acentos ni mayúsculas, por palabras, resalta lo encontrado), orden en `palette-rank.ts` con los usados recientemente primero; atajo de cada comando sacado del keymap; al elegir una herramienta de otro espacio cambia a él
- [x] B16.2 Preferencias (idioma, tema, atajos, rutas, modelos IA) — modal de Ajustes (engranaje de la barra de actividad, Ctrl+, , menú): buscador, secciones General, Apariencia (tamaño con zoom nativo, color de acento, reducir animaciones), Visor 3D (valores al abrir), Escultura (memoria de deshacer, aviso de malla pesada), IA y agentes, Rendimiento (hilos), Atajos (consulta del keymap), Datos (carpeta, recientes), Acerca de; `userData/settings.json` validado con Zod (`src/lib/settings`). **Editar atajos** hecho: en Ajustes › Atajos cada atajo se cambia con un clic y la nueva combinación (Esc cancela), se puede desactivar o volver al de fábrica, aviso de choques solo en contextos que se solapan, nombre legible de cada comando; los cambios se guardan en `settings.json` (`keyOverrides`) y los menús, la paleta y la barra de título muestran las teclas en uso (`shortcutFor`). **Tema claro** hecho: Ajustes › Apariencia › Tema (oscuro, claro, como el sistema, que se sigue en vivo); los colores sueltos de `globals.css` pasaron a variables semánticas (`--ok`, `--warn`, `--danger`, `--viewport-bg`, `--overlay-bg`…) que el tema claro redefine; Kivora y los avisos cambian de modo; el visor 3D, el editor UV y la línea de tiempo toman su paleta de `src/engine/theme/palette.ts` y se repintan al cambiar tema o acento
- [x] B16.3 Notificaciones y toasts: todos los avisos pasan por `src/lib/notify/toast.ts` (misma API que el de Kivora; una regla de ESLint impide importar el original) y quedan en el historial de la campana de la barra de estado (contador de no leídos, hora relativa, quitar/vaciar; se marcan leídos al abrir; solo la sesión actual). Aviso del sistema operativo (`src/lib/notify/desktop.ts`, API Notification de Electron, sin IPC nuevo) cuando termina o falla una tarea de más de 10 s, se genera un modelo o se texturiza con IA y la ventana no tiene el foco; se puede desactivar en Ajustes › General
- [x] B16.4 Persistencia de la distribución de paneles y estado de UI: paneles visibles, vista de la barra lateral y último espacio de trabajo en `userData/ui-state.json` (`src/lib/layout`), tamaños con el autoguardado de los grupos redimensionables; ajuste «Espacio al abrir → El último que usé» (por defecto); «Restablecer distribución» (menú, paleta y Ajustes › Datos) vuelve a los paneles y tamaños iniciales. Se quitó «Guardar distribución»: ahora es automático
- [x] B16.5 Mejoras del visor: contorno de selección real (outline pass), selección por recuadro, gizmo que mueva toda la selección múltiple, gizmo de orientación de vista (ejes) — **hechos el contorno** (`src/engine/viewport/selection-outline.ts`: máscara plana de las mallas seleccionadas por capas + una pasada de bordes, sin compositor; activo en tono más claro, color de acento de Ajustes; cajas solo para luces, cámaras y nubes de puntos) **y los ejes de orientación** (ViewHelper de three arriba a la derecha, clic en un eje para mirar por él; no entran en capturas ni miniaturas); **selección por recuadro** con Ctrl + arrastrar (Mayús añade): objetos con algún vértice dentro (muestreo en mallas enormes), y en modo edición vértices, aristas con ambos extremos o caras con el centro dentro; atraviesa lo que tape, como el modo rayos X de Blender (`src/geometry/select/box-select.ts`, puro y con tests). y **gizmo para la selección múltiple**: con varios objetos el gizmo va a un pivote en el centro de la selección, girado como el objeto activo; mover, girar o escalar se aplica a todos en espacio mundo y se devuelve al espacio de cada padre (los hijos de un padre seleccionado no se transforman dos veces); un solo paso de deshacer por arrastre (`setTransforms`)
- [x] B16.6 Modos de visualización adicionales: **nube de puntos y UV (cuadros) hechos** (los vértices de las mallas como puntos, compartiendo su geometría en la GPU); **rayos X hecho**: interruptor (Alt+Z, botón del visor, menú Ver) que vuelve translúcidas las superficies en los modos sombreados conservando el modo elegido (copias por malla en `applyShading`, sin escribir profundidad); no aplica a puntos ni alambre

### B17 — Plugins
- [ ] B17.1 API de plugins y cargador; mover herramientas internas a plugins integrados

### B18 — Calidad y distribución
- [ ] B18.1 Tests E2E (Playwright)
- [ ] B18.2 Empaquetado (instalador Windows/macOS/Linux) y auto-actualización
- [~] B18.3 CI — flujo de GitHub Actions (`.github/workflows/ci.yml`): lint, comprobación de tipos y tests unitarios en Linux y Windows en cada push a main y en cada pull request, sin secretos ni descarga del binario de Electron. Falta: ver la primera ejecución en GitHub (no se ha hecho push desde aquí) y, más adelante, construir instaladores (B18.2)

---

## Entorno y notas técnicas

- **Instalar dependencias en Windows** (`npm install` en `F:\personal\formax`), no en la VM Linux de Claude: Electron y binarios nativos deben ser de Windows. Desde la VM solo `npm install --package-lock-only` para actualizar `package.json`/lock.
- En la VM: `node_modules/.bin/*` no funcionan (shims de Windows); usar `node node_modules/<pkg>/bin/<cli>.js`.
- Kivora no está en `node_modules` hasta que se instala en Windows; para typecheck en la VM existe una copia en `$HOME/kv` y `$HOME/kv/tsconfig.check.json` (se pierde entre sesiones; recrear con `npm install @kivora/nextjs` en una carpeta temporal si hace falta).
- **Dependencias nuevas sin instalar en Windows:** tras `git pull`/al retomar, el usuario debe ejecutar `npm install` (últimas: `three-bvh-csg`, `three-mesh-bvh`, `@gradio/client`). En la VM, las copias auxiliares `$HOME/kv` (typecheck, alias `three-bvh-csg` en `tsconfig.check.json`) y `$HOME/vt` (tests: `three`, `@types/three`, `three-bvh-csg`, `three-mesh-bvh`, `vitest`) deben tenerlas.
- **Typecheck de Electron en la VM:** `node node_modules/typescript/bin/tsc -p $HOME/kv/tsconfig.electron.check.json` (mapea `@gradio/client` a la copia en `$HOME/gc`).
- **Tests en la VM:** las dependencias del proyecto son de Windows; Vitest se ejecuta desde una copia en `$HOME/vt` con `node node_modules/vitest/vitest.mjs run --config vitest.config.mjs` (config que apunta a `~/mnt/formax`, alias `@`, `@shared` y `vitest`). Si no existe, recrear: `npm install vitest` en `$HOME/vt` y copiar el alias de `vitest.config.ts`.
- **Reglas de arquitectura comprobables** (deben salir vacías):
  - `grep -rnE "from '(react|three|@kivora|zustand)|from '@/(components|stores|hooks|i18n|lib|io|engine)" src/core src/geometry src/workers`
  - `grep -rnE "from '(react|@kivora|zustand)|from '@/(components|stores|hooks|i18n|lib)" src/engine src/io`
- La verificación completa tarda: en la VM lanzar typecheck, lint y tests en comandos separados (límite de 180 s por comando).
- Next 16 tiene cambios incompatibles: leer `node_modules/next/dist/docs/` antes de usar APIs nuevas.

## Decisiones

- Ver `docs/decisions/` (ADR). Registrar ahí cualquier decisión de arquitectura nueva.

## Registro de sesiones

| Fecha | Qué se hizo | Commit |
|---|---|---|
| 2026-12-03 | Shell completo de la UI (ver *Estado actual*) y creación de este plan | `71ffacf` |
| 2026-12-03 | B1 completo (documento, comandos, historial con agrupación, selección, store, primitivas, 33 tests) + B2.1 (visor dibuja el documento) + parte de B2.2/B2.4/B2.7 | `71ffacf` |
| 2026-12-03 | B2 completo: `ViewportEngine`, gizmos, vistas y proyección, transformación enlazada al panel, outliner, keymap central (36 tests) | `7e7d05a` |
| 2026-12-03 | B3 completo: IPC de archivos seguro, formato `.formax`, abrir/guardar/recientes, aviso de cambios sin guardar, importar/exportar con perfiles, biblioteca en disco con miniaturas, versiones (51 tests) | `713db84` |
| 2026-12-03 | Colecciones de la biblioteca con icono y color personalizables (diálogo crear/editar) | `fc7269d` |
| 2026-12-03 | B4 completo: cola de trabajos + panel, pool de workers, limpieza de malla en segundo plano (61 tests) | `25b1ebb` |
| 2026-12-03 | B5 (parcial): malla editable + modo edición (vértices/aristas/caras), extruir, insertar, corte en bucle, eliminar (68 tests) | `db49abf` |
| 2026-12-03 | B5 completo: booleanas (three-bvh-csg), modificadores espejo/subdivisión no destructivos (75 tests) | `0ac6afb` |
| 2026-12-03 | B6 (parcial): IA local Hunyuan3D-2 y TRELLIS (imagen y multivista → 3D), proveedores remotos como pendientes, estado de conexión | `15ddfad` |
| 2026-12-03 | Modelos de IA descargados y ejecutados por la app (gestor de modelos, instalador con uv, motor en proceso oculto) en lugar de servidores manuales | ver `git log` |
| 2026-12-03 | Primera prueba real (RTX 5070): PyTorch cu128 (Blackwell sm_120), `transformers<5` (DINOv2 de Hunyuan), revisión de receta → estado «necesita actualizarse» con reparación in situ, causa real del fallo del motor en el error; `THREE.Timer` en lugar de `Clock` | ver `git log` |
| 2026-12-03 | Evaluación de fotogrametría (informe, sin código) + B6.6 agentes CLI por MCP: herramientas de escena, grupo de deshacer, servidor MCP local con token, puente stdio, lanzador sin shell para Claude Code / Copilot CLI (151 tests) | ver `git log` |
| 2026-12-03 | B7.1 desplegado UV inteligente + empaquetar islas (worker) + vista UV de cuadros; el asistente lo ofrece (139 tests) | ver `git log` |
| 2026-12-03 | B5.5 bisel y cuchillo + atajos de paneles (Ctrl+B/J/Alt+B, Ctrl+Shift+A) que estaban anunciados pero sin registrar (133 tests) | ver `git log` |
| 2026-12-03 | B6.4 asistente IA local (sugerencias según la escena + órdenes en lenguaje natural es/en) (126 tests) | ver `git log` |
| 2026-12-03 | B6.3 texturizar con IA un modelo existente (Hunyuan3D-2 Paint gestionado, comprobación de compilador/CUDA Toolkit, paso de compilación, reajuste y deshacer) (115 tests) | ver `git log` |
| 2026-12-03 | Texturas en el documento (importar sin recomprimir, mostrar, guardar, exportar) — requisito de B6.3 (112 tests) | ver `git log` |
| 2026-12-03 | B3.7 nubes de puntos (importar PLY/XYZ/PTS/CSV/glTF, guardar, exportar, tamaño) + B16.6 modo de visualización nube de puntos (107 tests) | ver `git log` |
| 2026-12-03 | Cualquier equipo (ADR 0005): detección de hardware, compatibilidad por modelo (ok/limitado/no compatible con motivos), PyTorch según GPU (CUDA 12.8/12.6, ROCm, MPS, CPU), «Tu equipo» en el gestor de modelos, instalador que no instala lo incompatible | ver `git log` |
| 2026-12-03 | B6.5.3: visualización progresiva de la generación (capa de puntos en el visor, motores stdio propios con progreso/geometría reales, overlay de estado) (84 tests) | ver `git log` |
| 2026-12-03 | Evaluación de escultura aprobada: ADR 0007–0011, backlog B9/B10 reorganizado; arreglo del panel del asistente (efecto que devolvía la promesa de `scrollIntoView`); pestañas de entrada de IA según el modelo | ver `git log` |
| 2026-12-03 | Revisión de licencias: política (ADR 0012, `docs/legal/licensing.md`), licencia por receta, aviso en el gestor de modelos y aceptación antes de instalar | ver `git log` |
| 2026-12-03 | B9.0 F0 escultura (CPU): `SculptSession` (malla soldada, rejilla hash multinivel, pinceles Draw/Inflate/Smooth, simetría exacta, undo por diferencias), bancos 100k–5M, decimación meshoptimizer; 8 tests | ver `git log` |
| 2026-12-03 | Markdown en las respuestas de los agentes (renderizador propio sin HTML crudo, `src/lib/markdown`) | ver `git log` |
| 2026-12-03 | B9.1–B9.3 (parcial): modo escultura en el visor (capa propia con subidas parciales, MatCap, cursor, BVH para el raycast), 6 pinceles, simetría, presión, deshacer de trazos y consolidación en un comando; B6.6 probado con Claude Code | ver `git log` |
| 2026-12-03 | B9.3: pinceles Agarrar y Máscara (deshacer guarda posición + máscara) | ver `git log` |
| 2026-12-03 | B10.1 reducir polígonos y LOD (meshoptimizer en worker), autoDecimate de IA, herramienta MCP `decimate`, LOD exportados en glTF | ver `git log` |
| 2026-12-03 | B10.5 análisis y reparación de mallas (worker), informe en Impresión 3D, herramientas MCP `analyze_mesh` / `repair_mesh` | ver `git log` |
| 2026-12-04 | B14.1 comprobaciones de impresión (voladizos, paredes finas, en espacio mundo), escalar al tamaño, hacer sólido, herramienta MCP `print_check` | ver `git log` |
| 2026-12-04 | Exportar 3MF (escritor y ZIP propios), perfil de impresión en 3MF | ver `git log` |
| 2026-12-04 | B9.6 remallado por vóxeles (SDF por número de giro + SurfaceNets), vaciado para impresión, herramienta MCP `voxel_remesh` | ver `git log` |
| 2026-12-04 | B7.2 editor UV (islas: seleccionar, mover, girar, voltear, escalar, empaquetar) en panel junto al visor | ver `git log` |
| 2026-12-04 | B16.2 modal de Ajustes con buscador y persistencia en settings.json; modal de modelos con detalles plegables; Paint: parche del rasterizador para nvcc/MSVC y log completo de instalación | ver `git log` |
| 2026-12-04 | B6.7 modelo de lenguaje local para el asistente (llama.cpp + Qwen2.5 1.5B), descarga automática en la cola, herramientas de escena; lecturas opcionales sin errores en el primer arranque | ver `git log` |
| 2026-12-04 | B7.3 baking de normales y AO (BVH propio, franjas en paralelo, dilatación, PNG al material) | ver `git log` |
| 2026-12-04 | Asistente: indicador animado de «pensando», respuestas en el idioma de la interfaz, pasos de herramientas plegados y conversación guardada entre sesiones (`userData/assistant-conversation.json`: mensajes, motor y memoria del modelo local) | ver `git log` |
| 2026-12-04 | B16.1 paleta de comandos con búsqueda difusa y recientes | ver `git log` |
| 2026-12-04 | B16.4 la distribución de paneles y el último espacio de trabajo se recuerdan; restablecer distribución | ver `git log` |
| 2026-12-04 | B16.5 (parte) contorno de selección real y ejes de orientación en el visor | ver `git log` |
| 2026-12-04 | B16.5 (parte) selección por recuadro de objetos y elementos | ver `git log` |
| 2026-12-04 | B16.5 completo: gizmo que transforma toda la selección múltiple | ver `git log` |
| 2026-12-04 | B16.3 historial de notificaciones en la campana y avisos del sistema al terminar tareas largas | ver `git log` |
| 2026-12-04 | B16.2 editor de atajos de teclado (cambiar, desactivar, restablecer, avisos de choque) | ver `git log` |
| 2026-12-04 | B16.2 completo: tema claro y tema del sistema | ver `git log` |
| 2026-12-04 | B16.6 modo rayos X del visor (Alt+Z) | ver `git log` |
| 2026-12-04 | B8.1 editor de material PBR enlazado al objeto, con mapas de textura | ver `git log` |
| 2026-12-04 | Dominio `formax3d.app`: ADR 0013 y `appId` → `app.formax3d.desktop` | ver `git log` |
| 2026-12-04 | B8.2 modo pintar texturas en el visor (pincel, borrador, relleno, cuentagotas; 4 canales) | ver `git log` |
| 2026-12-04 | B8.2 completo: capas y máscaras de pintado guardadas en el documento | ver `git log` |
| 2026-12-04 | B12.1 fotogramas clave de transformación con pose en el visor; B12.2 interpolación | ver `git log` |
| 2026-12-04 | Exportar la animación en GLB/GLTF | ver `git log` |
| 2026-12-04 | B13 luces, cámaras, entorno de estudio y render final (PNG y giro 360° WebM) | ver `git log` |
| 2026-12-04 | B18.3 integración continua en GitHub Actions | ver `git log` |
| 2026-12-04 | B15.1 editor de Diseño 2D con capas | ver `git log` |
| 2026-12-04 | Paleta: máximo 8 resultados y centrada. Modelo y esfuerzo de Claude Code y Copilot CLI elegibles en Ajustes › IA y en el asistente (`--model`, `--effort`, validados en el proceso principal) | ver `git log` |
| 2026-12-04 | B12.2 editor de curvas de animación | ver `git log` |
| 2026-12-04 | B11.1 esqueletos y pose; B11.2 rig humanoide automático | ver `git log` |
| 2026-12-04 | B11.3 pesos automáticos y piel (la malla sigue a los huesos), pose de reposo | ver `git log` |
| 2026-12-04 | Importar FBX respeta su unidad (cm → m con `UnitScaleFactor`); el grupo raíz de una sola malla ya no pierde su transformación; rejilla del visor adaptativa (celdas de 10 cm a 100 m según la distancia) | ver `git log` |
| 2026-12-04 | Rig automático ajustado a la malla; aviso al importar modelos de tamaño poco realista con botón de reescalado ×10ⁿ (el FBX de prueba declara decímetros pero está en centímetros) | ver `git log` |
| 2026-12-04 | Rig automático con huesos de dedos (15 por mano) y dedos del pie ajustados a la malla; muñeca detectada donde se ensancha la mano; nombres compatibles con Mixamo/Unity y Unreal; los pesos ya no llegan a huesos lejanos | ver `git log` |
