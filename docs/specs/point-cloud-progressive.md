# Integración de Point Cloud y visualización progresiva de modelos 3D

## 1. Rol

Actúa como un ingeniero de software senior especializado en:

- Aplicaciones de escritorio con Electron, Next.js y TypeScript.
- Motores de renderizado 3D, WebGL y WebGPU.
- Three.js, React Three Fiber y shaders.
- Generación de modelos 3D mediante inteligencia artificial.
- Procesamiento geométrico, nubes de puntos y reconstrucción de superficies.
- Optimización de CPU, GPU, VRAM y memoria.
- Arquitectura de software escalable y modular.

## 2. Objetivo

Integrar un sistema de representación mediante nubes de puntos (*Point Cloud*) y visualización progresiva de modelos 3D durante su generación mediante inteligencia artificial.

La experiencia visual debe ser similar a la utilizada en plataformas como Tripo Studio, donde miles de partículas permiten visualizar progresivamente la forma tridimensional del objeto antes de presentar su malla poligonal definitiva.

## 3. Análisis previo obligatorio

Antes de implementar cualquier funcionalidad, debes estudiar exhaustivamente el proyecto actual.

Analiza:

- Arquitectura y estructura de directorios.
- Dependencias y tecnologías existentes.
- Documentación técnica, instrucciones y convenciones del proyecto.
- Motor de renderizado 3D actual.
- Sistema de generación de modelos mediante IA.
- Comunicación entre Electron, frontend y servicios locales.
- Gestión de procesos, tareas asíncronas y eventos.
- Sistema de componentes y diseño visual.
- Gestión de recursos gráficos y memoria.
- Capacidades reales de los modelos de IA integrados.

Determina si el proyecto ya dispone de funcionalidades reutilizables para representar partículas, geometrías, nubes de puntos o estados de generación.

**No debes instalar dependencias, modificar la arquitectura ni comenzar la implementación hasta haber realizado esta evaluación.**

Las tecnologías mencionadas en este documento son propuestas, no requisitos obligatorios. Prioriza siempre las decisiones técnicas existentes en el proyecto cuando sean adecuadas.

## 4. Evaluación técnica

Determina cuál de las siguientes estrategias encaja mejor con nuestro sistema:

### A. Point Cloud real

Representar los datos geométricos intermedios proporcionados por el modelo de inteligencia artificial, siempre que este permita acceder a ellos.

### B. Point Cloud derivado

Generar una nube de puntos a partir de una geometría provisional o definitiva mediante muestreo de superficies.

### C. Sistema de partículas visual

Crear una animación de generación mediante partículas cuando el proveedor de IA no permita acceder a estados geométricos intermedios.

Esta alternativa debe identificarse internamente como una representación visual, sin simular que existe información geométrica real cuando no está disponible.

### D. Sistema híbrido

Combinar las estrategias anteriores mediante una interfaz común, adaptándose a las capacidades de cada proveedor y modelo de inteligencia artificial.

Evalúa las ventajas, limitaciones, costes de implementación y rendimiento de cada alternativa.

## 5. Experiencia visual

El sistema debe proporcionar una experiencia profesional, fluida y coherente con el diseño actual de la aplicación.

Debe contemplar:

- Aparición inicial de partículas dispersas.
- Formación progresiva de la silueta tridimensional.
- Incremento progresivo de la densidad de puntos.
- Visualización volumétrica del objeto.
- Rotación y desplazamiento de cámara.
- Zoom y controles de navegación existentes.
- Transiciones suaves entre partículas y geometría.
- Visualización opcional de la malla poligonal.
- Transición al modelo sólido.
- Aplicación progresiva de materiales y texturas cuando el motor lo permita.
- Visualización del progreso real de generación.
- Estados de error, cancelación y recuperación.

Evita efectos excesivamente decorativos que perjudiquen la experiencia, la precisión visual o el rendimiento.

## 6. Pipeline de generación

Estudia cómo integrar los siguientes estados dentro del pipeline existente:

1. Preparación de imágenes de referencia.
2. Procesamiento de entrada.
3. Inferencia mediante inteligencia artificial.
4. Generación de representación geométrica intermedia, si está disponible.
5. Visualización mediante Point Cloud.
6. Reconstrucción de la malla.
7. Optimización geométrica.
8. Generación de UV.
9. Generación y aplicación de materiales y texturas.
10. Presentación del modelo final.

No todos los modelos de IA siguen este pipeline. El sistema debe adaptarse dinámicamente a las fases reales que proporciona cada motor.

No inventes porcentajes de progreso ni estados de procesamiento que el proveedor no pueda comunicar.

## 7. Arquitectura

La implementación debe respetar la arquitectura existente y mantener una separación clara entre:

- Motor de generación mediante IA.
- Procesamiento geométrico.
- Sistema de eventos y progreso.
- Motor de visualización 3D.
- Sistema de partículas.
- Componentes de interfaz.
- Gestión de recursos gráficos.

El sistema de visualización no debe depender directamente de un proveedor específico de inteligencia artificial.

Debe permitir integrar nuevos modelos y proveedores sin tener que reescribir el sistema de representación visual.

Estudia el uso de adaptadores, interfaces, contratos tipados y eventos para comunicar los datos entre los diferentes procesos.

