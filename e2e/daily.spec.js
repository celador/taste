import { test, expect } from "@playwright/test";
import { built, blockYouTube, playDoc, currentDocId, noSidewaysScroll } from "./helpers.js";
import { dailyIds } from "../src/lib/daily.js";

// The daily challenge: the same 5 documents for every player each UTC day, once per device.
// The clock is pinned (Date only; timers run) so the day number and the countdown are exact.
// Projects: phone (390 px) and laptop (set to 1440 px here).
const game = built();
const order = game.daily.order;
const T = "2026-12-09T18:48:00Z"; // Daily #2; 5h 12m to the next UTC midnight
const N = 2;
const today = dailyIds(order, N);

test.beforeEach(async ({ page, context }, info) => {
  await blockYouTube(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  if (info.project.name === "laptop") await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.setFixedTime(new Date(T));
  await page.addInitScript(() => {
    window.__shifts = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) window.__shifts.push(e.value);
    }).observe({ type: "layout-shift", buffered: true });
  });
});

const cls = (page) => page.evaluate(() => window.__shifts.reduce((a, b) => a + b, 0));
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("taste:v1")));
const MODEL_NAMES = { sonnet: "Claude Sonnet", opus: "Claude Opus" };

async function fresh(page, path = "/") {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto(path);
}

async function playFive(page, pattern) {
  const played = [];
  for (let i = 0; i < 5; i++) {
    played.push((await playDoc(page, game, pattern[i])).doc);
    await page.locator("#next").click();
  }
  await expect(page.locator("#app")).toHaveAttribute("data-step", "done");
  await page.evaluate(() => document.fonts.ready);
  return played;
}

function scoreLineFor(played, pattern) {
  const parts = [`caught ${pattern.filter(Boolean).length} of 5.`];
  for (const m of Object.keys(game.models)) parts.push(`${MODEL_NAMES[m]} caught ${played.filter((d) => d.claude[m].hit).length}.`);
  return parts.join(" ");
}

test("today's daily: the day's 5 in order, the done line with the countdown, the Daily share text, once per day", async ({ page }) => {
  const posts = [];
  page.on("request", (r) => r.url().endsWith("/api/answer") && posts.push(JSON.parse(r.postData()).doc));
  await fresh(page);
  // The intro: the daily is the primary choice, a random round the secondary one.
  const daily = page.locator("#daily");
  await expect(daily).toHaveText(`Play today's 5 (Daily #${N})`);
  await expect(daily).toBeEnabled();
  await expect(daily).toHaveClass(/\bprimary\b/);
  await expect(page.locator("#start")).toHaveText("Random round");
  await expect(page.locator("#start")).toHaveClass(/\bghost\b/);
  await expect(page.locator(".intro-note")).toHaveText("Daily: the same 5 documents for everyone, new at midnight UTC.");
  const d = await daily.boundingBox();
  const s = await page.locator("#start").boundingBox();
  if (page.viewportSize().width < 700) expect(s.y).toBeGreaterThanOrEqual(d.y + d.height);
  else expect(s.x).toBeGreaterThanOrEqual(d.x + d.width);
  await noSidewaysScroll(page);

  // The daily ignores the first-document rule: a new player gets the day's 5, not the fixed first one.
  await daily.click();
  await expect(page.locator("#app")).toHaveAttribute("data-step", /^(read|pick)$/);
  expect(await currentDocId(page)).toBe(today[0]);
  expect(today).not.toContain(game.first_doc);
  await expect(page.locator(".scoreboard")).toContainText("Doc 1 of 5");
  const pattern = [true, false, true, true, false];
  const played = await playFive(page, pattern);
  expect(played.map((x) => x.id)).toEqual(today);
  expect(posts).toEqual(today); // through POST /api/answer, like any answer

  // The score card.
  const line = scoreLineFor(played, pattern);
  await expect(page.locator(".score-line")).toHaveText(`You ${line}`);
  await expect(page.locator(".score-card .meta")).toContainText(`Daily #${N}`);
  const share = `The Taste Game Daily #${N}\n🟩🟥🟩🟩🟥\nI ${line}\nhttps://taste.elier.ai/daily/`;
  await expect(page.locator("#share-text")).toHaveText(share);
  const done = `Daily #${N} done: 3 of 5. Next daily in 5h 12m`;
  await expect(page.locator(".score-card .daily-done")).toHaveText(done);
  await expect(page.locator(".score-card #daily")).toHaveCount(0);
  // One primary action (Copy your score); the rest are text links, ranked under the cards.
  await expect(page.locator(".score-card .btn.primary:not(#join)")).toHaveCount(1);
  await expect(page.locator(".score-card .btn.primary:not(#join)")).toHaveText("Copy your score");
  await expect(page.locator("#again")).toHaveText("Play another round");
  expect(await page.locator("#again").evaluate((e) => e.classList.contains("btn"))).toBe(false);
  await noSidewaysScroll(page);
  const before = await cls(page);
  await page.waitForTimeout(1200);
  expect((await cls(page)) - before).toBeLessThan(0.001);
  await page.locator("#copy").click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(share);

  // The record, under taste:v1.
  const st = await saved(page);
  expect(st.daily).toEqual({
    "2026-12-09": {
      n: N, caught: 3, total: 5, perDoc: [1, 0, 1, 1, 0],
      models: Object.fromEntries(Object.keys(game.models).map((m) => [m, played.filter((x) => x.claude[m].hit).length])),
    },
  });

  // Back on the intro (a reload): the done line instead of the daily button; Random round is primary.
  await page.goto("/");
  await expect(page.locator("#start")).toBeEnabled();
  await expect(page.locator(".intro .daily-done")).toHaveText(done);
  await expect(page.locator("#daily")).toHaveCount(0);
  await expect(page.locator("#start")).toHaveClass(/\bprimary\b/);
  // /daily/ again the same day: the intro with the done line, no second daily.
  await page.goto("/daily/");
  await expect(page.locator("#start")).toBeEnabled();
  await expect(page.locator(".intro .daily-done")).toHaveText(done);
  expect(new URL(page.url()).pathname).toBe("/");
  await noSidewaysScroll(page);

  // After UTC midnight the next daily is there.
  await page.clock.setFixedTime(new Date("2026-12-10T00:00:30Z"));
  await page.goto("/");
  await expect(page.locator("#daily")).toHaveText(`Play today's 5 (Daily #${N + 1})`);
  await expect(page.locator("#daily")).toBeEnabled();
});

