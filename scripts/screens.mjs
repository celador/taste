#!/usr/bin/env node
// Screenshots of every step and page at phone (390) and laptop (1280) widths → docs/screens/.
// Headless Chromium against the local dev server; run `npm run screens` (builds from fixtures first).
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 4784;
const base = `http://127.0.0.1:${PORT}`;
const out = resolve(root, "docs/screens");
mkdirSync(out, { recursive: true });
const game = JSON.parse(readFileSync(resolve(root, "dist/data/game.json"), "utf8"));

const server = spawn(process.execPath, ["scripts/serve.mjs", "--port", String(PORT)], { cwd: root, stdio: "ignore" });
for (let i = 0; i < 50; i++) {
  if (await fetch(base).then(() => true, () => false)) break;
  await new Promise((r) => setTimeout(r, 100));
}

const sizes = {
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  laptop: { viewport: { width: 1280, height: 800 } },
};
const browser = await chromium.launch({ headless: true });
try {
  for (const [name, opts] of Object.entries(sizes)) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    const shot = (step) => page.screenshot({ path: `${out}/${step}-${name}.png`, fullPage: true });
    await page.goto(base);
    await page.evaluate(() => localStorage.clear());
    await page.goto(base);
    await page.locator("#start:not([disabled])").waitFor();
    await shot("1-intro");
    await page.locator("#start").click();
    for (let i = 0; i < 5; i++) {
      const id = await page.locator("#app").getAttribute("data-doc-id");
      const doc = game.docs.find((d) => d.id === id);
      if (i === 0) await shot("2-read");
      await page.locator("#to-pick").click();
      const others = doc.options.map((o) => o.id).filter((o) => o !== doc.answer);
      const picks = i % 2 === 0 ? [doc.answer, ...others.slice(0, game.pick_count - 1)] : others.slice(0, game.pick_count);
      for (const p of picks.slice(0, -1)) await page.locator(`[data-option-id="${p}"]`).click();
      if (i === 0) await shot("3-pick");
      await page.locator(`[data-option-id="${picks.at(-1)}"]`).click();
      await page.locator("#lock").click();
      if (i === 0 || i === 1) {
        await page.waitForTimeout(1500); // let the clip player paint
        await shot(i === 0 ? "4-reveal" : "4-reveal-missed");
      }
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
} finally {
  await browser.close();
  server.kill();
}
console.log(`Screenshots in ${out}`);
