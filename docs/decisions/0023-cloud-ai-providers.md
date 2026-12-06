# 0023 — Proveedores de IA en la nube (Tripo, Meshy, Rodin)

- **Estado:** aceptada
- **Fecha:** 2026-12-05

## Contexto
Tripo, Meshy y Rodin aparecían en el selector de modelos como «pendiente de implementación». Son servicios de pago que generan en sus servidores y suelen dar mejor textura que los modelos locales. Además resuelven la exclusión de la UE de la licencia de Hunyuan para quien tenga cuenta en ellos.

Restricciones:
- ninguna dependencia obligatoria de la nube;
- la clave del usuario nunca en claro ni en la interfaz;
- probar sin red ni claves.

## Decisión
- **Lógica pura y probada** (`shared/ai/remote-providers.ts`, con tests):
  - Para cada API: cómo se construye la petición (endpoint por modo, imágenes, textura PBR, polígonos y semilla) y cómo se leen las respuestas (id de tarea, estado y progreso, URL del GLB, errores).
  - Un ejecutor `runRemoteGeneration` recibe `call`, `download` y `sleep` como parámetros: envía la tarea, consulta su estado hasta que termina (respeta `Retry-After`), descarga el resultado, se puede cancelar y se rinde a los 30 minutos.
  - APIs usadas:
    - **Meshy v2**: `text-to-3d`, `image-to-3d` y `multi-image-to-3d` con imágenes como data URI, y `tasks/:id`.
    - **Tripo v2**: `upload` de cada imagen, `task` (`text_to_model`, `image_to_model`, `multiview_to_model` en el orden frente/izquierda/detrás/derecha) y `task/:id`.
    - **Rodin Gen-2**: `rodin` (multipart), `status` con `subscription_key` y `download`.
- **Red solo en el proceso principal** (`electron/main/ai/remote/remote.ts`):
  - Las llamadas solo van al host fijo de cada servicio, sin redirecciones y con tiempo límite.
  - El resultado se descarga por HTTPS con un límite de 512 MB y **sin enviar la clave**.
  - Los errores se reducen a códigos (`auth`, `credits`, `rate-limit`, `timeout`…) que la interfaz traduce.
- **Claves** (`electron/main/ai/remote/keys.ts`):
  - Se cifran con `safeStorage`, es decir, con el llavero del sistema (DPAPI, Llavero de macOS o libsecret/KWallet), y se guardan en `userData/ai-keys.json`.
  - El renderer puede guardarlas o borrarlas y saber cuáles existen, pero nunca leerlas.
  - Si no hay llavero, la clave se rechaza en vez de guardarse en claro.
- **Interfaz:**
  - IA › Gestionar modelos: cada servicio tiene «Configurar API» con el campo de la clave en su propia fila, un enlace para conseguirla y el aviso de que las imágenes o la descripción se envían al servicio y consumen créditos. (Al principio estaba en Ajustes › IA; se quitó de ahí para que solo haya un sitio.)
  - Los proveedores en la nube se eligen en el mismo selector que los locales.
  - Sin clave, generar avisa y abre Gestionar modelos.
  - El agente director de arte (ADR 0022) también puede usarlos.

## Texturizar en la nube (añadido el mismo día)
- En IA › Textura con IA › Modelo de textura se puede elegir **Meshy (API)** o **Tripo (API)** en lugar de Hunyuan3D-2 Paint. Así se evita la exclusión de la UE de Hunyuan, a cambio de créditos del usuario.
- **Meshy:** `POST /openapi/v2/retexture`, con la malla como GLB en data URI (hasta 100 MB), `texture_image_url` o `texture_prompt`, `texture_model: meshy-7` y PBR.
- **Tripo** (API v3, `openapi.tripo3d.ai/v3`): sube el GLB a `/files` y recibe un `file_token`; si hay imagen de referencia, la sube también. Después llama a `/models/texture` con `input` = ese token, `texture_prompt` y `texture_alignment: geometry`, y consulta `/tasks/{id}`.
- **Desde una descripción:** si el modelo no tiene imagen de referencia, la nube pinta directamente desde la descripción, sin dibujar antes una imagen con HunyuanDiT.
- **Mismo código para todos:** el mismo `textureNode` sirve al botón, al asistente y al director de arte (`texture_model`). El proceso principal solo permite los hosts de cada servicio (`API_BASES`).

## Pendiente
- **Probar con claves reales**, cuando el usuario las tenga. Las APIs se implementaron según su documentación de diciembre de 2026: si algún campo ha cambiado, se corrige en la lógica pura y en sus tests.
- **Cancelar la tarea en el servidor:** hoy, al cancelar, la app deja de esperar, pero el servicio puede terminarla y cobrarla.
- **Tripo v3** (`openapi.tripo3d.ai/v3`) existe, pero su documentación pública no estaba completa. Se usa la v2, que siguen usando integraciones como ComfyUI.

## Alternativas descartadas
- **Llamar desde el renderer:** expondría la clave a la página y rompería la regla de que la interfaz no accede a la red.
- **Guardar la clave en los ajustes en claro:** inaceptable.
- **Un agregador (fal.ai, Comfy):** añadiría un intermediario y otro coste sin necesidad.

## Añadido (2026-12-06): interruptor de modelos de pago
El usuario puede apagar todos los servicios de pago a la vez (`cloudAiEnabled`, en Gestionar modelos y en Ajustes › IA; activado por defecto). Apagado, no se pueden elegir ni los puede llamar ninguna parte de la app (botones, asistente, agentes, director de arte); las claves se conservan. El control está en el proceso de la interfaz, en los mismos puntos que ya comprueban si hay clave (`providerRefusal`, `textureNode`), que es por donde pasan todas las llamadas.
