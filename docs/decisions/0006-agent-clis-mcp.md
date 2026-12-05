# 0006 — Agentes IA externos (CLI) mediante un servidor MCP de ForMax

- **Estado:** aceptada
- **Fecha:** 2026-12-03

## Contexto
Queremos editar modelos con instrucciones en lenguaje natural y aprovechar los agentes que el usuario ya tiene instalados y pagados (Claude Code, GitHub Copilot CLI, Codex CLI), sin integrar cada API ni gestionar claves dentro de ForMax.

## Decisión
- ForMax expone sus operaciones como **herramientas MCP** (`src/lib/agent/scene-tools.ts`): escena, primitivas, transformaciones (grados), materiales, modificadores, booleanas, mallas propias (`create_mesh`), sombreado, UV, selección y **captura del visor** (imagen PNG para que el agente compruebe su trabajo). Argumentos validados con Zod; cada mutación es un comando del documento.
- **Una sesión de agente = un único paso de deshacer** (`Command.group`, sin ventana de tiempo).
- **Transporte sin puertos de red:** servidor MCP (JSON-RPC por líneas) en el proceso principal, sobre un *named pipe* o socket Unix con nombre aleatorio, **token por sesión**, activo solo durante la sesión (`electron/main/agent/mcp-server.ts`). El CLI lanza `resources/agent-bridge/formax-mcp-bridge.cjs` con el propio ejecutable de ForMax en modo Node (`ELECTRON_RUN_AS_NODE=1`): no hace falta instalar Node.
- **Lanzamiento seguro** (`electron/main/agent/runner.ts`): sin shell. Los *shims* `.cmd` de npm se resuelven a `node <script>` o `.exe`. La carpeta de trabajo es temporal y vacía.
  - **Claude Code:** `-p`, `--mcp-config` + `--strict-mcp-config`, `--allowedTools mcp__formax`, terminal/archivos/web en `--disallowedTools`, instrucciones con `--append-system-prompt`, salida `stream-json`.
  - **Copilot CLI:** `-p`, `--additional-mcp-config`, `--allow-tool formax`, `--deny-tool shell` y `write` (las denegaciones tienen prioridad).
  - **Codex CLI (sustituido por el ADR 0024):** no se lanza. En `codex exec` las llamadas MCP se cancelan por falta de aprobación, y la única salida documentada es `--dangerously-bypass-approvals-and-sandbox`, que quitaría el sandbox. Se integrará más adelante con su modo servidor (`codex app-server`), donde ForMax responde a las aprobaciones.
- El panel del asistente permite elegir el motor: local (sin IA) o el agente CLI detectado.

## Consecuencias
- Edición por lenguaje natural con los agentes del usuario (su cuenta, su suscripción); ForMax no guarda claves.
- El mismo catálogo de herramientas servirá para un agente integrado o un proveedor LLM futuro y para la API de plugins (B17).
- Dependemos de flags de terceros que cambian: la detección muestra la versión y los errores del CLI se enseñan tal cual.
- Si en B18 se endurecen los *fuses* de Electron, hay que mantener `RunAsNode` o empaquetar el puente de otra forma.
- Pendiente: herramientas de edición fina de malla (caras, vértices), IA generativa y texturizado como herramientas, Codex vía app-server, y un modo «propuesta» (aplicar o descartar).
