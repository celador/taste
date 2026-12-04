import { test, expect } from "@playwright/test";
import { built, blockYouTube, startFresh, playDoc, noSidewaysScroll, toPick, currentDocId } from "./helpers.js";

// The dev server runs with --gap 0, so two rounds can be played in seconds (the 15 s rule is a
// Worker unit test). Projects: phone (390 px) and laptop (set to 1440 px here).
const game = built();
const models = Object.keys(game.models);
const rate = (c, n) => c / n;
const claudeHits = (m) => game.docs.filter((d) => d.claude[m].hit).length;

test.beforeEach(async ({ page, context }, info) => {
  await blockYouTube(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  if (info.project.name === "laptop") await page.setViewportSize({ width: 1440, height: 900 });
  // Layout shifts that were not caused by a click or a key, from page load on.
  await page.addInitScript(() => {
    window.__shifts = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) window.__shifts.push(e.value);
    }).observe({ type: "layout-shift", buffered: true });
  });
});

const cls = (page) => page.evaluate(() => window.__shifts.reduce((a, b) => a + b, 0));
const sbValues = (page) =>
  page.locator(".sb-who").evaluateAll((els) => Object.fromEntries(els.map((e) => [e.dataset.who, e.querySelector(".sb-v").textContent])));

test("live scoreboard: on read, pick and reveal; counts up on each reveal; one line; nothing moves", async ({ page }) => {
  await startFresh(page);
  const sb = page.locator(".scoreboard");
  const expected = { you: 0, ...Object.fromEntries(models.map((m) => [m, 0])) };
  const pattern = [true, false, true, true, false];
  let first = null;
  for (let i = 0; i < 5; i++) {
    await expect(sb).toBeVisible();
    await expect(sb.locator(".sb-doc")).toHaveText(`Doc ${i + 1} of 5`);
    expect(await sbValues(page)).toEqual(Object.fromEntries(Object.entries(expected).map(([k, v]) => [k, String(v)])));
    const atStart = await sb.boundingBox();
    if (!first) first = atStart;
    await toPick(page);
    const onPick = await sb.boundingBox();
    // Same place, same size on every screen of the round (read, pick, reveal) and on every document.
    expect(onPick).toEqual(atStart);
    expect(atStart.y).toBe(first.y);
    expect(atStart.height).toBeLessThanOrEqual(40); // one line
    const id = await currentDocId(page);
    const doc = game.docs.find((d) => d.id === id);
    const others = doc.options.map((o) => o.id).filter((o) => o !== doc.answer);
    const picks = pattern[i] ? [doc.answer, others[0], others[1]] : others.slice(0, 3);
    for (const p of picks) await page.locator(`[data-option-id="${p}"]`).click();
    const boxes = await page.locator(".sb-v").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
    await page.locator("#lock").click();
    await expect(page.locator("#app")).toHaveAttribute("data-step", "reveal");
    expect(await sb.boundingBox()).toEqual(atStart);
    if (pattern[i]) expected.you += 1;
    for (const m of models) if (doc.claude[m].hit) expected[m] += 1;
    // The reveal counts up to the new score.
    await expect.poll(() => sbValues(page)).toEqual(Object.fromEntries(Object.entries(expected).map(([k, v]) => [k, String(v)])));
    expect(await page.locator(".sb-v").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))).toEqual(boxes);
    await noSidewaysScroll(page);
    await page.locator("#next").click();
  }
  await expect(page.locator("#app")).toHaveAttribute("data-step", "done");
  await expect(page.locator(".scoreboard")).toHaveCount(0);
  await expect(page.locator(".score-line")).toContainText(`You caught ${expected.you} of 5.`);
  expect(await cls(page)).toBeLessThan(0.01);
});

test("the scoreboard stays on one line at 360 px", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone widths");
  await page.setViewportSize({ width: 360, height: 780 });
  await startFresh(page);
  const sb = await page.locator(".scoreboard").boundingBox();
  expect(sb.height).toBeLessThanOrEqual(40);
  const fits = await page.locator(".scoreboard").evaluate((e) => e.scrollWidth <= e.clientWidth);
  expect(fits).toBe(true);
  await noSidewaysScroll(page);
});

// Play one round on the current screen flow; catches[i] says whether doc i is caught. Returns picks.
async function playRound(page, catches) {
  const played = [];
  for (let i = 0; i < 5; i++) {
    const p = await playDoc(page, game, catches[i]);
    played.push(p);
    await page.locator("#next").click();
  }
  await expect(page.locator("#app")).toHaveAttribute("data-step", "done");
  return played;
}

