import { test, expect } from "@playwright/test";
import { built, asPick1, blockYouTube, startFresh, playDoc, currentDocId, noSidewaysScroll } from "./helpers.js";

const game = built();
const MODEL_NAMES = { sonnet: "Claude Sonnet", opus: "Claude Opus" };
const models = Object.keys(game.models);

test.beforeEach(async ({ page, context }) => {
  await blockYouTube(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
});

async function playRound(page, g, pattern) {
  const played = [];
  for (let i = 0; i < 5; i++) {
    const { doc, picks } = await playDoc(page, g, pattern[i]);
    played.push({ doc, picks });
    await expect(page.locator(".verdict")).toHaveText(pattern[i] ? "You caught it." : "You missed it.");
    await page.locator("#next").click();
  }
  await expect(page.locator("#app")).toHaveAttribute("data-step", "done");
  return played;
}

function expectedScore(g, played, pattern) {
  const caught = pattern.filter(Boolean).length;
  const parts = [`caught ${caught} of 5.`];
  for (const m of Object.keys(g.models)) {
    parts.push(`${MODEL_NAMES[m]} caught ${played.filter((p) => p.doc.claude[m].hit).length}.`);
  }
  return parts.join(" ");
}

test("a full pick-3 round: read, pick, reveal, score card, copy text", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toHaveText(`Taste: 5 PM docs. ${game.tagline}`);
  await startFresh(page);
  expect(await currentDocId(page)).toBe(game.first_doc);

  const pattern = [true, false, true, true, false];
  const played = [];
  const orders = [];
  for (let i = 0; i < 5; i++) {
    const id = await currentDocId(page);
    const doc = game.docs.find((d) => d.id === id);
    await expect(page.locator(".paper")).not.toBeEmpty();
    await page.locator("#to-pick").click();
    orders.push(await page.locator("[data-option-id]").evaluateAll((els) => els.map((e) => e.dataset.optionId).join("")));
    await expect(page.locator("[data-option-id]")).toHaveCount(8);
    await expect(page.locator("#lock")).toBeDisabled();
    await page.goto("/"); // resumes the saved round at the pick step
    await expect(page.locator("#app")).toHaveAttribute("data-step", "pick");
    const others = doc.options.map((o) => o.id).filter((o) => o !== doc.answer);
    const picks = pattern[i] ? [doc.answer, others[0], others[1]] : others.slice(0, 3);
    for (const p of picks) await page.locator(`[data-option-id="${p}"]`).click();
    // A fourth pick is ignored.
    await page.locator(`[data-option-id="${others[5]}"]`).click();
    await expect(page.locator('[aria-pressed="true"]')).toHaveCount(3);
    await page.locator("#lock").click();
    played.push({ doc, picks });

    // Reveal
    await expect(page.locator(".verdict")).toHaveText(pattern[i] ? "You caught it." : "You missed it.");
    await expect(page.locator(".answer").first()).toHaveText(doc.options.find((o) => o.id === doc.answer).text);
    await expect(page.locator(".guest-quote figcaption")).toHaveText(`${doc.guest}, a guest on the show, said:`);
    await expect(page.locator(".guest-quote blockquote")).toHaveText(doc.quote);
    await expect(page.locator(".clip-line a")).toHaveAttribute("href", doc.clip_url);
    const start = new URL(doc.clip_url).searchParams.get("t").replace("s", "");
    await expect(page.locator(".player iframe")).toHaveAttribute("src", new RegExp(`start=${start}`));
    await expect(page.locator(".clip-note")).toHaveCount(doc.clip_aligned ? 0 : 1);
    await expect(page.locator(".credit-link").first()).toHaveAttribute("href", "https://www.news.aakashg.com");
    for (const m of models) {
      await expect(page.locator(`.scoreboard [data-who="${m}"]`)).toContainText(doc.claude[m].hit ? "caught it" : "missed it");
    }
    await expect(page.locator('.scoreboard [data-who="you"]')).toContainText(pattern[i] ? "caught it" : "missed it");
    await expect(page.locator(".player-pct")).toHaveCount(0); // fewer than 30 answers
    await page.locator("#next").click();
  }

  // Options were shown in random order (identity order on all 5 docs is ~1 in 10^23).
  expect(orders.some((o) => o !== "abcdefgh")).toBe(true);

  // Score card
  await expect(page.locator("#app")).toHaveAttribute("data-step", "done");
  const line = expectedScore(game, played, pattern);
  await expect(page.locator(".score-line")).toHaveText(`You ${line}`);
  await expect(page.locator(".squares")).toHaveText("🟩🟥🟩🟩🟥");
  await expect(page.locator(".watch li")).toHaveCount(2);
  await expect(page.locator(".tally li").first()).toBeVisible();
  const share = `Taste: 5 PM docs. ${game.tagline}\n🟩🟥🟩🟩🟥\nI ${line}\nhttps://taste.elier.ai`;
  await expect(page.locator("#share-text")).toHaveText(share);
  await page.locator("#copy").click();
  await expect(page.locator(".copied")).toHaveText("Copied. Paste it in a comment.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(share);

  // Tally: plain counts by type, no labels like strong/weak.
  const tally = await page.locator(".tally").innerText();
  expect(tally).not.toMatch(/strong|weak/i);
  const total = (await page.locator(".tally li").allInnerTexts())
    .map((t) => +/(\d+) of (\d+)/.exec(t)[2])
    .reduce((a, b) => a + b, 0);
  expect(total).toBe(5);

  // Another round: unseen docs first, never the fixed first doc again at the start.
  await page.locator("#again").click();
  await expect(page.locator("#app")).toHaveAttribute("data-step", "read");
  const next = await currentDocId(page);
  expect(played.map((p) => p.doc.id)).not.toContain(next);
});

test("a full pick-1 round", async ({ page }) => {
  const g1 = asPick1(game);
  await page.route("**/data/game.json", (r) => r.fulfill({ json: g1 }));
  await startFresh(page);
  await page.locator("#to-pick").click();
  await expect(page.locator(".step-title")).toHaveText("Pick the 1 problem that matters most");
  // Tapping a second option switches the pick.
  await page.locator('[data-option-id="a"]').click();
  await page.locator('[data-option-id="b"]').click();
  await expect(page.locator('[aria-pressed="true"]')).toHaveCount(1);
  await expect(page.locator('[data-option-id="b"]')).toHaveAttribute("aria-pressed", "true");
  await page.goto("/"); // resume at pick, then play normally
  await page.locator('[data-option-id="b"]').click(); // unpick
  const pattern = [true, false, false, false, true];
  const played = [];
  for (let i = 0; i < 5; i++) {
    if (i > 0) await expect(page.locator("#app")).toHaveAttribute("data-step", "read");
    const id = await currentDocId(page);
    const doc = g1.docs.find((d) => d.id === id);
    if (i > 0) await page.locator("#to-pick").click();
    const pick = pattern[i] ? doc.answer : doc.options.find((o) => o.id !== doc.answer).id;
    await page.locator(`[data-option-id="${pick}"]`).click();
    await page.locator("#lock").click();
    await expect(page.locator(".verdict")).toHaveText(pattern[i] ? "You caught it." : "You missed it.");
    played.push({ doc, picks: [pick] });
    await page.locator("#next").click();
  }
  await expect(page.locator(".score-line")).toHaveText(`You ${expectedScore(g1, played, pattern)}`);
  await expect(page.locator(".squares")).toHaveText("🟩🟥🟥🟥🟩");
});

test("plays a whole round with the count endpoint down, and hides percentages", async ({ page }) => {
  await page.route("**/api/**", (r) => r.abort());
  await startFresh(page);
  await playRound(page, game, [true, true, false, false, true]);
  await expect(page.locator(".score-line")).toContainText("You caught 3 of 5.");
});

test("shows the players' percentage once a doc has 30 answers", async ({ page }) => {
  await page.route("**/api/counts", (r) =>
    r.fulfill({ json: { enabled: true, min: 30, docs: { [game.first_doc]: { answered: 40, caught: 10 } } } }),
  );
  await startFresh(page);
  await playDoc(page, game, true);
  await expect(page.locator(".player-pct")).toHaveText("25% of players caught this.");
});

test("hides the percentage when the count is switched off", async ({ page }) => {
  await page.route("**/api/counts", (r) => r.fulfill({ json: { enabled: false } }));
  await startFresh(page);
  await playDoc(page, game, true);
  await expect(page.locator(".player-pct")).toHaveCount(0);
});

test("posts each answer to the count endpoint once", async ({ page }) => {
  await startFresh(page);
  const posted = page.waitForResponse((r) => r.url().endsWith("/api/answer") && r.request().method() === "POST");
  await playDoc(page, game, true);
  const res = await posted;
  expect(res.status()).toBe(204);
  expect(JSON.parse(res.request().postData())).toEqual({ doc: game.first_doc, caught: true });
});
