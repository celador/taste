#!/usr/bin/env node
// Screenshots of every step and page at 390 and 1440 px → docs/screens/, from the production build.
// Starts the local server, then runs scripts/capture.mjs (light scheme; the site renders the same in dark).
//   npm run screens
import { spawn, spawnSync } from "node:child_process";
import { rmSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 4784;
const base = `http://127.0.0.1:${PORT}`;
const out = resolve(root, "docs/screens");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const server = spawn(process.execPath, ["scripts/serve.mjs", "--port", String(PORT), "--gap", "0"], { cwd: root, stdio: "ignore" });
try {
  for (let i = 0; i < 50; i++) {
    if (await fetch(base).then(() => true, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const r = spawnSync(process.execPath, ["scripts/capture.mjs", "--base", base, "--out", out, "--schemes", "light", "--seed", "12"], {
    cwd: root,
    stdio: "inherit",
  });
  if (r.status !== 0) process.exitCode = r.status || 1;
} finally {
  server.kill();
}
