#!/usr/bin/env node
// Frames for a short read → pick → reveal GIF of the first document, phone width, headless.
//   node scripts/gif-frames.mjs --out <dir> [--doc E007] [--base https://taste.elier.ai] [--pin <ip>]
// --doc picks the document. Don't use the fixed first document (game.first_doc) in anything you
// post: every new player starts with it, so its reveal would spoil their first round.
// Then: ffmpeg (see README in the output dir) turns the numbered PNGs into a GIF.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const base = args.base || "https://taste.elier.ai";
const out = args.out;
mkdirSync(out, { recursive: true });
const launch = ["--mute-audio"];
if (args.pin) launch.push(`--host-resolver-rules=MAP ${new URL(base).host} ${args.pin}`);
const browser = await chromium.launch({ headless: true, args: launch });
const ctx = await browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.route(/\/api\/answer$/, (r) => r.fulfill({ status: 204 })); // don't count GIF plays
let n = 0;
const frame = async (hold = 1) => {
  for (let i = 0; i < hold; i++) await page.screenshot({ path: join(out, `f${String(n++).padStart(3, "0")}.png`) });
};
await page.goto(`${base}/`);
const game = await page.evaluate(async () => (await fetch("/data/game.json")).json());
const docId = args.doc || game.docs.find((d) => d.id !== game.first_doc).id;
const doc = game.docs.find((d) => d.id === docId);
await page.evaluate(
  ({ ids, opts }) =>
    localStorage.setItem("taste:v1", JSON.stringify({ seen: [], history: [], rounds: 0, posted: [], round: { ids, idx: 0, step: "read", picks: {}, order: opts } })),
  {
    // A normal 5-document round that starts with the chosen document.
    ids: [doc.id, ...game.docs.filter((d) => d.id !== doc.id && d.id !== game.first_doc).slice(0, 4).map((d) => d.id)],
    opts: Object.fromEntries(game.docs.map((d) => [d.id, d.options.map((o) => o.id)])),
  },
);
await page.goto(`${base}/`);
await page.locator('#app[data-step="read"]').waitFor();
await frame(3);
for (const y of [500, 1000]) {
  await page.evaluate((v) => window.scrollTo({ top: v, behavior: "instant" }), y);
  await page.waitForTimeout(150);
  await frame(2);
}
await page.locator("#to-pick").click();
await page.locator('#app[data-step="pick"]').waitFor();
await frame(2);
const others = doc.options.map((o) => o.id).filter((o) => o !== doc.answer);
for (const p of [doc.answer, others[2], others[4]]) {
  const el = page.locator(`[data-option-id="${p}"]`);
  await el.scrollIntoViewIfNeeded();
  await el.click();
  await page.waitForTimeout(150);
  await frame(2);
}
await page.locator("#lock").scrollIntoViewIfNeeded();
await frame(1);
await page.locator("#lock").click();
await page.locator('#app[data-step="reveal"]').waitFor();
await page.waitForTimeout(2500);
await frame(4);
await page.evaluate(() => window.scrollTo({ top: 420, behavior: "instant" }));
await page.waitForTimeout(800);
await frame(5);
if (args.laptop) {
  const l = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const lp = await l.newPage();
  await lp.goto(`${base}/`);
  const st = await page.evaluate(() => localStorage.getItem("taste:v1"));
  await lp.evaluate((v) => localStorage.setItem("taste:v1", v), st);
  await lp.goto(`${base}/`);
  await lp.locator('#app[data-step="reveal"]').waitFor();
  await lp.waitForTimeout(3000);
  await lp.screenshot({ path: args.laptop });
}
await browser.close();
console.log(`${n} frames in ${out}`);
