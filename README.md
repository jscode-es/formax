<div align="center">

<img src="build/icon.png" alt="Icono de ForMax" width="112" height="112" />

# ForMax

**Estudio 3D con IA, en tu equipo.**

De una imagen, un dibujo o una frase a un recurso terminado y listo para producción,<br />
sin salir de una sola aplicación y sin depender de la nube.

[Web oficial](https://www.formax3d.app/) · [Documentación](docs/README.md) · [Progreso](docs/progress.md) · [Cambios](CHANGELOG.md) · [Reportar un fallo](https://github.com/jscode-es/formax/issues/new/choose)

[![CI](https://github.com/jscode-es/formax/actions/workflows/ci.yml/badge.svg)](https://github.com/jscode-es/formax/actions/workflows/ci.yml)
![Plataformas](https://img.shields.io/badge/Windows%20·%20macOS%20·%20Linux-22232a)
![Electron](https://img.shields.io/badge/Electron-45-8b8fff)
![Next.js](https://img.shields.io/badge/Next.js-16-8b8fff)
![TypeScript](https://img.shields.io/badge/TypeScript-6-8b8fff)
![Licencia](https://img.shields.io/badge/licencia-MIT-8b8fff)

<br />

<a href="https://www.formax3d.app/">
  <img src="https://www.formax3d.app/screenshots/app-main.webp" alt="ForMax: visor 3D central con paneles de herramientas y opciones" width="920" />
</a>

</div>

<br />

> [!NOTE]
> ForMax está en desarrollo activo y todavía no hay una versión pública. El lanzamiento está previsto para finales de año: la descarga se anunciará en [formax3d.app](https://www.formax3d.app/).

## Qué es ForMax

ForMax es una aplicación de escritorio **AI-first** para crear, editar y generar contenido 2D y 3D. Reúne en un solo sitio lo que hoy obliga a saltar entre Blender, Substance 3D Painter y los servicios que generan modelos con IA, con una interfaz pensada para que la parte técnica no frene a quien crea.

Está hecha para desarrolladores de videojuegos, artistas digitales, diseñadores, creadores independientes y profesionales de la impresión 3D.

- **Todo empieza con una imagen.** O con varias vistas, una frase o una nube de puntos: ForMax genera el modelo y lo deja en la escena, editable.
- **Un solo flujo.** Modelar, esculpir, retopología, UV, pintado, rigging, animación, render y exportación comparten documento, historial y atajos.
- **En tu equipo.** Los modelos de IA se descargan y se ejecutan en local. Los servicios en la nube existen, pero son opcionales y están apagados por defecto.
- **En cualquier equipo.** La app detecta el hardware y dice, antes de instalar nada, qué funcionará bien, qué irá con limitaciones y por qué.

## Del primer boceto a la exportación

| | Paso | Qué hace ForMax |
|---|---|---|
| 01 | **Imagen** | Genera la forma a partir de una imagen, varias vistas, texto o una nube de puntos, con vista previa mientras se calcula. |
| 02 | **Malla limpia** | Reduce polígonos, remalla en quads, repara la geometría y despliega las UV. |
| 03 | **Superficie** | Texturiza con IA o pinta a mano sobre el modelo, con capas, máscaras y materiales PBR. |
| 04 | **Movimiento** | Crea el esqueleto, calcula los pesos y anima con fotogramas clave, movimientos procedurales o captura de movimiento. |
| 05 | **Salida** | Renderiza, comprueba la pieza para impresión y exporta con el perfil de Unity, Unreal Engine, Godot, impresión 3D o web. |

## Espacios de trabajo

Doce espacios, cada uno con sus herramientas, su panel de opciones y sus atajos.

| Espacio | Qué incluye |
|---|---|
| **Generación con IA** | Imagen, multivista y texto a 3D · generación por lotes · estilos de proyecto · texturizado con IA · gestor de modelos |
| **Modelado** | Primitivas · modo edición (vértices, aristas, caras) · extruir, insertar, biselar, cuchillo, corte en bucle · booleanas · modificadores no destructivos |
| **Escultura** | 14 pinceles con presión y simetría · máscaras · alphas · grupos de polígonos · detalle dinámico · remallado por vóxeles · color de vértice |
| **Diseño 2D** | Lienzos con capas · pincel, formas, texto y relleno · hojas de sprites · exportación a PNG, JPEG y WebP |
| **Retopología** | Reducción de polígonos y LOD · remallado en quads · retopología manual con simetría · comparación original/optimizado |
| **UV y texturas** | Desplegado inteligente y por costuras (LSCM) · editor de islas · empaquetado · baking de normales y oclusión ambiental |
| **Pintado y materiales** | Pintado 3D sobre el modelo · capas y máscaras · canales de color, rugosidad, metálico y emisión · editor de material PBR |
| **Rigging** | Esqueletos · rig automático humanoide y cuadrúpedo · pesos automáticos · pintado de pesos · IK |
| **Animación** | Línea de tiempo · fotogramas clave · editor de curvas · movimientos procedurales · importación BVH, FBX y glTF con retarget |
| **Renderizado** | Luces y cámaras · entorno HDRI · render rasterizado y con trazado de rayos · imagen y giro 360° en vídeo |
| **Impresión 3D** | Análisis y reparación de mallas · voladizos y paredes finas · vaciado · escalado a medida |
| **Exportación** | Perfiles por destino · exportar la selección o la escena completa |

Además: paleta de comandos, atajos editables, historial de versiones del proyecto, biblioteca de recursos, tema claro y oscuro, interfaz en español e inglés y [plugins](docs/plugins.md) aislados con permisos declarados.

## Inteligencia artificial

**Modelos locales, gestionados por la app.** No hay que abrir servidores ni instalar Python a mano: el gestor de modelos descarga, instala y ejecuta cada modelo en una carpeta propia, y muestra su licencia y sus restricciones antes de instalarlo.

| Uso | Modelos |
|---|---|
| Forma (imagen, multivista y texto a 3D) | Hunyuan3D-2 mini · TRELLIS · TripoSG |
| Texturizado | Hunyuan3D-2 Paint · TRELLIS.2 |
| Asistente | llama.cpp con Qwen2.5 1.5B, con herramientas para editar la escena |
| Nube (opcional, con tu propia clave) | Tripo · Meshy · Rodin |

**Agentes externos por MCP.** ForMax expone la escena como herramientas MCP, de modo que Claude Code, Copilot CLI o Codex CLI pueden modelar, analizar, reparar, texturizar o renderizar con lenguaje natural. Cada sesión es un único paso de deshacer y funciona en modo propuesta: tú decides si te quedas con los cambios.

> [!IMPORTANT]
> Cada modelo de IA tiene su propia licencia, y algunas limitan el uso comercial o el territorio. Consulta [docs/legal/licensing.md](docs/legal/licensing.md) antes de usarlos en un proyecto comercial.

## Formatos

| | Formatos |
|---|---|
| **Importar** | GLB, GLTF, OBJ, STL, PLY, FBX · nubes de puntos (PLY, XYZ, PTS, CSV) · animación (BVH, FBX, glTF) · entornos HDR y EXR |
| **Exportar** | GLB, GLTF, OBJ, STL, PLY, 3MF · PNG, JPEG, WebP y hojas de sprites · vídeo WebM |
| **Proyecto** | `.formax`, un contenedor binario con la escena, las texturas y las capas de pintado |

## Estado del proyecto

| | |
|---|---|
| **Disponible** | Los doce espacios de trabajo, la generación y el texturizado con IA en local, el asistente, los agentes por MCP, los plugins y la exportación |
| **En pruebas** | Generación progresiva · estilos de proyecto y lotes · director de arte con agentes · modelos en la nube |
| **Planeado** | Fotogrametría · animación desde vídeo · exportación FBX y USD · actualización automática · instaladores firmados |

El detalle, tarea a tarea, está en [docs/progress.md](docs/progress.md), y la dirección general en [docs/roadmap.md](docs/roadmap.md).

## Privacidad

ForMax funciona sin conexión. Tus modelos, imágenes y proyectos no salen de tu equipo salvo que actives un servicio en la nube con tu propia clave, que se guarda cifrada en el llavero del sistema. La búsqueda de actualizaciones al iniciar está desactivada por defecto.

La app envía informes automáticos de errores y cierres inesperados (Sentry) para poder corregirlos. No incluyen tu dirección IP, identificadores de usuario ni el contenido de tus proyectos.

## Desarrollo

**Requisitos:** Node.js 20.19 o posterior y npm. Para la IA local, una GPU compatible ayuda, pero no es obligatoria para arrancar la app.

```bash
git clone https://github.com/jscode-es/formax.git
cd formax
npm install
npm run dev
```

| Comando | Qué hace |
|---|---|
| `npm run dev` | Next.js y Electron en modo desarrollo |
| `npm run typecheck` | Comprobación de tipos de la interfaz y del proceso principal |
| `npm run lint` | ESLint |
| `npm test` | Tests unitarios (Vitest) |
| `npm run test:e2e` | Tests de extremo a extremo con la app real (Playwright) |
| `npm run build` | Exportación estática de Next.js y compilación de Electron |
| `npm run dist` | Instalador del sistema en el que estás, en `release/` |

Cómo publicar una versión: [docs/release.md](docs/release.md).

## Arquitectura

Electron 45 · Next.js 16 (App Router, exportación estática) · React 19 · TypeScript 6 · Three.js · Zustand · Zod · [Kivora](https://www.kivora.pro/docs)

```
electron/     Proceso principal: ventanas, IPC, archivos, motores de IA, servidor MCP
shared/       Contratos tipados entre Electron y la interfaz (IPC, esquemas, protocolos)
src/
  core/       Documento, comandos, historial y cola de trabajos (TypeScript puro)
  geometry/   Mallas, UV, escultura, rig, reparación, remallado (TypeScript puro)
  engine/     Visor 3D, render y controladores sobre Three.js
  io/         Importadores, exportadores y perfiles
  workspaces/ Definición declarativa de cada espacio de trabajo
  components/ Interfaz con Kivora
  workers/    Tareas pesadas fuera del hilo de la interfaz
resources/    Motores de IA, puente de agentes, plugins incluidos
tests/        Unitarios (Vitest) y de extremo a extremo (Playwright)
docs/         Visión, arquitectura, decisiones (ADR), especificaciones
```

Los principios que guían el código:

- **Capas separadas.** `src/core` y `src/geometry` no conocen React ni la interfaz, y se prueban sin ella.
- **Local primero.** Todo funciona sin conexión; la nube es un proveedor más detrás de la misma interfaz.
- **Nada pesado en el hilo de la interfaz.** IA, baking, remallado y booleanas van a workers y a la cola de trabajos.
- **Todo es un comando.** Cada cambio del documento se puede deshacer y queda en el historial.
- **IPC tipado y renderers aislados.** `contextIsolation`, `sandbox` y validación con Zod en cada contrato.

Más en [docs/architecture/overview.md](docs/architecture/overview.md) y en las [decisiones de arquitectura](docs/decisions/).

## Documentación

| | |
|---|---|
| [Visión del producto](docs/vision.md) | Para quién es ForMax y qué problema resuelve |
| [Arquitectura](docs/architecture/overview.md) | Capas, procesos y flujo de datos |
| [Convenciones](docs/conventions.md) | Estilo de código, nombres y commits |
| [Progreso](docs/progress.md) | Qué está hecho, qué falta y por dónde retomar |
| [Decisiones (ADR)](docs/decisions/) | El porqué de cada decisión técnica |
| [Plugins](docs/plugins.md) | Cómo escribir un plugin |
| [Licencias](docs/legal/licensing.md) | Política de licencias y revisión de los modelos de IA |
| [AGENTS.md](AGENTS.md) | Contexto para agentes de IA y para quien se incorpore |

## Contribuir

Los fallos y las sugerencias se recogen en las [issues de GitHub](https://github.com/jscode-es/formax/issues/new/choose), también desde la propia app en **Ayuda › Reportar un fallo**.

Si vas a enviar código, lee antes [AGENTS.md](AGENTS.md) y [docs/conventions.md](docs/conventions.md). Los commits siguen [Conventional Commits](https://www.conventionalcommits.org/es/) en inglés (`feat(modeling): add bevel tool`), y cada cambio debe pasar `npm run typecheck`, `npm run lint` y `npm test`.

## Licencia

El código de ForMax se publica bajo licencia MIT. Los modelos de IA y las herramientas que la app descarga a petición del usuario mantienen sus propias licencias: ver [docs/legal/licensing.md](docs/legal/licensing.md).

<div align="center">
<br />

**[formax3d.app](https://www.formax3d.app/)**

Hecho por [JSCode](https://github.com/jscode-es)

</div>
