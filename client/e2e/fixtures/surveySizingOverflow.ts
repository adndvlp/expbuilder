export const surveyOverflowSize = { width: 420, height: 520 };

export function surveyOverflowFixture(fitToContainer: boolean) {
  return {
    fitToContainer,
    elements: [
      {
        type: "html",
        name: fitToContainer ? "wide-fit" : "wide-no-fit",
        html: `<div style="display:flex;justify-content:space-between;width:960px">
          <button type="button">Wide start</button>
          <button type="button">Wide end</button>
        </div>`,
      },
      ...Array.from({ length: 5 }, (_, index) => ({
        type: "text",
        name: `filler-${index + 1}`,
        title: `Filler ${index + 1}`,
      })),
      {
        type: "text",
        name: "last-answer",
        title: "Last answer",
        isRequired: true,
      },
    ],
  };
}
