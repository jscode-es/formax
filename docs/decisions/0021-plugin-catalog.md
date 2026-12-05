# 0021 — Catálogo de plugins

- **Estado:** aceptada
- **Fecha:** 2026-12-05

## Contexto
Los plugins (ADR 0014) se instalaban copiando una carpeta a mano. Para descubrirlos e instalarlos desde la app hace falta un catálogo. Tiene que cumplir estas restricciones:
- no crear una dependencia obligatoria de la nube;
- no ejecutar código que no se haya comprobado;
- no comprometer la distribución.

## Decisión
- **Dónde está el catálogo:** en un repositorio público de GitHub del autor, `jscode-es/formax-plugins` (decisión del usuario).
  - `catalog.json` lista cada plugin con sus archivos (manifiesto, script y firma opcional), y el tamaño y el SHA-256 de cada uno.
  - `scripts/build-catalog.mjs` lo regenera a partir de `plugins/<id>/`.
- **Sin ZIP:** un plugin son unos pocos archivos de texto, así que se descargan uno a uno. No hace falta descomprimir, y se evita el riesgo de rutas maliciosas dentro de un archivo comprimido.
- **Seguridad** (`electron/main/plugins/catalog.ts`; validación pura en `shared/types/plugin-catalog.ts`, con tests):
  - El renderer solo pasa un **id**. El proceso principal vuelve a leer el catálogo: nunca se fía de una entrada que le llegue desde la interfaz.
  - Solo se descarga por HTTPS desde hosts permitidos (`raw.githubusercontent.com`), sin seguir redirecciones, con límite de tamaño y con tiempo límite.
  - Se comprueban el tamaño y el SHA-256 de cada archivo, las rutas (nada de `..` ni rutas absolutas) y que el manifiesto coincida con la entrada del catálogo: id, versión y **permisos**. Los permisos se muestran antes de instalar, y el plugin no puede pedir otros distintos.
  - Si hay firma, se comprueba (ADR 0018). Una firma que no coincide con los archivos impide la instalación.
  - Se escribe en una carpeta temporal (`.installing-<id>`) y luego se cambia por la anterior, así que una instalación fallida nunca deja medio plugin.
- **Sin conexión:** el catálogo solo se consulta cuando el usuario pulsa «Ver catálogo». Sin red, aparece un aviso y los plugins instalados siguen funcionando.
- **Desinstalar:** solo plugins del usuario (`userData/plugins`), nunca los que trae la app.

## Alternativas descartadas
- **Catálogo firmado con una clave de la app:** obligaría a guardar y custodiar una clave privada de publicación. La integridad ya la dan el HTTPS, las huellas del catálogo y la firma opcional de cada plugin. Se puede añadir más adelante.
- **Paquetes ZIP:** más complejos sin aportar nada para plugins de 2–3 archivos.
- **Servidor propio:** coste y mantenimiento sin ventaja frente a GitHub.

## Consecuencias
- Publicar un plugin consiste en hacer un commit en el repositorio del catálogo (archivos y `catalog.json` juntos).
- Los plugins del catálogo sin firma aparecen como «sin firma». Al instalarlos se avisa de que se ejecutan aislados, sin red y solo con sus permisos.
