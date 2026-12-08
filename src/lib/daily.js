// The daily challenge ("Daily #N"): the same 5 documents for every player each UTC day.
// No server: the order is a fixed seeded shuffle of every document id, checked into data/daily.json
// (scripts/daily-order.mjs wrote it once; it never changes after launch). Day N takes positions
// 5(N-1) .. 5(N-1)+4, wrapping around the order (120 documents: a new cycle every 24 days).
// Pure functions shared by the browser, the build and the tests.
import { DAILY_START, NAME, ROUND_SIZE, SITE_URL } from "./config.js";
import { scoreLine, seededRng, shuffle } from "./game.js";

export const DAY_MS = 86_400_000;
export const DAILY_URL = `${SITE_URL}/daily/`;
export const DAILY_SEED = 20261208;

const startMs = (start = DAILY_START) => Date.parse(`${start}T00:00:00Z`);

// Daily #1 is the start date (UTC). Earlier times count as Daily #1.
export function dayNumber(now = Date.now(), start = DAILY_START) {
  return Math.max(1, Math.floor((now - startMs(start)) / DAY_MS) + 1);
}

// The UTC date of Daily #N, "YYYY-MM-DD": the key of the daily record in localStorage.
export const dayDate = (n, start = DAILY_START) => new Date(startMs(start) + (n - 1) * DAY_MS).toISOString().slice(0, 10);

export function dailyIds(order, n, size = ROUND_SIZE) {
  return Array.from({ length: size }, (_, k) => order[(size * (n - 1) + k) % order.length]);
}

// The checked-in order: a seeded shuffle of every id, with firstDoc (which every new player sees first
// in a random round) moved to the very last slot. With 120 documents that is Daily #24's fifth
// document, so Dailies #1 to #23 never show it. Each cycle still uses every id exactly once.
export function makeOrder(ids, firstDoc, seed = DAILY_SEED) {
  const order = shuffle([...ids].sort(), seededRng(seed)).filter((id) => id !== firstDoc);
  if (ids.includes(firstDoc)) order.push(firstDoc);
  return order;
}

export const msToNextDay = (now = Date.now()) => DAY_MS - (((now % DAY_MS) + DAY_MS) % DAY_MS);

// "5h 12m", "12m", "1m": whole minutes, rounded up so it never says 0m.
export function countdown(ms) {
  const m = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

export const doneText = (n, rec) => `Daily #${n} done: ${rec.caught} of ${rec.total}.`;
export const nextText = (now = Date.now()) => `Next daily in ${countdown(msToNextDay(now))}`;

export function dailyShareText(score, n, url = DAILY_URL) {
  const squares = score.perDoc.map((p) => (p.caught ? "🟩" : "🟥")).join("");
  return [`${NAME} Daily #${n}`, squares, scoreLine(score, "I"), url].join("\n");
}

// The small record kept per UTC date under taste:v1 (state.daily).
export const dailyRecord = (n, score) => ({
  n,
  caught: score.player,
  total: score.total,
  perDoc: score.perDoc.map((p) => (p.caught ? 1 : 0)),
  models: { ...score.models },
});
