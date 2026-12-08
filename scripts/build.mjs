#!/usr/bin/env node
// Build the site into dist/.
//   node scripts/build.mjs --data data --mode prod      (production: real data only)
//   node scripts/build.mjs --data fixtures --mode dev   (dev: fixtures allowed, FIXTURE banner)
// Stops with a non-zero exit on any data-check error, or on fixture data in a prod build.
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checkGame, checkPain, checkHow, checkProduction, checkDaily } from "../src/lib/checks.js";
import { DAILY_START } from "../src/lib/config.js";
import { homePage, howPage, painPage, leaderboardPage, docHtml } from "../src/build/pages.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const mode = args.mode || "prod";
const dataDir = resolve(root, args.data || (mode === "prod" ? "data" : "fixtures"));
const out = resolve(root, args.out || "dist");

function fail(lines) {
  process.stderr.write(`Build stopped:\n${lines.map((l) => `  - ${l}`).join("\n")}\n`);
  process.exit(1);
}

if (!["prod", "dev"].includes(mode)) fail([`--mode must be prod or dev, got ${mode}`]);
const files = {};
for (const name of ["game.json", "pain.json", "how.json", "daily.json"]) {
  const p = join(dataDir, name);
  if (!existsSync(p)) fail([`${p} is missing`]);
  try {
    files[name] = JSON.parse(readFileSync(p, "utf8"));
  } catch (e) {
    fail([`${p} is not valid JSON: ${e.message}`]);
  }
}
const errors = [
  ...(mode === "prod" ? checkProduction(files) : []),
  ...checkGame(files["game.json"]),
  ...checkPain(files["pain.json"]),
  ...checkHow(files["how.json"]),
  ...checkDaily(files["daily.json"], files["game.json"], DAILY_START),
];
if (errors.length) fail(errors);

const game = files["game.json"];
const fixture = Object.values(files).some((f) => f.fixture === true);
const opts = { fixture };

rmSync(out, { recursive: true, force: true });
const write = (rel, content) => {
  const p = join(out, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
};

write("index.html", homePage(game, opts));
write("how/index.html", howPage(game, files["how.json"], opts));
write("pain/index.html", painPage(files["pain.json"], opts));
write("leaderboard/index.html", leaderboardPage(game, opts));

const shipped = {
  ...game,
  docs: game.docs.map(({ body_md, ...d }) => ({ ...d, body_html: docHtml(body_md) })),
  daily: { start: files["daily.json"].start, order: files["daily.json"].order },
};
write("data/game.json", JSON.stringify(shipped));

cpSync(join(root, "src/client"), join(out, "static/client"), { recursive: true });
cpSync(join(root, "src/lib"), join(out, "static/lib"), { recursive: true });
cpSync(join(root, "static"), join(out, "static"), { recursive: true });
write(
  "_headers",
  `/static/*\n  Cache-Control: public, max-age=300\n/data/*\n  Cache-Control: public, max-age=300\n/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n`,
);
write("robots.txt", "User-agent: *\nAllow: /\n");

process.stdout.write(`Built ${mode}${fixture ? " (FIXTURE data)" : ""} from ${dataDir} → ${out}\n`);
