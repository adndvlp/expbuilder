# SDD de cierre y exportación en la prueba E2E pública

**Estado** · Propuesta para `bug-fix` a partir de `2baed6f`. La corrección se probó en una copia temporal y queda por aplicar en la rama. La evidencia actual permite implementar el cambio. El resultado del workflow completo sigue pendiente.

El objetivo es que la prueba pública complete una sesión, confirme la exportación y recupere el CSV mediante los emuladores y proveedores simulados. Con la suite en verde, el workflow de escritorio podrá volver a comprobar el empaquetado de Linux x64.

## Diagnóstico

El test `browser-journey.e2e.test.js` publicó el experimento de prueba, lo reanudó y completó sus ramas. En el último paso agotó el tiempo de espera del mensaje «Experiment complete. Thank you!». El mismo fallo se registró en `main` antes del override de `re2`. [Job en `main`](https://github.com/adndvlp/expbuilder/actions/runs/48609743456/job/149378508484) · [Job en `bug-fix`](https://github.com/adndvlp/expbuilder/actions/runs/48726022881/job/149783612359) · [Prueba del navegador](../__tests__/browser-journey.e2e.test.js)

En la reproducción aislada, `completeSession` devolvió HTTP 202 y `sessionStatus` siguió devolviendo la exportación como `pending`. El emulador registró `Failed to determine service account email` en `enqueueSessionExport`. `firebase-admin@11.9.0` intentaba resolver credenciales de Google para una tarea que debía enviarse al emulador local de Cloud Tasks. El navegador siguió mostrando «Saving your data…» mientras esperaba la confirmación. [Cierre de sesión](../api/functions/experiment/sessions/handlers/complete-session.js) · [Encolado de la exportación](../api/functions/experiment/sessions/export/dispatch.js) · [Confirmación en el navegador](../client/src/pages/ExperimentBuilder/components/Timeline/ExperimentCode/services/publicExportStatusCode.ts)

Firebase Admin incorporó `CLOUD_TASKS_EMULATOR_HOST` en `12.4.0` y corrigió la búsqueda de credenciales al encolar tareas en el emulador en `13.2.0`. El SDK y las versiones de Functions se deben actualizar en conjunto para satisfacer sus dependencias de pares. [Notas de Firebase Admin](https://firebase.google.com/support/release-notes/admin/node#version_1320_-_05_march_2025) · [Emulación de colas de tareas](https://firebase.google.com/docs/functions/local-emulator#instrument-your-app-for-task-queue-functions-emulation)

## 1. Actualizar el SDK de Functions

Fijar en [`api/functions/package.json`](../api/functions/package.json) las versiones que pasaron la prueba aislada y regenerar [`api/functions/package-lock.json`](../api/functions/package-lock.json) con Node 22. Este manifiesto también se distribuye en los recursos de ExpBuilder y se usa al instalar el backend. [Configuración de empaquetado](../package.json)

| Paquete | Versión comprobada | Motivo |
| --- | --- | --- |
| `firebase-admin` | `13.10.0` | Usa el emulador de Tasks y contiene la corrección de credenciales. |
| `firebase-functions` | `6.6.0` | Admite Firebase Admin 13 en sus dependencias de pares. |
| `firebase-functions-test` | `3.5.0` | Admite la combinación anterior en las dependencias de desarrollo. |

Agregar un override de `@firebase/database-types@1.0.22` bajo `firebase-admin`. La resolución sin el override seleccionó `@firebase/database-types@1.0.23`, que introdujo `@firebase/util@1.15.4` con requisito Node `>=24.12.0`. La resolución comprobada utilizó `@firebase/util@1.15.3`, compatible con Node 22. Revisar el override al actualizar Firebase y retirarlo cuando la resolución limpia vuelva a ser compatible con Node 22.

```json
{
  "overrides": {
    "firebase-admin": {
      "@firebase/database-types": "1.0.22"
    }
  }
}
```

Regenerar el lockfile con `npm install --prefix api/functions --package-lock-only --ignore-scripts --engine-strict` y revisar el diff. La comprobación debe usar Node 22, el runtime declarado por Cloud Functions.

## 2. Aislar la prueba pública de la configuración local

Usar `demo-expbuilder-browser` como `PROJECT_ID` en el [helper compartido](../__tests__/helpers/cloud-env.js). La prueba de proveedores y la de navegador deben usar el mismo identificador para Auth, Firestore, Functions y el espacio de nombres de Realtime Database. Los endpoints de datos deben apuntar a los emuladores en `127.0.0.1` y los endpoints de almacenamiento a los proveedores simulados. Ejecutar la prueba con la configuración local del proyecto demo.

El test debe comprobar el mensaje final, la sesión y las filas del CSV. Si se agota la espera del cierre, incluir el estado visible del navegador, los códigos HTTP de `completeSession` y `sessionStatus`, el estado de exportación y el fragmento pertinente del log de `enqueueSessionExport` o `processSessionExportTask`. Limitar el diagnóstico a estos campos para evitar imprimir credenciales, tokens o contenidos del CSV. El cierre debe atravesar el encolado y el procesamiento del emulador.

## 3. Validar el cambio y retomar Linux x64

Ejecutar las comprobaciones desde una instalación limpia con Node 22 y JDK 21, como en CI. El script `test:e2e:cloud` ejecuta las pruebas de proveedores y navegador.

```bash
npm ci --prefix api/functions --engine-strict
npm ls --prefix api/functions firebase-admin firebase-functions firebase-functions-test @firebase/database-types @firebase/util
npm test --prefix api/functions -- --runInBand
npm run test:e2e:cloud
```

| Criterio | Evidencia |
| --- | --- |
| AC-01 | `npm ci --engine-strict` termina en Node 22 y el árbol instalado coincide con el lockfile. |
| AC-02 | Pasan las pruebas de Functions y las E2E de proveedores con el proyecto demo. |
| AC-03 | El navegador reanuda la sesión y completa sus ramas. El emulador procesa la tarea de exportación, aparece el mensaje final y el CSV contiene las filas esperadas. |
| AC-04 | El workflow manual de escritorio pasa `Run all tests` y ejecuta `Build (no publish)` para el mismo commit. La verificación posterior de `re2` y de los instaladores `.deb` y `.rpm` x64 sigue los criterios de la SDD de empaquetado. |

La reproducción local usó un proyecto demo, el Chromium instalado en macOS y un límite de diagnóstico de 45 segundos para el cierre. Con `firebase-admin@11.9.0` la exportación quedó pendiente y el log mostró el error de credenciales. Con la combinación propuesta, la prueba completó la sesión y recuperó el CSV. También pasaron las 143 suites de Functions con 922 pruebas. Quedan por verificar el E2E completo en CI y los instaladores del commit corregido. [Workflow de escritorio](../.github/workflows/build.yml) · [SDD de empaquetado Linux x64](linux-native-re2-sdd.md)

## Entrega

Entregar el cambio de dependencias y el aislamiento de pruebas en un commit revisable. Registrar el SHA y el enlace de la corrida sin publicación. La aprobación de la release de escritorio requiere la suite completa y las pruebas de instalación de la SDD de empaquetado.
