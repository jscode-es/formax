# 0019 — Mapeo de tonos en el visor y gris arcilla para los modelos de IA sin textura

- **Estado:** aceptada
- **Fecha:** 2026-12-05

## Contexto
En el modo «iluminado» del visor, un modelo blanco y sin textura se veía casi como una silueta plana. Había dos causas:

- **Demasiada luz para un visor sin mapeo de tonos.** Se sumaban la luz principal, el relleno del cielo y el entorno de estudio, y todo lo que pasaba del blanco se recortaba.
- **Material blanco puro.** Los modelos generados con IA llegan con un material de albedo 1,0, más claro que cualquier superficie real.

El render final ya usaba ACES; el visor no usaba ningún mapeo de tonos.

## Opciones
1. **Solo bajar las luces.** Los modelos oscuros quedarían apagados y los blancos seguirían recortando en cuanto hubiera una luz más.
2. **ACES en el visor**, igual que el render. Cambia los colores de todo, también los medios tonos: el visor dejaría de mostrar los colores tal como se pintaron.
3. **Khronos PBR Neutral en el visor**, sin el relleno del cielo cuando el entorno de estudio está activo, y un gris arcilla para los modelos de IA blancos y sin textura.

## Decisión
Opción 3.
- **Mapeo de tonos:** `THREE.NeutralToneMapping` en el renderer del visor. Deja el color tal cual hasta ~0,76 y solo comprime las luces altas.
- **Elementos auxiliares:** la cuadrícula, los overlays de edición, retopología y costuras, los cursores, los helpers y las vistas de diagnóstico (UV, normales, alambre, sólido, textura) llevan `toneMapped: false`, así que se ven igual que antes.
- **Relleno del cielo:** con el entorno de estudio activo, la luz hemisférica se apaga, porque el entorno ya ilumina desde todas partes.
- **Gris arcilla:** `clayUntextured` (`scene-commands.ts`, puro, con test) cambia a `#bfc1c9` (el gris de la vista «sólido») los materiales de un modelo de IA que son blanco puro y no tienen ninguna textura. Solo se aplica a lo generado con IA: un archivo que importa el usuario conserva sus colores.

## Consecuencias
- Los modelos blancos conservan el sombreado y se lee la forma.
- El render final sigue con ACES y su exposición: el visor y el render no coinciden píxel a píxel. Es aceptable, porque el visor sirve para ver los colores tal como son.
- Un material que se crea a partir de ahora dentro del motor del visor debe decidir si se le aplica el mapeo de tonos (contenido) o no (auxiliar).
