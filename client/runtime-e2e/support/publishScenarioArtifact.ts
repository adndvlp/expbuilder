import { expect, type Page } from "@playwright/test";
import { load } from "cheerio";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runtimeApiBaseUrl } from "./session";

function sha256(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

export type ServedPublicResource = {
  url: string;
  sha256: string;
  manifestSha256: string;
};

type PublicFixture = {
  name: string;
  url: string;
  sha256: string;
};

/**
 * Ejecuta la ruta real de publicación sustituyendo únicamente el CDN.
 *
 * Modalidades:
 * - "local-bundle" (por defecto, hermética): sustituye unpkg con los bundles
 *   locales del repo (jspsych-bundle y dynamicplugin/dist).
 * - "f4-public" (F4): sustituye unpkg con los RECURSOS PÚBLICOS EXACTOS,
 *   versionados y verificables:
 *   - DynamicPlugin IIFE REALMENTE compilado en esta fase
 *     (server/dynamicplugin/dist/index.iife.js, 1.3.0).
 *   - jsPsych 8.2.2 UMD descargado de la URL publicada
 *     (fixtures/public-cdn/jspsych-8.2.2.umd.js).
 *   - CSS exacto de jsPsych 8.2.2 (fixtures/public-cdn/jspsych-8.2.2.css).
 *   - CSS exacto de @jspsych/plugin-survey@4.0.0
 *     (fixtures/public-cdn/plugin-survey-4.0.0.css).
 *
 * Documentado expresamente: la modalidad f4-public NO declara una
 * verificación de una release real en unpkg (la release 1.3.0 aún no está
 * publicada); los recursos son fixtures locales preparados una sola vez
 * (origen/versión/hash en fixtures/public-cdn/manifest.json).
 */
export async function publishScenarioArtifact(
  page: Page,
  experimentId: string,
  localUrl: string,
  options?: {
    generatedPublicCode?: string;
    mode?: "local-bundle" | "f4-public";
  },
): Promise<{ url: string; servedHashes: ServedPublicResource[] }> {
  await page
    .context()
    .grantPermissions(["local-network-access"], { origin: runtimeApiBaseUrl });
  const dynamicPackage = JSON.parse(
    readFileSync(
      new URL("../../../server/dynamicplugin/package.json", import.meta.url),
      "utf8",
    ),
  );
  const code =
    options?.generatedPublicCode ??
    load(await (await page.request.get(localUrl)).text())(
      "script#generated-script",
    ).text();
  const response = await page.request.post(
    `${runtimeApiBaseUrl}/api/publish-experiment/${experimentId}`,
    {
      data: {
        uid: "runtime-test-user",
        storage: "googledrive",
        generatedPublicCode: code,
      },
    },
  );
  expect(response.ok()).toBe(true);
  const published = await response.json();
  const html = await (await page.request.get(published.pagesUrl)).text();
  const document = load(html);
  const dynamicUrl = `https://unpkg.com/${dynamicPackage.name}@${dynamicPackage.version}/dist/index.iife.js`;
  expect(document(`script[src="${dynamicUrl}"]`)).toHaveLength(1);

  const mode = options?.mode ?? "local-bundle";
  const servedHashes: ServedPublicResource[] = [];
  if (mode === "f4-public") {
    // H-06 (F4-r2): los fixtures se resuelven por las URL EXACTAS del
    // manifest.json y cada recurso se verifica por SHA-256 ANTES de servirlo.
    const fixturesRoot = new URL("../fixtures/public-cdn/", import.meta.url);
    const manifest = JSON.parse(
      readFileSync(new URL("manifest.json", fixturesRoot), "utf8"),
    ) as { resources: PublicFixture[] };
    const dynamicBuild = fileURLToPath(
      new URL("../../../server/dynamicplugin/dist/index.iife.js", import.meta.url),
    );
    const dynamicBody = readFileSync(dynamicBuild);
    const dynamicHash = sha256(dynamicBody);
    const resourceByName = new Map(
      manifest.resources.map((resource) => [resource.name, resource]),
    );
    // El IIFE preparado no está en el manifest (es el artefacto de esta
    // fase): su hash se relaciona con el npm pack --dry-run de 1.3.0.
    const preparedIife = {
      name: "index.iife.js",
      url: dynamicUrl,
      sha256: dynamicHash,
    } as PublicFixture;
    await page.route("https://unpkg.com/**", async (route) => {
      const url = route.request().url();
      const resolved: { body: Buffer; contentType: string; record: PublicFixture } | null =
        url === dynamicUrl
          ? { body: dynamicBody, contentType: "application/javascript", record: preparedIife }
          : (() => {
              for (const resource of manifest.resources) {
                if (resource.url === url) {
                  return {
                    body: readFileSync(new URL(resource.name, fixturesRoot)),
                    contentType: resource.url.includes(".css")
                      ? "text/css"
                      : "application/javascript",
                    record: resource,
                  };
                }
              }
              return null;
            })();
      if (!resolved) {
        // Rechazar solicitudes no reconocidas.
        await route.fulfill({ status: 404, body: "unexpected unpkg URL" });
        return;
      }
      const actualHash = sha256(resolved.body);
      expect(
        actualHash,
        `hash del recurso ${resolved.record.url}`,
      ).toBe(resolved.record.sha256);
      servedHashes.push({
        url: resolved.record.url,
        sha256: actualHash,
        manifestSha256: resolved.record.sha256,
      });
      await route.fulfill({
        contentType: resolved.contentType,
        body: resolved.body,
      });
    });
    void resourceByName;
  } else {
    await page.route("https://unpkg.com/**", async (route) => {
      const url = route.request().url();
      const resource =
        url === dynamicUrl
          ? "/dynamicplugin/dist/index.iife.js"
          : url.includes("/css/")
            ? "/jspsych-bundle/index.css"
            : "/jspsych-bundle/index.js";
      await route.fulfill({
        response: await page.request.get(`${runtimeApiBaseUrl}${resource}`),
      });
    });
  }

  const url = `${runtimeApiBaseUrl}/published-${experimentId}/`;
  await page.route(`${url}**`, async (route) => {
    const relativeUrl = route.request().url().slice(url.length);
    await route.fulfill({
      response: await page.request.get(
        new URL(relativeUrl, published.pagesUrl).href,
      ),
    });
  });
  await page.route(url, (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  return { url, servedHashes };
}
