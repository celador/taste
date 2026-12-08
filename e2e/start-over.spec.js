import { test, expect } from "@playwright/test";
import { built, blockYouTube, startFresh, playDoc, currentDocId, noSidewaysScroll } from "./helpers.js";

// Start over on the score card: a confirm, then this device's progress goes and the intro comes back,
// so the next round opens on the fixed first document. The leaderboard identity stays.
// Projects: phone (390 px) and laptop (set to 1440 px here).
const game = built();
const ASK = "Start over? This clears your rounds and progress on this device. Your leaderboard score stays as it is.";

test.beforeEach(async ({ page }, info) => {
  await blockYouTube(page);
  if (info.project.name === "laptop") await page.setViewportSize({ width: 1440, height: 900 });
  // Layout shifts that were not caused by a click or a key.
  await page.addInitScript(() => {
    window.__shifts = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) window.__shifts.push(e.value);
    }).observe({ type: "layout-shift", buffered: true });
  });
});

const cls = (page) => page.evaluate(() => window.__shifts.reduce((a, b) => a + b, 0));
const saved = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);

async function playRound(page) {
  for (let i = 0; i < 5; i++) {
    await playDoc(page, game, i % 2 === 0);
    await page.locator("#next").click();
  }
  await expect(page.locator("#app")).toHaveAttribute("data-step", "done");
  await page.evaluate(() => document.fonts.ready);
}

// Accept or dismiss the native confirm, and check its wording.
function answerConfirm(page, accept) {
  return new Promise((ok) =>
    page.once("dialog", async (d) => {
      const msg = { type: d.type(), message: d.message() };
      await (accept ? d.accept() : d.dismiss());
      ok(msg);
    }),
  );
}

test("Start over: a quiet link under Play another round; cancel keeps everything; OK brings back the intro and the first document", async ({ page }) => {
  await startFresh(page);
  expect(await currentDocId(page)).toBe(game.first_doc);
  await playRound(page);

  // The link: below the main action, a text link and not a second button.
  const link = page.locator("#restart");
  await expect(link).toHaveText("Start over");
  await expect(link).toBeVisible();
  expect(await link.evaluate((e) => e.classList.contains("btn"))).toBe(false);
  await expect(page.locator(".score-card .btn.ghost")).toHaveCount(1); // Challenge a friend, ranked above it
  await expect(page.locator(".score-card .btn.ghost")).toHaveAttribute("id", "challenge");
  const again = await page.locator("#again").boundingBox();
  const lb = await link.boundingBox();
  expect(lb.y, "Start over sits below Play another round").toBeGreaterThanOrEqual(again.y + again.height);
  // Last in rank: smaller and quieter than Play another round (itself a text link under Copy your score).
  const size = (sel) => page.locator(sel).evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(await size("#restart")).toBeLessThan(await size("#again"));
  const look = await link.evaluate((e) => {
    const s = getComputedStyle(e);
    return { bg: s.backgroundColor, border: s.borderTopWidth, deco: s.textDecorationLine, size: parseFloat(s.fontSize) };
  });
  expect(look).toEqual({ bg: "rgba(0, 0, 0, 0)", border: "0px", deco: "underline", size: 14 });
  await noSidewaysScroll(page);
  // Nothing on the score card moves after it shows.
  const before = await cls(page);
  await page.waitForTimeout(1200);
  expect(await cls(page)).toBeLessThan(0.01);
  expect((await cls(page)) - before).toBeLessThan(0.001);

  // Cancel: the score card and the progress stay.
  const progress = await saved(page, "taste:v1");
  expect(progress.rounds).toBe(1);
  expect(progress.history).toHaveLength(5);
  const dismissed = answerConfirm(page, false);
  await link.click();
  expect(await dismissed).toEqual({ type: "confirm", message: ASK });
  await expect(page.locator("#app")).toHaveAttribute("data-step", "done");
  await expect(page.locator(".score-line")).toBeVisible();
  expect(await saved(page, "taste:v1")).toEqual(progress);

  // OK: progress cleared, the intro as a new player sees it.
  const accepted = answerConfirm(page, true);
  await link.click();
  expect((await accepted).message).toBe(ASK);
  await expect(page.locator("#app")).toHaveClass(/\bintro\b/);
  await expect(page.locator("#app")).not.toHaveAttribute("data-step");
  await expect(page.locator("h1")).toHaveText(`5 PM docs. ${game.tagline}`);
  await expect(page.locator("#start")).toHaveText("Random round");
  await expect(page.locator("#start")).toBeEnabled();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await saved(page, "taste:v1")).toBeNull();
  await noSidewaysScroll(page);

  // The next round opens on the fixed first document again, and a reload keeps the fresh start.
  await page.locator("#start").click();
  await expect(page.locator("#app")).toHaveAttribute("data-step", /^(read|pick)$/);
  expect(await currentDocId(page)).toBe(game.first_doc);
  const fresh = await saved(page, "taste:v1");
  expect(fresh).toMatchObject({ seen: [], history: [], rounds: 0, posted: [] });
  expect(fresh.round.ids[0]).toBe(game.first_doc);
});

