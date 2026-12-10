# Plan: máxima fidelidad con IA local (B19)

> Petición del usuario (2026-12-09): mejorar al máximo la generación 3D y el pintado **en local**, con modelos rápidos y eficientes, y sacar varias vistas a partir de una sola imagen para obtener mejores modelos. Seguimiento de tareas en [progress.md › B19](../progress.md).

## Punto de partida (banco de pruebas del 2026-12-09)

Misma imagen (estatuilla chibi de Atenea), semilla 42, RTX 5070 (11,9 GB). Comparador: artifact «Comparador IA 3D · Atenea»; GLB originales en `Claude outputs/comparador-ia/`.

| Id | Forma | Textura | Tiempo aprox. | Notas |
|---|---|---|---|---|
| A | Shape Medium, modo rápido | Paint Max (512 vóx., 1024 px) | 1 min 55 s | |
| B | Shape Medium normal (50 pasos, octree 512) | Paint Pro (2048 px) | 5 min 40 s | |
| C | Shape Ultra (50 pasos, octree 512) | Paint Max (1024 vóx., 2048 px) | 12 min 18 s | incluye la primera carga |
| D | Shape Max (TRELLIS 1) | la suya | 2 min 55 s | 25 k triángulos |
| E | Shape Pro (TripoSG, CFG 7) | Paint Max | 4 min 51 s | |
| F | Tripo (nube) | Tripo | 1 min 10 s | trae color, normales y rugosidad; llega girado 90° |
| G | Shape Medium rápido | Tripo (nube) | 2 min 40 s | **el mejor resultado según el usuario** |

Conclusiones:

- La diferencia la marca sobre todo la **textura**. Tripo entrega mapas de normales y rugosidad; los pintores locales, solo color (Paint Max añade rugosidad y metalizado).
- **Límite de caras antes de pintar = 40 000**: A, B, C y E salen con exactamente 40 k triángulos, y en ese recorte se pierde el detalle fino (pelo, relieves del escudo y del casco).
- La imagen de entrada mostraba el aviso «El objeto toca el borde».
- **Fallo de exportación:** cada GLB exportado pesa entre 32 y 115 MB por el `extras.formaxOriginalMaterial` de los nodos (hasta ~100 MB de JSON). Sin ese dato y con las texturas en WebP, quedan en 1,3–2,1 MB.
- **Shape Max sigue siendo TRELLIS 1** (`trellis-image-large`), aunque los pesos de TRELLIS.2 ya se descargan para Paint Max.

## Investigación (diciembre de 2026)

| Modelo | Para qué | Licencia | VRAM / tiempo | Encaje en ForMax |
|---|---|---|---|---|
| **TRELLIS.2-4B** (Microsoft, dic. 2025) | Imagen → forma + PBR (color base, rugosidad, metalizado, opacidad), hasta 1536³ | MIT | Oficial: 24 GB. Con modo poca memoria: ~90 s a 1024³ en una RTX 3060 de 12 GB (guía de la comunidad) | Pesos **ya instalados** por Paint Max. Sustituye a TRELLIS 1 |
| **Pixal3D** (Tencent ARC + Tsinghua, SIGGRAPH 2026) | Imagen → 3D **alineado a los píxeles** de la entrada; multivista con cámaras conocidas (`inference_mv.py`, septiembre de 2026) | MIT (terceros según NOTICE) | `--low_vram` (1024 en vez de 1536); sin cifras publicadas | Rama `main` sobre TRELLIS.2, misma instalación. El que más fidelidad da a la imagen |
| **Qwen-Image-Edit-2511** + LoRA «Multiple Angles» | Generar vistas nuevas desde una imagen (96 posiciones: 4 elevaciones × 8 azimuts × 3 distancias) | Base Apache-2.0; **revisar la licencia del LoRA** | INT4 (Nunchaku) ~11,3–11,8 GB; Lightning de 4 u 8 pasos (~10× más rápido) | Generador de vistas para la Multivista; FP4 nativo en RTX 50 |
| **MV-Adapter** (SDXL) | Varias vistas desde una imagen (768 px) y vistas guiadas por geometría para texturizar | Apache-2.0 | Más ligero que Qwen-Edit | Alternativa ligera; comparte SDXL con Shape Pro e Image Lite |
| **Hunyuan3D-2mv** | Forma desde varias vistas (frontal, izquierda, trasera, derecha) | Tencent Hunyuan Community | ~1,1 B parámetros | Motor multivista dentro de la familia Hunyuan que ya usamos |
| **Hunyuan3D-Paint 2.1** (RomanTex + MaterialMVP) | Mejor pintor PBR abierto | Tencent Hunyuan Community | 21 GB para textura | Solo para equipos de 24 GB o más (principio 8) |
| Real-ESRGAN | Escalar texturas | BSD-3 | Bajo | Paso final opcional (Paint 2.1 ya lo usa) |
| Hunyuan3D-Omni | Forma con control (caja, puntos, vóxeles, esqueleto) | Tencent Hunyuan Community | ~10 GB | Proporciones; no es prioridad para la fidelidad |
| SAM 3D Objects (Meta) | Reconstrucción desde foto real (oclusión, varios objetos, colocación); ejemplo en gaussianas | Licencia SAM (propia: revisar uso comercial) | Fuentes externas: Linux, ~32 GB, descarga con aprobación | **Evaluar** (B19.9): probable solo para equipos grandes |

Advertencia honesta: ComfyUI (agosto de 2026) reconoce que los generadores cerrados (Hunyuan 3D, Tripo, Rodin) siguen superando a TRELLIS.2 y Pixal3D. El objetivo es acercarse lo máximo posible y dejar el híbrido (forma local + textura en la nube) como opción de un clic.

Fuentes principales: microsoft.github.io/TRELLIS.2 · huggingface.co/microsoft/TRELLIS.2-4B · arxiv.org/abs/2605.10922 (Pixal3D) · github.com/TencentARC/Pixal3D · blog.comfy.org («trellis2 and pixal3d are now native») · huggingface.co/fal/Qwen-Image-Edit-2511-Multiple-Angles-LoRA · github.com/ModelTC/Qwen-Image-Lightning · huggingface.co/huanngzh/mv-adapter · github.com/Tencent-Hunyuan/Hunyuan3D-2.1 · trellis2.app/blog/trellis-2-low-vram · github.com/facebookresearch/sam-3d-objects.

## Fases

Orden por impacto y coste. Cada fase se mide en el banco de pruebas (B19.0) antes de pasar a la siguiente.

1. **Base de medida:** arreglar la exportación, imágenes de referencia fijas y modo «Comparar configuraciones» dentro de la app.
2. **Ganancias sin modelos nuevos:** TRELLIS.2 completo como Shape Max y horneado de normales y AO desde la malla alta.
3. **Fidelidad a la imagen:** Pixal3D.
4. **Varias vistas desde una imagen:** generador de vistas y forma multivista.
5. **Textura:** pintado multivista, escalado y ajustes predefinidos (incluido el híbrido).

## Criterios de aceptación comunes

- Funciona en una GPU de 12 GB (RTX 5070) en modo poca memoria; en equipos peores, la compatibilidad (`shared/ai/compatibility.ts`) dice «con limitaciones» o «no compatible» con el motivo, **antes** de instalar.
- Cada modelo nuevo: receta con commit fijado, alias ForMax (el nombre real solo en licencias y créditos), entrada en `cdn/models.config.json`, fila en `docs/legal/licensing.md`, textos en los 13 idiomas y ADR.
- Mejora visible frente a A–G en el comparador y tiempos anotados en esta página.
