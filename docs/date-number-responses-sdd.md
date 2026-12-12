# SDD de respuestas de fecha y número en SurveyJS y GrapesJS

**Estado** · Puntos 1 a 4 implementados en `bug-fix`. Verificación local y publicación simulada del punto 5 completadas. La entrega pública depende de DynamicPlugin `1.3.0` en el CDN.

## Objetivo y alcance

Permitir que el autor agregue **Date (calendar)** y **Number**, y que cada valor introducido aparezca en los resultados con un nombre identificable. El alcance incluye las preguntas nativas de SurveyJS y todos los puntos de entrada de GrapesJS en ExpBuilder.

| Dónde se agrega | Dónde queda la respuesta |
| --- | --- |
| Pregunta nativa de SurveyJS | En los datos de la encuesta, con el nombre de la pregunta. |
| Bloque de GrapesJS dentro de **Custom HTML** de Survey | En los datos de la misma encuesta, con el nombre del campo. |
| Bloque en un componente HTML o en otro campo HTML del ensayo | En los resultados del ensayo, siguiendo el mecanismo de captura de esa pantalla. |
| Bloque en **Design Button** | En los resultados del ensayo. El campo se coloca junto al botón. La elección del botón conserva su valor habitual. |

Verificar las cuatro entradas del mapeador de parámetros, incluidas la configuración de plugins, la pestaña general de ensayos dinámicos, el inspector de componentes y WebGazer. El inventario también incluye atributos HTML que aparecen solo durante una fase, listas de páginas o etiquetas y parámetros que el plugin usa internamente. [Modales del mapeador](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/ParameterMapper/index.tsx#L209) · [Custom HTML de Survey](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/SurveyEditor/Builder/QuestionEditor/HtmlSettings.tsx#L102)

## Evidencia de partida

- SurveyJS admite ambos controles mediante `type: "text"` e `inputType: "date"` o `"number"`. En Chromium, una encuesta real con las versiones del proyecto guardó la fecha `"2024-02-29"` y el número `3.5`. Un campo pegado dentro de una pregunta HTML se mostró en pantalla y quedó fuera de esa misma respuesta. [API de SurveyJS](https://surveyjs.io/form-library/documentation/api-reference/text-entry-question-model#inputType) · [Modelo y guardado actuales](../server/dynamicplugin/response_components/SurveyComponent.ts#L158)
- GrapesJS 0.22.16 conservó `type`, `name`, `min`, `max`, `step` y `required` al exportar y reabrir los dos campos. El editor de botones conserva únicamente los elementos `<button>` en su guardado actual. El estándar HTML exige que los controles interactivos estén fuera del botón. [Bloques de GrapesJS](https://grapesjs.com/docs/modules/Blocks) · [Guardado de plantillas](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/ParameterMapper/useAutoSaveHandlers.ts#L47) · [Elemento button](https://html.spec.whatwg.org/multipage/form-elements.html#the-button-element)
- El componente de respuesta independiente ya dibuja fecha y número. En Chromium, ambos devolvieron `[]` con un valor introducido porque la recogida recorre los huecos de cloze, aunque el componente dibuja un campo cuando hay cero huecos. [Creación del campo](../server/dynamicplugin/response_components/InputResponseComponent.ts#L255) · [Recogida de respuestas](../server/dynamicplugin/response_components/InputResponseComponent.ts#L309)

## 1. Definir los valores y reparar la captura independiente

| Campo | Valor nuevo | Validación |
| --- | --- | --- |
| **Date (calendar)** | Fecha de calendario como cadena `YYYY-MM-DD`. El navegador puede mostrarla en el formato de su idioma. | Día real y límites inclusivos opcionales. |
| **Number** | Número finito en JSON. Admite enteros, negativos, decimales y cero. | Límites inclusivos opcionales. |
| Campo visible y opcional sin respuesta | `null` en los nuevos contratos de captura. | La omisión es válida. Un valor introducido fuera de los límites produce un error. |

No convertir la fecha a una hora ni a un timestamp. Distinguir cero de un valor vacío. Validar la configuración antes de guardarla y volver a comprobar el valor efectivo al ejecutar. Cuando el valor se introduce mediante la interfaz, identificar la entrada inválida y enfocar el primer campo que requiera corrección. Dar a cada control una etiqueta visible y accesible, también al navegar con teclado o lector de pantalla. [Fecha nativa](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/date) · [Validación de controles HTML](https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Constraint_validation)

En esta entrega, ofrecer mínimo, máximo y obligatoriedad. Dejar `step` fuera de los nuevos ajustes visuales y configurar los bloques numéricos para admitir decimales. Conservar los pasos ya escritos en HTML o JSON y aplicar la regla del editor que los define. Las versiones de SurveyJS probadas interpretan el incremento desde cero. HTML lo interpreta desde el mínimo cuando existe. Con mínimo 1 y paso 2, SurveyJS acepta 2 y HTML acepta 1 y 3. [Regla de step en HTML](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/step) · [Entrada numérica de SurveyJS](https://surveyjs.io/form-library/examples/numeric-entry-question/documentation)

En `InputResponseComponent`, recoger los campos que se renderizaron y usar las soluciones de cloze únicamente para su comprobación. Integrar la validez nativa y la política existente de respuestas requeridas. Mantener su contrato `string[] | null`, incluidos cloze, texto, otros tipos de entrada y el tiempo de respuesta. Para el número independiente, el contenido de la cadena sigue siendo el valor del control. Mantener la validación y la indicación de errores en el mismo flujo que usa el botón o la respuesta que completa el ensayo. [Ciclo de respuestas de DynamicPlugin](../server/dynamicplugin/index.ts#L1389)

El inspector ofrece **Field Label**, **Minimum**, **Maximum** y **Required** para Fecha y Número. **Required** usa el ajuste existente `allow_blanks`. En un avance iniciado por el participante, los campos de fecha y número validan sus límites incluso cuando se permite dejarlos vacíos. El vencimiento de un ensayo conserva su comportamiento. Si se rechaza un avance, el control que lo inició permite reintentar después de corregir la entrada. Una respuesta válida se guarda como arreglo de cadenas en el componente independiente. [Ajustes del inspector](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/ParameterMapper/components/InputResponseSettings.tsx) · [Prueba de ejecución](../client/runtime-e2e/scenarios/input-response-runtime.spec.ts)

## 2. Incorporar las preguntas nativas de SurveyJS

Añadir **Date (calendar)** y **Number** al selector del Builder como variantes de **Text Input**. Guardarlas como preguntas SurveyJS estándar con `inputType`, `name`, `title`, `isRequired`, `min` y `max` según corresponda. Usar etiquetas en inglés en la interfaz del Builder. Al reabrir una encuesta previa con esas propiedades, mostrar el tipo real y sus límites. Al cambiar de tipo en el editor, quitar los límites incompatibles con el nuevo tipo y preservar las demás propiedades de la pregunta.

Guardar y mostrar esos datos a través del flujo actual de Survey, en el componente dinámico y el plugin Survey independiente. Mantener títulos localizados, validadores, condiciones, `valueName`, modificaciones de `survey_function`, páginas y paneles ya definidos. Usar el modelo de SurveyJS para recoger y validar los valores nativos. [Selector de preguntas](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/SurveyEditor/Builder/QuestionEditor/questionTypes.ts) · [Vista previa de Survey](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/SurveyEditor/Preview.tsx#L143) · [Plugin Survey independiente](../server/metadata/plugin-survey.json)

En Chromium se crearon y reabrieron las preguntas en el editor, se comprobaron sus límites en la vista previa y se validaron ambos modos de ejecución en un experimento generado. El guardado conservó `"2024-02-29"` como fecha, `3.5` y `0` como números y `null` para una respuesta opcional vacía. [Prueba del editor](../client/e2e/tests/survey-designer.spec.ts) · [Prueba de ejecución](../client/runtime-e2e/scenarios/survey-date-number-runtime.spec.ts)

## 3. Añadir los bloques de GrapesJS y conservarlos al guardar

Registrar los dos bloques en el editor HTML y en **Design Button** a partir de una sola definición de campos. Cada bloque exporta un `<label>` asociado a un `<input>` nativo mediante un ID distinto. Los ajustes editan etiqueta, nombre de respuesta, obligatoriedad y límites. Reservar `data-expbuilder-response="1"` en el `<input>` para identificar los campos cuya captura administra ExpBuilder. Reutilizar los atributos HTML para el resto de la configuración. Reconocer esa misma definición al importar código en el editor, al reabrir un guardado y al validar la aplicación en la instancia temporal de GrapesJS.

Al pegar un `<input>` común, conservarlo como HTML. El autor puede convertirlo en un campo de respuesta desde sus ajustes o añadir explícitamente la marca en el código. Validar los campos marcados en el HTML efectivo de Typed Value, CSV y reemplazos declarativos. Rechazar nombres vacíos, claves reservadas, límites incompatibles y nombres duplicados dentro del ámbito de captura. Mostrar dónde está el campo erróneo o la colisión. El ID del DOM sirve para la etiqueta y el nombre sirve para los datos. Duplicar un bloque debe asignar un ID y un nombre disponibles y respetar la relación entre el control y su etiqueta.

Los campos nuevos usan HTML y CSS declarativos con el formato de fragmentos vigente. Aplican las mismas reglas existentes de contenido activo, aislamiento CSS, guardado manual, autoguardado y Undo/Redo. Mantener las cadenas, arreglos y definiciones de Survey del proyecto en su forma actual. En un arreglo, un campo pertenece al fragmento o página que se edita. Los nombres de la biblioteca de imágenes y las expresiones de Survey conservan su comportamiento. [Formato de fragmentos](html-builder-code-editing-sdd.md) · [Ajustes de componentes de GrapesJS](https://grapesjs.com/docs/modules/Traits.html)

En **Design Button**, persistir el diseño mixto versionado como fuente editable en la configuración del ensayo. Generar `button_html` con los botones y extraer los campos como elementos hermanos del grupo. El orden de las opciones, sus valores y la respuesta habitual del plugin se conservan. Para una plantilla existente sin campos de respuesta, mantener el formato anterior y la interpretación del código de autor. Al reabrir un diseño mixto, recuperar el diseño completo, incluidos los campos fuera de los botones. [Guardado actual de botones](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/ParameterMapper/useAutoSaveHandlers.ts#L47)

Ambos editores comparten los bloques, ajustes y la edición de código. **Design Button** guarda el diseño editable y extrae un fragmento de campos separado de las plantillas de las opciones. La incorporación del fragmento a la pantalla del participante y la captura de sus respuestas se realizan en el punto 4. [Pruebas del editor](../client/e2e/tests/grapes-response-fields.spec.ts)

## 4. Integrar la captura de los bloques según la pantalla

Crear una lógica compartida de lectura, validación, estado y limpieza para los campos marcados. Integrarla con el flujo que ya guarda el resultado de cada ensayo. Conectar únicamente el DOM del ensayo, el componente o la pregunta activa, incluido el Shadow DOM de `HtmlComponent`. Mantener el estado por instancia y restaurarlo ante redibujados. Liberar observadores y listeners al finalizar o destruir la instancia. Un ensayo nuevo, una nueva vuelta del loop o una sesión distinta empiezan con su propio estado.

| Pantalla | Integración |
| --- | --- |
| **Custom HTML** de Survey | Enlazar el campo al modelo de la encuesta cuando se renderiza la pregunta. Actualizar el valor mediante `setValue` para que esté disponible en expresiones y condiciones. Validar al avanzar, incluso en modo de una pregunta por página, y antes de completar. Usar el flujo de `SurveyComponent` para el ensayo dinámico y componer `survey_function` en el plugin Survey independiente. |
| Campo `html` de `survey-html-form` | Reutilizar el formulario y su validación. Conservar la opción que elige entre respuesta como objeto o arreglo. Normalizar al tipo nuevo únicamente los valores de campos marcados e incluirlos en las entradas correspondientes de `response`. Los campos de formulario previos siguen usando sus tipos actuales. |
| HTML del ensayo dinámico y plugins con avance explícito | Montar los campos en el fragmento visible y recogerlos junto a la respuesta que confirma el avance. Validar antes de registrar el botón o la acción que finaliza el ensayo. Añadir `html_responses` al resultado, con los valores por nombre, antes del código de ramificación y del guardado. |
| **Design Button** | Montar los campos junto al grupo de botones. La validación ocurre antes de registrar la elección. Guardar la elección en `response` y los campos en `html_responses`. |
| Plugins que finalizan por teclado, tiempo o que no renderizan el campo como DOM interactivo | Mostrar en el Builder que la respuesta se recoge después de la acción propia del plugin. Ofrecer los campos pendientes en una pantalla de respuesta tras el final del plugin y antes de avanzar al siguiente ensayo. El capturador conserva los valores válidos que el participante ya introdujo, si los hubo. El formulario posterior incluye solo las preguntas que correspondan a la ruta ejecutada o que estén asociadas explícitamente al ensayo cuando el parámetro no se renderiza. |

Para la pantalla posterior, devolver una promesa desde el `on_finish` generado y continuar con el código de autor, las ramas y la persistencia después de completar la captura. Una prueba aislada en Chromium con jsPsych 8.3.0 y con la copia pública 8.2.2 confirmó que un valor agregado de forma asíncrona en `on_finish` aparece en `on_data_update` antes de iniciar el siguiente ensayo. La prueba conservó la respuesta original y su RT. Confirmar ese orden con los artefactos generados y cerrar la pantalla posterior antes de continuar. Mantener las duraciones del plugin y registrar por separado cualquier tiempo de captura adicional. Cuando un campo requiera una pantalla posterior, la vista previa y **Run Demo** deben mostrarla. [Eventos de jsPsych](https://www.jspsych.org/v8/overview/events/#on_finish-trial) · [Generador de cierre](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialCode/TrialCodeGenerators/onFinishGenerator.ts) · [Formulario HTML de jsPsych](https://www.jspsych.org/v8/plugins/survey-html-form/)

En Survey, los nombres se comparan también con los nombres de pregunta y sus `valueName`. Una traducción del mismo campo comparte identidad y tipo y usa los atributos de la variante activa. Los campos pertenecientes a elementos que la encuesta oculta siguen la política de limpieza de Survey. En paneles que se repiten, las respuestas deben conservar el ámbito de la fila o instancia en el resultado. Validar páginas anteriores con sus datos guardados y llevar al participante a la página si hay una respuesta requerida pendiente. [Eventos del modelo de SurveyJS](https://surveyjs.io/form-library/documentation/api-reference/survey-data-model#onCurrentPageChanging)

El inventario de implementación debe registrar **cada parámetro que abre un editor GrapesJS** y su ruta de captura, incluida la pantalla posterior cuando corresponda. Cubrir el estímulo, prompts, mensajes condicionales, arreglos de páginas o etiquetas, cloze y las plantillas. Resolver el fragmento efectivo antes de materializar los campos. Omitir del resultado los campos que no se activaron en la ruta ejecutada. Guardar el resultado una sola vez en las rutas local y pública y mantener el contrato existente cuando un ensayo carece de campos marcados.

### Inventario de parámetros HTML

Los nombres de la tabla corresponden a los archivos de metadatos, sin el prefijo `plugin-`. En campos de una pantalla condicional, el capturador registra los controles cuando aparecen. **Collect if not displayed** asocia explícitamente un campo al ensayo para recogerlo al final aunque el plugin no llegue a mostrarlo. [Metadatos de plugins](../server/metadata) · [Metadatos de componentes](../server/components-metadata)

| Editor o plugin | Parámetros | Captura |
| --- | --- | --- |
| `survey`, `SurveyComponent` | `survey_json` → **Custom HTML** | El modelo de Survey conserva las respuestas por pregunta y fila. |
| `survey-html-form` | `html`, `preamble` | Los campos del formulario se normalizan en `response`. Los del preámbulo se recogen en `html_responses`. |
| `html-button-response` | `stimulus`, `prompt`, `button_html` | La elección valida los campos visibles. **Design Button** monta los campos como hermanos del grupo de botones. |
| `audio-button-response`, `canvas-button-response`, `image-button-response`, `video-button-response` | `prompt`, `button_html` | Elección validada con el mismo mecanismo de **Design Button**. |
| `html-slider-response` | `stimulus`, `prompt`, `labels` | Confirmación del deslizador. Cada etiqueta conserva su fragmento. |
| `audio-slider-response`, `canvas-slider-response`, `video-slider-response` | `prompt`, `labels` | Confirmación del deslizador. |
| `image-slider-response` | `prompt` | Confirmación del deslizador. |
| `instructions` | `pages` | Validación al avanzar por botón y recuperación de lo escrito al volver. Las respuestas pendientes al terminar por teclado se piden en la pantalla posterior. |
| `cloze` | `text` | Confirmación del formulario cloze. Sus huecos se guardan en `response` y los campos marcados en `html_responses`. |
| `html-keyboard-response` | `stimulus`, `prompt` | Pantalla posterior tras la tecla o el vencimiento cuando queden campos pendientes. |
| `audio-keyboard-response`, `canvas-keyboard-response`, `image-keyboard-response`, `video-keyboard-response`, `custom-image-keyboard-response`, `multi-image-keyboard-response`, `animation` | `prompt` | Pantalla posterior tras la acción nativa si quedan campos pendientes. |
| `categorize-animation`, `categorize-image` | `text_answer`, `correct_text`, `incorrect_text`, `prompt` | Captura en la pantalla de feedback que se mostró y confirmación posterior si corresponde. |
| `categorize-html` | `stimulus`, `text_answer`, `correct_text`, `incorrect_text`, `prompt`, `timeout_message` | Captura en el estímulo, el feedback o el mensaje que apareció. |
| `iat-html` | `stimulus`, `html_when_wrong`, `bottom_instructions` | Captura en el estímulo, las instrucciones o el feedback mostrado. |
| `iat-image` | `html_when_wrong`, `bottom_instructions` | Captura en las instrucciones o el feedback mostrado. |
| `same-different-html` | `stimuli`, `prompt` | Captura por fragmento visible y pantalla posterior al terminar si corresponde. |
| `same-different-image`, `serial-reaction-time`, `serial-reaction-time-mouse` | `prompt` | Pantalla posterior tras la acción nativa si quedan campos pendientes. |
| `free-sort` | `prompt`, `counter_text_unfinished`, `counter_text_finished` | Confirmación del ordenamiento con los campos que llegaron a mostrarse. |
| `sketchpad` | `prompt`, `countdown_timer_html` | Confirmación o pantalla posterior al vencer el temporizador. |
| `html-audio-response`, `html-video-response` | `stimulus` | Confirmación en el botón de grabación o pantalla posterior si termina de forma automática. |
| `maxdiff`, `survey-likert`, `survey-multi-choice`, `survey-multi-select`, `survey-text` | `preamble` | El formulario del plugin conserva su respuesta habitual y los controles marcados se guardan en `html_responses`. |
| `browser-check` | `window_resize_message` | Solo se recoge si apareció el mensaje o si el autor asoció explícitamente el campo. |
| `preload` | `message`, `error_message` | Solo se recoge en el mensaje que apareció. |
| `fullscreen` | `message` | Confirmación en el botón del plugin. |
| `initialize-camera`, `initialize-microphone` | `device_select_message` | Captura del mensaje de selección y pantalla posterior si quedan campos pendientes. |
| `mirror-camera`, `resize` | `prompt` | Captura del mensaje activo y pantalla posterior si corresponde. |
| `virtual-chinrest` | `adjustment_prompt`, `adjustment_button_prompt`, `blindspot_prompt`, `blindspot_measurements_prompt`, `viewing_distance_report`, `redo_measurement_button_label`, `blindspot_done_prompt` | Captura por fase. Los campos interpolados por el plugin dentro de un botón se colocan junto a él mientras está visible. |
| WebGazer | `webgazer-init-camera.instructions` y los estímulos HTML de las pantallas de instrucciones | Validación de la fase efectiva y captura antes de continuar a la fase siguiente. |
| `HtmlComponent` | `stimulus` | Controles del Shadow DOM. Validación en el avance explícito y pantalla posterior tras teclado o tiempo. |
| `InputResponseComponent` | `text` | Este componente usa el texto para definir los huecos. Los controles marcados se muestran después, además de la respuesta original de cloze. |
| `SketchpadComponent` | `prompt` | Validación del prompt visible. Cuando el componente no renderiza la posición elegida, los campos se muestran después. |

La pantalla posterior añade `html_response_rt` cuando el participante necesita completarla. En un plugin independiente, el `on_finish` generado espera esa pantalla antes del código de autor y de las ramas. DynamicPlugin registra primero su RT y cierra su escena, y después espera la pantalla antes de devolver los datos a jsPsych. [Capturador compartido](../server/runtime/htmlResponseCapture.js) · [Integración con Survey](../server/runtime/surveyHtmlResponses.js) · [Pruebas de ejecución](../client/runtime-e2e/scenarios/html-field-responses-runtime.spec.ts)

## 5. Verificar edición, datos y publicación

| Criterio | Verificación |
| --- | --- |
| AC-01 | Crear Fecha y Número en Survey, guardar, reabrir y responder en el plugin independiente y el componente dinámico. Inspeccionar el JSON final y los tipos de los valores. |
| AC-02 | Insertar ambos bloques desde el editor HTML y **Design Button**, y desde **Custom HTML** de Survey. Reabrir después de guardar, editar atributos, probar pegado de código y verificar Undo/Redo. Las opciones de botón existentes conservan su valor. |
| AC-03 | Validar fecha bisiesta, límites, signo, decimal, cero, ausencia opcional y valor inválido. Comparar dos zonas horarias para una misma fecha. Una fecha o un número requerido impide confirmar mientras el campo esté vacío. |
| AC-04 | Responder dentro de **Custom HTML**, volver a la página y conservar lo escrito. Usar ese valor en una expresión y en una condición. Verificar traducciones, nombres en colisión, campos ocultos y dos filas de un panel repetido. |
| AC-05 | Verificar los puntos de entrada de GrapesJS contra el inventario del mapeador. Ejecutar ejemplos de formulario HTML, prompt, ensayo con teclado o tiempo, mensaje condicional, arreglo de HTML, cloze y plantilla de botones. Comprobar la pantalla posterior y que el dato nativo del plugin conserva su valor y su RT. |
| AC-06 | Dos ensayos y dos iteraciones con CSV o reemplazos declarativos deben recoger solo los campos activos en cada ejecución. Comprobar que el valor está disponible en el código de cierre antes de evaluar la rama. |
| AC-07 | Comparar el lienzo, la vista previa, **Run Demo**, la ejecución local y la publicación simulada. Confirmar etiquetas, foco, teclado, calendario a dos anchos de pantalla y una sesión completada con los valores correctos en exportación y persistencia. |
| AC-08 | Comprobar que el HTML sin marca, los experimentos previos, los resultados de cloze y los botones existentes conservan sus contratos. Abrir el editor o probar un campo en vista previa conserva los resultados persistidos. |

Ejecutar las suites dirigidas del Builder, DynamicPlugin y generación de ensayos. Añadir los escenarios al registro del runtime y verificar **Builder contracts**. La prueba pública usa la publicación simulada con el bundle construido desde el cambio. Al entregar la función a participantes, el HTML público debe cargar la versión de DynamicPlugin que incluye el capturador. [Selección del bundle público](../server/routes/experiments/publish.js#L23) · [Publicación simulada](../client/runtime-e2e/support/publicScenarioRuntime.ts)

### Resultados de verificación del 12 de diciembre de 2026

| Criterios | Evidencia en Chromium |
| --- | --- |
| AC-01, AC-03 | Creación y reapertura en el Builder, validación y persistencia en los dos runtimes de Survey. La fecha bisiesta conserva el día en Pacific/Kiritimati y America/Los_Angeles. Los casos incluyen números negativos, decimales, cero y omisión opcional. [Editor](../client/e2e/tests/survey-designer.spec.ts) · [Runtime nativo](../client/runtime-e2e/scenarios/survey-date-number-runtime.spec.ts) · [Captura independiente](../client/runtime-e2e/scenarios/input-response-runtime.spec.ts) |
| AC-02 | Bloques añadidos desde las tres entradas. Los casos comprueban atributos, pegado, duplicación, nombres, edición y reapertura, Undo/Redo y la elección original del botón. [Editor HTML y botones](../client/e2e/tests/grapes-response-fields.spec.ts) · [Custom HTML](../client/runtime-e2e/scenarios/html-fields-acceptance.spec.ts) |
| AC-04 | Avance y retorno entre páginas, expresiones, condición de visibilidad, límites de la variante activa y dos filas repetidas. La generación y la vista previa identifican una colisión con `name`, `valueName` u otro campo HTML. [Integración Survey](../client/runtime-e2e/scenarios/html-field-responses-runtime.spec.ts) · [Resolución de colisiones](../client/src/__tests__/utils/htmlBuilderFragment.test.ts) |
| AC-05, AC-06 | Casos representativos del inventario ejecutados en artefactos generados. Incluyen HTML con Shadow DOM, formulario, prompt, arreglos, cloze, botones, teclado y temporizador. CSV y reemplazos declaran los campos activos en dos iteraciones. La captura posterior conserva la respuesta del plugin y el RT y entrega los valores antes del cierre y la rama. [Escenarios de captura](../client/runtime-e2e/scenarios/html-field-responses-runtime.spec.ts) · [Escenarios de rutas](../client/runtime-e2e/scenarios/html-field-routing-runtime.spec.ts) |
| AC-07, AC-08 | Capturas del lienzo, vista previa, Demo y artefacto local a 1440 y 900 px. Las pruebas verifican controles nativos, etiquetas, foco, teclado y límites. Demo conserva intacta la lista de sesiones. La ejecución local persiste una fila con la respuesta correcta y la exporta en CSV. El artefacto público simulado emite un solo evento de respuesta y completa la sesión. Se conservan los formatos previos de los formularios, cloze y botones. [Flujo de aceptación](../client/runtime-e2e/scenarios/html-fields-acceptance.spec.ts) · [Contratos existentes](../client/runtime-e2e/scenarios/html-field-responses-runtime.spec.ts) |

Pasaron 5 pruebas del editor, 12 escenarios de ejecución dirigidos, 141 pruebas unitarias de Builder y 28 comprobaciones del contrato del CDN. El registro declara 72 escenarios. También pasaron el build de producción del cliente y la compilación de DynamicPlugin. **Public session persistence** pasó en `25ab30d`. Los cambios de este punto se verificaron localmente. [Public session persistence](https://github.com/adndvlp/expbuilder/actions/runs/48946723837) · [Builder contracts](https://github.com/adndvlp/expbuilder/actions/runs/48946723769)

El HTML de publicación solicita DynamicPlugin `1.3.0`. La simulación cargó jsPsych `8.2.2` y el IIFE compilado, cuyo SHA-256 coincide con el contenido del tarball preparado con `npm pack` (`b80b5469bd385754735c044a72a534d3da2af89c36f95916869212d6fb6bd433`). En la verificación, npm ofrecía `1.2.0` como `latest` y unpkg devolvía 404 para el IIFE de `1.3.0`. Para entregar a participantes queda pendiente que el artefacto esté disponible en esa URL. [Registro npm](https://registry.npmjs.org/jspsych-expbuilder-plugin-dynamic) · [URL solicitada](https://unpkg.com/jspsych-expbuilder-plugin-dynamic@1.3.0/dist/index.iife.js)

La prueba de imágenes del lienzo pasó en cuatro ejecuciones recientes. La falla intermitente observada al reabrir el editor y cambiar su ancho también se reprodujo en `3d818d5`, anterior a la integración de captura. Su causa sigue pendiente. Los casos visuales se ejecutaron en Chromium. [Prueba de imágenes](../client/runtime-e2e/scenarios/html-code-runtime.spec.ts)
