# SDD de referencias a multimedia en CSV y Typed Value

**Estado** · Implementada y verificada en `bug-fix` con Chromium, ejecución local y publicación simulada.

## Objetivo

Permitir que el autor use `imagen.png` o `img/imagen.png` en un campo de imagen y que ambas entradas carguen el mismo archivo de la biblioteca del experimento. La regla se aplica a CSV propio o heredado de un loop, a XLSX cuando alimenta el mismo mapeo y a **Typed Value**. La vista previa, **Run Demo**, la ejecución local y el HTML publicado deben usar la misma referencia al recurso.

Aplicar también esta equivalencia a las imágenes insertadas con el HTML Builder en campos HTML de ensayos y en el contenido HTML de preguntas de Survey.

La equivalencia aplica a la imagen. Cada opción de un botón conserva el valor configurado por el autor para las respuestas, los CSV de resultados y las condiciones que lo comparan.

## Diagnóstico

La biblioteca devuelve `{ name, url, type }` y codifica los nombres de archivo. El HTML local usa `/<experimentID>/` como base y el servidor busca la imagen en `/<experimentID>/img/`. El publicador sube los archivos a `img/`, `aud/` y `vid/`. La ruta canónica `img/foto%20uno.png` sirve para ambos entornos. [Biblioteca](../server/routes/files/library.js#L9) · [Base del HTML local](../server/routes/experiments/html.js#L13) · [Ruta de multimedia](../server/routes/experiments/crud.js#L71) · [Subida al repositorio publicado](../api/functions/experiment/publish/media.js#L36)

El diagnóstico inicial encontró que `ImageComponent.stimulus` podía resolver un nombre simple con el catálogo cargado y que `ButtonResponseComponent.choices` y `SketchpadComponent.background_image` requerían conectar el resolutor. Los campos **Imagen** e **Image Picker** de Survey ya resuelven `imageLink` fijo o desde una columna. Las pruebas de navegador de Survey pasaron con nombres simples. [Mapeo de componentes dinámicos](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialCode/services/processDynamicComponents.ts) · [Resolución en Survey](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/utils/surveyImageLinks.ts) · [Pruebas de Survey](../client/runtime-e2e/scenarios/survey-image-csv-runtime.spec.ts#L184)

En Chromium, un botón que leía `foto uno.png` de un CSV recibió HTTP 404 y la protección del runtime bloqueó el ensayo en **Run Demo** y en la ejecución local. La opción que leía `img/foto%20uno.png` cargó la imagen en ambos. El recorrido diagnóstico se detuvo al continuar **Run Demo** y se agotó el espacio al guardar la traza. La comprobación de carga ya había pasado. La prueba usó archivos de un experimento sintético en una copia temporal.

El diagnóstico inicial también encontró dos fallos. La búsqueda por sufijo podía devolver `img/a.png` para `img/face-a.png`. El caché por carpeta podía devolver la biblioteca del experimento anterior al cambiar de experimento con el Builder montado.

Una prueba directa del compilador confirmó que `<img src="foto uno.png">` se conserva con la ruta original en `HtmlComponent` desde **Typed Value** y CSV, y en el campo `html` de una pregunta de Survey. Con la base del artefacto local, esa ruta apunta a `/<experimentID>/foto%20uno.png`. El archivo de la biblioteca se sirve en `/<experimentID>/img/foto%20uno.png`. Ambos editores usan GrapesJS y guardan un fragmento HTML. [HTML Builder](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/GrapesEditors/GrapesHtmlEditor.tsx#L48) · [HTML en Survey](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/SurveyEditor/Builder/QuestionEditor/index.tsx#L272)

## 1. Asegurar el catálogo del experimento y resolver coincidencias exactas

Reutilizar el catálogo de archivos existente. Indexar el caché por ID de experimento y carpeta. Al cambiar de experimento, exponer únicamente los archivos asociados al nuevo ID y descartar las respuestas tardías del anterior. Invalidar la entrada correspondiente tras subir o eliminar archivos. Distinguir el catálogo pendiente, el cargado vacío y el fallo de carga, de modo que el generador pueda confirmar si el archivo falta.

Centralizar la coincidencia en la lógica compartida que usan `mapFileToUrl` y `resolveMediaPreviewUrl`. La entrada contiene la referencia, el catálogo del experimento y el tipo de multimedia cuando el campo lo define. La salida de un archivo local resuelto es la `url` del catálogo, con la codificación existente. [Mapeo de archivos](../client/src/pages/ExperimentBuilder/utils/mapFileToUrl.ts) · [URL de vista previa](../client/src/pages/ExperimentBuilder/utils/resolveMediaPreviewUrl.ts)

| Entrada | Regla |
| --- | --- |
| `img/foto%20uno.png`, `img/foto uno.png`, `./img/foto uno.png` | Buscar una coincidencia exacta dentro de `img/` y devolver la ruta codificada del catálogo. |
| `foto uno.png` | Buscar el nombre exacto entre los archivos del tipo esperado. Un espacio accidental alrededor del nombre se admite si la referencia literal carece de coincidencia. |
| Ruta parcial heredada admitida por el consumidor | Buscar el último segmento completo según las reglas de ese consumidor. Una carpeta de multimedia explícita delimita la búsqueda. |
| URL HTTP(S) externa o un recurso embebido admitido por el campo | Conservar el valor original, incluidos los parámetros de la URL. |
| Referencia local ausente o con varias coincidencias válidas | Informar el motivo y la referencia. La resolución de un nombre simple requiere una coincidencia única. |

Comparar nombres y rutas tras interpretar el porcentaje como máximo una vez cuando corresponda. Construir la salida desde el catálogo mantiene la codificación de espacios, acentos, `#` y `%`. La vista previa agrega el origen de la API y el ID del experimento a la ruta canónica. El código de ejecución conserva la ruta relativa.

## 2. Aplicar el resolutor donde se usan valores multimedia

Resolver primero el valor configurado por el autor. Una columna seleccionada aporta la celda correspondiente y **Typed Value** aporta su valor fijo. Aplicar el resolutor según el tipo de componente y el campo. Cubrir los estímulos multimedia de plugins y componentes dinámicos, `SketchpadComponent.background_image` y los enlaces de imágenes de Survey. En un ensayo con valores fijos y CSV, una columna homónima solo se usa cuando el autor la selecciona. Los reemplazos de parámetros de multimedia deben resolver el valor efectivo que se usará en el ensayo. [Generación de valores](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialCode/MappedJson.ts#L153) · [Reemplazo de parámetros](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialCode/TrialCodeGenerators/paramsOverrideGenerator.ts)

Usar las mismas reglas en el editor y en la generación del artefacto. Cuando haya una fila de vista previa para una imagen configurada desde CSV, mostrar esa fila con el catálogo correcto. Un archivo local ausente debe señalar el ensayo, el campo y, cuando corresponda, la fila y la columna antes de ejecutar o publicar. Las celdas vacías y las imágenes opcionales de Survey conservan su comportamiento de opción no disponible. Los textos, etiquetas, valores de condiciones, código del usuario y demás celdas conservan su contenido original.

## 3. Resolver la imagen visual de los botones conservando la respuesta

Mantener `choices` como lista de opciones y conservar el valor que hoy recibe `storeButtonResponse`. Para cada opción que representa una imagen, obtener la URL visual con el resolutor compartido. La clasificación visual, la precarga y el render deben usar esa misma URL. Los botones de texto siguen usando su etiqueta. Un botón que recibe `foto uno.png` desde el CSV registra `foto uno.png`, aunque su imagen se cargue desde `img/foto%20uno.png`. [Render del botón](../server/dynamicplugin/response_components/ButtonResponseComponent.ts#L872) · [Valor de respuesta](../server/dynamicplugin/response_components/ButtonResponseComponent.ts#L990) · [Precarga](../server/dynamicplugin/index.ts#L695)

Pasar al artefacto el índice de rutas que necesita el runtime, derivado del catálogo del experimento. La asociación de una opción a su imagen se obtiene a partir de su valor efectivo, después de seleccionar la fila y aplicar los reemplazos de parámetros. El previsualizador usa la misma asociación para dibujar el botón. Los artefactos anteriores que carecen del índice siguen admitiendo sus rutas de imagen explícitas y URLs existentes.

El HTML publicado obtiene DynamicPlugin de una URL versionada. Probar la publicación simulada con el bundle construido desde el cambio. Para entregar el arreglo a participantes, la publicación debe apuntar a una versión del bundle que incluya esta resolución. [Selección del bundle publicado](../server/routes/experiments/publish.js#L23) · [Arnés con publicador simulado](../client/runtime-e2e/support/publishScenarioArtifact.ts)

## 4. Resolver las imágenes dentro del HTML

Aplicar el resolutor compartido a los fragmentos de `HtmlComponent.stimulus`, a los campos HTML de plugins que se editan con el HTML Builder y al campo `html` de las preguntas de Survey, incluidas las versiones localizadas. Resolver el fragmento efectivo después de elegir **Typed Value**, la celda de CSV o un reemplazo declarativo. En Survey, aplicar la resolución al HTML de las preguntas durante el mismo recorrido que procesa `imageLink`, incluidas las preguntas anidadas.

Analizar el fragmento como HTML con la misma lógica en el Builder y en la compilación sin navegador. Modificar únicamente las referencias a imágenes en `img[src]`, los candidatos de `srcset` en `img` y `picture`, y las imágenes de fondo que permite configurar el HTML Builder en `background` y `background-image`, tanto inline como en bloques de estilo. Mantener los descriptores de `srcset`, las URL externas y embebidas, las expresiones de plantillas, los scripts y el resto del contenido. Para las referencias locales, buscar primero el nombre completo en el catálogo. Si el archivo coincide con la parte anterior al query o al fragmento de la URL, conservar ese sufijo al construir la ruta. [Estilos del HTML Builder](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/GrapesEditors/GrapesHtmlEditor/editorConfig.ts#L48)

Conservar el HTML del autor al guardar. En el editor visual y las vistas previas, resolver una copia para apuntar a la API y al ID del experimento activo. Si el ensayo recibe un fragmento de CSV y hay una fila de vista previa, usar esa fila. Para **Run Demo**, ejecución local y publicación, generar el fragmento con rutas relativas canónicas. El navegador elige el candidato de `srcset` según el viewport. Toda precarga de una de estas imágenes debe usar la misma URL que su renderizado.

Validar las referencias estáticas que identifican un archivo de la biblioteca por nombre o por ruta `img/` contra el catálogo cargado. Ante una ausencia o ambigüedad, indicar el ensayo, el componente o la pregunta, el atributo o la propiedad CSS y, si el fragmento proviene de CSV, su fila y columna. Conservar las rutas de aplicaciones externas al catálogo y las referencias que se construyen mediante código del usuario.

## 5. Validar la corrección

Usar un experimento de prueba con dos imágenes visualmente distintas, nombres parcialmente coincidentes y un nombre con caracteres que requieren codificación. Subir los PNG mediante la API normal y comprobar el recurso que carga el navegador. Probar una fila con nombre simple y otra con ruta explícita, además del valor fijo escrito en **Typed Value**.

| Criterio | Evidencia |
| --- | --- |
| AC-01 | El mismo archivo se resuelve por nombre y por ruta sin confundir `a.png` y `face-a.png`. Los caracteres especiales se sirven correctamente y las URLs externas conservan sus parámetros. |
| AC-02 | Al cambiar del experimento A al B, el Builder usa la biblioteca de B, incluso cuando la respuesta de A llega tarde. Una subida o eliminación se refleja en la siguiente resolución. |
| AC-03 | Una imagen principal, el fondo del Sketchpad y una opción de imagen cargan desde el CSV y desde **Typed Value**. El caso de loop prueba filas distintas y la selección explícita de columna. |
| AC-04 | En **Run Demo**, en la ejecución local y en la publicación simulada, el navegador carga el PNG correcto y la precarga usa la misma URL. El ensayo completa el recorrido y guarda la respuesta configurada. |
| AC-05 | Un archivo local ausente o ambiguo produce un diagnóstico que permite ubicar el campo o la celda. Las imágenes opcionales de Survey mantienen su conducta y los botones con texto conservan su respuesta. |
| AC-06 | Una imagen insertada con el HTML Builder en un componente HTML y otra dentro de una pregunta HTML de Survey cargan en el editor, la vista previa, Run Demo, la ejecución local y la publicación simulada. Probar **Typed Value** y dos celdas de CSV con fragmentos distintos, incluida una fila heredada de un loop. Verificar la URL solicitada y la imagen decodificada. |
| AC-07 | `srcset` conserva sus descriptores y el navegador carga el candidato esperado. Un fondo configurado en el HTML Builder usa el archivo correcto. Las URLs externas y embebidas y el contenido del fragmento se conservan. Guardar y volver a abrir el HTML Builder conserva la referencia escrita por el autor. Una imagen ausente o ambigua señala su ubicación, incluida la pregunta o celda cuando aplique. |

Registrar el resultado de las pruebas de resolución, caché y navegador. Comprobar la imagen cargada mediante el recurso solicitado y la imagen decodificada o dibujada. Verificar también el valor persistido y una condición de navegación que lo use.

### Evidencia de verificación

Pasaron 11 pruebas en Chromium, 283 pruebas relacionadas del cliente y 87 del servidor. Chromium ejecutó el bundle de DynamicPlugin compilado desde la rama.

| Criterio | Comprobación |
| --- | --- |
| AC-01 | Las pruebas del resolutor comprueban coincidencias exactas y conservación de URLs externas. El escenario de navegador sube por la API tres PNG de colores distintos con nombres `a.png`, `face-a.png` y `foto á #1%.png`. [Resolutor](../client/src/__tests__/utils/mapFileToUrl.test.ts) · [Escenario](../client/runtime-e2e/scenarios/media-catalog-runtime.spec.ts) |
| AC-02 | Las pruebas del catálogo cambian de experimento antes de que llegue una respuesta y comprueban su descarte. Las pruebas de subida y borrado verifican la actualización de la lista. [Caché](../client/src/__tests__/components/timelineActions/uploadedFileCatalog.test.tsx) · [Subida](../client/src/__tests__/components/timelineActions/refreshesUploadedFilesAfterTheCacheExpires.test.tsx) · [Borrado](../client/src/__tests__/components/timelineActions/alertsUploadJobWarningsAndFailedConversions.test.tsx) |
| AC-03 | El escenario prueba dos filas de CSV heredado y un ensayo con valores fijos. Comprueba los píxeles dibujados de la imagen principal y el Sketchpad, y la decodificación de la imagen del botón. Las columnas homónimas contienen un valor distinto de las elegidas. [Escenario](../client/runtime-e2e/scenarios/media-catalog-runtime.spec.ts) |
| AC-04 | En Run Demo se comprueban las solicitudes HTTP y la precarga de las rutas del catálogo. La ejecución local y la publicación simulada también comprueban lo dibujado, el valor persistido y la rama que compara el nombre original. [Escenario](../client/runtime-e2e/scenarios/media-catalog-runtime.spec.ts) |
| AC-05 | Se verifican los diagnósticos de referencias ausentes o ambiguas, las imágenes opcionales de Survey y la conservación del texto de un botón como respuesta. [Diagnósticos](../client/src/__tests__/components/codegenComposition/mediaBindings.test.ts) · [Survey](../client/runtime-e2e/scenarios/survey-media-runtime.spec.ts) · [Botones](../client/runtime-e2e/scenarios/button-image-runtime.spec.ts) |
| AC-06 | Chromium comprueba los dos editores HTML, la vista previa de Survey, Run Demo, la ejecución local y la publicación simulada. Comprueba la URL elegida y que el navegador decodifique la imagen. [Editores y ejecución](../client/runtime-e2e/scenarios/html-code-runtime.spec.ts) |
| AC-07 | Chromium selecciona el candidato de `srcset`, comprueba la ruta del fondo CSS y vuelve a abrir el editor después de guardar. Las pruebas del compilador cubren los descriptores, el contenido HTML, las URLs externas y embebidas y los diagnósticos con su ubicación. [Compilador](../client/src/__tests__/components/codegenComposition/htmlImageReferences.test.ts) · [Editor y artefactos](../client/runtime-e2e/scenarios/html-code-runtime.spec.ts) · [HTML en CSV](../client/runtime-e2e/scenarios/html-image-runtime.spec.ts) |

La validación encontró que la API alteraba los acentos al recibir el nombre del archivo. La subida ahora usa UTF-8 y el borrado conserva los porcentajes literales del nombre. También se corrigió el cierre de Run Demo cuando el siguiente ensayo del loop queda fuera de la selección. La publicación se comprobó con el bundle local y un publicador simulado. [Subida y borrado](../server/__tests__/routes/files.test.js) · [Vista previa de loops](../client/src/__tests__/components/codegenRuntime/nativeTimelineNavigation.test.ts)
