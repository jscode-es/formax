# 0022 — Director de arte con agentes CLI

- **Estado:** aceptada
- **Fecha:** 2026-12-05

## Contexto
Los modelos que salen de la IA local suelen tener defectos que una persona ve enseguida: una parte trasera que copia la delantera, detalles derretidos o una textura que no encaja con la descripción. El usuario propuso usar los agentes CLI que ya tiene (Claude Code, Copilot CLI) para mejorar la calidad. ForMax ya los integra por MCP (ADR 0006).

Restricciones:
- no crear una dependencia obligatoria de la nube;
- no cambiar nada sin que el usuario lo acepte;
- no prometer mejoras de calidad sin haberlas medido.

## Decisión
- **Revisar y corregir, no modelar a mano.** El agente actúa como director de arte: mira, diagnostica y usa las herramientas de ForMax para corregir. El prompt le prohíbe rehacer el modelo con primitivas.
- **Nuevas herramientas MCP** (`src/lib/agent/scene-tools.ts`):
  - `render_views`: hojas de contacto con 6 vistas fijas (frente, derecha, detrás, izquierda, arriba, tres cuartos), en arcilla y/o con textura, sobre un fondo neutro y con el resto de la escena oculto. Se renderizan con su propio renderer WebGL (`src/engine/viewport/review-render.ts`), así que el visor del usuario no se mueve. Una hoja por modo ahorra imágenes y tokens frente a seis capturas sueltas.
  - `get_ai_info`: la descripción, el estilo del proyecto y la imagen de referencia con la que se generó el modelo.
  - `generate_model`: texto → 3D con el motor local, con el estilo del proyecto. Con `replace_id`, el modelo nuevo ocupa el sitio del anterior.
  - `texture_model`: vuelve a texturizar y, si se pide, redibuja antes la referencia.
  - `set_generation_prompt`: escribe en el cuadro de texto del espacio IA, sin tocar la escena.
- **Mismo código que los botones:** la generación y el texturizado se separaron en funciones sin diálogos (`generateForAgent`, `textureNode`) que usan tanto la interfaz como el agente. Comparten el bloqueo de GPU (`tryExclusiveAiTask`): si hay otra tarea de IA en marcha, el agente recibe un aviso en lugar de encolar un trabajo duplicado.
- **Prompt del director en lógica pura** (`src/core/ai/art-director.ts`, con tests). El prompt incluye:
  - qué revisar (forma, textura o ambas);
  - cuántas rondas de corrección se permiten (0 = solo diagnóstico, de 0 a 3);
  - qué herramientas puede usar según los motores instalados.
  La posición de cámara de cada vista y la cuadrícula de la hoja también se calculan ahí.
- **Interfaz:** en IA › Director de arte se eligen el agente, qué revisar y las rondas, y hay dos botones: «Revisar la selección con el agente» y «Mejorar la descripción con el agente». La sesión aparece en el panel del asistente. Todo lo que el agente cambia es **un solo paso de deshacer** que el usuario mantiene o descarta (modo propuesta).
- **Tiempos:** las herramientas de IA pueden tardar minutos, así que el servidor MCP les da 30 minutos (5 al resto) y `MCP_TOOL_TIMEOUT` se pasa a Claude Code para que espere lo mismo.

## Pendiente
- **Rig:** revisar que los huesos del auto-rig caen en las articulaciones necesita herramientas MCP para leer y mover huesos, que todavía no existen.
- **Codex:** queda fuera hasta que se integre `codex app-server` (B6.6).
- **Bucle de corrección completo** (regenerar y retexturizar en la GPU del usuario): queda por probar con el proceso principal reiniciado, porque los nuevos tiempos límite viven en él. No se promete ninguna mejora de calidad sin comparar antes y después.

## Alternativas descartadas
- **Una API de visión en la nube:** sería una dependencia de pago y de red. El agente CLI ya lo tiene el usuario, con su propia sesión.
- **Capturas del visor (`capture_viewport`) en bucle:** moverían la cámara del usuario y mostrarían la rejilla y los ayudantes.
- **Que el agente reconstruya la geometría con primitivas:** el resultado es peor que regenerar con el modelo de IA y rompe las UV y la textura.
