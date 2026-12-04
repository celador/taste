#!/usr/bin/env node
// Stills for the entry post, from the live site, headless: the read step on a phone and the score card on
// a phone. Never the shared first document (game.first_doc): every new player starts with it.
//   node scripts/entry-images.mjs --doc E109 --out <dir> [--base https://taste.elier.ai]
// The reveal still and the GIF come from scripts/gif-frames.mjs (--laptop <png> for the reveal).
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const base = args.base || "https://taste.elier.ai";
const out = args.out;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ["--mute-audio"] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
await page.route(/\/api\/answer$/, (r) => r.fulfill({ status: 204 })); // don't count these plays
await page.goto(`${base}/`);
const game = await page.evaluate(async () => (await fetch("/data/game.json")).json());
const doc = game.docs.find((d) => d.id === args.doc);
if (!doc || doc.id === game.first_doc) throw new Error(`pick a --doc other than the first document ${game.first_doc}`);
const others = game.docs.filter((d) => d.id !== doc.id && d.id !== game.first_doc).slice(0, 4);
const ids = [doc.id, ...others.map((d) => d.id)];
const order = Object.fromEntries(ids.map((id) => [id, game.docs.find((d) => d.id === id).options.map((o) => o.id)]));
const seed = (round, extra = {}) =>
  page.evaluate((s) => localStorage.setItem("taste:v1", JSON.stringify(s)), { seen: [], history: [], rounds: 0, posted: ids, round, ...extra });

// 1. Read, phone
await seed({ ids, idx: 0, step: "read", picks: {}, order });
await page.goto(`${base}/`);
await page.locator('#app[data-step="read"]').waitFor();
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: join(out, "1-read-phone.png") });

// 3. Score card, phone: caught 3 of 5 (the chosen document, then a miss, two catches, a miss)
const pattern = [true, false, true, true, false];
const picks = {};
const history = [];
ids.forEach((id, i) => {
  const d = game.docs.find((x) => x.id === id);
  const wrong = d.options.map((o) => o.id).filter((o) => o !== d.answer);
  picks[id] = pattern[i] ? [d.answer, wrong[0], wrong[1]] : wrong.slice(0, 3);
  history.push({ id, type_label: d.type_label, caught: pattern[i] });
});
await seed({ ids, idx: 4, step: "reveal", picks, order }, { seen: ids, history, rounds: 0 });
await page.goto(`${base}/`);
await page.locator('#app[data-step="reveal"]').waitFor();
await page.locator("#next").click();
await page.locator('#app[data-step="done"]').waitFor();
await page.evaluate(() => document.fonts.ready);
await page.setViewportSize({ width: 390, height: 1000 });
await page.screenshot({ path: join(out, "3-score-phone.png") });
await browser.close();
console.log(`1-read-phone.png and 3-score-phone.png in ${out} (doc ${doc.id}, round ${ids.join(" ")})`);
