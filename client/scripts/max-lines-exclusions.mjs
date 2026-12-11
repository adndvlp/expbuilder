import { sep } from "node:path";

// Keep vendored CDN fixtures intact so their manifest hashes remain valid.
const THIRD_PARTY_EXCLUDED_PATHS = new Set([
  "runtime-e2e/fixtures/public-cdn/plugin-survey-4.0.0.css",
  "runtime-e2e/fixtures/public-cdn/jspsych-8.2.2.css",
]);
const GENERATED_PATHS = new Set(["runtime-e2e/artifacts", "runtime-report"]);

export function isExcludedPath(relativePath, isDirectory, separator = sep) {
  const paths = isDirectory ? GENERATED_PATHS : THIRD_PARTY_EXCLUDED_PATHS;
  return paths.has(relativePath.split(separator).join("/"));
}
