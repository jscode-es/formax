import type { HelpTopic } from './topics'

/** Documentation in Spanish. Same ids, order and sections as en.ts (checked by a test). */
export const HELP_ES: HelpTopic[] = [
  {
    id: 'getting-started',
    section: 'start',
    title: 'Primeros pasos',
    body: `ForMax es un estudio 2D y 3D todo en uno: modelas, esculpes, texturizas, animas y exportas sin cambiar de programa, y puedes generar modelos con IA en tu propio equipo.

### Tu primer modelo en un minuto
1. En **Modelado**, añade un cubo desde el panel lateral o desde el menú **Añadir**.
2. Muévelo, gíralo o escálalo con el gizmo (teclas **G**, **R**, **S**) o con los campos de **Transformación** del panel de opciones.
3. Guarda el proyecto con **Ctrl+S**. Los proyectos son archivos \`.formax\` con todo dentro: mallas, texturas, animación y ajustes.

### Generar un modelo con IA
1. Ve a **Generación IA**.
2. Elige un modelo. La primera vez la app lo descarga e instala sola, sin abrir servidores ni terminales.
3. Escribe una descripción o carga una imagen y pulsa **Generar modelo**. Verás el progreso real en el visor.

### Si no sabes dónde está algo
- **Ctrl+Shift+P** abre la paleta de comandos: escribe lo que buscas («extruir», «exportar glb»…) y pulsa Enter.
- **Ctrl+Z** deshace cualquier paso, incluidos los de la IA y los agentes.
- El **asistente** (**Ctrl+Shift+A**) sugiere qué hacer según tu escena.`,
  },
  {
    id: 'interface',
    section: 'start',
    title: 'La interfaz',
    body: `### Zonas de la ventana
- **Barra de título**: menús, buscador de comandos y botones para mostrar u ocultar paneles.
- **Barra de actividad** (izquierda): un icono por espacio de trabajo, la biblioteca y los ajustes.
- **Panel lateral**: herramientas del espacio activo; en Modelado, también la jerarquía de la escena.
- **Visor 3D** (centro): tu escena. En Diseño 2D se sustituye por el lienzo.
- **Panel de opciones** (derecha): propiedades del objeto y de la herramienta activa.
- **Barra de estado** (abajo): estadísticas de la escena, tareas en segundo plano, estado de la IA y notificaciones.

### Paneles y distribución
- **Ctrl+B** muestra u oculta el panel lateral, **Ctrl+Alt+B** el de opciones y **Ctrl+J** el inferior (línea de tiempo).
- Los tamaños se ajustan arrastrando los separadores y se recuerdan entre sesiones.
- **Ventana › Restablecer distribución** vuelve a la disposición inicial.

### Tareas en segundo plano
Las operaciones pesadas (IA, remallados, horneados, renders) van a una cola. Puedes seguir trabajando mientras tanto, ver su progreso en la barra de estado y cancelarlas desde allí.`,
  },
  {
    id: 'viewport',
    section: 'start',
    title: 'Navegar por el visor',
    body: `### Ratón
- **Orbitar**: arrastra con el botón izquierdo sobre una zona vacía.
- **Desplazar**: arrastra con el botón derecho.
- **Zoom**: rueda del ratón o arrastre con el botón central.
- **Seleccionar**: clic en un objeto; **Mayús+clic** añade o quita de la selección.
- **Selección por recuadro**: **Ctrl+arrastrar**. Atraviesa lo que tape, como el modo rayos X.

### Vistas
- **F** encuadra la selección.
- Teclado numérico: **1** frontal, **3** derecha, **7** superior (con **Ctrl**, la opuesta) y **5** alterna perspectiva y ortográfica.
- Los ejes de la esquina superior derecha también cambian la vista con un clic.

### Modos de visualización
En la barra del visor eliges sólido, con luces, textura, normales, solo alambre, nube de puntos o UV en cuadros. **Alt+Z** activa los rayos X, que vuelven translúcidas las superficies sin cambiar el modo.

### Si el visor va lento
Mientras una IA local está generando, el visor dibuja como mucho a 30 FPS para dejar la GPU al modelo. Es normal y vuelve a la velocidad completa al terminar.`,
  },
  {
    id: 'ws-ai',
    section: 'workspaces',
    workspace: 'ai',
    title: 'Generación IA',
    body: `Crea modelos 3D a partir de texto, de una imagen o de varias vistas del mismo objeto.

### Cómo se usa
1. Elige el modelo de forma en el panel de opciones. Los locales se ejecutan en tu equipo; los de la nube necesitan una clave de API.
2. Escoge la entrada: **Desde texto**, **Desde imagen** o **Multivista**, según lo que admita el modelo.
3. Pulsa **Generar modelo**. El botón muestra la etapa, el porcentaje real y el tiempo transcurrido, y el visor enseña la geometría intermedia cuando el modelo la da.

### Consejos
- **Ajustes predefinidos** (Rápido, Equilibrado, Calidad) cambian a la vez los pasos y la resolución.
- Activa **Generar textura** para que el modelo salga pintado, o texturízalo después desde **IA › Texturizar la selección con IA**.
- Con un **estilo de proyecto** todos los modelos comparten aspecto y altura; el modo **Varios modelos (uno por línea)** genera un lote y lo coloca en fila.
- Cada modelo generado guarda su descripción e imagen de referencia, y se añade a la biblioteca (**Historial**).

Mientras hay una tarea de IA en marcha, los demás botones de IA esperan: la GPU solo puede con una a la vez.`,
  },
  {
    id: 'ws-modeling',
    section: 'workspaces',
    workspace: 'modeling',
    title: 'Modelado',
    body: `### Objetos
- Añade primitivas (cubo, esfera, cilindro, cono, toroide, plano) desde el panel lateral o el menú **Añadir**.
- Herramientas: **W** seleccionar, **G** mover, **R** rotar, **S** escalar. Con varios objetos seleccionados, el gizmo los transforma todos.
- La **jerarquía** permite renombrar, ocultar, agrupar y arrastrar para cambiar el padre.
- **Mayús+D** duplica, **Supr** o **X** borra.

### Modo edición (Tab)
- **1**, **2** y **3** cambian entre vértices, aristas y caras.
- **E** extruye, **I** inserta una cara, **Ctrl+R** hace un corte en bucle, **Ctrl+B** bisela y **K** corta con el cuchillo: entre los vértices seleccionados o, si hay menos de dos, a lo largo de una línea que dibujas (clic para poner puntos, Intro o doble clic corta, Esc cancela).
- Cada edición es un paso de deshacer.

### Booleanas y modificadores
- **Booleana**: el objeto activo es A y el resto B (unión, diferencia, intersección). Con sólidos cerrados el resultado es exacto.
- **Modificadores** no destructivos: espejo y subdivisión. Se ven en vivo y se aplican a la malla cuando quieras.
- **Limpieza**: sombreado suave o plano y fusionar vértices por distancia.`,
  },
  {
    id: 'ws-sculpt',
    section: 'workspaces',
    workspace: 'sculpt',
    title: 'Escultura',
    body: `Selecciona una malla y entra en **Escultura** para modelarla como si fuera arcilla.

### Pinceles
Dibujar, Arcilla, Suavizar, Aplanar, Pellizcar, Inflar, Agarrar, Máscara, Pintar color, Raspar, Rellenar, Arcilla acumulada, Pliegue, Tallar, Pulir y Pintar grupos.
- **Mayús** suaviza mientras la mantienes y **Ctrl** invierte el pincel.
- Tamaño, intensidad, simetría X/Y/Z y alphas (sellos) están en el panel de opciones. Funciona la presión de la tableta.

### Máscaras y grupos
- El pincel **Máscara** protege zonas; **Invertir** y **Quitar** están en el panel lateral.
- Los **grupos de polígonos** separan partes (por pliegues o por piezas) y pueden limitar cada trazo a su grupo.

### Topología
- **Detalle dinámico**: al soltar cada trazo, la zona tocada se subdivide hasta el tamaño de detalle elegido.
- **Subdividir** multiplica los triángulos por cuatro y **Remallar** reconstruye la malla con vóxeles (se pierden las UV).

Mientras esculpes, **Ctrl+Z** deshace trazos; al salir, todo el trabajo queda como un único paso del historial.`,
  },
  {
    id: 'ws-design-2d',
    section: 'workspaces',
    workspace: 'design-2d',
    title: 'Diseño 2D',
    body: `Un editor de imágenes con capas para dibujar texturas, sprites y recursos gráficos.

### Lienzos y herramientas
- Crea un lienzo nuevo (tamaño y fondo en el panel de opciones) o importa una imagen.
- Herramientas: pincel con presión, borrador, relleno con tolerancia, rectángulo, elipse, línea, texto, cuentagotas y recortar.
- Capas con opacidad, modo de fusión y orden. **Ctrl+Z** deshace trazos.

### Exportar y reutilizar
- **Exportar imagen** en PNG, JPEG o WebP, con escala (los aumentos enteros mantienen nítido el pixel art).
- **Hoja de sprites**: une las capas o los lienzos en una rejilla y guarda el PNG con su JSON (formato TexturePacker, para Phaser, PixiJS o Godot).
- **Usar como textura** aplica el lienzo al objeto seleccionado.

### Ojo
El lienzo tapa el visor 3D. Si añades algo 3D desde aquí (biblioteca, importar, menú Añadir), la app vuelve sola al último espacio 3D que usaste para que lo veas.`,
  },
  {
    id: 'ws-retopology',
    section: 'workspaces',
    workspace: 'retopology',
    title: 'Retopología',
    body: `Convierte mallas densas o desordenadas (escaneos, esculturas, modelos de IA) en mallas limpias.

### Automática
- **Remallado en quads**: usa Instant Meshes, que se descarga la primera vez tras pedirte permiso. Eliges el número de caras, si quieres solo quads y simetría en X. Crea una copia junto al original.
- **Remallado por vóxeles**: malla cerrada y uniforme, útil antes de esculpir o imprimir.
- **Reducir polígonos** y **LOD**: conserva el porcentaje que indiques, con UV y bordes. Los LOD se exportan en glTF.
- **Superficie desde puntos**: convierte una nube de puntos en una malla cerrada.
- **Comparar**: con la original y la optimizada seleccionadas, mide la desviación y la pinta en colores.

### Manual
Selecciona la malla de referencia y construye encima:
- **Dibujar quads**: cuatro clics sobre la superficie (**Mayús** en el tercero hace un triángulo).
- **Tira de quads**: arrastra una arista del borde.
- **Mover vértice**, **Relajar** y **Ajustar a superficie**, con simetría en X opcional.`,
  },
  {
    id: 'ws-uv-textures',
    section: 'workspaces',
    workspace: 'uv-textures',
    title: 'UV y texturas',
    body: `El editor UV aparece junto al visor en este espacio.

### Desplegar
- **Desplegado inteligente**: separa islas por ángulo y las empaqueta.
- **Por costuras**: marca costuras con la herramienta **Marcar costura** (clic en una arista; **Mayús+clic** marca el camino más corto; **Ctrl+clic** borra) y despliega. Cada pieza se aplana sin distorsión y con la misma densidad de texel.
- **Proyectar desde la vista**: UV tal como la cámara ve el modelo.

### Editar islas
Selecciona islas en el editor UV (**Mayús** añade), muévelas (**Ctrl** ajusta a la rejilla), gíralas, voltéalas, escálalas o empaqueta todas. Las islas seleccionadas se resaltan también en el visor 3D.

### Hornear mapas
**Hornear mapas** pasa el detalle de una malla densa a otra simplificada con UV: normales y oclusión ambiental. Selecciona la detallada y después la simplificada (activa). El resultado va directo a su material.

**Exportar plantilla UV** guarda un PNG con las aristas para pintar fuera de la app.`,
  },
  {
    id: 'ws-paint-materials',
    section: 'workspaces',
    workspace: 'paint-materials',
    title: 'Pintado y materiales',
    body: `### Material
En **Material** editas el color base, metálico, rugosidad y emisión del objeto activo, y cargas o quitas sus mapas (albedo, normal, rugosidad, metálico, AO, emisión). Si el material es compartido, la app avisa y crea una copia antes de cambiarlo.

### Pintar sobre el modelo
Con una malla que tenga UV seleccionada, pinta directamente en el visor:
- Herramientas: pincel, borrador, relleno y cuentagotas. **Ctrl** borra y **Alt** orbita sin pintar.
- Canales: color, rugosidad, metálico y emisión. Resolución de 1024 a 4096 px.
- **Capas** con opacidad, fusión y máscara (el pincel oculta y el borrador vuelve a mostrar).

### Biblioteca de materiales
**Guardar en la biblioteca** guarda el material con sus texturas. Desde la biblioteca, **Aplicar a la selección** lo copia a los objetos seleccionados.

### Texturas con IA
**Textura con IA** pinta el modelo a partir de una imagen de referencia o de una descripción, con un modelo local o con Meshy o Tripo en la nube.`,
  },
  {
    id: 'ws-rigging',
    section: 'workspaces',
    workspace: 'rigging',
    title: 'Rigging',
    body: `### Esqueletos
- **Rig automático**: humanoide (con dedos opcionales) o cuadrúpedo, ajustado a las medidas de la malla seleccionada.
- Nombres de huesos compatibles con Blender, Mixamo/Unity o Unreal, a elegir en el panel de opciones.
- **Añadir hueso** crea un hijo en la punta del seleccionado y **Simetrizar huesos** copia el lado .L al .R.

### Piel y pesos
- **Vincular malla** calcula pesos automáticos y la malla pasa a seguir a los huesos.
- **Pintar pesos**: mapa de calor del hueso seleccionado (azul 0, rojo 1). **Ctrl** quita peso y **Mayús+clic** elige el hueso dominante bajo el cursor.
- **Volver a la pose de reposo** deshace la pose sin perder los pesos.

### Posar
- **Posar** gira los huesos con el gizmo.
- **Cinemática inversa**: arrastra la mano o el pie y la cadena (2 huesos por defecto) se dobla para seguirlo.

El esqueleto, los pesos y las animaciones se exportan en GLB/glTF para Unity, Unreal o Godot.`,
  },
  {
    id: 'ws-animation',
    section: 'workspaces',
    workspace: 'animation',
    title: 'Animación',
    body: `La línea de tiempo aparece en el panel inferior.

### Fotogramas clave
- El rombo de la línea de tiempo inserta o borra la clave del objeto seleccionado en el fotograma actual (posición, rotación y escala).
- Arrastra las claves para moverlas. Con **Fotogramas clave automáticos** activo, cada cambio crea su clave.
- Interpolación por clave: bézier, lineal o constante, con suavizado de entrada y salida.

### Editor de curvas
La vista **Curvas** muestra cada componente como una curva: arrastra una clave en vertical para cambiar su valor y elige su interpolación.

### Clips
Varios clips por escena (andar, saltar…). Cada clip se exporta como una animación en glTF/GLB.

### Animación con IA y captura de movimiento
- **Animación con IA**: con un esqueleto humanoide, describe el movimiento («andar rápido 4 segundos», «saludar») o elígelo de la lista.
- **Importar captura de movimiento**: BVH, FBX o glTF (por ejemplo, clips de Mixamo), como esqueleto nuevo o pasada al esqueleto seleccionado.`,
  },
  {
    id: 'ws-render',
    section: 'workspaces',
    workspace: 'render',
    title: 'Renderizado',
    body: `### Luces, cámaras y entorno
- Añade luces puntuales, sol, foco o una iluminación de tres puntos, y cámaras desde la vista actual.
- **Entorno**: estudio procedural o tu propio HDRI (.hdr, .exr o panorama JPEG/PNG), con intensidad y rotación. Se guarda dentro del proyecto.

### Render final
- **Motor**: rasterizado (rápido) o **trazado de rayos** (sombras suaves, luz rebotada, reflejos y refracción).
- Resolución, exposición, muestras por píxel y fondo (entorno, color o transparente).
- Se usa la cámara seleccionada, la primera de la escena o la vista actual.

### Salidas
- **Renderizar imagen** guarda un PNG.
- **Renderizar giro 360°** graba un vídeo WebM de una vuelta completa; con trazado de rayos cada fotograma acumula sus muestras.

Los renders van a la cola de tareas: puedes seguir trabajando y cancelarlos desde la barra de estado.`,
  },
  {
    id: 'ws-print-3d',
    section: 'workspaces',
    workspace: 'print-3d',
    title: 'Impresión 3D',
    body: `### Comprobaciones
- **Malla cerrada (manifold)**: agujeros, aristas abiertas o no manifold, caras invertidas, piezas sueltas y volumen.
- **Grosor de paredes**: zonas más finas que el mínimo indicado.
- **Voladizos**: caras que necesitarán soportes según el ángulo.

### Reparar y preparar
- **Reparación automática**: quita degenerados y duplicados, orienta las caras y cierra agujeros pequeños.
- **Convertir en sólido** cierra todos los agujeros.
- **Escalar a tamaño**: fija la medida en milímetros y apoya la pieza en la cama.
- **Vaciar** deja una cáscara del grosor indicado para ahorrar material.

### Exportar
Usa el perfil de impresión de **Exportación**: 3MF o STL, en milímetros y con Z hacia arriba.`,
  },
  {
    id: 'ws-export',
    section: 'workspaces',
    workspace: 'export',
    title: 'Exportación',
    body: `Exporta la selección o, si no hay nada seleccionado, toda la escena (**Ctrl+E**).

### Formatos
GLB y glTF (con texturas, esqueleto, animaciones y LOD), OBJ (con quads), STL, PLY y 3MF.

### Perfiles
Cada perfil ajusta unidades, ejes y contenido para su destino:
- **Unity**, **Unreal Engine** y **Godot**.
- **Web** (GLB ligero).
- **Impresión 3D** (3MF en milímetros).

Los botones de formato del panel exportan directamente en ese formato.

### Importar
**Ctrl+I** importa GLB, glTF, OBJ, STL, PLY y FBX (también nubes de puntos .xyz, .pts y .csv). Cada modelo importado se guarda además en la biblioteca. Si la escala parece poco realista, la app ofrece reescalarlo.`,
  },
  {
    id: 'ai-models',
    section: 'ai',
    title: 'Modelos de IA locales y en la nube',
    body: `### Locales
Se gestionan en **IA › Gestionar modelos**. La app descarga, instala y ejecuta cada modelo en tu equipo (todo queda en la carpeta de datos de ForMax) y comprueba antes si tu hardware puede con él.
- **ForMax Shape Medium, Pro y Max**: crean el modelo a partir de una imagen o de un texto. Medium pide menos tarjeta gráfica; Max, la que más.
- **ForMax Paint Pro y Max**: pintan un modelo que ya existe. Max genera materiales PBR.

Lee la licencia de cada modelo antes de instalarlo: se muestra en el gestor. Por ejemplo, la de ForMax Shape Medium y Paint Pro (basados en Hunyuan3D-2) excluye su uso en la Unión Europea. En **Ayuda › Acerca de** se indica en qué modelo se basa cada uno.

### En la nube
**Tripo**, **Meshy** y **Rodin** generan o texturizan en sus servidores. Necesitan tu clave de API, que se configura en el mismo diálogo y se guarda cifrada con el llavero del sistema. Consumen los créditos de tu cuenta.

### Rendimiento
- Solo un modelo ocupa la GPU a la vez: al arrancar uno, la app detiene los que están parados para liberar memoria de vídeo.
- La primera generación tarda más porque carga el modelo; las siguientes son más rápidas.
- Si algo falla, el error explica la causa (memoria, clave, créditos…).`,
  },
  {
    id: 'assistant-agents',
    section: 'ai',
    title: 'Asistente y agentes',
    body: `### Asistente (Ctrl+Shift+A)
Sugiere acciones según tu escena (malla pesada, sin UV, sin textura, sin guardar…) y entiende órdenes en lenguaje natural. Funciona sin conexión: usa un modelo de lenguaje local pequeño que se descarga en segundo plano y, mientras tanto, reglas. Nunca ejecuta nada sin tu clic.

### Agentes externos
Si tienes instalado **Claude Code**, **Codex CLI** o **Copilot CLI**, elígelo en el panel del asistente: el agente edita la escena con las herramientas de ForMax (añadir objetos, editar mallas, luces, renders, generar y texturizar con IA…).
- **Modo propuesta**: al terminar, la app pregunta si te quedas con los cambios o los descartas.
- Toda la sesión de un agente es un único paso de deshacer.

### Director de arte
**IA › Director de arte** pide a un agente que revise el modelo seleccionado desde seis vistas, diagnostique problemas y, si lo permites, haga rondas de corrección (volver a texturizar, mejorar la descripción…).`,
  },
  {
    id: 'files-library',
    section: 'more',
    title: 'Proyectos, archivos y biblioteca',
    body: `### Proyectos
- **Ctrl+N** nuevo, **Ctrl+O** abrir, **Ctrl+S** guardar, **Ctrl+Mayús+S** guardar como. **Archivo › Abrir reciente** lista los últimos.
- Si cierras con cambios sin guardar, la app pregunta antes.
- **Archivo › Versiones…**: cada guardado deja una instantánea (hasta 20 por proyecto) que puedes restaurar.

### Biblioteca (Ctrl+Mayús+L)
- Guarda modelos, materiales y estilos reutilizables con su miniatura, organizados en colecciones con icono y color.
- **Doble clic** inserta el modelo en la escena; en un material, lo aplica a la selección.
- Desde el menú contextual: duplicar, renombrar, exportar o eliminar.
- Los modelos importados y los generados con IA se añaden solos.

### Dónde están tus datos
Todo se guarda en tu equipo, en la carpeta de datos de ForMax (**Ajustes › Datos**): biblioteca, versiones, modelos de IA y registros.`,
  },
  {
    id: 'plugins',
    section: 'more',
    title: 'Plugins',
    body: `Los plugins añaden comandos a ForMax, por ejemplo para generar o modificar mallas.

### Instalar
- **Ajustes › Plugins › Catálogo**: instala, actualiza o desinstala plugins publicados.
- O copia la carpeta del plugin en la carpeta de plugins (**Abrir carpeta** en Ajustes › Plugins) y pulsa **Recargar**.

### Seguridad
- Cada plugin se ejecuta aislado, sin acceso a la red ni a tus archivos, y solo con los permisos que declara.
- Los plugins firmados muestran quién los firmó; uno modificado tras firmarse no se carga.
- Si un plugin tarda más de 60 segundos, se corta.

### Usar
Sus comandos aparecen en la paleta (**Ctrl+Shift+P**) y cada ejecución es un paso de deshacer. Puedes desactivarlos uno a uno o todos a la vez en Ajustes.`,
  },
  {
    id: 'settings-help',
    section: 'more',
    title: 'Ajustes y solución de problemas',
    body: `### Ajustes (Ctrl+,)
Idioma, tema claro u oscuro, color de acento, valores del visor, memoria de escultura, IA y agentes, hilos de trabajo, plugins y atajos de teclado. Todo tiene buscador.

### Atajos
**Ayuda › Atajos de teclado** muestra los atajos en uso. Para cambiarlos, **Ajustes › Atajos**: clic en un atajo y pulsa la nueva combinación.

### Si algo va mal
- **Ctrl+Z** deshace casi todo, también lo que hacen la IA, los agentes y los plugins.
- Las tareas largas se cancelan desde la barra de estado.
- **Ayuda › Registro de actividad** muestra lo que hace la app en cada momento (comandos, tareas, IA, agentes, errores), en directo y de sesiones anteriores. Se guarda en tu equipo, sin claves ni tokens.
- Si un modelo de IA falla, **IA › Gestionar modelos** permite repararlo o reinstalarlo. Los registros están en la carpeta de datos, dentro de \`ai/logs\`.
- Para reportar un fallo o sugerir una mejora, **Ayuda › Reportar un fallo…** o **Ayuda › Sugerir una mejora…**: rellenas un formulario y se abre GitHub con la issue ya escrita (puede incluir la versión de la app y los datos de tu equipo). Necesitas una cuenta de GitHub y la issue es pública.

### Actualizaciones
**Ayuda › Buscar actualizaciones** consulta si hay una versión nueva. ForMax nunca se conecta por su cuenta salvo que actives «Buscar al iniciar».`,
  },
]
