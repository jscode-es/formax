# 0044 — Modelo de lenguaje del asistente por niveles (Qwen3.5 y Qwen4)

- **Estado:** aceptada
- **Fecha:** 2026-12-09

## Contexto
El asistente local (B6.7) usaba un único modelo, Qwen2.5-1.5B-Instruct, con llama.cpp b11669. Es pequeño (cabe en cualquier equipo), pero se equivoca a menudo con las herramientas de escena y no ve imágenes, así que no podía usar `capture_viewport`. Alibaba ha publicado dos generaciones nuevas con pesos abiertos y licencia Apache-2.0: Qwen3.5 (0,8B–122B, con codificador de visión) y Qwen4-35B-A3B (2026-12-04, MoE de unos 3B activos por token, texto + imagen + vídeo). El usuario pidió aprovecharlos donde mejoren ForMax. Hay que respetar el ADR 0005: ningún sistema operativo, GPU ni RAM concretos.

Ninguno de estos modelos genera 3D ni imágenes: no sustituyen a Hunyuan3D-2, TRELLIS.2 ni a los modelos de imagen.

## Decisión
- Cuatro niveles en `shared/ai/llm-catalog.ts` (puro, con tests), todos GGUF Q4_K_M sobre llama.cpp:
  - **ForMax Assistant Lite** = Qwen3.5-2B (1,3 GB, solo texto).
  - **ForMax Assistant** = Qwen3.5-4B + proyector de visión (3,4 GB).
  - **ForMax Assistant Pro** = Qwen3.5-9B + visión (6,6 GB).
  - **ForMax Assistant Max** = Qwen4-35B-A3B + visión (34,5 GB en tres partes, de `ggml-org`).
- Ajuste `localLlmModel` (`auto` por defecto). **Automático** elige el mejor nivel que va con soltura (`llmFit`: RAM + VRAM usable; en Apple la memoria unificada cuenta una vez, al 70 %). Max no se elige nunca solo por su descarga de ~34 GB: hay que pedirlo en Ajustes › IA, donde los niveles que no caben salen desactivados con el motivo (memoria, disco, lento sin GPU).
- llama.cpp pasa a la build **b13101** (soporta `qwen35`, `qwen35moe` y `qwen4exp`), con el SHA-256 de cada binario fijado. Las builds antiguas se borran al instalar la nueva.
- Arranque de `llama-server`: `--mmproj` cuando hay visión, contexto por nivel (8k, 16k o 32k) y razonamiento apagado (`--reasoning-budget 0`, `enable_thinking: false`): el asistente hace turnos cortos con herramientas y el razonamiento costaría minutos. En el MoE con GPU, `--cpu-moe` deja los expertos en RAM y la atención en VRAM.
- Cada archivo se verifica con el tamaño y el SHA-256 que publica Hugging Face; los tamaños comprobados se guardan en `installed.json` junto al modelo. El catálogo trae los tamaños como respaldo si la API del Hub no responde.
- Con visión, el asistente local recibe `capture_viewport`, `render_image` y `render_views`. Las imágenes que devuelven van en un mensaje de usuario tras los resultados de las herramientas (los mensajes `tool` solo llevan texto). El IPC solo acepta imágenes en línea (`data:image/png|jpeg|webp;base64`, 12 MB como mucho), nunca URL.
- Al instalar un modelo nuevo se borra el Qwen2.5 antiguo.

## Consecuencias
- En el equipo del usuario (RTX 5070, 12 GB) Automático elige Pro: más acierto con las herramientas y puede mirar el visor. Un portátil sin GPU baja a Standard y uno de 4 GB a Lite.
- La primera vez tras actualizar, el asistente vuelve a las reglas hasta que termina la descarga del nivel elegido (en la cola, como antes).
- Pendiente: probarlo en la app (descarga, velocidad por nivel, tool calling con Qwen3.5/Qwen4 y la captura del visor). Fase siguiente propuesta: usar el modelo con visión para el director de arte local (ADR 0022) y para interpretar las indicaciones de B6.13 en lugar de reglas.
- Si en la prueba `--cpu-moe` resulta lento en la RTX 5070, cambiar a `--n-cpu-moe N` con un N calculado según la VRAM.
