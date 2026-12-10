# SDD — Corrección del tamaño y redimensionamiento de SurveyComponent

**Proyecto:** ExpBuilder 2.6.1  
**Estado:** especificación implementativa; pendiente de implementación y auditoría por fase.  
**Base:** snapshot `expbuilder-2.6.1(1).zip`, recibido el 6 de diciembre de 2026.  
**Destino:** sustituye `docs/trialdesigner-survey-sizing-sdd.md`.  
**Alcance:** Visual Designer, Survey Builder (Live Preview), Run Demo, ejecución local y publicación.

## 1. Protocolo de trabajo obligatorio

Este SDD es un plan secuencial, no una orden de implementar todo de una vez. Codex implementará **únicamente la fase autorizada por el usuario**. La primera autorización deberá ser F1. Al terminar una fase, detenerse; no iniciar otra ni realizar refactorizaciones ajenas. Codex generará un ZIP (snapshot) completo del proyecto al finalizar cada fase y cada ciclo de corrección, sin dependencias, cachés ni artefactos pesados. El usuario únicamente compartirá ese ZIP con ChatGPT para la auditoría. ChatGPT comparará el nuevo snapshot contra la última base aceptada, revisará el código, los tests, las evidencias y el cumplimiento del SDD, y emitirá un dictamen. Solo el usuario autoriza avanzar después de aprobar la auditoría.

Cada fase termina con estos entregables:

- Lista de archivos modificados y explicación breve de cada cambio; identificar también modificaciones indirectas de configuración y dependencias.
- Comandos exactos de pruebas ejecutados, entorno, resultado y cualquier prueba no ejecutada con su causa. No sustituir una ejecución por una afirmación de que el código debería funcionar.
- Evidencias de navegador para criterios visuales: capturas pequeñas y mediciones DOM estructuradas, indicando fixture, dimensiones solicitadas, viewport y escala de escena. Conservar evidencias ligeras en `docs/verification/survey-sizing/` (por ejemplo, `F1.md` y capturas PNG); no incluir datos de participantes, credenciales ni grandes reportes generados.
- Snapshot ZIP completo generado por Codex, con manifiestos, lockfiles, tests, documentación y evidencias ligeras. Excluir `node_modules`, directorios `dist`, `.git`, cachés, bases de datos, credenciales y binarios; verificar la integridad del ZIP antes de entregarlo.

Un criterio incumplido, una regresión o una prueba indispensable no ejecutada bloquea la aprobación. Las correcciones pertenecen a la misma fase; Codex genera un nuevo snapshot ZIP y se repite la auditoría. Una prueba verde del contenedor exterior no demuestra por sí sola la corrección visual. Las decisiones que alteren este contrato requieren autorización del usuario y una revisión de este SDD.

## 2. Problema y objetivo

La implementación presente guarda `survey_width` y `survey_height`, pero el formulario puede conservar su altura natural dentro de una caja mayor. Al arrastrar un tirador, Konva transforma la selección antes de que el DOM reciba las dimensiones definitivas. El resultado es un marco que cambia sin una actualización equivalente del formulario visible. El objetivo es que el Survey sea un objeto redimensionable de la escena: sus límites visibles y su área de selección deben corresponder a las dimensiones asignadas durante la interacción y después de guardar, en todos los entornos pertinentes.

### 2.1 Decisión funcional de referencia

Se adopta el layout adaptable recomendado en el análisis previo: ancho responsivo, alto ocupado por la superficie del formulario, preguntas en flujo natural, navegación al final del espacio disponible cuando está configurada abajo, y escala del contenido independiente. No se adopta el estiramiento geométrico de texto e imágenes por eje. Si el producto requiere ese otro modo, será una ampliación de alcance independiente. La referencia visual no exige que cada tarjeta de pregunta crezca artificialmente.

| Caso | Resultado exigido |
| --- | --- |
| Aumentar Width | El formulario responde al ancho y redistribuye filas/preguntas según SurveyJS; el fondo y los límites coinciden con la caja. |
| Aumentar Height con una pregunta corta | La superficie del formulario ocupa toda la altura; el contenido conserva tamaño natural. El espacio sobrante está dentro de la superficie, entre contenido y navegación inferior, si existe. No queda un área externa transparente atribuible a un host más corto. |
| Reducir Height por debajo del contenido | El contenido no se deforma ni se recorta de manera inaccesible. Un área de scroll principal permite llegar a la última pregunta, errores y botones. |
| Navegación superior, oculta o personalizada | Respetar la configuración nativa. No crear ni mover botones que SurveyJS no haya dispuesto abajo. |
| Aumentar Content Scale | Ajustar tipografía y espaciado base dentro de la caja sin cambiar sus dimensiones explícitas. |
| Reset a Auto | Quitar las restricciones propias del eje; recuperar comportamiento natural/histórico. No alterar el otro eje ni el tema. |

La superficie puede conservar un fondo transparente si así lo solicita expresamente el tema. El criterio es la geometría real y la continuidad del fondo definido, no imponer gris o blanco ni rellenar a la fuerza las tarjetas internas.