test("the countdown ticks, and at UTC midnight the done line turns back into the button", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-09T23:58:10Z") });
  await page.goto("/");
  await page.evaluate((s) => localStorage.setItem("taste:v1", JSON.stringify(s)), {
    seen: [], history: [], rounds: 1, posted: [], round: null,
    daily: { "2026-12-09": { n: 2, caught: 4, total: 5, perDoc: [1, 1, 1, 1, 0], models: { sonnet: 3, opus: 3 } } },
  });
  await page.goto("/");
  await expect(page.locator(".intro .daily-done")).toHaveText("Daily #2 done: 4 of 5. Next daily in 2m");
  await page.clock.runFor(60_000);
  await expect(page.locator(".intro .dd-b")).toHaveText("Next daily in 1m");
  await page.clock.runFor(60_000);
  await expect(page.locator("#daily")).toHaveText("Play today's 5 (Daily #3)");
  await expect(page.locator("#start")).toHaveClass(/\bghost\b/);
});

test("/daily/ opens straight into today's daily", async ({ page }) => {
  await fresh(page, "/daily/");
  await expect(page.locator("#app")).toHaveAttribute("data-step", /^(read|pick)$/);
  expect(await currentDocId(page)).toBe(today[0]);
  expect(new URL(page.url()).pathname).toBe("/");
  const st = await saved(page);
  expect(st.round).toMatchObject({ ids: today, mode: "daily", day: N, date: "2026-12-09" });
  // A reload resumes the daily where it was.
  await playDoc(page, game, true);
  await page.locator("#next").click();
  await page.reload();
  expect(await currentDocId(page)).toBe(today[1]);
});

test("a random round's score card offers today's daily; a first-time Random round still opens on the fixed document", async ({ page }) => {
  await page.route(/\/api\/answer$/, (r) => r.fulfill({ status: 204 }));
  await fresh(page);
  await page.locator("#start").click();
  expect(await currentDocId(page)).toBe(game.first_doc);
  await playFive(page, [true, true, false, false, true]);
  await expect(page.locator("#share-text")).toContainText(`The Taste Game: 5 PM docs. ${game.tagline}`);
  await expect(page.locator("#share-text")).toContainText("https://taste.elier.ai");
  await expect(page.locator("#share-text")).not.toContainText("/daily/");
  await expect(page.locator(".score-card .meta")).toContainText("Round done");
  const link = page.locator(".score-card #daily");
  await expect(link).toHaveText(`Play today's 5 (Daily #${N})`);
  expect(await link.evaluate((e) => e.classList.contains("btn"))).toBe(false);
  // Ranked: Play another round, then the daily, then Start over below them.
  const again = await page.locator("#again").boundingBox();
  const dl = await link.boundingBox();
  const so = await page.locator("#restart").boundingBox();
  expect(dl.y + dl.height / 2 >= again.y && (dl.x > again.x || dl.y >= again.y + again.height)).toBe(true);
  expect(so.y).toBeGreaterThanOrEqual(Math.max(again.y + again.height, dl.y + dl.height) - 1);
  await link.click();
  await expect(page.locator("#app")).toHaveAttribute("data-step", /^(read|pick)$/);
  expect(await currentDocId(page)).toBe(today[0]);
});

test("Start over clears the daily record; the daily button comes back", async ({ page }) => {
  await page.route(/\/api\/answer$/, (r) => r.fulfill({ status: 204 }));
  await fresh(page);
  await page.locator("#daily").click();
  await playFive(page, [true, true, true, false, false]);
  expect(Object.keys((await saved(page)).daily)).toEqual(["2026-12-09"]);
  page.once("dialog", (d) => d.accept());
  await page.locator("#restart").click();
  await expect(page.locator("#daily")).toHaveText(`Play today's 5 (Daily #${N})`);
  await expect(page.locator("#daily")).toBeEnabled();
  await expect(page.locator(".daily-done")).toHaveCount(0);
  expect(await saved(page)).toBeNull();
  await page.reload();
  await expect(page.locator("#daily")).toBeEnabled();
});

test("no layout shift on the intro while it loads, with or without today's daily done", async ({ page }) => {
  await fresh(page);
  await expect(page.locator("#daily")).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  expect(await cls(page)).toBeLessThan(0.01);
  await page.evaluate(() =>
    localStorage.setItem(
      "taste:v1",
      JSON.stringify({ seen: [], history: [], rounds: 1, posted: [], round: null, daily: { "2026-12-09": { n: 2, caught: 2, total: 5, perDoc: [1, 1, 0, 0, 0], models: {} } } }),
    ),
  );
  await page.goto("/");
  await expect(page.locator(".intro .daily-done")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  expect(await cls(page)).toBeLessThan(0.01);
  await noSidewaysScroll(page);
});