test("join with arcade initials, play a second round, rank on the score card, in the share text and on /leaderboard/", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  // Phone catches all 10 (above both Claude rows); laptop catches 4 of 10 (below both on the fixtures).
  const catches = phone ? Array(10).fill(true) : [true, false, true, false, false, true, false, true, false, false];
  const initials = phone ? "PHO" : "LAP";
  await startFresh(page);
  await playRound(page, catches.slice(0, 5));

  // Not joined yet: the join form, and how many documents are still needed.
  const lb = page.locator(".lb-sc");
  await expect(lb).toContainText("5 more documents to join the leaderboard");
  await expect(page.locator(".ini-in")).toHaveCount(3);
  await expect(page.locator("#share-text")).not.toContainText("Leaderboard");
  await expect(lb.locator('a[href="/leaderboard/"]')).toBeVisible();
  // Two letters are not enough: the rule shows and nothing is sent.
  await page.locator("#ini-0").click();
  await page.keyboard.type("p1h"); // digits are dropped; each letter moves to the next slot
  await expect(page.locator("#ini-0")).toHaveValue("P");
  await expect(page.locator("#ini-1")).toHaveValue("H");
  await expect(page.locator("#ini-2")).toHaveValue("");
  await page.locator("#join").click();
  await expect(page.locator(".join-err")).toHaveText("Enter 3 letters, A to Z.");
  await expect(page.locator("#ini-2")).toBeFocused();
  // Tap through the alphabet on the third slot, then type over it.
  await page.locator('.ini-step[data-slot="2"][data-dir="1"]').click();
  await expect(page.locator("#ini-2")).toHaveValue("A");
  await page.locator('.ini-step[data-slot="2"][data-dir="-1"]').click();
  await page.locator('.ini-step[data-slot="2"][data-dir="-1"]').click();
  await expect(page.locator("#ini-2")).toHaveValue("Y");
  await page.locator("#ini-0").click();
  await page.keyboard.type(initials.toLowerCase());
  for (let i = 0; i < 3; i++) await expect(page.locator(`#ini-${i}`)).toHaveValue(initials[i]);
  const joined = page.waitForResponse((r) => r.url().endsWith("/api/player"));
  await page.locator("#join").click();
  const res = await joined;
  expect(res.status()).toBe(201);
  const sent = JSON.parse(res.request().postData());
  expect(sent.history).toHaveLength(5); // round 1 goes along for re-scoring
  expect(sent.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(Object.keys(sent).sort()).toEqual(["history", "initials", "token"]);
  expect(sent.initials).toBe(initials);
  await expect(lb).toContainText(`Playing as ${initials}`);
  await expect(lb).toContainText("5 more documents to join the leaderboard");
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("taste:player")));
  expect(stored).toEqual({ token: sent.token, initials });

  // Round 2: answers now carry the token.
  await page.locator("#again").click();
  const answerPost = page.waitForRequest((r) => r.url().endsWith("/api/answer"));
  await playRound(page, catches.slice(5));
  expect(JSON.parse((await answerPost).postData()).token).toBe(sent.token);

  // The score card: rank and catch rate.
  const caught = catches.filter(Boolean).length;
  await expect(lb).toHaveClass(/ranked/);
  const line = await lb.locator(".lb-sc-line").innerText();
  const m = /#(\d+)\s+of (\d+) players?, catching (\d+)% \((\d+) of (\d+)\)/.exec(line.replace(/\s+/g, " "));
  expect(m, line).not.toBeNull();
  const [rank, total] = [+m[1], +m[2]];
  expect([+m[3], +m[4], +m[5]]).toEqual([Math.round((caught / 10) * 100), caught, 10]);
  // The share text gains the rank line, and the copy button copies it.
  const rankText = `Leaderboard: #${rank} of ${total}, catching ${Math.round((caught / 10) * 100)}% of guest points`;
  await expect(page.locator("#share-text")).toContainText(rankText);
  await page.locator("#copy").click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`${rankText}\nhttps://taste.elier.ai`);
  await noSidewaysScroll(page);

  // New initials keep the record: same rank. ▲ on the last slot moves its letter on by one.
  await page.locator("#rename").click();
  for (let i = 0; i < 3; i++) await expect(page.locator(`#ini-${i}`)).toHaveValue(initials[i]);
  await page.locator('.ini-step[data-slot="2"][data-dir="1"]').click();
  const renamed = initials.slice(0, 2) + String.fromCharCode(initials.charCodeAt(2) + 1);
  await expect(page.locator("#ini-2")).toHaveValue(renamed[2]);
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/player"));
  await page.locator("#join").click();
  expect((await saved).status()).toBe(200);
  await expect(lb).toContainText(`Playing as ${renamed}`);
  await expect(lb.locator(".lb-sc-line")).toContainText(`#${rank} of`);

  // /leaderboard/ from the score card: own row highlighted with the same rank, placed right against the Claude rows.
  await lb.locator('a[href="/leaderboard/"]').click();
  await expect(page).toHaveURL(/\/leaderboard\/$/);
  const mine = page.locator(".lb-row.me");
  await expect(mine).toHaveCount(1);
  await expect(mine.locator(".ini")).toHaveText(renamed);
  await expect(mine.locator(".you-tag")).toHaveText("You");
  await expect(page.locator("#lb-you")).toContainText(`#${rank}`);
  const rows = await page.locator(".lb-row").evaluateAll((els) =>
    els.map((e) => ({ me: e.classList.contains("me"), claude: e.dataset.who || null, rank: e.querySelector(".lb-rank").textContent.replace(/\D/g, "") })),
  );
  const at = rows.findIndex((r) => r.me);
  expect(+rows[at].rank).toBe(rank);
  expect(rows.slice(0, at).filter((r) => !r.claude)).toHaveLength(rank - 1); // ranks count players only
  for (const mdl of models) {
    const cAt = rows.findIndex((r) => r.claude === mdl);
    expect(cAt, `${mdl} row`).toBeGreaterThanOrEqual(0);
    const above = rate(caught, 10) > rate(claudeHits(mdl), game.docs.length);
    expect(at < cAt, `${renamed} vs ${mdl}`).toBe(above);
  }
  await expect(page.locator(`.lb-row[data-who="opus"] .lb-n`)).toHaveText(String(game.docs.length));
  await expect(page.locator(`.lb-row[data-who="opus"] .lb-pct`)).toContainText(`${Math.round((claudeHits("opus") / game.docs.length) * 100)}%`);
  await expect(page.locator(`.lb-row[data-who="opus"] .wn`)).toHaveText("Claude Opus");
  await expect(page.locator("h1")).toContainText(/out-judging Claude Opus|passed Claude Opus yet/);
  await noSidewaysScroll(page);
  expect(await cls(page)).toBeLessThan(0.01);
  // The nav links the board on every page.
  await expect(page.locator('nav a[href="/leaderboard/"]')).toHaveAttribute("aria-current", "page");
  await page.goto("/how/");
  await expect(page.locator('nav a[href="/leaderboard/"]')).toBeVisible();
  await expect(page.locator("#leaderboard")).toContainText("after 10 documents (2 rounds)");
});

