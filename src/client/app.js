// Taste: the game. Intro → (read → pick → reveal) × 5 → score card.
// Progress lives in localStorage only. The count endpoint is optional: any failure hides percentages.
import { MIN_ANSWERS_FOR_PCT, PODCAST_NAME, PODCAST_URL, modelName } from "../lib/config.js";
import { drawRound, shuffle, togglePick, isCaught, scoreRound, scoreLine, shareText, tally, descriptor } from "../lib/game.js";
import { parseClip, formatTime } from "../lib/clip.js";

const KEY = "taste:v1";
const app = document.getElementById("app");
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const credit = `<p class="credit"><a href="${PODCAST_URL}" class="credit-link">From ${esc(PODCAST_NAME)}</a></p>`;

let game;
let byId;
let models;
let counts = null; // { [docId]: { answered, caught } } only when the live count is on and answering
let state = load();

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.seen) && Array.isArray(s.history)) return { posted: [], rounds: 0, round: null, ...s };
  } catch {}
  return { seen: [], history: [], rounds: 0, posted: [], round: null };
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {}
}

async function fetchCounts() {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3000);
    const r = await fetch("/api/counts", { signal: ctl.signal });
    clearTimeout(timer);
    if (!r.ok) return;
    const body = await r.json();
    if (body && body.enabled === true && body.docs) counts = body.docs;
  } catch {}
}

function postAnswer(doc, caught) {
  if (state.posted.includes(doc.id)) return;
  state.posted.push(doc.id);
  save();
  fetch("/api/answer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ doc: doc.id, caught }),
    keepalive: true,
  }).catch(() => {});
}

// ---------- flow ----------
function startRound() {
  const ids = drawRound({
    docIds: game.docs.map((d) => d.id),
    seen: state.seen,
    firstDoc: game.first_doc,
    firstRound: state.rounds === 0 && state.history.length === 0,
  });
  const order = {};
  for (const id of ids) order[id] = shuffle(byId.get(id).options.map((o) => o.id));
  state.round = { ids, idx: 0, step: "read", picks: {}, order };
  save();
  render();
}

function go(step) {
  state.round.step = step;
  save();
  render();
}

function lockIn() {
  const r = state.round;
  const doc = byId.get(r.ids[r.idx]);
  const picks = r.picks[doc.id] || [];
  if (picks.length !== game.pick_count) return;
  const caught = isCaught(doc, picks);
  if (!state.seen.includes(doc.id)) state.seen.push(doc.id);
  state.history.push({ id: doc.id, type_label: doc.type_label, caught });
  postAnswer(doc, caught);
  go("reveal");
}

function next() {
  const r = state.round;
  if (r.idx + 1 < r.ids.length) {
    r.idx += 1;
    go("read");
  } else {
    state.rounds += 1;
    go("done");
  }
}

// ---------- screens ----------
const pickWord = () =>
  game.pick_count === 1 ? "the 1 problem that matters most" : `the ${game.pick_count} problems that matter most`;

function progress(r, doc) {
  return `<p class="progress"><span>Document ${r.idx + 1} of ${r.ids.length}</span> <span class="muted">${esc(doc.type_label)}</span></p>`;
}

function paper(doc) {
  return `<p class="fictional">A fictional document, written for this test.</p>
<p class="context"><strong>${esc(doc.kind)}.</strong> ${esc(doc.context)}</p>
<div class="paper">${doc.body_html}</div>`;
}

function readScreen(r, doc) {
  return `${progress(r, doc)}
${paper(doc)}
<div class="actions"><button class="btn primary" id="to-pick" type="button">Pick ${esc(pickWord())}</button></div>`;
}

