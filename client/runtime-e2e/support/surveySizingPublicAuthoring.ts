import { ScenarioAuthor } from "../authoring/ScenarioAuthor";
import { typed } from "../support/responsiveScene";
import {
  configureSurvey,
  longSurveyJson,
  shortSurveyJson,
} from "./surveySizingPublicFixtures";

export async function authorDimensionsFixture(author: ScenarioAuthor) {
  // (a) Survey corto 760×520 explícito.
  await configureSurvey(author, "Short", {
    survey_width: 760,
    survey_height: 520,
    survey_json: shortSurveyJson("Short answer"),
  });
  // (b) Survey 760×900 explícito.
  await configureSurvey(author, "Tall", {
    survey_width: 760,
    survey_height: 900,
    survey_json: shortSurveyJson("Tall answer", "Tall question"),
  });
  // (c) Width/Height Auto.
  await configureSurvey(author, "Auto", {
    min_width: "620px",
    survey_json: shortSurveyJson("Auto answer", "Auto question"),
  });
  // (d) Survey largo con scroll accesible en 520 de alto.
  await configureSurvey(author, "Long", {
    survey_width: 760,
    survey_height: 520,
    survey_json: longSurveyJson(16),
  });
  // (e) Content Scale independiente (120).
  await configureSurvey(author, "Scale", {
    survey_width: 760,
    survey_height: 520,
    survey_json: {
      widthMode: "static",
      width: "900px",
      contentScale: 120,
      elements: [
        { type: "text", name: "scaled", title: "Scaled", placeholder: "Scaled answer" },
      ],
    },
  });
}

export async function authorIsolationFixture(author: ScenarioAuthor) {
  // (f) Dos instancias con dimensiones y escalas DIFERENTES: 620×520
  // (escala 100) y 500×400 (escala 120, dentro del rango 80–120 del SDD).
  await author.createTrial("Twin");
  await author.configureDynamicTrial("Twin", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("twinA"),
        coordinates: { x: -40, y: 0 },
        min_width: typed("620px"),
        survey_width: typed(620),
        survey_height: typed(520),
        survey_json: typed(shortSurveyJson("Twin A answer", "Twin A")),
      },
      {
        type: "SurveyComponent",
        name: typed("twinB"),
        coordinates: { x: 40, y: 0 },
        min_width: typed("620px"),
        survey_width: typed(500),
        survey_height: typed(400),
        survey_json: typed({
          widthMode: "static",
          width: "620px",
          contentScale: 120,
          elements: [
            {
              type: "text",
              name: "twinB",
              title: "Twin B",
              placeholder: "Twin B answer",
            },
          ],
        }),
      },
    ]),
    response_ends_trial: typed(true),
  });
  // (g) Fixture con target de respuesta registrado (RT numérico real).
  await author.createTrial("Button");
  await author.configureDynamicTrial("Button", {
    components: typed([]),
    response_components: typed([
      {
        type: "SurveyComponent",
        name: typed("surveyButton"),
        coordinates: { x: 0, y: 0 },
        survey_width: typed(760),
        survey_height: typed(520),
        survey_json: typed(
          shortSurveyJson("Button survey answer", "Button survey"),
        ),
      },
      {
        type: "ButtonResponseComponent",
        name: typed("finish"),
        coordinates: { x: 0, y: -55 },
        choices: typed(["Continue"]),
        width: 20,
        height: 8,
      },
    ]),
    require_response_components: typed(["finish"]),
    response_ends_trial: typed(true),
  });
  // (h) Plugin-survey independiente (no DynamicPlugin).
  await author.createTrial("Independent");
  await author.session
    .canvasDependencies()
    .updateTrial(author.id("Independent"), {
      plugin: "plugin-survey",
      parameters: {},
      columnMapping: {
        survey_json: {
          source: "typed",
          value: {
            elements: [
              {
                type: "text",
                name: "independent",
                title: "Independent survey",
                placeholder: "Independent answer",
              },
            ],
          },
        },
      },
    } as never);

}
