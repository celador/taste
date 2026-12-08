// The Taste Game Worker: static site from ASSETS, the live answer count and the leaderboard.
// Count: per document, answered and caught. Leaderboard: 3 arcade initials, sha256 of the player's
// token, and their answers. No cookies, no IP addresses (the rate limiter keys on the IP in edge
// memory only), no email. The Worker scores every answer itself from the picks; it never trusts a
// "caught" flag from the browser.
import { SITE_URL, LEGACY_HOSTS, MIN_ANSWERS_FOR_PCT } from "./lib/config.js";
import {
  MIN_DOCS, ANSWER_GAP_S, TOKEN_RE, answerKey, claudeRows, scorePicks, cleanInitials, hashToken, buildBoard, needed,
} from "./lib/board.js";
import { boardHtml, unavailableHtml } from "./lib/board-html.js";
import { decodeChallenge, challengeTitle, challengeCaught, challengeUrl } from "./lib/challenge.js";

const MAX_ANSWER_BODY = 400;
const MAX_PLAYER_BODY = 16_000;
const MAX_HISTORY = 500;
const BOARD_TTL_MS = 30_000;

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
const empty = (status) => new Response(null, { status });
const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());
const gapMs = (env) => 1000 * (env.ANSWER_GAP_S !== undefined ? Number(env.ANSWER_GAP_S) : ANSWER_GAP_S);
const boardOn = (env) => env.BOARD !== "off";

export function legacyRedirect(url, hosts = LEGACY_HOSTS) {
  if (!hosts.includes(url.hostname)) return null;
  return Response.redirect(`${SITE_URL}${url.pathname}${url.search}`, 301);
}

// The answer key and Claude's rows ship with the Worker: they come from the deploy's own assets
// (dist/data/game.json), never from a request. Cached per isolate.
let gameData = null;
let boardMemo = null; // { at, players }: the qualified players, cached 30 s per isolate
export function resetCaches() {
  gameData = null;
  boardMemo = null;
}

async function loadGame(env, url) {
  if (!gameData) {
    const r = await env.ASSETS.fetch(new Request(new URL("/data/game.json", url)));
    if (!r.ok) throw new Error("game.json missing");
    const game = await r.json();
    gameData = { key: answerKey(game), pickCount: game.pick_count, claude: claudeRows(game) };
  }
  return gameData;
}

async function readBody(request, url, max) {
  if (request.headers.get("origin") !== url.origin) return { error: empty(403) };
  const text = await request.text();
  if (text.length > max) return { error: empty(413) };
  try {
    const body = JSON.parse(text);
    if (!body || typeof body !== "object") return { error: empty(400) };
    return { body };
  } catch {
    return { error: empty(400) };
  }
}

async function limited(request, env) {
  if (!env.ANSWER_LIMITER) return false;
  // The IP is only the in-memory key for the edge rate limiter; it is never stored.
  const { success } = await env.ANSWER_LIMITER.limit({ key: request.headers.get("cf-connecting-ip") || "unknown" });
  return !success;
}

// ---------- count ----------
async function getCounts(env) {
  if (env.COUNTS !== "on") return json({ enabled: false });
  try {
    const { results } = await env.DB.prepare(
      "SELECT doc_id, answered, caught FROM doc_counts WHERE answered >= ?1",
    ).bind(MIN_ANSWERS_FOR_PCT).all();
    const docs = {};
    for (const r of results) docs[r.doc_id] = { answered: r.answered, caught: r.caught };
    return json({ enabled: true, min: MIN_ANSWERS_FOR_PCT, docs }, 200, { "cache-control": "public, max-age=60" });
  } catch {
    return json({ enabled: false }, 503);
  }
}

async function bumpCount(env, doc, caught) {
  await env.DB.prepare(
    "INSERT INTO doc_counts (doc_id, answered, caught) VALUES (?1, 1, ?2) " +
      "ON CONFLICT(doc_id) DO UPDATE SET answered = answered + 1, caught = caught + excluded.caught",
  ).bind(doc, caught ? 1 : 0).run();
}

