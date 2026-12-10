# Política y revisión de licencias

> Revisión técnica del 2026-12-03, **no es asesoramiento legal**. Antes de la primera distribución comercial debe revisarla un abogado.
> **[confirmado]** = comprobado en el texto de la licencia o en la ficha oficial · **[hipótesis]** = pendiente de verificar.

## 1. Reglas de la política (ADR 0012)

1. **La app (código de ForMax y dependencias npm empaquetadas)** solo incluye licencias permisivas (MIT, ISC, BSD, Apache 2.0, MPL 2.0 por archivo). Nada copyleft fuerte (GPL/AGPL) ni no comercial.
2. **Los modelos de IA no se empaquetan:** el usuario los descarga desde el gestor de modelos. Cada receta declara su licencia (`info.license`) y sus restricciones.
3. **Restricciones visibles y aceptadas:** si una receta tiene restricciones (territoriales o dependencias no comerciales), el gestor las muestra y la instalación pide aceptarlas expresamente. *(Implementado.)*
4. **Configuración por defecto limpia:** el proveedor por defecto debe ser un modelo sin restricciones en cuanto exista una receta así (§4). Hasta entonces, el aviso es obligatorio.
5. **Dependencias transitivas:** al añadir o cambiar una receta se revisa todo lo que instala (pesos auxiliares como el eliminador de fondo, extensiones CUDA, rasterizadores) y se anota aquí.
6. **Atribución:** los avisos de licencia de las dependencias se incluyen en «Acerca de / Créditos» (pendiente, B18).

## 2. Modelos de IA gestionados

