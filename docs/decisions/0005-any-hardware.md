# 0005 — Funcionar en cualquier equipo

- **Estado:** aceptada
- **Fecha:** 2026-12-03

## Contexto
ForMax se distribuye a cualquier usuario: no sabemos su sistema operativo, arquitectura, GPU, memoria de vídeo, RAM, disco ni CPU. La primera prueba real de la IA local (RTX 5070, arquitectura Blackwell) falló porque la receta daba por hecha una NVIDIA de una generación concreta (PyTorch para CUDA 12.4). Lo mismo pasaría con un Mac, una GPU AMD, una NVIDIA antigua o un portátil sin GPU.

## Decisión
- **Detección** del equipo en el proceso principal (`electron/main/system/hardware.ts`): `nvidia-smi` (VRAM y compute capability exactos), `Win32_VideoController` en Windows, sysfs para AMD en Linux, `app.getGPUInfo` de Chromium para cualquier fabricante, y `os`/`statfs` para CPU, RAM y disco. Cada sonda es opcional y con tiempo límite.
- **Evaluación pura** (`shared/ai/compatibility.ts`, con tests): cada modelo declara `ModelRequirements` (backends, plataformas, memoria de GPU, RAM, disco). El resultado es `ok` / `limited` / `unsupported`, con avisos y bloqueos traducibles.
- **Variante de PyTorch según el hardware**: CUDA 12.8 (Turing → Blackwell), CUDA 12.6 (Maxwell → Volta), ROCm (AMD en Linux), MPS (Apple Silicon), CPU. Si el modelo no admite la GPU, se recurre a la CPU cuando sea posible, avisando de la lentitud.
- El instalador **se niega** a instalar lo que no es compatible. El marcador de instalación guarda la revisión de la receta y la variante: si cambian (nueva receta o nuevo hardware), el modelo pasa a «necesita actualizarse» y se repara in situ.
- El motor arranca en el dispositivo de la variante instalada (`--device cuda|mps|cpu`).
- La UI muestra «Tu equipo» y la compatibilidad de cada modelo antes de instalar.

## Consecuencias
- Los usuarios entienden qué pueden usar y por qué; nada se rompe a mitad de una descarga de varios GB.
- El principio se aplica a todo lo pesado (render, baking, escultura…), no solo a la IA: ver `AGENTS.md`, principio 8.
- Mantener las tablas de compatibilidad (líneas de CUDA, ROCm) cuando PyTorch cambie sus builds.
- Pendiente: calidad adaptativa del visor según las capacidades de WebGL/GPU (B16.5) y proveedores en la nube como alternativa cuando nada local es compatible (B6.2).