## 8. Tecnologías que debes evaluar

Evalúa únicamente aquellas tecnologías que aporten valor real al proyecto:

### Renderizado

- Three.js.
- React Three Fiber.
- Drei.
- THREE.Points.
- BufferGeometry.
- PointsMaterial.
- ShaderMaterial.
- MeshSurfaceSampler.
- WebGL.
- WebGPU.
- TSL (Three.js Shading Language).

### Procesamiento geométrico

- Open3D.
- Trimesh.
- NumPy.
- Algoritmos de muestreo de superficies.
- Poisson Surface Reconstruction.
- Marching Cubes.

### Comunicación y procesamiento

- Electron IPC.
- Web Workers.
- Procesos independientes.
- Transferencia de datos binarios.
- TypedArrays.
- Transferable Objects.

No incorpores todas estas tecnologías indiscriminadamente. Justifica cualquier nueva dependencia y verifica su compatibilidad con el stack actual.

## 9. Rendimiento y optimización

La funcionalidad debe estar preparada para trabajar con modelos complejos y grandes cantidades de partículas.

Evalúa e implementa, cuando corresponda:

- Animaciones ejecutadas directamente en GPU.
- Reducción de operaciones por frame en CPU.
- Buffers reutilizables.
- Densidad de partículas adaptable.
- Level of Detail (LOD).
- Carga progresiva de geometrías.
- Liberación de recursos mediante mecanismos de disposición.
- Prevención de fugas de memoria.
- Cancelación de procesos.
- Gestión de tareas concurrentes.
- Detección de capacidades gráficas del dispositivo.
- Reducción automática de calidad cuando sea necesario.

Ten especialmente en cuenta que el motor de inteligencia artificial y el motor de renderizado pueden competir por los mismos recursos de GPU y VRAM.

La visualización nunca debe comprometer la estabilidad del proceso de generación.

## 10. Integración con el editor 3D

La funcionalidad debe poder reutilizarse en las diferentes áreas de la aplicación cuando tenga sentido:

- Generación de modelos mediante imágenes.
- Generación mediante múltiples vistas.
- Visualización de geometrías intermedias.
- Importación de nubes de puntos.
- Reconstrucción de superficies.
- Optimización de polígonos.
- Retopología.
- Inspección geométrica.
- Comparación entre modelos originales y optimizados.

Estudia la posibilidad de ofrecer diferentes modos de visualización:

- Point Cloud.
- Wireframe.
- Solid.
- Textured.
- Normals.
- UV.
- X-Ray.

Reutiliza el viewport, los controles de cámara y los sistemas de renderizado existentes.

No crees un segundo motor gráfico independiente si el actual permite implementar correctamente estas funcionalidades.

## 11. Calidad y seguridad

Toda implementación debe cumplir los estándares de calidad del proyecto:

- TypeScript estricto.
- Principios SOLID.
- Clean Code.
- Componentes reutilizables.
- Separación de responsabilidades.
- Contratos e interfaces tipadas.
- Validación de datos recibidos.
- Comunicación segura entre procesos de Electron.
- Gestión centralizada de errores.
- Internacionalización.
- Testing unitario y de integración.
- Pruebas de rendimiento.
- Documentación técnica.

## 12. Metodología de trabajo

### Fase 1 — Auditoría

Analiza el proyecto existente e identifica los componentes, servicios y módulos afectados.

### Fase 2 — Propuesta técnica

Presenta:

- Diagnóstico de la arquitectura actual.
- Funcionalidades existentes reutilizables.
- Estrategia de integración recomendada.
- Alternativas descartadas y justificación.
- Dependencias necesarias.
- Archivos que sería necesario crear o modificar.
- Riesgos técnicos.
- Impacto sobre el rendimiento.
- Plan de implementación.
- Criterios de aceptación.

### Fase 3 — Validación

Comprueba que la propuesta respeta las decisiones arquitectónicas, visuales y funcionales del proyecto.

Si existen conflictos con la arquitectura actual, comunícalos y propone soluciones antes de modificarla.

### Fase 4 — Implementación

Una vez aprobada la propuesta, implementa la funcionalidad de manera incremental, evitando refactorizaciones innecesarias y cambios fuera del alcance.

### Fase 5 — Verificación

Ejecuta las pruebas correspondientes y verifica:

- Correcto funcionamiento de la visualización.
- Fluidez de las animaciones.
- Compatibilidad con los modelos de IA existentes.
- Consumo de CPU, GPU, RAM y VRAM.
- Liberación correcta de recursos.
- Cancelación y recuperación ante errores.
- Ausencia de regresiones.
- Cumplimiento de los estándares del proyecto.

## 13. Resultado esperado

Un sistema modular, extensible, reutilizable y optimizado de visualización de nubes de puntos y generación progresiva de modelos 3D, integrado de forma nativa dentro de nuestra aplicación de escritorio.

La funcionalidad debe sentirse como parte del producto desde su concepción, no como una herramienta externa añadida posteriormente.

**Instrucción final: comienza exclusivamente por la auditoría del proyecto y la propuesta técnica. No escribas código ni realices modificaciones hasta presentar el análisis y obtener la aprobación de la propuesta.**

La arquitectura existente y las instrucciones del proyecto tienen prioridad sobre cualquier propuesta tecnológica de este documento.