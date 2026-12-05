# Roadmap

> El plan detallado y el estado de cada tarea están en [progress.md](progress.md). Este archivo es solo la visión general por fases (actualizado el 2026-12-05, tarde).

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
- [x] Texto → 3D (HunyuanDiT → Hunyuan3D-2), probado en GPU; los modelos guardan su imagen de referencia y su descripción
- [x] Agentes externos por MCP (Claude Code, Copilot CLI y Codex CLI, ADR 0024) con herramientas de escena, edición, render, procesamiento e IA generativa
- [~] Nube de puntos y visualización progresiva (B6.5): implementada; falta medirla en el equipo del usuario
- [~] Estilos de proyecto y generación en lote (B6.7, ADR 0020): fases 1–2 hechas y probadas; falta el estilo desde imágenes
- [~] Mejorar el pintado con IA (B6.8): evaluación hecha (`docs/specs/ai-texturing-evaluation.md`); falta la prueba técnica
- [~] Director de arte con agentes CLI (B6.9, ADR 0022): revisión multivista y mejora de descripciones probadas con Claude Code; falta probar el bucle de corrección y el rig

## Fase 3 — Espacios de trabajo
- [x] Escultura (pinceles, máscaras, simetría, grupos, color de vértice, remallado por vóxeles, subdividir) — medida a 123–149 FPS con 1,45 M triángulos
- [x] UV y texturas (desplegado, costuras, empaquetado, baking, plantilla UV)
- [x] Pintado y materiales PBR (capas, máscaras, biblioteca de materiales)
- [x] Retopología (manual, decimación, LOD, quads con Instant Meshes y simetría)
- [x] Rigging (auto-rig, pesos, IK) y animación (claves, curvas, clips, movimientos procedurales, BVH/FBX/glTF)
- [x] Render (rasterizado y trazado de rayos, imagen y giro 360°)
- [x] Impresión 3D (comprobaciones, reparación, vaciado, escala)
- [x] Diseño 2D, biblioteca de recursos y plugins (con firma y catálogo en línea, ADR 0021)

## Pendiente
- Modelo de IA por defecto con licencia sin restricción territorial (la de Hunyuan excluye la UE): TripoSG (MIT) implementado (ADR 0025), falta medirlo y aprobarlo.
- Probar los proveedores en la nube (Tripo, Meshy, Rodin; implementados, ADR 0023) con claves reales, y Codex con el CLI del usuario.
- Animación desde vídeo y movimientos generados por un modelo.
- Instaladores firmados y actualización automática (certificados de Windows y Apple).
