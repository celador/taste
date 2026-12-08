import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import worker, { legacyRedirect, resetCaches } from "../src/worker.js";
import { sqliteD1 } from "../src/dev/d1-sqlite.js";
import { MIN_DOCS } from "../src/lib/board.js";
import { encodeChallenge } from "../src/lib/challenge.js";

const game = JSON.parse(readFileSync(new URL("../fixtures/game.json", import.meta.url)));
const migrations = readdirSync(new URL("../migrations/", import.meta.url))
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(new URL(`../migrations/${f}`, import.meta.url), "utf8"));
const ORIGIN = "https://taste.elier.ai";
const byId = new Map(game.docs.map((d) => [d.id, d]));
const DOC = "E107";

// Picks for a doc: 3 valid option ids, including the guest's point or not.
function pk(id, catchIt) {
  const d = byId.get(id);
  const others = d.options.map((o) => o.id).filter((o) => o !== d.answer);
  return catchIt ? [d.answer, others[0], others[1]] : others.slice(0, 3);
}

const TEMPLATE = `<!doctype html><title>lb</title><main><!--LB--><p>Leaderboard unavailable.</p><!--/LB--></main>`;
const HOME = `<!doctype html><title>The Taste Game: 5 PM docs.</title>
<meta property="og:url" content="https://taste.elier.ai/">
<meta property="og:title" content="The Taste Game: 5 PM docs.">
<meta name="twitter:title" content="The Taste Game: 5 PM docs.">
<main><h1>Taste</h1><p class="intro-note"><strong>Daily:</strong> the same 5 documents.</p></main>`;

// Minimal ASSETS binding: /data/game.json, / and the /leaderboard/ shell; everything else 404.
const assets = {
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/data/game.json") return Response.json(game);
    if (path === "/") return new Response(HOME, { headers: { "content-type": "text/html" } });
    if (path === "/leaderboard/") return new Response(TEMPLATE, { headers: { "content-type": "text/html" } });
    return new Response("not found", { status: 404 });
  },
};

let env;
let limited;
let clock;
beforeEach(() => {
  resetCaches();
  const db = sqliteD1(":memory:");
  for (const m of migrations) db.exec(m);
  limited = false;
  clock = Date.UTC(2026, 11, 5, 12);
  env = {
    ASSETS: assets,
    DB: db,
    COUNTS: "on",
    BOARD: "on",
    NOW: () => clock,
    ANSWER_LIMITER: { limit: async () => ({ success: !limited }) },
  };
});

const post = (path, body, headers = {}) =>
  worker.fetch(
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "cf-connecting-ip": "203.0.113.9", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    env,
  );
const answer = (body, headers) => post("/api/answer", body, headers);
const join = (body, headers) => post("/api/player", body, headers);
const getJson = async (path) => {
  const r = await worker.fetch(new Request(`${ORIGIN}${path}`), env);
  return { status: r.status, body: await r.json(), headers: r.headers };
};
const counts = () => getJson("/api/counts");
const board = (token) => getJson(`/api/leaderboard${token ? `?me=${token}` : ""}`);
const sql = (q, ...a) => env.DB.raw.prepare(q).all(...a);

let tokenN = 0;
const token = () => `tok_${String(++tokenN).padStart(4, "0")}_${"x".repeat(36)}`;

async function answerMany(n, caughtEvery = 1) {
  for (let i = 0; i < n; i++) {
    const r = await answer({ doc: DOC, picks: pk(DOC, i % caughtEvery === 0) });
    expect(r.status).toBe(204);
  }
}

// A joined player who answers `docs` live, 20 s apart; catch[i] says whether doc i is caught.
async function playLive(tok, initials, catches) {
  expect((await join({ token: tok, initials })).status).toBe(201);
  for (let i = 0; i < catches.length; i++) {
    clock += 20_000;
    const r = await answer({ doc: game.docs[i].id, picks: pk(game.docs[i].id, catches[i]), token: tok });
    expect(r.status, `answer ${i}`).toBe(200);
  }
}

