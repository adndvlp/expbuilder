// @vitest-environment node
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix, win32 } from "node:path";
import { expect, test } from "vitest";
import { isExcludedPath } from "../../../scripts/max-lines-exclusions.mjs";

const vendor = ["runtime-e2e", "fixtures", "public-cdn"];
const surveyCss = "plugin-survey-4.0.0.css";
const jsPsychCss = "jspsych-8.2.2.css";

test.each([
  { platform: "Windows", paths: win32, root: "C:\\repo\\client" },
  { platform: "POSIX", paths: posix, root: "/repo/client" },
])("matches exact exclusions for $platform paths", ({ paths, root }) => {
  const excluded = (parts: string[], isDirectory: boolean) =>
    isExcludedPath(
      paths.relative(root, paths.join(root, ...parts)),
      isDirectory,
      paths.sep,
    );

  expect(excluded([...vendor, surveyCss], false)).toBe(true);
  expect(excluded([...vendor, jsPsychCss], false)).toBe(true);
  expect(excluded(["runtime-e2e", "artifacts"], true)).toBe(true);
  expect(excluded(["runtime-report"], true)).toBe(true);
  expect(excluded(["other", surveyCss], false)).toBe(false);
  expect(excluded([...vendor, "plugin-survey-copy.css"], false)).toBe(false);
  expect(excluded(["runtime-e2e", "artifacts-backup"], true)).toBe(false);
});

test("the checker rejects a maintained 301-line file with a vendored basename", async () => {
  const root = await mkdtemp(join(tmpdir(), "expbuilder-file-limits-"));
  try {
    await mkdir(join(root, "scripts"));
    for (const file of ["check-max-lines.mjs", "max-lines-exclusions.mjs"]) {
      await copyFile(
        new URL(`../../../scripts/${file}`, import.meta.url),
        join(root, "scripts", file),
      );
    }
    const tooLong = "line\n".repeat(301);
    for (const parts of [
      [...vendor, surveyCss],
      [...vendor, jsPsychCss],
      ["runtime-e2e", "artifacts", "generated.json"],
      ["runtime-report", "index.html"],
    ]) {
      const file = join(root, ...parts);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, tooLong);
    }
    await writeFile(join(root, "at-limit.ts"), "line\n".repeat(300));

    const check = () =>
      spawnSync(process.execPath, [join(root, "scripts", "check-max-lines.mjs")], {
        encoding: "utf8",
      });
    const withinLimit = check();
    expect(withinLimit.status, withinLimit.stderr).toBe(0);

    await mkdir(join(root, "maintained"));
    await writeFile(join(root, "maintained", surveyCss), tooLong);
    const violation = check();
    expect(violation.status).toBe(1);
    expect(violation.stderr.trim().split(/\r?\n/)).toEqual([
      "Files exceeding 300 lines:",
      `  301 ${join("maintained", surveyCss)}`,
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
