import fs from "fs";
import path from "path";
import * as cheerio from "cheerio";
import { Router } from "express";
import { __dirname } from "../../utils/paths.js";
import { db, userDataRoot } from "../../utils/db.js";
import { resolveFirebaseFunctionsUrl } from "../../utils/firebaseUrl.js";
import { ensureTemplate } from "../../utils/templates.js";
import { getPluginScriptsFromTrials } from "../../utils/plugin-scripts.js";
import { experimentsHtmlDir } from "./paths.js";
import {
  buildOversizedMediaMessage,
  GITHUB_FILE_LIMIT_BYTES,
  isPublishableMediaFile,
} from "./media.js";
import { applyGeneratedArtifact } from "./artifact.js";
import { resolveExperimentAppearance } from "./appearanceSettings.js";
import { buildExperimentGraph } from "../timeline/graph/buildExperimentGraph.js";
import { withDbMutation } from "../../modules/session-persistence/dbQueue.js";

const router = Router();

export function getDynamicPluginCdn() {
  const fallbackName = "jspsych-expbuilder-plugin-dynamic";
  const fallbackVersion = "1.3.0";
  let dynamicName = fallbackName;
  let dynamicVersion = fallbackVersion;
  try {
    const dynamicPkgPath = path.resolve(
      __dirname,
      "dynamicplugin/package.json",
    );
    const dynamicPkg = JSON.parse(fs.readFileSync(dynamicPkgPath, "utf8"));
    // H-01/H-07 (F4-r2/r3): validación SEMÁNTICA completa del manifiesto.
    // La versión se valida con la política del proyecto: releases ESTABLES
    // major.minor.patch, CADENA COMPLETA, sin ceros iniciales, espacios,
    // saltos de línea, sufijos ni caracteres adicionales. Un manifiesto
    // inválido conserva el fallback completo con aviso; nunca se construye
    // una URL parcial.
    const STABLE_RELEASE_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
    const isSemanticManifest =
      dynamicPkg !== null &&
      typeof dynamicPkg === "object" &&
      !Array.isArray(dynamicPkg) &&
      typeof dynamicPkg.name === "string" &&
      dynamicPkg.name === fallbackName &&
      typeof dynamicPkg.version === "string" &&
      STABLE_RELEASE_RE.test(dynamicPkg.version);
    if (!isSemanticManifest) {
      throw new Error("invalid dynamicplugin manifest");
    }
    dynamicName = dynamicPkg.name;
    dynamicVersion = dynamicPkg.version;
  } catch {
    console.warn(
      "dynamicplugin/package.json missing or invalid, using hardcoded CDN fallback",
    );
  }
  return `https://unpkg.com/${dynamicName}@${dynamicVersion}/dist/index.iife.js`;
}

function injectPublicAssets($, experiment, experimentID) {
  const favicon = fs.readFileSync(path.join(__dirname, "icon", "fp black.png"));
  $('link[rel="icon"]').remove();
  $("head").append(
    `<link rel="icon" type="image/png" href="data:image/png;base64,${favicon.toString("base64")}" />`,
  );
  $('link[href*="jspsych-bundle"]').remove();
  $('script[src*="jspsych-bundle"]').remove();
  $('script[src*="webgazer"]').remove();
  $('script[src*="dynamicplugin"]').remove();

  $("head").append(
    `<link href="https://unpkg.com/jspsych@8.2.2/css/jspsych.css" rel="stylesheet" type="text/css" />`,
  );
  $("head").append(`<script src="https://unpkg.com/jspsych@8.2.2"></script>`);
  const trialDoc = db.data.trials.find((t) => t.experimentID === experimentID);
  if (trialDoc?.trials?.some((trial) => trial.plugin === "plugin-dynamic")) {
    $("head").append(`<script src="${getDynamicPluginCdn()}"></script>`);
  }
  const { scriptUrls, styleUrls } = getPluginScriptsFromTrials(
    trialDoc?.trials ?? [],
  );
  for (const url of styleUrls) {
    $("head").append(
      `<link rel="stylesheet" href="${url}" data-dynamic-styles="true" />`,
    );
  }
  for (const url of scriptUrls) {
    $("head").append(
      `<script src="${url}" data-dynamic-plugins="true"></script>`,
    );
  }
}

