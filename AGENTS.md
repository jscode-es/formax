# AGENTS.md — Contexto del proyecto ForMax

> **Antes de programar, lee [docs/progress.md](docs/progress.md)**: es el control de lo hecho y lo pendiente, con el punto exacto donde retomar. Actualízalo al terminar cada tarea.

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
- **Componentes UI:** [Kivora](https://www.kivora.pro/docs) (`@kivora/nextjs`, basado en Radix) — ver sección *Interfaz*
- **Iconos:** lucide-react, renderizados con `Icon` de Kivora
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
8. **Cualquier equipo:** ForMax lo puede usar cualquiera, sin saber qué sistema operativo (Windows, macOS, Linux; x64 o ARM), GPU (NVIDIA, AMD, Intel, Apple o ninguna), RAM, disco ni CPU tendrá. Nada puede dar por hecho un hardware concreto:
   - La app **detecta** el equipo (`electron/main/system/hardware.ts`) y **evalúa** cada función pesada contra él con lógica pura y probada (`shared/ai/compatibility.ts`): compatible / con limitaciones / no compatible, siempre con el motivo explicado al usuario.
   - Se elige la variante adecuada (p. ej. la versión de PyTorch: CUDA según la generación de la NVIDIA, ROCm, Metal o CPU) y se **degrada con elegancia** (CPU, menos calidad, servicios en la nube) en lugar de fallar.
   - Nunca se instala ni se ejecuta algo que no puede funcionar en ese equipo; lo lento o experimental se avisa **antes**.
   - Toda sonda de hardware es opcional y con tiempo límite: un dato desconocido se trata como `null`, nunca rompe la app.

Detalle completo: [docs/architecture/overview.md](docs/architecture/overview.md) y [docs/architecture/estructura.md](docs/architecture/estructura.md).

## Interfaz (Kivora)

- Todos los componentes de UI se construyen con **Kivora** (`import { Button, Menu, Tooltip… } from '@kivora/nextjs'`). Antes de crear un componente propio, comprueba si Kivora ya lo tiene: [catálogo](https://www.kivora.pro/docs/componentes) · índice para agentes: https://www.kivora.pro/llms.txt · documentación completa: https://www.kivora.pro/llms-full.txt
- Configuración: estilos en `src/app/globals.css` (`@import "@kivora/nextjs/styles.css"`), `transpilePackages` en `next.config.ts` y `KivoraProvider` (modo oscuro) + `TooltipProvider` en `src/app/providers.tsx`.
- **Iconos:** se renderizan siempre con el componente `Icon` de Kivora (`<Icon icon={Search} label="…" />`), que aporta accesibilidad. Kivora no trae iconos propios: los glifos se importan de `lucide-react`. Solo si un icono no existe en Lucide se crea un SVG propio en `src/components/ui/icons/`.
- Solo se escriben a mano las piezas que Kivora no cubre o que dependen del sistema operativo (controles de ventana, visor 3D).
- **Colores:** paleta grafito definida una sola vez en `src/app/globals.css` (`:root`), con los tokens de Kivora (`--color-*`) mapeados a ella. **Nunca negro puro** (`#000`) ni colores sueltos en componentes: usa las variables. Lo que pinta en canvas/WebGL (visor, línea de tiempo) replica esos valores en una constante comentada.
- **Next renderiza también en el servidor:** nunca leas `window`, `document` o `window.formax` durante el render de un componente. Usa el hook `useFormaxApi()` (devuelve `null` en el servidor) o hazlo en efectos/manejadores de eventos.
- Componentes compartidos sobre Kivora en `src/components/ui/` (p. ej. `IconButton`).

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

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
