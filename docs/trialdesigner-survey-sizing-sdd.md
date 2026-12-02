# SDD de tamaño y escala del Survey en Visual Designer

Estado propuesto para revisión. Base técnica `48d9afa`.

## 1. Objetivo y alcance

El autor puede ajustar el ancho y el alto del Survey directamente en el canvas y elegir el tamaño de su contenido desde **Design Survey → Theme Customization → Content Scale**. Una encuesta al lado de una imagen puede ocupar una columna estrecha. Una encuesta con varias preguntas puede ocupar una caja más baja con desplazamiento interno. En ambos casos, el autor elige por separado cuánto espacio ocupa el bloque y qué tan grande se ve el texto.

El diseño cubre `SurveyComponent` de DynamicPlugin en el canvas, el **Live Preview** del Survey Builder, **Run Demo**, la ejecución local y las publicaciones que incluyan la versión actualizada de DynamicPlugin. La redistribución de las preguntas dentro de la caja usa el layout de SurveyJS y admite las filas y columnas que ya estén definidas en el JSON. [Ancho en SurveyJS](https://surveyjs.io/form-library/documentation/api-reference/survey-data-model#widthMode) · [Preguntas en una fila](https://surveyjs.io/form-library/examples/arrange-multiple-questions-in-single-line/documentation)

## 2. Comportamiento actual

| Área | Comportamiento actual |
| --- | --- |
| Canvas | Los tiradores izquierdo y derecho guardan `min_width` en píxeles. La selección usa las dimensiones del DOM para dibujar la caja. [EditorHitBox](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/experimentalScene/EditorHitBox.tsx) |
| Survey Builder | **Theme Customization** expone colores. **Image/Video Display** ya ofrece ajustes de ancho, alto y encuadre para el elemento multimedia. [Tema](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/SurveyEditor/Builder/ThemeCustomization.tsx) · [Imagen y video](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/SurveyEditor/Builder/QuestionEditor/ImageSettings.tsx) |
| Vista del participante | El contenedor mide su altura según el contenido hasta `90cqh` y usa scroll vertical cuando rebasa ese límite. El ancho mínimo predeterminado del runtime es `min(100cqw, 800px)`. Los metadatos todavía declaran `min(100vw, 800px)`. [SurveyComponent](../server/dynamicplugin/response_components/SurveyComponent.ts) · [Metadatos](../server/components-metadata/survey-component.json) |
| Escena | El canvas y DynamicPlugin usan la misma escena lógica de `2560 × 1450`. Cada vista ajusta esa escena al espacio disponible con una escala proporcional. [Geometría compartida](../shared/dynamic-layout/scene.ts) · [Viewport del runtime](../server/dynamicplugin/layout/RuntimeViewport.ts) |

## 3. Flujo del autor

1. El autor agrega **Survey**, abre **Design Survey**, configura las preguntas y pulsa **Save Survey**. Un componente nuevo empieza con **Width** y **Height** en **Auto** y **Content Scale** al `100%`.
2. Selecciona el Survey en el canvas. Arrastra un lateral para ajustar el ancho, el borde superior o inferior para ajustar el alto, o una esquina para ajustar ambos. Al poner un alto explícito, la caja ocupa ese alto y muestra scroll interno si las preguntas requieren más espacio.
3. Puede introducir las mismas dimensiones con el teclado en el panel del Survey mediante **Width** y **Height**. Cada campo permite volver a **Auto** de forma independiente.
4. Abre **Design Survey → Theme Customization → Content Scale** y elige un porcentaje. El **Live Preview** actualiza el texto y los espacios mientras ajusta el valor. **Save Survey** aplica la escala al Survey del canvas. El control ofrece un valor visible, flechas del teclado y un botón **Reset** que vuelve a `100%`.
5. Pulsa **Run Demo** y responde el trial. El demo usa el último ancho, alto y porcentaje guardados para la pantalla seleccionada en la barra de previsualización.

Ejemplo. El autor coloca una imagen de la escena a la izquierda y ajusta el Survey de la derecha a `760 × 520 px` con **Content Scale** al `85%`. Puede aumentar la letra al `110%` y conservar esa caja. Si el texto ocupa más líneas, el participante recorre las preguntas con scroll hasta el botón **Complete**.

## 4. Reglas de tamaño e interacción

| Control | Valor inicial | Efecto al editar |
| --- | --- | --- |
| **Width** | **Auto**, con el ancho mínimo de la configuración existente o el predeterminado de `800 px` lógicos. | Caja de ancho explícito. Rango de `280` a `2560 px` lógicos. SurveyJS usa modo responsivo y distribuye su contenido dentro del ancho asignado. |
| **Height** | **Auto**, con altura natural hasta el `90%` del alto de la escena. | Caja de alto explícito. Rango de `160` a `1450 px` lógicos. Si el contenido supera el alto, el contenedor exterior ofrece scroll vertical. |
| **Content Scale** | `100%`. | Porcentaje entero de `80%` a `120%`. Ajusta la tipografía base y el espaciado del tema. Las dimensiones de la caja y las medidas explícitas de las imágenes siguen proviniendo de sus campos respectivos. |

- Los tiradores trabajan en unidades de la escena. Se calcula el cambio desde la caja medida antes del gesto. Para un lateral se ancla el borde opuesto y para una esquina se ancla la esquina opuesta. Se usa el snapping del canvas sobre el rectángulo resultante.
- Al soltar, el editor guarda los ejes que se ajustaron y el centro resultante en una sola operación de historial. El ajuste con teclado modifica el eje elegido alrededor del centro. Un gesto cancelado restaura la geometría inicial. **Undo** restaura las dimensiones y coordenadas del gesto anterior.
- En **Auto** la caja se vuelve a medir cuando cambia el contenido. La medición actualiza la selección y las guías. Los valores en píxeles del panel corresponden a la escena de diseño. Cambiar el preset de pantalla solo modifica cómo se presenta la escena.
- Los campos numéricos admiten valores enteros en el rango indicado. Una entrada inválida conserva el último valor válido y el campo indica el rango. **Auto** se selecciona explícitamente para borrar la dimensión fijada. El scroll debe funcionar con ratón, toque y teclado, con foco visible en los controles del Survey.
- Cuando una tabla o una imagen con ancho propio supera el espacio asignado, la caja explícita permite desplazarse horizontalmente hasta ese contenido. Las preguntas flexibles se adaptan con las reglas de SurveyJS. [Dimensiones de Image Picker](https://surveyjs.io/form-library/documentation/api-reference/image-picker-question-model#imageWidth) · [Tamaño de imágenes y video](https://surveyjs.io/form-library/examples/add-image-and-video-to-survey/documentation)

## 5. Contrato de configuración

Los tamaños se guardan por componente dentro de `columnMapping.response_components.value`. Se usan parámetros específicos para el Survey porque la geometría genérica `width` y `height` tiene otro contrato de unidades y se excluye del guardado del Survey. `contentScale` se guarda junto al tema en `survey_json` para que viaje con el contenido al copiar la encuesta. [Serialización del diseñador](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/useConfigFromComponents.ts)

| Campo | Formato guardado | Resolución |
| --- | --- | --- |
| `survey_width` | `{ "source": "typed", "value": 760 }` | Entero positivo en píxeles lógicos. Una ausencia o un valor inválido activan **Auto**. En **Auto** se utiliza `min_width` si existe y, en otro caso, el ancho mínimo predeterminado. |
| `survey_height` | `{ "source": "typed", "value": 520 }` | Entero positivo en píxeles lógicos. Una ausencia o un valor inválido activan **Auto** con el límite `90cqh`. |
| `survey_json.contentScale` | `85` | Entero de `80` a `120`. Un valor ausente o inválido equivale a `100`. **Reset** elimina la propiedad. |
| `survey_json.themeVariables` | Objeto de variables de tema | Las claves de colores y las personalizaciones existentes se conservan. Los valores derivados de **Content Scale** se calculan al renderizar. |

Las dimensiones positivas que llegan por código o por un valor resuelto de CSV se redondean y acotan al rango del eje. Una cadena numérica equivalente también se admite al resolver el valor. `null`, una cadena vacía, un valor no numérico y los valores no positivos activan **Auto**. En el Visual Designer, las ediciones nuevas se guardan con `source: "typed"`.

Ejemplo de un componente en `response_components.value`.

```json
{
  "type": "SurveyComponent",
  "component_id": "survey-1",
  "coordinates": { "x": 39, "y": 0 },
  "survey_width": { "source": "typed", "value": 760 },
  "survey_height": { "source": "typed", "value": 520 },
  "survey_json": {
    "source": "typed",
    "value": {
      "title": "About the image",
      "contentScale": 85,
      "themeVariables": { "--sjs-primary-backcolor": "#334155" },
      "elements": [
        { "type": "text", "name": "impression", "title": "What did you notice?" }
      ]
    }
  }
}
```

### Tamaño de la tipografía y el espaciado

La versión 2.x de SurveyJS usada en este proyecto consume `--sjs-font-size` y `--sjs-base-unit`. Si el porcentaje es `100`, se aplican solo las variables escritas en el tema como hasta ahora. Para otro porcentaje, se multiplica la fuente base por el porcentaje dividido entre 100 y se hace lo mismo con la unidad base de espaciado. Se usan `16px` y `8px` como bases cuando el tema carece de valores propios. Un tema que defina alguna de esas bases puede conservarla como longitud CSS dentro del cálculo. [Aplicación de temas](https://surveyjs.io/documentation/themes-and-custom-styles#apply-a-custom-theme) · [Dependencias del cliente](../client/package-lock.json) · [Estilos del runtime](../server/jspsych-bundle/index.css)

Con las bases predeterminadas, `85%` produce `13.6px` de fuente base y `6.8px` de unidad base. Las excepciones de tipografía que el tema haya definido para elementos concretos conservan su precedencia habitual. El renderer pasa el resultado a `applyTheme()` y conserva las bases y los colores originales en el JSON. Así, aplicar `85%`, luego `110%` y finalmente `100%` siempre vuelve a partir de las mismas bases.

## 6. Diseño técnico

| Punto del código | Responsabilidad |
| --- | --- |
| `EditorHitBox.tsx` y panel de parámetros | Habilitar los ocho tiradores para Survey. Convertir el gesto o la entrada numérica al cambio de `survey_width`, `survey_height` y coordenadas aplicables. Leer y actualizar los valores mediante la configuración del componente y reutilizar selección, historial y guardado del diseñador. |
| `ThemeCustomization.tsx` y `SurveyEditor/Preview.tsx` | Agregar **Content Scale** y usar el modelo de SurveyJS para previsualizar el resultado. Guardar el porcentaje desde **Save Survey** con el flujo de la encuesta. El Live Preview usa el ancho de su propio panel. |
| Módulo compartido bajo `shared/dynamic-layout/` | Resolver los tamaños opcionales, producir los estilos del contenedor y calcular las variables del tema. Recibe datos y dimensiones lógicas. Se puede probar sin montar un canvas ni un formulario. |
| `runtimePreviewForm.ts`, `runtimeCopy.tsx` y `RuntimeCopyNode.tsx` | Usar las reglas compartidas en la copia DOM del canvas. Aplicar los cambios de caja al elemento montado y volver a medir sus dimensiones lógicas para selección y guías. Reutilizar la instancia durante los cambios de tamaño de caja. |
| `SurveyComponent.ts` y `survey-component.json` | Declarar los dos parámetros opcionales, usar las mismas reglas de contenedor y tema, y alinear el valor predeterminado de `min_width` en los metadatos con el del runtime. |
| Generación del trial y **Run Demo** | Transportar los dos parámetros mediante las entradas existentes de `response_components`. Entregar el último guardado al generador antes de montar el iframe. |

### Contenedor y modelo

La caja exterior conserva el posicionamiento por el centro del componente y recibe `width` y `height` cuando son explícitos. El host interior ocupa el ancho disponible, con `min-width: 0` para un ancho explícito. En ese modo, el valor histórico de `min_width` queda disponible para cuando el autor vuelva a **Auto**. Para una caja explícita se asigna el scroll al contenedor exterior y se usa `box-sizing: border-box`. En altura **Auto** el contenedor conserva la medición natural y el límite de escena.

El canvas y DynamicPlugin usan el mismo modelo de tamaño antes de aplicar la escala proporcional de la escena. Por ejemplo, una caja de `760 × 520` ocupa `380 × 260 px` visibles si la escena completa se muestra a `0.5`. La escala del contenido se aplica en el tema de SurveyJS, donde el navegador vuelve a calcular el layout del texto.

Antes de crear el modelo se leen `contentScale` y `themeVariables` como propiedades de ExpBuilder. El modo inicial del `Model` es responsivo cuando hay ancho explícito. En **Auto**, se usa el modo descrito por el JSON o el predeterminado de SurveyJS. `survey_function`, si se definió, se ejecuta sobre ese modelo y puede ajustar su layout. Luego se aplica el tema de ExpBuilder con el orden de ejecución actual. Los panels, las páginas y las dimensiones propias de las preguntas salen del JSON original. [Modelo de SurveyJS](https://surveyjs.io/form-library/documentation/api-reference/survey-data-model) · [Renderizado en el runtime](../server/dynamicplugin/response_components/SurveyComponent.ts)

Un cambio de viewport durante el trial actualiza el ajuste de la escena existente. La página del Survey, el scroll, el foco y las respuestas en curso pertenecen a la misma instancia del formulario. El callback de finalización se ejecuta una vez y conserva el formato vigente de respuesta y tiempo de reacción.

### Guardado y ejecución

Las ediciones del canvas y del inspector pasan por el mismo guardado del trial. El arrastre publica su resultado al soltar. **Run Demo** espera el último guardado en curso y genera el trial con ese resultado. Si el guardado falla, la interfaz conserva la edición, muestra el error y permite reintentar desde el canvas. Cambiar el preset, medir un nodo o desplazar el survey son operaciones de presentación.

El ciclo de carga, guardado, copia y reapertura utiliza los campos del componente y el JSON de la encuesta. El generador desenvuelve las entradas de configuración con la lógica actual y coloca los valores dentro del componente en el HTML del trial. La vista de participante resuelve los tamaños después de que se hayan aplicado los parámetros del trial. [Generador de componentes](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialCode/services/processDynamicComponents.ts) · [Código de Run Demo](../client/src/pages/ExperimentBuilder/components/experiment-preview/selectedPreviewPersistence.ts)

## 7. Compatibilidad y publicación

- Los trials anteriores y las importaciones ZIP que solo traigan `min_width` recuperan su ancho a través de **Auto**. Se respeta el valor CSS guardado, incluidas las unidades históricas. Volver a **Auto** después de ajustar el ancho restaura esa resolución de `min_width`. La compatibilidad se resuelve durante la lectura del componente y el renderizado.
- Los surveys con `widthMode`, `width`, páginas, paneles, reglas de visibilidad, temas o archivos previos conservan esos datos en la configuración. Un ancho explícito del componente establece el modo inicial responsivo para esa presentación. Volver a **Auto** recupera el modo guardado. La prueba de regresión de imágenes faltantes verifica que el Survey se pueda completar y que las opciones válidas de un **Image Picker** obligatorio sigan participando en la validación. [Pruebas de imágenes](../client/runtime-e2e/scenarios/survey-media-runtime.spec.ts)
- Una publicación utiliza el paquete versionado de DynamicPlugin desde el CDN. Validar el HTML público con el JavaScript y la hoja de estilos que llevará la publicación. Para distribuir la función, el paquete actualizado debe estar disponible en el CDN con la versión que inserta el servidor. Un experimento publicado con anterioridad incorpora los ajustes cuando se vuelve a publicar con esa versión. [Construcción de la publicación](../server/routes/experiments/publish.js) · [Hojas de estilo de plugins públicos](../server/utils/plugin-scripts.js)

## 8. Criterios de aceptación y pruebas

| Criterio | Resultado observable | Verificación propuesta |
| --- | --- | --- |
| AC-01 · Survey nuevo y anterior | Un Survey nuevo abre en **Auto** y `100%`. Un Survey previo con `min_width: "620px"` mantiene ese mínimo al abrirlo y ejecutarlo. | Prueba de lectura y renderizado en el cliente y el runtime. |
| AC-02 · Tiradores | Los laterales ajustan ancho, los tiradores arriba y abajo ajustan alto y las esquinas ajustan los dos. El gesto conserva el ancla opuesta dentro de la tolerancia del snapping. | Playwright del diseñador. Verificar geometría y configuración guardada. |
| AC-03 · Inspector y accesibilidad | El autor ajusta ambos ejes por teclado y puede volver a **Auto** por separado. Los valores inválidos muestran un mensaje y conservan el último ajuste válido. | Pruebas de UI con teclado y casos de entrada inválida. |
| AC-04 · Escala del contenido | A `85%` se reducen la fuente y el espaciado base. A `110%` crecen. **Reset** restaura el tema inicial. Un segundo Survey en el mismo trial conserva su propia escala. | Prueba del cálculo, estilos computados en Chromium y prueba con dos componentes. |
| AC-05 · Redistribución y scroll | El ancho explícito llega al formulario. Un survey largo permite avanzar, volver y completar usando scroll. Un alto explícito mayor que el contenido conserva la altura elegida. | Medir DOM y probar navegación en un survey paginado, incluyendo teclado y táctil. |
| AC-06 · Persistencia | Guardar, reabrir, copiar y pegar recuperan los valores. **Undo** revierte un gesto completo. Pulsar **Run Demo** inmediatamente después de ajustar el Survey ejecuta la última edición guardada. | Playwright del diseñador y comprobación del preview seleccionado. |
| AC-07 · Paridad | Con la misma configuración, el canvas y el trial muestran una caja equivalente al normalizar por la escala de la escena. El resultado es equivalente en los distintos presets y la ejecución en un host angosto. | Comparar dimensiones lógicas, estilo base y flujo de respuestas en viewport normal y angosto. |
| AC-08 · Estado del participante | Al cambiar el viewport en la segunda página se conservan la página, los valores ingresados y el foco. **Complete** guarda una única respuesta, con o sin una imagen faltante recuperable. | Extender la prueba de estado del runtime y ejecutar la regresión de imágenes. |
| AC-09 · Artefacto público | El HTML generado incluye la versión prevista del plugin. La caja, la escala, el scroll y el envío funcionan con los recursos del artefacto público. | Ejecutar el artefacto con el servidor de publicación de pruebas y verificar los recursos al preparar la distribución. |

Las pruebas unitarias deben cubrir límites de ambos ejes, valores históricos, escala `100%`, escalas sucesivas y aislamiento de temas. Las pruebas del diseñador se agregan al conjunto `client/e2e`. Las de ejecución usan `ScenarioAuthor`, el compilador real y el registro de escenarios de `client/runtime-e2e`. [Pruebas de ejecución de ExpBuilder](../client/runtime-e2e/README.md)

## 9. Secuencia de implementación

1. Definir los parámetros y las reglas compartidas de tamaño y tema. Cubrir valores predeterminados, datos históricos y conversiones con pruebas unitarias.
2. Aplicar las reglas en el Survey de DynamicPlugin, la copia DOM y el **Live Preview**. Verificar dimensiones, scroll y envío antes de conectar los tiradores.
3. Implementar los tiradores, los campos **Width** y **Height**, y **Content Scale**. Verificar historial, guardado y apertura inmediata de **Run Demo**.
4. Validar el artefacto local y el artefacto público de pruebas. Actualizar la guía de **Survey Component** con el flujo y preparar una versión de DynamicPlugin que incluya los parámetros.
