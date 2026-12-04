# SDD del borrado de experimentos publicados y la conservación de resultados

**Puntos 1 a 4 implementados** · 3 de diciembre de 2026

## 1. Objetivo y alcance

Cuando el propietario selecciona **Delete** en Dashboard para un experimento publicado, ExpBuilder retira el repositorio que aloja el experimento en GitHub y elimina sus registros en Firebase y en la app. Los CSV y adjuntos permanecen en las carpetas de Google Drive, Dropbox u OSF donde se guardaron, incluidas las de publicaciones anteriores. El investigador conserva acceso a esos archivos desde cada proveedor, conforme a los permisos de su cuenta.

La garantía abarca las respuestas aceptadas por Firebase y los adjuntos guardados por el proveedor. Las respuestas que todavía estén en el navegador siguen las reglas vigentes de retoma y expiración. El borrado de resultados y adjuntos de **Run Locally** conserva su comportamiento actual cuando se elimina la copia local. **Factory Reset**, **Delete Account** y el borrado individual de sesiones mantienen sus flujos propios. [Persistencia pública](public-session-persistence-sdd.md) · [Destino por sesión](session-storage-destination-sdd.md)

## 2. Comportamiento previo al cambio

| Paso | Comportamiento observado |
| --- | --- |
| Dashboard | La confirmación anunciaba que se eliminaría el repositorio y se conservaría la carpeta de datos. Enviaba el UID y quitaba la fila si el servidor local respondía `200`. |
| Servidor local | Eliminaba la copia del experimento antes de llamar a Firebase. La llamada omitía el token de sesión y el servidor devolvía éxito después de registrar el error remoto. |
| Firebase | Exige un token válido. El borrado actual obtiene el documento y continúa sin comparar el UID autenticado con su campo `owner`. [API de borrado](../api/functions/experiment/api/delete.js#L16) · [Lectura del experimento](../api/functions/experiment/delete.js#L51) |
| GitHub y almacenamiento | La función intenta eliminar la carpeta vigente y elige el repositorio por el nombre recibido o el título. Si GitHub falla, todavía puede purgar Firebase y devolver éxito. [Eliminación de archivos y repositorio](../api/functions/experiment/delete.js#L61) |
| Exportaciones | El control actual marca `deleting` antes de buscar escrituras inciertas. Un `409` puede dejar el experimento desactivado y la recuperación de exportaciones bloqueada. Los trabajos pendientes que todavía no llegaron a la fase de escritura pueden quedar fuera del control. [Barrera actual](../api/functions/experiment/sessions/export/deletion.js#L44) · [Reactivación de exportaciones](../api/functions/experiment/sessions/export/status.js#L26) |

La revisión reprodujo en aislamiento el `401` de Firebase junto con el `200` del servidor local. Una segunda prueba reprodujo el bloqueo de recuperación después del `409`. Ambos casos se incorporarán a la verificación del cambio.

## 3. Flujo del investigador y del participante

1. Al confirmar **Delete**, el investigador ve que el repositorio publicado se eliminará y que sus CSV y adjuntos permanecerán en el proveedor. Si necesita conservar archivos de sesiones locales, puede descargarlos mediante el flujo actual antes de confirmar.
2. ExpBuilder valida la sesión del propietario, comprueba qué repositorio pertenece al experimento y detiene la admisión de nuevos participantes. Las sesiones ya iniciadas pueden completar o retomar según su plazo. Sus respuestas y adjuntos se procesan en el destino registrado para cada sesión.
3. Si quedan sesiones o exportaciones pendientes, Dashboard mantiene la fila y muestra el motivo. El investigador puede abrir **Results** y volver a intentar el borrado cuando termine el guardado. Si hay que reconectar GitHub o resolver un error de exportación, el mensaje identifica la acción correspondiente.
4. Una vez protegidos los resultados, ExpBuilder elimina el repositorio verificado y limpia los registros de Firebase. La app elimina la copia local y quita la fila al recibir la confirmación. Los archivos ya guardados se pueden consultar directamente en Drive, Dropbox u OSF.

```mermaid
flowchart TD
    A["El propietario confirma Delete"] --> B["Verificar la cuenta y el repositorio"]
    B --> C["Pausar la admisión de nuevas sesiones"]
    C --> D{"Sesiones cerradas y exportaciones confirmadas"}
    D -->|Pendientes| E["Mantener la fila y permitir completar o reintentar"]
    E --> D
    D -->|Confirmadas| F["Eliminar el repositorio verificado"]
    F -->|Resultado incierto| G["Conservar el estado y verificar antes de repetir"]
    G --> F
    F -->|Confirmado| H["Limpiar Firebase y la copia local"]
    H --> I["Mostrar el borrado confirmado"]
```

## 4. Diseño técnico

### 4.1 Autenticación y clasificación del experimento

- El cliente obtiene el token de Firebase de la sesión activa y lo envía como `Authorization: Bearer <token>` a `DELETE /api/delete-experiment/:experimentID`. Express lo reenvía al backend Firebase configurado, siguiendo el patrón de publicación. El token se usa solamente en esa solicitud. [Proxy autenticado de publicación](../server/routes/experiments/publish.js#L248)
- `apiDeleteExperiment` valida el identificador y limita el método a `POST`. Comprueba que el UID autenticado sea el propietario del documento o del registro de borrado antes de cambiar estado o llamar a GitHub. Un documento remoto sin propietario requiere verificar su asociación antes de habilitar el borrado.
- La ruta local obtiene el experimento antes de modificar LowDB. Una publicación confirmada o una operación remota pendiente exige resolver el estado de Firebase antes de limpiar la copia. Un experimento acreditado como local usa el borrado local existente. En registros antiguos, la ausencia de `pagesUrl` por sí sola es insuficiente si Firestore o el estado de publicación indican que puede existir un repositorio.
- Express envía `intent: "deletePublishedExperiment"` y `publishedExperiment: { experimentID }`. Las versiones anteriores de Firebase requieren el identificador en la raíz del cuerpo, por lo que rechazan esta solicitud antes de tocar las carpetas. Dashboard conserva la copia local e indica que el backend requiere actualización. El endpoint usa la identidad obtenida de Firebase y descarta el nombre de repositorio enviado en la solicitud. La opción `deleteRepos` de **Factory Reset** queda fuera de esta entrega. [Contrato de borrado](../api/functions/experiment/api/delete.js#L8) · [Llamada de Factory Reset](../server/routes/db/reset.js#L9)

### 4.2 Identidad del repositorio

- Guardar `publication.repository` con el ID de GitHub, el propietario y el nombre, obtenidos de GitHub, en la misma confirmación de Firestore que guarda `publishedConfiguration`. El servidor local conserva la URL y el estado de publicación reconocido. Un intento de publicación sin confirmar conserva información suficiente para comprobar el resultado antes del borrado. [Confirmación de publicación](../api/functions/experiment/publish/current.js#L55)
- Para una publicación anterior, partir del repositorio de un intento registrado o del nombre derivado del título. Con la cuenta GitHub vinculada, comprobar el repositorio candidato y que el `index.html` generado identifica ese `experimentID`. Comparar el identificador del artefacto como dato, sin ejecutar el HTML. Guardar la identidad una vez demostrada. Si la asociación sigue siendo incierta, conservar el experimento e indicar que es necesario verificar la publicación original. [Identidad en el artefacto público](../client/src/pages/ExperimentBuilder/components/Timeline/ExperimentCode/services/publicDatabaseCode.ts#L44)
- Antes del borrado, consultar el repositorio con la cuenta autorizada y comparar su ID con el de la publicación. Un cambio de nombre, una cuenta distinta o un repositorio recreado con el mismo nombre requieren comprobar de nuevo su identidad. El nombre enviado por el cliente o derivado del título sirve únicamente como pista de búsqueda.
- Reutilizar el adaptador GitHub para eliminar el repositorio. Registrar la respuesta `204` como confirmación de GitHub. Un `403`, otro error de permisos o una respuesta ambigua conserva la operación para reintentar. Un `404` aislado deja la retirada por confirmar. Ante una respuesta perdida, consultar la identidad original con la cuenta autorizada y exigir evidencia suficiente de que ya se retiró antes de limpiar Firebase. [API de repositorios de GitHub](https://docs.github.com/en/rest/repos/repos#delete-a-repository)

### 4.3 Cierre de admisión y exportaciones

1. En una transacción, comprobar el propietario y el bloqueo de publicación. Registrar que el experimento está cerrando la admisión. Las rutas de registro de sesiones nuevas deben leer esa condición dentro de la transacción de admisión. El publicador comprueba el mismo estado para serializar republicación y borrado.
2. Durante la espera, las sesiones existentes mantienen sus permisos de retoma, cierre, adjuntos y reintento de exportación. El cierre de admisión usa un estado distinto del bloqueo definitivo `deleting`, porque el bloqueo definitivo detiene el despachador y la reconciliación. [Registro público de sesión](../api/functions/experiment/sessions/lifecycle/handshake.js#L34) · [Despacho de exportación](../api/functions/experiment/sessions/export/dispatch.js#L7)
3. Comprobar sesiones abiertas, respuestas sin recibo final y trabajos de exportación en cualquier fase. Una sesión con respuestas requiere un recibo confirmado para su conjunto final de eventos. Una sesión vacía requiere su estado terminal. Para publicaciones anteriores, usar evidencia de finalización y del destino registrada por su protocolo. Si esa evidencia es insuficiente, conservar los registros y devolver un motivo recuperable.
4. Con la admisión cerrada y las exportaciones resueltas, adquirir el bloqueo definitivo antes de solicitar el borrado a GitHub. La transición protege frente a escrituras concurrentes con los mecanismos transaccionales de sesión y exportación. Eliminar también la posibilidad de que una subida en curso vuelva a escribir metadatos en Firebase después de limpiarlo. Un adjunto que ya llegó al proveedor conserva su archivo.

Los CSV y adjuntos se preservan por diseño. Este flujo excluye las llamadas a `deleteFolder`, `deleteSession` y a cualquier operación de borrado del proveedor de datos. La regla se aplica a la carpeta activa y a todas las referencias históricas. La confirmación del borrado de un experimento requiere proteger los datos aceptados antes del cierre, incluso si su exportación usa un proveedor anterior.

### 4.4 Confirmación y reintentos

| Estado de la operación | Comportamiento |
| --- | --- |
| Esperando sesiones o exportaciones | Se mantiene la copia local y se puede consultar Results. Los workers completan o reconcilian las exportaciones. El mismo borrado se puede reintentar. |
| Retirada de GitHub en curso o incierta | Se conserva un registro duradero con el propietario, la identidad del repositorio y el progreso. Cada reintento recupera la misma operación por `experimentID`. Una sola solicitud toma el bloqueo para llamar a GitHub. |
| Retirada de GitHub confirmada | Se registra la confirmación antes de purgar las colecciones de sesiones y metadatos, los trabajos y la presencia en Realtime Database. Una limpieza interrumpida se puede reanudar por lotes. |
| Firebase confirmado | Express aplica la limpieza local mediante la cola existente de mutaciones de LowDB. Un fallo de disco mantiene disponible el reintento, que consulta la confirmación remota y continúa con la limpieza local. |
| Borrado completo | Dashboard quita la fila al recibir la confirmación. Un marcador mínimo del propietario y del resultado permite reconocer un reintento después de una respuesta perdida, sin retener respuestas ni archivos de sesión. |

Guardar el progreso necesario fuera del documento de experimento antes de purgarlo. Protegerlo con acceso exclusivo del backend y exponer el estado solo al propietario autenticado. Usar un bloqueo con vencimiento para recuperar una operación interrumpida, conservando la confirmación de GitHub. Si una solicitud reaparece después de retirar el repositorio y antes de terminar Firebase o LowDB, continuar desde el último paso confirmado.

## 5. Contrato de respuesta

La ruta local conserva el estado de la operación remota y lo presenta a Dashboard. Para un experimento publicado, `success: true` significa que GitHub, Firebase y el servidor local confirmaron sus pasos. La respuesta incluye un código estable, un mensaje y el estado necesario para habilitar el reintento. Los detalles de credenciales y de errores internos se mantienen en el backend.

| Estado HTTP | Condición | Comportamiento visible |
| --- | --- | --- |
| `200` | Borrado confirmado o reintento de una operación ya completada | Quitar la fila y confirmar el borrado. |
| `202` | Sesiones, exportaciones o limpieza pendientes | Mantener la fila visible y mostrar el paso pendiente. |
| `401` o `403` | Sesión de ExpBuilder inválida o falta de propiedad | Pedir iniciar sesión en la cuenta correspondiente. |
| `404` | Identificador remoto desconocido y sin confirmación previa | Para una publicación registrada, conservar la copia local e indicar que la publicación requiere verificación. |
| `409` | Publicación en curso, identidad sin verificar o exportación que requiere intervención | Mantener la fila y mostrar la acción necesaria. |
| `424` | GitHub requiere reconexión o permisos de borrado | Mantener el experimento y permitir reintentar con la cuenta vinculada. |
| `503` | GitHub, Firebase o el guardado local impiden completar la operación | Conservar el progreso y permitir reintento según el último paso confirmado. |

## 6. Criterios de aceptación

| ID | Criterio verificable |
| --- | --- |
| AC-01 | Desde Dashboard, el token llega a Firebase. Una petición sin sesión válida o de otra cuenta se rechaza antes de tocar GitHub, Firestore, el proveedor o los archivos locales. |
| AC-02 | Un experimento publicado se elimina de GitHub, Firebase y Dashboard. El caso local conserva la eliminación vigente de sus sesiones y adjuntos. |
| AC-03 | Tras republicar de Dropbox a Drive, los CSV y adjuntos en ambos proveedores permanecen idénticos después del borrado. Incluir un caso con datos de OSF y comprobar que sus credenciales de almacenamiento no son necesarias para retirar una publicación que ya tiene todas sus exportaciones confirmadas. |
| AC-04 | Una sesión abierta o con trabajo pendiente conserva sus datos y su ruta de cierre o retoma. El borrado espera la confirmación final. Una escritura incierta puede reconciliarse y volver a intentarse. |
| AC-05 | El repo se elige por identidad confirmada. Una cuenta distinta, un nombre reutilizado o una asociación histórica ambigua dejan los recursos intactos y muestran el motivo. |
| AC-06 | Un fallo o una respuesta perdida de GitHub conserva el experimento y el progreso. Un fallo de Firebase o de LowDB después del borrado en GitHub permite continuar desde el paso confirmado. |
| AC-07 | Solicitudes concurrentes de borrado, publicación y alta de sesión respetan el cierre de admisión y el bloqueo. El reintento del mismo borrado no elimina otro repositorio ni borra dos veces la copia local. |
| AC-08 | Factory Reset y Delete Account conservan sus contratos. La opción de Factory Reset sin autorización explícita de GitHub no inicia una retirada a través del nuevo contrato. |

Verificar con las pruebas de Dashboard, las rutas de Express, Cloud Functions y un escenario E2E con Firebase emulado y proveedores HTTP simulados. El E2E debe partir del botón para comprobar la entrega real del token, la respuesta visible y la conservación de los bytes de resultados y adjuntos en ambos destinos. [Pruebas de Dashboard](../client/src/__tests__/components/dashboardFlows.test.tsx) · [Arnés de persistencia](../api/persistence-e2e/harness.mjs) · [Prueba de republicación](../api/persistence-e2e/storage-republication.e2e.mjs)

## 7. Secuencia de implementación

1. **Asegurar el contrato remoto.** Verificar la propiedad y la intención de Dashboard, y retirar el borrado de carpetas del proveedor de datos. Cubrir los rechazos de autenticación, propiedad e intención.
2. **Vincular el repositorio y proteger las exportaciones.** Guardar la identidad de GitHub al publicar, resolver publicaciones existentes, coordinar el cierre de admisión y completar los trabajos pendientes. Persistir la retirada de GitHub y la limpieza de Firebase para que admitan reintentos.
3. **Conectar Dashboard y el servidor local.** Reenviar el token, reflejar los estados pendientes o fallidos y limpiar la copia local al recibir confirmación del backend. Mantener el comportamiento de Run Locally.
4. **Verificar el recorrido y documentar el resultado.** Ejecutar los escenarios de sesión activa, republicación con dos destinos, error de GitHub y reintento. Actualizar el contrato público de la ruta y la guía de publicación tras la verificación.

## 8. Verificación desde Dashboard

El arnés abre el Dashboard real en Chromium. El propietario inicia sesión con Firebase Auth emulado y Express reenvía su token al handler de Cloud Functions. Las pruebas usan LowDB temporal, Firestore y Realtime Database en emuladores, y proveedores HTTP simulados.

- La prueba de borrado comprueba los rechazos sin sesión y con otra cuenta, el cierre de admisión con una sesión activa y la conservación de la copia local tras un fallo de GitHub. El reintento confirma la retirada, limpia Firebase y la copia local, y conserva el CSV exportado. También cubre el borrado local sin iniciar sesión y la conservación del CSV en OSF con la cuenta de almacenamiento desconectada. [Escenarios de borrado](../api/persistence-e2e/deletion.e2e.mjs)
- La prueba de republicación exporta una sesión a Dropbox y otra a Drive. Comprueba las descargas y enlaces desde Results, elimina el experimento desde Dashboard y compara carpetas, CSV y adjuntos de ambos proveedores con su estado previo al borrado. [Escenario con dos proveedores](../api/persistence-e2e/storage-republication.e2e.mjs)

Para ejecutar los cuatro escenarios de Dashboard se puede usar `npm run test:e2e:persistence -- --test-name-pattern=Dashboard`. La matriz completa usa `npm run test:e2e:persistence`. [Contrato de la ruta](03-API.md#experiment-deletion) · [Guía de publicación](12-PUBLISH_FLOW.md#deleting-a-published-experiment)

La verificación local completó 109 casos de persistencia y nueve controles previos. También pasaron las 886 pruebas de Cloud Functions y las 14 de Dashboard y Delete Account.
