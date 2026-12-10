/**
 * F4 — Resolución de versión y empaquetado del DynamicPlugin público.
 * AC-13: el CDN usa el nombre y la versión REALES del manifiesto; un error de
 * empaquetado no debe publicar silenciosamente una versión obsoleta.
 */
import fs from "fs";
import path from "path";
import { jest } from "@jest/globals";

const __dirnameServer = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  "../../..",
);

const MANIFEST_PATH = path.resolve(
  __dirnameServer,
  "server/dynamicplugin/package.json",
);

async function loadResolver() {
  jest.resetModules();
  const { getDynamicPluginCdn } = await import(
    "../../routes/experiments/publish.js"
  );
  return { getDynamicPluginCdn };
}

describe("getDynamicPluginCdn (F4, AC-13)", () => {
  test("resolves the real manifest name and version in development", async () => {
    const { getDynamicPluginCdn } = await loadResolver();
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
    expect(getDynamicPluginCdn()).toBe(
      `https://unpkg.com/${manifest.name}@${manifest.version}/dist/index.iife.js`,
    );
  });

  test("the canonical path used by the resolver exists", () => {
    // La expresión path.resolve(__dirname, "dynamicplugin/package.json") debe
    // resolver a un archivo real en desarrollo Y en la aplicación empaquetada
    // (el glob server/** del empaquetador incluye el manifiesto).
    expect(fs.existsSync(MANIFEST_PATH)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
    expect(typeof manifest.name).toBe("string");
    expect(typeof manifest.version).toBe("string");
    expect(manifest.version).not.toBe("1.2.0"); // versión preparada superior
  });

  test("falls back loudly when the manifest is missing", async () => {
    const original = fs.readFileSync;
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(fs, "readFileSync").mockImplementation((p, ...rest) => {
      if (String(p).includes("dynamicplugin/package.json")) {
        throw new Error("ENOENT");
      }
      return original(p, ...rest);
    });
    try {
      const { getDynamicPluginCdn } = await loadResolver();
      expect(getDynamicPluginCdn()).toBe(
        "https://unpkg.com/jspsych-expbuilder-plugin-dynamic@1.3.0/dist/index.iife.js",
      );
      expect(warn).toHaveBeenCalled();
    } finally {
      jest.restoreAllMocks();
    }
  });

  test("falls back loudly when the manifest is malformed JSON", async () => {
    const original = fs.readFileSync;
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(fs, "readFileSync").mockImplementation((p, ...rest) => {
      if (String(p).includes("dynamicplugin/package.json")) {
        return "{not json";
      }
      return original(p, ...rest);
    });
    try {
      const { getDynamicPluginCdn } = await loadResolver();
      expect(getDynamicPluginCdn()).toBe(
        "https://unpkg.com/jspsych-expbuilder-plugin-dynamic@1.3.0/dist/index.iife.js",
      );
      expect(warn).toHaveBeenCalled();
    } finally {
      jest.restoreAllMocks();
    }
  });

  // H-01 (F4-r2): manifiesto sintácticamente válido pero SEMÁNTICAMENTE
  // incorrecto → fallback completo + aviso, nunca una URL parcial.
  test.each([
    ["objeto vacío", "{}"],
    ["null", "null"],
    ["array", "[]"],
    ["sin version", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic" })],
    ["sin nombre", JSON.stringify({ version: "1.3.0" })],
    ["nombre vacío", JSON.stringify({ name: "", version: "1.3.0" })],
    ["version vacía", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: "" })],
    ["nombre incorrecto", JSON.stringify({ name: "otro-paquete", version: "1.3.0" })],
    ["nombre no string", JSON.stringify({ name: 42, version: "1.3.0" })],
    ["version no string", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: 42 })],
    ["version inválida", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: "next" })],
    ["version parcial", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: "1.3" })],
    // H-07: la cadena completa debe cumplir la política de releases estables.
    ["sufijo basura", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: "1.3.0garbage" })],
    ["sufijo ruta", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: "1.3.0/extra" })],
    ["sufijo query", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: "1.3.0?foo" })],
    ["cero inicial", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: "01.3.0" })],
    ["espacios", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: " 1.3.0 " })],
    ["salto de línea", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: "1.3.0\n" })],
    ["prerelease", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: "1.3.0-rc.1" })],
    ["sufijo build", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: "1.3.0+build" })],
    ["cero inicial en patch", JSON.stringify({ name: "jspsych-expbuilder-plugin-dynamic", version: "1.3.00" })],
  ])("falls back for a semantically invalid manifest (%s)", async (_label, body) => {
    const original = fs.readFileSync;
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    jest.spyOn(fs, "readFileSync").mockImplementation((p, ...rest) => {
      if (String(p).includes("dynamicplugin/package.json")) {
        return body;
      }
      return original(p, ...rest);
    });
    try {
      const { getDynamicPluginCdn } = await loadResolver();
      expect(getDynamicPluginCdn()).toBe(
        "https://unpkg.com/jspsych-expbuilder-plugin-dynamic@1.3.0/dist/index.iife.js",
      );
      expect(warn).toHaveBeenCalled();
    } finally {
      jest.restoreAllMocks();
    }
  });
});

