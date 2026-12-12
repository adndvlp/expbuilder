import { positionElement } from "../layout/domLayout";
import { createHtmlResponseCapture } from "../../runtime/htmlResponseCapture.js";
import { bindSurveyHtmlResponses } from "../../runtime/surveyHtmlResponses.js";
import "survey-js-ui";
import { ParameterType } from "jspsych";
import {
  AnswerRequiredError,
  Model,
  QuestionImagePickerModel,
  type ImageItemValue,
} from "survey-core";
import { getResponseRT } from "../utils/PrecisionTiming";
import {
  resolveSurveyDefinition,
  resolveSurveyLayout,
} from "../../../shared/dynamic-layout/survey";
import {
  ensureSurveySizingStyles,
  SURVEY_HEIGHT_ATTRIBUTE,
  SURVEY_HEIGHT_FIXED,
} from "../../../shared/dynamic-layout/surveyPresentation";

var version = "4.0.0";

const info = {
  name: "SurveyjsComponent",
  version,
  parameters: {
    name: {
      type: ParameterType.STRING,
      default: undefined,
    },
    /**
     *
     * A SurveyJS-compatible JavaScript object that defines the survey (we refer to this as the survey 'JSON'
     * for consistency with the SurveyJS documentation, but this parameter should be a JSON-compatible
     * JavaScript object rather than a string). If used with the `survey_function` parameter, the survey
     * will initially be constructed with this object and then passed to the `survey_function`. See
     * the [SurveyJS JSON documentation](https://surveyjs.io/form-library/documentation/design-survey/create-a-simple-survey#define-a-static-survey-model-in-json) for more information.
     *
     */
    survey_json: {
      type: ParameterType.OBJECT,
      default: {},
    },
    /**
     *
     * A function that receives a SurveyJS survey object as an argument. If no `survey_json` is specified, then
     * the function receives an empty survey model and must add all pages/elements to it. If a `survey_json`
     * object is provided, then this object forms the basis of the survey model that is passed into the `survey_function`.
     * See the [SurveyJS JavaScript documentation](https://surveyjs.io/form-library/documentation/design-survey/create-a-simple-survey#create-or-change-a-survey-model-dynamically) for more information.
     *
     */
    survey_function: {
      type: ParameterType.FUNCTION,
      default: null,
    },
    /**
     * A function that can be used to validate responses. This function is called whenever the SurveyJS `onValidateQuestion`
     * event occurs. (Note: it is also possible to add this function to the survey using the `survey_function` parameter -
     * we've just added it as a parameter for convenience).
     */
    validation_function: {
      type: ParameterType.FUNCTION,
      default: null,
    },
    /**
     * The minimum width of the survey container. This is applied as a CSS `min-width` property to the survey container element.
     * Note that the width of the survey can also be controlled using SurveyJS parameters within the `survey_json` object (e.g., `widthMode`, `width`, `fitToContainer`).
     */
    min_width: {
      type: ParameterType.STRING,
      default: "min(100cqw, 800px)",
    },
    survey_width: {
      type: ParameterType.INT,
      default: null,
      pretty_name: "Width",
      description: "Explicit survey width in logical scene pixels. Null uses automatic width.",
    },
    survey_height: {
      type: ParameterType.INT,
      default: null,
      pretty_name: "Height",
      description: "Explicit survey height in logical scene pixels. Null uses automatic height.",
    },
    /** Position coordinates for the survey. x and y range from -100 to 100 around the presentation area center. */
    coordinates: {
      type: ParameterType.OBJECT,
      default: { x: 0, y: 0 },
    },
    /** Z-index for layering (higher values appear on top) */
    zIndex: {
      type: ParameterType.INT,
      pretty_name: "Z-Index",
      default: 0,
      description: "Layer order - higher values render on top of lower values",
    },
  },
  data: {
    /** An object containing the response to each question. The object will have a separate key (identifier) for each question. If the `name` parameter is defined for the question (recommended), then the response object will use the value of `name` as the key for each question. If any questions do not have a name parameter, their keys will named automatically, with the first unnamed question recorded as `question1`, the second as `question2`, and so on. The response type will depend on the question type. This will be encoded as a JSON string when data is saved using the `.json()` or `.csv()` functions. */
    response: {
      type: ParameterType.OBJECT,
    },
    /** The response time in milliseconds for the participant to make a response. The time is measured from when the questions first appear on the screen until the participant's response(s) are submitted. */
    rt: {
      type: ParameterType.FLOAT,
    },
  },
  // prettier-ignore
  citations: {
    "apa": "de Leeuw, J. R., Gilbert, R. A., & Luchterhandt, B. (2023). jsPsych: Enabling an Open-Source Collaborative Ecosystem of Behavioral Experiments. Journal of Open Source Software, 8(85), 5351. https://doi.org/10.21105/joss.05351 ",
    "bibtex": '@article{Leeuw2023jsPsych, 	author = {de Leeuw, Joshua R. and Gilbert, Rebecca A. and Luchterhandt, Bj{\\" o}rn}, 	journal = {Journal of Open Source Software}, 	doi = {10.21105/joss.05351}, 	issn = {2475-9066}, 	number = {85}, 	year = {2023}, 	month = {may 11}, 	pages = {5351}, 	publisher = {Open Journals}, 	title = {jsPsych: Enabling an {Open}-{Source} {Collaborative} {Ecosystem} of {Behavioral} {Experiments}}, 	url = {https://joss.theoj.org/papers/10.21105/joss.05351}, 	volume = {8}, }  '
  },
};

