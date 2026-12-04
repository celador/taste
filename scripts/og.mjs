#!/usr/bin/env node
// Render the link-preview image (static/og.png, 1200×630) with headless Chromium.
// Rerun when the tagline changes:  node scripts/og.mjs [--data data|fixtures]
import { chromium } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { HOST, ROUND_SIZE } from "../src/lib/config.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const flag = process.argv.indexOf("--data");
const dataDir = flag > 0 ? process.argv[flag + 1] : existsSync(resolve(root, "data/game.json")) ? "data" : "fixtures";
const { tagline } = JSON.parse(readFileSync(resolve(root, dataDir, "game.json"), "utf8"));
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const html = `<!doctype html><html><head><style>
body { margin: 0; width: 1200px; height: 630px; background: #f4f1ea; font-family: "Iowan Old Style", Charter, Georgia, serif; color: #1d1d1b; }
.sheet { position: absolute; left: 70px; top: 60px; right: 70px; bottom: 60px; background: #fffdf8; border: 1px solid #e3ded3; box-shadow: 0 10px 40px rgba(60,50,30,.12); padding: 56px 64px; }
h1 { font-size: 76px; line-height: 1.05; margin: 0 0 18px; letter-spacing: -1px; }
p { font: 30px/1.35 system-ui, -apple-system, sans-serif; color: #4a4740; margin: 0; max-width: 900px; }
.sq { position: absolute; left: 64px; bottom: 52px; display: flex; gap: 12px; }
.sq i { width: 40px; height: 40px; border-radius: 6px; background: #2f6b3a; }
.sq i.r { background: #a03a32; }
.host { position: absolute; right: 64px; bottom: 58px; font: 600 28px system-ui, sans-serif; color: #1f4e5f; }
</style></head><body><div class="sheet">
<h1>Taste: ${ROUND_SIZE} PM docs.<br>${esc(tagline)}</h1>
<p>Spot the problem a guest on The Growth Podcast called out. Claude took the same test.</p>
<div class="sq"><i></i><i class="r"></i><i></i><i></i><i class="r"></i></div>
<div class="host">${HOST}</div>
</div></body></html>`;

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.screenshot({ path: resolve(root, "static/og.png") });
await browser.close();
console.log(`static/og.png written (tagline from ${dataDir}/game.json: "${tagline}")`);
