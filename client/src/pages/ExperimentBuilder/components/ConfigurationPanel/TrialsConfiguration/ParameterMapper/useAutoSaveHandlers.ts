import React from "react";
import { ColumnMappingEntry, Parameter } from ".";
import type { ParameterMapperProps } from "./types";
import { compileButtonDesign } from "../../../../utils/htmlBuilderFragment/buttonDesign";

type Props = {
  parameters: Parameter[];
  setColumnMapping: React.Dispatch<
    React.SetStateAction<Record<string, ColumnMappingEntry>>
  >;
  onSave?: ParameterMapperProps["onSave"];
  onSaveMapping?: ParameterMapperProps["onSaveMapping"];
  currentHtmlKey: string;
  htmlParameterValue: unknown;
  currentButtonKey: string;
  currentSurveyKey: string;
};

export default function useAutoSaveHandlers({
  currentHtmlKey,
  htmlParameterValue,
  parameters,
  setColumnMapping,
  currentButtonKey,
  currentSurveyKey,
  onSave,
  onSaveMapping,
}: Props) {
  const mounted = React.useRef(false);
  React.useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const handleHtmlChange = (htmlValue: string) => {
    if (currentHtmlKey) {
      const param = parameters.find((p) => p.key === currentHtmlKey);
      const isHtmlArray = param?.type === "html_string_array";
      const otherItems = Array.isArray(htmlParameterValue)
        ? htmlParameterValue.slice(1)
        : [];
      const newValue = {
        source: "typed" as const,
        value: isHtmlArray ? [htmlValue, ...otherItems] : htmlValue,
      };

      setColumnMapping((prev) => ({
        ...prev,
        [currentHtmlKey]: newValue,
      }));

      return onSave?.(currentHtmlKey, newValue);
    }
  };

  const handleButtonHtmlChange = (htmlTemplate: string) => {
    if (!currentButtonKey) return;
    const design = compileButtonDesign(htmlTemplate);
    if (!design) {
      throw new Error("Add at least one button to the template.");
    }

    const entries: Record<string, ColumnMappingEntry> = {
      [currentButtonKey]: {
        source: "typed",
        value: design.template,
        ...(design.buttonDesign && { buttonDesign: design.buttonDesign }),
      },
    };
    if (parameters.some((p) => p.key === "choices"))
      entries.choices = { source: "typed", value: design.choices };

    const apply = () => setColumnMapping((prev) => ({ ...prev, ...entries }));
    if (onSaveMapping) {
      return onSaveMapping(entries).then((result) => {
        if (result !== false && mounted.current) apply();
        return result;
      });
    }
    apply();
    if (!onSave) return;
    return (async () => {
      for (const [key, entry] of Object.entries(entries)) {
        if (await onSave(key, entry) === false) return false;
      }
    })();
  };

  const handleSurveyChange = (surveyJson: object) => {
    if (currentSurveyKey) {
      const newValue = { source: "typed" as const, value: surveyJson };

      setColumnMapping((prev) => ({
        ...prev,
        [currentSurveyKey]: newValue,
      }));

      onSave?.(currentSurveyKey, newValue);
    }
  };

  return { handleHtmlChange, handleButtonHtmlChange, handleSurveyChange };
}
