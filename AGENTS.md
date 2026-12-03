# AGENTS.md — Contexto del proyecto ForMax

Este archivo es la **fuente principal de contexto** para cualquier agente de IA (Claude, Copilot, Codex, Cursor…) y para cualquier persona que se incorpore. Léelo entero antes de cambiar nada.

## Qué es ForMax

Aplicación de escritorio **AI-first** para crear, editar y generar contenido 2D y 3D. Es una alternativa moderna y accesible a Blender, Substance 3D Painter y a las plataformas que generan modelos 3D con IA, y reúne todo el proceso creativo en una sola aplicación: de una idea, un dibujo o una imagen a un recurso listo para producción.

Público: desarrolladores de videojuegos, artistas digitales, diseñadores, creadores independientes y profesionales de la impresión 3D.

Detalle completo: [docs/vision.md](docs/vision.md). Requisitos originales (referencia de alcance): [docs/brief.md](docs/brief.md).

## Stack

- **Escritorio:** Electron 45 (proceso principal + preload + workers)
- **UI:** Next.js 16 (App Router, exportación estática) + React 19 + TypeScript 6
- **3D:** Three.js 0.187
- **Estado:** Zustand 5 · **Validación:** Zod 4 · **i18n:** i18next / react-i18next (`es` por defecto, `en`)
- **Iconos:** lucide-react
- **Calidad:** ESLint 9, Playwright (e2e), Husky + Commitlint (Conventional Commits)
- **Empaquetado:** electron-builder · **Node:** >= 20.19

## Principios de arquitectura

1. **Capas separadas:** UI (`src/app`, `src/components`, `src/workspaces`) ≠ motor gráfico (`src/engine`) ≠ geometría (`src/geometry`) ≠ IA (`src/ai`). `src/geometry` y `src/core` **no importan React ni Three.js de la UI**: son TypeScript puro y se pueden probar sin interfaz.
2. **Local primero:** todo debe funcionar sin conexión. Los servicios en la nube son proveedores opcionales detrás de la misma interfaz (`src/ai/providers/{local,remote}`).
3. **Nada pesado en el hilo de la UI:** IA, baking, remallado, booleanas grandes, etc. se ejecutan en `electron/workers` y se gestionan con la cola de trabajos (`src/core/jobs`, `src/ai/queue`).
4. **Comandos y no destructivo:** toda modificación del documento pasa por un comando (`src/core/commands`) que se puede deshacer y queda en el historial (`src/core/history`).
5. **IPC tipado:** los contratos entre Electron y la UI viven en `shared/ipc` y se validan con Zod (`shared/schemas`). La UI nunca accede a Node directamente: solo a través de `preload`.
6. **Extensible:** las herramientas, los proveedores de IA y los formatos se registran mediante la API de plugins (`src/plugins/api`). Las funciones del núcleo se escriben igual que un plugin siempre que sea posible.
7. **Seguridad de Electron:** `contextIsolation: true`, `nodeIntegration: false` y `sandbox: true` en los renderers.

Detalle completo: [docs/architecture/overview.md](docs/architecture/overview.md) y [docs/architecture/estructura.md](docs/architecture/estructura.md).

## Espacios de trabajo

`ai`, `modeling`, `sculpt`, `design-2d`, `retopology`, `uv-textures`, `paint-materials`, `rigging`, `animation`, `render`, `print-3d`, `export`.
Cada uno tiene su ruta en `src/app/(workspaces)/<id>` y su lógica en `src/workspaces/<id>`.

## Convenciones

- TypeScript estricto y sin `any` (se usa `unknown` y se acota el tipo).
- Archivos y carpetas en `kebab-case`; componentes en `PascalCase`; hooks con el prefijo `useX`.
- Código, identificadores y commits en **inglés**; documentación y textos de la UI en **español**, siempre mediante i18n (nunca cadenas escritas directamente en la UI).
- Commits: Conventional Commits (`feat(modeling): add bevel tool`).
- Cada decisión de arquitectura relevante se registra en un ADR en `docs/decisions/`.

Más detalle: [docs/conventions.md](docs/conventions.md).

## Comandos

> Pendiente: falta crear el `package.json` (de momento solo existe el `package-lock.json`). Cuando esté, los scripts previstos son:

| Comando | Qué hace |
|---|---|
| `npm run dev` | Next.js + Electron en modo desarrollo |
| `npm run build` | Build de Next.js (export) + compilación de Electron |
| `npm run dist` | Instalador con electron-builder |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test:e2e` | Playwright |

## Cómo trabajar en este repo (agentes)

- Antes de añadir una dependencia, comprueba si ya hay una que sirva y justifícala en el PR.
- No muevas lógica de geometría ni de IA a componentes React.
- Cualquier tarea que pueda tardar más de unos 50 ms va a un worker.
- Si cambias la arquitectura, actualiza este archivo y los documentos de `docs/`.
- Estado y próximos pasos: [docs/roadmap.md](docs/roadmap.md).
