# 0025 — TripoSG como modelo local sin restricción territorial

- **Estado:** propuesta (implementada; falta instalarla y medirla en la GPU del usuario, y que el usuario apruebe si pasa a ser el modelo por defecto)
- **Fecha:** 2026-12-05

## Contexto
La licencia de Hunyuan3D-2 (forma y pintado) excluye la UE, el Reino Unido y Corea del Sur, y el usuario está en España. TRELLIS (MIT) no arranca en Windows con el instalador actual: le faltan dependencias que hay que compilar, y pide 16 GB de VRAM. Hace falta un modelo local para imagen → 3D con una licencia que permita la distribución comercial en la UE y que quepa en GPU de consumo.

## Decisión
Se añade **TripoSG** (VAST-AI) como modelo gestionado:
- **Licencia:** MIT para el código y los pesos.
  - El repositorio quita el fondo con RMBG-1.4 de BRIA (no comercial). Se sustituye por **rembg/U²-Net** (Apache-2.0).
  - Para extraer la malla, el repositorio usa `diso`, una extensión CUDA que en Windows necesita compilador. Se sustituye por **marching cubes de scikit-image**, el decodificador jerárquico, con `use_flash_decoder=False`. Un parche del instalador hace opcional la importación de `diso`.
- **Requisitos:** NVIDIA con CUDA y unos 8 GB de VRAM (según el repositorio; sin medir aquí). Windows y Linux, unos 9 GB en disco.
- **Instalación:**
  - el `requirements.txt` del repositorio se omite (opción nueva `skipRequirements`), porque fija `numpy==1.22.3` y exige `diso`; los mismos paquetes se instalan sin esas dos piezas;
  - pesos `VAST-AI/TripoSG`.
- **Motor** (`resources/ai-engines/triposg_engine.py`): genera desde una sola imagen y da progreso real paso a paso (`callback_on_step_end`). Solo crea la forma: la textura se añade después con «Texturizar con IA».
- **Proveedor:** `triposg`, solo con imagen (sin texto ni multivista).

## Pendiente
- **Instalarlo y medirlo** en la RTX 5070: tiempo, VRAM y calidad frente a Hunyuan3D-2 mini con las mismas imágenes. No se promete nada sin esas medidas.
- **Si cumple, el usuario decide** si pasa a ser el modelo por defecto en la UE.
- **Texto → 3D sin Hunyuan:** necesita un modelo de texto → imagen con licencia compatible (por ejemplo, SDXL con OpenRAIL++, sin restricción territorial) delante de TripoSG.
- **Textura sin Hunyuan Paint:** sigue abierto (B6.8).
