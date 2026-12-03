# Estructura de carpetas de ForMax

| Carpeta | Propósito |
|---|---|
| `electron/main` | Proceso principal: ventanas, menú, handlers IPC, servicios nativos (sistema de archivos, GPU, modelos locales). |
| `electron/preload` | Puente seguro (contextBridge) entre Electron y la UI. |
| `electron/workers` | Procesos en segundo plano para tareas pesadas (IA, baking, remallado). |
| `src/app` | Next.js (App Router). `(workspaces)/*` = una ruta por espacio de trabajo. |
| `src/components` | Componentes React reutilizables: `ui`, `layout`, `panels`, `viewport`, `timeline`. |
| `src/workspaces` | Lógica, herramientas y paneles específicos de cada espacio de trabajo. |
| `src/engine` | Motor gráfico sobre Three.js: escena, renderizador, cámara, materiales, gizmos. |
| `src/geometry` | Procesamiento geométrico independiente de la UI: malla, operaciones, booleanas, UV, retopología, optimización, reparación. |
| `src/ai` | Servicios de IA: proveedores locales/remotos, pipelines (texto/imagen/multivista → 3D) y cola de trabajos. |
| `src/core` | Núcleo: comandos, historial (deshacer/rehacer), proyecto, trabajos, bus de eventos. |
| `src/io` | Importadores, exportadores y perfiles (Unity, Unreal, Godot, impresión 3D, web). |
| `src/library` | Biblioteca de recursos (modelos, materiales, pinceles, esqueletos…). |
| `src/plugins` | API pública de plugins y cargador. |
| `src/stores` | Estado global con Zustand. |
| `src/i18n` | Traducciones (i18next): `es`, `en`. |
| `src/hooks`, `src/lib`, `src/types`, `src/styles` | Utilidades, tipos y estilos. |
| `shared` | Código compartido entre Electron y la UI: contratos IPC, tipos y esquemas Zod. |
| `plugins/builtin` | Plugins incluidos de serie. |
| `resources` | Recursos empaquetados: iconos, modelos base, pinceles, materiales, HDRI. |
| `public` | Recursos estáticos de Next.js. |
| `tests` | `unit`, `integration`, `e2e` (Playwright) y `fixtures`. |
| `scripts` | Scripts de build, desarrollo y empaquetado. |
| `docs` | Arquitectura y registro de decisiones (ADR). |
| `build` | Recursos de electron-builder (iconos del instalador). |
