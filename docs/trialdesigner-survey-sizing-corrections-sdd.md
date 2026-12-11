# SDD de correcciones de Survey Sizing

**Base auditada** · `bug-fix` en `2369864`, comparada con `main` en `78c8aef`.

Esta SDD complementa la [especificación de Survey Sizing](trialdesigner-survey-sizing-sdd.md) y concreta el cierre de los cinco hallazgos de la auditoría. Conserva sus contratos de unidades lógicas, Width y Height independientes, Auto, Content Scale y compatibilidad con Surveys existentes.

Las correcciones de código pueden comenzar con el bundle local. El despliegue de una versión de ExpBuilder que referencia DynamicPlugin `1.3.0` requiere que el IIFE de esa versión esté disponible en unpkg y coincida con el artefacto aprobado. La publicación del paquete requiere autorización de release.

## Hallazgos y criterios de cierre

| ID | Trabajo | Cierre verificable | SDD original |
| --- | --- | --- | --- |
| C1 | Dar acceso al contenido que desborda horizontalmente. | Una interacción horizontal alcanza el extremo del contenido en Designer y runtime con ambos valores de `fitToContainer`. | AC-04, AC-10 |
| C2 | Verificar la continuidad del redimensionamiento con guías de alineación. | Medición antes y después de soltar con una guía activa y un ajuste efectivo. Si se reproduce el salto, la corrección conserva el tamaño y centro visibles al confirmar, con tolerancia de un píxel lógico por eje. | AC-05, AC-07 |
| C3 | Hacer aislada la salida de pruebas y cubrir el recorrido del gesto a Run Demo. | La ejecución deja intactos los archivos versionados de evidencia y un escenario continuo renderiza en el demo el tamaño confirmado en el canvas. | AC-08, AC-14 |
| C4 | Corregir las exclusiones del chequeo de líneas en Windows. | Las rutas con `\` y con `/` producen las mismas exclusiones exactas. El límite sigue detectando un archivo mantenido que lo excede. | AC-14 |
| C5 | Verificar el bundle público antes de desplegar ExpBuilder. | La URL exacta que genera la aplicación responde de forma exitosa y el SHA-256 coincide con el IIFE aprobado. | AC-12, AC-13 |

## C1 · Desborde horizontal con alto fijo

La auditoría reprodujo el recorte con una caja de `420 × 520` px lógicos y una pregunta HTML de `960 px`. Con `fitToContainer: true`, el scroller de SurveyJS tenía `984 px` de contenido y `overflow-x: hidden`. La rueda horizontal dejó `scrollLeft` en cero. Con `fitToContainer: false`, la caja exterior desplazó el contenido `564 px` y permitió ver el extremo derecho.

Aplicar la política en [`surveyPresentation.ts`](../shared/dynamic-layout/surveyPresentation.ts), que comparten Visual Designer y DynamicPlugin. Confirmar la estructura de ambos renderizadores y probar primero `overflow-x: auto` en el scroller nativo, con un selector acotado a la raíz del Survey de alto fijo. Con `fitToContainer: false`, usar el scroll de la caja exterior que ya permite llegar al contenido. Preservar el scroll propio de controles como matrices y el funcionamiento de la rueda vertical, el foco y la validación.

1. Reproducir el caso con una marca visible en el extremo derecho del bloque ancho. Medir `clientWidth`, `scrollWidth` y `scrollLeft` en caja, raíz y scroller nativo, y registrar el rectángulo visible de la marca. Un cambio programático de `scrollLeft` sirve para diagnóstico. La aceptación requiere una interacción de usuario, por ejemplo, `mouse.wheel(deltaX, 0)`.
2. Verificar con `fitToContainer: true` y `false` que se alcanza la marca, que se puede volver al inicio y que un solo scroller principal cambia su desplazamiento en cada eje. Cubrir también un formulario con desborde en ambos ejes para comprobar que la última pregunta, los errores y Complete siguen accesibles.
3. Probar el mismo fixture en el canvas con el DOM activado y en el runtime compilado. Incluir una comprobación del HTML público de pruebas con el CSS de distribución y el IIFE local. Conservar los controles nativos de teclado y verificar el acceso a un control enfocable situado en el extremo ancho.
4. Ejecutar como regresión un formulario flexible de `420 × 520` sin scroll horizontal, los formularios cortos de `760 × 520` y `760 × 900`, y el paso de alto fijo a Auto. Verificar superficie, navegación inferior y limpieza del atributo de alto fijo.

## C2 · Continuidad al soltar un tirador

[`publishFrame.ts`](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/experimentalScene/EditorHitBox/useSurveyResize/publishFrame.ts) muestra las guías calculadas por snapping y usa el centro de Konva para el overlay. [`useSurveyResize.ts`](../client/src/pages/ExperimentBuilder/components/ConfigurationPanel/TrialsConfiguration/TrialDesigner/experimentalScene/EditorHitBox/useSurveyResize.ts) aplica el centro ajustado al confirmar. La lectura de código identifica un posible salto que aún requiere reproducirse en navegador.

1. Usar un Survey separado del centro de la escena. Mover un tirador lateral hasta que aparezca una guía y calcular un ajuste de centro superior a un píxel lógico para distinguirlo del redondeo. Conservar el puntero inmóvil. Medir los bordes y el centro del DOM y de la selección antes de `mouse.up` y tras estabilizar el commit. Registrar la escala real y la línea de la guía.
2. Si se confirma el salto, compartir la geometría ajustada entre la vista previa y la confirmación. Mantener el cálculo de Konva referenciado al snapshot inicial para que el ajuste visual de un frame no se acumule en el siguiente. El borde alineado se muestra junto a la guía mientras está activa y permanece en esa posición al soltar, dentro de la tolerancia. Fuera del rango de snapping sigue vigente el ancla opuesta original.
3. Verificar un gesto lateral y otro de esquina con snapping, un gesto sin snapping y la secuencia de Escape, Undo y Redo. Medir DOM y selección durante el gesto. Confirmar un solo cambio de historial al soltar, cero escrituras transitorias y conservación de Auto en el eje inactivo.

Cuando el caso con ajuste efectivo cumpla la tolerancia en la base, conservar la prueba de regresión y registrar el resultado. El cambio de producción para C2 se justifica con una discrepancia reproducida.

## C3 · Evidencia aislada y Run Demo real

Las funciones `writeGestureMetrics`, `writeParitySection` y `writePublicMetrics` actualizan JSON versionados mediante lectura, modificación y escritura. Migrar sus llamadas y las capturas con nombres fijos en `/tmp` a salidas únicas por prueba con `testInfo.outputPath()` y `testInfo.attach()`. Incluir en cada salida el caso, el viewport, la escala y las mediciones. Conservar los archivos históricos en `docs/verification/survey-sizing/` como referencia. Si se incorpora evidencia nueva al repositorio, seleccionarla de forma explícita después de ejecutar las pruebas.

Agregar o extender un escenario que entre al Visual Designer, arrastre un tirador hasta un tamaño distinto, suelte y haga clic en **Run Demo** en cuanto el botón esté disponible. Usar el flujo real de generación del preview y el DynamicPlugin compilado, reutilizando la infraestructura de runtime y `/api/trials-preview`. La captura de `generatedCode` puede acompañar la prueba. La aceptación consiste en medir en el demo visible la caja y la raíz del formulario con el ancho y alto definitivos. Medir en una misma sesión el tamaño anterior y el posterior al gesto. Cuando el arrastre altera solo un eje, comprobar también que el eje Auto se conserva en la configuración generada.

Ejecutar dos casos que antes escribían el mismo JSON, con más de un worker en CI o en un entorno de prueba disponible. Comprobar que ambas evidencias se conservan en salidas distintas y que la ejecución deja sin diferencias introducidas por el test los archivos versionados de evidencia.

## C4 · Chequeo de líneas en Windows

[`check-max-lines.mjs`](../client/scripts/check-max-lines.mjs) compara `path.relative()` con exclusiones escritas con `/`. En Windows el resultado usa `\` y la comparación pierde las excepciones para las dos hojas CSS vendorizadas. Normalizar los separadores al comparar rutas relativas con las exclusiones de terceros y de artefactos generados. Mantener la comparación exacta por ruta y el límite de `300` líneas. Usar el comportamiento de `path.win32` y `path.posix` para probar ambas formas sin depender de que el runner sea Windows. Probar también un archivo de nombre parecido fuera de la ruta autorizada para descartar una exclusión demasiado amplia.

## C5 · Disponibilidad del bundle público

Mantener `1.3.0` como versión preparada del paquete en la rama. Fijar como orden de release la compilación y verificación, la publicación autorizada en npm, la comprobación en unpkg y el despliegue de ExpBuilder. La prueba pública hermética valida el HTML y el comportamiento del bundle bajo sustitución de CDN. La comprobación de disponibilidad usa la URL pública real.

1. Construir DynamicPlugin con los scripts del repositorio y comprobar con `npm pack` local que el paquete incluye el IIFE previsto. Calcular y guardar el SHA-256 del IIFE final de la release.
2. Después de publicar con autorización, descargar la URL exacta que inserta [`publish.js`](../server/routes/experiments/publish.js) para `1.3.0`. Comprobar respuesta exitosa y SHA-256 igual al del artefacto final, calculado después de las correcciones.
3. Registrar versión, URL, hash y resultado. Si el recurso todavía devuelve 404 o el hash difiere, posponer el despliegue de ExpBuilder hasta que la verificación pase.

## Ejecución y entrega

Implementar y verificar C1 a C4 con pruebas locales dirigidas. En la Mac, ejecutar las pruebas locales y la compilación de una en una, con un solo worker para la prueba visual. Usar GitHub Actions para la regresión completa. Registrar navegador y viewport de cada comprobación. Un viewport angosto en Chromium cubre geometría responsiva. Para afirmar compatibilidad con Safari o interacción táctil, aportar una ejecución en WebKit o en el dispositivo correspondiente.

| Comprobación | Comando de referencia |
| --- | --- |
| Casos dirigidos de Designer | `npm run test:e2e --prefix client -- --workers=1 <spec>` |
| Casos dirigidos de runtime y publicación hermética | `npm run test:runtime --prefix client -- <spec>` |
| Chequeo de líneas y tipos de escenarios | `npm run check:max-lines --prefix client` y `cd client && node node_modules/typescript/bin/tsc -p tsconfig.runtime-e2e.json` |
| Regresión integral | Workflow **Builder contracts** sobre el commit final |

La revisión de código se cierra con resultados de C1 a C4, capturas y mediciones del recorte, del estado corregido y del gesto, y un registro del comando, entorno y resultado de cada prueba. C5 se cierra antes del despliegue con la descarga real del IIFE. El reporte debe identificar qué se reprodujo, qué se comprobó y qué verificación quedó pendiente.
