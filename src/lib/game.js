// Pure game logic, shared by the browser app and the tests.
import { NAME, ROUND_SIZE, SITE_URL, modelName } from "./config.js";

export const isCaught = (doc, picks) => picks.includes(doc.answer);

// docs: the docs played, in order. picks: { [docId]: [optionId, ...] }. models: model keys.
export function scoreRound(docs, picks, models) {
  const perDoc = docs.map((d) => ({ id: d.id, caught: isCaught(d, picks[d.id] || []) }));
  const out = { total: docs.length, player: perDoc.filter((p) => p.caught).length, models: {}, perDoc };
  for (const m of models) out.models[m] = docs.filter((d) => d.claude[m]?.hit).length;
  return out;
}

// Small seeded PRNG (mulberry32) so draws and shuffles are testable.
export function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(items, rng = Math.random) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// First round opens with firstDoc; the rest come from unseen docs, then (if those run out)
// from seen ones. Never a repeat inside one round.
export function drawRound({ docIds, seen, firstDoc, firstRound, rng = Math.random, size = ROUND_SIZE }) {
  const round = [];
  if (firstRound && docIds.includes(firstDoc)) round.push(firstDoc);
  const seenSet = new Set(seen);
  const unseen = shuffle(docIds.filter((id) => !seenSet.has(id) && !round.includes(id)), rng);
  const again = shuffle(docIds.filter((id) => seenSet.has(id) && !round.includes(id)), rng);
  for (const id of [...unseen, ...again]) {
    if (round.length >= size) break;
    round.push(id);
  }
  return round;
}

export function togglePick(picks, id, max) {
  if (picks.includes(id)) return picks.filter((p) => p !== id);
  if (picks.length < max) return [...picks, id];
  if (max === 1) return [id];
  return picks;
}

export const descriptor = (n, tagline) => `${NAME}: ${n} PM docs. ${tagline}`;

export function scoreLine(score, who) {
  const parts = [`${who} caught ${score.player} of ${score.total}.`];
  for (const [m, n] of Object.entries(score.models)) parts.push(`${modelName(m)} caught ${n}.`);
  return parts.join(" ");
}

// extra: lines that go just above the link (the leaderboard rank, once there is one).
export function shareText(score, tagline, url = SITE_URL, extra = []) {
  const squares = score.perDoc.map((p) => (p.caught ? "🟩" : "🟥")).join("");
  return [descriptor(score.total, tagline), squares, scoreLine(score, "I"), ...extra, url].join("\n");
}

// The live scoreboard during a round: guest points caught on the first `upto` documents.
export function roundHits(docs, picks, models, upto) {
  const out = { you: 0 };
  for (const m of models) out[m] = 0;
  for (const d of docs.slice(0, upto)) {
    if (isCaught(d, picks[d.id] || [])) out.you += 1;
    for (const m of models) if (d.claude[m]?.hit) out[m] += 1;
  }
  return out;
}

// history: [{ id, type_label, caught }] across every round played.
export function tally(history) {
  const rows = new Map();
  for (const h of history) {
    const r = rows.get(h.type_label) || { type_label: h.type_label, caught: 0, answered: 0 };
    r.answered += 1;
    if (h.caught) r.caught += 1;
    rows.set(h.type_label, r);
  }
  return [...rows.values()];
}
