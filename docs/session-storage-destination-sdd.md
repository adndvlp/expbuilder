# SDD del destino de almacenamiento por sesión al republicar

**Puntos 1 a 3 implementados** · 3 de diciembre de 2026

## 1. Objetivo y alcance

El destino de almacenamiento queda fijado al iniciar una sesión pública. Si el autor cambia de Dropbox a Google Drive y vuelve a publicar, las sesiones que ya empezaron conservan Dropbox para sus CSV y adjuntos. Los participantes que empiezan después de la publicación confirmada usan Drive. Desde **Results → Online**, el autor puede descargar las sesiones de ambos proveedores.

El diseño cubre la publicación inicial y la republicación, las descargas individuales y múltiples de CSV, la subida de adjuntos y los resultados históricos. Usa los proveedores actuales de ExpBuilder y el modelo de una publicación vigente por experimento. [Modelo de publicación vigente](publication-versioning-removal-sdd.md) · [Persistencia de sesiones públicas](public-session-persistence-sdd.md)

## 2. Comportamiento actual

| Operación | Comportamiento observado |
| --- | --- |
| Iniciar o retomar | Al iniciar, el servidor copia `publishedConfiguration.exportDestination` a la sesión. Al retomar, conserva el destino que ya tenía. [Registro de sesión](../api/functions/experiment/sessions/lifecycle/handshake.js#L47) |
| Exportar CSV | El trabajo de exportación toma el destino de la sesión y guarda el recurso y el hash del CSV en el recibo de exportación. [Solicitud de exportación](../api/functions/experiment/sessions/export/request.js#L20) · [Recibo](../api/functions/experiment/sessions/export/confirmation.js#L11) |
| Descargar CSV | **Results → Online** usa la acción `download` de `apiData` para los CSV confirmados. La descarga verifica el archivo del proveedor original contra el recibo de la sesión y funciona aunque `fileUrl` esté vacío. Los enlaces históricos válidos siguen disponibles desde Results. [Descarga por API](../api/functions/experiment/sessions/handlers/download-session.js#L52) · [Fila de Results](../client/src/pages/ExperimentBuilder/components/ResultsList/components/SessionRow.tsx#L85) |
| Subir adjuntos | El backend usa el proveedor y la carpeta registrados en la sesión. Las cargas antiguas sin ID de sesión usan el destino publicado y quedan registradas en `_unlinked`. Si el destino registrado rechaza la escritura, el error identifica al proveedor original. [Envío del adjunto](../server/dynamicplugin/response_components/FileUploadResponseComponent.ts#L312) · [Resolución del destino](../api/functions/experiment/participant-files/destination.js#L7) |
| Republicar | El nuevo destino se prepara durante el bloqueo de publicación. Firestore guarda el proveedor, la carpeta y la configuración publicada en una transacción después de subir el HTML y los recursos. El servidor local guarda su selección tras recibir la confirmación. [Confirmación en Firestore](../api/functions/experiment/publish/current.js#L55) · [Publicación local](../server/routes/experiments/publish.js#L258) |

## 3. Flujo del autor y del participante

1. El autor publica un experimento con Dropbox. Ana inicia una sesión en el enlace público. Su sesión queda vinculada a la carpeta de Dropbox del experimento.
2. El autor pulsa **Publish** y selecciona Google Drive para el mismo experimento. ExpBuilder prepara la carpeta y confirma el nuevo destino cuando termina de publicar. Si falla, el autor ve el error y puede volver a intentarlo. El último destino confirmado sigue atendiendo el experimento.
3. Ana puede seguir usando su sesión. Si adjunta un archivo después del cambio, el archivo va a Dropbox, igual que su CSV. Luis inicia una sesión después de que termina la republicación. Tanto su CSV como sus adjuntos van a Drive.
4. En **Results → Online** aparecen Ana y Luis. Al pulsar **Download**, ExpBuilder recupera el CSV de la fila correspondiente y ofrece el archivo con el nombre habitual. El autor también puede seleccionar ambas filas y descargarlas en una misma operación. Las filas con una exportación en curso indican ese estado. Un fallo al descargar una fila identifica la sesión afectada y permite descargar las demás filas seleccionadas.

```mermaid
sequenceDiagram
    participant A as Autor
    participant B as ExpBuilder
    participant D as Dropbox
    participant G as Google Drive
    Note over B,D: La sesión de Ana ya tiene destino en Dropbox
    A->>B: Republicar con Google Drive
    B->>G: Preparar la carpeta
    B->>B: Confirmar el nuevo destino al publicar
    Note over B,G: Las sesiones nuevas reciben Google Drive
    A->>B: Descargar las sesiones de Ana y Luis
    B->>D: Leer el CSV confirmado de Ana
    B->>G: Leer el CSV confirmado de Luis
    B-->>A: Entregar ambos CSV
```

## 4. Contrato de almacenamiento

| Dato | Uso |
| --- | --- |
| `experiments/{experimentID}.publishedConfiguration.exportDestination` | Destino confirmado para las sesiones que inicien después de publicar. El proveedor, el propietario y la referencia a la carpeta se resuelven en el servidor. |
| `sessions/{sessionId}.exportDestination` | Destino de la sesión para exportar CSV, resolver descargas y dirigir adjuntos. Se toma al iniciar la sesión y persiste al retomar o republicar. Si una sesión versionada anterior guardó el destino solo en `configuration.exportDestination`, esa referencia sirve para resolverla según su formato. |
| `sessions/{sessionId}.exportReceipt` | Referencia del archivo confirmado y hash del CSV. El backend los utiliza para descargar el recurso exacto y comprobar su contenido. |
| `session_metadata/{sessionId}` | Origen de las filas de **Results → Online**. `exportStatus`, `exportedCount` y `fileUrl` permiten indicar disponibilidad y conservar enlaces históricos. Los datos de conexión y las referencias privadas de los adaptadores se resuelven en el backend. |
| `session_metadata/{sessionId}/participant_files/{fileId}` | Metadatos y URL de cada adjunto. Los enlaces guardados siguen apuntando al archivo que se subió, incluso si el experimento ahora usa otro proveedor. |

Las referencias a una carpeta tienen la representación que espera cada adaptador. Drive usa su ID, Dropbox usa su ruta y OSF usa la URL de almacenamiento para exportar. Las operaciones antiguas de OSF que esperan un ID de componente reciben el ID a partir de una referencia registrada. La sesión y el recibo son suficientes para servir descargas de los protocolos actuales. [Resolución de carpetas](../api/functions/experiment/sessions/finalization/storage-file.js#L6) · [Identificador de OSF en operaciones antiguas](../api/functions/experiment/sessions/handlers/helpers.js#L8)

## 5. Diseño técnico

### 5.1 Preparar y confirmar la publicación

1. Obtener el bloqueo de publicación por experimento antes de preparar el nuevo destino. La preparación valida las credenciales del proveedor seleccionado y obtiene o crea su carpeta. Devuelve los datos preparados para confirmar, incluidos los campos que permiten identificar esa carpeta y el valor de `exportDestination`.
2. Subir el HTML y los recursos al repositorio de la publicación vigente. Durante el cambio, las sesiones activas conservan su destino y una nueva sesión sigue la regla de espera del bloqueo existente. En una publicación inicial, la apertura de sesiones depende de que exista una configuración publicada.
3. Después de confirmar la subida, actualizar en una sola transacción `storageProvider`, los campos de carpeta y `publishedConfiguration`. Verificar que la operación sigue siendo dueña del bloqueo antes de confirmar. El servidor local guarda `experiment.storage` tras recibir la respuesta de éxito de Firebase. La app anuncia el éxito al recibir la confirmación.
4. Si falla la preparación o GitHub devuelve un error, liberar el bloqueo de la operación y conservar el último destino confirmado. Si se pierde la respuesta de GitHub o falla la transacción final, reportar la publicación como pendiente de confirmar o fallida y permitir repetirla con la misma selección. La carpeta preparada puede reutilizarse. El reintento vuelve a verificar la publicación y la propiedad del bloqueo antes de activar el destino. El bloqueo serializa la preparación y la confirmación aun cuando dos solicitudes elijan proveedores distintos.

La confirmación del destino corresponde a la subida aceptada por GitHub y a la transacción de Firestore. La propagación de GitHub Pages ocurre después. Si falla el guardado local tras el éxito de Firebase, Firestore conserva la confirmación y la selección local puede guardarse en la siguiente publicación confirmada. [Orquestación de publicación](../api/functions/experiment/publish/index.js#L76) · [Bloqueo y confirmación](../api/functions/experiment/publish/current.js#L12) · [Proxy del servidor local](../server/routes/experiments/publish.js#L255)

### 5.2 Descargar desde Results Online

- Reutilizar `POST apiData` con `action: "download"`, `experimentID` y `sessionId`. El cliente usa la URL del backend Firebase activo y envía el token de autenticación del usuario. Antes de acceder al proveedor, `apiData` exige que el UID autenticado coincida con el propietario guardado del experimento y que la sesión corresponda a ese experimento. Rechaza una descarga si falta el propietario. [Ruta administrativa](../api/functions/experiment/sessions/api/data-router.js#L28) · [Resolución del backend activo](../client/src/pages/ExperimentBuilder/components/Timeline/ExperimentCode/services/resolvePublicDataApiUrl.ts)
- Para una sesión con recibo, resolver el destino registrado, obtener las credenciales de su proveedor y leer `exportReceipt.resource` con el adaptador de exportación. Verificar `csvHash` y responder `200` con `Content-Type: text/csv` y `Content-Disposition` para `${experimentID}_${sessionId}.csv`. El resultado descargado corresponde al CSV confirmado por el exportador. [Fábrica de adaptadores](../api/functions/experiment/sessions/export/providers/index.js) · [Verificación de exportación](../api/functions/experiment/sessions/export/process.js#L59)
- Tratar como pendientes las exportaciones en curso y las escrituras que el servidor todavía está verificando. Mostrar un mensaje si el archivo falta en el proveedor original, si hay que reconectar la cuenta o si el contenido remoto ya no coincide con el recibo. Un error señala la operación y la sesión. El usuario puede reintentar cuando el proveedor vuelva a estar disponible.
- Usar la misma descarga autenticada en la fila y en la selección múltiple para los CSV confirmados. La disponibilidad de **Download** se basa en el estado de exportación y en la presencia de datos confirmados. Los CSV confirmados de Dropbox se descargan aunque `fileUrl` esté vacío. Para sesiones históricas, conservar la acción de abrir un enlace existente válido y aplicar la regla de compatibilidad de la sección 6. Los controles de **Run Locally** siguen consumiendo las rutas locales de resultados. [Listado de sesiones online](../client/src/pages/ExperimentBuilder/components/ResultsList/services/onlineSessions.ts) · [Descargas de Results](../client/src/pages/ExperimentBuilder/components/ResultsList/services/sessionDownloads.ts)

| Resultado de la API | Tratamiento en la app |
| --- | --- |
| `200` con CSV | Guardar el archivo con el nombre indicado por el servidor. |
| `401` o `403` por autenticación o propiedad | Solicitar iniciar sesión o informar que el usuario carece de acceso al experimento. |
| `404` para sesión o archivo ausente | Identificar la sesión e indicar si falta el archivo o una referencia utilizable. |
| `409` para exportación pendiente o contenido por comprobar | Mostrar que el CSV todavía requiere confirmación y permitir actualizar Results. |
| Error de credenciales del proveedor o fallo temporal | Distinguir reconectar la cuenta original de reintentar después. Usar un código estable y un mensaje sin credenciales ni detalles internos. |

### 5.3 Subir adjuntos al destino de la sesión

- Conservar el contrato público de `uploadParticipantFile`, incluidos `experimentID`, `sessionId` cuando el artefacto lo envía, y las respuestas `fileUrl` y `fileUrls`. Validar el identificador y resolver la sesión dentro del experimento solicitado. Para una sesión con destino guardado, obtener credenciales del propietario en ese proveedor y pasar al adaptador la carpeta registrada de la sesión. La selección del destino ocurre en el servidor a partir de los registros existentes.
- Conservar las URL de los archivos ya subidos, incluida la respuesta del trial cuando contiene una de esas URL. Registrar los nuevos adjuntos en la colección de metadatos de la sesión, de modo que aparezcan en **Results → Online → Files**. Si el destino original rechaza la escritura, devolver un error recuperable cuando corresponda y señalar que la subida sigue pendiente en ese proveedor. [Endpoint de adjuntos](../api/functions/experiment/participant-files/api/upload.js#L130) · [Archivos en Results](../client/src/pages/ExperimentBuilder/components/ResultsList/components/SessionFilesCell.tsx#L55)

## 6. Compatibilidad y sesiones históricas

| Situación | Regla |
| --- | --- |
| Sesión anterior con destino pero sin recibo | Usar su destino registrado. Para un CSV histórico sin recibo, usar una referencia fiable al archivo o buscar el nombre exacto en una carpeta ya asociada a esa sesión. Para una exportación versionada pendiente, esperar su confirmación. |
| Sesión histórica con `fileUrl` válido y sin destino registrado | Mantener el enlace de Results. El proveedor aplica sus permisos de acceso al abrirlo. |
| Sesión histórica sin enlace ni referencia suficiente | Mostrar que el origen del archivo requiere confirmación. Un investigador con acceso a la cuenta original puede localizarlo allí. El proveedor activo de un experimento republicado es insuficiente para inferir el origen. |
| Publicación antigua que envía un adjunto sin `sessionId` | Mantener el registro bajo `_unlinked`. Resolver el destino publicado vigente y usar la configuración heredada cuando el experimento todavía opere con ese formato. Una subida asociada a una sesión moderna requiere resolver el destino de esa sesión. |
| OSF | Las cuentas existentes mantienen acceso según los permisos de OSF. La escritura requiere un proyecto y componente existentes con permisos vigentes. Desde el 19 de febrero de 2027, los proyectos y componentes pasan a solo lectura. Los archivos históricos permanecen en OSF y el autor puede elegir otro proveedor para sesiones nuevas. [Transición de OSF Projects](https://help.osf.io/article/725-faqs) |

## 7. Criterios de aceptación y pruebas

| ID | Criterio | Verificación |
| --- | --- | --- |
| AC-01 | Una republicación de Dropbox a Drive cambia el destino de las sesiones nuevas al confirmar el cambio. Una sesión que se retoma conserva Dropbox. | Completar una sesión anterior y una nueva en el mismo experimento. Verificar carpeta, recibo y contenido de ambos CSV. |
| AC-02 | Fallar al validar credenciales, preparar la carpeta, subir recursos o subir el HTML deja el destino vigente disponible. El cliente muestra el error y puede reintentar. | Simular cada fallo y verificar los campos de almacenamiento en Firestore y en el servidor local antes de volver a publicar. |
| AC-03 | Una solicitud de publicación por experimento confirma un destino a la vez. La pérdida de la respuesta externa o un fallo en la transacción final admite un reintento. | Solapar dos republicaciones con proveedores distintos. Simular un fallo entre la subida y la confirmación. Verificar que la confirmación final pertenece a la publicación que tiene el bloqueo. |
| AC-04 | En Results se descargan los CSV de ambas sesiones por separado y en una selección conjunta. La fila de Dropbox ofrece descarga aunque carezca de `fileUrl`. | Ejecutar el flujo con dos filas y comprobar los archivos obtenidos, sus nombres y su contenido. Incluir una descarga fallida en una selección múltiple. |
| AC-05 | La API entrega el CSV confirmado al dueño. Una petición de otro usuario, un CSV pendiente y un archivo ausente o alterado reciben respuestas diferenciadas. | Usar los tokens de dueño y de otro usuario en el arnés. Simular desconexión de la cuenta, archivo ausente y discrepancia de hash. Verificar qué proveedor recibe cada petición. |
| AC-06 | Un adjunto de una sesión iniciada antes de republicar va al mismo proveedor que su CSV. Los adjuntos nuevos usan el destino de la nueva sesión y los ya subidos conservan su enlace. | Subir adjuntos a ambas sesiones tras cambiar de proveedor. Abrir **Files** y verificar proveedor, carpeta y enlaces anteriores. Cubrir también un artefacto que sube sin `sessionId`. |
| AC-07 | Los enlaces históricos siguen utilizables. Una sesión sin referencia fiable muestra información accionable. Las lecturas de OSF conservan acceso con la cuenta original. | Probar los tres proveedores con fixtures históricos, un enlace válido, una sesión sin referencia y una respuesta de solo lectura de OSF. |
| AC-08 | La descarga local y el flujo de guardar resultados públicos conservan sus contratos. | Ejecutar regresiones de Results, publicación única, retoma, exportación y descarga local. |

La prueba integral publica el experimento con Dropbox, retoma la primera sesión tras republicar con Drive y completa una segunda sesión. Comprueba los nombres y el contenido de los CSV descargados individualmente y en conjunto desde Results Online, además de las carpetas, el contenido y los enlaces de los adjuntos. Usa Chromium, emuladores de Firebase y proveedores simulados por HTTP. [Prueba de cambio de destino](../api/persistence-e2e/storage-republication.e2e.mjs)

La regresión de retoma y exportación pública usa el arnés de persistencia. La descarga local se cubre con el recorrido HTTP de LowDB y CSV y con las pruebas de Results para CSV y ZIP. [Regresión de republicación](../api/persistence-e2e/republication.e2e.mjs) · [Regresión de descarga local](../server/__tests__/routes/session-flow.e2e.test.js) · [Pruebas de Results](../client/src/__tests__/components/resultsListContainer)

## 8. Secuencia de implementación

1. **Confirmar el cambio de destino al publicar.** Preparar el destino sin exponerlo a las sesiones, ampliar el alcance del bloqueo y persistir los campos de Firestore y la selección local después del éxito. Cubrir AC-01 a AC-03.
2. **Descargar el CSV del proveedor de cada sesión.** Resolver la referencia histórica o el recibo confirmado en la API y conectar la descarga individual y múltiple de Results al mismo servicio autenticado. Cubrir AC-04, AC-05 y las lecturas de AC-07.
3. **Guardar adjuntos en el destino de la sesión.** Resolver la carpeta registrada en el endpoint público y preservar las URL existentes. Cubrir AC-06 y la escritura de OSF según sus permisos.
4. **Verificar el recorrido completo.** Ejecutar el escenario Dropbox → Drive con la publicación generada, dos sesiones y Results. Ejecutar las regresiones de AC-08 y actualizar la guía de publicación y resultados con el comportamiento verificado.