function readPublishHtml(experiment) {
  const experimentHtmlPath = path.join(
    experimentsHtmlDir,
    `${experiment.name}.html`,
  );
  if (fs.existsSync(experimentHtmlPath)) {
    return fs.readFileSync(experimentHtmlPath, "utf8");
  }
  const templatePath = ensureTemplate("experiment_template.html");
  return fs.readFileSync(templatePath, "utf8");
}

function collectMediaFiles(experimentName) {
  const uploadsBase = path.join(userDataRoot, experimentName);
  const mediaTypes = ["img", "vid", "aud"];
  let mediaFiles = [];
  const oversizedFiles = [];

  for (const type of mediaTypes) {
    const typeDir = path.join(uploadsBase, type);
    if (fs.existsSync(typeDir)) {
      const files = fs.readdirSync(typeDir).filter(isPublishableMediaFile);
      for (const filename of files) {
        const filePath = path.join(typeDir, filename);
        try {
          const sizeBytes = fs.statSync(filePath).size;
          if (sizeBytes > GITHUB_FILE_LIMIT_BYTES) {
            oversizedFiles.push({
              type,
              filename,
              url: `${type}/${encodeURIComponent(filename)}`,
              sizeBytes,
            });
            continue;
          }

          const fileBuffer = fs.readFileSync(filePath);
          mediaFiles.push({
            type,
            filename,
            content: fileBuffer.toString("base64"),
          });
        } catch (err) {
          console.warn(`Error reading file ${filePath}:`, err.message);
        }
      }
    }
  }

  return { mediaFiles, oversizedFiles };
}

