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

// The curved part of each map line (from where it leaves the name's row to the option's node) needs
// room to fan out, or the 9 lines merge into one trunk and you can't follow your own picks.
const curveBand = (page) =>
  page.evaluate(() =>
    Math.min(
      ...[...document.querySelectorAll("svg.lines path")].map((p) => {
        const m = p.getAttribute("d").match(/H([\d.]+) C.* ([\d.]+),[\d.]+$/);
        return +m[2] - +m[1];
      }),
    ),
  );

test("on a 390 px phone the map's lines get at least 64 px to fan out to their options", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone layout");
  await startFresh(page);
  await playDoc(page, game, true);
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => curveBand(page)).toBeGreaterThanOrEqual(64);
  await page.setViewportSize({ width: 360, height: 780 });
  await expect.poll(() => curveBand(page)).toBeGreaterThanOrEqual(64);
});

// Seed a round that is one click from the score card (5 docs played, the 5th on its reveal).
async function toScoreCard(page) {
  await page.goto("/");
  await page.evaluate((g) => {
    const docs = g.docs.slice(0, 5);
    const picks = Object.fromEntries(docs.map((d, i) => [d.id, i % 2 ? d.claude.opus.picks : d.claude.sonnet.picks]));
    const history = docs.slice(0, 4).map((d) => ({ id: d.id, type_label: d.type_label, caught: picks[d.id].includes(d.answer) }));
    const round = { ids: docs.map((d) => d.id), idx: 4, step: "reveal", picks, order: Object.fromEntries(docs.map((d) => [d.id, d.options.map((o) => o.id)])) };
    localStorage.setItem("taste:v1", JSON.stringify({ seen: docs.map((d) => d.id), history, rounds: 0, posted: docs.map((d) => d.id), round }));
  }, game);
  await page.goto("/");
  await page.locator("#next").click();
  await expect(page.locator("#app")).toHaveAttribute("data-step", "done");
  await page.evaluate(() => document.fonts.ready);
}

test("score card: You, Sonnet and Opus line up in columns across the document rows", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop", "wide layouts");
  await page.route(/\/api\/answer$/, (r) => r.fulfill({ status: 204 }));
  for (const width of [800, 1000, 1100, 1279, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await toScoreCard(page);
    const xs = await page.evaluate(() =>
      ["you", "sonnet", "opus"].map((k) => [...document.querySelectorAll(`.doc-row .pp[data-who="${k}"]`)].map((e) => Math.round(e.getBoundingClientRect().left))),
    );
    const spill = await page.evaluate(() => {
      const card = document.querySelector(".rows-card");
      const inner = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
      return Math.max(...[...document.querySelectorAll(".doc-row .pp")].map((e) => Math.max(...[...e.children].map((c) => c.getBoundingClientRect().right)))) - inner;
    });
    expect(spill, `at ${width}px a pill runs past the card's padding edge`).toBeLessThanOrEqual(0);
    for (const col of xs) {
      expect(col).toHaveLength(5);
      expect(Math.max(...col) - Math.min(...col), `at ${width}px: ${JSON.stringify(xs)}`).toBeLessThanOrEqual(1);
    }
  }
});

test("score card: the top row and the bottom row split at the same point", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop", "wide layouts");
  await page.route(/\/api\/answer$/, (r) => r.fulfill({ status: 204 }));
  for (const width of [800, 1100, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await toScoreCard(page);
    await expect(page.locator(".watch-card")).toBeVisible();
    const x = (sel) => page.locator(sel).evaluate((e) => e.closest(".card").getBoundingClientRect().left);
    const top = await x(".share #share-text");
    const bottom = await x(".tally");
    expect(Math.abs(top - bottom), `at ${width}px: top row's 2nd column at ${top}, bottom row's at ${bottom}`).toBeLessThanOrEqual(2);
  }
});

test("score card has one primary action, Copy your score; Play another round is a text link under the cards", async ({ page }) => {
  await page.route(/\/api\/answer$/, (r) => r.fulfill({ status: 204 }));
  await toScoreCard(page);
  await expect(page.locator(".score-card .btn.primary:not(#join)")).toHaveCount(1);
  await expect(page.locator(".score-card .btn.primary:not(#join)")).toHaveText("Copy your score");
  await expect(page.locator("#again")).toBeVisible();
  expect(await page.locator("#again").evaluate((e) => e.classList.contains("btn"))).toBe(false);
  const grid = await page.locator(".score-grid").boundingBox();
  expect((await page.locator("#again").boundingBox()).y).toBeGreaterThanOrEqual(grid.y + grid.height);
});

test("on laptops 650 px tall, Lock in is on screen without scrolling once 3 are picked", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop", "wide layout");
  for (const [width, height] of [[1280, 650], [1366, 650], [1100, 700]]) {
    await page.setViewportSize({ width, height });
    await startFresh(page);
    await expect(page.locator("#app")).toHaveAttribute("data-step", "pick");
    const ids = await page.locator("[data-option-id]").evaluateAll((els) => els.slice(0, 3).map((e) => e.dataset.optionId));
    for (const id of ids) await page.locator(`[data-option-id="${id}"]`).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    const lock = await box(page.locator("#lock"));
    expect(lock.y + lock.height, `${width}x${height}`).toBeLessThanOrEqual(height);
    // The bar spans the options column exactly: its rule starts and ends with the option cards.
    const col = await box(page.locator(".options"));
    const rule = await box(page.locator(".pick-side .act"));
    expect(Math.abs(rule.x - col.x), `${width}x${height} left edge`).toBeLessThanOrEqual(1);
    expect(Math.abs(rule.x + rule.width - (col.x + col.width)), `${width}x${height} right edge`).toBeLessThanOrEqual(1);
    // ...and the last option can still be scrolled clear of the bar.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const last = await box(page.locator("[data-option-id]").last());
    const bar = await box(page.locator("#lock").locator("xpath=.."));
    expect(last.y + last.height, `${width}x${height}`).toBeLessThanOrEqual(bar.y);
  }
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