### 2.2 Fuera de alcance

No reescribir SurveyJS, Konva, el sistema de escenas, la serialización, la generación de trials o el editor de preguntas. No incorporar un modo `scaleX/scaleY` del formulario, dependencias nuevas, un editor CSS libre, redimensionamiento por pregunta, una nueva opción de configuración persistente ni cambios en la precisión experimental. No rediseñar el estilo general del producto. No actualizar SurveyJS salvo aprobación específica sustentada por un defecto reproducible que impida la solución.

## 3. Diagnóstico y fuentes

### 3.1 Código existente (AS-IS)

| Ruta o símbolo | Evidencia y responsabilidad |
| --- | --- |
| `shared/dynamic-layout/survey.ts` | `resolveSurveyLayout` calcula dimensiones opcionales, estilos de caja y host. `containerStyle.height` tiene longitud explícita, pero `hostStyle` no transmite height. `resolveSurveyDefinition` separa tema y escala del JSON de SurveyJS. |
| `experimentalScene/runtimePreviewForm.ts` | `renderPreviewSurveyContainer` crea el exterior y `.jspsych-survey-container`, aplica ambos objetos de estilos y ofrece `updateLayout`. Traduce límites de viewport cuando procede. |
| `experimentalScene/runtimeCopy.tsx` | Crea `Model` y raíz React; conserva `autoWidthMode`, ejecuta `survey_function`, detecta override de widthMode y expone `updateSurveyLayout`. |
| `experimentalScene/runtimeCopy/RuntimeCopyNode.tsx` | Excluye las dimensiones de la identidad de contenido; aplica actualización mediante `useLayoutEffect`; mide el DOM para selección. |
| `experimentalScene/EditorHitBox.tsx` y `EditorHitBox/useSurveyResize.ts` | Ocho tiradores, cálculo de ancla, clamping, snapping, cancelación y commit final. Survey se redimensiona mediante `onTransformEnd`; el movimiento ya dispone de actualizaciones `__transient`. |
| `components/SurveySizeFields.tsx` | Width/Height, entrada numérica, Auto; confirmar por Enter o blur. |
| `SurveyEditor/Preview.tsx` y `SurveyEditor/Builder/ThemeCustomization.tsx` | Live Preview con ancho del panel propio, tema y escala; no representa la caja lógica exacta de la escena. |
| `useConfigFromComponents.ts` | La geometría genérica width/height no es el contrato persistido del Survey. |
| `server/dynamicplugin/response_components/SurveyComponent.ts` | Crea host, renderiza modelo con survey-js-ui, usa reglas compartidas, ejecuta callbacks, aplica tema, registra respuesta y RT. |
| `server/components-metadata/survey-component.json` | Parámetros y metadatos del componente. |
| `server/routes/experiments/publish.js`, `server/utils/plugin-scripts.js` | Publicación con versión CDN de DynamicPlugin y stylesheet de @jspsych/plugin-survey 4.0.0. |

Las rutas relativas de `experimentalScene`, `components` y `SurveyEditor` en esta tabla parten de `client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/`.

### 3.2 Dependencias y documentación externa

El lockfile del cliente fija `survey-core`/`survey-react-ui` 2.3.16; el de DynamicPlugin fija `survey-core`/`survey-js-ui` 2.3.15. Mantener esas versiones. No asumir que las variables de CSS de versiones nuevas de la biblioteca están disponibles. El CSS público de jsPsych puede diferir del instalado en el cliente: comprobar estilos computados en los dos entornos, no solamente los números de versión del modelo.

SurveyJS documenta `width` y `widthMode`; el alto total no se configura mediante una propiedad pública equivalente a width. Desde 1.9.130 `fitToContainer` vale true por defecto. Las clases relevantes del tema moderno existen en las versiones 2.3.15 y 2.3.16. El CSS de la familia 2.3 contiene una regla de raíz full-container con ancho/alto al 100%. Por ello, la primera corrección debe establecer una cadena de alturas resolubles en el DOM; no comenzar creando un nuevo motor de layout. El hecho de que exista la clase no demuestra por sí mismo que todos los wrappers se estiren ni que la navegación quede abajo.

Referencias:

