#!/usr/bin/env node
// Every document, every step, at phone and laptop widths: no sideways scroll, no broken layout, and on
// the reveal no map line crossing a player's name, a pill or an option's text, and at least 64 px for
// the lines to fan out between the names and the options.
// A round only covers 5 documents, so this walks all of them by seeding the saved round state.
//   node scripts/sweep-docs.mjs [--base http://127.0.0.1:4780] [--widths 390,1280]
// Headless Chromium only. YouTube is blocked so no video loads.
import { chromium } from "@playwright/test";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const base = args.base || "http://127.0.0.1:4780";
const widths = (args.widths || "390,1280").split(",").map(Number);

const browser = await chromium.launch({ headless: true });
const game = await (await fetch(`${base}/data/game.json`, { headers: { "user-agent": "Mozilla/5.0" } })).json();
const problems = [];
let checked = 0;
for (const width of widths) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, isMobile: width < 500, hasTouch: width < 500 });
  const page = await ctx.newPage();
  await page.route(/youtube(-nocookie)?\.com|ytimg\.com|googlevideo\.com/, (r) => r.abort());
  await page.route(/\/api\/answer$/, (r) => r.fulfill({ status: 204 }));
  await page.goto(`${base}/`);
  for (const d of game.docs) {
    for (const step of ["read", "pick", "reveal"]) {
      const picks = d.claude.sonnet.picks;
      const state = {
        seen: [],
        history: [],
        rounds: 1,
        posted: [d.id],
        round: { ids: [d.id], idx: 0, step, picks: { [d.id]: picks }, order: { [d.id]: d.options.map((o) => o.id) } },
      };
      await page.evaluate((s) => localStorage.setItem("taste:v1", JSON.stringify(s)), state);
      await page.goto(`${base}/`);
      await page.waitForFunction((st) => document.querySelector("#app")?.dataset.step === st, step, { timeout: 5000 }).catch(() => {});
      if (step === "reveal") await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
      const r = await page.evaluate(() => {
        const rects = [...document.querySelectorAll(".who .wn, .who .pill, .op .t")].map((e) => e.getBoundingClientRect());
        const crossings = [];
        const paths = [...document.querySelectorAll("svg.lines path")];
        for (const p of paths) {
          const svg = p.ownerSVGElement.getBoundingClientRect();
          const len = p.getTotalLength();
          for (let s = 3; s < len - 3; s += 2) {
            const pt = p.getPointAtLength(s);
            const x = svg.left + pt.x, y = svg.top + pt.y;
            if (rects.some((q) => x > q.left + 1 && x < q.right - 1 && y > q.top + 1 && y < q.bottom - 1)) {
              crossings.push(`${p.dataset.who}->${p.dataset.optionId}`);
              break;
            }
          }
        }
        // The curved part of each line: from where it leaves the name's row to the option's node.
        const band = Math.min(
          ...paths.map((p) => {
            const m = p.getAttribute("d").match(/H([\d.]+) C.* ([\d.]+),[\d.]+$/);
            return +m[2] - +m[1];
          }),
        );
        return {
          band,
          step: document.querySelector("#app")?.dataset.step,
          doc: document.querySelector("#app")?.dataset.docId,
          over: document.documentElement.scrollWidth - window.innerWidth,
          credit: !!document.querySelector("a.credit-link[href='https://www.news.aakashg.com']"),
          paths: paths.length,
          crossings,
        };
      });
      checked++;
      // At 1000 px and wider the read step shows as the side-by-side pick screen.
      const want = step === "read" && width >= 1000 ? "pick" : step;
      if (r.step !== want || r.doc !== d.id) problems.push(`${width} ${d.id} ${step}: did not render (got ${r.step} ${r.doc})`);
      if (step === "reveal" && r.paths !== 9) problems.push(`${width} ${d.id} reveal: ${r.paths} map lines, expected 9`);
      if (r.crossings.length) problems.push(`${width} ${d.id} reveal: lines cross labels: ${r.crossings.join(", ")}`);
      if (step === "reveal" && r.band < 64) problems.push(`${width} ${d.id} reveal: lines have ${r.band.toFixed(1)}px to fan out, need 64`);
      if (r.over > 0) problems.push(`${width} ${d.id} ${step}: ${r.over}px sideways scroll`);
      if (step === "reveal" && !r.credit) problems.push(`${width} ${d.id} reveal: no credit link`);
    }
  }
  await ctx.close();
}
await browser.close();
console.log(`checked ${checked} screens (${game.docs.length} docs × 3 steps × ${widths.length} widths) on ${base}`);
if (problems.length) {
  console.log(problems.join("\n"));
  process.exit(1);
}
console.log("no problems");
