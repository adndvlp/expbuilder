import {
  getComponentMediaField,
  mediaLocation,
  readMediaBinding,
  resolveBoundMedia,
  validateButtonImages,
} from "../../../../../utils/codegen/mediaFields";
import { prepareHtmlForRender } from "../../../../../utils/htmlBuilderFragment/prepare";
import type { HtmlFragmentIdentity } from "../../../../../utils/htmlBuilderFragment/format";
import { resolveSurveyImageColumns } from "../../utils/surveyImageLinks";

// Helper para procesar componentes - remover valores undefined/null y mapear archivos
export function processDynamicComponents(
  components: any[],
  row: Record<string, any> | undefined,
  uploadedFiles: any[],
  location?: { trial: string; row?: number },
  htmlScope: HtmlFragmentIdentity = [],
) {
  if (!Array.isArray(components)) return components;

  return components.map((comp: any, index) => {
    if (!comp || typeof comp !== "object") return comp;

    const processedComp = { ...comp };

    // Procesar cada propiedad que está en formato {source, value}
    // y extraer el valor real
    Object.keys(processedComp).forEach((prop) => {
      // Ignorar type y propiedades estructurales
      if (prop === "type") {
        return;
      }

      const propValue = processedComp[prop];
      if (
        getComponentMediaField(comp.type, prop) ||
        (comp.type === "HtmlComponent" && prop === "stimulus")
      ) {
        processedComp[prop] = readMediaBinding(propValue, row);
        return;
      }

      // Si la propiedad está en formato {source, value}, procesarla
      if (
        propValue &&
        typeof propValue === "object" &&
        "source" in propValue &&
        "value" in propValue
      ) {
        const { source, value } = propValue;

        // Si es CSV y hay row, resolver la columna
        if (source === "csv" && row) {
          if (Array.isArray(value)) {
            // Si el valor es un array, mapear cada elemento
            const resolved = value.map((item) => {
              if (typeof item === "string" && row[item] !== undefined) {
                return row[item];
              }
              return item;
            });
            processedComp[prop] = resolved;
          } else if (typeof value === "string" && row[value] !== undefined) {
            // Si el valor es string y existe como columna en el CSV, resolverlo
            // Para choices, mantenerlo como array (requerido por jsPsych)
            const resolvedValue = row[value];
            if (prop === "choices") {
              processedComp[prop] = [resolvedValue];
            } else {
              processedComp[prop] = resolvedValue;
            }
          } else if (typeof value === "string") {
            // Si el valor es string pero no existe en row
            console.warn(
              `CSV source for ${prop} but column "${value}" not found in row`,
            );
            if (prop === "choices") {
              processedComp[prop] = [value];
            }
          }
        } else if (source === "typed") {
          // Si es typed, usar el valor directamente
          processedComp[prop] = value;
        }
      }
    });

    // button_html se erradicó de ButtonResponseComponent: eliminar siempre
    // para migrar trials antiguos que aún lo tengan guardado.
    if ("button_html" in processedComp) {
      delete processedComp.button_html;
    }

    if (comp.type === "ButtonResponseComponent") {
      validateButtonImages(
        processedComp.choices,
        uploadedFiles,
        mediaLocation(
          location,
          `${processedComp.name || comp.type}.choices`,
          comp.choices,
        ),
      );
    }

    if (comp.type === "HtmlComponent" && "stimulus" in processedComp) {
      processedComp.stimulus = prepareHtmlForRender(
        processedComp.stimulus,
        uploadedFiles,
        mediaLocation(
          location,
          `${processedComp.name || comp.type}.stimulus`,
          comp.stimulus,
        ),
        undefined,
        [...htmlScope, index, "stimulus"],
      );
    }

    if (processedComp.type === "SurveyComponent" && processedComp.survey_json) {
      processedComp.survey_json = resolveSurveyImageColumns(
        processedComp.survey_json,
        row,
        uploadedFiles,
        undefined,
        mediaLocation(
          location,
          `${processedComp.name || comp.type}.survey_json`,
          comp.survey_json,
        ),
        location?.row,
        [...htmlScope, index, "survey_json"],
      );
    }

    for (const [key, value] of Object.entries(processedComp)) {
      const field = getComponentMediaField(comp.type, key);
      if (field) {
        processedComp[key] = resolveBoundMedia(
          value,
          uploadedFiles,
          field,
          mediaLocation(
            location,
            `${processedComp.name || comp.type}.${key}`,
            comp[key],
          ),
        );
      }
    }

    return processedComp;
  });
}
