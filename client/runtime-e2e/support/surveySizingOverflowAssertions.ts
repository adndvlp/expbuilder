import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { surveyOverflowSize } from "../../e2e/fixtures/surveySizingOverflow";

function scrollMetrics(box: Locator) {
  return box.evaluate((outer) => {
    const boxElement = outer as HTMLElement;
    function metrics(element: HTMLElement | null) {
      return (
        element && {
          offsetWidth: element.offsetWidth,
          offsetHeight: element.offsetHeight,
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
          clientHeight: element.clientHeight,
          scrollHeight: element.scrollHeight,
          scrollLeft: element.scrollLeft,
          scrollTop: element.scrollTop,
          overflowX: getComputedStyle(element).overflowX,
          overflowY: getComputedStyle(element).overflowY,
        }
      );
    }
    return {
      scale: boxElement.getBoundingClientRect().width / boxElement.offsetWidth,
      box: metrics(boxElement)!,
      root: metrics(outer.querySelector<HTMLElement>(".sd-root-modern"))!,
      scroller: metrics(
        outer.querySelector<HTMLElement>(".sv-scroll__scroller"),
      ),
    };
  });
}

function horizontallyInside(element: Locator) {
  return element.evaluate((target) => {
    const bounds = target
      .closest("#jspsych-survey-surveyjs-container")!
      .getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
  });
}

export async function assertSurveyOverflow(
  page: Page,
  box: Locator,
  fitToContainer: boolean,
  evidence: { testInfo: TestInfo; name: string },
) {
  const nativeScroller = box.locator(".sv-scroll__scroller");
  await expect(box.getByRole("button", { name: "Wide start" })).toBeVisible();
  await expect(nativeScroller).toHaveCount(fitToContainer ? 1 : 0);
  const owner = fitToContainer ? "scroller" : "box";
  const before = await scrollMetrics(box);
  expect(before.box.offsetWidth).toBe(surveyOverflowSize.width);
  expect(before.box.offsetHeight).toBe(surveyOverflowSize.height);
  expect(before[owner]!.scrollWidth).toBeGreaterThan(
    before[owner]!.clientWidth,
  );
  expect(before[owner]!.scrollHeight).toBeGreaterThan(
    before[owner]!.clientHeight,
  );

  const start = box.getByRole("button", { name: "Wide start" });
  const end = box.getByRole("button", { name: "Wide end" });
  const pointAtBox = async () => {
    const bounds = (await box.boundingBox())!;
    await page.mouse.move(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    );
  };
  const expectOwnerOnly = (
    metrics: Awaited<ReturnType<typeof scrollMetrics>>,
  ) => {
    expect(metrics.root).toMatchObject({ scrollLeft: 0, scrollTop: 0 });
    if (fitToContainer) {
      expect(metrics.box).toMatchObject({ scrollLeft: 0, scrollTop: 0 });
    }
  };

  expect(await horizontallyInside(end)).toBe(false);
  await pointAtBox();
  await page.mouse.wheel(2000, 0);
  await expect.poll(() => horizontallyInside(end)).toBe(true);
  const right = await scrollMetrics(box);
  expect(right[owner]!.scrollLeft).toBeGreaterThan(0);
  expect(right[owner]!.scrollTop).toBe(0);
  expectOwnerOnly(right);

  await page.mouse.wheel(-2000, 0);
  await expect
    .poll(async () => (await scrollMetrics(box))[owner]!.scrollLeft)
    .toBe(0);
  await expect.poll(() => horizontallyInside(start)).toBe(true);
  await start.click();
  await page.keyboard.press("Tab");
  await expect(end).toBeFocused();
  await expect.poll(() => horizontallyInside(end)).toBe(true);

  await evidence.testInfo.attach(`${evidence.name}-horizontal`, {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await pointAtBox();
  await page.mouse.wheel(-2000, 0);
  await expect
    .poll(async () => (await scrollMetrics(box))[owner]!.scrollLeft)
    .toBe(0);
  await page.mouse.wheel(0, 3000);
  await expect
    .poll(async () => (await scrollMetrics(box))[owner]!.scrollTop)
    .toBeGreaterThan(0);
  const bottom = await scrollMetrics(box);
  expect(bottom[owner]!.scrollLeft).toBe(0);
  expectOwnerOnly(bottom);

  const complete = box.getByRole("button", { name: "Complete", exact: true });
  await expect(complete).toBeInViewport({ ratio: 0.95 });
  await complete.click();
  await expect(box.getByText("Response required.")).toBeInViewport();
  await box
    .getByRole("textbox", { name: "Last answer" })
    .fill("Reached the end");
  await expect(complete).toBeInViewport();
  await evidence.testInfo.attach(`${evidence.name}-scroll-metrics`, {
    body: JSON.stringify({
      viewport: page.viewportSize(),
      before,
      right,
      bottom,
    }),
    contentType: "application/json",
  });
}
