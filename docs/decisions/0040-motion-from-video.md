# 0040 — Animación desde vídeo con ForMax Motion (RTMW3D)

- **Estado:** implementada (2026-12-08). La conversión al esqueleto tiene tests; falta probar el motor en la app con un vídeo real
- **Fecha:** 2026-12-08

## Contexto
B12.3 tenía movimientos procedurales y la importación de capturas BVH/FBX. El propietario pidió animar un esqueleto a partir de un vídeo con un modelo de Python preciso, gestionado como los demás motores.

## Decisión
- **Modelo «ForMax Motion»** (`rtmw3d-pose`, motor `resources/ai-engines/pose_engine.py`):
  - En cada fotograma, YOLOX-m (Megvii, Apache-2.0) encuentra a las personas y RTMW3D-x (Shanghai AI Lab, Apache-2.0) estima 133 puntos de cuerpo entero con profundidad relativa a la cadera, en ONNX con rtmlib (Apache-2.0).
  - Se usa la persona más grande y se descartan los puntos con poca confianza.
  - Los puntos que la app necesita se pasan a los ejes del actor en metros: +X a su izquierda, +Y arriba y +Z hacia la cámara.
    - La escala sale del torso mediano (0,5 m).
    - El signo de la profundidad se decide porque la nariz queda delante de las orejas.
  - Se suaviza con una media móvil de 5 fotogramas.
  - El resultado vuelve en JSON por el protocolo de siempre.
- **Instalación:** receta sin código fuente.
  - `onnxruntime-gpu` en CUDA y `onnxruntime` en los demás casos. rtmlib se instala sin sus dependencias, porque fija la versión de CPU de onnxruntime.
  - torch se instala igual que en los demás modelos: sus librerías CUDA las usa onnxruntime (`preload_dlls`).
  - Pesos:
    - RTMW3D-x, de `Soykaf/RTMW3D-x`.
    - YOLOX-m, de la copia de los modelos de rtmlib en Hugging Face (dataset `DavidPagnon/rtmlib_models`), porque los servidores de OpenMMLab cerraron en junio de 2026. Las recetas admiten ahora `repoType: 'dataset'`, paquetes por backend y paquetes sin dependencias.
- **Paso al esqueleto** (`src/geometry/rig/mocap-retarget.ts`, TS puro con tests):
  - Los ejes del actor se pasan a los ejes del personaje del esqueleto en reposo, así que funciona aunque mire hacia otro lado y con cualquier esquema de nombres.
  - Las caderas toman la orientación completa de la pelvis. Cada hueso gira su dirección de reposo hacia la dirección entre sus dos puntos; el giro sobre su propio eje no se puede deducir de las posiciones.
  - Las caderas se desplazan con la pelvis, escaladas de la pierna del actor a la del esqueleto. Se puede desactivar.
- **Interfaz:** Animación › Captura de movimiento:
  - «Duración máxima del vídeo» y «Mover las caderas con la persona».
  - «Animación desde vídeo…» aplica el resultado al esqueleto seleccionado desde el inicio de la línea de tiempo, en un solo paso de deshacer.
- **Seguridad:** el proceso principal solo acepta rutas absolutas a archivos de vídeo existentes (por la extensión), que vienen del diálogo de abrir.

## Consecuencias
- Una sola cámara: la profundidad es aproximada y el desplazamiento hacia la cámara es pequeño. La rotación de manos y cabeza sobre su propio eje no se transfiere.
- **Licencias:** el código y los pesos son Apache-2.0, pero parte de los datos de entrenamiento de RTMW3D (Human3.6M) son solo para investigación. Antes de distribuir ForMax de forma comercial con este modelo hay que revisarlo (`docs/legal/licensing.md`).
- Requiere reiniciar `npm run dev` (proceso principal) para tener el canal `ai:pose` y la receta.