describe("count endpoint", () => {
  it("records answers and only reports a doc once it has 30", async () => {
    await answerMany(29, 2);
    expect((await counts()).body).toEqual({ enabled: true, min: 30, docs: {} });
    await answerMany(1, 2);
    expect((await counts()).body).toEqual({ enabled: true, min: 30, docs: { E107: { answered: 30, caught: 16 } } });
  });

  it("works out caught from the picks; a forged caught flag is ignored", async () => {
    await answer({ doc: DOC, picks: pk(DOC, false), caught: true });
    await answer({ doc: DOC, picks: pk(DOC, true), caught: false });
    expect(sql("SELECT answered, caught FROM doc_counts")).toEqual([{ answered: 2, caught: 1 }]);
    // The old client shape, a bare flag with no picks, is refused.
    expect((await answer({ doc: DOC, caught: true })).status).toBe(400);
  });

  it("stores nothing but doc id, answered and caught", async () => {
    await answerMany(1);
    const cols = env.DB.raw.prepare("PRAGMA table_info(doc_counts)").all().map((c) => c.name);
    expect(cols.sort()).toEqual(["answered", "caught", "doc_id"]);
  });

  it("never sets a cookie", async () => {
    const r = await answer({ doc: DOC, picks: pk(DOC, true) });
    expect(r.headers.get("set-cookie")).toBeNull();
    expect((await counts()).headers.get("set-cookie")).toBeNull();
  });

  it("rejects unknown docs, bad picks, bad shapes and oversized bodies", async () => {
    const [a, b, c] = pk(DOC, true);
    for (const body of [
      { doc: "E999", picks: [a, b, c] },
      { doc: DOC, picks: [a, b] }, // 2 picks
      { doc: DOC, picks: [a, b, c, "d"] }, // 4 picks
      { doc: DOC, picks: [a, a, b] }, // repeated
      { doc: DOC, picks: [a, b, "z"] }, // not an option
      { doc: DOC, picks: [a, b, 3] },
      { doc: DOC, picks: "abc" },
      { doc: DOC, picks: [a, b, c], token: "short" },
    ]) {
      expect((await answer(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await answer("not json")).status).toBe(400);
    expect((await answer({ doc: DOC, picks: [a, b, c], pad: "x".repeat(500) })).status).toBe(413);
    expect(sql("SELECT * FROM doc_counts")).toEqual([]);
  });

  it("rejects posts from another origin", async () => {
    expect((await answer({ doc: DOC, picks: pk(DOC, true) }, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("rate-limits", async () => {
    limited = true;
    expect((await answer({ doc: DOC, picks: pk(DOC, true) })).status).toBe(429);
  });

  it("switch off: reports disabled and writes nothing", async () => {
    env.COUNTS = "off";
    expect((await answer({ doc: DOC, picks: pk(DOC, true) })).status).toBe(204);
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
    expect((await answer({ doc: DOC, picks: pk(DOC, true) })).status).toBe(503);
  });
});

describe("joining the leaderboard", () => {
  it("stores only sha256(token), the initials and created_at: no token, no IP, no cookie", async () => {
    const tok = token();
    const r = await join({ token: tok, initials: " ada " });
    expect(r.status).toBe(201);
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(await r.json()).toMatchObject({ initials: "ADA", joined: true, answered: 0, caught: 0 });
    const cols = env.DB.raw.prepare("PRAGMA table_info(players)").all().map((c) => c.name);
    expect(cols.sort()).toEqual(["created_at", "id", "name", "token_hash"]);
    const [p] = sql("SELECT * FROM players");
    expect(p.name).toBe("ADA");
    expect(p.token_hash).toBe(createHash("sha256").update(tok).digest("hex"));
    expect(p.created_at).toBe(clock);
    expect(JSON.stringify(sql("SELECT * FROM players"))).not.toContain(tok);
    expect(JSON.stringify(sql("SELECT * FROM players"))).not.toContain("203.0.113.9");
    const acols = env.DB.raw.prepare("PRAGMA table_info(answers)").all().map((c) => c.name);
    expect(acols.sort()).toEqual(["answered_at", "caught", "doc_id", "picks", "player_id"]);
  });

  it("initials: exactly 3 letters A-Z, a blocklist, and not unique (two players can both be JAN)", async () => {
    for (const initials of ["AB", "ABCD", "A1C", "A C", "ÀBC", "", "ASS", "fuk", "KKK", undefined]) {
      const r = await join({ token: token(), initials });
      expect(r.status, String(initials)).toBe(400);
      expect((await r.json()).error).toBeTruthy();
    }
    const a = await join({ token: token(), initials: "jan" });
    expect(a.status).toBe(201);
    expect((await a.json()).initials).toBe("JAN");
    const b = await join({ token: token(), initials: "JAN" });
    expect(b.status).toBe(201);
    expect(sql("SELECT name FROM players")).toEqual([{ name: "JAN" }, { name: "JAN" }]);
  });

  it("change initials: the same token keeps the record and its answers", async () => {
    const t1 = token();
    await join({ token: t1, initials: "ONE" });
    clock += 20_000;
    await answer({ doc: DOC, picks: pk(DOC, true), token: t1 });
    const r = await join({ token: t1, initials: "TWO" });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ initials: "TWO", joined: false, answered: 1, caught: 1 });
    expect(sql("SELECT name FROM players")).toEqual([{ name: "TWO" }]);
    expect((await join({ token: t1, initials: "ASS" })).status).toBe(400);
  });

  it("re-scores the history sent at join: forged flags ignored, bad entries skipped, first answer per doc wins", async () => {
    const [d0, d1, d2, d3] = game.docs.map((d) => d.id);
    const history = [
      { doc: d0, picks: pk(d0, false), caught: true }, // forged flag
      { doc: d1, picks: pk(d1, true) },
      { doc: d1, picks: pk(d1, false) }, // repeat: ignored
      { doc: d2, picks: ["a", "b"] }, // invalid: skipped
      { doc: "E999", picks: pk(d3, true) }, // unknown doc: skipped
      { doc: d3, picks: pk(d3, true), caught: false },
    ];
    const r = await join({ token: token(), initials: "HIS", history });
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ answered: 3, caught: 2 });
    expect(sql("SELECT doc_id, caught, picks FROM answers ORDER BY doc_id")).toEqual(
      [
        { doc_id: d0, caught: 0, picks: pk(d0, false).join(",") },
        { doc_id: d1, caught: 1, picks: pk(d1, true).join(",") },
        { doc_id: d3, caught: 1, picks: pk(d3, true).join(",") },
      ].sort((a, b) => a.doc_id.localeCompare(b.doc_id)),
    );
  });

  it("rejects bad tokens, other origins and oversized bodies; rate-limited like the count", async () => {
    expect((await join({ token: "short", initials: "OKA" })).status).toBe(400);
    expect((await join({ token: token(), initials: "OKA" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await join({ token: token(), initials: "OKA", history: "x".repeat(20_000) })).status).toBe(413);
    limited = true;
    expect((await join({ token: token(), initials: "OKA" })).status).toBe(429);
    expect(sql("SELECT COUNT(*) AS n FROM players")[0].n).toBe(0);
  });
});

describe("player answers", () => {
  it("are scored by the server; a forged caught flag is ignored", async () => {
    const tok = token();
    await join({ token: tok, initials: "SCO" });
    clock += 20_000;
    const r = await answer({ doc: DOC, picks: pk(DOC, false), caught: true, token: tok });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ caught: false, counted: true, me: { answered: 1, caught: 0 } });
    expect(sql("SELECT caught FROM answers")).toEqual([{ caught: 0 }]);
    expect(sql("SELECT answered, caught FROM doc_counts")).toEqual([{ answered: 1, caught: 0 }]);
  });

  it("count each document once: the first answer wins, a repeat changes nothing", async () => {
    const tok = token();
    await join({ token: tok, initials: "REP" });
    clock += 20_000;
    await answer({ doc: DOC, picks: pk(DOC, false), token: tok });
    clock += 20_000;
    const r = await answer({ doc: DOC, picks: pk(DOC, true), token: tok });
    expect(await r.json()).toMatchObject({ counted: false, reason: "duplicate", me: { answered: 1, caught: 0 } });
    expect(sql("SELECT caught, picks FROM answers")).toEqual([{ caught: 0, picks: pk(DOC, false).join(",") }]);
    expect(sql("SELECT answered FROM doc_counts")).toEqual([{ answered: 1 }]);
  });

  it("reject an answer less than 15 s after the player's previous one", async () => {
    const tok = token();
    await join({ token: tok, initials: "SPD" });
    const [d0, d1, d2] = game.docs.map((d) => d.id);
    clock += 20_000;
    expect((await answer({ doc: d0, picks: pk(d0, true), token: tok })).status).toBe(200);
    clock += 14_999;
    const fast = await answer({ doc: d1, picks: pk(d1, true), token: tok });
    expect(fast.status).toBe(429);
    expect(await fast.json()).toMatchObject({ counted: false, reason: "too_soon" });
    clock += 1; // exactly 15 s after the previous answer
    expect((await answer({ doc: d1, picks: pk(d1, true), token: tok })).status).toBe(200);
    // The join backfill counts as an answer too: right after joining, a live answer waits 15 s.
    const t2 = token();
    await join({ token: t2, initials: "JOI", history: [{ doc: d0, picks: pk(d0, true) }] });
    clock += 5_000;
    expect((await answer({ doc: d2, picks: pk(d2, true), token: t2 })).status).toBe(429);
    expect(sql("SELECT COUNT(*) AS n FROM answers")[0].n).toBe(3);
  });

  it("an unknown token still counts anonymously and tells the browser", async () => {
    const r = await answer({ doc: DOC, picks: pk(DOC, true), token: token() });
    expect(await r.json()).toEqual({ caught: true, counted: false, reason: "unknown_player" });
    expect(sql("SELECT answered FROM doc_counts")).toEqual([{ answered: 1 }]);
    expect(sql("SELECT COUNT(*) AS n FROM answers")[0].n).toBe(0);
  });

  it("without a token stays anonymous: nothing lands on the leaderboard", async () => {
    expect((await answer({ doc: DOC, picks: pk(DOC, true) })).status).toBe(204);
    expect(sql("SELECT COUNT(*) AS n FROM answers")[0].n).toBe(0);
  });
});

describe("the leaderboard", () => {
  const claudeOf = (b, m) => b.rows.find((r) => r.claude === m);

  it("Claude's pinned rows are its results on every document, from the data", async () => {
    const { body } = await board();
    const hits = (m) => game.docs.filter((d) => d.claude[m].picks.includes(d.answer)).length;
    expect(claudeOf(body, "opus")).toEqual({ claude: "opus", name: "Claude Opus", answered: game.docs.length, caught: hits("opus") });
    expect(claudeOf(body, "sonnet")).toEqual({ claude: "sonnet", name: "Claude Sonnet", answered: game.docs.length, caught: hits("sonnet") });
    expect(body).toMatchObject({ enabled: true, min: MIN_DOCS, total: 0, ahead: 0, bench: "opus" });
  });

  it("a player appears after 10 documents; catch rate = caught / answered", async () => {
    const tok = token();
    await playLive(tok, "NIN", [true, true, true, true, true, true, true, true, true]);
    let b = (await board(tok)).body;
    expect(b.total).toBe(0);
    expect(b.me).toEqual({ initials: "NIN", answered: 9, caught: 9, rank: null, total: 0, needed: 1 });
    clock += 20_000;
    await answer({ doc: game.docs[9].id, picks: pk(game.docs[9].id, false), token: tok });
    b = (await board(tok)).body;
    expect(b.me).toEqual({ initials: "NIN", answered: 10, caught: 9, rank: 1, total: 1, needed: 0 });
    // 90% beats Opus (75% on the fixtures) and Sonnet (50%): first row, then the Claude rows.
    expect(b.rows.map((r) => r.claude || r.name)).toEqual(["NIN", "opus", "sonnet"]);
    expect(b.rows[0]).toEqual({ rank: 1, name: "NIN", answered: 10, caught: 9, me: true });
    expect(b.ahead).toBe(1);
  });

  it("ties: same rate goes to more documents answered, then to whoever got there first", async () => {
    const t = [token(), token(), token(), token()];
    const ten = (k) => Array.from({ length: 10 }, (_, i) => i < k);
    await playLive(t[0], "EAR", ten(8));
    await playLive(t[1], "LAT", ten(8));
    await playLive(t[2], "TWL", Array.from({ length: 12 }, (_, i) => i < 9));
    await playLive(t[3], "LOW", ten(3));
    // twelve: 9 of 12 = 75%, same as Opus (12 of 16): Opus answered more, so Opus is first.
    const b = (await board()).body;
    expect(b.rows.map((r) => r.claude || r.name)).toEqual(["EAR", "LAT", "opus", "TWL", "sonnet", "LOW"]);
    expect(b.rows.filter((r) => !r.claude).map((r) => r.rank)).toEqual([1, 2, 3, 4]);
    expect(b.ahead).toBe(2);
  });

  it("shows the top 100 and the player's own rank outside it", async () => {
    // 105 players straight into the tables (the API path is covered above).
    const ins = env.DB.raw.prepare("INSERT INTO players (id, token_hash, name, created_at) VALUES (?, ?, ?, ?)");
    const ans = env.DB.raw.prepare("INSERT INTO answers (player_id, doc_id, picks, caught, answered_at) VALUES (?, ?, 'a,b,c', ?, ?)");
    for (let p = 1; p <= 105; p++) {
      ins.run(p, `h${p}`, "AAA", 0);
      for (let i = 0; i < 10; i++) ans.run(p, game.docs[i].id, i < (p <= 104 ? 10 : 1) ? 1 : 0, 1000 * p + i);
    }
    const tok = token();
    await playLive(tok, "MEE", Array(10).fill(false));
    const b = (await board(tok)).body;
    expect(b.total).toBe(106);
    expect(b.rows.filter((r) => !r.claude)).toHaveLength(100);
    expect(b.rows.some((r) => r.me)).toBe(false);
    expect(b.me).toMatchObject({ initials: "MEE", rank: 106, total: 106, answered: 10, caught: 0 });
    expect(b.rows.filter((r) => r.claude)).toHaveLength(2); // pinned rows still on the board
  });

  it("is cached for 30 s; the asking player's own numbers are always fresh", async () => {
    const tok = token();
    await playLive(tok, "CAC", Array(10).fill(true));
    const first = await board();
    expect(first.headers.get("cache-control")).toBe("public, max-age=30");
    expect(first.body.total).toBe(1);
    // A second player lands straight in the table (no API call, so no cache reset).
    env.DB.raw.prepare("INSERT INTO players (id, token_hash, name, created_at) VALUES (999, 'h', 'OTH', 0)").run();
    for (let i = 0; i < 10; i++) env.DB.raw.prepare("INSERT INTO answers VALUES (999, ?, 'a,b,c', 1, ?)").run(game.docs[i].id, i);
    clock += 29_000;
    expect((await board()).body.total).toBe(1);
    const mine = await board(tok);
    expect(mine.headers.get("cache-control")).toBe("private, no-store");
    clock += 2_000;
    expect((await board()).body.total).toBe(2);
  });

  it("headline: how many players are ranked above Claude Opus", async () => {
    const { boardHtml } = await import("../src/lib/board-html.js");
    expect(boardHtml((await board()).body)).toContain("Nobody has <mark>passed Claude Opus yet</mark>");
    await playLive(token(), "ACE", Array(10).fill(true));
    let html = await (await worker.fetch(new Request(`${ORIGIN}/leaderboard/`), env)).text();
    expect(html).toContain("1 player is <mark>out-judging Claude Opus</mark>");
    await playLive(token(), "ACF", Array(10).fill(true));
    clock += 31_000;
    html = await (await worker.fetch(new Request(`${ORIGIN}/leaderboard/`), env)).text();
    expect(html).toContain("2 players are <mark>out-judging Claude Opus</mark>");
    expect(html).toContain('<span class="ini">ACE</span>');
    expect(html).toContain('data-who="opus"');
  });

  it("an unknown token says so, so the browser can play on as a guest", async () => {
    const { body } = await board(token());
    expect(body.found).toBe(false);
    expect(body.me).toBeNull();
  });
});

describe("leaderboard down", () => {
  it("D1 errors: the API says unavailable, the page says 'Leaderboard unavailable', the game still serves", async () => {
    env.DB = { prepare: () => { throw new Error("D1 down"); } };
    const b = await board(token());
    expect(b.status).toBe(503);
    expect(b.body).toEqual({ enabled: false });
    const j = await join({ token: token(), initials: "OKA" });
    expect(j.status).toBe(503);
    expect(await j.json()).toEqual({ error: "Leaderboard unavailable." });
    const page = await worker.fetch(new Request(`${ORIGIN}/leaderboard/`), env);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Leaderboard unavailable.");
    expect((await worker.fetch(new Request(`${ORIGIN}/`), env)).status).toBe(200);
  });

  it("switched off (BOARD=off): no joins, no board; answers with a token still count anonymously", async () => {
    env.BOARD = "off";
    expect((await board()).body).toEqual({ enabled: false });
    expect((await join({ token: token(), initials: "OKA" })).status).toBe(503);
    expect((await answer({ doc: DOC, picks: pk(DOC, true), token: token() })).status).toBe(204);
    expect(sql("SELECT answered FROM doc_counts")).toEqual([{ answered: 1 }]);
    const page = await (await worker.fetch(new Request(`${ORIGIN}/leaderboard/`), env)).text();
    expect(page).toContain("Leaderboard unavailable.");
  });
});

describe("routing", () => {
  it("serves the game at /", async () => {
    const r = await worker.fetch(new Request(`${ORIGIN}/`), env);
    expect(r.status).toBe(200);
  });

  it("serves the game page at /daily/ and /daily (the browser starts today's daily from the path)", async () => {
    for (const path of ["/daily/", "/daily"]) {
      const r = await worker.fetch(new Request(`${ORIGIN}${path}`), env);
      expect(r.status).toBe(200);
      expect(await r.text()).toContain("<h1>Taste</h1>");
    }
  });

  const meta = (html, attr, name) => new RegExp(`<meta ${attr}="${name}" content="([^"]*)">`).exec(html)?.[1];

  it("/c/<code>: the game page with the challenge in the link preview and the intro line", async () => {
    const ids = game.docs.slice(0, 5).map((d) => d.id);
    const code = encodeChallenge({ ids, caught: [true, true, false, true, false], initials: "JAN" });
    const r = await worker.fetch(new Request(`${ORIGIN}/c/${code}`), env);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/text\/html/);
    const html = await r.text();
    const t = "JAN caught 3 of 5 on The Taste Game. Can you beat them?";
    expect(meta(html, "property", "og:title")).toBe(t);
    expect(meta(html, "name", "twitter:title")).toBe(t);
    expect(meta(html, "property", "og:url")).toBe(`https://taste.elier.ai/c/${code}`);
    expect(html).toContain(`<title>${t}</title>`);
    expect(html).toContain('<p class="intro-note ch-line"><strong class="ini">JAN</strong> caught 3 of 5. Can you beat them?</p>');
    // Without initials: "A friend".
    const anon = encodeChallenge({ ids, caught: [false, false, false, false, true] });
    const html2 = await (await worker.fetch(new Request(`${ORIGIN}/c/${anon}/`), env)).text();
    expect(meta(html2, "property", "og:title")).toBe("A friend caught 1 of 5 on The Taste Game. Can you beat them?");
    // HEAD: headers only. Nothing was written anywhere.
    const h = await worker.fetch(new Request(`${ORIGIN}/c/${code}`, { method: "HEAD" }), env);
    expect(h.status).toBe(200);
    expect(await h.text()).toBe("");
    expect(sql("SELECT COUNT(*) AS n FROM doc_counts")).toEqual([{ n: 0 }]);
  });

  it("/c/<bad code>: the plain game page, no error", async () => {
    const ids = game.docs.slice(0, 5).map((d) => d.id);
    const good = encodeChallenge({ ids, caught: [true, true, false, true, false], initials: "JAN" });
    for (const bad of ["zzzzzzzzzzz", good.slice(0, 9), `${good}q`, "", "%3Cscript%3E", `${good.slice(0, 11)}xxx`]) {
      const r = await worker.fetch(new Request(`${ORIGIN}/c/${bad}`), env);
      expect(r.status, bad).toBe(200);
      const html = await r.text();
      expect(meta(html, "property", "og:title"), bad).toBe("The Taste Game: 5 PM docs.");
      expect(html, bad).toContain('<p class="intro-note"><strong>Daily:</strong>');
    }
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
