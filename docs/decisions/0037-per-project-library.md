# 0037 — Una biblioteca por proyecto y una biblioteca general

- **Estado:** implementada (2026-12-08). La lógica está probada con tests; falta probarla en la app
- **Fecha:** 2026-12-08

## Contexto
La biblioteca era una sola para toda la app (`userData/library`): todos los proyectos veían los mismos modelos. El propietario quiere que cada proyecto empiece con la suya, vacía, y tener aparte una biblioteca general.

## Decisión
- **Dónde se guarda** (elegido por el propietario):
  - Proyecto: `userData/projects/<id del proyecto>/library/` (`index.json` + `assets/<id>.formax`), por el id interno del proyecto, como el historial de versiones. Funciona igual en proyectos sin guardar y guardar sigue siendo rápido (el `.formax` no crece).
  - General: la carpeta de antes, `userData/library/`. Guarda los modelos que se quieran en todos los proyectos, **los materiales** y **los estilos de IA**, que son comunes.
- **En memoria** (`library-store`): los dos índices conviven en `assets`/`collections`, etiquetados con `scope` (`project` | `general`). Cada índice se guarda por separado y con retardo cuando cambia su parte. Abrir un proyecto no cuenta como cambio: su carpeta solo se crea cuando se añade o cambia algo.
- **Qué va a cada sitio:** lo generado, importado o añadido desde la escena va al proyecto; los materiales, siempre a la general. «Copiar a General» y «Copiar al proyecto» copian el archivo con un id nuevo.
- **Interfaz:** pestañas «Proyecto» y «General» en el panel. La pestaña del proyecto también lista los materiales comunes con el filtro «Materiales». Las carpetas solo contienen elementos de su biblioteca.
- **Ciclo de vida** (`lib/library/project-library.ts`, `lib/project/project-files.ts`):
  - Al cambiar el id del documento (nuevo, abrir) se carga la biblioteca de ese proyecto.
  - «Guardar como» sobre un proyecto ya guardado da a la copia un id nuevo (`reassignId`, también en los pasos de deshacer) y copia su biblioteca, para que dos archivos no compartan carpeta.
  - Un proyecto que nunca se guardó no se puede volver a abrir: al descartarlo (nuevo, abrir otro o cerrar la ventana) se borra su carpeta. `fs:delete` acepta carpetas solo dentro de `userData/projects`.
- **Migración (una vez):** por decisión del propietario se borraron los modelos de la biblioteca anterior; se conservan materiales, carpetas y estilos, que pasan a ser la general (`modelsPurged`).

- **Paquete de proyecto (`.formaxpack`)** (`lib/project/project-pack.ts`): Archivo › «Exportar proyecto con biblioteca…» escribe un ZIP sin compresión (`io/zip/store-zip.ts`, ahora también con lector y comprobación CRC) con `pack.json`, `project.formax`, `library/index.json` y `library/assets/<id>.formax`. «Abrir» también acepta paquetes: se importa **una copia** con un id nuevo (nunca pisa una biblioteca que ya esté en el equipo) y sin archivo, marcada como no guardada para que al cerrarla se pida guardarla.
- **Carpetas huérfanas:** guardar o abrir un `.formax` deja `userData/projects/<id>/project.json`. Al arrancar se borran las carpetas sin esa marca (proyectos que nunca se guardaron), salvo la del proyecto abierto y las de archivos recientes (comprobado leyendo solo la cabecera del `.formax`, `readProjectId`), que reciben la marca. `fs:list-dir` lista carpetas solo dentro de `userData`.

## Consecuencias
- Para llevar un proyecto a otro equipo con su biblioteca hay que usar el paquete; el `.formax` solo no la lleva.
- Una carpeta con marca cuyo archivo ya no existe no se borra sola (el archivo podría estar en un disco desconectado).
