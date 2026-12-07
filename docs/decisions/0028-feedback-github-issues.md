# 0028 — Reportar fallos y sugerir mejoras como issues de GitHub

- **Estado:** implementada (opción A); falta probarla en el equipo del usuario. La opción B queda para más adelante
- **Fecha:** 2026-12-06

## Contexto
El usuario quiere que desde Ayuda se puedan reportar fallos y sugerir mejoras con un modal, y que eso llegue a las issues del repositorio (`jscode-es/formax`, público desde el 2026-12-06) para revisarlas y completarlas después.

No se puede incluir un token de GitHub en la app: cualquiera podría sacarlo del ejecutable y usarlo contra el repositorio.

## Opciones
- **A. Abrir GitHub con la issue ya rellenada:** la app crea la URL `issues/new?template=…&title=…&<campo>=…` y la abre en el navegador; el usuario la revisa y la envía con su cuenta. No hace falta ni token ni servidor, y no puede llegar spam anónimo. Pega: el usuario necesita cuenta de GitHub y la URL tiene un límite de unos 8 KB.
- **B. Envío directo a través de un servidor propio** (por ejemplo un Cloudflare Worker con una GitHub App): no hace falta cuenta y caben adjuntos más largos. Pega: hay que mantener el servidor y protegerlo contra el abuso (límite por IP, captcha).

## Decisión
- **Empezamos con la A**; la B queda para más adelante.
- **Ayuda › Reportar un fallo… / Sugerir una mejora…** (comandos `help.reportBug` y `help.requestFeature`) abren `FeedbackDialog` (`useDialogStore.openHelp('feedback', 'bug' | 'feature')`). Se puede cambiar el tipo dentro del modal.
- **Campos:** tipo, título, descripción, detalles (pasos para reproducirlo o caso de uso) y, si el usuario lo marca (marcado por defecto y visible antes de enviar), el informe del sistema de «Acerca de» (`systemReport`). El modal avisa de que la issue es pública.
- **Plantillas** de formulario en `.github/ISSUE_TEMPLATE/` (`bug_report.yml` y `feature_request.yml`). Los `id` de sus campos (`description`, `details`, `system`) coinciden con los parámetros de la URL, y GitHub pone las etiquetas `bug` o `enhancement` más `needs-triage`. Las etiquetas tienen que existir en el repositorio.
- **Lógica** en `src/lib/feedback/issue.ts` (con tests): crea la URL y, si pasa de 7000 caracteres, recorta primero los campos de texto más largos. La URL se abre con `window.open`, que el `setWindowOpenHandler` de la ventana principal pasa al navegador del sistema.
- **Para pasar a la B** solo cambia `sendFeedback`: el borrador (`FeedbackDraft`) y el modal se quedan como están.

## Consecuencias
- Los usuarios sin cuenta de GitHub no pueden enviar issues hasta que exista la opción B.
- Las issues se tratan filtrando por `needs-triage`; al revisarlas se quita esa etiqueta y se completan.
