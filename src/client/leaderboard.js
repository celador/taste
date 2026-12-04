// /leaderboard/: the Worker renders the board. This only marks the player's own row and fills in
// their rank (also when they sit outside the top 100). Without a token, or with the API down, the
// page stays as rendered.
import { pct, neededText } from "../lib/board.js";
import { rowHtml, esc } from "../lib/board-html.js";

const PKEY = "taste:player";

async function main() {
  let p = null;
  try {
    p = JSON.parse(localStorage.getItem(PKEY));
  } catch {}
  const slot = document.getElementById("lb-you");
  if (!p?.token || !slot) return;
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
    slot.innerHTML = `<strong>${esc(me.name)}</strong>: ${esc(neededText(me.answered))}. <a href="/">Play a round</a>`;
    return;
  }
  slot.innerHTML = `You (<strong>${esc(me.name)}</strong>) are <strong>#${me.rank}</strong> of ${me.total.toLocaleString("en-US")}, catching <strong>${pct(me)}</strong> (${me.caught} of ${me.answered}). <a href="/">Play another round</a>`;
  const list = document.querySelector(".lb-rows");
  if (!list) return;
  const fresh = rowHtml({ ...me, me: true });
  const row = [...list.querySelectorAll(".lb-row[data-name]")].find((li) => li.dataset.name === me.name);
  if (row) row.outerHTML = fresh;
  else list.insertAdjacentHTML("beforeend", `<li class="lb-gap" aria-hidden="true">…</li>${fresh}`);
}

main();
