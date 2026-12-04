#!/usr/bin/env node
// The screenshot matrix: every screen at 390 and 1440 px, system light and system dark.
//   node scripts/capture.mjs --base http://127.0.0.1:4780 --out <dir> [--widths 390,1440] [--schemes light,dark]
// Screens: intro, read (phones only; wide screens go straight to pick), pick (2 picked), reveal (caught,
// on the 2nd document so it is never the shared first document), reveal-missed (3rd document), score, how, pain.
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

const game = await (await fetch(`${base}/data/game.json`, { headers: { "user-agent": "Mozilla/5.0" } })).json();
const browser = await chromium.launch({ headless: true });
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
      await page.route(/\/api\/answer$/, (r) => r.fulfill({ status: 204 }));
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
      for (let i = 0; i < 5; i++) {
        const id = await page.locator("#app").getAttribute("data-doc-id");
        const doc = game.docs.find((d) => d.id === id);
        if ((await page.locator("#app").getAttribute("data-step")) === "read") {
          if (i === 1) await shot("2-read");
          await page.locator("#to-pick").click();
        }
        const others = doc.options.map((o) => o.id).filter((o) => o !== doc.answer);
        const picks = i === 2 ? others.slice(0, game.pick_count) : [doc.answer, ...others.slice(0, game.pick_count - 1)];
        for (const p of picks.slice(0, -1)) await page.locator(`[data-option-id="${p}"]`).click();
        if (i === 1) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await shot("3-pick", false); // the viewport: on phones this shows the sticky count + Lock in bar
          await shot("3-pick-full");
        }
        await page.locator(`[data-option-id="${picks.at(-1)}"]`).click();
        await page.locator("#lock").click();
        if (i === 1) await shot("4-reveal");
        if (i === 2) await shot("4-reveal-missed");
        await page.locator("#next").click();
      }
      await shot("5-score");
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
