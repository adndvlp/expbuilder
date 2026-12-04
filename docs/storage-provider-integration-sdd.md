# SDD de la integración polimórfica de proveedores de almacenamiento

**Diseño propuesto**

## 1. Objetivo y alcance

Permitir que ExpBuilder incorpore un proveedor de almacenamiento mediante un adaptador y su registro. El mismo flujo debe servir para configurar y conectar la cuenta, elegirla al publicar, guardar el CSV y los adjuntos de una sesión, y consultar los resultados. Los detalles de autenticación y de la API de archivos quedan dentro de la integración del proveedor.

El diseño aplica al almacenamiento de resultados de experimentos publicados. Google Drive, Dropbox y OSF conservan sus cuentas, destinos y compatibilidad con datos históricos. GitHub sigue alojando el HTML y los recursos de publicación. **Run Locally** usa el almacenamiento del servidor local. La estructura común se puede implementar con los tres proveedores actuales. La elección de un servicio adicional queda pendiente de una futura integración. [Flujo de publicación](12-PUBLISH_FLOW.md) · [Destino por sesión](session-storage-destination-sdd.md)

## 2. Comportamiento actual

| Etapa | Implementación reutilizable | Punto que depende de los proveedores actuales |
| --- | --- | --- |
| Configuración | El asistente ya genera formularios de credenciales a partir de metadatos y puede desplegar un backend propio. | El asistente y la consulta de IDs públicos de OAuth mantienen listas fijas. [Configuración del asistente](../client/src/lib/backendSetup.ts#L7) · [IDs públicos de OAuth](../api/functions/oauth/api/public-client-ids.js#L23) |
| Conexión | Firebase firma el estado de OAuth y el servicio de tokens controla la renovación y la escritura concurrente de credenciales. | Settings monta un componente por proveedor. La emisión del estado, los callbacks y Electron enumeran los proveedores. [Conexiones en Settings](../client/src/pages/Settings/components/AccountSettings.tsx#L42) · [Estado de OAuth](../api/functions/oauth/api/state.js#L35) · [Electron](../main.js#L109) |
| Publicación | Express transmite la selección y Firebase confirma el destino tras subir la publicación a GitHub. | Publish arma la lista a partir de campos de conexión conocidos. Firebase prepara la carpeta y guarda campos distintos por proveedor. [Selección en Publish](../client/src/pages/ExperimentBuilder/components/Timeline/PublishExperiment.ts#L89) · [Preparación del destino](../api/functions/experiment/publish/ensure-storage.js#L29) |
| Registro y persistencia | La sesión recibe el destino publicado. Los CSV se exportan con un adaptador y se verifican mediante un recibo. Los adjuntos también usan adaptadores. | La resolución del destino, la exportación y los adjuntos mantienen sus propias listas. [Registro de sesión](../api/functions/experiment/sessions/lifecycle/handshake.js#L48) · [Exportación](../api/functions/experiment/sessions/export/providers/index.js#L6) · [Registro de adjuntos](../api/functions/experiment/participant-files/provider-registry.js) |
| Results y mantenimiento | Results lista metadatos de Firebase, descarga el CSV mediante la API y muestra los adjuntos. | Las rutas heredadas de finalización, recuperación y borrado individual todavía interpretan referencias o seleccionan operaciones según el proveedor. [Descarga](../api/functions/experiment/sessions/handlers/download-session.js#L53) · [Finalización heredada](../api/functions/experiment/sessions/finalization/storage-file.js#L6) · [Recuperación histórica](../api/functions/experiment/sessions/recovery/plan.js#L6) |

## 3. Flujo del investigador y del participante

1. El administrador de un backend propio habilita un proveedor compatible desde **Settings → Server** y configura sus credenciales de aplicación. Si el investigador ya usa un backend, ve en **Settings** las conexiones disponibles para ese backend.
2. El investigador conecta su cuenta con el método que ofrece el proveedor. Settings muestra si está conectada y permite reconectarla o desconectarla. Las cuentas actuales de OSF mantienen su flujo de OAuth y de token manual.
3. En **Publish**, el investigador elige un proveedor conectado que puede guardar resultados. Firebase comprueba la conexión, prepara el destino y lo confirma al terminar la publicación. Si la operación falla, el último destino confirmado continúa vigente y el investigador recibe un mensaje que identifica el problema.
4. Cuando el participante inicia una sesión pública, Firebase guarda el destino confirmado en el registro de esa sesión. El participante completa el experimento y, si corresponde, sube adjuntos. Firebase envía ambos tipos de datos al destino guardado.
5. En **Results → Online**, el investigador descarga el CSV y abre los adjuntos de cada sesión. Si republica con otro proveedor, las sesiones nuevas usan el nuevo destino. Las sesiones que ya empezaron siguen usando su destino original para guardar y consultar datos. [Contrato del destino por sesión](session-storage-destination-sdd.md)

## 4. Diseño técnico

### 4.1 Registro común y contrato del adaptador

Crear un registro de proveedores en Firebase Functions. Cada entrada tiene un ID canónico, alias compatibles, metadatos públicos de configuración y adaptadores para sus operaciones. Conservar los IDs persistidos `googledrive`, `dropbox` y `osf`. Resolver `google-drive` como alias de `googledrive` donde ya se admite y usar el ID canónico en escrituras nuevas. Un ID desconocido produce un error antes de leer credenciales o contactar un servicio.

Las fábricas actuales conservan sus firmas y pasan a resolver sus adaptadores mediante el registro común. Los datos específicos de cada proveedor se definen junto a su integración. El código que coordina publicación, sesión, exportación y descarga usa operaciones del registro. [Registro de tokens](../api/functions/oauth/token-registry.js) · [Registro de operaciones de sesión](../api/functions/experiment/sessions/storage/provider-registry.js) · [Fábrica de exportación](../api/functions/experiment/sessions/export/providers/index.js)

| Operación | Contrato |
| --- | --- |
| Conexión | Consultar el estado de la cuenta, iniciar o completar su autorización y obtener credenciales válidas para el propietario. El adaptador controla vencimiento, renovación y desconexión según el método de autenticación. |
| Destino | Obtener o preparar de forma idempotente el destino de resultados. El adaptador valida su referencia y resuelve las referencias históricas que le corresponden. |
| CSV | Implementar `inspect`, `reserve`, `read` y `write` con el contrato actual. Mantener la identidad del archivo y devolver su versión cuando el servicio la ofrece. Declarar en qué condiciones es seguro reintentar una escritura. |
| Adjuntos | Escribir en el destino de la sesión y devolver una referencia accesible con los permisos del proveedor. Mantener el contrato de respuesta de `uploadParticipantFile` y su registro en Results. |
| Mantenimiento | Exponer el listado heredado, la generación de enlaces históricos o el borrado individual según las operaciones que soporte. El manejador devuelve un error explícito para una operación no disponible. |

Un proveedor elegible para **Publish** requiere conexión, preparación del destino, escritura y lectura de CSV, y soporte de adjuntos. La referencia del destino es opaca para la lógica común. Puede corresponder a un ID, una ruta o una referencia de componente según el servicio. [Identificadores actuales de carpeta](../api/functions/experiment/sessions/finalization/storage-file.js#L6)

### 4.2 Publicación, destino y recibo

- **Publicación.** El adaptador prepara el destino y devuelve `{ provider, owner, folder }`. `owner` sigue siendo el ID de la cuenta de ExpBuilder que posee el experimento. Para los tres proveedores actuales, los campos históricos siguen disponibles durante la transición. Firebase guarda el destino confirmado en `publishedConfiguration.exportDestination` con el bloqueo y la transacción de publicación vigentes. [Confirmación de publicación](../api/functions/experiment/publish/current.js#L66)
- **Sesión.** El inicio de sesión copia el destino confirmado a `exportDestination`. La exportación, los adjuntos vinculados y la descarga usan ese registro. Las peticiones heredadas de adjuntos sin ID de sesión conservan el destino publicado y el registro en `_unlinked`. Si una sesión histórica carece de una referencia fiable, se devuelve un error recuperable. [Registro de sesión](../api/functions/experiment/sessions/lifecycle/handshake.js#L48) · [Destino de adjuntos](../api/functions/experiment/participant-files/destination.js)
- **Confirmación y reintentos.** El exportador reserva y lee el recurso antes de escribir. Guarda la identidad y el hash del CSV en el recibo tras comprobar el contenido remoto. Ante una escritura incierta, lee el recurso y aplica la reconciliación actual según lo que el adaptador pueda garantizar. Los eventos pendientes se conservan hasta la confirmación. [Exportador](../api/functions/experiment/sessions/export/process.js#L19) · [Recibo](../api/functions/experiment/sessions/export/confirmation.js#L5)
- **Results.** El listado continúa leyendo los metadatos de Firebase. La API comprueba que el solicitante sea el propietario y que la identidad y el hash del CSV coincidan con el recibo. Los adjuntos conservan sus enlaces registrados. Si el nuevo servicio usa enlaces temporales, su integración debe resolver el acceso al abrir el adjunto para evitar enlaces caducados guardados como definitivos. [Metadatos de Results](../client/src/pages/ExperimentBuilder/components/ResultsList/services/onlineSessions.ts#L5) · [Descarga verificada](../api/functions/experiment/sessions/handlers/download-session.js#L38)
- **Compatibilidad histórica.** Las rutas heredadas delegan la interpretación de destinos y la selección de adaptador en el registro. En OSF, el adaptador puede usar la URL para subir archivos y obtener el ID del componente cuando la API lo requiere. El borrado individual de OSF conserva la verificación de identidad, el bloqueo y la recuperación existentes. El borrado de un experimento publicado conserva sus archivos en los proveedores originales. [Referencia OSF](../api/functions/experiment/sessions/storage/providers/osf/reference.js) · [Borrado individual](osf-session-deletion-sdd.md) · [Borrado de la publicación](published-experiment-deletion-sdd.md)

### 4.3 Catálogo, conexión y configuración del backend

Agregar una consulta autenticada al backend activo que devuelva para cada proveedor registrado su ID, nombre, estado de configuración, estado de conexión de esa cuenta y acciones disponibles. El catálogo devuelve metadatos públicos y estados. El backend valida la conexión al usarla y renueva credenciales cuando corresponde. `getOAuthClientIds` conserva su respuesta actual para las versiones que todavía la consumen. [API actual de IDs de OAuth](../api/functions/oauth/api/public-client-ids.js#L23) · [Servicio de tokens](../api/functions/oauth/token-service.js#L224)

- **Settings y Publish.** Settings muestra las conexiones y acciones anunciadas por el catálogo. Publish muestra los proveedores conectados que ofrecen el conjunto de operaciones requerido. Si hay un único destino elegible, se mantiene la selección actual. El backend comprueba la elegibilidad al recibir la solicitud de publicación.
- **Backend propio y Electron.** Compartir un manifiesto público desde una sola fuente para los artefactos del cliente, Electron y Firebase Functions. El asistente de **Settings → Server** usa el manifiesto incluido con la app para configurar el backend antes de que esté desplegado. Electron usa su copia autorizada para abrir las URLs de autorización compatibles con la instalación y mantiene el retorno local. La capacidad de conectar un proveedor depende de que el backend y la app soporten su método de conexión. [Aprovisionamiento](../client/src/lib/backendSetup.ts#L215) · [Recursos del instalador](../package.json#L155) · [Retorno de OAuth](../main.js#L109)
- **Autorización.** Para OAuth, los metadatos de configuración indican el proveedor y los parámetros públicos que requiere. Firebase emite y valida el estado firmado para la cuenta y el proveedor. Los callbacks existentes conservan sus rutas y delegan en el módulo correspondiente. Un proveedor que use otro método aporta su propia operación de conexión y validación con el mismo contrato de estado.
- **Credenciales.** Conservar las credenciales y los proyectos OSF existentes. Para futuros proveedores, guardar credenciales por cuenta y proveedor en documentos accesibles únicamente por el backend. Los secretos de aplicación se configuran en el backend propio. El cliente usa el catálogo para consultar el estado sin recibir credenciales nuevas. [Reglas y campos actuales](../api/firestore.rules#L4) · [Persistencia de credenciales](../api/functions/oauth/credential-store.js#L113)

## 5. Compatibilidad y despliegue

1. Desplegar primero Firebase Functions con el registro y la consulta nuevos, manteniendo los endpoints, callbacks, respuestas y campos que usan las versiones actuales de ExpBuilder.
2. Actualizar la app para usar la consulta del backend activo. Cuando el backend aún carece del catálogo, mantener el recorrido existente de Drive, Dropbox y OSF. Si el catálogo devuelve un error de autenticación, mostrarlo como tal.
3. Mantener los destinos y recibos existentes. Una reconexión permite reintentar sobre el destino registrado. Si hay una credencial vencida o el destino ya no está disponible, el error identifica la cuenta original y conserva los datos pendientes.
4. Verificar el aprovisionamiento en la app empaquetada y el flujo con un backend ya desplegado. El alcance conserva el contrato de **Run Locally** y la conservación de archivos remotos al borrar un experimento publicado.

## 6. Criterios de aceptación

| ID | Escenario | Resultado esperado |
| --- | --- | --- |
| AC-01 | Registrar un proveedor simulado para la prueba integral. | El proveedor aparece en Settings y en Publish cuando está conectado. Agregar su módulo, metadatos y entrada de registro basta para que los flujos comunes lo usen. |
| AC-02 | Conectar, desconectar y reconectar una cuenta desde la app. | El catálogo refleja el estado sin devolver secretos. El callback valida la cuenta y el proveedor. El asistente puede configurar el proveedor antes de desplegar Firebase. |
| AC-03 | Publicar y completar una sesión con un CSV y un adjunto en el proveedor simulado. | Firebase confirma el destino y el CSV. Results descarga el CSV verificado y permite abrir el adjunto. |
| AC-04 | Republicar entre proveedores mientras hay una sesión iniciada. | La sesión anterior usa su destino original para CSV, adjuntos y descarga. La nueva sesión recibe el destino recién confirmado. |
| AC-05 | Simular credenciales vencidas, fallo al preparar el destino y respuesta de escritura perdida. | El fallo de publicación conserva el destino confirmado. Una escritura incierta se reconcilia o queda pendiente según la capacidad del adaptador. |
| AC-06 | Probar alias admitidos, IDs desconocidos, referencias históricas y dos cuentas de ExpBuilder. | Los alias resuelven al registro correcto. Un ID desconocido, destino ambiguo o acceso de otra cuenta se rechaza antes de contactar al servicio. |
| AC-07 | Verificar Drive, Dropbox, OSF, una app y un backend con el contrato anterior, y Run Locally. | Funcionan las conexiones y destinos guardados, incluida la recuperación del borrado individual de OSF. El borrado de un experimento publicado conserva sus archivos remotos. |

Usar el arnés de Firebase emulado y proveedores HTTP simulados para la prueba integral. Ampliar las pruebas de contrato existentes con el nuevo adaptador de prueba, los casos de reconciliación y las regresiones de resultados. [Arnés integral](../api/persistence-e2e/harness.mjs) · [Contrato de proveedores](../api/persistence-e2e/provider-contract.test.mjs) · [Republicación](../api/persistence-e2e/storage-republication.e2e.mjs) · [Borrado individual de OSF](../api/persistence-e2e/osf-session-deletion.e2e.mjs)

## 7. Secuencia de implementación

1. **Registro común.** Registrar Drive, Dropbox y OSF con sus adaptadores actuales. Delegar en el registro la resolución de IDs, credenciales, CSV, adjuntos y operaciones de sesión. Verificar los contratos existentes antes de cambiar las rutas de publicación.
2. **Publicación y persistencia.** Delegar la preparación del destino y la interpretación de referencias históricas. Verificar la confirmación al publicar, la republicación, la descarga, los adjuntos y las rutas de mantenimiento.
3. **Catálogo y conexión en la app.** Incorporar el catálogo autenticado. Conectar Settings, Publish, la autorización en web y Electron y el asistente de backend propio. Verificar el recorrido con versiones anteriores.
4. **Prueba integral de extensibilidad.** Registrar el proveedor simulado y completar conexión, publicación, sesión, adjunto y descarga por los mismos puntos de entrada. Ejecutar las regresiones y documentar cómo se registra otro proveedor.
