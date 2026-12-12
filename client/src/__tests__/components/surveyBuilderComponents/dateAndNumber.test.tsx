import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SurveyHarness } from "./testHarness";

const readSurvey = () => JSON.parse(screen.getByTestId("survey-json").textContent!);
const typeSelect = () => screen.getByRole("combobox", { name: "Question Type" });

function editLimit(label: "Minimum" | "Maximum", value: string) {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

describe("Survey Builder date and number questions", () => {
  it("creates native date and numeric questions and reopens their limits", () => {
    const { unmount } = render(<SurveyHarness initial={{ elements: [] }} />);
    fireEvent.click(screen.getByText("Add Question"));
    fireEvent.click(screen.getByText("Question 1"));
    fireEvent.change(typeSelect(), { target: { value: "text:date" } });
    expect(screen.getByText("Type: Date (calendar)")).toBeVisible();
    expect(screen.getByLabelText("Minimum")).toHaveAttribute("type", "date");
    editLimit("Minimum", "2024-02-01");
    editLimit("Maximum", "2024-02-29");
    fireEvent.click(screen.getByRole("checkbox", { name: "Required question" }));

    fireEvent.click(screen.getByText("Question 1"));
    fireEvent.click(screen.getByText("Add Question"));
    fireEvent.click(screen.getByText("Question 2"));
    fireEvent.change(typeSelect(), { target: { value: "text:number" } });
    editLimit("Minimum", "0");
    editLimit("Maximum", "8.25");
    editLimit("Maximum", "-1");
    expect(screen.getByRole("alert")).toHaveTextContent("Minimum must be less than or equal to maximum.");
    const saved = readSurvey();
    expect(saved.elements).toEqual([
      { type: "text", inputType: "date", name: "question1", title: "Question 1", isRequired: true, min: "2024-02-01", max: "2024-02-29" },
      { type: "text", inputType: "number", name: "question2", title: "Question 2", isRequired: false, min: 0, max: 8.25 },
    ]);

    unmount();
    render(<SurveyHarness initial={saved} />);
    fireEvent.click(screen.getByText("Question 1"));
    expect(typeSelect()).toHaveValue("text:date");
    expect(screen.getByLabelText("Maximum")).toHaveValue("2024-02-29");
    fireEvent.click(screen.getByText("Question 1"));
    fireEvent.click(screen.getByText("Question 2"));
    expect(typeSelect()).toHaveValue("text:number");
    expect(screen.getByLabelText("Minimum")).toHaveValue(0);
    expect(screen.getByLabelText("Maximum")).toHaveValue(8.25);
    editLimit("Minimum", "");
    expect(readSurvey().elements[1]).not.toHaveProperty("min");
    expect(readSurvey().elements[1].max).toBe(8.25);
  });

  it("removes incompatible limits while preserving imported question properties and surrounding pages", () => {
    const question = {
      type: "text",
      inputType: "number",
      name: "score",
      title: { default: "Score", es: "Puntuación", fr: "Note" },
      valueName: "result",
      isRequired: true,
      requiredIf: "{enabled} = true",
      visibleIf: "{enabled} = true",
      validators: [{ type: "expression", expression: "{result} > 0" }],
      step: 0.5,
      min: 0,
      max: 10,
      minValueExpression: "{lowerBound}",
    };
    const panel = { type: "panel", name: "panel", elements: [{ type: "boolean", name: "enabled" }] };
    const initial = {
      locale: "es-MX",
      pages: [{ name: "first", elements: [panel] }, { name: "second", elements: [question] }],
    };
    render(<SurveyHarness initial={initial} />);
    fireEvent.click(screen.getByText("Puntuación"));
    expect(typeSelect()).toHaveValue("text:number");
    editLimit("Maximum", "12");
    expect(readSurvey().pages[1].elements[0]).toEqual({ ...question, max: 12 });

    fireEvent.change(screen.getByPlaceholderText("Enter your question"), {
      target: { value: "Fecha de visita" },
    });
    fireEvent.change(typeSelect(), { target: { value: "text:date" } });
    expect(screen.getByLabelText("Minimum")).toHaveValue("");
    expect(screen.getByLabelText("Maximum")).toHaveValue("");
    const { min, max, minValueExpression, ...remaining } = question;
    expect(readSurvey()).toEqual({
      ...initial,
      pages: [initial.pages[0], {
        ...initial.pages[1],
        elements: [{
          ...remaining,
          inputType: "date",
          title: { ...question.title, es: "Fecha de visita" },
        }],
      }],
    });
    editLimit("Minimum", "2024-02-01");
    fireEvent.change(typeSelect(), { target: { value: "text" } });
    expect(readSurvey().pages[1].elements[0]).not.toHaveProperty("inputType");
    expect(readSurvey().pages[1].elements[0]).not.toHaveProperty("min");
  });
});
