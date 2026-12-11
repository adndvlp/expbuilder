import { writeHtmlBuilderFragment } from "../../src/pages/ExperimentBuilder/utils/htmlBuilderFragment/format";

export const htmlImageComponent = {
  type: "HtmlComponent",
  component_id: "html-1",
  coordinates: { x: -55, y: 0 },
  stimulus: {
    source: "typed",
    value: writeHtmlBuilderFragment({
      html: '<img src="face-a.png" alt="Component illustration" style="width:80px">',
      css: "img { outline: 3px solid red }",
    }),
  },
};

export const htmlImageSurvey = {
  elements: [
    {
      type: "html",
      name: "illustration",
      title: "Illustration",
      html: writeHtmlBuilderFragment({
        html: '<img src="face-a.png" alt="Survey illustration" style="width:80px">',
        css: "img { outline: 5px solid blue }",
      }),
    },
  ],
};
