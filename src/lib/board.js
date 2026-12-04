// The leaderboard: catch rate, ranking, Claude's pinned rows, display names, answer scoring.
// Pure functions shared by the Worker, the browser and the tests.
import { ROUND_SIZE, modelName } from "./config.js";

export const MIN_DOCS = 10; // a player is ranked after this many documents (2 rounds)
export const TOP = 100; // rows shown on /leaderboard/
export const ANSWER_GAP_S = 15; // the Worker rejects a player's answer this soon after their previous one
export const MIN_ROUNDS = MIN_DOCS / ROUND_SIZE;

export const rate = (r) => (r.answered ? r.caught / r.answered : 0);
export const pct = (r) => `${Math.round(rate(r) * 100)}%`;

// Order: higher catch rate, then more documents answered, then whoever reached the minimum first
// (Claude's rows count as first: qualified_at 0), then the older row id. Rates are compared by
// cross-multiplying so 2/3 and 4/6 tie exactly.
export function compareRows(a, b) {
  const d = b.caught * a.answered - a.caught * b.answered;
  if (d !== 0) return d;
  if (b.answered !== a.answered) return b.answered - a.answered;
  const q = (a.qualified_at ?? 0) - (b.qualified_at ?? 0);
  if (q !== 0) return q;
  return (a.id ?? 0) - (b.id ?? 0);
}

// Claude's rows: its real game results on every document, from the frozen runs in game.json (the
// per-doc picks) checked against the summary (from game_results.json). A mismatch throws.
export function claudeRows(game) {
  return Object.keys(game.models).map((m) => {
    const played = game.docs.filter((d) => d.claude?.[m]);
    const caught = played.filter((d) => d.claude[m].picks.includes(d.answer)).length;
    if (game.summary?.[m] && game.summary[m].hits !== caught) throw new Error(`claude ${m}: ${caught} != summary ${game.summary[m].hits}`);
    return { claude: m, name: modelName(m), answered: played.length, caught, qualified_at: 0 };
  });
}

// The model a player has to beat for the headline: Opus when it played, else the strongest one.
export function benchmarkModel(claude) {
  return claude.find((c) => c.claude === "opus") || [...claude].sort(compareRows)[0];
}

// players: [{ id, name, answered, caught, qualified_at }] (qualified only). claude: claudeRows().
// meId: the asking player's id, or null. Returns the board the page and the API show.
export function buildBoard({ players, claude, meId = null, top = TOP }) {
  const ranked = [...players].sort(compareRows).map((p, i) => ({ ...p, rank: i + 1 }));
  const bench = benchmarkModel(claude);
  const ahead = bench ? ranked.filter((p) => compareRows(p, bench) < 0).length : 0;
  const shown = ranked.slice(0, top);
  const rows = [];
  const pinned = [...claude].sort(compareRows);
  let ci = 0;
  for (const p of shown) {
    while (ci < pinned.length && compareRows(pinned[ci], p) < 0) rows.push(pinned[ci++]);
    rows.push(p);
  }
  // Claude rows below the last shown player still appear, at the bottom.
  while (ci < pinned.length) rows.push(pinned[ci++]);
  const me = meId == null ? null : ranked.find((p) => p.id === meId) || null;
  return {
    total: ranked.length,
    ahead,
    bench: bench ? bench.claude : null,
    rows: rows.map((r) => (r.claude ? pinnedOut(r) : playerOut(r, meId))),
    me: me ? playerOut(me, meId) : null,
  };
}

const pinnedOut = (r) => ({ claude: r.claude, name: r.name, answered: r.answered, caught: r.caught });
const playerOut = (r, meId) => ({ rank: r.rank, name: r.name, answered: r.answered, caught: r.caught, ...(r.id === meId ? { me: true } : {}) });

export function headline(board) {
  const bench = modelName(board.bench || "opus");
  if (!board.ahead) return { lead: "Nobody has", mark: `passed ${bench} yet` };
  return { lead: `${board.ahead} ${board.ahead === 1 ? "player is" : "players are"}`, mark: `out-judging ${bench}` };
}

export const needed = (answered) => Math.max(0, MIN_DOCS - answered);
export const neededText = (answered) => {
  const n = needed(answered);
  return `${n} more ${n === 1 ? "document" : "documents"} to join the leaderboard`;
};

// The line the share text gains once a player has a rank.
export const rankLine = (me) => `Leaderboard: #${me.rank} of ${me.total}, catching ${pct(me)} of guest points`;

// ---------- answers ----------
// key: { [docId]: { answer, options: Set } }. Returns { ok, caught } or { ok: false }.
export function scorePicks(key, pickCount, doc, picks) {
  const k = typeof doc === "string" ? key[doc] : null;
  if (!k || !Array.isArray(picks) || picks.length !== pickCount) return { ok: false };
  if (new Set(picks).size !== picks.length || !picks.every((p) => typeof p === "string" && k.options.has(p))) return { ok: false };
  return { ok: true, caught: picks.includes(k.answer) };
}

export function answerKey(game) {
  const key = Object.create(null);
  for (const d of game.docs) key[d.id] = { answer: d.answer, options: new Set(d.options.map((o) => o.id)) };
  return key;
}

// ---------- initials ----------
// Arcade initials: exactly 3 letters A-Z. Not unique: two players can both be JAN, as on an arcade
// high-score table; the token, not the initials, identifies a player.
export const INITIALS_LEN = 3;
// A small blocklist of offensive 3-letter combinations (English and Spanish).
export const BLOCKED_INITIALS = new Set([
  "ASS", "FUK", "FUC", "FCK", "FUQ", "FKU", "FAG", "FGT", "SEX", "CUM", "JIZ", "KKK", "NIG", "NGR", "NGA", "NAZ",
  "DIK", "DIC", "COK", "COC", "TIT", "VAG", "CNT", "KYS", "WTF", "SHT", "XXX", "HOE", "SLT", "WHR", "PIS", "FAP",
  "SUK", "TWT", "RPE", "VRG", "HDP", "ANL",
]);

export function cleanInitials(raw) {
  const s = String(raw ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(s)) return { ok: false, error: "Enter 3 letters, A to Z." };
  if (BLOCKED_INITIALS.has(s)) return { ok: false, error: "Pick other initials." };
  return { ok: true, initials: s };
}

// ---------- tokens ----------
export const TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;

export function newToken(cryptoObj = globalThis.crypto) {
  const b = cryptoObj.getRandomValues(new Uint8Array(32));
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashToken(token, cryptoObj = globalThis.crypto) {
  const buf = await cryptoObj.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
