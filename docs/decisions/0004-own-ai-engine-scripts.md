# 0004 — Motores de IA propios por stdio

- **Estado:** aceptada
- **Fecha:** 2026-12-03

## Contexto
La visualización progresiva (B6.5) necesita información que los servidores de ejemplo de los modelos no exponen: el `api_server.py` de Hunyuan3D-2 solo informa de «processing/completed» y la demo Gradio de TRELLIS solo devuelve el resultado final. Además, levantar servidores HTTP en puertos locales añade sondeos, puertos libres y una superficie de red innecesaria.

## Decisión
- Cada modelo gestionado se ejecuta con un **script propio** (`resources/ai-engines/<modelo>_engine.py`) dentro de su venv, con `cwd` en el código del modelo.
- Comunicación **JSON por líneas sobre stdio** (`shared/ai/engine-protocol.ts`, validado con Zod en el proceso principal). El descriptor real de stdout queda reservado al protocolo; todo lo que impriman las librerías va a stderr (registro del modelo).
- El proceso es persistente (pesos cargados entre generaciones), atiende un trabajo a la vez y lee cancelaciones en un hilo aparte. Se cierra al cerrar stdin (o se mata a los 3 s).
- Cada proveedor declara sus capacidades (`ProviderCapabilities`): Hunyuan3D-2 → progreso real por paso de denoising (callback), sin geometría intermedia; TRELLIS → vóxeles reales de la estructura dispersa y gaussianas decodificadas, sin progreso por paso.
- Se eliminan los adaptadores HTTP (`hunyuan.ts`, `trellis.ts`) y la dependencia `@gradio/client`.

## Consecuencias
- Progreso y geometría intermedia **reales**; la UI no inventa porcentajes y marca como «visual» la representación decorativa.
- Sin puertos ni servidores: más simple y sin exposición de red.
- Dependemos de APIs internas de los repositorios (`sample_sparse_structure`, `decode_slat`, `callback` del pipeline). Si cambian, el script degrada con seguridad (sin callback → progreso desconocido). Pendiente: fijar el commit del código descargado en la receta.
- Los scripts no pueden verificarse sin una GPU NVIDIA: la primera validación se hace en el equipo del usuario.
