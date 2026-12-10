# 0045 — ForMax Parts (Hunyuan3D-Part) y ForMax Motion Text (HY-Motion)

- **Estado:** implementada (2026-12-09). Tiene tests la parte de TypeScript (dividir por etiquetas, articulaciones SMPL-H); falta probar los motores en el equipo del usuario
- **Fecha:** 2026-12-09
- **Origen:** revisión de los repositorios de Tencent-Hunyuan; el usuario pidió Hunyuan3D-Part completo (P3-SAM y X-Part) y HY-Motion en modo poca memoria, «aunque no sea compatible»

## Contexto
- **Hunyuan3D-Part** tiene dos modelos en un solo pipeline (`PartFormerPipeline`): **P3-SAM** etiqueta cada triángulo de una malla con una parte (`predict_aabb` → cajas, etiquetas por cara y malla) y **X-Part** (versión ligera) genera cada parte como una malla nueva y cerrada, usando las cajas de P3-SAM. Pesos en `tencent/Hunyuan3D-Part` (~9,5 GB). Ambos usan **Sonata** (Meta, Point Transformer V3), que por defecto pide FlashAttention, spconv y torch_scatter.
- **HY-Motion 1.0** crea movimiento humano (esqueleto SMPL-H, 30 fps) a partir de texto. Tencent pide 24 GB de VRAM porque los codificadores de texto (Qwen3-8B y CLIP) van en la GPU; un proyecto de la comunidad (hymotion-local, MIT) lo hace funcionar en 12 GB sacando parte de Qwen de la GPU. Algunos archivos del repositorio están en Git LFS.

## Decisión
- **ForMax Parts** (`hunyuan3d-part`, motor `parts_engine.py`, tarea `parts`):
  - **Dividir en partes con IA** (Modelado, `modeling.aiParts`): la malla mostrada (con modificadores) viaja como GLB; P3-SAM devuelve una etiqueta por triángulo (JSON). Si P3-SAM limpió la malla, las etiquetas se pasan a los triángulos originales por el centro más cercano. En la app, `splitByLabels` (`geometry/mesh/separate.ts`, puro, con tests) parte la malla con el mismo código que «Separar piezas»: se conservan material, UV, colores, costuras, grupos y quads. Los triángulos sin parte y las partes de menos del 0,2 % pasan a la parte que más tocan. Un paso de deshacer; las piezas tienen su propio pivote.
  - **Completar partes con IA** (`modeling.aiPartsComplete`): X-Part devuelve un GLB con una malla por parte, encajada en la caja del original. Se importa como grupo en el sitio del objeto, que se conserva. Un paso de deshacer.
  - **Sonata sin compilar:** el motor parchea `sonata.load` para guardar los pesos en la carpeta de la app y, sin `flash_attn`, cargar con `enable_flash=False` y parches de 1024 puntos (lo que propone el README de Sonata). `torch_scatter` se sustituye por un módulo propio en PyTorch puro (`resources/ai-engines/shims/torch_scatter`: `segment_csr`, `scatter*`) cuando no está instalado. spconv usa la misma rueda que ForMax Shape Max (`spconv-cu126`).
  - Solo CUDA (spconv y autocast en bf16), Windows experimental. La VRAM no está publicada: se piden 12 GB y se medirá en la primera prueba.
- **ForMax Motion Text** (`hy-motion`, motor `motion_engine.py`, tarea `motion`): **Animar desde texto con IA** (Animación, `animation.textMotion`) usa la descripción y la duración del panel «Animación con IA».
  - **Modo poca memoria:** el modelo Lite (0,46B) va en la GPU; `HYTextModel` (Qwen3-8B + CLIP) se queda en la CPU (se anula su `_apply`, así `pipeline.to()` no lo mueve) y guarda la codificación del último texto. Pide 8 GB de VRAM y 32 GB de RAM.
  - El motor devuelve las posiciones de las articulaciones (busca en la salida `dict` de `T2MRuntime` la matriz de forma `(…, fotogramas, 22|24|52, 3)`). En la app, `parseSmplhJson` (`geometry/rig/smplh.ts`, puro, con tests) toma 17 articulaciones del cuerpo y el nacimiento del dedo medio como mano. Los ejes del actor salen del propio cuerpo (pelvis → cuello, cadera derecha → izquierda), así vale aunque la salida venga con Z arriba o girada. Después pasa por el mismo `retargetMocap` que «Animación desde vídeo» (ADR 0040).
  - Los codificadores de texto se leen de `ckpts/` (`USE_HF_MODELS=0`): el motor crea enlaces (*junction* en Windows, sin permisos de administrador) a las carpetas de pesos de la app. CLIP ViT-L/14 se comparte con ForMax Shape Max. El reescritor de prompts (otro LLM) va desactivado.
  - `requirements.txt` fija torch 2.5.1 (sin Blackwell) y el SDK de FBX: se instala la lista sin esas fijaciones. Nuevo paso de instalación `fetch_lfs.py`: sustituye los punteros de Git LFS del archivo del commit por los archivos reales de `media.githubusercontent.com`, comprobando su SHA-256.
- Código de los dos repositorios fijado a un commit (`e96be06`, `c71ea6c`).

## Consecuencias
- Ambos tienen licencias comunitarias de Tencent que **excluyen la UE, el Reino Unido y Corea del Sur** y fijan un límite de 1 millón de usuarios activos al mes (confirmado en HY-Motion). Sonata: licencia de los pesos sin confirmar ([licencias](../legal/licensing.md)).
- Desinstalar ForMax Motion Text borra también la carpeta de CLIP, que comparte con ForMax Shape Max. Pasa lo mismo con otros pesos compartidos de antes; queda pendiente contar referencias.
- Sin probar en GPU: el parche de Sonata (otro nombre de módulo o firma de `load`), el sustituto de torch_scatter, la normalización de X-Part (se encaja por caja), las claves de la salida de HY-Motion y si `T2MRuntime` mueve el codificador por otra vía. Cada fallo se ve en el registro del modelo.