| Receta | Licencia del modelo | Restricción | Riesgo | Estado en la app |
|---|---|---|---|---|
| **Hunyuan3D-2 mini** (forma; proveedor por defecto) | Tencent Hunyuan 3D 2.0 Community License [confirmado] | El «Territorio» excluye **la UE, el Reino Unido y Corea del Sur**; fuera de él el uso no está autorizado. Tencent actualizó la licencia del repositorio de mini para fijar esa exclusión [confirmado] | **Alto** para usuarios y para ForMax en la UE (el desarrollo y los usuarios iniciales están en España) | Aviso + aceptación |
| **Hunyuan3D-2 Paint** (texturizado) | Misma licencia comunitaria [confirmado] | Igual | Alto | Aviso + aceptación |
| **Hunyuan3D-2 mini turbo** (modo rápido FlashVDM de ForMax Shape Medium, ADR 0043) | La misma licencia que Hunyuan3D-2 mini; los pesos turbo están en el mismo repositorio [confirmado] | Igual | Alto | Incluido en la receta de Shape Medium (aviso + aceptación) |
| **Hunyuan3D-2.1** (forma; ForMax Shape Ultra, ADR 0043) | Tencent Hunyuan 3D 2.1 Community License [hipótesis: mismo texto que 2.0; la etiqueta de Hugging Face es `tencent-hunyuan-community`] | Misma exclusión territorial (UE, Reino Unido, Corea del Sur) [confirmado en este documento para 2.1]. Pesos en `.ckpt` (pickle) | Alto | Aviso + aceptación |
| **HunyuanImage-3.0** (texto → imagen; ForMax Image Max, ADR 0043) | Tencent Hunyuan Community License [hipótesis: etiqueta `tencent-hunyuan-community` en Hugging Face; las licencias de HY-Motion y WorldMirror de la misma familia excluyen la UE, el Reino Unido y Corea del Sur y fijan un límite de 1 millón de usuarios activos al mes, confirmado el 2026-12-09] | Exclusión territorial; límite de usuarios | Alto | Aviso + aceptación; solo instalable con ~230 GB de VRAM en total |
| **Hunyuan3D-Part** (P3-SAM + X-Part; ForMax Parts, ADR 0045) | Tencent Hunyuan 3D Community License [hipótesis: `LICENSE.txt` del repositorio de pesos, no leído por el límite de descargas] | Probable exclusión territorial (UE, Reino Unido, Corea del Sur) como el resto de la familia | Alto | Aviso + aceptación |
| **Sonata** (Meta; lo usan P3-SAM y X-Part) | [hipótesis: la ficha de `facebook/sonata` no declara licencia; revisar el repositorio `facebookresearch/sonata` antes de distribuir] | Desconocida | Medio | Se descarga con ForMax Parts |
| **HY-Motion 1.0 Lite** (texto → movimiento; ForMax Motion Text, ADR 0045) | Tencent HY-Motion 1.0 Community License [confirmado 2026-12-09 en `LICENSE.txt` de Hugging Face] | El «Territorio» excluye **la UE, el Reino Unido y Corea del Sur**; más de 1 millón de usuarios activos al mes requiere licencia de Tencent | Alto | Aviso + aceptación |
| **Qwen3-8B** (codificador de texto de HY-Motion) | Apache-2.0 [confirmado: ficha de Hugging Face] | — | Bajo | Se descarga con ForMax Motion Text |
| **TRELLIS image large** | Código y pesos MIT [confirmado] | `to_glb` usa **nvdiffrast** (NVIDIA Source Code License, solo uso no comercial) [confirmado: debatido en el propio repositorio]. El render de gaussianas usa el rasterizador de Inria (no comercial) [hipótesis: comprobar si nuestro motor lo carga] | Medio: el modelo es libre, el postprocesado no | Aviso + aceptación |
| **TRELLIS text large** + **CLIP ViT-L/14** (texto → 3D, se instalan con TRELLIS desde la revisión 4) | TRELLIS-text: código y pesos MIT [confirmado]. CLIP: el código de `openai/CLIP` es MIT [confirmado], pero los pesos de Hugging Face (`openai/clip-vit-large-patch14`) no declaran licencia y su ficha de modelo dice que «cualquier uso desplegado del modelo, comercial o no, está fuera de alcance» [confirmado 2026-12-05]. **Riesgo para la distribución comercial: pendiente de revisión legal** antes de ofrecer texto → 3D en una versión de pago | Usa los decodificadores de TRELLIS image y el mismo `to_glb` (nvdiffrast, no comercial) | Medio, como TRELLIS image | Aviso + aceptación (el de TRELLIS) |
| **ForMax Image Pro** = **Z-Image Turbo** (Tongyi-MAI, Alibaba) con su codificador de texto **Qwen3-4B** (texto → imagen, ADR 0034) | Apache-2.0 [confirmado 2026-12-07 en la ficha de Hugging Face] | Requiere conservar la licencia y los avisos al redistribuir; sin restricciones territoriales ni de uso comercial. Por debajo de ~20 GB de VRAM se carga en 4 bits con **bitsandbytes** (MIT) | Bajo | Aviso de licencia en el gestor |
| **ForMax Image Lite** = **Stable Diffusion XL base 1.0** + **sdxl-vae-fp16-fix** (texto → imagen, ADR 0034) | CreativeML Open RAIL++-M [confirmado] y MIT | Uso comercial permitido con restricciones de uso que hay que trasladar al usuario; sin exclusión territorial | Bajo | Aviso de licencia en el gestor |
| **Instant Meshes** (remallado en quads, B10.2; herramienta nativa opcional que se descarga al usarla por primera vez) | BSD de 3 cláusulas con un párrafo sobre mejoras (las que se publiquen o se envíen a los autores quedan licenciadas a ellos) [confirmado: LICENSE.txt del repositorio] | No se redistribuye en el instalador; si algún día se incluye, hay que añadir el aviso de copyright y la licencia a los créditos | Bajo | Aviso en la descarga |
| **manifold-3d** (booleanas, B10.7; dependencia npm empaquetada) | Apache-2.0 [confirmado: npm] | Requiere incluir la licencia y el aviso NOTICE si lo hubiera en los créditos | Bajo | Créditos |
| **three-gpu-pathtracer** (render con trazado de rayos, B13.2; dependencia npm empaquetada) | MIT [confirmado: npm] | — | Bajo | Créditos |

Las versiones posteriores de Hunyuan3D (2.1, Omni) mantienen la misma exclusión territorial [confirmado], así que actualizar de versión no lo resuelve.

