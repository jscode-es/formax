# 0001 — Stack: Electron + Next.js + TypeScript + Three.js

- **Estado:** aceptada
- **Fecha:** 2026-12-03

## Contexto
Necesitamos una aplicación de escritorio multiplataforma, con una UI moderna, aceleración por GPU y acceso a recursos locales (sistema de archivos, modelos de IA).

## Decisión
Electron para el escritorio, Next.js (export estático) + React para la UI, TypeScript en todo el código y Three.js como base del motor gráfico.

## Consecuencias
- Un solo lenguaje en todo el proyecto y un ecosistema web muy grande.
- Las operaciones geométricas pesadas pueden necesitar WASM o workers nativos en el futuro.
