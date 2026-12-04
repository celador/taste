import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import worker, { legacyRedirect } from "../src/worker.js";
import { sqliteD1 } from "../src/dev/d1-sqlite.js";

const game = JSON.parse(readFileSync(new URL("../fixtures/game.json", import.meta.url)));
const migration = readFileSync(new URL("../migrations/0001_doc_counts.sql", import.meta.url), "utf8");
const ORIGIN = "https://taste.elier.ai";

// Minimal ASSETS binding: serves /data/game.json and / ; everything else 404.
const assets = {
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/data/game.json") return Response.json(game);
    if (path === "/") return new Response("<h1>Taste</h1>", { headers: { "content-type": "text/html" } });
    return new Response("not found", { status: 404 });
  },
};

let env;
let limited;
beforeEach(() => {
  const db = sqliteD1(":memory:");
  db.exec(migration);
  limited = false;
  env = {
    ASSETS: assets,
    DB: db,
    COUNTS: "on",
    ANSWER_LIMITER: { limit: async () => ({ success: !limited }) },
  };
});

const answer = (body, headers = {}) =>
  worker.fetch(
    new Request(`${ORIGIN}/api/answer`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "cf-connecting-ip": "203.0.113.9", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    env,
  );
const counts = async () => {
  const r = await worker.fetch(new Request(`${ORIGIN}/api/counts`), env);
  return { status: r.status, body: await r.json(), headers: r.headers };
};

async function answerMany(n, caughtEvery = 1) {
  for (let i = 0; i < n; i++) {
    const r = await answer({ doc: "E107", caught: i % caughtEvery === 0 });
    expect(r.status).toBe(204);
  }
}

describe("count endpoint", () => {
  it("records answers and only reports a doc once it has 30", async () => {
    await answerMany(29, 2);
    expect((await counts()).body).toEqual({ enabled: true, min: 30, docs: {} });
    await answerMany(1, 2);
    expect((await counts()).body).toEqual({ enabled: true, min: 30, docs: { E107: { answered: 30, caught: 16 } } });
  });

  it("stores nothing but doc id, answered and caught", async () => {
    await answerMany(1);
    const cols = env.DB.raw.prepare("PRAGMA table_info(doc_counts)").all().map((c) => c.name);
    expect(cols.sort()).toEqual(["answered", "caught", "doc_id"]);
  });

  it("never sets a cookie", async () => {
    const r = await answer({ doc: "E107", caught: true });
    expect(r.headers.get("set-cookie")).toBeNull();
    expect((await counts()).headers.get("set-cookie")).toBeNull();
  });

  it("rejects unknown docs, bad shapes and oversized bodies", async () => {
    expect((await answer({ doc: "E999", caught: true })).status).toBe(400);
    expect((await answer({ doc: "E107", caught: "yes" })).status).toBe(400);
    expect((await answer("not json")).status).toBe(400);
    expect((await answer({ doc: "E107", caught: true, pad: "x".repeat(500) })).status).toBe(413);
  });

  it("rejects posts from another origin", async () => {
    expect((await answer({ doc: "E107", caught: true }, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("rate-limits", async () => {
    limited = true;
    expect((await answer({ doc: "E107", caught: true })).status).toBe(429);
  });

  it("switch off: reports disabled and writes nothing", async () => {
    env.COUNTS = "off";
    expect((await answer({ doc: "E107", caught: true })).status).toBe(204);
    expect((await counts()).body).toEqual({ enabled: false });
    env.COUNTS = "on";
    const n = env.DB.raw.prepare("SELECT COUNT(*) AS n FROM doc_counts").get().n;
    expect(n).toBe(0);
  });

  it("database failure: reports disabled, does not throw", async () => {
    env.DB = { prepare: () => { throw new Error("D1 down"); } };
    const c = await counts();
    expect(c.status).toBe(503);
    expect(c.body).toEqual({ enabled: false });
    expect((await answer({ doc: "E107", caught: true })).status).toBe(503);
  });
});

describe("routing", () => {
  it("serves the game at /", async () => {
    const r = await worker.fetch(new Request(`${ORIGIN}/`), env);
    expect(r.status).toBe(200);
  });

  it("sends unknown paths to the game instead of a bare 404", async () => {
    const r = await worker.fetch(new Request(`${ORIGIN}/nope`), env);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("/");
  });

  it("301s a legacy host to the same path on HOST", () => {
    const r = legacyRedirect(new URL("https://old.example/how/?x=1"), ["old.example"]);
    expect(r.status).toBe(301);
    expect(r.headers.get("location")).toBe("https://taste.elier.ai/how/?x=1");
    expect(legacyRedirect(new URL("https://taste.elier.ai/"), ["old.example"])).toBeNull();
  });

  it("returns JSON 404 for unknown API paths", async () => {
    const r = await worker.fetch(new Request(`${ORIGIN}/api/nope`), env);
    expect(r.status).toBe(404);
  });
});
