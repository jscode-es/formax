# Arquitectura general

```
┌──────────────────────────── Electron ────────────────────────────┐
│  main process            preload (contextBridge)     workers     │
│  ventanas, menú, IPC  ◄──── API tipada (shared/ipc) ──► IA, baking,│
│  FS, GPU, modelos IA         validada con Zod          remallado │
└───────────────▲──────────────────────────────────────────▲───────┘
                │ IPC                                       │ jobs
┌───────────────┴──────────── Renderer (Next.js) ───────────┴──────┐
│  UI: app/(workspaces) · components · workspaces · stores         │
│        │                                                         │
│        ▼ comandos                                                │
│  core: commands · history · project · jobs · events              │
│        │                         │                               │
│        ▼                         ▼                               │
│  engine (Three.js)          geometry (TS puro)    ai (proveedores)│
│  escena, render, gizmos     mallas, UV, booleanas  local/remoto  │
│                                                                  │
│  io (importar/exportar) · library · plugins                      │
└──────────────────────────────────────────────────────────────────┘
```

## Flujo de una edición
1. La UI lanza un **comando** (`core/commands`).
2. El comando modifica el **documento del proyecto** y se guarda en el **historial**.
3. Si es costoso, se encola como **trabajo** y se ejecuta en un **worker**.
4. El **engine** reacciona a los eventos y actualiza el visor.

## Reglas de dependencia
- `geometry` y `core` → no dependen de `engine`, de React ni de Electron.
- `engine` → puede usar `geometry`; no usa React.
- `workspaces` y `components` → pueden usar todo lo anterior.
- `electron/*` → solo comparte código a través de `shared/`.
