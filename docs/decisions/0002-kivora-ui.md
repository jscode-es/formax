# 0002 — Librería de componentes: Kivora

- **Estado:** aceptada
- **Fecha:** 2026-12-03

## Contexto
La interfaz necesita muchos componentes accesibles y coherentes (menús, diálogos, tooltips, paneles redimensionables, paleta de comandos, formularios…). Hacerlos a mano es lento y difícil de mantener.

## Decisión
Usar **Kivora** (`@kivora/nextjs`) como librería de componentes de la UI, con el tema oscuro mediante `KivoraProvider`. Los componentes propios se construyen encima de Kivora en `src/components/ui/`.

## Consecuencias
- Accesibilidad y teclado resueltos (Radix por debajo), y menos CSS propio.
- Componentes útiles para el roadmap: `Command` (paleta de comandos), `Resizable` (paneles), `Menu`/`ContextMenu`, `Dialog`, `Toaster`, `Tabs`, `Slider`.
- Dependencia de una librería joven (v0.3): fijar la versión y revisar los cambios al actualizar.
