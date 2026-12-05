# 0025 — TripoSG como modelo local sin restricción territorial

- **Estado:** implementada y probada en el equipo del usuario; falta que el usuario decida si pasa a ser el modelo por defecto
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
- **Proveedor:** `triposg`, desde una imagen o desde texto (sin multivista).
- **Texto → 3D (revisión 2 de la receta):** la descripción se dibuja primero con **SDXL 1.0 base** (licencia CreativeML Open RAIL++-M: uso comercial permitido con restricciones de uso, sin exclusión territorial) y su VAE fp16 corregido (MIT). SDXL se carga en la primera petición de texto y se queda en la memoria del sistema; con `enable_model_cpu_offload` solo pasa a la GPU el componente activo, junto a TripoSG. La imagen dibujada vuelve a la app como referencia del modelo. Solo se descargan los pesos fp16 (unos 7 GB).

## Medido (2026-12-05, RTX 5070 de 11,9 GB, Windows)
- **Instalación:** sin compilar nada; el parche de `diso` se aplicó.
- **Prueba:** casa estilizada de los ejemplos del repositorio (MIT), con 30 pasos y un límite de 40 000 caras.
  - Primera vez: unos 4 min 30 s, de los que unos 2 min 15 s son la importación y la carga del modelo.
  - Con el modelo ya cargado: unos 2 min 15 s (33 s de difusión y alrededor de 1 min 40 s para extraer la malla con marching cubes en CPU).
- **Calidad:** forma muy fiel a la imagen (puerta, ventanas, escalones y tejado curvo), sin agujeros visibles.
- **Sin medir:** VRAM. La extracción de la malla en CPU es el cuello de botella; el decodificador rápido (`diso`) lo reduciría, pero necesita compilarse.

## Pendiente
- **Comparar con Hunyuan3D-2 mini** usando las mismas imágenes.
- **Si cumple, el usuario decide** si pasa a ser el modelo por defecto en la UE.
- **Textura sin Hunyuan Paint:** sigue abierto (B6.8).