// ---------- players ----------
async function playerStats(env, id) {
  const r = await env.DB.prepare(
    "SELECT COUNT(*) AS answered, COALESCE(SUM(caught), 0) AS caught, " +
      "(SELECT answered_at FROM answers WHERE player_id = ?1 ORDER BY answered_at, doc_id LIMIT 1 OFFSET ?2) AS qualified_at " +
      "FROM answers WHERE player_id = ?1",
  ).bind(id, MIN_DOCS - 1).first();
  return { answered: Number(r.answered), caught: Number(r.caught), qualified_at: r.qualified_at == null ? null : Number(r.qualified_at) };
}

const playerByToken = async (env, token) =>
  env.DB.prepare("SELECT id, name FROM players WHERE token_hash = ?1").bind(await hashToken(token)).first();

// One answer from a player. First answer per document wins; an answer less than ANSWER_GAP_S after
// the player's previous one is rejected. Both rules sit in one statement, so concurrent posts can't
// slip past them.
async function recordAnswer(env, player, doc, picks, caught) {
  const t = now(env);
  const r = await env.DB.prepare(
    "INSERT OR IGNORE INTO answers (player_id, doc_id, picks, caught, answered_at) " +
      "SELECT ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM answers WHERE player_id = ?1 AND answered_at > ?6)",
  ).bind(player.id, doc, picks.join(","), caught ? 1 : 0, t, t - gapMs(env)).run();
  if (r.meta.changes === 1) {
    boardMemo = null;
    return { counted: true };
  }
  const dup = await env.DB.prepare("SELECT 1 AS x FROM answers WHERE player_id = ?1 AND doc_id = ?2").bind(player.id, doc).first();
  return { counted: false, reason: dup ? "duplicate" : "too_soon" };
}

async function postAnswer(request, env, url) {
  const { body, error } = await readBody(request, url, MAX_ANSWER_BODY);
  if (error) return error;
  if (typeof body.doc !== "string" || !Array.isArray(body.picks)) return empty(400);
  const token = body.token;
  if (token !== undefined && (typeof token !== "string" || !TOKEN_RE.test(token))) return empty(400);
  const toBoard = boardOn(env) && token !== undefined;
  if (env.COUNTS !== "on" && !toBoard) return empty(204);
  if (await limited(request, env)) return empty(429);
  try {
    const g = await loadGame(env, url);
    const s = scorePicks(g.key, g.pickCount, body.doc, body.picks);
    if (!s.ok) return empty(400);
    let out = null;
    if (toBoard) {
      const player = await playerByToken(env, token);
      if (!player) out = { counted: false, reason: "unknown_player" };
      else {
        out = await recordAnswer(env, player, body.doc, body.picks, s.caught);
        if (out.reason === "too_soon") return json({ caught: s.caught, ...out }, 429);
        const st = await playerStats(env, player.id);
        out = { ...out, me: { answered: st.answered, caught: st.caught } };
      }
    }
    if (env.COUNTS === "on" && out?.reason !== "duplicate") await bumpCount(env, body.doc, s.caught);
    return out ? json({ caught: s.caught, ...out }) : empty(204);
  } catch {
    return empty(503);
  }
}

