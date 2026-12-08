# 0038 — El rig automático detecta hacia dónde mira el personaje

- **Estado:** implementada y probada en la app (2026-12-08)
- **Fecha:** 2026-12-08

## Contexto
El ajuste del humanoide (`fit.ts`) supone un personaje que mira a +Z con los brazos a lo largo de X. Muchos personajes generados con IA llegan de lado o de espaldas. En esos casos, los brazos en T no se detectan, los huesos de los brazos quedan colgando y los dedos del pie apuntan hacia atrás, así que la animación estira la malla. La solución provisional era girar el modelo a mano (Rotación Y = −90°) antes de crear el rig.

## Decisión
- `src/geometry/rig/orient.ts` (TS puro, con tests) calcula hacia dónde mira el personaje en giros de 90°:
  - **Eje lateral:** el pecho y la parte alta del cuerpo, brazos incluidos, son más anchos que profundos. Comparamos su anchura en X y en Z y exigimos una diferencia de al menos un 10 %.
  - **Frente:** las suelas llegan más adelante que los tobillos. Usamos el centro de una franja a la altura de la suela y de otra a la altura del tobillo.
  - Si alguna de las dos pistas es débil, el resultado se marca como dudoso.
- **No se toca la malla.** El esqueleto se ajusta con el personaje llevado virtualmente a +Z. Después se gira el **nodo del esqueleto** (rotación Y y pivote en el centro del modelo, a la altura del suelo). Los pesos se calculan en coordenadas del mundo y los movimientos procedurales trabajan en el espacio del esqueleto, así que los dos siguen funcionando sin cambios.
- Si el personaje ya mira a +Z, el resultado es idéntico al de antes: el esqueleto no se gira.
- **Avisos:**
  - Cuando se gira el esqueleto, el usuario ve un aviso con los grados.
  - Si la detección es dudosa, el aviso le pide revisar los huesos. Si salen al revés, puede girar el modelo y crear el esqueleto otra vez.
- **Cuadrúpedo** (`quadrupedFacing`, añadido el 2026-12-08): el eje largo del tronco, entre el 30 % y el 80 % de la altura, da el eje del cuerpo. La cabeza es la parte más alta, así que el 15 % superior de los puntos se inclina hacia el frente. Es dudoso si esa inclinación es menor que el 20 % del medio largo del tronco.

## Consecuencias
- El esqueleto de un personaje girado tiene rotación en su nodo. Al exportarlo, los motores la reciben como la transformación de la raíz del rig.
- Solo se contemplan giros de 90°. Un personaje inclinado unos pocos grados sigue usando el giro más cercano.
