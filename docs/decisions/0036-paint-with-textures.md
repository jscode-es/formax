# 0036 — Pintar con texturas: patrón sin fin o sello

- **Estado:** implementada (2026-12-08). La lógica está probada con tests; falta probarla en la app
- **Fecha:** 2026-12-08

## Contexto
Con los pinceles (B8.4) solo se pinta un color plano. El propietario quiere pintar también con texturas, que pueden ser:
- «infinitas»: se repiten sin costuras, como un material;
- «no infinitas»: una imagen que se pone una vez.

## Decisión
- **Motor puro** (`geometry/paint/paint-fill.ts`). Cada texel que pinta un toque ya conoce su punto 3D, así que toma el color de la textura en ese punto (`DabParams.fill`). La transparencia de la muestra multiplica la cobertura.
  - **Patrón:** se repite sin fin. Admite dos proyecciones:
    - **triplanar** (por defecto): tres proyecciones planas mezcladas según la normal de la cara. Va pegada al objeto, no depende de las UV y no muestra sus costuras;
    - **UV**: sigue el desplegado.
    La escala se da en repeticiones a lo largo del objeto (triplanar, a partir de la diagonal de su caja) o del cuadrado UV. También se puede rotar.
  - **Sello:** una imagen anclada al punto del clic, orientada con el marco del pincel (hacia la cámara, con el ángulo de la punta) y del tamaño del pincel. Se pone una vez por clic: arrastrar no la emborrona. Fuera del cuadrado no pinta.
  - **Cubo de pintura:** con textura, rellena todo el modelo con el patrón.
  - El borrador ignora la textura. Las capas y las máscaras siguen funcionando, y en las máscaras se pinta siempre en blanco y negro.
- **Texturas incluidas:** 12 patrones procedurales en gris, sin costuras por construcción (cada generador es periódico en el cuadrado unidad: ruido de valor y Worley periódicos). Se tiñen entre un segundo color (oscuros) y el color del pincel (claros). En los canales de rugosidad y metalizado van de 0 al valor elegido.
- **Texturas del usuario** (`lib/paint/fills.ts`, `userData/paint-textures.json`, PNG en base64 como los pinceles propios), reducidas a 1024 px como máximo. Se pueden añadir de dos formas:
  - **importar** cualquier imagen; «Hacer sin costuras» (`makeSeamless`) la mezcla con una copia desplazada media imagen, que domina hacia los bordes;
  - **generar con IA**: el modelo de imagen local dibuja una textura sin costuras a partir de un texto y después se pasa por `makeSeamless` para asegurar que repite bien.
- **Panel** (Pintar › Pincel). «Pintar con: Color | Textura | Sello», una cuadrícula de miniaturas (en mosaico 2×2), importar, generar y opciones: segundo color, teñir, proyección, repeticiones y rotación.

## Consecuencias
- Mezclar las proyecciones triplanares deja una transición suave en las aristas de 45°. Para una costura limpia, conviene la proyección UV con un buen desplegado.
- Es un pintado por canal: pintar un «material» completo (color, rugosidad y normal a la vez) queda para más adelante.
