# Estilos de proyecto: generar N modelos coherentes con IA (B6.7)

- **Estado:** propuesta, pendiente de aprobación por el usuario
- **Fecha:** 2026-12-05
- **Origen:** idea del usuario: «generar N modelos que compartan un contexto (p. ej. "estilo asiático") o un conjunto de imágenes de referencia, para que todo vaya alineado».

## Problema
Cada generación con IA es independiente. Tres peticiones («banco», «farolillo», «puerta torii») dan tres modelos con proporciones, nivel de detalle y acabado distintos, que no parecen del mismo juego. Para una escena o un videojuego hace falta un **conjunto coherente**.

## Qué es un estilo
Un recurso con nombre («Asiático», «Low-poly cartoon»…) que reúne lo que deben compartir los modelos:

| Campo | Para qué |
|---|---|
| Texto de estilo | Se añade a cada descripción antes de dibujar la imagen (texto → imagen → 3D) |
| Cosas a evitar | Se suman al *negative prompt* de HunyuanDiT |
| Semilla | Fija o variable (misma semilla = resultados más parecidos entre sí) |
| Ajustes de forma | Pasos, guía, resolución del octree, límite de caras |
| Ajustes de textura | Resolución del atlas, neutralizar la iluminación |
| Escala | Altura de referencia del conjunto y, opcionalmente, altura por pieza |
| Imágenes de estilo (fase 3) | Referencias visuales del aspecto (no del objeto) |

**Dónde vive (propuesta):** en la biblioteca, como un tipo de recurso más (reutilizable entre proyectos). Cada proyecto puede tener un **estilo activo**, que se aplica por defecto a todo lo que se genera. Pendiente de confirmar con el usuario.

## Fases

### Fase 1: estilo de texto y generación en lote
Se puede hacer con los modelos actuales (Hunyuan3D-2 mini + HunyuanDiT).
- **Panel de IA:** un selector de estilo (ninguno / estilos de la biblioteca / nuevo).
- **Texto → 3D:** la descripción final es `descripción + texto de estilo` (y el negativo, `negativo base + cosas a evitar`). Las imágenes de todos los modelos salen del mismo dibujante y con el mismo contexto, y de esa coherencia sale la de las formas.
- **Lote:**
  - una lista de descripciones (una por línea), o N variantes de una misma descripción (con semillas distintas);
  - se generan **en serie** (una tarea de GPU a la vez, con el cerrojo `exclusiveAiTask`), con progreso «2 de 5»;
  - se pueden cancelar entre piezas, y lo ya generado se queda.
- **Colocación:** las piezas se apoyan en la cuadrícula y se colocan en fila, sin solaparse (según su caja).
- **Escala:** cada pieza se escala a la altura de referencia o a la que se le haya indicado.
- **Biblioteca:** cada pieza se guarda con su descripción y una referencia al estilo; el lote, como colección.

### Fase 2: texturas coherentes
- Cada modelo ya guarda la imagen con la que se generó (`aiReference`, 2026-12-05). Con el estilo, esas imágenes comparten paleta y acabado, y la textura de Hunyuan3D-2 Paint hereda esa coherencia.
- «Texturizar el lote»: texturiza en serie todas las piezas seleccionadas, cada una con su referencia.
- Opción «generar con textura» por defecto en el estilo.

### Fase 3: estilo a partir de imágenes de referencia

> **Resuelta (2026-12-08):** la prueba técnica descartó el adaptador de HunyuanDiT; se implementó con ForMax Image Lite + IP-Adapter Plus de h94. Ver [ADR 0041](../decisions/0041-style-image-ip-adapter.md). Lo de abajo es la investigación original.

Que el conjunto «se parezca a estas imágenes» (estilo, no contenido) necesita un adaptador de imagen en el dibujante.
- **Candidato:** Tencent publica un IP-Adapter para HunyuanDiT (licencia Tencent Hunyuan Community, la misma que el modelo actual).
- **Dudas que resolver con una prueba técnica corta, antes de construir nada:**
  1. compatibilidad con HunyuanDiT v1.1 *distilled* (Tencent recomienda sus pesos *module* como base);
  2. VRAM extra en una GPU de 12 GB, junto al modelo de forma;
  3. si funciona con diffusers o exige el código propio de Tencent;
  4. calidad real del traspaso de estilo en objetos aislados (fondo blanco) para 3D.
- **Mientras tanto:** las imágenes del usuario ya sirven para texturizar («Una vista» manda sobre la referencia propia del modelo).
- No se promete hasta tener el resultado de la prueba, con medidas.

## Fuera de alcance (por ahora)
- Estilos para TRELLIS: su texto → 3D no arranca en Windows (ver progress.md).
- Proveedores en la nube: cuando se implementen, el estilo se traduciría a sus parámetros, si los tienen.

## Arquitectura
- **`src/core/ai/style.ts` (TypeScript puro, con tests):**
  - tipo `AiStyle`;
  - composición de la descripción y del negativo;
  - reparto en fila y escalado por altura.
- **`src/library`:** el estilo como tipo de recurso (JSON + imágenes).
- **`src/lib/ai/batch.ts`:** el lote como una sola tarea exclusiva que encadena generaciones; progreso por pieza y total.
- **Motor:** recibe `negative` además del `prompt` (cambio pequeño en `hunyuan_engine.py` y en el esquema IPC).
- **ADR** al aprobar la propuesta: dónde vive el estilo y el formato del recurso.

## Preguntas abiertas para el usuario
1. ¿Empezamos por las fases 1 y 2 y dejamos la 3 como investigación aparte?
2. ¿El estilo en la biblioteca (reutilizable), con un estilo activo por proyecto?
3. ¿Lote como lista de descripciones, N variantes de una, o ambas?