**Eliminación de fondo:** nuestros motores de Hunyuan usan `hy3dgen.rembg` (paquete `rembg`). Hay que confirmar qué pesos descarga (U²-Net, Apache 2.0, sería válido) [hipótesis]. **Ojo:** otros pipelines usan RMBG de BRIA (1.4 y 2.0), que son **no comerciales** [confirmado]; no deben entrar en ninguna receta sin licencia comercial.

### Modelo de lenguaje del asistente

| Componente | Licencia | Notas |
|---|---|---|
| **llama.cpp** (`llama-server`, build b13101) | MIT | Binario oficial de GitHub, SHA-256 fijado en `electron/main/ai/llm/llm.ts`; CPU, Vulkan o Metal según el equipo |
| **ForMax Assistant Lite / Assistant / Pro** = **Qwen3.5-2B / 4B / 9B** (Alibaba Qwen; GGUF Q4_K_M de `unsloth`, con proyector de visión en 4B y 9B) | Apache 2.0 [confirmado 2026-12-09 en la ficha de Hugging Face de Qwen3.5-4B] | Sin restricciones territoriales ni de uso comercial; se verifica el tamaño y el SHA-256 que publica Hugging Face (ADR 0044) |
| **ForMax Assistant Max** = **Qwen4-35B-A3B** (Alibaba Qwen; GGUF Q4_K_M de `ggml-org`, 3 partes + proyector de visión) | Apache 2.0 [según la ficha de Hugging Face, 2026-12-04] | Igual que los anteriores; solo se descarga si el usuario lo elige |

## 3. Dependencias de la aplicación (producción)

| Paquete | Licencia |
|---|---|
| electron 45, next 16, react 19, three 0.187, three-mesh-bvh, three-bvh-csg, zod, zustand, i18next, react-i18next | MIT |
| lucide-react | ISC |
| **@kivora/nextjs 0.3.0** | **No declara licencia en `package.json`** → aclarar con su autor y dejar constancia antes de distribuir |

Dependencias futuras ya evaluadas: meshoptimizer (MIT), Manifold (Apache 2.0), QuadriFlow/Instant Meshes/AutoRemesher (permisivas; ver [evaluación de escultura](../specs/sculpting-evaluation.md)). CGAL descartada (GPL).

## 4. Alternativas con licencia comercial compatible (para sustituir o complementar)

| Modelo | Licencia [confirmado salvo nota] | Notas para ForMax |
|---|---|---|
| **TRELLIS.2-4B** (Microsoft) | MIT (código y pesos) | Mejor candidato de calidad. Su pipeline oficial depende de nvdiffrast/nvdiffrec y usa RMBG-2.0 (no comercial) para el fondo → habría que sustituir ambos. ComfyUI ya lo ejecuta de forma nativa sin dependencias no comerciales, lo que demuestra que es viable. VRAM alta |
| **Step1X-3D** (StepFun) | Apache 2.0 | Geometría + textura; ~27–29 GB de VRAM para el pipeline completo según su documentación → solo equipos potentes |
| **TripoSG** (VAST) | MIT | Solo geometría (1.5B). Su ejemplo descarga RMBG-1.4 (no comercial) → sustituir el eliminador de fondo |
| **TripoSR** | MIT | Ligero y rápido; calidad menor; útil como opción para equipos modestos |
| **Pixal3D** (Tencent ARC) | **Contradictorio**: la ficha de Hugging Face indica licencia propia con bloqueo para la UE; algunas fuentes hablan de MIT | No usar hasta aclararlo |

## 5. Acciones

| # | Acción | Estado |
|---|---|---|
| L1 | Campo `license` en las recetas, aviso en el gestor y aceptación antes de instalar | ✅ hecho |
| L2 | Receta con licencia limpia como proveedor por defecto (candidatos: TRELLIS.2 sin nvdiffrast/RMBG, TripoSG o TripoSR con U²-Net/BiRefNet propio) | Pendiente — tras PoC de instalación y calidad |
| L3 | Sustituir `to_glb` de TRELLIS por un horneado propio (UV propio + raycast BVH, ver B7.3) para eliminar nvdiffrast | Pendiente (encaja con B7.3) |
| L4 | Verificar los pesos que descarga `rembg` en nuestros motores | Pendiente (primera ejecución real) |
| L5 | Aclarar la licencia de Kivora | Pendiente (usuario) |
| L6 | Pantalla de créditos con avisos de licencia | Pendiente (B18) |
| L7 | Revisión legal antes de distribuir | Pendiente |

