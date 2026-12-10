# 0043 — FlashVDM, Hunyuan3D-2.1 (forma) y HunyuanImage-3.0

- **Estado:** implementada (2026-12-09). Tiene tests la parte de TypeScript (compatibilidad con varias GPU); falta probar los motores en el equipo del usuario
- **Fecha:** 2026-12-09
- **Origen:** revisión de los repositorios de Tencent-Hunyuan (2026-12-09); el usuario pidió añadir los tres

## Contexto
- **FlashVDM** acelera la generación de formas de Hunyuan3D-2: un decodificador más ligero (*Lightning Vecset Decoder*) y un DiT destilado (*turbo*) que funciona en 5 pasos en lugar de 30–50. Ya viene en el código de Hunyuan3D-2 (`enable_flashvdm()`) y los pesos turbo del modelo mini están en `tencent/Hunyuan3D-2mini`.
- **Hunyuan3D-2.1** genera formas más detalladas (DiT de 3.3B, ~10 GB de VRAM). Su pintado PBR pide ~21 GB y ya se descartó en la [evaluación de texturizado](../specs/ai-texturing-evaluation.md).
- **HunyuanImage-3.0** es un modelo de texto → imagen de 80.000 millones de parámetros (mezcla de expertos, 13.000 millones activos). Tencent pide al menos 3 GPU de 80 GB y no hay versión reducida. El usuario eligió tenerlo **instalable en local** aunque en su equipo (RTX 5070, 12 GB) no sea compatible.

## Decisión
- **FlashVDM → «Modo rápido» de ForMax Shape Medium** (opción `fastShape`, activada por defecto, visible solo con ese modelo).
  - La petición lleva `params.fast`. El motor (`hunyuan_engine.py`) carga el DiT turbo (`hunyuan3d-dit-v2-mini-turbo`), llama a `enable_flashvdm(mc_algo="mc")` y genera en 5 pasos; «Pasos» se ignora.
  - Hay una sola variante en memoria: cambiar entre normal y rápido la recarga (unos segundos). El motor arranca con la turbo, que es la que se usará por defecto.
  - `mc_algo="mc"`: el algoritmo `dmc` necesitaría la extensión nativa `diso`.
  - Receta `hunyuan3d-2mini` revisión 5 (descarga ~2 GB más); las instalaciones anteriores se ven como pendientes de actualizar.
- **Hunyuan3D-2.1 → ForMax Shape Ultra** (`hunyuan3d-21`, proveedor `hunyuan3d21`), **solo forma e imagen → 3D**.
  - Mismo motor que Shape Medium con `--package hy3dshape`: el paquete de forma del repositorio 2.1 se importa desde su carpeta (sin instalar). La vista previa de la forma temprana (ADR 0039) y la limpieza de la malla se usan si el paquete las tiene.
  - Código fijado al commit `82920d6`; no se usa su `requirements.txt` (incluye bpy, deepspeed, cupy, gradio y el pintado), solo lo que importa la forma.
  - Pesos `tencent/Hunyuan3D-2.1/hunyuan3d-dit-v2-1`: se publican como `.ckpt` (pickle). PyTorch 2.6+ solo carga tensores por defecto, así que el motor arranca con `TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1`. Riesgo aceptado: los pesos vienen del repositorio oficial de Tencent y solo se cargan en ese proceso.
  - Sin texto → 3D (el repositorio no lo trae) ni textura: se texturiza con «Texturizar con IA».
- **HunyuanImage-3.0 → ForMax Image Max** (`hunyuan-image-3`), en el motor de imagen (`--kind hunyuanimage3`) con el código remoto del propio modelo (`trust_remote_code`) y `device_map="auto"` repartido entre todas las GPU.
  - **Compatibilidad con varias GPU:** nuevo requisito `multiGpu` en `ModelRequirements`: la VRAM de todas las tarjetas NVIDIA se suma (`totalNvidiaVram`). Pide 230 GB (3 tarjetas de 80 GB informan ~3 × 79,6 GB), 192 GB de RAM y 190 GB de disco. Por debajo del 60 % se bloquea la instalación, como el resto de modelos.
  - Los pesos van a `weights/tencent/HunyuanImage-3` (sin punto: su código remoto falla con un punto en la ruta). Nuevo campo `dir` en los pesos de las recetas, usado al descargar y al desinstalar.
  - Primero en «Automático» del modelo de imagen: solo se instala en máquinas que pueden ejecutarlo.
  - Su API no tiene *negative prompt* ni pasos con progreso: lo que hay que evitar se añade a la descripción y el progreso se muestra como indeterminado. Usa FlashInfer si está instalado.

## Consecuencias
- Los tres modelos tienen la licencia comunitaria de Tencent Hunyuan, que **excluye la UE, el Reino Unido y Corea del Sur** ([licencias](../legal/licensing.md)). Se muestran con la restricción territorial y la aceptación previa, como Hunyuan3D-2.
- Ninguno está en la CDN: los pesos vienen de Hugging Face. Alojar Shape Ultra en la CDN es decisión del propietario (sección 6 de licencias).
- FlashVDM cambia lo que hace ForMax Shape Medium por defecto: si la calidad baja demasiado en la prueba, se puede dejar desactivado por defecto.
- Sin probar en GPU: firmas de `enable_flashvdm`, el planificador del DiT turbo con la vista previa temprana (si falla, solo se apaga la vista previa), la carga del `.ckpt` de 2.1 y los argumentos de `generate_image` de HunyuanImage-3.0 (el motor quita los que no acepta).
