#!/usr/bin/env node
// Render the link-preview image (static/og.png, 1200×630) with headless Chromium, in the site's look.
// Rerun when the name, tagline or scores change:  node scripts/og.mjs [--data data|fixtures]
import { chromium } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { HOST, NAME, ROUND_SIZE, modelName } from "../src/lib/config.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const flag = process.argv.indexOf("--data");
const dataDir = flag > 0 ? process.argv[flag + 1] : existsSync(resolve(root, "data/game.json")) ? "data" : "fixtures";
const game = JSON.parse(readFileSync(resolve(root, dataDir, "game.json"), "utf8"));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const font = (f) => `data:font/woff2;base64,${readFileSync(resolve(root, "static/fonts", f)).toString("base64")}`;
const pct0 = (r) => `${Math.round(r * 100)}%`; // as on the site
const pct = (r) => `${Math.round(r * 1000) / 10}%`;
const COL = { sonnet: "#3d5a88", opus: "#7c5cd6" };
const bars = [
  ...Object.keys(game.models).map((m) => [modelName(m), game.summary[m].rate, COL[m] || "#1b1713", pct0(game.summary[m].rate)]),
  ["Random picks", game.chance, "#b8b2a6", pct(game.chance)],
]
  .map(([who, r, c, label]) => `<li><b>${esc(who)}</b><span class="tr"><i style="width:${(r * 100).toFixed(1)}%;background:${c}"></i></span><em>${label}</em></li>`)
  .join("");

const html = `<!doctype html><html><head><style>
@font-face { font-family: Inter; src: url(${font("inter-latin-wght.woff2")}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: Oswald; src: url(${font("oswald-latin-700.woff2")}) format("woff2"); font-weight: 700; }
* { box-sizing: border-box; }
body { margin: 0; width: 1200px; height: 630px; background: #f4f2ec; color: #1b1713; font-family: Inter, sans-serif; border-top: 12px solid #e2372b; position: relative; overflow: hidden; }
.k { position: absolute; left: 64px; top: 46px; font: 700 20px/1 Inter; letter-spacing: .2em; text-transform: uppercase; color: #c42a1f; }
h1 { position: absolute; left: 64px; top: 92px; width: 640px; margin: 0; font: 700 92px/1.04 Oswald; text-transform: uppercase; }
mark { background: linear-gradient(transparent 17%, #f6cc1f 17%, #f6cc1f 87%, transparent 87%); color: inherit; padding: 0 12px; margin: 0 -4px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.card { position: absolute; right: 56px; top: 120px; width: 450px; background: #fff; border: 2px solid #e3dfd5; border-radius: 22px; padding: 30px 32px 26px; }
.card p { margin: 0 0 22px; font: 800 18px/1.2 Inter; letter-spacing: .06em; text-transform: uppercase; color: #5d584f; }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 18px; }
li { display: grid; grid-template-columns: 158px 1fr 70px; gap: 12px; white-space: nowrap; align-items: center; font-size: 20px; }
li b { font-weight: 700; }
.tr { position: relative; height: 26px; border-radius: 7px; background: #f1efe9; overflow: hidden; }
.tr i { position: absolute; inset: 0 auto 0 0; border-radius: 7px; }
li em { font-style: normal; font-weight: 800; text-align: right; }
li.you b, li.you em { color: #c42a1f; }
li.you .tr { background: transparent; box-shadow: inset 0 0 0 3px #e2372b; }
.sub { position: absolute; left: 64px; bottom: 48px; width: 640px; margin: 0; font: 500 25px/1.38 Inter; color: #4b463f; }
.host { position: absolute; right: 64px; bottom: 50px; font: 800 26px Inter; color: #1b1713; }
</style></head><body>
<div class="k">${esc(NAME)} &nbsp;/&nbsp; PM docs vs Claude</div>
<h1>${ROUND_SIZE} PM docs. <mark>${esc(game.tagline)}</mark></h1>
<div class="card"><p>Who caught the guest's point</p><ul>${bars}<li class="you"><b>You</b><span class="tr"></span><em>?</em></li></ul></div>
<p class="sub">Spot the problem a guest on The Growth Podcast called out. Claude took the same test.</p>
<div class="host">${HOST}</div>
</body></html>`;

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: resolve(root, "static/og.png") });
await browser.close();
console.log(`static/og.png written (${NAME}, tagline from ${dataDir}/game.json: "${game.tagline}")`);