// Join (new token) or change initials (known token). On join the browser sends the documents it
// already answered with its picks; each is re-scored here and stored, first answer per document
// winning. Initials are not unique: the token is the identity.
async function postPlayer(request, env, url) {
  if (!boardOn(env)) return json({ error: "Leaderboard unavailable." }, 503);
  const { body, error } = await readBody(request, url, MAX_PLAYER_BODY);
  if (error) return error;
  if (typeof body.token !== "string" || !TOKEN_RE.test(body.token)) return json({ error: "Bad token." }, 400);
  const n = cleanInitials(body.initials);
  if (!n.ok) return json({ error: n.error }, 400);
  const history = body.history ?? [];
  if (!Array.isArray(history) || history.length > MAX_HISTORY) return json({ error: "Bad history." }, 400);
  if (await limited(request, env)) return empty(429);
  try {
    const g = await loadGame(env, url);
    const hash = await hashToken(body.token);
    const me = await env.DB.prepare("SELECT id FROM players WHERE token_hash = ?1").bind(hash).first();
    if (me) {
      await env.DB.prepare("UPDATE players SET name = ?1 WHERE id = ?2").bind(n.initials, me.id).run();
      boardMemo = null;
      return json({ initials: n.initials, joined: false, ...(await playerStats(env, me.id)) });
    }
    const t = now(env);
    await env.DB.prepare("INSERT INTO players (token_hash, name, created_at) VALUES (?1, ?2, ?3)").bind(hash, n.initials, t).run();
    const player = await env.DB.prepare("SELECT id FROM players WHERE token_hash = ?1").bind(hash).first();
    const rows = [];
    const seen = new Set();
    for (const e of history) {
      if (!e || typeof e !== "object" || seen.has(e.doc)) continue;
      const s = scorePicks(g.key, g.pickCount, e.doc, e.picks);
      if (!s.ok) continue;
      seen.add(e.doc);
      rows.push([e.doc, e.picks.join(","), s.caught ? 1 : 0]);
    }
    if (rows.length) {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO answers (player_id, doc_id, picks, caught, answered_at) " +
          "SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), ?2 FROM json_each(?3)",
      ).bind(player.id, t, JSON.stringify(rows)).run();
    }
    boardMemo = null;
    return json({ initials: n.initials, joined: true, ...(await playerStats(env, player.id)) }, 201);
  } catch {
    return json({ error: "Leaderboard unavailable." }, 503);
  }
}

