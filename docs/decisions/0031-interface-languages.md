# 0031 — Idiomas de la interfaz

- **Estado:** implementada (2026-12-07). Traducciones automáticas pendientes de revisión nativa
- **Fecha:** 2026-12-07

## Contexto
La interfaz solo estaba en español e inglés. El usuario pidió catalán, euskera, gallego, italiano, francés, alemán, ruso, hindi, árabe, chino y japonés.

## Decisión
- **Una sola lista de idiomas** en `shared/i18n/languages.ts` (código, nombre nativo y dirección). El esquema de ajustes (`language`), el selector de Ajustes y `document.dir` salen de ella.
- **Chino = chino simplificado** (`zh`), **hindi** para «indio».
- **Árabe en RTL** con `document.dir = 'rtl'`: el navegador invierte la disposición; los paneles 3D siguen igual.
- **Recursos empaquetados** (igual que es/en): 13 JSON importados en `src/i18n/index.ts`; con `fallbackLng: 'en'` una clave que falte se ve en inglés.
- **Plurales de i18next:** el ruso lleva las formas `_few`/`_many`; para el resto de formas que pide cada idioma (`_two`, `_zero`…) se copia `_other`.
- **Generación reproducible:** `scripts/i18n/build-locale.py <idioma> <tsv>` construye cada JSON a partir de una lista numerada en el orden del inglés y falla si falta una cadena o cambian los `{{marcadores}}`. `tests/unit/lib/locales.test.ts` comprueba que cada idioma tiene todas las claves del inglés, los mismos marcadores y ningún valor vacío.
- **La documentación de Ayuda** sigue en español e inglés; los demás idiomas la muestran en inglés.
- **El asistente local** responde en español si la interfaz está en español y en inglés en el resto.

## Consecuencias
- Cada cadena nueva debe añadirse a los 13 idiomas (el test lo exige).
- Las traducciones son automáticas: conviene que las revise un hablante nativo, sobre todo hindi, árabe y japonés.
