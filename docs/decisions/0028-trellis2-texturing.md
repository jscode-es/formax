# ADR 0028: TRELLIS.2 como motor local de texturizado PBR

- **Estado:** aceptada (prueba técnica superada en el equipo del usuario, 2026-12-06)
- **Contexto:** Hunyuan3D-2 Paint turbo tarda ~8 min (~2 min con la VRAM libre), da resultados irregulares, solo pinta color base y su licencia excluye la UE (B6.8, [evaluación](../specs/ai-texturing-evaluation.md)).

## Decisión
- Receta gestionada `trellis2-texture` (MIT; imagen DINOv3 con la licencia de Meta, que permite uso comercial con condiciones). Pesos de texturizado de TRELLIS.2-4B + DINOv3 (restringido en Hugging Face).
- **Token de Hugging Face** guardado cifrado con el llavero del sistema, junto a las claves de la nube (Ajustes › IA › Token de Hugging Face); si no hay, se usa `HF_TOKEN`/`HUGGINGFASE_PERSONAL_TOKEN` del entorno. Solo se pasa al proceso de descarga. Las recetas con pesos restringidos declaran `hfGated`.
- **Windows:** las extensiones nativas se compilan desde commits fijos con correcciones para MSVC/nvcc (`resources/ai-engines/build_git_extension.py`): FlexGEMM (`x.template data_ptr<T>()`) y o-voxel (conversiones de tamaño, literales `1e-6d`, `<torch/extension.h>` en CUDA).
- **Motor** (`trellis2_paint_engine.py`): rembg en lugar de RMBG-2.0 (no comercial); DINOv3 con el nombre de bloques que espera TRELLIS.2 en transformers recientes; atención con PyTorch SDPA cuando xformers no tiene kernels para la GPU (RTX 50, capacidad 12.0); `low_vram`.

## Resultado medido (RTX 5070, 12 GB, cofre de 40 000 triángulos)
| | Tiempo | Resultado |
|---|---|---|
| Hunyuan3D-2 Paint turbo | ~8 min (≈2 min con la VRAM libre) | Irregular, solo color base |
| TRELLIS.2 a 512 | ~1 min de texturizado (+42 s la primera carga del modelo) | Madera, flejes de hierro y remaches de latón bien colocados, PBR |
| TRELLIS.2 a 1024 | ~2 min | Más detalle (vetas, cerradura grabada) |

## Consecuencias
- TRELLIS.2 pasa a ser el candidato a modelo de texturizado local por defecto (pendiente de confirmar con el usuario). Hunyuan Paint queda como alternativa con aviso de licencia.
- Instalación pesada (~20 GB, compilación de 4 extensiones); falta que el instalador no recompile lo que ya está instalado.
