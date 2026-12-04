#!/usr/bin/env node
// Local dev server: runs the real Worker (src/worker.js) in Node with a static-assets shim over
// dist/ and an in-memory node:sqlite D1. No wrangler needed.
//   node scripts/serve.mjs [--port 4780] [--counts on|off] [--board on|off] [--gap <seconds>] [--dir dist]
// --gap sets the minimum seconds between one player's answers (default 15; the e2e tests use 0).
import { createServer } from "node:http";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/worker.js";
import { staticAssets } from "../src/dev/assets.js";
import { sqliteD1 } from "../src/dev/d1-sqlite.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const port = Number(args.port || 4780);
const db = sqliteD1(":memory:");
for (const f of readdirSync(resolve(root, "migrations")).filter((f) => f.endsWith(".sql")).sort()) {
  db.exec(readFileSync(resolve(root, "migrations", f), "utf8"));
}
const env = {
  ASSETS: staticAssets(resolve(root, args.dir || "dist")),
  DB: db,
  COUNTS: args.counts || "on",
  BOARD: args.board || "on",
  ...(args.gap !== undefined ? { ANSWER_GAP_S: args.gap } : {}),
};

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const origin = `http://${req.headers.host}`;
  const request = new Request(new URL(req.url, origin), {
    method: req.method,
    headers: req.headers,
    body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
  });
  try {
    const r = await worker.fetch(request, env);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    res.writeHead(500, { "content-type": "text/plain" });
    res.end(String(e?.stack || e));
  }
}).listen(port, "127.0.0.1", () => console.log(`The Taste Game dev server on http://127.0.0.1:${port} (counts ${env.COUNTS}, board ${env.BOARD})`));
