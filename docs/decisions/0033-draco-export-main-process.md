# 0033 — Compresión Draco al exportar GLB, en el proceso principal

- **Estado:** implementada (2026-12-07). Probada con tests (comprime y se descomprime); falta probarla en la app y en el instalador
- **Fecha:** 2026-12-07

## Contexto
Exportación › «Compresión Draco» existía como interruptor pero no hacía nada. three.js trae `DRACOExporter`, pero necesita el codificador de Draco cargado como global en la página y no escribe glTF (solo `.drc`), así que habría que reconstruir el GLB a mano.

## Decisión
- **glTF-Transform + `draco3dgltf`** (la versión de Draco para glTF de Google, Apache-2.0): `@gltf-transform/core` y `@gltf-transform/extensions` (MIT) leen el GLB que ya genera `GLTFExporter`, activan `KHR_draco_mesh_compression` (método edgebreaker) y lo vuelven a escribir.
- **En el proceso principal** (`electron/main/services/draco.ts`, canal IPC `export:draco`, `window.formax.exporter.compressDraco`): ahí el codificador de Node carga su `.wasm` desde `node_modules` sin pasar por el empaquetado de Next. El renderer exporta el GLB como siempre y, si el interruptor está activo, lo manda a comprimir antes de escribirlo.
- **Sin `@gltf-transform/functions`**: su `draco()` es una línea, y el paquete importa `sharp` (binario nativo) al cargarse.
- Las tres dependencias pasan a ser directas en `package.json` (glTF-Transform ya venía instalado a través de `manifold-3d`).

## Importar
Importar un GLB con Draco (nuestro o de otras herramientas) usa el `DRACOLoader` de three.js con el decodificador copiado en `public/draco/` (de `three/examples/jsm/libs/draco/gltf`); solo se activa si el archivo nombra la extensión.

## Limitaciones conocidas
- Solo GLB (no GLTF con `.bin` aparte). Los motores necesitan un decodificador Draco para leerlo (Unity y Godot lo traen con plugin; three.js con `DRACOLoader`).
- `package-lock.json` se editó a mano desde Linux (sin `npm install`, para no tocar binarios de Windows): conviene ejecutar `npm install` en Windows una vez para que lo normalice.
