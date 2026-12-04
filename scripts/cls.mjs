#!/usr/bin/env node
// Cumulative layout shift while the page and its fonts load, cold cache, at 390 and 1440 px.
//   node scripts/cls.mjs [--base http://127.0.0.1:4780]
// Font files are held back 1.5 s so the fallback faces paint first and the swap is measured.
import { chromium } from "@playwright/test";

const i = process.argv.indexOf("--base");
const base = i > 0 ? process.argv[i + 1] : "http://127.0.0.1:4780";
const browser = await chromium.launch({ headless: true });
let worst = 0;
for (const width of [390, 1440]) {
  for (const path of ["/", "/leaderboard/", "/how/", "/pain/"]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    await page.route(/\.woff2$/, async (r) => {
      await new Promise((ok) => setTimeout(ok, 1500));
      await r.continue();
    });
    await page.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto(base + path, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(2200);
    const cls = await page.evaluate(() => window.__cls);
    const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family).join(","));
    worst = Math.max(worst, cls);
    console.log(`${width} ${path} CLS ${cls.toFixed(4)} fonts ${fonts}`);
    await ctx.close();
  }
}
await browser.close();
if (worst > 0.01) {
  console.log(`layout shift ${worst.toFixed(4)} > 0.01`);
  process.exit(1);
}
console.log("no layout shift");
