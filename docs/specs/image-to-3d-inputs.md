# Imagen → 3D: fotogrametría, multivista, lotes y cómo conseguir los mejores resultados

- **Estado:** investigación (sin código). Complementa [photogrammetry-evaluation.md](photogrammetry-evaluation.md).
- **Fecha:** 2026-12-06
- **Pregunta del usuario:** cómo encaja la fotogrametría con ForMax, sobre todo al generar un modelo a partir de una imagen o de varias vistas; qué modelos tenemos; qué hace Tripo con las imágenes por lotes; y cómo sacar el mejor resultado.

## 1. Tres cosas distintas que se suelen mezclar

| Modo | Entrada | Qué hace | Resultado |
|---|---|---|---|
| **Imagen → 3D** (generativo) | 1 imagen | La IA **inventa** lo que no se ve (espalda, lados) | Forma plausible, no medida |
| **Multivista → 3D** (generativo) | 2–5 vistas **del mismo objeto** (frente, izquierda, espalda, derecha) | La IA usa las vistas como restricciones: inventa menos | Más fiel por detrás y de lado; sigue sin ser una medida |
| **Fotogrametría / reconstrucción** | 20–200 fotos (o un vídeo) del mismo objeto real | **Mide**: estima las cámaras y triangula la superficie | Fiel al objeto real, con huecos donde no hay fotos y, a veces, con escala real |
| **Lote de imágenes** | N imágenes de **objetos distintos** | Una generación independiente por imagen | N modelos (biblioteca de assets) |

La fotogrametría **no compite** con imagen → 3D: resuelven problemas distintos (inventar desde un concepto frente a copiar un objeto que existe). La conclusión de la evaluación del 2026-12-03 sigue en pie: complementaria, con una prueba de concepto de modelos *feed-forward* con licencia comercial (MapAnything Apache 2.0, π³ BSD-2, VGGT-1B-Commercial) antes de invertir.

Un puente útil entre ambos mundos: **multivista con pocas fotos reales** (4 fotos del objeto con fondo limpio) da resultados muy buenos con modelos generativos sin montar una fotogrametría completa. Es el caso intermedio que más va a usar la gente.

## 2. Qué tenemos hoy en ForMax

| Modelo | Tipo | Una imagen | Multivista | Lote | Notas |
|---|---|---|---|---|---|
| Hunyuan3D-2 mini (local) | Forma | ✅ | ❌ | Solo texto | Licencia que excluye la UE |
| TRELLIS (local) | Forma + textura | ✅ | ✅ (mezcla de condiciones) | Solo texto | Postprocesado con dependencias no comerciales |
| TripoSG (local) | Forma | ✅ | ❌ | Solo texto | MIT; texto → imagen con SDXL |
| Tripo (API) | Forma + textura | ✅ | ✅ frente/izq./espalda/der. | Solo texto | `multiview_to_model` |
| Meshy (API) | Forma + textura | ✅ | ✅ 1–4 vistas | Solo texto | `multi-image-to-3d` |
| Rodin (API) | Forma + textura | ✅ | ✅ hasta 5 | Solo texto | Modo *concat* (mismas vistas) |
| TRELLIS.2 (local, en prueba) | Textura PBR | — | — | — | Texturiza mallas existentes |

**Huecos:**
1. **Lote de imágenes**: el lote actual (B6.7) es de **descripciones** («varios modelos, uno por línea»). Falta el lote de **imágenes**: arrastrar una carpeta y obtener un modelo por imagen.
2. **Multivista local con licencia limpia**: solo TRELLIS. Hunyuan3D-2mv existe pero hereda la exclusión de la UE.
3. **Generar las vistas que faltan** desde una sola imagen (lo que Tripo llama *image → multiview*), para alimentar después un modelo multivista.
4. **Comprobar la imagen antes de generar** (fondo, nitidez, tamaño, objeto cortado, varios objetos).
5. **Fotogrametría real** (fase F2 de la evaluación anterior): sin empezar.

## 3. Cómo lo hacen Tripo, Meshy y Rodin

