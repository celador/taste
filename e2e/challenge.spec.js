import { test, expect } from "@playwright/test";
import { built, blockYouTube, playDoc, currentDocId, noSidewaysScroll } from "./helpers.js";
import { encodeChallenge } from "../src/lib/challenge.js";

// Challenge a friend: a link from the score card with the round's 5 documents, the challenger's
// result on each and their initials; the friend plays the same 5 in order and gets a head-to-head card.
// Projects: phone (390 px, the share sheet) and laptop (set to 1440 px here, the link is copied).
const game = built();
const byId = new Map(game.docs.map((d) => [d.id, d]));
const models = Object.keys(game.models);

test.beforeEach(async ({ page, context }, info) => {
  await blockYouTube(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  if (info.project.name === "laptop") await page.setViewportSize({ width: 1440, height: 900 });
});

const shifts = () => {
  window.__shifts = [];
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) if (!e.hadRecentInput) window.__shifts.push(e.value);
  }).observe({ type: "layout-shift", buffered: true });
};
const cls = (page) => page.evaluate(() => window.__shifts.reduce((a, b) => a + b, 0));

async function playFive(page, pattern) {
  const ids = [];
  for (let i = 0; i < 5; i++) {
    ids.push((await playDoc(page, game, pattern[i])).doc.id);
    await page.locator("#next").click();
  }
  await expect(page.locator("#app")).toHaveAttribute("data-step", "done");
  await page.evaluate(() => document.fonts.ready);
  return ids;
}

// A second player on a fresh browser (no shared localStorage), same size as the project's.
async function friend(browser, info, baseURL) {
  const phone = info.project.name === "phone";
  const ctx = await browser.newContext({
    baseURL,
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: phone,
    hasTouch: phone,
  });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await ctx.newPage();
  await blockYouTube(page);
  await page.addInitScript(shifts);
  return { ctx, page };
}