describe("packaging contract (F4, AC-13)", () => {
  test("the electron-builder file list includes the manifest and its exclusions do not remove it", () => {
    const rootPackage = JSON.parse(
      fs.readFileSync(
        path.resolve(__dirnameServer, "package.json"),
        "utf8",
      ),
    );
    const files = rootPackage.build.files;
    // server/** incluye el manifiesto…
    expect(files).toContain("server/**");
    // …y las exclusiones del dynamicplugin no cubren package.json.
    const dynamicExclusions = files.filter((f) =>
      f.startsWith("!server/dynamicplugin"),
    );
    const manifestRel = "server/dynamicplugin/package.json";
    const isExcluded = dynamicExclusions.some((pattern) => {
      const clean = pattern.replace(/^!/, "");
      if (clean.endsWith("/**")) {
        return manifestRel.startsWith(clean.slice(0, -3));
      }
      return manifestRel === clean;
    });
    expect(isExcluded).toBe(false);
    expect(files).toContain("!server/dynamicplugin/node_modules");
    expect(files).toContain("!server/dynamicplugin/components");
    expect(files).toContain("!server/dynamicplugin/response_components");
    expect(files).toContain("!server/dynamicplugin/package-lock.json");
  });

  test("accepts valid stable releases (1.3.0, 1.10.20)", async () => {
    const original = fs.readFileSync;
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    for (const version of ["1.3.0", "1.10.20", "0.0.1"]) {
      jest.spyOn(fs, "readFileSync").mockImplementation((p, ...rest) => {
        if (String(p).includes("dynamicplugin/package.json")) {
          return JSON.stringify({
            name: "jspsych-expbuilder-plugin-dynamic",
            version,
          });
        }
        return original(p, ...rest);
      });
      const { getDynamicPluginCdn } = await loadResolver();
      expect(getDynamicPluginCdn()).toBe(
        `https://unpkg.com/jspsych-expbuilder-plugin-dynamic@${version}/dist/index.iife.js`,
      );
      expect(warn).not.toHaveBeenCalled();
      jest.restoreAllMocks();
    }
    expect(warn).not.toHaveBeenCalled();
  });

  test("the hardcoded fallback tracks the manifest version", () => {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
    const publishSource = fs.readFileSync(
      path.resolve(__dirnameServer, "server/routes/experiments/publish.js"),
      "utf8",
    );
    const fallbackMatch = publishSource.match(/const fallbackVersion = "([^"]+)";/);
    expect(fallbackMatch).not.toBeNull();
    expect(fallbackMatch[1]).toBe(manifest.version);
  });
});
