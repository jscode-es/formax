# 0034 — Modelos locales de imagen: ForMax Image Pro y Image Lite

- **Estado:** implementada (2026-12-07). Tipos y lógica comprobados con tests. Falta instalarla y generar imágenes en la app con GPU, y subir los pesos al CDN
- **Fecha:** 2026-12-07

## Contexto
El estudio de imagen (B6.10) y las referencias para texturizar dibujaban con el HunyuanDiT que trae ForMax Shape Medium. Ese modelo está pensado para el texto → 3D, no para producir imágenes de calidad. Además lleva la licencia territorial de Tencent. El propietario pidió dos modelos de imagen dedicados, uno de calidad y otro ligero, con alias de ForMax y servidos por el CDN. Los servicios en la nube (OpenAI gpt-image, Gemini flash-image) se dejan para más adelante.

## Decisión
| Alias | CDN | Modelo | Licencia | Por qué |
|---|---|---|---|---|
| **ForMax Image Pro** | `image-pro` | **Z-Image Turbo** (Tongyi-MAI): 6B, 8 pasos, sin CFG | Apache-2.0 (incluido el codificador Qwen3-4B) | Mejor calidad que cabe en una GPU de consumo. FLUX.1 schnell, también Apache-2.0, pide 24 GB o más |
| **ForMax Image Lite** | `image-lite` | **SDXL base 1.0** con el VAE fp16-fix | CreativeML Open RAIL++-M y MIT | Ligero (6 GB) y funciona en CUDA, MPS y CPU. Ya estaba aprobado para el CDN y comparte los pesos con ForMax Shape Pro (`weights/` es común, así que se descarga una sola vez) |

- **Recetas sin código fuente:** `Recipe.sourceZip` pasa a ser opcional. Sin archivo de código, el instalador crea una carpeta de trabajo vacía y el motor funciona solo con paquetes pip (`diffusers>=0.36`, `transformers`, `accelerate` y, para Pro, `bitsandbytes`).
- **Un motor para los dos:** `resources/ai-engines/image_engine.py --kind zimage|sdxl`, sobre `formax_protocol.serve`. Solo atiende la tarea `image` y devuelve un PNG. Informa del progreso en cada paso de difusión y comprueba la cancelación en cada paso.
- **Memoria de vídeo:** Z-Image con menos de 20 GB de VRAM carga el transformer en 4 bits NF4 (`PipelineQuantizationConfig`, bitsandbytes) más `enable_model_cpu_offload`, y entra en 8–12 GB. Si falta bitsandbytes, usa offload secuencial (lento). SDXL usa offload por debajo de 12 GB.
- **Elección del modelo:** nueva opción `ai.aiImageModel` (sección «Imagen IA»), también en el propio estudio. Con «Automático» se usa el mejor modelo instalado: Image Pro, después Image Lite, después ForMax Shape Medium (`pickImageModel`). La petición `AiImageRequest.model` llega validada al proceso principal, que ya no fija `hunyuan3d-2mini`.
- **Licencias:** filas nuevas en `docs/legal/licensing.md` (§2 y §6) y componentes incluidos en `BUNDLED_COMPONENTS` (Qwen3-4B y el VAE fp16-fix).

## Consecuencias
- Los pesos de Z-Image Turbo se publican en fp32 (~25 GB de transformer más ~8 GB de codificador): la descarga ronda los 33 GB. Una versión bf16 en el CDN la reduciría a la mitad (pendiente).
- En el CDN, `image-lite` repite las carpetas de SDXL que ya sube `shape-pro`, porque cada modelo tiene su propia carpeta. Cuesta solo almacenamiento.
- Pendiente: proveedores en la nube como alternativa en el mismo selector.
