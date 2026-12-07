# Evaluación: mejorar el pintado con IA (B6.8)

- **Estado:** prueba técnica de TRELLIS.2 hecha (2026-12-06): ~1 min a 512 y ~2 min a 1024 en la RTX 5070, buena calidad PBR. Ver [ADR 0028](../decisions/0028-trellis2-texturing.md)
- **Fecha:** 2026-12-05
- **Motivo:** el pintado con Hunyuan3D-2 Paint turbo tarda unos 8 minutos en una RTX 5070 (12 GB) y el resultado es irregular. El usuario pide mejorar la calidad del pintado (y de modelos y rig), aprovechando también Claude, Codex y Copilot CLI.

## 1. Un problema que va antes que la calidad: la licencia de Hunyuan en la UE
- La licencia de Hunyuan3D (2.0, 2.1 y Omni) **excluye de su «Territorio» la UE, el Reino Unido y Corea del Sur** (ya anotado en `docs/legal/licensing.md`).
- Una comparativa de 2026 lo resume igual: licencia comunitaria «no concedida en la UE, el Reino Unido ni Corea del Sur» (3dvalley.com).
- **Consecuencia:** el usuario está en España, y el modelo de forma y pintado que la app usa por defecto no está autorizado allí. Cambiar a Hunyuan3D 2.1 no lo arregla, porque mantiene la misma exclusión.
- **Recomendación:** el pintado (y, a ser posible, también la forma) por defecto debe pasar a un modelo con licencia permisiva. Hunyuan queda como opción que el usuario instala aceptando él la licencia, que es como funciona hoy.

## 2. Candidatos

| Modelo | Licencia | Qué hace | VRAM | Encaje con 12 GB |
|---|---|---|---|---|
| **TRELLIS.2-4B** (Microsoft) | MIT (código y pesos) | Imagen → 3D con materiales PBR (color base, rugosidad, metálico y opacidad) y **pipeline para texturizar una malla existente** (`Trellis2TexturingPipeline`, `example_texturing.py`) | Se recomiendan 24 GB; tiene modo `low_vram` y resoluciones 512/1024/1536 | Hay que medirlo: con 512 o 1024 + `low_vram` debería caber. Existe un instalador de Windows con CUDA 12.8 y Torch 2.8, compatibles con Blackwell |
| Hunyuan3D-Paint 2.1 | Comunitaria de Tencent (excluye la UE) | PBR de más calidad que la 2.0 | ~21 GB solo para la textura | Descartado: no cabe y tiene el mismo problema de licencia |
| MV-Adapter (VAST) | Por confirmar (código; bases SD2.1/SDXL con licencias abiertas RAIL) | Texto o imagen → textura sobre una malla mediante difusión multivista; tiene adaptadores sobre SD2.1 que necesitan menos de 10 GB | Menos de 10 GB (SD2.1) | Bueno en memoria; la calidad hay que medirla |
| Hunyuan3D-2 Paint turbo (actual) | Comunitaria de Tencent (excluye la UE) | Solo color base | ~8 min por modelo medidos en la RTX 5070 | Funciona, pero con problemas de licencia y de calidad |

### Dependencias de TRELLIS.2 que hay que revisar
- **DINOv3** (codificador de imagen): licencia propia de Meta que permite uso comercial, con condiciones (por ejemplo, no se permite el uso militar). Los pesos están en Hugging Face **con acceso restringido**: el usuario tiene que aceptar la licencia con su cuenta, y la app necesitaría su token para descargarlos.
- **nvdiffrast / nvdiffrec** (rasterizado): licencia de NVIDIA que hay que revisar para la distribución. Ya está señalado en licensing.md.
- **RMBG-2.0** (quitar el fondo): no comercial. Hay que sustituirlo por el quitafondos que ya usa la app (U²-Net / `rembg`).

## 3. Claude, Codex y Copilot CLI en el flujo: un «director de arte»
ForMax ya integra estos agentes por MCP (B6.6, ADR 0006), con herramientas para leer y editar la escena. La propuesta es usarlos para **revisar y corregir**, no para generar geometría:

1. **Revisión visual:** una herramienta MCP nueva, `render_views`, renderiza 4–6 vistas del modelo (en arcilla y con textura) como imágenes. El agente las compara con la descripción o la referencia y devuelve un diagnóstico con defectos concretos: partes que faltan, simetría rota, textura desalineada o manchas.
2. **Corrección automática, con un límite de N intentos:**
   - si falla la forma, ajusta la descripción, la semilla o los parámetros y regenera;
   - si falla la textura, rehace la imagen de referencia y vuelve a pintar;
   - si el modelo es para impresión o tiene defectos de malla, usa las herramientas de reparación que ya existen.
3. **Descripciones y estilos:** el agente redacta mejores descripciones y textos de estilo (B6.7) a partir de una idea breve.
4. **Rig:**
   - el agente revisa las vistas para comprobar que los huesos del auto-rig caen en las articulaciones y corrige su posición con las herramientas MCP;
   - puede ajustar pesos en zonas problemáticas.
5. **Siempre opcional y local:** se usa el agente que el usuario ya tiene instalado y con su sesión iniciada; no hay ninguna dependencia obligatoria de la nube. Cada cambio pasa por el modo propuesta (mantener o descartar, B6.6).

## 4. Plan propuesto

| Paso | Qué | Necesita al usuario |
|---|---|---|
| 1 | **Prueba técnica de TRELLIS.2 para texturizar** en la RTX 5070: instalación en Windows (CUDA 12.8), 512 y 1024 con `low_vram`, medir tiempo, VRAM y calidad sobre el cofre y el cactus frente a Hunyuan Paint | Sí: descarga de ~15–20 GB y aceptar DINOv3 en Hugging Face (token) |
| 2 | Prueba técnica de MV-Adapter SD2.1 (menos de 10 GB) como alternativa ligera | Descarga de varios GB |
| 3 | Elegir según las medidas y hacer el nuevo motor de pintado por defecto. Hunyuan queda como opción con aviso de licencia | Aprobar la elección |
| 4 | Si TRELLIS.2 cumple, usarlo también para la forma por defecto (MIT), lo que resuelve la licencia en la UE | Aprobar |
| 5 | «Director de arte» con agentes CLI (B6.9): `render_views` + bucle de revisión y corrección | — |

No se promete ninguna mejora de tiempo ni de calidad hasta tener las medidas del paso 1.