- [Survey Data Model: widthMode](https://surveyjs.io/form-library/documentation/api-reference/survey-data-model#widthMode).
- [SurveyJS 1.9.130: fitToContainer por defecto](https://surveyjs.io/stay-updated/release-notes/v1.9.130).
- [Clases CSS exactas v2.3.16](https://github.com/surveyjs/survey-library/blob/v2.3.16/packages/survey-core/src/defaultCss/defaultCss.ts) y [v2.3.15](https://github.com/surveyjs/survey-library/blob/v2.3.15/packages/survey-core/src/defaultCss/defaultCss.ts).
- [CSS publicado 2.3.0 (referencia de la familia, no sustituto de verificar los estilos instalados)](https://app.unpkg.com/survey-core@2.3.0/files/survey-core.css).
- [Personalización CSS](https://surveyjs.io/form-library/examples/customize-survey-with-css/documentation), [temas](https://surveyjs.io/documentation/themes-and-custom-styles) y [preguntas en una fila](https://surveyjs.io/form-library/examples/arrange-multiple-questions-in-single-line/documentation).

La auditoría de base es estática: no ejecutó un navegador ni el proyecto. La corrección de height propuesta es una hipótesis técnica fundada, cuya validación forma parte de F1, no una garantía de funcionamiento ya demostrada. No se necesita una investigación abierta adicional: seguir el orden de intervención indicado y detenerse si el resultado observable no coincide.

## 4. Contrato de datos y unidades (se conserva)

| Parámetro | Auto/default | Explícito |
| --- | --- | --- |
| `survey_width` | ausente o inválido; `min_width` histórico o `min(100cqw, 800px)` | entero 280–2560 px lógicos de escena |
| `survey_height` | ausente o inválido; altura natural con límite de 90% de escena | entero 160–1450 px lógicos de escena |
| `survey_json.contentScale` | 100; Reset elimina propiedad | entero 80–120 |
| `survey_json.themeVariables` | tema existente | conservar variables explícitas; derivar escalas en render |

Se conserva la resolución del módulo existente: números/cadenas numéricas positivos se redondean y acotan; nulos, vacíos, no finitos o no positivos activan Auto. La UI solo acepta entradas válidas según sus reglas actuales. La escena lógica es 2560 × 1450; respetar `sceneSize`/`previewViewport` cuando el código los suministra. No confundir píxeles de pantalla con lógicos. El preset cambia la escala de presentación, no la configuración guardada.

```json
{
  "type": "SurveyComponent",
  "component_id": "survey-1",
  "coordinates": {"x": 39, "y": 0},
  "survey_width": {"source": "typed", "value": 760},
  "survey_height": {"source": "typed", "value": 520},
  "survey_json": {"source": "typed", "value": {
    "contentScale": 85,
    "elements": [{"type": "text", "name": "impression", "title": "What did you notice?"}]
  }}
}
```

No migrar experimentos ni introducir flags persistentes. Los Surveys con Auto mantienen la apariencia histórica. Los Surveys con alto explícito reciben la corrección de superficie y navegación; es el único cambio intencional en su layout. Los HTML ya publicados que apuntan a un plugin anterior no se modifican automáticamente.

Mantener los valores de CSV y código resueltos por los mecanismos existentes. No reemplazar la configuración completa de un componente para cambiar un único campo. Mantener tema, preguntas, posiciones, z-index, assets, callbacks y nombre de respuesta. A 100% preservar los valores del tema; a otra escala conservar la lógica existente de `--sjs-font-size` y `--sjs-base-unit` (bases por defecto 16px/8px). No escalar medidas explícitas de multimedia de forma adicional.

## 5. Diseño objetivo

### 5.1 Árbol y política de estilo

```text
Escena lógica (escala externa existente)
└── caja SurveyComponent (width / height / maxHeight / posición)
    └── host .jspsych-survey-container (transmite dimensiones)
        └── raíz SurveyJS .sd-root-modern (fitToContainer)
            └── wrapper / container / body / page / navigation
```

`resolveSurveyLayout` seguirá siendo una función pura compartida. No introducir acceso a `document` en ella. Para cambios adicionales de DOM/CSS, si son necesarios, crear un pequeño módulo hermano, p. ej. `shared/dynamic-layout/surveyPresentation.ts`, con funciones de instalación/aplicación invocadas por ambos renderizadores. No duplicar lógica entre React y DynamicPlugin. Conservar el modelo montado en las actualizaciones de tamaño.

**Paso inicial concreto:** añadir a `hostStyle` valores que se limpien al volver a Auto, no omitir las propiedades de limpieza:

```ts
height: height === null ? "" : "100%",
minHeight: height === null ? "" : "0px",
boxSizing: height === null ? "" : "border-box",
```

Estos valores deben alcanzar el host real mediante los `Object.assign` existentes. Comprobar la clase full-container y la altura computada de la raíz. No cambiar `widthMode` ni los callbacks para resolver un problema vertical. Si un JSON o `survey_function` desactiva expresamente `fitToContainer`, preservar la intención en Auto; para alto explícito, asegurar la superficie mediante CSS encapsulado sin sobrescribir el valor del modelo ni mutar el JSON. Documentar la precedencia de la caja explícita frente a esa decisión de presentación. Si no puede cumplirse con cambios pequeños y compatibles, detener F1 y reportar evidencia para revisión, no inventar otro modo.

### 5.2 CSS adicional acotado (solo si la propagación inicial resulta insuficiente)

Marcar únicamente el host de SurveyComponent con clase/atributo propio, por ejemplo `data-expbuilder-survey-height="fixed"`; retirarlo al volver a Auto. Ninguna regla nueva se aplica al plugin-survey independiente, a Survey Builder fuera de este contrato ni a Surveys sin alto fijo. No usar ID global para localizar una instancia; hay potencialmente varias cajas con los IDs históricos. Usar referencias al elemento y selectores acotados al host.

Identificar la raíz y wrappers reales en ambas versiones mediante DOM. Las clases candidatas son `.sd-root-modern`, `.sd-root-modern--full-container`, `.sd-root-modern__wrapper`, `.sd-container-modern`, `.sd-body`, `.sd-page` y `.sd-body__navigation`. No aplicar `height:100%` indiscriminadamente a todos los descendientes ni `flex:1` a las tarjetas de preguntas. Ese enfoque puede romper alturas intrínsecas y scroll. La solución debe usar el menor conjunto de reglas que cumpla estos principios:

1. Caja y host tienen alturas resolubles; la raíz llena la caja y conserva el fondo configurado. En Auto se limpia cualquier restricción específica.
2. Con contenido corto, wrappers necesarios crecen hasta el espacio disponible mediante min-height/flex de columna, sin estirar preguntas. El bloque de navegación inferior, cuando realmente existe, utiliza el espacio sobrante (p. ej. `margin-block-start: auto` en el hijo flex adecuado). Mantener el header y progress bar en orden nativo. La navegación inferior no es sticky ni se superpone a preguntas.
3. Con contenido largo, dejar que el contenido crezca y disponer de un scroll principal para cada eje que lo necesite. Preferir la caja exterior como propietaria del scroll porque es el contrato actual; si la raíz nativa fija su altura y crea otro scroll, ajustar su overflow/min-height de forma acotada para que no haya dos scrolls principales anidados. Los controles que traen scroll propio (textarea, dropdown, matrices) conservan su comportamiento nativo. No ocultar contenido ni botones mediante `overflow:hidden` sin una vía accesible alternativa.
4. Si hay scroll horizontal por una matriz/imagen ancha, permitir alcanzarla; evitar scroll horizontal artificial en texto flexible. No introducir un `min-width` fijo en wrappers nuevos. Mantener el foco visible, las validaciones y el funcionamiento de popup/dropdown.

Como referencia de intervención, la siguiente es una regla inicial **condicional a la comprobación real**, no un bloque para copiar completo sin validar:

```css
.jspsych-survey-container[data-expbuilder-survey-height="fixed"] > .sd-root-modern {
  min-height: 100%;
  box-sizing: border-box;
}
```

Si los renderizadores interponen wrappers, ajustar el selector a la estructura comprobada; conservar el scope. Si para un scroll exterior único es necesario que la raíz tenga `height:auto` y `min-height:100%`, probar y medir ese camino en lugar de obligar a `height:100%` en todas las capas. Las reglas finales deben explicar qué wrapper exige cada declaración, incluir comentarios breves y cubrir cambios a Auto. No recurrir a `!important` salvo conflicto demostrado y autorización en la auditoría.

Si se necesitan reglas CSS adicionales, distribuirlas mediante módulo compartido que inserte una única hoja identificable en `ownerDocument` (id estable y comprobación de existencia), antes de renderizar la primera instancia. El contenido será estático, sin interpolar datos de usuarios. Esto permite que el CSS viaje en el bundle JS de DynamicPlugin. Si se detecta CSP que bloquee estilos inline en algún target, no debilitar la política: reportar y usar la estrategia de assets autorizada para ese entorno. El stylesheet no es una dependencia externa nueva. No insertar una etiqueta style por render ni por componente. El código de Auto no debe activar reglas de alto fijo.

### 5.3 Redimensionamiento interactivo

Mantener la separación entre selección Konva y copia DOM. Usar `onTransformStart`, `onTransform` y `onTransformEnd` para Survey sin alterar las demás figuras. La operación toma un snapshot al inicio: geometría lógica medida, centro, rotación, configuración original de ambos ejes (incluido Auto), ancla activa y referencias necesarias. Calcular cada frame a partir de esa base, nunca del DOM ya redimensionado. Esto evita acumulación de escalas y deriva de anclas.

Durante el gesto, usar una actualización transitoria coordinada con la infraestructura existente y `requestAnimationFrame` como máximo una vez por frame; si la infraestructura de historial no admite configuración transitoria, mantener un overlay de estado efímero y pasarlo a la copia DOM, sin contaminar persistencia. No enviar al store persistente, backend o historial cada frame. No llamar a `root.render` ni `new Model` como consecuencia de cada tamaño.

Calcular dimensiones de los ejes activos, clamping y snapping en unidades lógicas; los tiradores laterales no fijan el alto Auto ni los superiores el ancho Auto. Si el cambio de ancho provoca reflow de un alto Auto, medirlo y mantener el centro vertical, salvo comportamiento de ancla ya establecido en el diseñador. El cálculo debe conservar el borde/esquina opuesto en el espacio lógico (salvo desplazamiento justificado por snapping). Si aplica rotación, utilizar la corrección angular existente; no añadir soporte de rotación nuevo. Evitar que las re-mediciones del DOM reinicien el transformer mientras el gesto está activo. La previsualización debe corresponder al rectángulo transitorio, incluido al alcanzar límites; la escala de Konva es interna al gesto, no CSS de la encuesta.

Al terminar: aplicar el último cálculo, cancelar RAF pendiente, normalizar escala del grupo, guardar ambos ejes afectados y centro en **una sola** operación de historial. Un gesto sin cambio efectivo no crea entrada ni convierte Auto en explícito. Undo recupera los valores originales, incluidos ausencia/Auto y centro; Redo recupera el resultado. Escape, blur o touchcancel restauran config/geometría inicial, invalidan callbacks pendientes, limpian guías y no crean historial. Al desmontar/deseleccionar, limpiar listeners y RAF. El inspector debe reflejar el valor confirmado; durante el gesto puede mostrar transitorio sin persistirlo. Mantener Enter/blur, validación y reset por eje.

## 6. Fases autorizables y criterios de cierre

### F1 — Reparación de la superficie del Survey en Visual Designer

**Objetivo:** que el cambio de Width/Height confirmado en el inspector se vea en el formulario real del canvas. Todavía no implementar drag continuo, cambios de publicación ni cambios del historial.

Archivos esperados: `shared/dynamic-layout/survey.ts`, `runtimePreviewForm.ts`, eventualmente módulo de presentación compartido y su uso desde `runtimeCopy.tsx`; tests y evidencia F1. No alterar DynamicPlugin todavía excepto si una modificación puramente compartida lo alcanza automáticamente: su validación específica pertenece a F2.

1. Añadir pruebas de regresión de caja/host en `client/src/__tests__/components/surveyLayout.test.ts`, incluyendo explícito→Auto y ambos ejes independientes. Agregar/verificar la limpieza de estilos en `runtimeCopyRenderer/surveySizing.test.tsx`; este mock no demuestra resultados visuales.
2. En `client/e2e/tests/survey-designer.spec.ts` (o fixture dedicado en el mismo conjunto) reproducir con SurveyJS real el caso corto. Antes de corregir, registrar el fallo del criterio interior. Implementar propagación de altura de §5.1. Medir la raíz y el host; añadir solamente las reglas de §5.2 necesarias. Verificar alto explícito grande, pequeño, Width y Auto. No crear un sistema genérico de layout.
3. Comprobar los casos V1–V5, V8 y V9 de §7 aplicables a canvas mediante inspector. Verificar que la identidad del modelo montado no cambia y que la selección se actualiza con la medición. Capturar antes/después del mismo Survey corto; registrar propietarios de scroll y dimensiones reales de caja, host, raíz y navegación.

**Gate F1:** aprobar AC-01–04, AC-06, AC-09 aplicables al canvas (ver §8). Si las reglas adicionales son necesarias pero no cumplen el layout en navegador, detenerse y entregar el diagnóstico DOM. No iniciar F2.

### F2 — Paridad del runtime y aislamiento

**Objetivo:** integrar exactamente la misma política visual en DynamicPlugin 2.3.15 y comprobarla en ejecución local y Run Demo. No implementar drag continuo ni publicar en CDN.

Archivos esperados: `server/dynamicplugin/response_components/SurveyComponent.ts`, módulo compartido y pruebas de runtime; `client/runtime-e2e/scenarios/survey-sizing-runtime.spec.ts`. Si F1 incorporó reglas inline compartidas, invocar el mismo aplicador en la creación del host del runtime; no crear otra copia CSS. Si solo se necesitaron estilos de `resolveSurveyLayout`, no duplicarlos. Mantener `survey_function`, tema y validación en orden actual; no sobrescribir opciones ajenas al tamaño. Respetar el fallback existente de widthMode/override del callback en ambos renderizadores; una restricción deliberada por callback debe conservar acceso horizontal a contenido ancho.

Compilar DynamicPlugin y el bundle local que lo consume según scripts del repositorio; asegurar que el demo y pruebas no cargan un bundle viejo. Usar el compilador real y `ScenarioAuthor`/`RuntimeObserver`. Extender la prueba existente para una página larga y otra corta, midiendo también el DOM interior en la segunda página. Comprobar V1–V9; responder, avanzar, regresar y completar. Mantener los datos de respuesta y RT, incluyendo validación por imagen no disponible. Verificar paridad en un preset normal y uno angosto con medidas lógicas, sin comparar capturas a escala de pantalla sin normalizar.

**Gate F2:** AC-01–04, AC-06, AC-09, AC-10 y AC-11 en runtime local; ninguna regresión de navegación, callbacks, tema, respuestas o foco. Publicación real queda para F4. Detenerse para auditoría.

### F3 — Redimensionamiento en vivo y transacción de historial

**Objetivo:** actualizar visualmente caja, formulario y selección mientras el usuario arrastra cualquiera de los ocho tiradores, sin pérdida de estado ni cambios intermedios persistentes.

Archivos esperados: `EditorHitBox.tsx`, `EditorHitBox/useSurveyResize.ts`, mecanismos existentes de interacción transitoria/estado del diseñador, `RuntimeCopyNode.tsx`/`runtimeCopy.tsx` si es necesario; tests. Antes de modificar, localizar quién procesa `__transient`, captura historial y serializa. Reutilizar esa infraestructura solamente si conserva la configuración original. Mantener las reglas de F1/F2. No volver a escribir los campos de tamaño si ya cumplen su función.

Implementar §5.3. Añadir pruebas que mantengan el puntero presionado durante la medición: `mouse.down`, varios `mouse.move`, esperar condición DOM y comprobar crecimiento/disminución del formulario **antes de `mouse.up`**. Incluir lateral, vertical y esquina; luego probar las ocho anclas, ambos límites, Auto de eje no tocado, snapping, cancelar a mitad, soltar fuera del canvas y no-op. Capturar los valores inicial/final y verificar persistencia/Undo/Redo, sin registros durante el drag. Usar un solo SurveyModel durante el gesto. Si un cambio de pregunta provoca reflow, no confundirlo con un cambio manual de tamaño. Probar que Run Demo inmediatamente después del commit usa el valor nuevo.

**Gate F3:** AC-05, AC-07, AC-08 y AC-09; regresión F1/F2 verde. Entregar evidencia de mediciones durante el gesto, no solo después. Detenerse para auditoría.

### F4 — Artefacto público, versión y paridad de distribución

**Objetivo:** que el HTML público use la misma implementación validada, sin depender de recursos privados del diseñador.

Revisar `server/routes/experiments/publish.js:getDynamicPluginCdn`, `server/utils/plugin-scripts.js`, `server/dynamicplugin/package.json`, `vite.config.ts`, lockfiles y empaquetado del servidor. Actualmente el resolver usa `path.resolve(__dirname, "dynamicplugin/package.json")` con `__dirname` importado de utilidades y fallback hardcodeado a 1.2.0. Verificar la ruta efectiva en desarrollo y aplicación empaquetada; no asumir que el fallback se usa siempre ni ignorar el riesgo de versión obsoleta. Si falla, corregir la resolución utilizando la ubicación canónica real y testearla. No basta cambiar la versión del fallback.

Preparar versión de DynamicPlugin superior a la publicada, siguiendo el proceso existente; 1.2.0 es la versión del snapshot, no una garantía de la última disponible. No publicar en npm, GitHub ni otro servicio sin autorización expresa. Usar el servidor de publicación de pruebas y verificar qué fichero JS/CSS se entrega. Si se incorporó un módulo de CSS, comprobar su presencia efectiva en el IIFE/ES compilado y su instalación única al renderizar dos Surveys. Si no se incorporó, comprobar que los estilos en línea viajan en el bundle. No añadir CSS dependiente de rutas del cliente. Verificar que el CSS de `@jspsych/plugin-survey@4.0.0` funciona con la presentación resultante; si necesita cambios, justificarlos y limitar el impacto sobre el plugin independiente.

Extender el escenario existente de publicación mediante `publishScenarioWithPersistence`; comprobar URL/version del recurso y renderizado real con el recurso generado. Si se intercepta CDN en pruebas, documentar la sustitución y comprobar que el fichero servido es el build de esta fase; no declarar verificación del CDN real. Preparar instrucciones de release y verificación posterior al despliegue. El usuario autoriza publicar por separado. Los experimentos previamente publicados mantienen su referencia histórica salvo republicación.

**Gate F4:** AC-12, AC-13 y regresión de AC-01–11. El artefacto de pruebas debe funcionar. Si no hay autorización o credenciales para desplegar, distinguir 'preparado para publicación' de 'publicado y verificado en CDN'; no confundir estos estados. Detenerse para auditoría.

### F5 — Cierre integral y documentación

**Objetivo:** consolidar documentación y ejecutar regresión de todos los flujos, sin rediseñar ni refactorizar fuera de alcance.

Actualizar `client/src/pages/Docs/content/07-survey-component.ts`, `docs/07-DYNAMIC_PLUGIN.md`, `server/dynamicplugin/README.md` y `docs/INDEX.md`, según corresponda. Explicar Width/Height/Auto, escala independiente, navegación y overflow, e incluir la distinción entre dimensiones de escena y ancho del Live Preview. Mantener Live Preview como vista del contenido y tema en su panel; no forzar allí la caja del canvas, salvo que otro requisito explícito lo solicite. Validar que el porcentaje de escala siga reflejándose y guardándose con Save Survey.

Ejecutar pruebas unitarias, E2E del diseñador, runtime local/público, checks de tipos, lint y compilación pertinentes. Verificar que los tests de componentes distintos no se modificaron para acomodar el nuevo Survey. Resolver cualquier regresión dentro de la fase autorizada; si afecta una fase previa, auditar el delta con sus criterios originales. Actualizar evidencia acumulada, marcar el estado de documentación implementada solo después de comprobar los criterios. No declarar desplegado el plugin si solo se preparó su build. Entregar snapshot final y detenerse.

## 7. Matriz de fixtures y método de medida

Usar preguntas reales, no `Survey: () => null` para criterios de apariencia. Preferir fixtures pequeños y deterministas, con tema claro por defecto y otro tema personalizado; imágenes locales pequeñas. Reutilizar infraestructura Playwright existente. Evitar sleeps arbitrarios: esperar montaje, estilos, fuente y medidas estables mediante `expect.poll` o equivalentes.

| ID | Fixture / operación | Comprobación |
| --- | --- | --- |
| V1 | Una pregunta de texto, 760×520 y 760×900 | Host y raíz llenan el alto, superficie continua, navegación inferior al final y sin scroll innecesario. Misma altura de input y fuente. |
| V2 | Survey corto, ancho 760→420 y alto fijo | Reflow horizontal, mismo alto, sin scroll horizontal artificial. |
| V3 | Seis preguntas, 760×320 | Scroll principal vertical, llegar a última pregunta y Next/Complete; sin scroll principal duplicado. |
| V4 | Dos páginas: larga y corta; required y error | Navegar y volver, acceder a errores y botones, raíz de página corta ocupa alto, conservar respuestas. |
| V5 | Rating, radiogroup, checkbox, dropdown, comment, matriz, filas con varias preguntas | No deformar controles; popup y teclado accesibles; matriz ancha alcanzable horizontalmente. |
| V6 | Image/Video Display e Image Picker con medidas explícitas, asset faltante recuperable | Conservar dimensiones declaradas y comportamiento de validación/continuación. |
| V7 | Dos Surveys en un trial, escala 85% y 110%, uno Auto | Sin contaminación de temas ni reglas entre instancias, hoja de estilos única si existe. |
| V8 | Explícito→Auto por eje, combinación ancho Auto/alto fijo y viceversa; `min_width:620px` histórico | Limpieza de propiedades y scope, medir comportamiento histórico; conservar otro eje. |
| V9 | Tema personalizado, navegación superior/oculta, progress bar, fitToContainer false | Sin recolor forzado, respetar opciones de navegación; contrato de alto fijo intacto. |
| V10 | Cambio de viewport/preset y drag durante gesto, Undo/Redo/Escape | Geometría en unidades lógicas, sin persistencia transitoria ni pérdida de modelo. |

**Medidas.** En cada comprobación de tamaño, localizar por referencia o locator acotado al componente: caja exterior, host, `.sd-root-modern`, wrapper relevante, página y navegación (si visible). Registrar `offsetWidth/Height`, `clientWidth/Height`, `scrollWidth/Height`, rectángulos y estilos computados (`height`, `minHeight`, `overflowX/Y`, fondo, fuentes y espaciado base). Para una caja fija, su tamaño lógico coincide con el valor resuelto con tolerancia ±1 px lógico (redondeo/layout); comparar tamaños exteriores y área útil descontando scrollbar, padding y bordes legítimos. La raíz debe cubrir el área útil completa cuando el contenido cabe. Para contenido largo, puede tener mayor altura si la caja exterior es el scroll principal. Nunca exigir que la raíz mida exactamente el alto de la caja en ese caso. El borde inferior de la navegación inferior visible queda al final de la superficie útil en fixture corto, descontando su padding/margen legítimo y tolerancia de 2 px lógicos. No confundir un wrapper transparente con la superficie que realmente pinta el fondo; registrar cuál pinta. Comparar tamaños de controles y fuente entre dos altos con mismo ancho/escala; no deben cambiar por el alto salvo comportamiento intrínseco documentado del control.

Para medir rectángulos de pantalla, normalizar con la escala real de la escena (o usar offset cuando corresponda); no utilizar constantes de zoom arbitrarias. Confirmar que no hay un segmento de caja fuera de la superficie visual en fixture V1. En overflow, comprobar la capacidad real de desplazamiento por rueda/teclado y acceso al botón, y cuál elemento modifica scrollTop/Left. Cuando el navegador use scrollbar overlay, no exigir una anchura fija de scrollbar.

## 8. Criterios de aceptación trazables

| ID | Criterio verificable | Fase principal |
| --- | --- | --- |
| AC-01 | Un Survey nuevo usa Auto/Auto y escala 100%; los históricos conservan min_width, tema y comportamiento Auto. | F1, F2 |
| AC-02 | El ancho fijo llega al formulario real y permite reflow; sin overflow espurio en fixture flexible. | F1, F2 |
| AC-03 | Un Survey corto llena la caja alta en host, raíz y superficie visible; navegación inferior al final cuando existe. Prueba con dos alturas distintas. | F1, F2 |
| AC-04 | Con caja pequeña, todas las preguntas y botones son alcanzables; un scroll principal por eje necesario. Sin clipping ni deformación. | F1, F2 |
| AC-05 | Los ocho tiradores actualizan en vivo el DOM y la selección antes de soltar; dimensiones y anclas coherentes con snapping. | F3 |
| AC-06 | Inspector, Auto por eje, valores inválidos y limpieza de estilos; escala 85/110/Reset independiente. | F1, F2 |
| AC-07 | Commit único, no-op sin entrada, Undo/Redo y cancelación restauran valores y centro originales; no escritura persistente por frame. | F3 |
| AC-08 | Guardar/reabrir/copiar/pegar mantiene configuración; Run Demo tras el gesto usa última edición. | F3 |
| AC-09 | Identidad del modelo y aislamiento; no reconstrucción por cambio de tamaño ni impacto sobre otros Surveys o plugin-survey. | F1–F3 |
| AC-10 | Paridad entre canvas, Run Demo y ejecución local: medidas lógicas y comportamiento equivalente en distintos viewports. | F2 |
| AC-11 | Respuestas, validación, página y foco preservados en cambios de viewport; Complete emite una sola respuesta; conservar contrato RT y callbacks. | F2 |
| AC-12 | Artefacto público de pruebas usa bundle/version previstos, estilos efectivos y flujo de respuestas correcto. | F4 |
| AC-13 | Versión y empaquetado verificados, sin rutas obsoletas/fallback inadvertido ni necesidad de CSS del editor. Release preparado; despliegue real separado si no autorizado. | F4 |
| AC-14 | Documentación coincide con comportamiento, pruebas pertinentes pasan y no hay regresión fuera de Survey. | F5 |

En AC-11, comprobar los datos y que RT mantiene su semántica actual, no imponer igualdad exacta entre dos ejecuciones ni cambiar el mecanismo de timing. El foco se conserva cuando el control sigue presente y no se solicita navegación. Las pruebas de copia DOM en modo display no sustituyen las de participante interactivo.

## 9. Pruebas y comandos

Usar los scripts existentes del repositorio; no instalar actualizaciones masivas para hacer pasar tests. Revisar `client/scripts/run-unit-tests.mjs`, configuración Playwright y `client/runtime-e2e/README.md` para prerrequisitos y selección de escenarios. Comandos de referencia (ejecutar desde raíz, adaptar solo argumentos a los scripts reales y reportar los efectivamente ejecutados):

```sh
npm run test:unit --prefix client
npm run test:e2e --prefix client -- e2e/tests/survey-designer.spec.ts
npm run test:runtime --prefix client -- runtime-e2e/scenarios/survey-sizing-runtime.spec.ts
npm run build --workspace=jspsych-expbuilder-plugin-dynamic
npm run lint --prefix client
npm run build --prefix client
```

La cobertura de runtime se valida mediante `npm run check:runtime-coverage --prefix client` y el runner ya la incluye. Si se agregan escenarios, respetar el registro requerido. Usar los scripts de compilación del jspsych-bundler/root según el entorno de prueba y demostrar que se reconstruyó el artefacto local. Ejecutar pruebas server/publish existentes o nuevas por el runner del proyecto. Si existen fallos de base ajenos, reproducirlos sobre el snapshot anterior y documentarlos, sin eliminar aserciones ni ampliar tolerancias para ocultarlos. No declarar completo un criterio afectado por un fallo no resuelto.

## 10. Definition of Done y auditoría

La funcionalidad se considera terminada en código cuando F1–F5 están autorizadas, implementadas y auditadas, AC-01–14 se verifican en sus entornos previstos, y la documentación describe el resultado real. La disponibilidad en producción requiere autorización y verificación posterior de la release si se decidió publicarla.

ChatGPT emitirá por fase un dictamen **APROBADA**, **REQUIERE CORRECCIÓN** o **BLOQUEADA POR EVIDENCIA**. El dictamen incluirá cambios frente a la última base aceptada, hallazgos con rutas/símbolos, gravedad, criterios satisfechos/no satisfechos, evidencia de pruebas y, cuando corresponda, un prompt de corrección focalizado para Codex. La auditoría estática no se presentará como ejecución propia de pruebas. El usuario decide avanzar únicamente después de la aprobación.

### Prompt de arranque para Codex (únicamente F1)

> Lee `docs/trialdesigner-survey-sizing-sdd.md` completo. Implementa exclusivamente F1 y sus criterios de cierre. No avances a F2 ni modifiques dependencias o publicación. Reproduce primero con SurveyJS real el caso de una pregunta y Height grande, demuestra la altura insuficiente del host/raíz, aplica la propagación de altura indicada y añade solo el CSS encapsulado que las mediciones justifiquen. Conserva Auto, Content Scale, modelo y datos existentes. Ejecuta las pruebas unitarias y de navegador aplicables; registra mediciones DOM reales, capturas antes/después, resultados y archivos cambiados en `docs/verification/survey-sizing/F1.md`. Si algún criterio no se cumple, informa el fallo y detente. No declares terminado por medir solo el marco exterior. Al finalizar, entrega el estado para auditoría externa y espera una nueva autorización del usuario.
