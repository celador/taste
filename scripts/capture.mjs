#!/usr/bin/env node
// The screenshot matrix: every screen at 390 and 1440 px, system light and system dark.
//   node scripts/capture.mjs --base http://127.0.0.1:4780 --out <dir> [--widths 390,1440] [--schemes light,dark]
// Screens: intro, read (phones only; wide screens go straight to pick), pick (2 picked), reveal (caught,
// on the 2nd document so it is never the shared first document), reveal-missed (3rd document), score
// (with the leaderboard join form), score-ranked (after joining and a second round), score-daily (today's
// daily), intro-challenge and score-h2h (a friend opens the daily's challenge link and plays it),
// leaderboard, how, pain.
// The server needs --gap 0 (two rounds are played in seconds). --seed N adds N sample players first, so
// the leaderboard has rows around yours, with made-up initials.
// Headless Chromium only; YouTube is blocked, so the clip thumbnail shows as a dark box.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const base = args.base || "http://127.0.0.1:4780";
const out = args.out || "docs/screens";
const widths = (args.widths || "390,1440").split(",").map(Number);
const schemes = (args.schemes || "light,dark").split(",");
const only = args.only ? args.only.split(",") : null;
const blockYT = args["allow-youtube"] !== "1";
mkdirSync(out, { recursive: true });
const seed = Number(args.seed || 0);

const game = await (await fetch(`${base}/data/game.json`, { headers: { "user-agent": "Mozilla/5.0" } })).json();
// Sample players for the screenshots: a join plus their answers, through the real API.
const post = (path, body) =>
  fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify(body) });
for (let p = 1; p <= seed; p++) {
  const token = `sample_player_token_${String(p).padStart(3, "0")}_${"s".repeat(24)}`;
  const n = 10 + (p % 3) * 5;
  const rate = [0.9, 0.55, 0.8, 0.6, 0.7, 0.45, 0.85, 0.5, 0.65, 0.75][p % 10];
  const history = game.docs.slice(p, p + n).map((d, i) => {
    const others = d.options.map((o) => o.id).filter((o) => o !== d.answer);
    return { doc: d.id, picks: i < Math.round(rate * n) ? [d.answer, others[0], others[1]] : others.slice(0, 3) };
  });
  const initials = ["MKT", "ZED", "AMY", "RJS", "KAT", "LEO", "BOB", "SAM", "TOM", "PMX", "JAN", "ABC"][(p - 1) % 12];
  const r = await post("/api/player", { token, initials, history });
  if (![200, 201, 409].includes(r.status)) throw new Error(`seed ${p}: ${r.status}`);
}

const browser = await chromium.launch({ headless: true, args: ["--mute-audio"] });
const shots = [];
try {
  for (const width of widths) {
    for (const scheme of schemes) {
      const phone = width < 700;
      const ctx = await browser.newContext({
        viewport: { width, height: phone ? 844 : 900 },
        deviceScaleFactor: phone ? 3 : 2,
        isMobile: phone,
        hasTouch: phone,
        colorScheme: scheme,
      });
      const page = await ctx.newPage();
      if (blockYT) await page.route(/youtube(-nocookie)?\.com|ytimg\.com|googlevideo\.com/, (r) => r.abort());
      const tag = `${width}-${scheme}`;
      const shot = async (name, full = true) => {
        if (only && !only.includes(name)) return;
        await page.evaluate(() => document.fonts.ready);
        if (!blockYT) await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(250);
        const path = `${out}/${name}-${tag}.png`;
        await page.screenshot({ path, fullPage: full });
        shots.push(path);
      };
      await page.goto(base);
      await page.evaluate(() => localStorage.clear());
      await page.goto(base);
      await page.locator("#start:not([disabled])").waitFor();
      await shot("1-intro");
      await page.locator("#start").click();
      const play = async (i, p = page, miss = i === 2 || (i >= 10 && i % 3 === 0)) => {
        const page = p;
        const id = await page.locator("#app").getAttribute("data-doc-id");
        const doc = game.docs.find((d) => d.id === id);
        if ((await page.locator("#app").getAttribute("data-step")) === "read") {
          if (i === 1) await shot("2-read");
          await page.locator("#to-pick").click();
        }
        const others = doc.options.map((o) => o.id).filter((o) => o !== doc.answer);
        const picks = miss ? others.slice(0, game.pick_count) : [doc.answer, ...others.slice(0, game.pick_count - 1)];
        for (const p of picks.slice(0, -1)) await page.locator(`[data-option-id="${p}"]`).click();
        if (i === 1) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await shot("3-pick", false); // the viewport: on phones this shows the sticky count + Lock in bar
          await shot("3-pick-full");
        }
        await page.locator(`[data-option-id="${picks.at(-1)}"]`).click();
        await page.locator("#lock").click();
        if (i === 1) {
          await page.waitForTimeout(900); // the scoreboard's count-up
          await shot("4-reveal");
        }
        if (i === 2) await shot("4-reveal-missed");
        await page.locator("#next").click();
      };
      for (let i = 0; i < 5; i++) await play(i);
      await page.locator('#app[data-step="done"]').waitFor();
      await shot("5-score");
      // Join the leaderboard, play a second round, see the rank.
      await page.locator("#ini-0").click();
      await page.keyboard.type("jan");
      await shot("5-score-initials", false);
      await page.locator("#join").click();
      await page.locator(".lb-as").waitFor();
      await page.locator("#again").click();
      for (let i = 5; i < 10; i++) await play(i);
      await page.locator('#app[data-step="done"]').waitFor();
      await page.locator(".lb-sc.ranked").waitFor();
      await shot("5-score-ranked");
      // Today's daily, then a friend takes its challenge link on another device.
      await page.goto(base);
      await page.locator("#daily:not([disabled])").click();
      for (let i = 10; i < 15; i++) await play(i);
      await page.locator('#app[data-step="done"]').waitFor();
      await shot("5-score-daily");
      await page.locator("#challenge").click();
      const link = await page.locator("#challenge").getAttribute("data-link");
      const fctx = await browser.newContext({
        viewport: { width, height: phone ? 844 : 900 },
        deviceScaleFactor: phone ? 3 : 2,
        isMobile: phone,
        hasTouch: phone,
        colorScheme: scheme,
      });
      const fpage = await fctx.newPage();
      if (blockYT) await fpage.route(/youtube(-nocookie)?\.com|ytimg\.com|googlevideo\.com/, (r) => r.abort());
      await fpage.goto(`${base}${new URL(link).pathname}`);
      await fpage.locator("#accept:not([disabled])").waitFor();
      const fshot = async (name) => {
        if (only && !only.includes(name)) return;
        await fpage.evaluate(() => document.fonts.ready);
        await fpage.waitForTimeout(250);
        const path = `${out}/${name}-${tag}.png`;
        await fpage.screenshot({ path, fullPage: true });
        shots.push(path);
      };
      await fshot("1-intro-challenge");
      await fpage.locator("#accept").click();
      for (let i = 20; i < 25; i++) await play(i, fpage, i === 24);
      await fpage.locator('#app[data-step="done"]').waitFor();
      await fshot("5-score-h2h");
      await fctx.close();
      await page.goto(`${base}/leaderboard/`);
      await page.locator(".lb-row.me").waitFor();
      await shot("8-leaderboard");
      await page.goto(`${base}/how/`);
      await shot("6-how");
      await page.goto(`${base}/pain/`);
      await page.locator("details").first().evaluate((d) => (d.open = true));
      await shot("7-pain");
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
console.log(shots.join("\n"));
