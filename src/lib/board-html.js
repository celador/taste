// HTML for the leaderboard rows. The Worker renders /leaderboard/ with it (so the board needs no
// script and does not shift as it loads); the score card and tests use the same pieces.
import { MIN_DOCS, MIN_ROUNDS, pct, rate, headline } from "./board.js";

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const bar = (r) => `<span class="lb-bar" aria-hidden="true"><span style="width:${(rate(r) * 100).toFixed(1)}%"></span></span>`;

export function rowHtml(r, nDocs) {
  if (r.claude) {
    return `<li class="lb-row pinned" data-who="${esc(r.claude)}"><span class="lb-rank" aria-hidden="true"></span><span class="lb-name"><span class="wn">${esc(r.name)}</span><small>All ${r.answered} documents</small></span>${bar(r)}<span class="lb-pct">${pct(r)}</span><span class="lb-n">${r.caught} of ${r.answered}</span></li>`;
  }
  return `<li class="lb-row${r.me ? " me" : ""}" data-name="${esc(r.name)}"><span class="lb-rank"><span class="sr-only">Rank </span>${r.rank}</span><span class="lb-name"><span class="nm">${esc(r.name)}</span></span>${bar(r)}<span class="lb-pct">${pct(r)}</span><span class="lb-n">${r.caught} of ${r.answered}</span></li>`;
}

export const YOU_DEFAULT = `Play ${MIN_ROUNDS} rounds to get on the board. <a href="/">Play</a>`;

export function boardHtml(board) {
  const h = headline(board);
  const count = board.total === 1 ? "1 player ranked" : `${board.total.toLocaleString("en-US")} players ranked`;
  return `<h1 class="lb-head">${esc(h.lead)} <mark>${esc(h.mark)}</mark></h1>
<p class="meta lb-meta">Catch rate: guest points caught ÷ documents answered, every round counted. On the board after ${MIN_DOCS} documents. <span class="lb-count">${count}</span>.</p>
<p class="lb-you" id="lb-you" aria-live="polite">${YOU_DEFAULT}</p>
<div class="card lb-card"><div class="lb-cols" aria-hidden="true"><span>#</span><span>Player</span><span></span><span>Catch rate</span><span>Caught</span></div>
<ol class="lb-rows">${board.rows.map((r) => rowHtml(r)).join("")}</ol></div>`;
}

export const unavailableHtml = `<h1 class="lb-head">The <mark>leaderboard</mark></h1>
<p class="lb-down" role="status">Leaderboard unavailable. The game still works: <a href="/">play a round</a>.</p>`;
