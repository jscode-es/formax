# 0039 — Forma temprana de Hunyuan3D-2 en la nube de puntos

- **Estado:** implementada y probada en la app (2026-12-08, RTX 5070)
- **Fecha:** 2026-12-08
- **Propuesta:** [docs/specs/point-cloud-progressive-proposal.md](../specs/point-cloud-progressive-proposal.md) (B6.5)

## Contexto
Hunyuan3D-2, el generador por defecto (ADR 0025), no enviaba geometría intermedia: durante la generación solo se veían partículas decorativas. Además, su progreso real nunca llegaba a la app. El pipeline recibe `callback` a través de `**kwargs` y la firma no lo muestra, así que el motor creía que no había callback.

## Decisión
- **Callback:** se detecta también en el código fuente del pipeline (`kwargs.pop("callback")`). Siempre se pasa `callback_steps=1`, porque el pipeline lo saca de `kwargs` sin valor por defecto. Con esto llega el progreso real de la difusión.
- **Forma temprana:**
  - Se envuelve `scheduler.step` para guardar la velocidad del modelo y la sigma siguiente.
  - Unas 8 veces por generación se estima el latente final: `x1 = x + (1 − σ) · v`. Aquí la sigma va de 0 a 1 y los datos están en 1.
  - Ese latente se decodifica con el VAE y `VanillaVolumeDecoder` en una rejilla de 64³ y se envían las celdas de superficie con `points(source="surface")`, como en TripoSG.
  - La rejilla está en el mismo espacio que la malla final.
- **Protecciones:**
  - Se omite si quedan menos de 1,5 GB de VRAM libre.
  - Si el pipeline no tiene la forma esperada, la vista previa se desactiva y queda registrado en el log.
  - Cualquier error la apaga sin afectar a la generación.
- `intermediatePoints: ['surface']` en el registro de proveedores.

## Consecuencias
- Medido con el torii: la difusión pasa de unos 3 s a unos 5 s, sobre un total de unos 70 s; el resto es la decodificación final. Es menos del 5 % del tiempo total.
- La silueta real aparece en el visor durante la difusión y la app pasa a modo `geometry`.