test("players who never join play as before: no token sent, nothing stored", async ({ page }) => {
  await startFresh(page);
  const req = page.waitForRequest((r) => r.url().endsWith("/api/answer"));
  await playDoc(page, game, true);
  expect(Object.keys(JSON.parse((await req).postData())).sort()).toEqual(["doc", "picks"]);
  expect(await page.evaluate(() => localStorage.getItem("taste:player"))).toBeNull();
});

test("API down: the game plays a full round, the score card and copy text skip the rank", async ({ page }) => {
  await page.route("**/api/**", (r) => r.abort());
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("taste:player", JSON.stringify({ token: "t".repeat(43), initials: "OFF" }));
  });
  await page.goto("/");
  await page.locator("#start").click();
  await playRound(page, [true, false, true, false, true]);
  await expect(page.locator(".score-line")).toContainText("You caught 3 of 5.");
  await expect(page.locator(".lb-sc")).toContainText("Leaderboard unavailable.");
  await expect(page.locator("#share-text")).not.toContainText("Leaderboard");
  await noSidewaysScroll(page);
});

test("/leaderboard/ has no sideways scroll and no layout shift for a visitor", async ({ page }) => {
  await page.goto("/leaderboard/");
  await expect(page.locator(`.lb-row[data-who="opus"]`)).toBeVisible();
  await expect(page.locator("#lb-you")).toContainText("Play 2 rounds to get on the board.");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await noSidewaysScroll(page);
  expect(await cls(page)).toBeLessThan(0.01);
});
