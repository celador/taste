import { test, expect } from "@playwright/test";
import { built, blockYouTube, startFresh, playDoc, noSidewaysScroll } from "./helpers.js";

const game = built();
const PAGES = ["/", "/leaderboard/", "/how/", "/pain/"];
const WIDTHS = [390, 500, 1280];
const CREDIT = 'a.credit-link[href="https://www.news.aakashg.com"]';

test.beforeEach(async ({ page }) => blockYouTube(page));

test("no sideways scroll on any page or game step at 390, 500 and 1280", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop", "loops over widths itself");
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const p of PAGES) {
      await page.goto(p);
      await noSidewaysScroll(page);
      await page.locator("details").evaluateAll((ds) => ds.forEach((d) => (d.open = true)));
      await noSidewaysScroll(page);
    }
    await startFresh(page);
    for (let i = 0; i < 5; i++) {
      await noSidewaysScroll(page); // read
      const { doc } = await playDoc(page, game, i % 2 === 0);
      await noSidewaysScroll(page); // reveal
      await page.locator("#next").click();
      void doc;
    }
    await noSidewaysScroll(page); // score card
  }
});

test("the pick step has no sideways scroll, document re-opened", async ({ page }, info) => {
  await startFresh(page);
  if (info.project.name === "phone") {
    await page.locator("#to-pick").click();
    await page.locator("#to-read").click();
    await expect(page.locator("#app")).toHaveAttribute("data-step", "read");
    await noSidewaysScroll(page);
    await page.locator("#to-pick").click();
  }
  await expect(page.locator("#app")).toHaveAttribute("data-step", "pick");
  await noSidewaysScroll(page);
});

test("credit line and link on every page that shows a quote", async ({ page }) => {
  for (const p of PAGES) {
    await page.goto(p);
    await expect(page.locator(`footer ${CREDIT}`)).toHaveText("From The Growth Podcast with Aakash Gupta");
    await expect(page.locator("footer")).toContainText("Not affiliated with or endorsed by the podcast, its guests or Anthropic.");
  }
  await page.goto("/pain/");
  expect(await page.locator("blockquote").count()).toBeGreaterThan(0);
  await startFresh(page);
  await playDoc(page, game, false);
  await expect(page.locator(`#app ${CREDIT}`)).toBeVisible();
});

test("unknown paths land on the game; /how redirects to /how/", async ({ page }) => {
  await page.goto("/no-such-page");
  expect(new URL(page.url()).pathname).toBe("/");
  await expect(page.locator("#start")).toBeVisible();
  await page.goto("/how");
  expect(new URL(page.url()).pathname).toBe("/how/");
});

test("FIXTURE banner shows on a dev build", async ({ page }) => {
  for (const p of PAGES) {
    await page.goto(p);
    await expect(page.locator(".fixture-banner")).toBeVisible();
  }
});
