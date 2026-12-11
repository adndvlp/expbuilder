import { writeHtmlBuilderFragment } from "../../src/pages/ExperimentBuilder/utils/htmlBuilderFragment/format";

export const htmlImageComponent = {
  type: "HtmlComponent",
  component_id: "html-1",
  coordinates: { x: -22, y: 0 },
  stimulus: {
    source: "typed",
    value: [
      '<img id="component-image" src="face-a.png" alt="Component illustration" style="width:80px;outline:3px solid red">',
      '<p id="existing-label">Original component label</p>',
    ].join(""),
  },
};

export const defaultIllustration = "<p>Default illustration</p>";

export const htmlImageSurvey = {
  locale: "es",
  elements: [
    {
      type: "html",
      name: "illustration",
      title: "Illustration",
      html: {
        default: defaultIllustration,
        es: writeHtmlBuilderFragment({
          html: '<img src="face-a.png" alt="Survey illustration" style="width:80px">',
          css: "img { outline: 5px solid blue }",
        }),
      },
    },
    {
      type: "html",
      name: "neighbor",
      html: writeHtmlBuilderFragment({
        html: '<p class="shared-color">Neighboring question</p>',
        css: ".shared-color { color: rgb(78, 90, 12) }",
      }),
    },
    { type: "html", name: "outside", html: "<p>Outside the edited fragment</p>" },
    { type: "text", name: "answer", title: "Name for the card", isRequired: true },
  ],
};

export const componentSnippet = {
  html: '<style>.shared-color { color: rgb(12, 34, 56) }</style><p id="pasted-card" class="shared-color" style="padding:12px">Pasted snippet</p>',
  css: `
.shared-color { --card-ink: rgb(78, 90, 12); color: var(--card-ink); padding: 3px }
#pasted-card:hover { background-color: rgb(214, 229, 247) }
@media (min-width: 1000px) { #pasted-card { border-top: 5px solid black } }
@supports (display: grid) { #pasted-card { border-bottom: 3px solid black } }
@supports (display: invalid) { #pasted-card { border-bottom: 9px solid black } }`,
};

export const surveyCode = {
  html: [
    '<p class="shared-color" id="survey-card" style="padding:8px">Survey echo: {answer}</p>',
    '<picture><source media="(min-width: 1000px)" srcset="face%20%232.png 1x">',
    '<img src="face-a.png" alt="Survey illustration" style="width:80px"></picture>',
    '<div id="picture-background"></div>',
    '<button type="button">Illustration label</button>',
  ].join(""),
  css: `
#survey-card { --survey-ink: rgb(12, 34, 56); color: var(--survey-ink); padding: 2px }
#survey-card:hover { background-color: rgb(214, 229, 247) }
p { color: rgb(201, 7, 55) }
button { outline: 13px solid rgb(201, 7, 55) !important }
@media (min-width: 1000px) { #survey-card { border-top: 5px solid black } }
@supports (display: grid) { #survey-card { border-bottom: 3px solid black } }
#picture-background { background-image: url("face-a.png"); width: 80px; height: 20px }`,
};
