# 0027 — Registro de actividad de la app

- **Estado:** implementada; falta probarla en el equipo del usuario tras reiniciar `npm run dev`
- **Fecha:** 2026-12-06

## Contexto
El usuario quiere ver qué hace la app en cada momento (Ayuda › Registro de actividad), con el registro limitado por tamaño y por sesiones. Hasta ahora solo había registros sueltos: uno por motor de IA (`userData/ai/logs/<modelo>.log`), el de instalación y la consola de DevTools, que se pierde al cerrar.

## Decisión
- **Un único registro para toda la app**, escrito por el proceso principal en `userData/logs/session-<fecha>-<pid>.jsonl`: un archivo por arranque, una entrada JSON por línea (`t`, `level`, `source`, `message`, `detail`). Niveles `debug` (detalle), `info`, `warn` y `error`; orígenes `app`, `ui`, `command`, `job`, `ai`, `agent` y `plugin`.
- **Escritura:** apéndices síncronos de líneas pequeñas, para que un cierre brusco no pierda lo último. Además, las últimas 5000 entradas quedan en memoria y se envían a las ventanas abiertas en lotes cada 250 ms.
- **Límites (Ajustes › Datos):** se guardan las 10 últimas sesiones y como mucho 5 MB por sesión (de 1 a 50 sesiones y de 1 a 100 MB). Al pasar el tope solo se guardan avisos y errores; al pasar 1,5 veces el tope se deja una marca y no se escribe nada más hasta el siguiente arranque. El proceso principal lee esos límites de `settings.json` al arrancar, y la interfaz se los manda cuando cambian.
- **Qué se registra:**
  - el arranque y el cierre;
  - los `console.*` del proceso principal y los avisos y errores de la interfaz;
  - los errores sin capturar (en el proceso principal con `uncaughtExceptionMonitor`, que no cambia cómo trata Electron el fallo);
  - los comandos ejecutados, los avisos mostrados al usuario y los cambios de espacio de trabajo;
  - el inicio, fin, cancelación o fallo de cada tarea de la cola, con su duración;
  - en IA: generaciones, la salida de los motores (la de las librerías como detalle y los errores de Python como error), los pasos de instalación y las llamadas a la nube (solo método y ruta, sin consulta);
  - en agentes: sesiones y herramientas, con argumentos recortados;
  - la carga y ejecución de plugins.
- **Privacidad:** antes de guardar, `redact` (`shared/logging/log-entry.ts`, con tests) tapa cabeceras `Authorization`, tokens Bearer, claves con formatos conocidos (sk-, ghp_, tsk_, msy_, hf_, xox, AKIA…) y valores de campos como `api_key`, `token`, `secret` o `password`. Se aplica en la interfaz y otra vez en el proceso principal, que no acepta entradas de la interfaz que se hagan pasar por `app`. Las claves de los servicios en la nube no llegan nunca al registro. Todo se queda en el equipo.
- **Modal:**
  - sesión actual en directo o sesiones anteriores;
  - filtros por nivel y origen, buscador y «Seguir en directo»;
  - detalle desplegable por entrada;
  - copiar lo visible, abrir la carpeta y borrar sesiones antiguas (nunca la actual);
  - dibuja como mucho las 2000 entradas más recientes que cumplen los filtros.
- Los registros propios de cada motor de IA y de instalación se mantienen: son el detalle completo para depurar un modelo.

## Consecuencias
- Hay una sola vista para entender qué ha pasado sin abrir DevTools ni buscar archivos, y el usuario puede copiarla para reportar un fallo.
- Escribir cada línea es una llamada síncrona al disco. Con el volumen esperado (decenas de líneas por segundo en los picos, como la salida de un motor) es despreciable. Si un día no lo fuera, se puede pasar a un búfer con volcado periódico.