- **Tripo:** *Batch Image to 3D* (cada imagen genera su propio modelo; pensado para 10+ imágenes, hasta 30 por tanda según su blog) y *Multi-view* (2–4 vistas del mismo objeto en orden frente, izquierda, espalda, derecha; el frente es obligatorio). Su guía separa claramente los dos casos: lote para objetos distintos, multivista para ángulos del mismo objeto. También ofrece generar las cuatro vistas desde una imagen y recomienda usar ese generador, entrenado para 3D.
- **Meshy:** *Batch Images to 3D* (hasta 10 imágenes, plan de pago, sin multivista ni textura en lote) y *Multi-Image to 3D* (1–4 vistas, la primera es el frente).
- **Rodin:** hasta 5 imágenes; modo *concat* (vistas del mismo objeto, en cualquier orden) o *fuse* (mezcla rasgos de objetos distintos en uno).

## 4. Cómo conseguir los mejores resultados

### 4.1 Una sola imagen
- **Un solo objeto**, entero, sin cortar por los bordes.
- **Fondo liso o transparente** (blanco, gris o quitado). ForMax ya quita el fondo con rembg, pero un buen recorte previo siempre gana.
- **Vista frontal o de tres cuartos** que enseñe la mayor parte de la forma.
- **Luz uniforme y suave**, sin sombras duras ni brillos quemados: la luz es lo que más estropea la textura.
- **Alta resolución** (≥ 1024 px de lado) y poca compresión.
- **Poca perspectiva**: teleobjetivo o casi ortográfica; un gran angular deforma las proporciones.
- Si la imagen la genera una IA, pedirla así desde el prompt: «single object, white background, even studio lighting, front view». ForMax lo puede añadir solo al dibujar la referencia.

### 4.2 Multivista
- **Mismo objeto, misma escala, misma luz y mismo fondo** en todas las vistas.
- **Frente obligatorio**; después espalda y un lateral aportan más que cuatro ángulos parecidos.
- Las vistas deben **mostrar lo que el frente no enseña**; una vista casi igual no aporta.
- Quitar el fondo en **todas** las vistas, no solo en la principal.
- Orden: Tripo exige frente/izquierda/espalda/derecha; Rodin acepta cualquier orden; Meshy usa la primera como frente.

### 4.3 Fotogrametría (cuando llegue)
- 20–60 fotos alrededor, con un 60–80 % de solape entre fotos vecinas, a dos o tres alturas.
- Objeto mate (lo brillante, transparente o liso sin textura falla), luz difusa, sin mover el objeto ni la luz.
- Una referencia de tamaño si se va a imprimir.

### 4.4 Después de generar
Reducir polígonos, retopología en quads, desplegado UV y texturizado PBR (TRELLIS.2 o Tripo). El director de arte puede revisar las vistas y proponer correcciones.

## 5. Recomendaciones para ForMax, por prioridad

1. **Lote de imágenes** (pequeño, alto valor): en Generación IA › «Una vista», permitir varias imágenes o una carpeta → un modelo por imagen, en serie, con progreso «2/8», en fila y en una colección de la biblioteca. Se reutiliza el lote de texto (B6.7). Funciona con todos los modelos.
2. **Comprobación de la imagen** antes de generar (en un worker): resolución, nitidez (varianza del laplaciano), objeto tocando el borde, fondo no uniforme, varias manchas separadas. Avisos con «Quitar fondo», «Recortar» o «Seguir igualmente».
3. **Guía en la pestaña Multivista**: orden de las vistas por modelo, aviso si las vistas tienen tamaños o luces muy distintos, y vista frontal obligatoria.
4. **Generar las vistas que faltan** desde una imagen con un modelo local de licencia permisiva (candidato: MV-Adapter, ya en la evaluación de texturas) o con Tripo si el usuario tiene clave. Después, multivista con TRELLIS o un servicio en la nube.
5. **Multivista local**: medir si TRELLIS multivista basta; evaluar TRELLIS.2 imagen → 3D (MIT) como sustituto de Hunyuan para forma.
6. **Fotogrametría**: mantener la fase F2 (prueba de MapAnything, π³ y VGGT-Commercial) y, si funciona, una pestaña «Fotos / vídeo» que reconstruya con cámaras reales.

No se promete calidad ni tiempos hasta medirlos en el equipo del usuario.