## 6. Qué pesos se pueden alojar en el CDN de ForMax (ADR 0030)

Servir pesos desde `cdn.formax3d.app` es **distribuirlos a terceros**, aunque solo los descargue nuestra app: cuenta lo que diga cada licencia sobre distribución. Revisado el 2026-12-07 (no es asesoramiento jurídico; confirmar con un abogado antes de distribuir comercialmente):

| Pesos | Licencia | ¿Se alojan? | Condiciones |
|---|---|---|---|
| **Hunyuan3D-2 / 2mini / Paint, HunyuanDiT** (Tencent) | Tencent Hunyuan (3D 2.0) Community License | **Sí, por decisión del propietario (2026-12-07), en contra de la recomendación de esta revisión** | La licencia no se aplica en la UE, el Reino Unido ni Corea del Sur y solo permite distribuir dentro de su «Territorio»: un CDN público sin restricción geográfica los entrega también fuera de él. **Riesgo alto, asumido por el propietario.** Para acercarse a lo que exige: (1) incluir junto a los pesos la licencia y el archivo «Notice» que pide su sección de distribución, (2) bloquear en Cloudflare las rutas `/models/hunyuan3d-*` desde la UE, el Reino Unido y Corea del Sur (pendiente; la app tendría que volver a Hugging Face cuando el CDN responda 403), (3) consultarlo con un abogado antes de distribuir la app |
| **TRELLIS-image-large, TRELLIS-text-large, TRELLIS.2-4B** (Microsoft) | MIT | Sí | Conservar el aviso de copyright y la licencia MIT junto a los archivos |
| **TripoSG** (VAST) y **sdxl-vae-fp16-fix** | MIT | Sí | Igual |
| **DINOv3 ViT-L/16** (Meta; lo usa TRELLIS.2) | DINOv3 License | **Sí, por decisión del propietario (2026-12-07)** | La licencia permite redistribuir con dos condiciones, **pendientes de cumplir**: (1) entregar una copia del acuerdo con los pesos (añadir `LICENSE.md` a la carpeta que se sube, así entra en el manifiesto y la app lo descarga con el modelo) y (2) mostrar «Built with DINOv3» en la web, la interfaz o la documentación (encaja en la pantalla de créditos, acción L6). Al servirlo el CDN ya no hace falta el token de Hugging Face del usuario |
| **Stable Diffusion XL base 1.0** (lo usan ForMax Shape Pro con texto y ForMax Image Lite) | CreativeML Open RAIL++-M | **Sí, por decisión del propietario (2026-12-07)** | Permite redistribuir entregando una copia de la licencia (incluida como `LICENSE.md` junto a los pesos) y trasladando sus restricciones de uso a los usuarios |
| **Z-Image Turbo** + codificador **Qwen3-4B** (ForMax Image Pro) | Apache-2.0 | **Sí** | Incluir la licencia Apache-2.0 (y el NOTICE, si lo publica) como `LICENSE.md` junto a los pesos, en la carpeta que se sube |
| **CLIP ViT-L/14** (lo usa ForMax Shape Max con texto) | MIT en el repositorio `openai/CLIP`; la ficha de los pesos en Hugging Face no declara licencia | **Sí, por decisión del propietario (2026-12-07)** | Se incluye la licencia MIT del repositorio junto a los pesos. Sigue pendiente confirmar que cubre también los pesos (ver la fila de TRELLIS text en la sección 2) |
| **Hunyuan3D-2.1** (ForMax Shape Ultra), **Hunyuan3D-Part** (ForMax Parts), **HY-Motion 1.0** (ForMax Motion Text) (Tencent) | Tencent Hunyuan 3D 2.1 / 3D-Part / HY-Motion 1.0 Community License | **Sí, por decisión del propietario (2026-12-10, B20.7)**, con el mismo riesgo que Hunyuan3D-2 | Mismas condiciones que la fila de Hunyuan3D-2: no se aplican en la UE, el Reino Unido ni Corea del Sur y solo permiten distribuir dentro de su «Territorio». Se suben con su `LICENSE`/`LICENSE.txt` y su `Notice.txt`/`NOTICE.txt`. Sigue pendiente el bloqueo geográfico y la consulta con un abogado |
| **Sonata** (Meta; codificador de nubes de puntos de ForMax Parts) | Apache-2.0 en el repositorio oficial `facebookresearch/sonata`; la ficha de los pesos en Hugging Face no declara licencia | **Sí (2026-12-10)** | Se incluye la Apache-2.0 del repositorio oficial como `LICENSE.md`. Pendiente confirmar que cubre también los pesos |
| **IP-Adapter** (h94; ForMax Image Lite 1.1.0) | Apache-2.0 | Sí | `LICENSE.md` con el texto Apache-2.0 junto a los pesos |
| **Qwen3-8B** (codificador de texto de ForMax Motion Text) y **CLIP ViT-L/14** | Apache-2.0 / MIT (ver fila de CLIP) | Sí | Se suben con su `LICENSE` |
| **RTMW3D-x** (OpenMMLab, réplica de Soykaf) y **YOLOX-m** (Megvii, réplica `rtmlib_models`) (ForMax Motion) | Apache-2.0 (la ficha de `rtmlib_models` declara BSD-3-Clause) | Sí | `LICENSE.md` con el texto Apache-2.0 junto a cada carpeta |
| **Qwen3.5 2B / 4B / 9B GGUF** (unsloth) y **Qwen4-35B-A3B GGUF** (ggml-org) (asistente: Lite, normal, Pro, Max) | Apache-2.0 | Sí | `LICENSE.md` con el texto Apache-2.0 junto a cada GGUF |
| **HunyuanImage 3.0** (ForMax Image Max) | Tencent Hunyuan Community License | **No se aloja** (decisión del propietario, 2026-12-09): `source: "origin"`, se baja de su origen público | — |

