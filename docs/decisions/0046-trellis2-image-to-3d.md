# 0046 — TRELLIS.2 imagen → 3D (ForMax Shape Max 2) y exportación GLB sin datos del editor

- **Estado:** implementada (2026-12-09). Tests de TypeScript en verde; falta instalar el modelo y probar el motor en el equipo del usuario (RTX 5070, 12 GB)
- **Fecha:** 2026-12-09
- **Origen:** B19 «Fidelidad de la IA local» ([plan](../specs/local-ai-fidelity-plan.md)), tareas B19.0.1 y B19.1

## Contexto
- En el banco de pruebas del 2026-12-09, **ForMax Shape Max** seguía siendo TRELLIS 1 (`trellis-image-large`), aunque los pesos de **TRELLIS.2-4B** ya se descargaban para pintar (ForMax Paint Max, ADR 0028). TRELLIS.2 genera forma y materiales PBR (color base, rugosidad, metalizado y opacidad) en una sola pasada, hasta 1536³. Oficialmente pide 24 GB, pero en modo de poca memoria (cada modelo en la GPU solo mientras trabaja) cabe en 12 GB a 512 y 1024.
- Al exportar a GLB, cada nodo llevaba en `extras` el `Material` que `SceneSync` guarda en `userData.formaxOriginalMaterial` (para los modos de sombreado). El exportador de glTF serializa `userData`, texturas incluidas: un modelo de 40.000 triángulos pesaba entre 32 y 115 MB en vez de unos 2 MB.

## Decisión
- **Exportación:** `buildRoot` (`src/io/exporters/export-model.ts`) quita del árbol que se exporta los datos solo del editor (`stripEditorData`): la clave `formaxOriginalMaterial` y cualquier objeto de Three.js en `userData`. Los valores simples (el id del nodo) se quedan. Un test lo comprueba con glTF.
- **Modelo nuevo `trellis2-image`**, alias provisional **ForMax Shape Max 2** (`cdnId` `shape-max-2`), proveedor `trellis2`. No sustituye todavía a Shape Max (TRELLIS 1), que sigue dando texto → 3D y la multivista hasta B19.5. Decidir con el propietario si pasa a llamarse Shape Max cuando se haya probado.
- **Misma construcción que Paint Max:** la fuente fijada, los paquetes y las extensiones nativas están en una constante común (`TRELLIS2_BUILD`, `electron/main/ai/runtime/models.ts`). Cada modelo mantiene su propio entorno: es más sencillo y robusto que compartir uno, a cambio de unos 8 GB de disco y de volver a compilar las extensiones. Los pesos sí se comparten (`weights/`): las piezas de textura y DINOv3 no se vuelven a descargar.
- **Pesos:** `pipeline.json` y los checkpoints de estructura, forma (512 y 1024) y textura de `microsoft/TRELLIS.2-4B`, más el decodificador de estructura dispersa que TRELLIS.2 toma de `microsoft/TRELLIS-image-large` (`ckpts/ss_dec_conv3d_16l8_fp16`). Como los motores funcionan sin conexión, el motor apunta en su configuración local a la copia en disco de los checkpoints de otros repositorios.
- **Motor propio** `resources/ai-engines/trellis2_engine.py`: una imagen (la frontal si llegan varias), resolución 512 / 1024 / 1536 (tuberías `512`, `1024_cascade`, `1536_cascade`) y pasos por muestreador (12 por defecto). Va etapa a etapa en lugar de llamar a `run()` para dar progreso real (estructura, forma —dos pasadas en las cascadas—, textura y malla) y enviar los vóxeles en cuanto existen. La malla sale con remallado, reducción al límite de caras, UV y horneado PBR (`o_voxel.postprocess.to_glb`).
- **Arreglos comunes** en `resources/ai-engines/formax_trellis2.py`, que antes estaban dentro del motor de Paint Max: rembg en lugar de RMBG-2.0 (no comercial), alternativa SDPA cuando xformers no tiene núcleos para la GPU, nombres de atributos de DINOv3 y la configuración local (DINOv3 local, rembg, `low_vram`).
- **Opciones:** con Shape Max 2 se muestran «Resolución» y «Pasos por etapa». Se ocultan Pasos, Guía y Octree, que son de Hunyuan y TripoSG.
- **CDN:** de momento no se sube. Los pesos vienen de Hugging Face, como la parte de TRELLIS.2 que no está en el CDN. Se decide en B19.8 para no duplicar en R2 los archivos de Paint Max.

## Consecuencias
- Forma y textura PBR locales en un solo paso, sin pasar por «Texturizar». Hay que medir tiempo, VRAM y calidad frente a A–G en el comparador.
- Requisitos: CUDA, 12 GB de VRAM, 24 GB de RAM (los modelos esperan en la CPU en modo de poca memoria) y unos 28 GB de disco. En Windows es experimental: hay que compilar las extensiones.
- El límite de caras (40.000 por defecto) recorta el detalle fino de la malla. Lo resuelve B19.2 (hornear normales desde la malla alta).
- La multivista (B19.5) podrá reutilizar `get_cond` con varias imágenes, que el pipeline ya acepta como lista.