function pickScreen(r, doc) {
  const picks = r.picks[doc.id] || [];
  const opts = r.order[doc.id]
    .map((oid) => {
      const o = doc.options.find((x) => x.id === oid);
      const on = picks.includes(oid);
      return `<li><button type="button" class="option${on ? " on" : ""}" data-option-id="${oid}" aria-pressed="${on}"><span class="tick" aria-hidden="true"></span><span>${esc(o.text)}</span></button></li>`;
    })
    .join("");
  return `${progress(r, doc)}
<h2 class="step-title">Pick ${esc(pickWord())}</h2>
<p class="muted hint">Every option is a real problem with the document. Which matter most?</p>
<ul class="options">${opts}</ul>
<div class="actions sticky">
<span class="count" aria-live="polite">${picks.length} of ${game.pick_count} picked</span>
<button class="btn primary" id="lock" type="button"${picks.length === game.pick_count ? "" : " disabled"}>Lock in</button>
</div>
<details class="again"><summary>Read the document again</summary>${paper(doc)}</details>`;
}

const mark = (hit) => (hit ? '<span class="hit">caught it</span>' : '<span class="miss">missed it</span>');

function clipBlock(doc) {
  const c = parseClip(doc.clip_url);
  const at = c ? ` (${formatTime(c.start)})` : "";
  const player = c
    ? `<div class="player"><iframe src="${esc(c.embedUrl)}" title="Clip: ${esc(doc.guest)}" loading="lazy" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`
    : "";
  const note = doc.clip_aligned ? "" : '<p class="clip-note">The clip may start a little early or late.</p>';
  return `<div class="clip">${player}<p class="clip-line"><a class="clip-link" href="${esc(doc.clip_url)}" rel="noopener">Watch on YouTube${at}</a></p>${note}</div>`;
}

function revealScreen(r, doc) {
  const picks = r.picks[doc.id] || [];
  const caught = isCaught(doc, picks);
  const text = (id) => esc(doc.options.find((o) => o.id === id).text);
  const c = counts && counts[doc.id];
  const players =
    c && c.answered >= MIN_ANSWERS_FOR_PCT
      ? `<p class="player-pct">${Math.round((c.caught / c.answered) * 100)}% of players caught this.</p>`
      : "";
  const board = [
    `<li data-who="you"><span>You</span> ${mark(caught)}</li>`,
    ...models.map((m) => `<li data-who="${m}"><span>${esc(modelName(m))}</span> ${mark(doc.claude[m].hit)}</li>`),
  ].join("");
  const list = (title, ids) =>
    `<div class="their-picks"><h3>${esc(title)}</h3><ul>${ids
      .map((id) => `<li${id === doc.answer ? ' class="is-answer"' : ""}>${text(id)}</li>`)
      .join("")}</ul></div>`;
  const last = r.idx + 1 === r.ids.length;
  return `${progress(r, doc)}
<p class="verdict ${caught ? "yes" : "no"}">${caught ? "You caught it." : "You missed it."}</p>
<section class="point">
<h2 class="step-title">The problem a guest on the show called out</h2>
<p class="answer">${text(doc.answer)}</p>
<p class="explain">${esc(doc.explain)}</p>
</section>
<ul class="scoreboard" style="--n:${models.length + 1}">${board}</ul>
${players}
<figure class="guest-quote">
<figcaption>${esc(doc.guest)}, a guest on the show, said:</figcaption>
<blockquote><p>${esc(doc.quote)}</p></blockquote>
<p class="episode">${esc(doc.episode_title)} · ${esc(doc.episode_date)}</p>
</figure>
${clipBlock(doc)}
${credit}
<div class="picks-compare">${list("You picked", picks)}${models.map((m) => list(`${modelName(m)} picked`, doc.claude[m].picks)).join("")}</div>
<div class="actions"><button class="btn primary" id="next" type="button">${last ? "See your score" : "Next document"}</button></div>`;
}