**Pendiente (2026-12-10):** las condiciones de DINOv3 (copia del acuerdo junto a los pesos ya incluida; falta mostrar «Built with DINOv3») siguen sin revisar del todo, también ahora que lo usa ForMax Shape Max 2.

Lo que se aloja está en `cdn/models.config.json`. Añadir una carpeta ahí exige añadir antes su fila a esta tabla.

## Fuentes

- Hunyuan3D-2 (licencia): https://huggingface.co/tencent/Hunyuan3D-2/blob/main/LICENSE
- Hunyuan3D-2mini (cambio de licencia): https://huggingface.co/tencent/Hunyuan3D-2mini/commit/c2da20435b154a4437a6fa319ecb4a57e23a14d3
- TRELLIS y nvdiffrast: https://github.com/microsoft/TRELLIS/issues/298
- TRELLIS.2-4B: https://huggingface.co/microsoft/TRELLIS.2-4B
- TRELLIS.2 nativo sin dependencias no comerciales en ComfyUI: https://blog.comfy.org/p/trellis2-and-pixal3d-are-now-native
- RMBG-1.4 (no comercial): https://huggingface.co/briaai/RMBG-1.4
- Step1X-3D: https://huggingface.co/stepfun-ai/Step1X-3D
- TripoSG: https://github.com/VAST-AI-Research/TripoSG
- Pixal3D (ficha): https://huggingface.co/TencentARC/Pixal3D/blob/main/README.md
- Tencent Hunyuan 3D 2.0 Community License (territorio y distribución): https://huggingface.co/tencent/Hunyuan3D-2/blob/main/LICENSE
- DINOv3 License (redistribución y «Built with DINOv3»): https://ai.meta.com/resources/models-and-libraries/dinov3-license
- TRELLIS.2-4B (MIT): https://huggingface.co/microsoft/TRELLIS.2-4B
