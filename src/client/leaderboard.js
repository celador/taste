// /leaderboard/: the Worker renders the board. With a player token, this re-reads it with the
// player's own numbers, marks their row and fills in their rank (also outside the top 100). Initials
// are not unique, so the row is found by the server, not by name. Without a token, or with the API
// down, the page stays as rendered.
import { pct, neededText } from "../lib/board.js";
import { rowsHtml, rowHtml, esc } from "../lib/board-html.js";

const PKEY = "taste:player";

async function main() {
  let p = null;
  try {
    p = JSON.parse(localStorage.getItem(PKEY));
  } catch {}
  const slot = document.getElementById("lb-you");
  const list = document.querySelector(".lb-rows");
  if (!p?.token || !slot || !list) return;
  let b;
  try {
    const r = await fetch(`/api/leaderboard?me=${encodeURIComponent(p.token)}`, { cache: "no-store" });
    b = await r.json();
    if (!r.ok || !b.enabled) return;
  } catch {
    return;
  }
  if (b.found === false) {
    localStorage.removeItem(PKEY);
    return;
  }
  const me = b.me;
  if (!me) return;
  if (!me.rank) {
    slot.innerHTML = `<strong class="ini">${esc(me.initials)}</strong>: ${esc(neededText(me.answered))}. <a href="/">Play a round</a>`;
    return;
  }
  slot.innerHTML = `You (<strong class="ini">${esc(me.initials)}</strong>) are <strong>#${me.rank}</strong> of ${me.total.toLocaleString("en-US")}, catching <strong>${pct(me)}</strong> (${me.caught} of ${me.answered}). <a href="/">Play another round</a>`;
  const inTop = b.rows.some((r) => r.me);
  list.innerHTML =
    rowsHtml(b.rows) +
    (inTop ? "" : `<li class="lb-gap" aria-hidden="true">…</li>${rowHtml({ rank: me.rank, name: me.initials, caught: me.caught, answered: me.answered, me: true })}`);
}

main();
