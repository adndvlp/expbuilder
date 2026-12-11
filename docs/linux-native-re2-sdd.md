# SDD de empaquetado nativo de ExpBuilder para Linux x64

**Base del incidente** · ExpBuilder `2.6.1`, commit `78c8aef`, job `linux-x64` del 5 de diciembre de 2026.

**Estado** · Propuesta. El tarball de npm y la resolución del override se verificaron en una copia temporal. La recompilación y la instalación en Linux x64 quedan por verificar.

El objetivo es generar instaladores `.deb` y `.rpm` x64 que incluyan una versión de `re2` utilizable desde el Electron de ExpBuilder. La implementación puede comenzar con el override. El cierre técnico requiere un runner Linux x64 y entornos compatibles para instalar los dos formatos. La publicación de ExpBuilder se decide después de esa validación.

## Diagnóstico y decisión

El job ejecutó Ubuntu 26.04 con GCC 14.3 instalado y `CC=gcc-14` y `CXX=g++-14` en el entorno de empaquetado. Terminaron correctamente la instalación de dependencias y la compilación del cliente y de jsPsych. `@electron/rebuild` falló al compilar `re2` para Electron 43.2.0. La línea 229 del `raw_hash_set.h` incluido en el paquete introdujo directamente `bmi2intrin.h`, y la cabecera de GCC 14 rechazó esa inclusión. La invocación completa del compilador quedó fuera del log. Esta observación corrige la premisa de la SDD anterior sobre GCC 14. [Job fallido, paso de empaquetado](https://github.com/adndvlp/expbuilder/actions/runs/47482528693/job/145556613348#step:10:709) · [SDD anterior](linux-publish-gcc12-sdd.md)

El lockfile de la release resuelve `firebase-tools@15.28.1 → superstatic@10.0.0 → re2@1.26.1`. `re2` es opcional. Superstatic captura el fallo de carga y usa `RegExp` como alternativa, por lo que una ejecución exitosa de Firebase CLI puede ocultar que `re2` falta o tiene una ABI incompatible. ExpBuilder ejecuta el CLI incluido con su propio Electron mediante `ELECTRON_RUN_AS_NODE=1`. [Lockfile de la release](https://github.com/adndvlp/expbuilder/blob/78c8aef/package-lock.json) · [Arranque de Firebase en ExpBuilder](../server/backend-setup.js)

Se descargaron los tarballs de `re2@1.26.1` y `re2@1.27.2` y se verificó su integridad SHA-512 contra npm. El primero referencia Abseil `5650e9c` y contiene la inclusión que falla. El segundo referencia `2065f4d`, descendiente de la corrección `d851fdd`, y su código vendorizado carece de inclusiones directas de `bmi2intrin.h`. Su rango de Node admite la versión 22 del job y Node 24.18 de Electron 43.2.0. Los binarios que enumera el paquete cubren las ABI 127, 137 y 147. Electron 43 usa la ABI 148 y necesita una recompilación para ese destino. [Tarball 1.27.2](https://registry.npmjs.org/re2/-/re2-1.27.2.tgz) · [Historial de Abseil](https://github.com/abseil/abseil-cpp/compare/d851fdd768b27c02b3fb786fd0987faddd279ece...2065f4ded0558c6f89fee67c8e5228feb4eb960e) · [Electron 43.2.0](https://releases.electronjs.org/release/v43.2.0) · [Registro de ABI](https://github.com/nodejs/node/blob/main/doc/abi_version_registry.json)

La primera intervención es fijar `re2@1.27.2` bajo Firebase CLI y Superstatic. La validación inicial conserva Electron, electron-builder, la configuración de recompilación y el pin de GCC 14. Se conserva la integración actual de Firebase CLI con Electron. El parche manual queda reservado para un fallo reproducido que lo justifique.

## Implementación propuesta

### Resolución de dependencias

Agregar esta entrada al objeto `overrides` del [`package.json` raíz](../package.json) y regenerar `package-lock.json` con la versión de npm empleada para la validación.

```json
"firebase-tools": {
  "superstatic": {
    "re2": "1.27.2"
  }
}
```

1. Ejecutar `npm install --package-lock-only --ignore-scripts` y `npm ls --package-lock-only --all firebase-tools superstatic re2`. Revisar que Firebase CLI siga en `15.28.1`, Superstatic en `10.0.0` y `re2` resuelva a `1.27.2` como dependencia opcional.
2. Revisar el diff del lockfile. La prueba aislada cambió siete entradas de `node_modules`, incluidas la resolución de `re2`, `nan`, `install-artifact-from-github` y el árbol anidado de `node-gyp`. Cualquier cambio fuera de esa cadena requiere una explicación antes de validar el empaquetado.
3. Usar una instalación limpia con `npm ci` en el job Linux x64. En el checkout instalado, comprobar la versión y cargar el módulo nativo que resuelve Superstatic. Un `npm ci` exitoso por sí solo puede haber omitido una dependencia opcional cuyo script de instalación falló.

### Recompilación y empaquetado

Usar el paso **Build (no publish)** del [workflow existente](../.github/workflows/build.yml). Ejecutar una corrida sin publicación sobre un commit que contenga el override. Registrar imagen del runner, arquitectura, versiones de Node, npm y Electron, rutas y versiones de CC y CXX, y resolución instalada de `re2`. En la corrida fallida, `npm ci` precedía al pin de GCC 14. Si la instalación limpia omite `re2` o falla al compilarlo para Node, diagnosticar primero esa etapa antes de cambiar el orden del pin. Cuando falle la recompilación de Electron, usar `DEBUG=electron-rebuild` para obtener el diagnóstico detallado de `node-gyp`.

```bash
npm run build:electron -- --linux deb rpm --x64 --publish never
```

Verificar en el log que la recompilación procesa `re2` para Electron 43.2.0 y que termina correctamente. Guardar ambos instaladores y sus hashes SHA-256. Comprobar la arquitectura declarada dentro de cada paquete, `amd64` en Debian y `x86_64` en RPM. Ejecutar esta validación explícitamente antes de publicar. En la corrida fallida el job `test` se omitió y la publicación de `main` avanzó tras crear el tag. [Jobs de la corrida fallida](https://github.com/adndvlp/expbuilder/actions/runs/47482528693)

### Prueba de los instaladores

1. Instalar el `.deb` y el `.rpm` en entornos Linux x64 limpios y compatibles con su formato. Iniciar ExpBuilder en ambas instalaciones y revisar el log de arranque.
2. Con el Electron instalado y `ELECTRON_RUN_AS_NODE=1`, resolver Firebase CLI desde la aplicación empaquetada. Desde su contexto, resolver Superstatic y el `re2` que este carga. Confirmar versión `1.27.2`, ruta dentro de la instalación y ejecución de una coincidencia simple. Registrar `process.versions.electron`, `process.versions.modules`, la arquitectura y la ruta resuelta. Si la ruta apunta al checkout o la prueba usa un Node externo, el resultado no valida el instalador.
3. Ejecutar `firebase --version` con ese mismo Electron. Verificar además una operación funcional de Firebase desde ExpBuilder en un entorno de prueba, como iniciar el emulador de Hosting y comprobar una respuesta HTTP de un fixture local. La carga directa del addon sigue siendo la evidencia de que Superstatic dispone de RE2.
4. Ejecutar las pruebas existentes y los builds sin publicación de Windows x64, macOS x64 y ARM64, y Linux ARM64. El override comparte lockfile con esas plataformas. Cuando sea posible instalar cada artefacto, hacer el mismo smoke de arranque y Firebase CLI.

## Criterios de aceptación

| ID | Evidencia requerida |
| --- | --- |
| AC-01 | El tarball verificado contiene el código de `re2@1.27.2` y el lockfile resuelve esa versión por la cadena prevista. |
| AC-02 | `npm ci` termina en Linux x64 y el Node del job puede cargar el `re2` instalado que resuelve Superstatic. |
| AC-03 | `@electron/rebuild` recompila el módulo para Electron 43.2.0. El job sin publicación produce e identifica los instaladores `.deb` y `.rpm` x64. |
| AC-04 | Ambos instaladores arrancan y su Electron carga y ejecuta `re2@1.27.2` desde la instalación. |
| AC-05 | Firebase CLI devuelve su versión y completa una operación de prueba desde ExpBuilder con el runtime empaquetado. |
| AC-06 | Pasan las pruebas existentes y se registra el resultado de los builds de Windows, macOS y Linux ARM64. |

## Si la primera validación falla

Ubicar el fallo en la resolución, la instalación para Node, el rebuild para Electron o el arranque empaquetado. Si reaparece `bmi2intrin.h` en `raw_hash_set.h`, comprobar el paquete y la ruta efectiva que construye `@electron/rebuild`, junto con la integridad del tarball. Para un error nuevo, registrar el primer error de compilación antes de elegir otro cambio. Si resulta inviable avanzar con `1.27.2` y se confirma que la inclusión antigua sigue siendo el único bloqueo de `1.26.1`, evaluar un parche versionado e idempotente basado en [`d851fdd`](https://github.com/abseil/abseil-cpp/commit/d851fdd768b27c02b3fb786fd0987faddd279ece) y repetir los mismos criterios de aceptación.

## Entrega y release

Entregar el diff de manifiesto y lockfile, el enlace y el SHA del job sin publicación, el log de recompilación, los hashes de ambos instaladores y los resultados de instalación y smoke. Actualizar una vez validado el diagnóstico de la [SDD anterior](linux-publish-gcc12-sdd.md) con el resultado real de GCC 14 y del override.

Proponer `2.6.2` como release del arreglo para que los binarios nuevos tengan un tag propio. La autorización de release y el incremento de versión corresponden al despliegue posterior a la validación.
