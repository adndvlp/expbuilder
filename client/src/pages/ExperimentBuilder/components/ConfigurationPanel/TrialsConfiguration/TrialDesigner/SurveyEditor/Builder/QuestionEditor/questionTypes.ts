import { isDateOrNumberInput } from "../../../../../../../../../../../shared/dynamic-layout/responseInput";
import type { Question } from "../types";

export const questionTypes = [
  { value: "text", label: "Text Input" },
  { value: "text:date", label: "Date (calendar)" },
  { value: "text:number", label: "Number" },
  { value: "comment", label: "Long Text" },
  { value: "radiogroup", label: "Single Choice" },
  { value: "checkbox", label: "Multiple Choice" },
  { value: "dropdown", label: "Dropdown" },
  { value: "imagepicker", label: "Image Picker" },
  { value: "rating", label: "Rating Scale" },
  { value: "boolean", label: "Yes/No" },
  { value: "image", label: "Image/Video Display" },
  { value: "html", label: "Custom HTML" },
];

export function getQuestionType(question: Question) {
  const inputType = question.type === "text" ? question.inputType : undefined;
  const value = inputType && inputType !== "text"
    ? `text:${inputType}`
    : question.type;
  return questionTypes.find((option) => option.value === value) ?? {
    value,
    label: inputType ? `Text Input (${inputType})` : question.type,
    imported: true,
  };
}

export function getBoundedInputType(question: Question) {
  return question.type === "text" && isDateOrNumberInput(question.inputType)
    ? question.inputType
    : undefined;
}

export function changeQuestionType(
  question: Question,
  value: string,
): Partial<Question> {
  const [type, inputType] = value.split(":");
  const previousInput = question.type === "text" ? question.inputType : undefined;
  const previousBounded = isDateOrNumberInput(previousInput) || previousInput === "range";
  const compatibleBounds = previousInput === "range" && inputType === "number";
  return {
    type,
    inputType,
    ...((previousBounded || isDateOrNumberInput(inputType)) && !compatibleBounds && {
      min: undefined,
      max: undefined,
      minValueExpression: undefined,
      maxValueExpression: undefined,
    }),
  };
}
