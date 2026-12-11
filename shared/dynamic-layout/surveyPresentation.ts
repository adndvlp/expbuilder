/**
 * Presentación del alto fijo de SurveyComponent (§5.2 del SDD
 * trialdesigner-survey-sizing-sdd).
 *
 * El módulo `survey.ts` (resolveSurveyLayout) sigue siendo una función pura
 * sin acceso a `document`. Este módulo hermano instala UNA única hoja de
 * estilos identificable en el `ownerDocument` y expone el atributo con el que
 * los renderizadores marcan el host cuando el Survey tiene alto explícito.
 *
 * - El CSS es estático (sin interpolación de datos) y viaja dentro del bundle.
 * - Ninguna regla se aplica sin el atributo: el plugin-survey independiente,
 *   el Survey Builder y los Surveys en Auto quedan intactos.
 * - Al volver a Auto el atributo se retira y las reglas dejan de aplicar.
 * - La caja explícita (survey_height) tiene precedencia sobre la decisión de
 *   presentación `fitToContainer:false` del JSON: se asegura la superficie
 *   mediante este CSS encapsulado sin mutar el modelo ni el JSON.
 */
export const SURVEY_HEIGHT_ATTRIBUTE = "data-expbuilder-survey-height";
export const SURVEY_HEIGHT_FIXED = "fixed";

const SURVEY_SIZING_STYLE_ID = "expbuilder-survey-sizing-styles";

const SURVEY_SIZING_CSS = `
/* ExpBuilder Survey sizing — alto fijo (SDD trialdesigner-survey-sizing §5.2).
   Solo afecta a hosts marcados con ${SURVEY_HEIGHT_ATTRIBUTE}="${SURVEY_HEIGHT_FIXED}". */

/* 1. La raíz rellena la caja de alto fijo. Con fitToContainer (por defecto)
      la raíz ya recibe height:100% del CSS de la biblioteca; min-height cubre
      también el caso fitToContainer:false sin sobrescribir el modelo. La raíz
      puede crecer con el contenido: el scroll principal vive en el scroller
      nativo (fitToContainer) o en la caja exterior. */
.jspsych-survey-container[${SURVEY_HEIGHT_ATTRIBUTE}="${SURVEY_HEIGHT_FIXED}"] > .sd-root-modern {
  min-height: 100%;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
}

/* El scroller nativo también recibe el desborde horizontal. Sin
   fitToContainer este wrapper no existe y la caja exterior conserva el scroll. */
.jspsych-survey-container[${SURVEY_HEIGHT_ATTRIBUTE}="${SURVEY_HEIGHT_FIXED}"] > .sd-root-modern > .sv-scroll__wrapper > .sv-scroll__scroller {
  overflow-x: auto;
}

/* 2. Cadena de altura resoluble: los wrappers intermedios transmiten el
      espacio disponible mediante flex de columna. Las preguntas conservan su
      tamaño natural (no se estiran tarjetas ni controles).
      a) .sd-root-modern__wrapper: con fitToContainer vive dentro de
         .sv-scroll__container; sin fitToContainer cuelga de la raíz.
      b) form y .sd-container-modern completan la cadena hasta
         .sv-components-row, que ya es flex-row de la biblioteca.
      c) .sd-body llena la columna expandible y la navegación inferior usa el
         espacio sobrante. */
.jspsych-survey-container[${SURVEY_HEIGHT_ATTRIBUTE}="${SURVEY_HEIGHT_FIXED}"] .sv-scroll__container > .sd-root-modern__wrapper,
.jspsych-survey-container[${SURVEY_HEIGHT_ATTRIBUTE}="${SURVEY_HEIGHT_FIXED}"] > .sd-root-modern > .sd-root-modern__wrapper {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
}

.jspsych-survey-container[${SURVEY_HEIGHT_ATTRIBUTE}="${SURVEY_HEIGHT_FIXED}"] .sd-root-modern__wrapper > form {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
}

.jspsych-survey-container[${SURVEY_HEIGHT_ATTRIBUTE}="${SURVEY_HEIGHT_FIXED}"] form > .sd-container-modern {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
}

.jspsych-survey-container[${SURVEY_HEIGHT_ATTRIBUTE}="${SURVEY_HEIGHT_FIXED}"] .sd-container-modern > .sv-components-row {
  flex-grow: 1;
}

.jspsych-survey-container[${SURVEY_HEIGHT_ATTRIBUTE}="${SURVEY_HEIGHT_FIXED}"] .sv-components-column--expandable > .sd-body {
  flex-grow: 1;
  display: flex;
  flex-direction: column;
}

/* 3. La navegación inferior (y la barra de progreso inferior si existe)
      ocupa el espacio sobrante entre el contenido y el fondo de la caja.
      Con contenido largo el margen automático se resuelve a 0 y el orden
      nativo se conserva. */
.jspsych-survey-container[${SURVEY_HEIGHT_ATTRIBUTE}="${SURVEY_HEIGHT_FIXED}"] .sd-body > .sv-components-container-contentBottom {
  margin-block-start: auto;
}
`;

/**
 * Instala la hoja de estilos compartida una única vez por documento.
 * Invocar antes de renderizar la primera instancia. Sin dependencias de
 * `document` global: el renderizador pasa su ownerDocument.
 */
export function ensureSurveySizingStyles(ownerDocument: Document): void {
  if (ownerDocument.getElementById(SURVEY_SIZING_STYLE_ID)) return;
  const style = ownerDocument.createElement("style");
  style.id = SURVEY_SIZING_STYLE_ID;
  style.textContent = SURVEY_SIZING_CSS;
  ownerDocument.head.appendChild(style);
}
