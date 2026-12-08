# 0035 — Texturas desactualizadas al cambiar la malla: transferir o regenerar con IA

- **Estado:** implementada (2026-12-08). La lógica está probada con tests; falta probarla en la app
- **Fecha:** 2026-12-08

## Contexto
Remallar, esculpir, editar o volver a desplegar las UV de un modelo texturizado sustituye su malla. La textura se hizo para la malla anterior y se rompe: las UV ya no existen o ya no coinciden. El propietario pidió que, si la textura se generó con IA, se pueda rehacer sobre la malla nueva manteniendo el estilo anterior.

## Decisión
- **Detección sin tocar cada herramienta:** `MeshNode.textureMesh` guarda la malla para la que se hicieron las texturas.
  - `replaceNodeMesh` (y aplicar modificadores) la anota la primera vez que un nodo con mapas cambia de malla. Todas las herramientas pasan por ahí: remallado, escultura, edición, UV, booleanas, reparación…
  - El texturizado con IA y la transferencia la ponen al día.
  - «Desactualizada» significa `textureMesh !== meshId` (`textureOutOfDate`).
  - `gc` conserva esa malla mientras haga falta. Deshacer deja todo coherente porque es parte de la escena.
- **Transferir** (`geometry/bake/transfer.ts`, tarea de worker `texture.transfer`, `lib/texture/retexture.ts`):
  - Si la malla nueva no tiene UV, se despliega primero (smart unwrap).
  - Para cada texel se busca el punto equivalente de la malla anterior: primero por un rayo en ambos sentidos de la normal (dentro del 3 % de la diagonal) y, si no lo encuentra, por el punto más cercano. Se muestrean todos los mapas en sus UV.
  - El mapa de normales (espacio tangente) se reorienta: pasa al espacio del objeto con el marco del triángulo de origen y se escribe en el del triángulo de destino.
  - Se ejecuta por franjas en paralelo y se dilatan los bordes. Malla y mapas entran en un solo paso de deshacer (`retextureMesh`).
- **Regenerar con IA:** vuelve a texturizar la malla nueva con la imagen de referencia del modelo (`aiReference`) y el pintor elegido, igual que «Texturizar con IA». El estilo sale de esa referencia, así que se mantiene.
- **Cambios que no afectan a la textura:** si la malla nueva comparte posiciones, índices y UV con la anterior (costuras, colores de vértice, grupos de polígonos), la textura no se considera desactualizada.
- **Modo automático** (Ajustes › Visor › «Al cambiar una malla con textura»: Preguntar / Transferir; `textureOnMeshChange`, por defecto Preguntar). En Transferir, `lib/texture/auto-transfer.ts` transfiere sola cada textura desactualizada, nunca durante la escultura ni la edición: lo hace al salir del modo. Cada estado (nodo, malla y malla de la textura) se intenta una sola vez, así que deshacer una transferencia no la repite (aparece el aviso) y una que no puede hacerse no entra en bucle.
- **Aviso en el visor** (`TextureSyncBanner`) cuando el objeto activo está desactualizado: «Transferir textura», «Regenerar con IA» (solo si hay referencia) e «Ignorar» (`keepTexture`). Se oculta al esculpir o editar. Comandos `texture.transfer`, `texture.regenerate` y `texture.keep`.

## Consecuencias
- El proyecto guarda una malla más por cada objeto con la textura desactualizada, hasta que se transfiere o se ignora.
- La transferencia aplana las capas de pintura: los mapas resultantes ya no tienen capas.
- Mover unos pocos vértices en modo edición también marca la textura. Las UV siguen valiendo, así que basta con «Ignorar».
