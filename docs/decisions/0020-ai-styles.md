# 0020 — Estilos de IA en la biblioteca y lotes de generación

- **Estado:** aceptada
- **Fecha:** 2026-12-05
- **Propuesta:** [docs/specs/style-kits.md](../specs/style-kits.md) (B6.7, fases 1 y 2)

## Contexto
El usuario quiere generar N modelos con IA que compartan un contexto («estilo asiático»…) para que parezcan del mismo juego. Hay que decidir:
- dónde vive un estilo;
- cómo se aplica a cada generación;
- cómo se ejecuta un lote sin saturar la GPU.

## Decisión
- **Dónde vive el estilo:**
  - En la **biblioteca**, dentro de `index.json` (`styles: AiStyle[]`), junto a recursos y colecciones. Así sirve para cualquier proyecto.
  - Es un JSON pequeño, sin escena, así que no se guarda como recurso `.formax`.
  - El proyecto solo guarda **qué estilo está activo** (`scene.aiStyleId`). Se cambia con un comando que se puede deshacer (`setAiStyle`).
  - Si el estilo se borra de la biblioteca, el proyecto queda «sin estilo».
- **Cómo se aplica** (`src/core/ai/style.ts`, puro, con tests):
  - Texto → 3D: la descripción final es `descripción, texto de estilo`, como mucho 400 caracteres.
  - Las «cosas a evitar» se suman al *negative prompt* de HunyuanDiT (campo `negative` en la petición IPC y en el motor).
  - La semilla del estilo sustituye a la del panel.
  - La altura del estilo escala cada modelo de forma uniforme (`placeContent`).
  - Al dibujar una referencia para texturizar, se aplica el estilo activo, salvo que la descripción ya lo lleve.
- **Lote:**
  - En la pestaña «Desde texto», el modo «Varios modelos» genera un modelo por línea. Con «Variantes por línea» se hacen N por cada línea.
  - `descripción | 1.5` fija la altura de una pieza en metros.
  - Las semillas nunca se repiten dentro de un lote.
  - Todo el lote es **una sola tarea exclusiva** (`exclusiveAiTask`): las piezas se generan en serie y el botón muestra «2/5».
  - Si se cancela o falla una pieza, el lote para y se queda lo que ya se generó.
  - Las piezas se apoyan en la cuadrícula y van en fila (`placeContent` con `minX`; separación con `rowGap`).
  - Se guardan en una colección nueva de la biblioteca: «Lote · estilo · hora».
- **Coherencia de texturas (fase 2):** cada pieza guarda la imagen con la que se generó (`aiReference`). Como esas imágenes salen del mismo estilo, la textura de cada una hereda su paleta.

## Alternativas descartadas
- **Estilo guardado en el proyecto:** no se podría reutilizar entre proyectos.
- **Estilo como recurso `.formax`:** obligaría a crear una escena vacía y una miniatura, solo para guardar un JSON.
- **Piezas del lote en paralelo:** compiten por la VRAM y no son más rápidas en una sola GPU.

## Consecuencias
- Los proyectos antiguos se abren sin estilo, y los índices de biblioteca antiguos, sin estilos.
- **Fase 3 (imágenes de estilo con el IP-Adapter de HunyuanDiT):** queda fuera de esta decisión hasta que una prueba técnica la confirme.