test("Start over keeps a joined player's leaderboard identity and rank", async ({ page }, info) => {
  // Join through the API with 10 answered documents, so the player is ranked from the start.
  const token = `startover${info.project.name}`.padEnd(43, "x");
  const initials = info.project.name === "phone" ? "SOP" : "SOL";
  const history = game.docs.filter((d) => d.id !== game.first_doc).slice(0, 10).map((d) => ({ doc: d.id, picks: d.claude.opus.picks }));
  const player = { token, initials };
  await page.goto("/");
  // From the page, as the game sends it (the Worker checks the origin).
  const status = await page.evaluate(
    (body) => fetch("/api/player", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.status),
    { token, initials, history },
  );
  expect(status).toBe(201);
  await page.evaluate((p) => {
    localStorage.clear();
    localStorage.setItem("taste:player", JSON.stringify(p));
  }, player);
  await page.goto("/");
  await page.locator("#start").click();
  await playRound(page);
  const lb = page.locator(".lb-sc");
  await expect(lb).toHaveClass(/ranked/);
  await expect(lb).toContainText(`Playing as ${initials}`);
  const rankLine = (await lb.locator(".lb-sc-line").innerText()).replace(/\s+/g, " ");
  const [, answered] = /\((\d+) of (\d+)\)/.exec(rankLine).slice(1);

  const accepted = answerConfirm(page, true);
  await page.locator("#restart").click();
  await accepted;
  await expect(page.locator("#start")).toBeEnabled();
  expect(await saved(page, "taste:player")).toEqual(player);
  expect(await saved(page, "taste:v1")).toBeNull();

  // Another round from the first document: the token still goes along and the rank line still shows.
  // The server keeps the first answer per document (Worker unit tests), so the count never drops.
  await page.locator("#start").click();
  expect(await currentDocId(page)).toBe(game.first_doc);
  const post = page.waitForRequest((r) => r.url().endsWith("/api/answer"));
  await playDoc(page, game, true);
  expect(JSON.parse((await post).postData()).token).toBe(token);
  await page.locator("#next").click();
  for (let i = 1; i < 5; i++) {
    await playDoc(page, game, true);
    await page.locator("#next").click();
  }
  await expect(page.locator("#app")).toHaveAttribute("data-step", "done");
  await expect(lb).toHaveClass(/ranked/);
  await expect(lb).toContainText(`Playing as ${initials}`);
  await expect(lb.locator(".lb-sc-line")).toContainText(/#\d+ of \d+ players?/);
  const after = (await lb.locator(".lb-sc-line").innerText()).replace(/\s+/g, " ");
  expect(+/\((\d+) of (\d+)\)/.exec(after)[2]).toBeGreaterThanOrEqual(+answered);
  expect(await saved(page, "taste:player")).toEqual(player);
  await noSidewaysScroll(page);
});
