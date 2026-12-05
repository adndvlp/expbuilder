# SDD del borrado individual de sesiones publicadas en OSF

**Puntos 1 a 3 implementados**

## 1. Objetivo y alcance

Corregir el borrado del CSV de una sesión publicada con destino en OSF. ExpBuilder debe localizar el archivo en el destino original de la sesión y conservar la posibilidad de reanudar o exportar cuando el intento falla antes del borrado remoto. Si OSF pudo borrar el archivo, ExpBuilder debe verificar el resultado antes de liberar la sesión o limpiar sus datos de Firebase.

El cambio se aplica a la acción autenticada `delete` de `apiData` cuando la sesión usa OSF. La orden remota se limita al CSV de esa sesión y sus adjuntos se conservan. **Results → Online** ofrece la descarga del CSV y el botón **Delete** de Results corresponde al flujo local. El borrado de un experimento completo sigue su propio contrato de conservación de datos en el proveedor. [API de sesiones](../api/functions/experiment/sessions/api/data-router.js#L29) · [Results](../client/src/pages/ExperimentBuilder/components/ResultsList/components/SessionRow.tsx#L85) · [Borrado de experimentos publicados](published-experiment-deletion-sdd.md)

## 2. Fallo reproducido

1. Al publicar con OSF, Firebase guarda la URL de subida como carpeta de destino. Una sesión moderna copia ese destino al iniciar y lo conserva al republicar. [Publicación](../api/functions/experiment/publish/current.js#L66) · [Registro de sesión](../api/functions/experiment/sessions/lifecycle/handshake.js#L48)
2. El borrado individual marcaba la sesión como `deleting` y pasaba `exportDestination.folder` directamente al adaptador de OSF. El adaptador usaba ese valor como ID en `GET /v2/nodes/{componentId}/files/`. Al recibir la URL completa, la consulta al componente fallaba antes de enviar el `DELETE` del CSV. [Borrado individual](../api/functions/experiment/sessions/handlers/delete-session.js#L52) · [Adaptador OSF](../api/functions/experiment/sessions/storage/providers/osf/delete-session.js#L54)
3. La API respondía con un error y conservaba el CSV y los datos de Firebase. El indicador `deleting` quedaba guardado. En una sesión abierta, la retoma y la solicitud de exportación quedaban bloqueadas. El borrado del experimento completo también podía quedarse esperando esa sesión. [Bloqueo de sesión](../api/functions/experiment/sessions/export/deletion.js#L11) · [Retoma](../api/functions/experiment/sessions/lifecycle/handshake.js#L37) · [Solicitud de exportación](../api/functions/experiment/sessions/export/request.js#L49) · [Barrera de borrado del experimento](../api/functions/experiment/sessions/export/deletion.js#L49)

En la reproducción aislada, la URL de subida dejó el CSV intacto y el registro marcado como `deleting`. La API respondió `400` al borrado y `410` al intentar retomar. Con el ID del componente, el mismo flujo alcanzó el `DELETE` del CSV y respondió `200`.

## 3. Contrato de la API

El propietario envía `POST /apiData` con `Authorization: Bearer <Firebase ID token>` y el mismo cuerpo que usa la acción actual.

```json
{
  "action": "delete",
  "experimentID": "<experimentID>",
  "sessionId": "<sessionId>"
}
```

Firebase obtiene del registro la cuenta de almacenamiento y la identidad del CSV. Verifica la propiedad del experimento y la pertenencia de la sesión antes de cambiar su estado o contactar OSF. Para reintentar se usa la misma solicitud.

| Estado | Condición y resultado |
| --- | --- |
| `200` | El CSV se retiró y terminó la limpieza de Firebase. Un reintento de la misma operación completada devuelve el mismo resultado. |
| `202` | El borrado está en curso o requiere comprobar su resultado. La respuesta incluye `pending: true` y un código estable como `SESSION_DELETION_UNCONFIRMED`. |
| `400` | Identificadores inválidos. |
| `401` o `403` | Falta una sesión autenticada válida o el solicitante carece de propiedad. |
| `404` | El experimento, la sesión o el CSV requerido para iniciar el borrado está ausente. Se conserva el registro si aún existe. |
| `409` | Una exportación está escribiendo o necesita reconciliación, el destino carece de evidencia suficiente, o el archivo candidato es ambiguo. |
| `424` | La cuenta necesita reconexión o permiso para borrar el archivo. |
| `503` | Un fallo temporal impidió avanzar. Si OSF ya confirmó el borrado, el siguiente intento continúa la limpieza de Firebase. |

Conservar `success` y `message` para los consumidores existentes. Añadir `code` en errores y operaciones pendientes. Solo devolver `success: true` cuando la operación esté completa.

## 4. Resolución del destino y del CSV

1. Leer el destino original de la sesión con prioridad para `exportDestination` y `configuration.exportDestination`. Validar que pertenezca al dueño autenticado. Para registros antiguos, aceptar un ID de componente guardado o los campos heredados cuando identifican la carpeta original. Una republicación nunca cambia el destino de un borrado en curso. Si el origen histórico es ambiguo, conservar el CSV y el registro. [Resolución del destino registrado](../api/functions/experiment/sessions/storage/destination.js#L5)
2. Normalizar la referencia dentro del adaptador OSF. Aceptar el ID directo y extraer el ID de las formas de URL que usa el backend para OSF, incluidos `/v1/resources/{componentId}/providers/osfstorage/` y el formato `/v2/nodes/{componentId}/files/osfstorage/` de los proveedores de prueba. Validar el ID y construir la consulta con el endpoint OSF configurado. La sesión conserva su representación de destino para las operaciones que requieren la URL de subida. [Resolución actual de la carpeta](../api/functions/experiment/sessions/finalization/storage-file.js#L6) · [URLs del proveedor simulado](../api/mock-providers/providers/osf.mjs#L150)
3. Con el componente verificado, resolver el recurso que corresponde a `exportReceipt.resource.id` cuando existe. Para un registro histórico sin ese ID, buscar un único CSV con el nombre exacto de la sesión dentro del componente, con paginación completa. Obtener de OSF la identidad del archivo y el enlace de borrado asociado a esa identidad. Registrar el ID antes de enviar la mutación. Una búsqueda incompleta, dos coincidencias o un ID que discrepa del recibo requieren verificar el destino antes de tocar el archivo. [Recibo de exportación de OSF](../api/functions/experiment/sessions/export/providers/osf.js#L4) · [Búsqueda actual del CSV](../api/functions/experiment/sessions/storage/providers/osf/delete-session.js#L51)
4. Usar la cuenta del destino original tanto para borrar como para verificar el resultado. Validar los enlaces devueltos por OSF con las reglas del proveedor configurado. Resolver de nuevo el mismo ID cuando un enlace caduca. Un archivo nuevo con el mismo nombre queda fuera del borrado en curso.

## 5. Bloqueo, verificación y limpieza

Guardar una operación por `experimentID` y `sessionId` en `experiments/{experimentID}/session_deletions/{sessionId}`. El documento es de uso exclusivo del backend. Guarda el dueño, la fase, el identificador de bloqueo con vencimiento y la identidad remota verificada cuando esté disponible. Al completar la operación, conservar un registro mínimo para responder a reintentos. Las credenciales se solicitan para cada intento. [Reglas de Firestore](../api/firestore.rules#L21) · [Modelo de borrado recuperable](../api/functions/experiment/delete.js#L106)

| Fase | Acción y comportamiento ante fallos |
| --- | --- |
| **Preparación** | Verificar el destino en la misma transacción que adquiere el bloqueo. Comprobar que el experimento admite la operación y que ninguna exportación versionada está escribiendo o esperando reconciliación. Registrar el bloqueo, obtener la credencial y consultar OSF para identificar el CSV. Si falla una comprobación previa al `DELETE`, liberar el bloqueo de esa operación mediante una transacción y conservar la programación de exportación y expiración. |
| **Borrado solicitado** | Antes de enviar el `DELETE`, persistir la fase y el ID del archivo. Solo el titular del bloqueo vigente puede avanzar. Una confirmación de OSF permite pasar a limpieza. Liberar el bloqueo ante un rechazo definitivo solo cuando la evidencia descarte que se aplicó alguna de las órdenes enviadas. Una respuesta perdida, un timeout o un resultado ambiguo requiere verificación. |
| **Verificación** | Consultar el mismo recurso con la cuenta autorizada. Si se confirma su ausencia en el componente verificado, pasar a limpieza. Si el archivo sigue presente, un reintento puede solicitar su borrado usando el mismo ID validado. Ante una respuesta inconclusa, conservar el estado y devolver `202`. Un `404` del componente, un error de acceso o una lista incompleta dejan el resultado pendiente de verificación. |
| **Limpieza de Firebase** | Tras guardar la confirmación remota, retirar trabajos, recibos, datos de sesión y presencia según el alcance de `purgeSessionExportData`. Limpiar por lotes de forma reanudable y conservar el documento principal de sesión hasta la transacción final. Esa transacción retira la sesión, aplica una sola vez el decremento del contador con mínimo cero y cierra la operación. Una caída en esta fase deja el reintento en Firebase. |
| **Completo** | Devolver `200` con `success: true`. Una solicitud repetida por el propietario reutiliza el resultado registrado. |

### 5.1 Concurrencia y recuperación

- Mantener `exportFence` monotónico y conservar los datos de programación mientras se bloquea la sesión. Al liberar un intento previo al `DELETE`, reactivar las tareas que sigan pendientes mediante el despachador. Antes de liberar, avanzar o limpiar, comparar el identificador del intento con el registrado. Un trabajador vencido queda excluido de posteriores transiciones. [Despacho de exportación](../api/functions/experiment/sessions/export/dispatch.js#L9) · [Despacho de expiración](../api/functions/experiment/sessions/timeout/dispatch.js#L8)
- Las rutas de cierre heredadas que reciben el ID de la sesión comprueban el bloqueo antes de iniciar un envío. La detección transaccional de escrituras activas o inciertas usa los trabajos de exportación versionados. [Cierre heredado](../api/functions/experiment/sessions/api/data-complete.js#L38) · [Finalización](../api/functions/experiment/sessions/finalization/finalize.js#L33)
- Una solicitud concurrente recibe `202` o retoma la operación al vencer el bloqueo. En preparación, el reintento puede liberar o volver a tomar la operación. Si la orden pudo haberse enviado, el reintento comienza por verificar el mismo recurso. El vencimiento permite recuperar el control local y el resultado remoto se determina por separado.
- El cierre de admisión del experimento permite terminar una operación individual que ya estaba en curso. Antes de la retirada definitiva del experimento, la comprobación conserva la espera mientras exista una operación individual sin resolver. Al purgar el experimento, retirar también sus registros mínimos de borrado individual. [Barrera del experimento](../api/functions/experiment/sessions/export/deletion.js#L44) · [Limpieza del experimento](../api/functions/experiment/delete.js#L55)
- Para una sesión que ya llegó con `deleting: true` y carece de registro de operación, el propietario puede repetir el borrado. Volver a verificar destino, identidad del CSV y estado de las exportaciones antes de registrar el nuevo intento. Si el CSV está ausente o su identidad es ambigua, conservar los registros y devolver un motivo de verificación. La presencia del indicador antiguo por sí sola es evidencia insuficiente de retirada del archivo.

## 6. Criterios de aceptación

| ID | Caso | Resultado esperado |
| --- | --- | --- |
| AC-01 | Borrar una sesión OSF con URL de subida registrada y otra con ID directo | Las consultas usan el componente correcto y cada solicitud retira solo su CSV. |
| AC-02 | Borrar una sesión OSF después de republicar con otro proveedor | El CSV se busca en el componente original con la cuenta correspondiente. Los adjuntos se conservan. |
| AC-03 | El token falla, la consulta al componente devuelve error o la identidad del archivo es ambigua | ExpBuilder conserva el CSV y los datos de Firebase. Si había adquirido el bloqueo, lo libera. Una sesión abierta puede retomar y sus exportaciones pendientes pueden continuar. |
| AC-04 | OSF borra el CSV y se pierde la respuesta | La operación queda pendiente hasta comprobar la ausencia del mismo ID. El reintento termina la limpieza. |
| AC-05 | OSF devuelve un error ambiguo y el CSV original sigue presente | Se mantiene la operación para reintentar sobre el mismo ID. Si aparece otro archivo con el mismo nombre, se conserva. |
| AC-06 | OSF confirma el borrado y Firebase falla durante la limpieza | El reintento termina la limpieza y el contador disminuye una sola vez. |
| AC-07 | Dos borrados simultáneos o una exportación en escritura | Un solo intento adquiere el bloqueo de borrado. La exportación activa o incierta debe resolverse antes de enviar el `DELETE`. |
| AC-08 | Otro usuario intenta borrar la sesión o se usa un destino ajeno | La API rechaza la petición antes de modificar Firebase o consultar OSF. |
| AC-09 | Reintentar una sesión con el bloqueo heredado | Se puede completar el borrado si el recurso original se identifica. Un destino ambiguo conserva los datos y devuelve un motivo accionable. |

## 7. Verificación y secuencia de implementación

1. **Resolver la referencia OSF y localizar el CSV.** Añadir pruebas con ID, URL, destino histórico y republicación. Conservar el caso de control que ya borra un CSV a partir del ID del componente. [Pruebas del adaptador OSF](../api/functions/__tests__/experiment/sessions/storage/storage-rest.06-deletesession-osf.test.js)
2. **Hacer recuperable el bloqueo.** Persistir fases y verificar concurrencia. Reproducir el error previo al `DELETE` y comprobar que la sesión vuelve a estar disponible. Simular respuesta perdida, fallo de limpieza y reintento. [Pruebas del bloqueo de exportación](../api/functions/__tests__/experiment/sessions/sessions-export-deletion.test.js)
3. **Verificar el recorrido autenticado.** Usar Firebase emulado y OSF simulado por HTTP. Probar el borrado individual, la preservación de adjuntos, el caso de republicación y el intento posterior de borrar el experimento completo. Ejecutar regresiones de sesiones locales, Drive y Dropbox. Actualizar el contrato de la API con los estados verificados. [Arnés de persistencia](../api/persistence-e2e/harness.mjs) · [Pruebas de borrado publicado](../api/persistence-e2e/deletion.e2e.mjs)

La reproducción del punto 1 confirmó que el borrado usa el CSV original de OSF después de republicar con un destino en Drive. En el punto 2, los dobles de Firestore y OSF permitieron reproducir el fallo previo al `DELETE`, la pérdida de su respuesta, la limpieza interrumpida y los reintentos concurrentes. Pasaron las 912 pruebas de Cloud Functions.

El escenario integral del punto 3 usa Auth, Firestore y Realtime Database emulados, Chromium y proveedores HTTP simulados. Verifica los rechazos `401` y `403`, la retoma de la misma sesión tras una consulta fallida a OSF y la recuperación de un `202` después de perder la respuesta al `DELETE`. Tras republicar con Drive, el borrado individual conserva el adjunto de OSF y retira solo el CSV identificado. El borrado del experimento espera mientras la operación individual está pendiente y conserva los archivos restantes de ambos proveedores. [Escenario autenticado](../api/persistence-e2e/osf-session-deletion.e2e.mjs) · [Contrato de la API](03-API.md#delete-an-individual-published-osf-session)

Ejecutar el escenario con `npm run test:e2e:persistence -- --test-name-pattern='authenticated OSF session deletion'`. Pasaron nueve escenarios dirigidos y los nueve controles previos del runner. Las regresiones cubren la retoma en Drive y Dropbox, la republicación entre proveedores y el borrado desde Dashboard en **Run Locally**. [Retoma de sesiones](../api/persistence-e2e/session.e2e.mjs) · [Regresión de republicación](../api/persistence-e2e/storage-republication.e2e.mjs) · [Regresión de Dashboard](../api/persistence-e2e/deletion.e2e.mjs)
