# Roadmap

> El plan detallado y el estado de cada tarea están en [progress.md](progress.md). Este archivo es solo la visión general por fases (actualizado el 2026-12-05).

## Fase 0 — Cimientos
- [x] Estructura de carpetas
- [x] Contexto para agentes (AGENTS.md, CLAUDE.md, docs)
- [x] `package.json`, `tsconfig`, ESLint, Husky y Commitlint
- [x] Integración Electron + Next.js (dev y build)
- [x] Contratos IPC tipados y preload seguro
- [x] Layout base: barra de espacios de trabajo, paneles y visor 3D

## Fase 1 — Núcleo
- [x] Modelo de proyecto, comandos e historial (deshacer/rehacer)
- [x] Cola de trabajos y workers
- [x] Importación y exportación (GLB/GLTF, OBJ con quads, STL, PLY, 3MF; importación de FBX)
- [x] Espacio de trabajo de Modelado (primitivas, transformaciones, modo edición, booleanas exactas, modificadores)

## Fase 2 — IA
- [x] Proveedores de IA locales (Hunyuan3D-2, TRELLIS) y servicios remotos opcionales
- [x] Imagen y multivista → 3D; texturizado con IA; ajustes predefinidos
- [~] Texto → 3D: hecho, pendiente de probar con GPU NVIDIA y de la decisión legal sobre los pesos de CLIP
- [x] Agentes externos por MCP (Claude Code, Copilot CLI) con herramientas de escena, edición, render y procesamiento
- [ ] Nube de puntos y visualización progresiva (B6.5): requiere aprobar antes la propuesta técnica
- [ ] Estilos de proyecto y generación en lote con IA (B6.7): propuesta en `docs/specs/style-kits.md`, pendiente de aprobación

## Fase 3 — Espacios de trabajo
- [x] Escultura (pinceles, máscaras, simetría, grupos, color de vértice, remallado por vóxeles, subdividir) — medida a 123–149 FPS con 1,45 M triángulos
- [x] UV y texturas (desplegado, costuras, empaquetado, baking, plantilla UV)
- [x] Pintado y materiales PBR (capas, máscaras, biblioteca de materiales)
- [x] Retopología (manual, decimación, LOD, quads con Instant Meshes y simetría)
- [x] Rigging (auto-rig, pesos, IK) y animación (claves, curvas, clips, movimientos procedurales, BVH/FBX/glTF)
- [x] Render (rasterizado y trazado de rayos, imagen y giro 360°)
- [x] Impresión 3D (comprobaciones, reparación, vaciado, escala)
- [x] Diseño 2D, biblioteca de recursos y plugins (con firma)

## Pendiente
- Pruebas en el equipo del usuario: IA con GPU, simetría del remallado en quads.
- Instaladores firmados y actualización automática (certificados de Windows y Apple).
- Codex vía `app-server`, animación desde vídeo, catálogo de plugins.
