# 0018 — Firma de plugins

- **Estado:** aceptada
- **Fecha:** 2026-12-05

## Contexto
Los plugins del usuario (ADR 0014) ya corren aislados en un Web Worker, sin red y con permisos declarados. Aun así, conviene saber **quién** hizo un plugin y que nadie lo ha cambiado desde entonces: es la base para un futuro catálogo de plugins.

## Opciones
1. **Sin firma** (como hasta ahora).
2. **Firma Ed25519 propia** con `node:crypto`: sin dependencias. La firma cubre el id, la versión y los SHA-256 del manifiesto y del script.
3. **Firma de código del sistema** (Authenticode, codesign): exige certificados de pago por autor y otra herramienta en cada sistema.

## Decisión
Opción 2.
- **Archivos:** `plugin.sig` (`{ keyId, signature }`) junto a `plugin.json`. Las claves de confianza se guardan en `userData/plugins/trusted-keys.json` (`{ keyId: PEM }`).
- **Herramienta:** `scripts/sign-plugin.mjs` crea claves y firma.
- **Comprobación** (`electron/main/plugins/signature.ts`, Node puro, con tests), en el proceso principal antes de pasar el plugin al renderer:

| Caso | Resultado |
|---|---|
| Firma presente que no cuadra | **no se carga** (plugin modificado o firma falsa) |
| Clave de confianza y firma válida | «firmado por …» |
| Firma de una clave que no está en la lista | «clave no reconocida» (no se puede comprobar) |
| Sin `plugin.sig` | «sin firmar» |

Los plugins incluidos con la app no se comprueban, porque la app se firma entera.

## Consecuencias
- Un plugin sin firmar sigue funcionando: nada cambia para quien hace sus propios plugins.
- Todavía no hay una clave de ForMax ni un catálogo; cuando lo haya, su clave pública se añadirá como clave de confianza por defecto.
- El aislamiento sigue siendo lo que protege al usuario; la firma solo dice quién firmó y que el plugin no se ha tocado.
