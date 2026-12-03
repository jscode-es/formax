# 0008 — Historial de escultura por diferencias

- **Estado:** aceptada
- **Fecha:** 2026-12-03
- **Origen:** [evaluación de escultura](../specs/sculpting-evaluation.md)

## Contexto
Las instantáneas completas no escalan con la densidad de la escultura.

## Decisión
- Pila de deshacer propia de la sesión: por trazo se guardan los índices tocados y sus valores previos (posición, máscara, color) la primera vez que cambian.
- Límite en **MB** (configurable según la RAM detectada), no en pasos.
- Al consolidar, la sesión produce un único paso en el historial global («Esculpir»).
- Integrar los diffs en el historial global como comandos con carga binaria queda para más adelante si hace falta.

## Consecuencias
- Deshacer fino dentro del modo y un paso global fuera de él.
- Al salir del modo se pierde el deshacer fino (se mantiene el global).