async function publishToGithub(functionsUrl, payload, authorization) {
  const githubUrl = `${functionsUrl}/publishExperiment`;
  const githubResponse = await fetch(githubUrl, {
    method: "POST",
    headers: {
      ...(authorization ? { Authorization: authorization } : {}),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  return { status: githubResponse.status, data: await githubResponse.json() };
}

/* istanbul ignore next -- publish filesystem/Firebase permutations are covered by route integration tests. */
router.post("/api/publish-experiment/:experimentID", async (req, res) => {
  try {
    const { experimentID } = req.params;
    const { uid, storage, generatedPublicCode } = req.body;

    if (!uid) {
      return res.status(400).json({
        success: false,
        error: "User ID (uid) is required",
      });
    }

    if (!generatedPublicCode) {
      return res.status(400).json({
        success: false,
        error:
          "Generated public code is required. Please build the experiment first.",
      });
    }

    const normalizedStorage = storage || "googledrive";

    await db.read();
    const experiment = db.data.experiments.find(
      (e) => e.experimentID === experimentID,
    );

    if (!experiment || !experiment.name) {
      return res.status(404).json({
        success: false,
        error: "Experiment not found",
      });
    }

    // Validate before producing an artifact or modifying any persisted record.
    const trialDoc = db.data.trials.find(
      (t) => t.experimentID === experimentID,
    );
    if (trialDoc) {
      const blocking = buildExperimentGraph(trialDoc).diagnostics.filter(
        (diagnostic) =>
          diagnostic.code !== "BRANCH_DUPLICATE" &&
          diagnostic.code !== "OWNER_NOT_FOUND",
      );
      if (blocking.length > 0) {
        const message =
          `Experiment graph is invalid (${blocking.map((diagnostic) => diagnostic.code).join(", ")}). ` +
          "Fix the timeline branches before publishing.";
        return res.status(400).json({
          success: false,
          code: "GRAPH_INVALID",
          message,
          error: message,
          diagnostics: blocking,
        });
      }
    }

    const sanitizedRepoName = experiment.name
      .replace(/\s+/g, "-")
      .replace(/[^a-zA-Z0-9-_]/g, "")
      .toLowerCase();

    console.log(
      `Publishing experiment: ${experiment.name} as repo: ${sanitizedRepoName}`,
    );

    const $ = cheerio.load(readPublishHtml(experiment));
    console.log(
      "Replacing script with PUBLIC experiment code for publishing...",
    );
    applyGeneratedArtifact($, generatedPublicCode, experiment);

    injectPublicAssets($, experiment, experimentID);

    const { mediaFiles, oversizedFiles } = collectMediaFiles(experiment.name);
    if (oversizedFiles.length > 0) {
      const message = buildOversizedMediaMessage(oversizedFiles);
      return res.status(413).json({
        success: false,
        code: "GITHUB_FILE_TOO_LARGE",
        message,
        error: message,
        oversizedFiles,
      });
    }

    if (mediaFiles.length > 0) {
      const preloadVersion = "2.1.0";
      $("head").append(
        `<script src="https://unpkg.com/@jspsych/plugin-preload@${preloadVersion}" data-dynamic-plugins="true"></script>`,
      );
    }

    if (resolveExperimentAppearance(experiment).fullScreen) {
      $("head").append(
        `<script src="https://unpkg.com/@jspsych/plugin-fullscreen@2.1.0" data-dynamic-plugins="true"></script>`,
      );
    }

    const htmlContent = $.html();

    try {
      const functionsUrl = resolveFirebaseFunctionsUrl();
      if (!functionsUrl) throw new Error("FIREBASE_URL not configured");
      const authorization = req.get("authorization");
      const previousPublication = await withDbMutation((data) => {
        const current = data.experiments.find((entry) => entry.experimentID === experimentID);
        if (!current) throw Object.assign(new Error("Experiment not found"), { status: 404 });
        const previous = { status: current.publicationStatus, backend: current.publicationBackend };
        if (authorization && previous.status !== "published") {
          current.publicationStatus = "pending";
          current.publicationBackend = functionsUrl;
        }
        return previous;
      });
      const { status: githubStatus, data: githubData } = await publishToGithub(
        functionsUrl,
        {
          uid,
          repoName: sanitizedRepoName,
          htmlContent,
          description: `Experiment: ${experiment.name}`,
          isPrivate: false,
          mediaFiles: mediaFiles.length > 0 ? mediaFiles : undefined,
          experimentID,
          storageProvider: normalizedStorage,
        },
        authorization,
      );

      if (githubData.success && !(githubStatus >= 400)) {
        console.log(
          "Experiment published to GitHub Pages:",
          githubData.pagesUrl,
        );
        await withDbMutation((data) => {
          const current = data.experiments.find((entry) => entry.experimentID === experimentID);
          if (!current) return;
          current.storage = normalizedStorage;
          current.publicationStatus = "published";
          current.publicationBackend = functionsUrl;
          if (githubData.pagesUrl) current.pagesUrl = githubData.pagesUrl;
          current.updatedAt = new Date().toISOString();
        }).catch((error) => {
          console.warn("Could not save confirmed publication locally:", error.message);
        });
        res.json({
          success: true,
          message: "Experiment published successfully",
          repoUrl: githubData.repoUrl,
          pagesUrl: githubData.pagesUrl,
        });
      } else {
        if (authorization && [401, 403].includes(githubStatus)) {
          await withDbMutation(data => {
            const current = data.experiments.find(entry => entry.experimentID === experimentID);
            if (!current || current.publicationStatus !== "pending") return;
            if (previousPublication.status) current.publicationStatus = previousPublication.status;
            else delete current.publicationStatus;
            if (previousPublication.backend) current.publicationBackend = previousPublication.backend;
            else delete current.publicationBackend;
          });
        }
        console.warn("Warning: GitHub publish failed:", githubData.message);
        res.status(githubStatus >= 400 ? githubStatus : 400).json({
          success: false,
          error: githubData.message || "Failed to publish experiment",
          ...(githubData.code && { code: githubData.code }),
        });
      }
    } catch (githubError) {
      console.error("Error calling GitHub publish:", githubError.message);
      res.status(githubError.status || 500).json({
        success: false,
        error: "Error publishing to GitHub: " + githubError.message,
      });
    }
  } catch (error) {
    console.error(`Error publishing experiment: ${error.message}`);
    res.status(error.status || 500).json({ success: false, error: error.message });
  }
});

export default router;