/**
 * SurveyComponent - handles SurveyJS integration
 * Stores response data internally, exposes via getters
 */
class SurveyjsComponent {
  private jsPsych: any;
  private survey: Model | null = null;
  private response: any = {};
  private rt: number = 0;
  private startTime: number = 0;
  private timing: any = null;
  private htmlResponses?: ReturnType<typeof bindSurveyHtmlResponses>;

  constructor(jsPsych: any) {
    this.jsPsych = jsPsych;
  }

  static info = info;

  render(display_element: HTMLElement, trial: any, onResponse?: () => void) {
    this.timing = trial.__timing || null;
    const layout = resolveSurveyLayout(trial);

    // Create survey container with coordinates
    const surveyContainer = document.createElement("div");
    surveyContainer.id = "jspsych-survey-surveyjs-container";
    surveyContainer.style.position = "absolute";
    surveyContainer.style.zIndex = String(trial.zIndex ?? 0);
    Object.assign(surveyContainer.style, layout.containerStyle);

    positionElement(surveyContainer, trial.coordinates);
    surveyContainer.style.transform = "translate(-50%, -50%)";

    display_element.appendChild(surveyContainer);

    if (
      JSON.stringify(trial.survey_json) === "{}" &&
      trial.survey_function === null
    ) {
      console.error(
        "Survey plugin warning: you must define the survey using a non-empty JSON object and/or a survey function.",
      );
    }

    const { definition, theme } = resolveSurveyDefinition(trial.survey_json);
    this.survey = new Model(definition);
    if (layout.width !== null) this.survey.widthMode = "responsive";
    if (
      trial.survey_function !== null &&
      typeof trial.survey_function === "function"
    ) {
      trial.survey_function(this.survey);
    }

    if (theme) this.survey.applyTheme(theme);
    this.htmlResponses = bindSurveyHtmlResponses(
      this.survey, surveyContainer.ownerDocument, createHtmlResponseCapture,
    );
    this.survey.onValidateQuestion.add((_sender, { question, errors }) => {
      if (!(question instanceof QuestionImagePickerModel)) return;
      const choices = question.visibleChoices as ImageItemValue[];
      if (
        choices.some((choice) => choice.imageLink?.trim() && !choice.contentNotLoaded)
      ) return;

      // SurveyJS disables choices with unavailable media. An empty picker
      // cannot provide a required answer, so let the survey continue.
      const requiredError = errors.findIndex(
        (error) => error instanceof AnswerRequiredError,
      );
      if (requiredError !== -1) errors.splice(requiredError, 1);
    });
    if (
      trial.validation_function &&
      typeof trial.validation_function === "function"
    ) {
      this.survey.onValidateQuestion.add(trial.validation_function);
    }
    this.survey.onComplete.add((sender: any, options: any) => {
      const all_questions = sender.getAllQuestions();
      const data_names = Object.keys(sender.data);
      for (const question of all_questions) {
        if (!data_names.includes(question.name)) {
          sender.mergeData({ [question.name]: question.defaultValue ?? null });
        }
      }
      this.rt = getResponseRT({ start_time: this.startTime }, this.timing);
      this.response = sender.data;

      // Call onResponse callback to finish the trial
      if (onResponse && typeof onResponse === "function") {
        onResponse();
      }
    });
    const surveyHost = document.createElement("div");
    surveyHost.classList.add("jspsych-survey-container");
    surveyHost.style.textAlign = "initial";
    Object.assign(surveyHost.style, layout.hostStyle);
    // F2: misma política visual validada en F1 para el diseñador (§5.2 del SDD).
    // Una única hoja compartida por documento, instalada antes del primer
    // render de SurveyJS; el atributo activa las reglas de alto fijo
    // exclusivamente cuando Height es explícito (Auto no lo asigna).
    ensureSurveySizingStyles(surveyHost.ownerDocument);
    if (layout.height !== null) {
      surveyHost.setAttribute(SURVEY_HEIGHT_ATTRIBUTE, SURVEY_HEIGHT_FIXED);
    }
    surveyContainer.appendChild(surveyHost);
    this.survey.render(surveyHost);
    if (this.timing) {
      this.timing.onStart((timestamp: number) => {
        this.startTime = timestamp;
      });
    } else {
      this.startTime = performance.now();
    }
  }

  getResponse() {
    return this.response;
  }

  getRT() {
    return this.rt;
  }

  getSurvey() {
    return this.survey;
  }

  /** True once the survey has been submitted and response data is available */
  isValid(_trial: any): boolean {
    return (
      this.response !== null &&
      typeof this.response === "object" &&
      Object.keys(this.response).length > 0
    );
  }

  destroy() {
    this.htmlResponses?.destroy();
    this.htmlResponses = undefined;
  }
}

export { SurveyjsComponent as default };
