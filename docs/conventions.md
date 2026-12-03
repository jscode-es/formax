# Convenciones

## Código
- TypeScript estricto, sin `any`.
- Nombres: archivos `kebab-case.ts`, componentes `PascalCase.tsx`, hooks `useThing.ts`.
- Un módulo, una responsabilidad; exportaciones con nombre (sin `default`, salvo las páginas de Next.js).
- Identificadores y comentarios en inglés.

## UI
- Ningún texto escrito directamente en el código: siempre `t('key')` con i18next.
- Iconos de `lucide-react`.
- Estado global en `src/stores` (Zustand); el estado local queda en el componente.

## Git
- Conventional Commits: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, con el alcance del módulo o del espacio de trabajo.
- Ramas: `feat/<tema>`, `fix/<tema>`.

## Tests
- Unitarios para `geometry` y `core`.
- E2E con Playwright para los flujos de cada espacio de trabajo.

## Decisiones
- ADR en `docs/decisions/NNNN-titulo.md` usando la plantilla.
