# 0047 — Modelos solo desde el CDN de ForMax, sin token de Hugging Face

- **Estado:** implementada (2026-12-09). Tests en verde; falta publicar en el CDN los modelos que aún no están (B20.7)
- **Fecha:** 2026-12-09
- **Origen:** decisión del propietario (2026-12-09): ningún usuario debe necesitar un token de Hugging Face, y todas las descargas de modelos salen del bucket propio (`cdn.formax3d.app`, Cloudflare R2)
- **Modifica:** ADR 0030 (dejaba bajar de Hugging Face las carpetas que el CDN no servía) y ADR 0028 (token de Hugging Face del usuario para los pesos restringidos de DINOv3)

## Contexto
- Con el ADR 0030, el CDN servía 7 modelos. Para cualquier otra carpeta de pesos, la app volvía a Hugging Face, y con el token del usuario si el repositorio era restringido (DINOv3, que usan Paint Max y Shape Max 2). Shape Ultra, Shape Max 2, Parts, Motion, Motion Text e Image Max no estaban en el CDN, y los modelos del asistente (GGUF de Qwen, ADR 0044) se bajaban del Hub.
- Qué se publicaba (`cdn/models.config.json`) se mantenía a mano y se había desfasado de las recetas. A Image Lite le faltaba `h94/IP-Adapter` (imagen de estilo, ADR 0041), y Paint Max había publicado `formax_texturing_pipeline.json`, un archivo que el motor genera con rutas del equipo del mantenedor.

## Decisión
- **La app solo descarga pesos del CDN.** Antes de crear el entorno, el instalador comprueba que el manifiesto sirve todas las carpetas de la receta (`missingFolders`, `shared/cdn/manifest.ts`). Si no, falla con `MODEL_NOT_PUBLISHED`, o con `CDN_UNREACHABLE` sin manifiesto. El gestor muestra «Todavía no disponible» con el botón desactivado (`ModelStatus.published = false`, a partir del manifiesto en caché). Lo mismo para el asistente: `llm.ts` toma URL, tamaño y SHA-256 del manifiesto (entradas `assistant-*`) y ya no consulta el Hub.
- **Sin token de Hugging Face en la app.** Desaparecen la fila de Ajustes, el aviso de modelos restringidos del gestor (`hfGated`), `hf-token.ts` y sus textos en los 13 idiomas. Un token guardado antes se borra del archivo de claves la próxima vez que se lee.
- **Excepción solo para desarrollo:** con `npm run dev`, `FORMAX_DEV_HF=1` y el `HF_TOKEN` del entorno, las carpetas que no estén en el CDN se bajan de Hugging Face, para probar un modelo antes de publicarlo. Una app empaquetada lo ignora (`app.isPackaged`).
- **Una sola verdad de qué se publica:** `cdn/models.config.json` lleva por modelo las mismas carpetas y patrones que los `weights` de su receta (`path`, `repo`, `repoType`, `include`). Las entradas del asistente salen de `shared/ai/llm-catalog.ts` (`cdnId`). `tests/unit/shared/cdn-config.test.ts` los compara.
- **Flujo del mantenedor:**
  1. `npm run cdn:fetch` (`scripts/cdn/fetch-weights.mjs`) baja de Hugging Face, con el token del mantenedor, exactamente esos archivos y sus LICENSE y NOTICE. Fija cada repositorio al commit de `main` y lo anota en `cdn-out/sources/`.
  2. `npm run cdn:manifest`.
  3. `npm run cdn:upload`.
- **Sin duplicados en R2:** `build-manifest.mjs` reutiliza la URL de un archivo ya publicado con el mismo SHA-256 y tamaño, y lo apunta en `duplicates.txt`, que `upload-staged.mjs` excluye. Además nunca publica archivos `formax_*`, y siempre incluye los LICENSE y NOTICE de la raíz de cada carpeta.
- **Modelos que no se alojan (decisión del propietario, 2026-12-09):** `"source": "origin"` en `cdn/models.config.json`. El manifiesto los anuncia sin archivos y la app los descarga de su origen público, sin token. Hoy solo **ForMax Image Max** (HunyuanImage-3.0, ~160 GB, repositorio público). `fetch-weights.mjs` y `build-manifest.mjs` no los copian, y el lector del manifiesto solo acepta el atributo en un modelo sin archivos propios.
- **Token del mantenedor** en `cdn:fetch`: lo busca en `HF_TOKEN`, `HUGGING_FACE_HUB_TOKEN`, `HUGGINGFASE_PERSONAL_TOKEN` y `HUGGINGFACE_PERSONAL_TOKEN`, luego en `HF_TOKEN=` de `.env.cdn` y por último el que guarda `huggingface-cli login`. Lo comprueba al empezar («Descargando como …») y para en seco ante un 401 o 403, con el motivo.
- Image Lite pasa a la versión 1.1.0 (añade `h94/IP-Adapter`). El resto de modelos publicados conserva su versión: con los patrones nuevos el conjunto de archivos no cambia.

## Qué sigue fuera del CDN (decisión del propietario, 2026-12-09)
- El código de los modelos (archivos de GitHub fijados a un commit), PyTorch y los paquetes de Python (índices oficiales) y el binario de llama.cpp (release de GitHub con SHA-256 fijado) se siguen descargando de su origen. Por el bucket pasan solo los pesos.

## Consecuencias
- Los usuarios no crean cuentas ni tokens. A cambio, un modelo nuevo no se puede usar hasta que el mantenedor lo publica (B20.7). Alojar es distribuir: cada carpeta nueva necesita su fila en `docs/legal/licensing.md` §6, y DINOv3 sigue con sus condiciones pendientes (copia del acuerdo junto a los pesos y «Built with DINOv3»).
- Coste de R2: almacenamiento sin cargos de salida. Image Max (~160 GB) solo si el propietario lo decide.
- Sin conexión y sin manifiesto en caché no se puede instalar nada (`CDN_UNREACHABLE`). Lo instalado sigue funcionando.
