#!/usr/bin/env node
// Writes the daily challenge's fixed order: data/daily.json and fixtures/daily.json.
// Run once, before launch; the files are checked in and never change after (a new order would give
// players a different Daily #N than the one they compared). --check only verifies the files match.
//   node scripts/daily-order.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DAILY_START } from "../src/lib/config.js";
import { DAILY_SEED, makeOrder } from "../src/lib/daily.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
let stale = 0;
for (const dir of ["data", "fixtures"]) {
  const game = JSON.parse(readFileSync(resolve(root, dir, "game.json"), "utf8"));
  const out = {
    ...(game.fixture ? { fixture: true } : {}),
    start: DAILY_START,
    seed: DAILY_SEED,
    note: "Daily #N plays order[5(N-1) .. 5(N-1)+4], wrapping. Written once by scripts/daily-order.mjs; do not regenerate after launch.",
    order: makeOrder(game.docs.map((d) => d.id), game.first_doc),
  };
  const path = resolve(root, dir, "daily.json");
  const text = `${JSON.stringify(out, null, 2)}\n`;
  if (check) {
    let cur = "";
    try {
      cur = readFileSync(path, "utf8");
    } catch {}
    if (cur !== text) {
      stale++;
      console.error(`${dir}/daily.json differs from the generator`);
    }
  } else {
    writeFileSync(path, text);
    console.log(`${dir}/daily.json: ${out.order.length} ids, last ${out.order.at(-1)}`);
  }
}
if (stale) process.exit(1);