test("challenge a friend: the link from the score card, the friend's round on the same 5, the head-to-head card", async ({ page, browser }, info) => {
  const phone = info.project.name === "phone";
  // The challenger joins the leaderboard (through the API, as the game does) so the link carries JAN.
  const token = `challenger${info.project.name}`.padEnd(43, "x");
  await page.goto("/");
  const status = await page.evaluate(
    (body) => fetch("/api/player", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.status),
    { token, initials: "JAN", history: [] },
  );
  expect([200, 201]).toContain(status);
  await page.evaluate((p) => {
    localStorage.clear();
    localStorage.setItem("taste:player", JSON.stringify(p));
  }, { token, initials: "JAN" });
  if (phone) {
    // The phone's share sheet, recorded instead of opened.
    await page.addInitScript(() => {
      navigator.share = async (d) => {
        window.__shared = d;
      };
    });
  }
  await page.goto("/");
  await page.locator("#start").click();
  const mine = [true, false, true, false, false];
  const ids = await playFive(page, mine);

  // Ranked under the cards: Challenge a friend (an outlined button), Play another round, Start over.
  const ch = page.locator("#challenge");
  await expect(ch).toHaveText("Challenge a friend");
  await expect(ch).toHaveClass(/\bghost\b/);
  await expect(page.locator(".score-card .btn.primary:not(#join)")).toHaveCount(1);
  const yCh = (await ch.boundingBox()).y;
  const yAgain = (await page.locator("#again").boundingBox()).y;
  const yRestart = (await page.locator("#restart").boundingBox()).y;
  expect(yCh).toBeLessThan(yAgain);
  expect(yAgain).toBeLessThan(yRestart);
  await noSidewaysScroll(page);

  await ch.click();
  let link;
  if (phone) {
    await expect.poll(() => page.evaluate(() => window.__shared?.url)).toMatch(/^https:\/\/taste\.elier\.ai\/c\//);
    const shared = await page.evaluate(() => window.__shared);
    expect(shared.text).toBe("I caught 2 of 5 on The Taste Game. Can you beat me?");
    expect(shared.title).toBe("The Taste Game");
    link = shared.url;
  } else {
    await expect(page.locator(".ch-note")).toHaveText("Link copied");
    link = await page.evaluate(() => navigator.clipboard.readText());
  }
  expect(link).toMatch(/^https:\/\/taste\.elier\.ai\/c\/[0-9a-z]{11}jan$/);
  expect(link).toBe(`https://taste.elier.ai/c/${encodeChallenge({ ids, caught: mine, initials: "JAN" })}`);
  const path = new URL(link).pathname;

  // The friend opens it on another device.
  const { ctx, page: f } = await friend(browser, info, info.project.use.baseURL);
  const answers = [];
  f.on("request", (r) => r.url().endsWith("/api/answer") && answers.push(JSON.parse(r.postData()).doc));
  await f.goto(path);
  await expect(f.locator(".intro-note")).toHaveText("JAN caught 2 of 5. Can you beat them?");
  await expect(f.locator('meta[property="og:title"]')).toHaveAttribute("content", "JAN caught 2 of 5 on The Taste Game. Can you beat them?");
  const accept = f.locator("#accept");
  await expect(accept).toHaveText("Take the challenge");
  await expect(accept).toBeEnabled();
  await expect(accept).toHaveClass(/\bprimary\b/);
  await expect(f.locator("#start")).toHaveText("Random round");
  await f.evaluate(() => document.fonts.ready);
  await f.waitForTimeout(300);
  expect(await cls(f), "the challenge intro doesn't move while it loads").toBeLessThan(0.01);
  await noSidewaysScroll(f);
  await accept.click();
  expect(new URL(f.url()).pathname).toBe("/");
  expect(await currentDocId(f)).toBe(ids[0]);
  const theirs = [true, true, true, false, true];
  const played = await playFive(f, theirs);
  expect(played).toEqual(ids); // the same 5, in the same order
  expect(answers).toEqual(ids); // posted like any answer

  // Head to head: You, JAN, Sonnet, Opus, a square per document, and the verdict.
  await expect(f.locator(".score-card .meta")).toContainText("Challenge from JAN");
  await expect(f.locator(".h2h-verdict")).toHaveText("You beat JAN");
  const rows = f.locator(".h2h-row");
  await expect(rows).toHaveCount(2 + models.length);
  const squares = async (who) => (await f.locator(`.h2h-row[data-who="${who}"] .sq i`).evaluateAll((els) => els.map((e) => e.className))).join(" ");
  const sq = (bits) => bits.map((b) => (b ? "h" : "m")).join(" ");
  expect(await squares("you")).toBe(sq(theirs));
  expect(await squares("friend")).toBe(sq(mine));
  await expect(f.locator('.h2h-row[data-who="friend"] .wn')).toHaveText("JAN");
  await expect(f.locator('.h2h-row[data-who="friend"] .h2h-n')).toHaveText("2 of 5");
  await expect(f.locator('.h2h-row[data-who="you"] .h2h-n')).toHaveText("4 of 5");
  for (const m of models) expect(await squares(m)).toBe(sq(ids.map((id) => byId.get(id).claude[m].hit)));
  // The share text stays the random round's.
  await expect(f.locator("#share-text")).toContainText(`The Taste Game: 5 PM docs. ${game.tagline}`);
  await noSidewaysScroll(f);
  const before = await cls(f);
  await f.waitForTimeout(1000);
  expect((await cls(f)) - before).toBeLessThan(0.001);

  // The chain goes on: the friend's own link, their results on the same 5 (no initials: not joined).
  if (phone) await f.evaluate(() => (navigator.share = async (d) => (window.__shared = d)));
  await f.locator("#challenge").click();
  const next = phone
    ? await f.evaluate(() => window.__shared.url)
    : (await expect(f.locator(".ch-note")).toHaveText("Link copied"), await f.evaluate(() => navigator.clipboard.readText()));
  expect(next).toBe(`https://taste.elier.ai/c/${encodeChallenge({ ids, caught: theirs })}`);
  await ctx.close();
});

test("a challenge the friend loses, from a link without initials", async ({ page }) => {
  await page.route(/\/api\/answer$/, (r) => r.fulfill({ status: 204 }));
  const ids = game.docs.slice(3, 8).map((d) => d.id);
  const code = encodeChallenge({ ids, caught: [true, true, true, true, false] });
  await page.goto(`/c/${code}`);
  await expect(page.locator(".intro-note")).toHaveText("A friend caught 4 of 5. Can you beat them?");
  await page.locator("#accept").click();
  expect(await playFive(page, [true, false, true, false, false])).toEqual(ids);
  await expect(page.locator(".h2h-verdict")).toHaveText("Your friend wins");
  await expect(page.locator('.h2h-row[data-who="friend"] .wn')).toHaveText("Friend");
  await expect(page.locator(".score-card .meta")).toContainText("Challenge from a friend");
  // Back to normal afterwards: Play another round is a random round, the intro has the daily again.
  await page.locator("#again").click();
  await expect(page.locator("#app")).toHaveAttribute("data-step", /^(read|pick)$/);
  expect(ids).not.toContain(await currentDocId(page));
});

test("bad or tampered codes fall back to the normal intro, no error page", async ({ page }) => {
  const ids = game.docs.slice(0, 5).map((d) => d.id);
  const good = encodeChallenge({ ids, caught: [true, false, false, false, false], initials: "JAN" });
  for (const bad of ["zzzzzzzzzzz", good.slice(0, 9), `${good}q`, `${good.slice(0, 11)}xxx`, `${good.slice(0, 2)}${good.slice(0, 2)}${good.slice(4)}`]) {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const r = await page.goto(`/c/${bad}`);
    expect(r.status(), bad).toBe(200);
    await expect(page.locator("#start")).toBeEnabled();
    await expect(page.locator(".intro-note"), bad).toHaveText("Daily: the same 5 documents for everyone, new at midnight UTC.");
    await expect(page.locator("#accept")).toHaveCount(0);
    await expect(page.locator("#daily")).toBeVisible();
    expect(new URL(page.url()).pathname, bad).toBe("/");
    expect(errors, bad).toEqual([]);
  }
  // An upper-cased good code still works.
  await page.goto(`/c/${good.toUpperCase()}`);
  await expect(page.locator(".intro-note")).toHaveText("JAN caught 1 of 5. Can you beat them?");
});

test("the Worker's link preview for /c/<code>", async ({ request }) => {
  const ids = game.docs.slice(0, 5).map((d) => d.id);
  const code = encodeChallenge({ ids, caught: [true, true, true, false, false], initials: "JAN" });
  const html = await (await request.get(`/c/${code}`)).text();
  const t = "JAN caught 3 of 5 on The Taste Game. Can you beat them?";
  expect(html).toContain(`<meta property="og:title" content="${t}">`);
  expect(html).toContain(`<meta name="twitter:title" content="${t}">`);
  expect(html).toContain('<meta property="og:image" content="https://taste.elier.ai/static/og.png">');
  expect(html).toContain(`<title>${t}</title>`);
  const plain = await (await request.get("/c/nope")).text();
  expect(plain).toContain(`<meta property="og:title" content="The Taste Game: 5 PM docs. ${game.tagline.replace("'", "&#39;")}">`);
});

test("Start over from a challenge's score card: the normal intro, the challenge gone", async ({ page }) => {
  await page.route(/\/api\/answer$/, (r) => r.fulfill({ status: 204 }));
  const ids = game.docs.slice(5, 10).map((d) => d.id);
  await page.goto(`/c/${encodeChallenge({ ids, caught: [false, false, true, false, false], initials: "BOB" })}`);
  await page.evaluate(() => localStorage.clear());
  await page.locator("#accept").click();
  await playFive(page, [true, true, false, false, false]);
  await expect(page.locator(".h2h-verdict")).toHaveText("You beat BOB");
  page.once("dialog", (d) => d.accept());
  await page.locator("#restart").click();
  await expect(page.locator(".intro-note")).toHaveText("Daily: the same 5 documents for everyone, new at midnight UTC.");
  await expect(page.locator("#daily")).toBeEnabled();
  await expect(page.locator("#accept")).toHaveCount(0);
  await page.locator("#start").click();
  expect(await currentDocId(page)).toBe(game.first_doc);
});