// ---------- challenge links ----------
const escHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// /c/<code>: the game page. For a valid code the link preview says who caught how many
// ("JAN caught 3 of 5 on The Taste Game. Can you beat them?") with the usual image, and the intro's
// note is already the challenge line. Anything else is the plain game page; the browser shows the
// normal intro. Nothing is stored: everything comes from the code.
async function challengePage(request, env, url, code) {
  const res = await env.ASSETS.fetch(new Request(new URL("/", url), request));
  if (!res.ok) return res;
  let html = await res.text();
  let ch = null;
  try {
    ch = decodeChallenge(code, new Set(Object.keys((await loadGame(env, url)).key)));
  } catch {}
  if (ch) {
    const t = escHtml(challengeTitle(ch));
    const who = ch.initials ? `<strong class="ini">${escHtml(ch.initials)}</strong>` : "A friend";
    html = html
      .replace(/<title>[^<]*<\/title>/, `<title>${t}</title>`)
      .replace(/(<meta property="og:title" content=")[^"]*(">)/, `$1${t}$2`)
      .replace(/(<meta name="twitter:title" content=")[^"]*(">)/, `$1${t}$2`)
      .replace(/(<meta property="og:url" content=")[^"]*(">)/, `$1${escHtml(challengeUrl(ch.code))}$2`)
      .replace(/<p class="intro-note">[\s\S]*?<\/p>/, `<p class="intro-note ch-line">${who} caught ${challengeCaught(ch)} of ${ch.ids.length}. Can you beat them?</p>`);
  }
  const headers = new Headers(res.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "public, max-age=300");
  return new Response(request.method === "HEAD" ? null : html, { status: 200, headers });
}

// ---------- the board ----------
async function qualifiedPlayers(env) {
  const t = now(env);
  if (boardMemo && t - boardMemo.at < BOARD_TTL_MS) return boardMemo.players;
  const { results } = await env.DB.prepare(
    "SELECT p.id, p.name, s.answered, s.caught, q.answered_at AS qualified_at FROM " +
      "(SELECT player_id, COUNT(*) AS answered, SUM(caught) AS caught FROM answers GROUP BY player_id HAVING COUNT(*) >= ?1) s " +
      "JOIN players p ON p.id = s.player_id " +
      "JOIN (SELECT player_id, answered_at, ROW_NUMBER() OVER (PARTITION BY player_id ORDER BY answered_at, doc_id) AS n FROM answers) q " +
      "ON q.player_id = s.player_id AND q.n = ?1",
  ).bind(MIN_DOCS).all();
  const players = results.map((r) => ({
    id: Number(r.id), name: r.name, answered: Number(r.answered), caught: Number(r.caught), qualified_at: Number(r.qualified_at),
  }));
  boardMemo = { at: t, players };
  return players;
}

// The board, with the asking player's own numbers read fresh (not from the 30 s cache).
async function board(env, url, token) {
  const g = await loadGame(env, url);
  let players = await qualifiedPlayers(env);
  let me = null;
  let found = null;
  if (token && TOKEN_RE.test(token)) {
    const p = await playerByToken(env, token);
    found = Boolean(p);
    if (p) {
      const stats = await playerStats(env, p.id);
      me = { id: Number(p.id), name: p.name, ...stats };
      players = players.filter((x) => x.id !== me.id);
      if (stats.answered >= MIN_DOCS) players = [...players, me];
    }
  }
  const b = buildBoard({ players, claude: g.claude, meId: me ? me.id : null });
  const meOut = me
    ? { initials: me.name, answered: me.answered, caught: me.caught, rank: b.me ? b.me.rank : null, total: b.total, needed: needed(me.answered) }
    : null;
  return { ...b, me: meOut, found };
}

async function getLeaderboard(env, url) {
  if (!boardOn(env)) return json({ enabled: false });
  const token = url.searchParams.get("me");
  try {
    const b = await board(env, url, token);
    const out = { enabled: true, min: MIN_DOCS, total: b.total, ahead: b.ahead, bench: b.bench, rows: b.rows, me: b.me };
    if (token) out.found = b.found;
    return json(out, 200, { "cache-control": token ? "private, no-store" : "public, max-age=30" });
  } catch {
    return json({ enabled: false }, 503);
  }
}

// /leaderboard/: the built page with the board filled in between <!--LB--> and <!--/LB-->.
async function leaderboardPage(request, env, url) {
  const res = await env.ASSETS.fetch(request);
  if (!res.ok) return res;
  let inner = unavailableHtml;
  if (boardOn(env)) {
    try {
      inner = boardHtml(await board(env, url, null));
    } catch {}
  }
  const html = (await res.text()).replace(/<!--LB-->[\s\S]*<!--\/LB-->/, `<!--LB-->${inner}<!--/LB-->`);
  const headers = new Headers(res.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("cache-control", "public, max-age=30");
  return new Response(request.method === "HEAD" ? null : html, { status: 200, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const moved = legacyRedirect(url);
    if (moved) return moved;

    if (url.pathname.startsWith("/api/")) {
      const m = request.method;
      if (url.pathname === "/api/counts" && m === "GET") return getCounts(env);
      if (url.pathname === "/api/answer" && m === "POST") return postAnswer(request, env, url);
      if (url.pathname === "/api/player" && m === "POST") return postPlayer(request, env, url);
      if (url.pathname === "/api/leaderboard" && m === "GET") return getLeaderboard(env, url);
      return json({ error: "not found" }, 404);
    }

    const read = request.method === "GET" || request.method === "HEAD";
    if (url.pathname === "/leaderboard/" && read) return leaderboardPage(request, env, url);
    // /daily/: the game page; the browser starts today's daily from the path.
    if ((url.pathname === "/daily/" || url.pathname === "/daily") && read) return env.ASSETS.fetch(new Request(new URL("/", url), request));
    // /c/<code>: a challenge link.
    const c = /^\/c\/([^/]*)\/?$/.exec(url.pathname);
    if (c && read) return challengePage(request, env, url, c[1]);

    const res = await env.ASSETS.fetch(request);
    if (res.status === 404 && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(null, { status: 302, headers: { location: "/" } });
    }
    return res;
  },
};
