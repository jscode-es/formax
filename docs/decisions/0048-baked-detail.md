# 0048 — Detalle horneado en el postproceso de IA y canal verde de los mapas de normales

- **Estado:** implementada (2026-12-10). Typecheck, lint y tests en verde; falta probarla en la app con un modelo local
- **Fecha:** 2026-12-10
- **Origen:** B19.2 del plan de fidelidad de la IA local ([plan](../specs/local-ai-fidelity-plan.md)), aprobado para implementarlo el 2026-12-10. Además, el pendiente del 2026-12-08: revisar el canal verde al hornear mapas de normales

## Contexto
- Los modelos de forma locales se recortan a `faceLimit` (40 k caras por defecto) antes de pintar, y lo que el modelo generó por encima de ese presupuesto se pierde: pliegues, grabados, bordes finos.
- ForMax ya tenía un horneador de normales, AO y altura de alta a baja (`src/geometry/bake/bake.ts`, UV y texturas › Hornear mapas, B7.3), pero no se usaba con la IA.
- El horneador escribía el verde a lo largo de +v. Con las UV de glTF (v crece hacia abajo en la imagen) eso es el verde invertido respecto al estándar glTF («+Y arriba»). El visor tampoco seguía glTF: sin tangentes, three.js lee el verde a lo largo de +v, así que los mapas horneados por ForMax se veían bien dentro de la app, pero mal en otros visores. Y al revés: los mapas glTF importados (los PBR de TRELLIS.2, por ejemplo) se veían con el relieve del eje vertical invertido.

## Decisión
- **IA › Postproceso › «Hornear detalle»** (apagado por defecto) y **«Resolución del horneado»** (1024 o 2048). Solo se aplica a los modelos locales y no afecta a «Comparar configuraciones», que genera sin postproceso.
  1. La forma se pide con `faceCount = 500 000` (`BAKE_DETAIL_FACES`) y sin textura.
  2. Tras importarla se guarda una copia densa y la malla se reduce a «Triángulos objetivo» con el reductor existente.
  3. Si «Generar textura» está activo, se pinta la malla ya reducida con el modelo de IA › Textura (`textureNode`). Pintar la densa sería mucho más lento (xatlas y la proyección multivista sobre cientos de miles de caras).
  4. Si la malla no tiene UV, se le hace un desplegado inteligente.
  5. Se hornean las normales y la AO de la copia densa sobre la reducida, en bandas y en workers (`runBakeJob`, que ahora comparten UV › Hornear mapas y la IA). La jaula (1,5 %) y la distancia de AO (10 %) se miden respecto a la diagonal del modelo (`bakeDetailOptions`, puro y con tests).
  - Con la opción activa, «Reducir polígonos al terminar» no se aplica: la reducción ya forma parte del horneado. Si el modelo apenas supera el objetivo (menos de un 10 % por encima), no se hornea.
  - Como el pintado necesita el bloqueo de la IA, este postproceso se espera dentro de la generación, mientras que los demás siguen en segundo plano.
- **No se tocan los motores de Python.** La primera propuesta era que devolvieran la malla alta además de la recortada. Se ha descartado porque pedir la forma densa y sin textura consigue lo mismo, sin cambiar el protocolo ni cinco motores, y sin necesidad de probarlo en la GPU. A cambio, la textura sale del pintor de IA › Textura y no del de la pipeline del modelo de forma.
- **Canal verde en convención glTF en toda la app.** El horneador escribe el verde hacia arriba de la imagen (−v), y el visor pone `normalScale = (1, −1)` a todos los materiales, igual que hace `GLTFLoader` con las mallas sin tangentes. Hay un test que hornea una superficie inclinada hacia +Y y comprueba que el verde sube; falla sin el arreglo.

## Consecuencias
- Más detalle con el mismo presupuesto de polígonos, a cambio de más tiempo por generación (reducir, desplegar y hornear: entre 20 y 60 s a 1024) y de más memoria mientras dura: cada worker del horneador recibe su copia de la malla densa.
- Los mapas de normales horneados con ForMax antes de este cambio se verán con el verde invertido en el visor. No se migran (es una función reciente y de uso manual): basta con volver a hornearlos.
- Falta probarlo en la app con un modelo local: tiempos, cobertura del horneado (si es menor del 90 % se avisa) y aspecto con Shape Medium y Shape Max 2.
