import type { ComponentMetadata } from "../hooks/useComponentMetadata";
import { SURVEY_SIZE_KEYS } from "./components/SurveySizeFields";
import { isLikertEnabled } from "./sliderLikertConfig";
import type { TrialComponent } from "./types";

export function getMappedParameters(
  component: TrialComponent,
  metadata: ComponentMetadata,
) {
  const isLikert =
    component.type === "SliderResponseComponent" &&
    isLikertEnabled(component.config);
  return Object.entries(metadata.parameters)
    .filter(([key]) => {
      if (component.type === "SurveyComponent") {
        return !SURVEY_SIZE_KEYS.some((field) => field === key);
      }
      if (component.type === "SliderResponseComponent") {
        return (
          key !== "likert_mode" &&
          !(isLikert && (key === "step" || key === "labels"))
        );
      }
      if (component.type === "InputResponseComponent") {
        return !["input_label", "input_min", "input_max"].includes(key);
      }
      return true;
    })
    .map(([key, param]) => ({
      key,
      label:
        param.pretty_name ||
        key
          .replace(/_/g, " ")
          .replace(/\b\w/g, (letter) => letter.toUpperCase()),
      type: param.type,
    }));
}
