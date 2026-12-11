export const htmlImageComponent = {
  type: "HtmlComponent",
  component_id: "html-1",
  coordinates: { x: -55, y: 0 },
  stimulus: {
    source: "typed",
    value:
      '<img src="face-a.png" alt="Component illustration" style="width:80px">',
  },
};

export const htmlImageSurvey = {
  elements: [
    {
      type: "html",
      name: "illustration",
      title: "Illustration",
      html: '<img src="face-a.png" alt="Survey illustration" style="width:80px">',
    },
  ],
};
