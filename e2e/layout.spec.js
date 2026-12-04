import { test, expect } from "@playwright/test";
import { built, blockYouTube, startFresh, playDoc } from "./helpers.js";

const game = built();
const box = (loc) => loc.boundingBox();

test.beforeEach(async ({ page }) => blockYouTube(page));

test("at 1440 px the document and the 8 options share the pick screen", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop", "wide layout");
  await page.setViewportSize({ width: 1440, height: 900 });
  await startFresh(page);
  await expect(page.locator("#app")).toHaveAttribute("data-step", "pick");
  await expect(page.locator(".doc .paper")).toBeVisible();
  await expect(page.locator("[data-option-id]")).toHaveCount(8);
  await expect(page.locator("#to-read")).toHaveCount(0);
  const doc = await box(page.locator(".doc"));
  const first = await box(page.locator("[data-option-id]").first());
  const last = await box(page.locator("[data-option-id]").last());
  expect(first.x).toBeGreaterThan(doc.x + doc.width); // options to the right of the document
  expect(last.y + last.height).toBeLessThanOrEqual(900); // all 8 on screen without scrolling
  await expect(page.locator("#lock")).toBeInViewport();
});

test("on a phone: read, then options under a 'Read the document again' link, with a sticky Lock in bar", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout");
  await startFresh(page);
  await expect(page.locator("#app")).toHaveAttribute("data-step", "read");
  await expect(page.locator("[data-option-id]")).toHaveCount(0);
  await page.locator("#to-pick").click();
  const again = await box(page.locator("#to-read"));
  const first = await box(page.locator("[data-option-id]").first());
  expect(again.y + again.height).toBeLessThanOrEqual(first.y);
  expect(again.height).toBeGreaterThanOrEqual(44);
  expect(first.height).toBeGreaterThanOrEqual(44);
  // The bar with the count and Lock in stays on screen while scrolling the options.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
  await expect(page.locator(".act.sticky .count")).toBeInViewport();
  await expect(page.locator("#lock")).toBeInViewport();
  // Re-reading keeps the picks.
  const id = await page.locator("[data-option-id]").first().getAttribute("data-option-id");
  await page.locator(`[data-option-id="${id}"]`).click();
  await page.locator("#to-read").click();
  await page.locator("#to-pick").click();
  await expect(page.locator(`[data-option-id="${id}"]`)).toHaveAttribute("aria-pressed", "true");
});

test("crossing 1000 px switches between the phone flow and side by side, picks kept", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop", "resizes itself");
  await page.setViewportSize({ width: 600, height: 900 });
  await startFresh(page);
  await expect(page.locator("#app")).toHaveAttribute("data-step", "read");
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator("#app")).toHaveAttribute("data-step", "pick");
  await page.locator("[data-option-id]").first().click();
  await page.setViewportSize({ width: 600, height: 900 });
  await expect(page.locator("#app")).toHaveAttribute("data-step", /^(read|pick)$/);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(1);
});

test("map lines never cross a name, a pill or an option's text, and redraw on resize", async ({ page }) => {
  await startFresh(page);
  await playDoc(page, game, true);
  const check = () =>
    page.evaluate(() => {
      const rects = [...document.querySelectorAll(".who .wn, .who .pill, .op .t")].map((e) => e.getBoundingClientRect());
      const bad = [];
      for (const p of document.querySelectorAll("svg.lines path")) {
        const svg = p.ownerSVGElement.getBoundingClientRect();
        const len = p.getTotalLength();
        for (let s = 3; s < len - 3; s += 2) {
          const pt = p.getPointAtLength(s);
          const x = svg.left + pt.x, y = svg.top + pt.y;
          if (rects.some((r) => x > r.left + 1 && x < r.right - 1 && y > r.top + 1 && y < r.bottom - 1)) {
            bad.push(`${p.dataset.who}->${p.dataset.optionId} at ${Math.round(x)},${Math.round(y)}`);
            break;
          }
        }
      }
      return { bad, n: document.querySelectorAll("svg.lines path").length };
    });
  const a = await check();
  expect(a.n).toBeGreaterThan(0);
  expect(a.bad).toEqual([]);
  // Resize: the drawing follows the new layout (the SVG matches the map's new size, lines still clear).
  const vp = page.viewportSize();
  const sized = () => page.evaluate(() => Math.abs(document.querySelector("svg.lines").getAttribute("width") - document.querySelector(".net").getBoundingClientRect().width) < 1);
  const before = await page.locator("svg.lines").getAttribute("width");
  await page.setViewportSize({ width: vp.width > 700 ? 820 : 360, height: vp.height });
  await expect.poll(() => page.locator("svg.lines").getAttribute("width")).not.toBe(before);
  await expect.poll(sized).toBe(true);
  expect((await check()).bad).toEqual([]);
});

test("each map row says who picked it for screen readers; the drawing is hidden from them", async ({ page }) => {
  await startFresh(page);
  await playDoc(page, game, true);
  await expect(page.locator("svg.lines")).toHaveAttribute("aria-hidden", "true");
  await expect(page.locator(".op.ans")).toContainText("The guest's point. Picked by you");
  await expect(page.locator(".op").filter({ hasText: "Nobody picked this." }).first()).toBeAttached();
});

test("light only: the page looks the same with the system in dark mode", async ({ browser }) => {
  for (const colorScheme of ["light", "dark"]) {
    const ctx = await browser.newContext({ colorScheme, baseURL: "http://127.0.0.1:4783" });
    const page = await ctx.newPage();
    await page.goto("/");
    const c = await page.evaluate(() => {
      const s = getComputedStyle(document.body);
      const card = getComputedStyle(document.querySelector(".card"));
      return [s.backgroundColor, s.color, card.backgroundColor];
    });
    expect(c).toEqual(["rgb(244, 242, 236)", "rgb(27, 23, 19)", "rgb(255, 255, 255)"]);
    await ctx.close();
  }
});

test("fonts are self-hosted: no request leaves the site except the clip thumbnail", async ({ page }) => {
  const hosts = new Set();
  page.on("request", (r) => hosts.add(new URL(r.url()).host));
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  await page.goto("/how/");
  await page.goto("/pain/");
  await page.evaluate(() => document.fonts.ready);
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family));
  expect(fonts).toEqual(expect.arrayContaining(["Inter", "Oswald"]));
  expect([...hosts]).toEqual(["127.0.0.1:4783"]);
});
