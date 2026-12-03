# Brief del proyecto ForMax

> Documento original de requisitos. Es la referencia de alcance: cualquier cambio de alcance se refleja aquí y en [vision.md](vision.md).

Desarrollar una aplicación de escritorio profesional de creación, edición y generación de contenido 2D y 3D, utilizando **Electron, Next.js y TypeScript**, con inteligencia artificial integrada y capacidad de procesamiento local.

El objetivo es crear una alternativa moderna, intuitiva y accesible a herramientas como Blender, Substance 3D Painter y plataformas de generación 3D mediante IA, unificando el proceso creativo en una única aplicación y reduciendo considerablemente su curva de aprendizaje.

### Funcionalidades principales

- **Modelado 3D:** creación, edición, escultura, transformación, extrusión, operaciones booleanas y modificación de geometrías.
- **Creación 2D:** dibujo, edición de imágenes, texturas, capas, sprites y recursos gráficos.
- **Inteligencia artificial:** generación de modelos 3D a partir de texto, imágenes individuales o referencias multivista, con soporte para modelos de IA locales y servicios externos.
- **Pintado 3D:** pintado directamente sobre los modelos, pinceles personalizables, capas, máscaras y materiales.
- **Texturizado PBR:** creación y edición de mapas Albedo, Normal, Roughness, Metallic, Ambient Occlusion, Height y Emission.
- **Mapeado UV:** desplegado automático y manual, edición de islas UV, organización de atlas y baking de texturas.
- **Retopología:** reconstrucción automática y manual de la geometría, generando mallas limpias y preparadas para animación.
- **Optimización:** reducción de polígonos, remallado, generación de LOD, reparación de geometrías y optimización de texturas.
- **Rigging:** creación automática y manual de esqueletos, asignación de pesos, Weight Painting, cinemática inversa y compatibilidad con sistemas humanoides.
- **Animación:** línea de tiempo, fotogramas clave, edición de curvas, animaciones procedurales y generación de animaciones mediante IA.
- **Impresión 3D:** reparación de mallas, detección de errores geométricos, comprobación de modelos cerrados, dimensiones y preparación para impresión.
- **Exportación e importación:** compatibilidad con FBX, OBJ, GLB, GLTF, STL, PLY, 3MF, USD y formatos de imagen, con perfiles específicos para Unity, Unreal Engine, Godot, impresión 3D y aplicaciones web.
- **Biblioteca de recursos:** gestión de modelos, materiales, texturas, pinceles, esqueletos, animaciones y proyectos reutilizables.
- **Sistema de plugins:** arquitectura extensible que permita incorporar nuevas herramientas, modelos de inteligencia artificial e integraciones externas.

### Experiencia de usuario

La aplicación debe disponer de una interfaz moderna, minimalista, profesional y altamente intuitiva, siguiendo la referencia visual adjunta como punto de partida.

Debe contar con un visor 3D central interactivo, paneles de herramientas configurables, espacios de trabajo especializados, previsualización en tiempo real, historial de cambios, control de versiones, operaciones no destructivas y asistentes inteligentes que simplifiquen los procesos técnicos.

Las herramientas deben estar organizadas por espacios de trabajo:

- Generación con IA.
- Modelado.
- Escultura.
- Diseño 2D.
- Retopología.
- UV y texturas.
- Pintado y materiales.
- Rigging.
- Animación.
- Renderizado.
- Impresión 3D.
- Exportación.

### Arquitectura y principios técnicos

La aplicación debe diseñarse con una arquitectura modular, escalable, multiplataforma y extensible, separando la interfaz gráfica, el motor gráfico, el procesamiento geométrico y los servicios de inteligencia artificial.

Debe aprovechar la aceleración por GPU, permitir la ejecución de tareas en segundo plano, gestionar colas de procesamiento y funcionar prioritariamente de manera local, sin depender obligatoriamente de servicios en la nube.

El objetivo final es construir un **estudio creativo 2D y 3D todo en uno, AI-first**, orientado a desarrolladores de videojuegos, artistas digitales, diseñadores, creadores independientes y profesionales de la impresión 3D, capaz de transformar una idea, un dibujo o una imagen en un recurso completamente terminado y preparado para producción.