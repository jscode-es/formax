# 0012 — Política de licencias de modelos y dependencias

- **Estado:** aceptada
- **Fecha:** 2026-12-03
- **Detalle:** [docs/legal/licensing.md](../legal/licensing.md)

## Contexto
La licencia de Hunyuan3D-2 (proveedor por defecto y de texturizado) excluye la UE, el Reino Unido y Corea del Sur. El postprocesado de TRELLIS depende de nvdiffrast (NVIDIA, no comercial). ForMax aspira a distribución comercial y su desarrollo está en la UE.

## Decisión
- La app empaquetada solo lleva dependencias permisivas.
- Los modelos se descargan bajo demanda; cada receta declara `license` (nombre, URL, restricciones).
- Las restricciones se muestran en el gestor y se aceptan antes de instalar.
- Objetivo: proveedor por defecto sin restricciones (TRELLIS.2 sin dependencias no comerciales, TripoSG o TripoSR) y horneado propio en lugar de nvdiffrast.
- Toda receta nueva se audita con sus dependencias transitivas antes de entrar.

## Consecuencias
- El usuario decide informado; ForMax no oculta restricciones.
- Mientras el proveedor por defecto sea Hunyuan3D, la distribución comercial en la UE queda bloqueada a falta de revisión legal.
