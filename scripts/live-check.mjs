#!/usr/bin/env node
// Live check against the deployed site: a full round at phone and laptop widths, screenshots of
// each step, answers posted to the count, the score card and copy text, and a second round with
// the count endpoint down. Headless Chromium, audio muted.
//   node scripts/live-check.mjs [--base https://taste.elier.ai] [--pin <ip>] [--shots <dir>] [--youtube]
// --pin maps the host to an IP (for a new hostname the local resolver still caches as NXDOMAIN).
// --youtube lets the clip embed load (for screenshots); otherwise YouTube is blocked.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]?.startsWith("--") ? true : all[i + 1] ?? true]] : acc), []),
);
const base = args.base || "https://taste.elier.ai";
const host = new URL(base).host;
const shots = args.shots || null;
if (shots) mkdirSync(shots, { recursive: true });

const launchArgs = ["--mute-audio"];
if (args.pin) launchArgs.push(`--host-resolver-rules=MAP ${host} ${args.pin}`);
const browser = await chromium.launch({ headless: true, args: launchArgs });
const fail = [];
const log = (...a) => console.log(...a);
const check = (ok, msg) => {
  if (!ok) fail.push(msg);
  log(`${ok ? "ok  " : "FAIL"} ${msg}`);
};

async function round({ label, width, countsDown = false, pattern = [true, false, true, false, true], shoot = false }) {
  const mobile = width < 500;
  const ctx = await browser.newContext({
    viewport: { width, height: mobile ? 844 : 900 },
    deviceScaleFactor: 2,
    isMobile: mobile,
    hasTouch: mobile,
  });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const page = await ctx.newPage();
  if (!args.youtube) await page.route(/youtube(-nocookie)?\.com|ytimg\.com|googlevideo\.com/, (r) => r.abort());
  if (countsDown) await page.route(/\/api\//, (r) => r.abort());
  const posts = [];
  page.on("response", (r) => {
    if (r.url().endsWith("/api/answer")) posts.push(r.status());
  });
  const over = async (where) => {
    const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(o <= 0, `${label}: no sideways scroll at ${where} (${o}px)`);
  };
  const snap = async (name) => {
    if (shoot && shots) await page.screenshot({ path: join(shots, `${name}-${width}.png`), fullPage: false });
  };

  await page.goto(`${base}/`);
  const game = await page.evaluate(async () => (await fetch("/data/game.json")).json());
  const h1 = await page.locator("h1").textContent();
  check(h1 === `5 PM docs. ${game.tagline}`, `${label}: headline "${h1}"`);
  const title = await page.title();
  check(title === `The Taste Game: 5 PM docs. ${game.tagline}`, `${label}: title "${title}"`);
  const og = await page.locator('meta[property="og:title"]').getAttribute("content");
  check(og === title, `${label}: link preview title "${og}"`);
  const brand = await page.locator("header .brand").textContent();
  check(brand.startsWith("The Taste Game"), `${label}: header "${brand}"`);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${base}/`);
  await page.locator("#start:not([disabled])").waitFor();
  await over("intro");
  await snap("intro");
  await page.locator("#start").click();
  const played = [];
  for (let i = 0; i < 5; i++) {
    // Phones read first; at 1000 px and wider the document sits beside the options.
    await page.locator(`#app[data-step="${width >= 1000 ? "pick" : "read"}"]`).waitFor();
    const id = await page.locator("#app").getAttribute("data-doc-id");
    const doc = game.docs.find((d) => d.id === id);
    if (i === 0) check(id === game.first_doc, `${label}: first doc is ${game.first_doc} (got ${id})`);
    if (width < 1000) {
      await over(`read ${id}`);
      if (i === 0) await snap("read");
      await page.locator("#to-pick").click();
      await page.locator('#app[data-step="pick"]').waitFor();
    } else {
      check(await page.locator(".doc .paper").isVisible(), `${label}: ${id} document beside the options`);
    }
    const others = doc.options.map((o) => o.id).filter((o) => o !== doc.answer);
    const picks = pattern[i] ? [doc.answer, ...others.slice(0, game.pick_count - 1)] : others.slice(0, game.pick_count);
    for (const p of picks) await page.locator(`[data-option-id="${p}"]`).click();
    await over(`pick ${id}`);
    if (i === 0) await snap("pick");
    await page.locator("#lock").click();
    await page.locator('#app[data-step="reveal"]').waitFor();
    const verdict = await page.locator(".verdict .lead").textContent();
    check(verdict === (pattern[i] ? "You caught it." : "You missed it."), `${label}: ${id} verdict "${verdict}"`);
    await page.waitForFunction(() => document.querySelectorAll("svg.lines path").length > 0);
    const lines = await page.locator("svg.lines path").count();
    check(lines === 3 * (1 + Object.keys(game.models).length), `${label}: ${id} map has ${lines} lines`);
    const credit = await page.locator("#app a.credit-link[href='https://www.news.aakashg.com']").count();
    check(credit > 0, `${label}: ${id} reveal has the credit line`);
    const pctShown = await page.locator(".player-pct").count();
    if (countsDown) check(pctShown === 0, `${label}: ${id} no player percentage with the count down`);
    await over(`reveal ${id}`);
    if (i === 0) {
      await page.waitForTimeout(args.youtube ? 2500 : 200);
      await snap("reveal");
    }
    played.push({ doc, caught: pattern[i] });
    const you = played.filter((p) => p.caught).length;
    const sb = await page
      .waitForFunction((n) => document.querySelector('.sb-who[data-who="you"] .sb-v')?.textContent === String(n), you, { timeout: 3000 })
      .then(() => true, () => false);
    check(sb, `${label}: ${id} live scoreboard counts up to You ${you}`);
    await page.locator("#next").click();
  }
  await page.locator('#app[data-step="done"]').waitFor();
  await over("score card");
  const card = (await page.locator("#app").textContent()).replace(/\s+/g, " ");
  const caught = pattern.filter(Boolean).length;
  check(card.includes(`caught ${caught} of 5`), `${label}: score card says caught ${caught} of 5`);
  for (const m of Object.keys(game.models)) {
    const k = played.filter((p) => p.doc.claude[m].hit).length;
    const name = m === "sonnet" ? "Claude Sonnet" : "Claude Opus";
    check(card.includes(`${name} caught ${k}`), `${label}: score card says ${name} caught ${k}`);
  }
  await snap("score");
  const copy = page.locator("#copy");
  if (await copy.count()) {
    await copy.click();
    const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
    check(clip.includes(`${base.replace(/\/$/, "")}`) || clip.includes(host), `${label}: copy text has the link`);
    log(`     copy text: ${JSON.stringify(clip)}`);
  }
  if (!countsDown) {
    await page.waitForTimeout(1500);
    check(posts.length === 5 && posts.every((s) => s === 204), `${label}: 5 answers posted, statuses ${posts.join(",")}`);
  }
  await ctx.close();
  return played.map((p) => ({ id: p.doc.id, caught: p.caught }));
}

