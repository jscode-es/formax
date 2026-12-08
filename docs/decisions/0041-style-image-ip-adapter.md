# 0041 — Imagen de estilo con ForMax Image Lite e IP-Adapter

- **Estado:** implementada (2026-12-08). Tiene tests la parte de TypeScript; falta probar el motor en la app (reparar ForMax Image Lite para descargar el adaptador)
- **Fecha:** 2026-12-08
- **Sustituye:** el candidato de la fase 3 de [estilos de proyecto](../specs/style-kits.md) (IP-Adapter de HunyuanDiT)

## Contexto
La fase 3 de los estilos de proyecto (B6.7) pide que las imágenes «se parezcan» a unas referencias en el estilo, no en el contenido. La prueba técnica del IP-Adapter de HunyuanDiT (2026-12-08) lo descartó:
- No funciona con diffusers: necesita el repositorio original de Tencent y sus pesos completos (*module*), no la versión *distilled* que ya usa la app.
- La licencia Tencent Hunyuan Community excluye la UE.

## Decisión
- **Modelo:** ForMax Image Lite (SDXL base 1.0) con **IP-Adapter Plus para SDXL** de h94 (Apache-2.0) y su codificador de imagen OpenCLIP ViT-H/14 (MIT). Unos 3,4 GB más.
  - Encaja en el motor de imagen actual (`image_engine.py`): `load_ip_adapter` de diffusers.
  - El adaptador se carga con el modelo, antes de pasarlo a la GPU, para que la descarga a CPU también controle su codificador.
- **Solo estilo (InstantStyle):** la imagen actúa solo en el bloque de estilo de la UNet (`up.block_0`, atención 1), con la fuerza elegida. Así se toma la paleta, el acabado y el trazo, no el objeto de la imagen. Cuando no hay imagen de estilo, la fuerza es 0 con una imagen en blanco (diffusers exige una imagen mientras el adaptador está cargado).
- **Dónde se guarda:** en el estilo de la biblioteca (`AiStyle.styleImage`), como data URL reducida a 512 px en JPEG (unos 50–100 KB), con `styleStrength` (0..1, por defecto 0,6). Se edita en el diálogo del estilo: elegir, cambiar o quitar la imagen y la fuerza.
- **Dónde se aplica:** a todo lo que dibuja una imagen con el modelo de imagen (`drawReference`): estudio de imagen, referencias para texturizar y rellenos con IA de Pintura.
  - Con el modelo de imagen en «Automático» y una imagen de estilo, se usa ForMax Image Lite si está instalado.
  - Si el usuario eligió otro modelo, se avisa una vez por sesión de que ese modelo no la usa.
- **Receta:** `sdxl-image` revisión 2 (añade los pesos de `h94/IP-Adapter`); las instalaciones anteriores aparecen como pendientes de actualizar. Mientras el adaptador falte, el motor dibuja sin él y lo dice en el registro.

## Consecuencias
- El texto → 3D directo sigue dibujando con HunyuanDiT dentro del motor de Hunyuan3D, que no lee la imagen de estilo. Para usarla: dibujar en el estudio de imagen y generar desde la imagen.
- Una sola imagen de estilo por estilo; varias imágenes (media de sus embeddings) queda para más adelante.
- VRAM: +1,3 GB aprox. en fp16 con el modelo entero en la GPU; con menos de 12 GB se descarga a CPU como antes.
- La CDN no sirve aún los pesos del adaptador: se bajan de Hugging Face hasta que se suban.
