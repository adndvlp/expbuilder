import type { ChoiceField, ChoiceItem, Question } from "./types";

type Props = {
  questions: Question[];
  updateQuestion: (index: number, updates: Partial<Question>) => void;
};

export const useChoiceActions = ({ questions, updateQuestion }: Props) => {
  const addChoice = (index: number) => {
    const currentChoices = questions[index].choices || [];
    const newChoice: ChoiceItem = {
      value: "", // El value será el mismo que el text
      text: "",
      imageLink: "",
    };
    updateQuestion(index, { choices: [...currentChoices, newChoice] });
  };

  const updateChoice = (
    questionIndex: number,
    choiceIndex: number,
    field: ChoiceField,
    value: string,
  ) => {
    const currentChoices = [...(questions[questionIndex].choices || [])];
    const choice = currentChoices[choiceIndex];
    if (choice === undefined) return;

    const current =
      typeof choice === "string"
        ? { value: choice, text: choice, imageLink: "" }
        : choice;
    currentChoices[choiceIndex] = {
      ...current,
      [field]: value,
      ...(field === "text" && { value }),
    };
    updateQuestion(questionIndex, { choices: currentChoices });
  };

  const removeChoice = (questionIndex: number, choiceIndex: number) => {
    const currentChoices = [...(questions[questionIndex].choices || [])];
    currentChoices.splice(choiceIndex, 1);
    updateQuestion(questionIndex, { choices: currentChoices });
  };
  return { addChoice, updateChoice, removeChoice };
};
