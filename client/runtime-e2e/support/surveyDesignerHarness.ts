import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { browserTestEnv } from "../../e2e/harness/browserTestEnv";
import { runtimeApiBaseUrl } from "./session";

export function createSurveyDesignerHarness(experimentId: string) {
  const proxy = {
    target: runtimeApiBaseUrl,
    changeOrigin: true,
    headers: { origin: runtimeApiBaseUrl },
  };
  return createServer({
    root: fileURLToPath(new URL("../../", import.meta.url)),
    envFile: false,
    define: Object.fromEntries(Object.entries(browserTestEnv(runtimeApiBaseUrl)).map(
      ([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)],
    )),
    server: {
      host: "127.0.0.1",
      hmr: false,
      proxy: Object.fromEntries([
        "/api", "/metadata", "/jspsych-bundle", "/dynamicplugin/dist",
        `/${experimentId}/img`, `/${experimentId}/preview`,
      ].map((path) => [path, proxy])),
    },
  });
}
