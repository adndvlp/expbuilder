// Evidencia F1 (SDD trialdesigner-survey-sizing-sdd.md).
// Uso:  node e2e/probes/f1-evidence.mjs before|after   (desde client/)
// Requiere el dev server en http://localhost:5173 (playwright.config.ts lo usa).
// Escribe mediciones JSON y capturas PNG ligeras en docs/verification/survey-sizing/.
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const label = process.argv[2] ?? "before";
const evidenceDir = fileURLToPath(
  new URL("../../../docs/verification/survey-sizing/", import.meta.url),
);
mkdirSync(evidenceDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
await page.goto("http://localhost:5173/e2e/harness/survey-designer.html");
await page.waitForSelector("[data-scene-node-id='survey-1']");

async function setSize(width, height) {
  const box = page.locator(
    "[data-scene-node-id='survey-1'] #jspsych-survey-surveyjs-container",
  );
  await box.click({ force: true });
  const w = page.getByRole("spinbutton", { name: "Width", exact: true });
  const h = page.getByRole("spinbutton", { name: "Height", exact: true });
  if (width === null) await page.getByRole("button", { name: "Set Width to Auto" }).click();
  else {
    await w.fill(String(width));
    await w.press("Enter");
  }
  if (height === null) await page.getByRole("button", { name: "Set Height to Auto" }).click();
  else {
    await h.fill(String(height));
    await h.press("Enter");
  }
  await page.waitForTimeout(300);
}

async function measure() {
  return page.evaluate(() => {
    const box = document.querySelector(
      "[data-scene-node-id='survey-1'] #jspsych-survey-surveyjs-container",
    );
    const host = box?.querySelector(".jspsych-survey-container");
    const root = host?.querySelector(".sd-root-modern");
    const scroller = root?.querySelector(".sv-scroll__scroller");
    const body = root?.querySelector(".sd-body");
    const nav = root?.querySelector(".sd-body__navigation");
    const input = root?.querySelector("input");
    const g = (el) =>
      el
        ? {
            offsetW: el.offsetWidth,
            offsetH: el.offsetHeight,
            clientW: el.clientWidth,
            clientH: el.clientHeight,
            scrollW: el.scrollWidth,
            scrollH: el.scrollHeight,
            scrollTop: el.scrollTop,
            offsetTop: el.offsetTop,
            height: getComputedStyle(el).height,
            minHeight: getComputedStyle(el).minHeight,
            boxSizing: getComputedStyle(el).boxSizing,
            overflowX: getComputedStyle(el).overflowX,
            overflowY: getComputedStyle(el).overflowY,
            background: getComputedStyle(el).backgroundColor,
          }
        : null;
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), height: Math.round(r.height) };
    };
    const boxRect = rect(box);
    const rootRect = rect(root);
    const navRect = rect(nav);
    return {
      hostAttribute: host?.getAttribute("data-expbuilder-survey-height"),
      box: g(box),
      host: g(host),
      root: g(root),
      scroller: g(scroller),
      body: g(body),
      nav: g(nav),
      inputFont: input ? getComputedStyle(input).fontSize : null,
      inputHeight: input?.offsetHeight ?? null,
      rootFont: root ? getComputedStyle(root).fontSize : null,
      screenRects: { box: boxRect, root: rootRect, nav: navRect },
      navGapToRootBottomScreen:
        rootRect && navRect ? rootRect.bottom - navRect.bottom : null,
      stageScale: document.querySelector("[data-html-scene-overlay]")
        ? (() => {
            const t = getComputedStyle(
              document.querySelector("[data-html-scene-overlay]"),
            ).transform;
            const m = t.match(/matrix\(([^)]+)\)/);
            return m ? Number(m[1].split(", ")[0]) : null;
          })()
        : null,
    };
  });
}

const out = { label, capturedAt: new Date().toISOString(), viewport: { width: 1440, height: 950 }, cases: {} };

await setSize(760, 520);
out.cases["760x520"] = await measure();
const canvas = page.locator("[data-html-scene-overlay]");
const clipBox = await canvas.boundingBox();
await page.screenshot({
  path: `${evidenceDir}/F1-${label}-760x520.png`,
  clip: clipBox ? { x: Math.max(0, clipBox.x), y: Math.max(0, clipBox.y), width: clipBox.width, height: clipBox.height } : undefined,
});

await setSize(760, 900);
out.cases["760x900"] = await measure();

await setSize(null, null);
out.cases["auto-auto"] = await measure();

await browser.close();
const outPath = `${evidenceDir}/F1-${label}.json`;
const { writeFileSync } = await import("node:fs");
writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log(`evidence written to ${outPath}`);