const results = {};
results.phone = await round({ label: "phone 390", width: 390, shoot: true });
results.laptop = await round({ label: "laptop 1440", width: 1440, shoot: true });
results.down = await round({ label: "count down 390", width: 390, countsDown: true });
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/how/`);
  const how = (await page.locator("main").textContent()).replace(/\s+/g, " ");
  check(/Every player's first (random )?round starts with the same document/.test(how), "/how/: first-document disclosure");
  check((await page.title()).startsWith("The Taste Game: "), "/how/: title");
  await page.goto(`${base}/pain/`);
  check((await page.title()).startsWith("The Taste Game: "), "/pain/: title");
  await page.goto(`${base}/leaderboard/`);
  check((await page.title()).startsWith("The Taste Game: "), "/leaderboard/: title");
  const opus = await page.locator('.lb-row[data-who="opus"]').count();
  check(opus === 1, "/leaderboard/: Claude Opus pinned row");
  const head = (await page.locator("h1").textContent()).replace(/\s+/g, " ");
  check(/out-judging Claude Opus|passed Claude Opus yet/.test(head), `/leaderboard/: headline "${head}"`);
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify({ posted: { phone: results.phone, laptop: results.laptop } }));
if (fail.length) {
  console.log(`\n${fail.length} failed`);
  process.exit(1);
}
console.log("\nall live checks passed");
