# 0024 — Codex CLI como agente

- **Estado:** aceptada (pendiente de probar con el Codex del usuario)
- **Fecha:** 2026-12-05
- **Sustituye en parte a:** ADR 0006, en lo que dice de Codex

## Contexto
El ADR 0006 dejó Codex fuera: en `codex exec` las llamadas a herramientas MCP se cancelaban por falta de aprobación, y la única salida documentada entonces era `--dangerously-bypass-approvals-and-sandbox`. El plan era integrarlo más adelante con `codex app-server`.

La documentación actual de Codex (diciembre de 2026) añade una opción por servidor MCP, `default_tools_approval_mode` (`auto | prompt | approve`). Con `approve`, las herramientas de ese servidor se ejecutan sin preguntar, sin tocar el sandbox ni las aprobaciones del resto.

## Decisión
- **`codex exec --json`**, igual que con Claude Code y Copilot CLI, en lugar de `app-server`. El protocolo de `app-server` es mucho más amplio (hilos, aprobaciones, configuración) y su forma de aprobar herramientas MCP (`item/tool/requestUserInput`) no está descrita del todo en la documentación pública.
- **Argumentos** (`electron/main/agent/codex.ts`, funciones puras con tests):
  - Opciones generales: `--sandbox read-only`, `approval_policy="never"` (nada escala), `--skip-git-repo-check` y `--cd` a una carpeta temporal vacía.
  - Solo se configura el servidor `formax`, mediante overrides `-c`, todos en TOML válido, también con rutas de Windows: `command`, `args`, `env = { ELECTRON_RUN_AS_NODE = "1" }`, `default_tools_approval_mode = "approve"` y `tool_timeout_sec = 1800`, porque las herramientas de IA tardan minutos.
  - El token de la sesión MCP **no va en la línea de comandos**: se pone en el entorno de Codex y llega al puente por `env_vars = ["FORMAX_MCP_TOKEN"]`.
  - Las instrucciones van al principio del prompt, como en Copilot, y el prompt va después de `--`.
- **Eventos:** `item.started` de tipo `mcp_tool_call` muestra la herramienta usada; `item.completed` de tipo `agent_message` muestra el texto; `turn.completed` y `turn.failed`/`error` cierran la sesión. Como con los otros agentes, todo es un único paso de deshacer en modo propuesta.
- **Interfaz:** Codex deja de aparecer como «pendiente». Se puede elegir en el panel del asistente y en el director de arte (ADR 0022).

## Riesgos y pendiente
- **No se ha probado con Codex instalado.** Depende de la versión: en alguna versión alfa había un fallo que cancelaba las llamadas MCP con sandbox de solo lectura. Si con la versión del usuario las herramientas siguen cancelándose, la alternativa es `codex app-server`, respondiendo ForMax a las aprobaciones, no quitar el sandbox.
- **Shell:** Codex podría ejecutar órdenes de solo lectura en la carpeta temporal vacía. No hay nada que leer y el sandbox impide escribir, pero no existe una opción documentada para desactivar su herramienta de shell.
- **Modelo y esfuerzo:** de momento solo se pasan si llegan en la petición. No hay selector en Ajustes, como sí lo hay para Claude Code y Copilot.