function scoreCard(r) {
  const docs = r.ids.map((id) => byId.get(id));
  const score = scoreRound(docs, r.picks, models);
  const squares = score.perDoc.map((p) => (p.caught ? "🟩" : "🟥")).join("");
  const missed = docs.filter((d, i) => !score.perDoc[i].caught);
  const watch = missed.length
    ? `<h3>Watch these</h3><ul class="watch">${missed
        .map((d) => {
          const c = parseClip(d.clip_url);
          const at = c ? ` (${formatTime(c.start)})` : "";
          return `<li><p class="answer">${esc(d.options.find((o) => o.id === d.answer).text)}</p><p class="muted">${esc(d.guest)}, a guest on the show. <a class="clip-link" href="${esc(d.clip_url)}" rel="noopener">Watch${at}</a></p></li>`;
        })
        .join("")}</ul>${credit}`
    : "";
  const rows = tally(state.history)
    .map((t) => `<li><span>${esc(t.type_label)}</span> <span>${t.caught} of ${t.answered}</span></li>`)
    .join("");
  return `<section class="score-card">
<h2 class="step-title">${esc(descriptor(score.total, game.tagline))}</h2>
<p class="squares">${squares}</p>
<p class="score-line">${esc(scoreLine(score, "You"))}</p>
<div class="share">
<button class="btn primary" id="copy" type="button">Copy your score</button>
<span class="copied" aria-live="polite"></span>
<pre id="share-text">${esc(shareText(score, game.tagline))}</pre>
</div>
${watch}
<h3>By document type, all rounds</h3>
<ul class="tally">${rows}</ul>
<div class="actions"><button class="btn primary" id="again" type="button">Play another round</button>
<a class="btn" href="/how/">How we measured</a></div>
</section>`;
}

function currentDoc() {
  const r = state.round;
  return byId.get(r.ids[Math.min(r.idx, r.ids.length - 1)]);
}

function render() {
  const r = state.round;
  const doc = currentDoc();
  const screens = { read: readScreen, pick: pickScreen, reveal: revealScreen };
  app.className = `screen ${r.step}`;
  app.dataset.step = r.step;
  app.dataset.docId = r.step === "done" ? "" : doc.id;
  app.innerHTML = r.step === "done" ? scoreCard(r) : screens[r.step](r, doc);
  window.scrollTo(0, 0);
  const h = app.querySelector(".progress, h2");
  if (h) {
    h.setAttribute("tabindex", "-1");
    h.focus({ preventScroll: true });
  }
}

function renderPicks() {
  // Re-render the pick screen in place without jumping to the top.
  const y = window.scrollY;
  const r = state.round;
  app.innerHTML = pickScreen(r, currentDoc());
  window.scrollTo(0, y);
}

async function copyScore() {
  const pre = app.querySelector("#share-text");
  const note = app.querySelector(".copied");
  try {
    await navigator.clipboard.writeText(pre.textContent);
    note.textContent = "Copied. Paste it in a comment.";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(pre);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    note.textContent = "Selected. Copy it with your keyboard.";
  }
}

app.addEventListener("click", (e) => {
  const t = e.target.closest("button");
  if (!t || !state.round || !game) return;
  const r = state.round;
  if (t.id === "to-pick") go("pick");
  else if (t.dataset.optionId) {
    const doc = currentDoc();
    r.picks[doc.id] = togglePick(r.picks[doc.id] || [], t.dataset.optionId, game.pick_count);
    save();
    renderPicks();
    app.querySelector(`[data-option-id="${t.dataset.optionId}"]`)?.focus({ preventScroll: true });
  } else if (t.id === "lock") lockIn();
  else if (t.id === "next") next();
  else if (t.id === "again") startRound();
  else if (t.id === "copy") copyScore();
});

async function boot() {
  const [res] = await Promise.all([fetch("/data/game.json"), fetchCounts()]);
  game = await res.json();
  byId = new Map(game.docs.map((d) => [d.id, d]));
  models = Object.keys(game.models);
  // A saved round that refers to docs no longer in the data is dropped.
  if (state.round && !state.round.ids.every((id) => byId.has(id))) state.round = null;
  if (state.round && state.round.step !== "done") {
    render();
    return;
  }
  const start = document.getElementById("start");
  if (state.rounds > 0) start.textContent = "Play another round";
  start.disabled = false;
  start.addEventListener("click", startRound);
}

boot();
