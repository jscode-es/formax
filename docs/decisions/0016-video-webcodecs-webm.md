# 0016 — Vídeo fotograma a fotograma con WebCodecs y un empaquetador WebM propio

- **Estado:** aceptada
- **Fecha:** 2026-12-05

## Contexto
El giro 360° (B13.2) se grababa con `MediaRecorder` sobre el lienzo del render: los fotogramas llevan la hora del reloj, así que el vídeo dura lo que tardó la grabación. Con rasterizado vale (se dibuja en tiempo real), pero con trazado de rayos cada fotograma acumula muestras durante segundos: el vídeo saldría a cámara lenta y a saltos. Por eso el giro con trazado no estaba disponible.

Hace falta poner a cada fotograma su marca de tiempo exacta (índice / fps), tarde lo que tarde en hacerse.

## Opciones
1. **WebCodecs (`VideoEncoder`) + empaquetador WebM.** Electron 45 (Chromium) codifica VP9 y VP8 por software en todos los sistemas; `VideoEncoder` acepta marcas de tiempo explícitas. Falta empaquetar los fotogramas en un contenedor.
   - **a) Dependencia** (`webm-muxer`, MIT, ya archivado en favor de `mediabunny`, mucho más grande).
   - **b) Empaquetador propio:** una sola pista de vídeo, sin audio, ~200 líneas de EBML.
2. **Secuencia de PNG** en una carpeta: sin vídeo; el usuario tendría que montarlo con otra herramienta.
3. **ffmpeg** como herramienta nativa gestionada: descarga grande y otro proceso para algo que el navegador ya hace.

## Decisión
Opción 1b. `src/core/video/webm-muxer.ts` (TypeScript puro, sin DOM, con tests) escribe EBML · Segment { Info con duración · Tracks · Clusters · Cues }, con un cluster nuevo en cada fotograma clave y Cues para poder saltar. `src/engine/viewport/video-encoder.ts` lo une a `VideoEncoder` (VP9 y, si no, VP8) y limita la cola de fotogramas pendientes. Si WebCodecs no está disponible o no hay códec, el render falla con un mensaje en lugar de producir un vídeo erróneo.

El giro con trazado (`path-render.ts`) mueve la cámara, acumula `samples` muestras por fotograma y lo codifica. Un giro completo no repite el último fotograma (igual al primero), así que el vídeo se puede reproducir en bucle.

## Consecuencias
- Sin dependencias nuevas. El formato es estándar: validado con ffprobe/ffmpeg sobre fotogramas VP9 reales (90 fotogramas, 3,0 s, decodifica y salta sin errores).
- El archivo se construye en memoria: válido para giros de segundos o pocos minutos (cientos de MB como mucho); para vídeos largos habría que escribir por partes.
- Sin canal alfa (WebCodecs no codifica alfa en VP9): un fondo transparente sale negro, igual que con `MediaRecorder`.
- Medido en el equipo del usuario: giro de 180 fotogramas, 640×360, 8 muestras → 2 min 24 s.
- El giro rasterizado sigue con `MediaRecorder` en tiempo real; podría pasar a este codificador si aparecen fotogramas perdidos.
