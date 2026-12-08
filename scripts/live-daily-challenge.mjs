#!/usr/bin/env node
// Live check of the daily and a challenge link on the deployed site, with as few answers as possible:
// one daily at 390 px (5 answers), its challenge link played once at 1440 px (5 answers), the
// Worker's link preview for /c/<code> (no answers), and a bad code (no answers). Never joins the
// leaderboard. Headless Chromium, audio muted.
//   node scripts/live-daily-challenge.mjs [--base https://taste.elier.ai] [--shots <dir>]
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { dayNumber, dailyIds } from "../src/lib/daily.js";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]?.startsWith("--") ? true : all[i + 1] ?? true]] : acc), []),
);
const base = (args.base || "https://taste.elier.ai").replace(/\/$/, "");
const shots = args.shots || null;
if (shots) mkdirSync(shots, { recursive: true });
const fail = [];
const check = (ok, msg) => {
  if (!ok) fail.push(msg);
  console.log(`${ok ? "ok  " : "FAIL"} ${msg}`);
};

const browser = await chromium.launch({ headless: true, args: ["--mute-audio"] });
const context = async (width) => {
  const phone = width < 500;
  const ctx = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  const page = await ctx.newPage();
  await page.route(/youtube(-nocookie)?\.com|ytimg\.com|googlevideo\.com/, (r) => r.abort());
  const posts = [];
  page.on("response", (r) => r.url().endsWith("/api/answer") && posts.push(r.status()));
  return { ctx, page, posts };
};
const over = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
async function playFive(page, game, pattern) {
  const ids = [];
  for (let i = 0; i < 5; i++) {
    await page.locator('#app[data-step="read"], #app[data-step="pick"]').waitFor();
    if ((await page.locator("#app").getAttribute("data-step")) === "read") await page.locator("#to-pick").click();
    const id = await page.locator("#app").getAttribute("data-doc-id");
    const doc = game.docs.find((d) => d.id === id);
    const others = doc.options.map((o) => o.id).filter((o) => o !== doc.answer);
    const picks = pattern[i] ? [doc.answer, ...others.slice(0, game.pick_count - 1)] : others.slice(0, game.pick_count);
    for (const p of picks) await page.locator(`[data-option-id="${p}"]`).click();
    await page.locator("#lock").click();
    await page.locator('#app[data-step="reveal"]').waitFor();
    ids.push(id);
    await page.locator("#next").click();
  }
  await page.locator('#app[data-step="done"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  return ids;
}

// 1. The daily, at 390 px, straight from /daily/.
const a = await context(390);
await a.page.goto(`${base}/`);
const game = await a.page.evaluate(async () => (await fetch("/data/game.json", { cache: "no-store" })).json());
const n = dayNumber();
const today = dailyIds(game.daily.order, n);
check(game.daily?.order?.length === game.docs.length, `game.json ships the daily order (${game.daily?.order?.length} ids)`);
await a.page.evaluate(() => localStorage.clear());
await a.page.goto(`${base}/`);
await a.page.locator("#daily:not([disabled])").waitFor();
check((await a.page.locator("#daily").textContent()) === `Play today's 5 (Daily #${n})`, `intro: "Play today's 5 (Daily #${n})"`);
check((await a.page.locator("#start").textContent()) === "Random round", "intro: Random round");
if (shots) await a.page.screenshot({ path: join(shots, "live-intro-390.png") });
await a.page.goto(`${base}/daily/`);
const mine = [true, false, true, true, false];
const played = await playFive(a.page, game, mine);
check(JSON.stringify(played) === JSON.stringify(today), `the daily played today's 5 in order: ${played.join(" ")}`);
const share = await a.page.locator("#share-text").textContent();
check(share.startsWith(`The Taste Game Daily #${n}\n`) && share.endsWith("\nhttps://taste.elier.ai/daily/"), "daily share text");
console.log(`     share text: ${JSON.stringify(share)}`);
const done = await a.page.locator(".score-card .daily-done").textContent();
check(new RegExp(`^Daily #${n} done: 3 of 5\\. Next daily in (\\d+h )?\\d+m$`).test(done), `score card: "${done}"`);
check((await over(a.page)) <= 0, "daily score card: no sideways scroll");
if (shots) await a.page.screenshot({ path: join(shots, "live-daily-score-390.png"), fullPage: true });
await a.page.locator("#challenge").click();
const link = await a.page.locator("#challenge").getAttribute("data-link");
check(/^https:\/\/taste\.elier\.ai\/c\/[0-9a-z]{11}$/.test(link), `challenge link ${link}`);
await a.page.goto(`${base}/`);
await a.page.locator("#start:not([disabled])").waitFor();
const introDone = await a.page.locator(".intro .daily-done").textContent();
check(introDone.startsWith(`Daily #${n} done: 3 of 5.`), `intro after the daily: "${introDone}"`);
await a.page.waitForTimeout(1500);
check(a.posts.length === 5 && a.posts.every((s) => s === 204), `daily: 5 answers posted, statuses ${a.posts.join(",")}`);
await a.ctx.close();

// 2. The Worker's link preview for the challenge link.
const path = new URL(link).pathname;
const html = await (await fetch(`${base}${path}`, { headers: { "user-agent": "Slackbot-LinkExpanding 1.0" } })).text();
const og = /<meta property="og:title" content="([^"]*)">/.exec(html)?.[1];
const tw = /<meta name="twitter:title" content="([^"]*)">/.exec(html)?.[1];
check(og === "A friend caught 3 of 5 on The Taste Game. Can you beat them?", `og:title "${og}"`);
check(tw === og, `twitter:title "${tw}"`);
check(html.includes(`<meta property="og:image" content="https://taste.elier.ai/static/og.png">`), "og:image is the usual image");

// 3. A friend plays it at 1440 px.
const b = await context(1440);
await b.page.goto(`${base}${path}`);
await b.page.locator("#accept:not([disabled])").waitFor();
const line = await b.page.locator(".intro-note").textContent();
check(line === "A friend caught 3 of 5. Can you beat them?", `challenge intro "${line}"`);
if (shots) await b.page.screenshot({ path: join(shots, "live-challenge-intro-1440.png") });
await b.page.locator("#accept").click();
const theirs = [true, true, true, true, false];
const played2 = await playFive(b.page, game, theirs);
check(JSON.stringify(played2) === JSON.stringify(today), "the friend played the same 5 in order");
const verdict = await b.page.locator(".h2h-verdict").textContent();
check(verdict === "You beat your friend", `verdict "${verdict}"`);
check((await b.page.locator(".h2h-row").count()) === 4, "head to head: 4 rows");
check((await over(b.page)) <= 0, "head-to-head score card: no sideways scroll");
if (shots) await b.page.screenshot({ path: join(shots, "live-h2h-score-1440.png"), fullPage: true });
await b.page.waitForTimeout(1500);
check(b.posts.length === 5 && b.posts.every((s) => s === 204), `challenge: 5 answers posted, statuses ${b.posts.join(",")}`);

// 4. A bad code: the normal intro.
await b.page.goto(`${base}/c/zzzzzzzzzzz`);
await b.page.locator("#start:not([disabled])").waitFor();
const note = await b.page.locator(".intro-note").textContent();
check(/^Daily: /.test(note) && (await b.page.locator("#accept").count()) === 0, "bad code: the normal intro");
check(new URL(b.page.url()).pathname === "/", "bad code: the address goes back to /");
await b.ctx.close();
await browser.close();
if (fail.length) {
  console.log(`\n${fail.length} failed`);
  process.exit(1);
}
console.log("\nall daily and challenge live checks passed");
