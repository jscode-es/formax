# 0015 — Multiresolución y topología dinámica en escultura

- **Estado:** aceptada
- **Fecha:** 2026-12-04

## Contexto
B9.7 pedía decidir, tras investigar, entre multiresolución (niveles de subdivisión con desplazamientos, como Blender Multires o las subdivisiones de ZBrush) y topología dinámica (dividir y colapsar aristas bajo el pincel, como Dyntopo o Sculptris Pro).

La sesión de escultura (ADR 0007) usa arrays tipados con adyacencia CSR **estática**. Así los pinceles son rápidos (0,02–0,6 ms por toque), pero no se puede cambiar la topología durante un trazo.

## Opciones
1. **Dyntopo real (por toque):** necesita adyacencia dinámica (half-edge o listas por vértice), una rejilla espacial y un BVH incrementales, y subir a la GPU solo lo cambiado. Es lo más complejo del sistema. En TS puro habría que reescribir la sesión, y lo razonable sería WASM. XL.
2. **Multires:** jerarquía de niveles Loop/Catmull-Clark, desplazamientos por nivel y propagación arriba y abajo. Ocupa memoria × niveles y exige reproyectar. XL.
3. **Detalle dinámico por trazo («dyntopo ligero»):** al acabar cada trazo se subdivide la zona tocada hasta un tamaño de arista y la sesión se reconstruye. Reutiliza todo lo que ya existe. S.

## Medidas (VM de 2 núcleos, `src/geometry/sculpt/refine.ts`)
Zona tocada: radio del 5 % del modelo; aristas a 0,4× su tamaño.

| Malla | Refinado | Reconstruir la sesión | Pausa total por trazo |
| --- | --- | --- | --- |
| 100 k triángulos (→ 114 k) | 126–134 ms | 424–486 ms | ~0,6 s |
| 1 M triángulos (→ 1,13 M) | 699 ms | 679 ms | ~1,4 s |

La pausa total no incluye el BVH del visor ni el comando del documento; hay que medirlos en el equipo del usuario.

## Decisión
- Se implementa la **opción 3** como «Detalle dinámico» (Escultura › Topología dinámica): solo añade detalle, sin grietas (los vecinos se parten 1→2 o 1→3), conserva la máscara y los colores, y cada trazo con detalle es un paso del historial del documento.
- **Multires y dyntopo real quedan aplazados.** Para igualar la densidad ya existe el remallado por vóxeles (B9.6). Para más resolución global, el modificador de subdivisión.
- Se retomarán si el detalle por trazo se queda corto en uso real. El orden sería: sesión con adyacencia dinámica (posiblemente WASM) → dyntopo por toque; multires después, porque sus capas de desplazamiento dependen de una topología fija.

## Consecuencias
- El trazo es tan fluido como siempre. La pausa llega al soltar y crece con el tamaño de la malla (tabla).
- La zona refinada pierde las UV y los grupos de polígonos, como con cualquier cambio de topología. Se avisa una vez.
- No colapsa aristas: con muchos trazos la malla solo crece. El límite es el de «malla pesada» de Ajustes.
