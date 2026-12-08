// The Taste Game: the game. Intro → (read → pick → reveal) × 5 → score card.
// At 1000 px and wider the document and the options share the pick screen; the read step is phones only.
// Progress lives in localStorage. The count endpoint is optional: any failure hides percentages.
// The leaderboard is optional too: a player who joins gets a random token (localStorage) and their
// answers go to the server, which scores them itself. Any API failure leaves the game as it was.
// The daily ("Daily #N", /daily/) is a round on the day's 5 documents from data/daily.json (UTC days);
// state.daily keeps one record per UTC date, so it plays once per day on this device.
// A challenge link (/c/<code>) carries a round's 5 documents, the challenger's result on each and their
// initials; the friend plays the same 5 in order and the score card compares the two.
import { MIN_ANSWERS_FOR_PCT, NAME, PODCAST_NAME, PODCAST_URL, ROUND_SIZE, modelName } from "../lib/config.js";
import { drawRound, shuffle, togglePick, isCaught, scoreRound, scoreLine, shareText, tally, roundHits } from "../lib/game.js";
import { MIN_DOCS, INITIALS_LEN, cleanInitials, newToken, neededText, rankLine, pct } from "../lib/board.js";
import { revealHeadline, missedLabel, mapRows, viewStep, docRows } from "../lib/reveal.js";
import { parseClip, formatTime } from "../lib/clip.js";
import { dayNumber, dayDate, dailyIds, doneText, nextText, dailyShareText, dailyRecord } from "../lib/daily.js";
import { encodeChallenge, decodeChallenge, challengeUrl, challengeCaught, challengeShareText, verdict } from "../lib/challenge.js";

const KEY = "taste:v1";
const PKEY = "taste:player"; // { token, initials } once the player has joined the leaderboard
const app = document.getElementById("app");
const INTRO = app.innerHTML; // the intro as served, for Start over
const WANT_DAILY = /^\/daily\/?$/.test(location.pathname); // https://taste.elier.ai/daily/ opens today's daily
if (WANT_DAILY) history.replaceState(null, "", "/");
const CH_CODE = /^\/c\/([0-9A-Za-z]+)\/?$/.exec(location.pathname)?.[1] || null;
// The challenge from the link, until the player starts a round. The Worker already put the challenge
// line in the page for a valid code, so it can show before the data arrives; the code is checked
// against the real document ids once the data is in, and a bad one drops back to the normal intro.
let challenge = CH_CODE && app.querySelector(".intro-note.ch-line") ? decodeChallenge(CH_CODE, { has: () => true }) : null;
const NOTE = `<strong>Daily:</strong> the same ${ROUND_SIZE} documents for everyone, new at midnight UTC.`;
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const creditLink = `<a href="${PODCAST_URL}" class="credit-link">From ${esc(PODCAST_NAME)}</a>`;
const WIDE = window.matchMedia("(min-width: 1000px)");
const SHORT = { you: "You", sonnet: "Sonnet", opus: "Opus" };
const short = (k) => SHORT[k] || modelName(k).replace(/^Claude /, "");

let game;
let byId;
let models;
let counts = null; // { [docId]: { answered, caught } } only when the live count is on and answering
let state = load();
let player = loadPlayer();
let lb = null; // the last leaderboard read: { ok: false } or { ok: true, board }
let boardReady = null; // the read started when the last answer of a round went in
let joinOpen = false; // the score card's initials form, for players who already joined (change initials)

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.seen) && Array.isArray(s.history)) {
      const out = { posted: [], rounds: 0, round: null, ...s };
      if (!out.daily || typeof out.daily !== "object" || Array.isArray(out.daily)) out.daily = {};
      return out;
    }
  } catch {}
  return freshState();
}
function freshState() {
  return { seen: [], history: [], rounds: 0, posted: [], round: null, daily: {} };
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {}
}
function loadPlayer() {
  try {
    const p = JSON.parse(localStorage.getItem(PKEY));
    if (p && typeof p.token === "string" && typeof p.initials === "string") return p;
  } catch {}
  return null;
}
function savePlayer(p) {
  player = p;
  try {
    if (p) localStorage.setItem(PKEY, JSON.stringify(p));
    else localStorage.removeItem(PKEY);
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

// Sends the picks (the server works out whether they caught the point). With a token, the answer
// also goes on the player's leaderboard record.
async function postAnswer(doc, picks) {
  if (state.posted.includes(doc.id)) return;
  state.posted.push(doc.id);
  save();
  try {
    const r = await fetch("/api/answer", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(player ? { doc: doc.id, picks, token: player.token } : { doc: doc.id, picks }),
      keepalive: true,
    });
    if (r.status === 200) {
      const b = await r.json();
      if (b.reason === "unknown_player") savePlayer(null);
    }
  } catch {}
}

const timeout = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function fetchBoard() {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    const q = player ? `?me=${encodeURIComponent(player.token)}` : "";
    const r = await fetch(`/api/leaderboard${q}`, { signal: ctl.signal, cache: "no-store" });
    clearTimeout(timer);
    const b = await r.json();
    if (!r.ok || !b || b.enabled !== true) return (lb = { ok: false });
    if (player && b.found === false) savePlayer(null); // removed from the board: play on as a guest
    return (lb = { ok: true, board: b });
  } catch {
    return (lb = { ok: false });
  }
}

// ---------- flow ----------
// A random round (unseen documents; a new player's first round opens on game.first_doc), or a round on
// given ids: the daily. Every kind plays the same way and posts its answers the same way.
function startRound({ ids = null, mode = "random", extra = {} } = {}) {
  ids =
    ids ||
    drawRound({
      docIds: game.docs.map((d) => d.id),
      seen: state.seen,
      firstDoc: game.first_doc,
      firstRound: state.rounds === 0 && state.history.length === 0,
    });
  const order = {};
  for (const id of ids) order[id] = shuffle(byId.get(id).options.map((o) => o.id));
  state.round = { ids, idx: 0, step: "read", picks: {}, order, mode, ...extra };
  save();
  render();
}

// ---------- the daily ----------
const hasDaily = () => Boolean(game?.daily?.order?.length);
const todayRecord = (now = Date.now()) => state.daily[dayDate(dayNumber(now))] || null;

// Today's 5, in the order everyone gets them. The first-document rule doesn't apply here.
function startDaily() {
  const n = dayNumber();
  if (!hasDaily() || todayRecord()) {
    showIntro();
    return;
  }
  startRound({ ids: dailyIds(game.daily.order, n), mode: "daily", extra: { day: n, date: dayDate(n) } });
}

// The daily's slot: its button, or "Daily #N done: 3 of 5. Next daily in 5h 12m".
// where: "intro" (the primary button) or "card" (a text link on the score card).
let shownDay = 0;
function dailySlot(where) {
  const n = dayNumber();
  shownDay = n;
  const rec = todayRecord();
  if (rec) {
    return `<span class="daily-done"><span class="dd-a">${esc(doneText(n, rec))}</span> <span class="dd-b">${esc(nextText())}</span></span>`;
  }
  const cls = where === "intro" ? "btn primary" : "link-btn";
  return `<button class="${cls}" id="daily" type="button"${where === "intro" && !game ? " disabled" : ""}>Play today's 5 (Daily #<span class="dn">${n}</span>)</button>`;
}

// The intro's two choices: the daily (primary) and a random round. Once today's daily is done, its
// line takes the button's place and Random round becomes the primary button. Runs before the game
// data arrives too (it needs only the date and this device's record), so nothing moves later.
function decorateIntro() {
  const slot = app.querySelector(".daily-slot");
  const start = document.getElementById("start");
  if (!start) return;
  if (challenge) {
    // "JAN caught 3 of 5. Can you beat them?" in the note's place, and the challenge as the primary.
    const note = app.querySelector(".intro-note");
    if (note) {
      note.classList.add("ch-line");
      note.innerHTML = challengeLineHtml(challenge);
    }
    if (slot) {
      slot.innerHTML = `<button class="btn primary" id="accept" type="button"${game ? "" : " disabled"}>Take the challenge</button>`;
      slot.hidden = false;
    }
    start.className = "btn ghost";
    start.disabled = !game;
    return;
  }
  const note = app.querySelector(".intro-note.ch-line");
  if (note) {
    note.classList.remove("ch-line");
    note.innerHTML = NOTE;
  }
  const on = !game || hasDaily();
  if (slot) {
    slot.innerHTML = on ? dailySlot("intro") : "";
    slot.hidden = !on;
  }
  const primary = Boolean(slot?.querySelector(".btn.primary"));
  start.className = `btn ${primary ? "ghost" : "primary"}`;
  start.disabled = !game;
}

const challengeLineHtml = (ch) =>
  `${ch.initials ? `<strong class="ini">${esc(ch.initials)}</strong>` : "A friend"} caught ${challengeCaught(ch)} of ${ch.ids.length}. Can you beat them?`;

// Take the challenge: the same 5 documents in the same order. Progress, the seen list and the
// leaderboard work as in any round.
function acceptChallenge() {
  const ch = challenge;
  if (!ch) return;
  leaveChallengeLink();
  startRound({ ids: ch.ids, mode: "challenge", extra: { ch: { code: ch.code, caught: ch.caught, initials: ch.initials } } });
}
function leaveChallengeLink() {
  challenge = null;
  if (location.pathname !== "/") history.replaceState(null, "", "/");
}

// Challenge a friend from the score card: a link with these 5 documents, this player's result on each
// and their initials (only if they joined the leaderboard). A phone gets the share sheet; otherwise
// the link is copied.
async function challengeFriend(btn) {
  const r = state.round;
  const score = scoreRound(r.ids.map((id) => byId.get(id)), r.picks, models);
  const code = encodeChallenge({ ids: r.ids, caught: score.perDoc.map((p) => p.caught), initials: player?.initials || null });
  if (!code) return;
  const url = challengeUrl(code);
  btn.dataset.link = url;
  const note = app.querySelector(".ch-note");
  if (window.matchMedia("(pointer: coarse)").matches && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: NAME, text: challengeShareText(score.player, score.total), url });
      return;
    } catch (e) {
      if (e?.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    note.textContent = "Link copied";
  } catch {
    note.innerHTML = `Copy this link: <span class="ch-url">${esc(url)}</span>`;
    const range = document.createRange();
    range.selectNodeContents(note.querySelector(".ch-url"));
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

// The countdown and the day boundary: keep the line current; at UTC midnight the button comes back.
function tickDaily() {
  if (dayNumber() !== shownDay) {
    if (!app.dataset.step) decorateIntro();
    else if (app.dataset.step === "done") for (const s of app.querySelectorAll(".daily-slot")) s.innerHTML = dailySlot("card");
    return;
  }
  for (const el of app.querySelectorAll(".dd-b")) el.textContent = nextText();
}
setInterval(tickDaily, 15_000);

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
  // The picks are kept so the server can re-score this answer if the player joins the leaderboard later.
  state.history.push({ id: doc.id, type_label: doc.type_label, caught, picks: [...picks], at: Date.now() });
  const sent = postAnswer(doc, picks);
  if (r.idx + 1 === r.ids.length) boardReady = sent.then(fetchBoard);
  go("reveal");
}

async function next() {
  const r = state.round;
  if (r.idx + 1 < r.ids.length) {
    r.idx += 1;
    go("read");
  } else {
    // The score card shows the leaderboard line, so wait briefly for it rather than move the page later.
    const btn = app.querySelector("#next");
    if (btn) btn.disabled = true;
    const got = await Promise.race([boardReady || fetchBoard(), timeout(2500).then(() => null)]);
    lb = got || { ok: false };
    boardReady = null;
    state.rounds += 1;
    if (r.mode === "daily" && r.date) {
      const docs = r.ids.map((id) => byId.get(id));
      state.daily[r.date] = dailyRecord(r.day, scoreRound(docs, r.picks, models));
    }
    joinOpen = false;
    go("done");
  }
}

// Start over: this device's progress goes (rounds, history, seen, posted, the daily record), back to the intro, so
// the next round opens on the fixed first document as for a new player. The leaderboard identity
// (PKEY) stays; the server keeps each player's first answer per document, so a board score can't change.
const RESTART_ASK =
  "Start over? This clears your rounds and progress on this device. Your leaderboard score stays as it is.";
function startOver() {
  if (!window.confirm(RESTART_ASK)) return;
  try {
    localStorage.removeItem(KEY);
  } catch {}
  state = freshState();
  leaveChallengeLink();
  lb = null;
  boardReady = null;
  joinOpen = false;
  showIntro();
}

function showIntro() {
  if (app.dataset.step) {
    app.className = "screen intro";
    delete app.dataset.step;
    delete app.dataset.docId;
    app.innerHTML = INTRO;
    window.scrollTo(0, 0);
    const h = app.querySelector("h1");
    if (h) {
      h.setAttribute("tabindex", "-1");
      h.focus({ preventScroll: true });
    }
  }
  decorateIntro();
}

// Documents this browser answered with picks it kept: what a join would send for re-scoring.
const localAnswers = () => {
  const seen = new Set();
  return state.history.filter((h) => Array.isArray(h.picks) && !seen.has(h.id) && seen.add(h.id));
};

// ---------- screens ----------
const pickWord = () =>
  game.pick_count === 1 ? "the 1 problem that matters most" : `the ${game.pick_count} problems that matter most`;
const pickHead = () =>
  game.pick_count === 1
    ? "Pick the 1 problem that <mark>matters most</mark>"
    : `Pick the ${game.pick_count} problems that <mark>matter most</mark>`;
const dot = '<i aria-hidden="true">·</i>';

function meta(r, doc) {
  return `<p class="meta progress"><span>${esc(doc.type_label)}</span>${dot}<span class="fictional">Fictional, written for this test</span></p>`;
}

// The live scoreboard on the read, pick and reveal screens. On a reveal it shows the score before
// this document and counts up to the new one (animateScore).
function scoreboard(r, step) {
  const docs = r.ids.map((id) => byId.get(id));
  const before = roundHits(docs, r.picks, models, r.idx);
  const after = step === "reveal" ? roundHits(docs, r.picks, models, r.idx + 1) : before;
  const who = ["you", ...models];
  const sr = `Document ${r.idx + 1} of ${r.ids.length}. Guest points caught this round: ${who
    .map((k) => `${k === "you" ? "you" : modelName(k)} ${after[k]}`)
    .join(", ")}.`;
  const cells = who
    .map(
      (k) =>
        `<span class="sb-who" data-who="${k}"><span class="sb-name">${esc(short(k))}</span><b class="sb-v" data-from="${before[k]}" data-to="${after[k]}">${before[k]}</b></span>`,
    )
    .join(`<i class="sb-dot" aria-hidden="true">·</i>`);
  return `<div class="scoreboard" data-doc="${r.idx + 1}"><p class="sr-only">${esc(sr)}</p><span class="sb-doc" aria-hidden="true">Doc <b>${r.idx + 1}</b> of ${r.ids.length}</span><span class="sb-score" aria-hidden="true">${cells}</span></div>`;
}

const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)");
function animateScore() {
  for (const v of app.querySelectorAll(".sb-v")) {
    const from = +v.dataset.from;
    const to = +v.dataset.to;
    if (to === from) continue;
    if (REDUCED.matches) {
      v.textContent = String(to);
      continue;
    }
    // Count up one step at a time, each step a short pop; the box keeps its size (tabular digits).
    let n = from;
    const tick = () => {
      n += 1;
      v.textContent = String(n);
      v.classList.remove("up");
      void v.offsetWidth;
      v.classList.add("up");
      if (n < to) setTimeout(tick, 220);
    };
    setTimeout(tick, 350);
  }
}

function docCard(doc) {
  return `<div class="card doc"><p class="context"><strong>${esc(doc.kind)}.</strong> ${esc(doc.context)}</p><div class="paper">${doc.body_html}</div></div>`;
}

function readScreen(r, doc) {
  return `${scoreboard(r, "read")}
<h1 class="step-title">Read the <mark>document</mark></h1>
${meta(r, doc)}
${docCard(doc)}
<div class="act sticky"><button class="btn primary" id="to-pick" type="button">Pick ${esc(pickWord())}</button></div>`;
}

function optionList(r, doc) {
  const picks = r.picks[doc.id] || [];
  return r.order[doc.id]
    .map((oid, i) => {
      const o = doc.options.find((x) => x.id === oid);
      const on = picks.includes(oid);
      return `<li><button type="button" class="card option${on ? " on" : ""}" data-option-id="${oid}" aria-pressed="${on}"><span class="num" aria-hidden="true">${i + 1}</span><b><span>${esc(o.text)}</span></b></button></li>`;
    })
    .join("");
}

function pickSide(r, doc, wide) {
  const picks = r.picks[doc.id] || [];
  const hint = "Every option is a real problem with the document.";
  const count = `<span class="count" aria-live="polite">${picks.length} of ${game.pick_count} picked</span>`;
  const lock = `<button class="btn primary" id="lock" type="button"${picks.length === game.pick_count ? "" : " disabled"}>Lock in</button>`;
  return wide
    ? `<ul class="options">${optionList(r, doc)}</ul>
<div class="act sticky"><p class="act-text">${count}. <span class="hint">${hint}</span></p>${lock}</div>`
    : `<p class="again"><button type="button" class="link-btn" id="to-read">Read the document again</button></p>
<p class="hint">${hint}</p>
<ul class="options">${optionList(r, doc)}</ul>
<div class="act sticky">${count}${lock}</div>`;
}

function pickScreen(r, doc, wide) {
  return `${scoreboard(r, "pick")}
<h1 class="step-title">${pickHead()}</h1>
${meta(r, doc)}
<div class="${wide ? "cols" : "stack"}">
${wide ? docCard(doc) : ""}
<div class="pick-side">${pickSide(r, doc, wide)}</div>
</div>`;
}

const pill = (hit) =>
  hit ? '<small class="pill h"><span aria-hidden="true">✓ </span>caught it</small>' : '<small class="pill m">missed it</small>';

function clipBy(doc) {
  const c = parseClip(doc.clip_url);
  const at = c ? ` from ${formatTime(c.start)}` : "";
  const thumb = c
    ? `<a class="th" href="${esc(doc.clip_url)}" rel="noopener" data-embed="${esc(c.embedUrl)}" aria-label="Play the clip: ${esc(doc.guest)}"><img src="https://i.ytimg.com/vi/${esc(c.id)}/hqdefault.jpg" alt="" loading="lazy" decoding="async" onerror="this.remove()"></a>`
    : "";
  const note = doc.clip_aligned ? "" : '<small class="clip-note">The clip may start a little early or late.</small>';
  return `<div class="by${c ? "" : " no-thumb"}">${thumb}<div><small>${esc(doc.episode_title)}. ${esc(doc.episode_date)}</small><p class="clip-line"><a class="clip-link" href="${esc(doc.clip_url)}" rel="noopener">Watch${at}</a></p>${note}</div></div>`;
}

function revealScreen(r, doc) {
  const picks = r.picks[doc.id] || [];
  const m = mapRows({ doc, order: r.order[doc.id], picks, models });
  const head = revealHeadline(m.hits, models);
  const label = missedLabel(m.hits, models);
  const ans = m.rows.find((x) => x.answer);
  const c = counts && counts[doc.id];
  const players =
    c && c.answered >= MIN_ANSWERS_FOR_PCT
      ? `<p class="player-pct">${Math.round((c.caught / c.answered) * 100)}% of players caught this.</p>`
      : "";
  const who = ["you", ...models];
  const whos = who
    .map((k) => `<li class="who" data-who="${k}"><span class="wn">${esc(short(k))}</span><span class="sr-only">${k === "you" ? "" : `, ${esc(modelName(k))}`}: </span>${pill(m.hits[k])}</li>`)
    .join("");
  const ops = m.rows
    .map(
      (x) => `<li class="op${x.pickedBy.length ? " lit" : ""}${x.answer ? " ans" : ""}" data-option-id="${x.id}" data-p="${x.pickedBy.join(" ")}"><span class="nd" aria-hidden="true"></span><span class="t"><span class="sr-only">${x.n}. </span><span class="tx">${esc(x.text)}</span><span class="sr-only"> ${esc(x.sr)}</span></span></li>`,
    )
    .join("");
  const last = r.idx + 1 === r.ids.length;
  return `${scoreboard(r, "reveal")}
<h1 class="step-title verdict ${m.hits.you ? "yes" : "no"}"><span class="lead">${esc(head.lead)}</span> <mark>${esc(head.mark)}</mark></h1>
${meta(r, doc)}
<div class="rcols">
<section class="card win" aria-labelledby="wpw">
<div class="wb"><h2 id="wpw">Who picked what</h2><span class="wb-note">Same document, same ${doc.options.length} options. A thick line caught the guest's point.</span></div>
${players}
<div class="net"><svg class="lines" aria-hidden="true" focusable="false"></svg>
<ul class="whos">${whos}</ul>
<ol class="ops">${ops}</ol>
</div>
</section>
<div class="rside">
<section class="card pt point">
<div class="missed${label.all ? " all" : ""}"><span class="num" aria-hidden="true">${ans.n}</span><div><h2 class="mh">${esc(label.text)}</h2><p class="answer">${esc(ans.text)}</p><p class="explain">${esc(doc.explain)}</p></div></div>
<figure class="say guest-quote">
<figcaption>${esc(doc.guest)}, a guest on the show, said:</figcaption>
<blockquote><p>${esc(doc.quote)}</p></blockquote>
${clipBy(doc)}
</figure>
</section>
<div class="act"><p class="act-text">${r.idx + 1} of ${r.ids.length} done. <span class="credit">${creditLink}.</span></p><button class="btn primary" id="next" type="button">${last ? "See your score" : "Next document"}</button></div>
</div>
</div>`;
}

function scoreCard(r) {
  const docs = r.ids.map((id) => byId.get(id));
  const score = scoreRound(docs, r.picks, models);
  const missed = docs.filter((d, i) => !score.perDoc[i].caught);
  const watch = missed.length
    ? `<section class="card sec watch-card"><h2>Watch these</h2><ul class="watch">${missed
        .map((d) => {
          const c = parseClip(d.clip_url);
          const at = c ? ` from ${formatTime(c.start)}` : "";
          return `<li><p class="answer">${esc(d.options.find((o) => o.id === d.answer).text)}</p><p class="muted">${esc(d.guest)}, a guest on the show. <a class="clip-link" href="${esc(d.clip_url)}" rel="noopener">Watch${at}</a></p></li>`;
        })
        .join("")}</ul><p class="credit">${creditLink}</p></section>`
    : "";
  const rows = docRows(docs, r.picks, models)
    .map(
      (row, i) => `<li class="doc-row"><span class="num" aria-hidden="true">${i + 1}</span><span class="dt">${esc(row.type_label)}</span><span class="pills">${["you", ...models]
        .map((k) => `<span class="pp" data-who="${k}"><span class="wn">${esc(short(k))}</span> ${pill(row.hits[k])}</span>`)
        .join("")}</span></li>`,
    )
    .join("");
  const tallyRows = tally(state.history)
    .map((t) => `<li><span>${esc(t.type_label)}</span> <span>${t.caught} of ${t.answered}</span></li>`)
    .join("");
  const line = scoreLine(score, "You");
  const cut = line.indexOf(".") + 1;
  const me = lb?.ok && player ? lb.board.me : null;
  const extra = me?.rank ? [rankLine(me)] : [];
  const daily = r.mode === "daily";
  const ch = r.mode === "challenge" && r.ch?.caught?.length === docs.length ? r.ch : null;
  const share = daily ? dailyShareText(score, r.day) : shareText(score, game.tagline, undefined, extra);
  const label = daily ? `Daily #${r.day}` : ch ? `Challenge from ${ch.initials || "a friend"}` : "Round done";
  const canChallenge = Boolean(encodeChallenge({ ids: r.ids, caught: score.perDoc.map((p) => p.caught) }));
  return `<section class="score-card">
<h1 class="step-title score-line">${esc(line.slice(0, cut))} <mark>${esc(line.slice(cut).trim())}</mark></h1>
<p class="meta"><span>${esc(label)}</span>${dot}<span>The guest's point, document by document</span></p>
<div class="score-grid">
${ch ? headToHead(score, ch) : ""}
${boardSection()}
<section class="card sec rows-card" aria-label="Document by document"><ol class="doc-rows">${rows}</ol></section>
<section class="card sec share">
<h2>Your score, ready to paste</h2>
<pre id="share-text">${esc(share)}</pre>
<div class="share-act"><button class="btn primary" id="copy" type="button">Copy your score</button><span class="copied" aria-live="polite"></span></div>
</section>
${watch}
<section class="card sec"><h2>By document type, all rounds</h2>
<ul class="tally">${tallyRows}</ul></section>
</div>
<div class="next-acts">
${canChallenge ? `<div class="ch-act"><button class="btn ghost" id="challenge" type="button">Challenge a friend</button><span class="ch-note" aria-live="polite"></span></div>` : ""}
<div class="more"><button class="link-btn" id="again" type="button">Play another round</button>${hasDaily() ? `<span class="daily-slot">${dailySlot("card")}</span>` : ""}</div>
<p class="start-over"><button class="link-btn" id="restart" type="button">Start over</button></p>
</div>
</section>`;
}

// A challenge's score card: You, the challenger, Claude Sonnet and Claude Opus, one square per
// document, and the verdict.
function headToHead(score, ch) {
  const them = ch.caught.filter(Boolean).length;
  const name = ch.initials || "Friend";
  const rows = [
    { k: "you", name: "You", bits: score.perDoc.map((p) => p.caught) },
    { k: "friend", name, bits: ch.caught, ini: Boolean(ch.initials) },
    ...models.map((m) => ({ k: m, name: short(m), full: modelName(m), bits: score.perDoc.map((p) => byId.get(p.id).claude[m]?.hit === true) })),
  ]
    .map((x) => {
      const n = x.bits.filter(Boolean).length;
      const sq = x.bits.map((b) => `<i class="${b ? "h" : "m"}"></i>`).join("");
      return `<li class="h2h-row" data-who="${x.k}"><span class="wn${x.ini ? " ini" : ""}">${esc(x.name)}</span><span class="sq" aria-hidden="true">${sq}</span><span class="h2h-n">${n} of ${x.bits.length}</span><span class="sr-only">: ${x.bits.map((b, i) => `document ${i + 1} ${b ? "caught" : "missed"}`).join(", ")}</span></li>`;
    })
    .join("");
  return `<section class="card sec h2h" aria-labelledby="h2h-h"><h2 id="h2h-h" class="h2h-verdict"><mark>${esc(verdict(score.player, them, ch.initials))}</mark></h2><ul class="h2h-rows">${rows}</ul></section>`;
}

// The score card's leaderboard line: rank and catch rate, documents still needed, or the join form.
function boardSection() {
  const link = `<a class="lb-link" href="/leaderboard/">See the leaderboard</a>`;
  const wrap = (inner, cls = "") =>
    `<section class="card sec lb-sc${cls}" aria-labelledby="lb-h"><div class="lb-sc-main"><h2 id="lb-h">Leaderboard</h2>${inner}</div>${link}</section>`;
  if (!lb?.ok) return wrap(`<p class="lb-sc-line">Leaderboard unavailable.</p>`, " down");
  const b = lb.board;
  const bench = b.rows.find((x) => x.claude === b.bench);
  const benchTxt = bench ? ` ${esc(bench.name)}: ${pct(bench)}.` : "";
  const me = player ? b.me : null;
  if (me && !joinOpen) {
    const as = `<p class="lb-as">Playing as <strong class="ini">${esc(me.initials)}</strong>. <button type="button" class="link-btn" id="rename">Change initials</button></p>`;
    if (me.rank) {
      return wrap(
        `<p class="lb-sc-line"><span class="lb-big">#${me.rank}</span> of ${me.total.toLocaleString("en-US")} ${me.total === 1 ? "player" : "players"}, catching <strong>${pct(me)}</strong> (${me.caught} of ${me.answered}).${benchTxt}</p>${as}`,
        " ranked",
      );
    }
    return wrap(`<p class="lb-sc-line"><strong>${esc(neededText(me.answered))}.</strong>${benchTxt}</p>${as}`);
  }
  const n = localAnswers().length;
  const lead = me
    ? `New initials for your score.`
    : n >= MIN_DOCS
      ? `Your ${n} documents count as soon as you join.${benchTxt}`
      : n
        ? `${esc(neededText(n))}. Join now and the ${n} you played count.${benchTxt}`
        : `${esc(neededText(n))}.${benchTxt}`;
  const have = me ? me.initials.split("") : [];
  // Arcade entry: three letter slots. Type (each letter moves to the next slot) or tap ▲ ▼.
  const slots = Array.from({ length: INITIALS_LEN }, (_, i) => {
    const n1 = i + 1;
    return `<div class="ini-slot"><button type="button" class="ini-step" data-slot="${i}" data-dir="1" aria-label="Letter ${n1}: next letter">▲</button><input class="ini-in" id="ini-${i}" data-slot="${i}" type="text" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="${i === INITIALS_LEN - 1 ? "done" : "next"}" aria-label="Letter ${n1} of ${INITIALS_LEN}" value="${esc(have[i] || "")}"><button type="button" class="ini-step" data-slot="${i}" data-dir="-1" aria-label="Letter ${n1}: previous letter">▼</button></div>`;
  }).join("");
  return wrap(
    `<p class="lb-sc-line">${lead}</p>
<form class="join" id="join-form" novalidate><p class="join-label" id="ini-label">${me ? "Your initials" : "Enter your initials"}</p><div class="join-row"><div class="ini-slots" role="group" aria-labelledby="ini-label">${slots}</div><button class="btn primary" type="submit" id="join">${me ? "Save" : "Join"}</button></div><p class="join-err" role="alert"></p></form>`,
    " joining",
  );
}

// ---------- the initials slots ----------
const A = 65;
const slotInputs = () => [...app.querySelectorAll(".ini-in")];
function stepLetter(i, dir) {
  const input = slotInputs()[i];
  if (!input) return;
  const cur = input.value ? input.value.charCodeAt(0) - A : dir > 0 ? -1 : 26;
  input.value = String.fromCharCode(A + ((cur + dir + 26) % 26));
}
function typeInto(i, text) {
  const letters = String(text).toUpperCase().replace(/[^A-Z]/g, "");
  const ins = slotInputs();
  if (!letters) {
    ins[i].value = "";
    return;
  }
  let k = i;
  for (const ch of letters) {
    if (k >= ins.length) break;
    ins[k].value = ch;
    k += 1;
  }
  (ins[Math.min(k, ins.length - 1)] || ins[i]).focus();
  if (k >= ins.length) app.querySelector("#join")?.focus();
}
app.addEventListener("input", (e) => {
  const t = e.target;
  if (!t.classList?.contains("ini-in")) return;
  const i = +t.dataset.slot;
  // Keep only the letter just typed (the slot may already hold one).
  const v = t.value.toUpperCase().replace(/[^A-Z]/g, "");
  typeInto(i, v.slice(-1) || "");
});
app.addEventListener("focusin", (e) => {
  if (e.target.classList?.contains("ini-in")) e.target.select();
});
app.addEventListener("paste", (e) => {
  const t = e.target;
  if (!t.classList?.contains("ini-in")) return;
  e.preventDefault();
  typeInto(+t.dataset.slot, e.clipboardData?.getData("text") || "");
});
app.addEventListener("keydown", (e) => {
  const t = e.target;
  if (!t.classList?.contains("ini-in")) return;
  const i = +t.dataset.slot;
  const ins = slotInputs();
  if (e.key === "Backspace" && !t.value && i > 0) {
    e.preventDefault();
    ins[i - 1].value = "";
    ins[i - 1].focus();
  } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    e.preventDefault();
    stepLetter(i, e.key === "ArrowUp" ? 1 : -1);
  } else if (e.key === "ArrowLeft" && i > 0) ins[i - 1].focus();
  else if (e.key === "ArrowRight" && i < ins.length - 1) ins[i + 1].focus();
});

async function join(form) {
  const err = form.querySelector(".join-err");
  const btn = form.querySelector("#join");
  const typed = slotInputs().map((x) => x.value).join("");
  const c = cleanInitials(typed);
  if (!c.ok) {
    err.textContent = c.error;
    (slotInputs().find((x) => !x.value) || slotInputs()[0]).focus();
    return;
  }
  const token = player?.token || newToken();
  const history = player ? [] : localAnswers().map((h) => ({ doc: h.id, picks: h.picks }));
  btn.disabled = true;
  err.textContent = "";
  try {
    const r = await fetch("/api/player", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, initials: c.initials, history }),
    });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) {
      err.textContent = b.error || (r.status === 429 ? "Too many tries. Wait a minute." : "Leaderboard unavailable.");
      btn.disabled = false;
      return;
    }
    savePlayer({ token, initials: b.initials });
  } catch {
    err.textContent = "Leaderboard unavailable.";
    btn.disabled = false;
    return;
  }
  joinOpen = false;
  await fetchBoard();
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}

function currentDoc() {
  const r = state.round;
  return byId.get(r.ids[Math.min(r.idx, r.ids.length - 1)]);
}

function render() {
  const r = state.round;
  const doc = currentDoc();
  const wide = WIDE.matches;
  const step = viewStep(r.step, wide);
  const screens = { read: readScreen, pick: pickScreen, reveal: revealScreen };
  app.className = `screen ${step}`;
  app.dataset.step = step;
  app.dataset.docId = step === "done" ? "" : doc.id;
  app.innerHTML = step === "done" ? scoreCard(r) : screens[step](r, doc, wide);
  window.scrollTo(0, 0);
  const h = app.querySelector("h1");
  if (h) {
    h.setAttribute("tabindex", "-1");
    h.focus({ preventScroll: true });
  }
  if (step === "reveal") {
    watchMap();
    animateScore();
  }
}

function renderPicks() {
  // Re-render only the options and the bar, so the document and the scroll position stay put.
  const side = app.querySelector(".pick-side");
  side.innerHTML = pickSide(state.round, currentDoc(), WIDE.matches);
}

// ---------- the "Who picked what" lines ----------
// One SVG path per pick, from the player's name to the option's node. Each path starts with a
// straight run on the name's own row to a shared x past every label, then curves to the node, so
// no line crosses a name, a pill or an option's text.
const COLOR = { you: "var(--you)", sonnet: "var(--sonnet)", opus: "var(--opus)" };
function drawMap() {
  const net = app.querySelector(".net");
  if (!net) return;
  const svg = net.querySelector("svg.lines");
  const R = net.getBoundingClientRect();
  svg.setAttribute("width", R.width);
  svg.setAttribute("height", R.height);
  svg.setAttribute("viewBox", `0 0 ${R.width} ${R.height}`);
  const whos = [...net.querySelectorAll(".who")];
  const labelRight = Math.max(...whos.flatMap((w) => [...w.children].map((c) => c.getBoundingClientRect().right))) - R.left;
  const xs = labelRight + 8;
  let out = "";
  for (const w of whos) {
    const k = w.dataset.who;
    const name = w.querySelector(".wn").getBoundingClientRect();
    const x0 = name.right - R.left + 5;
    const y1 = name.top + name.height / 2 - R.top;
    for (const o of net.querySelectorAll(".op")) {
      if (!o.dataset.p.split(" ").includes(k)) continue;
      const b = o.querySelector(".nd").getBoundingClientRect();
      const x2 = b.left - R.left + 2;
      const y2 = b.top + b.height / 2 - R.top;
      const dx = (x2 - xs) * 0.55;
      const hit = o.classList.contains("ans");
      out += `<path data-who="${k}" data-option-id="${o.dataset.optionId}" d="M${x0.toFixed(1)},${y1.toFixed(1)} H${xs.toFixed(1)} C${(xs + dx).toFixed(1)},${y1.toFixed(1)} ${(x2 - dx).toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}" stroke="${COLOR[k] || "var(--ink)"}" stroke-width="${hit ? 5 : 2}"/>`;
    }
  }
  svg.innerHTML = out;
  net.dataset.drawn = String(Date.now());
}

let mapObserver = null;
function watchMap() {
  if (mapObserver) mapObserver.disconnect();
  const net = app.querySelector(".net");
  if (!net) return;
  drawMap();
  if ("ResizeObserver" in window) {
    mapObserver = new ResizeObserver(() => requestAnimationFrame(drawMap));
    mapObserver.observe(net);
  }
  document.fonts?.ready.then(() => requestAnimationFrame(drawMap));
}
window.addEventListener("resize", () => requestAnimationFrame(drawMap));
window.addEventListener("orientationchange", () => setTimeout(drawMap, 150));
document.fonts?.addEventListener?.("loadingdone", () => requestAnimationFrame(drawMap));

// Crossing the 1000 px line switches between the phone flow (read, then pick) and the side-by-side pick.
WIDE.addEventListener?.("change", () => {
  if (state.round && ["read", "pick"].includes(state.round.step)) {
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }
});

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

function playClip(a) {
  const frame = document.createElement("div");
  frame.className = "player";
  frame.innerHTML = `<iframe src="${esc(a.dataset.embed)}&autoplay=1" title="Clip" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  a.closest(".by").before(frame);
  a.closest(".by").classList.add("playing");
  a.remove();
}

app.addEventListener("click", (e) => {
  const th = e.target.closest("a.th[data-embed]");
  if (th) {
    e.preventDefault();
    playClip(th);
    return;
  }
  const t = e.target.closest("button");
  if (!t || !game || t.disabled) return;
  if (t.id === "start" || t.id === "again") {
    leaveChallengeLink();
    startRound();
    return;
  }
  if (t.id === "accept") {
    acceptChallenge();
    return;
  }
  if (t.id === "challenge") {
    challengeFriend(t);
    return;
  }
  if (t.id === "daily") {
    leaveChallengeLink();
    startDaily();
    return;
  }
  if (!state.round) return;
  const r = state.round;
  if (t.classList.contains("ini-step")) {
    stepLetter(+t.dataset.slot, +t.dataset.dir);
    return;
  }
  if (t.id === "to-pick") go("pick");
  else if (t.id === "to-read") go("read");
  else if (t.dataset.optionId) {
    const doc = currentDoc();
    r.picks[doc.id] = togglePick(r.picks[doc.id] || [], t.dataset.optionId, game.pick_count);
    save();
    renderPicks();
    app.querySelector(`[data-option-id="${t.dataset.optionId}"]`)?.focus({ preventScroll: true });
  } else if (t.id === "lock") lockIn();
  else if (t.id === "next") next();
  else if (t.id === "restart") startOver();
  else if (t.id === "copy") copyScore();
  else if (t.id === "rename") {
    joinOpen = true;
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    app.querySelector("#ini-0")?.focus();
  }
});

app.addEventListener("submit", (e) => {
  if (e.target.id !== "join-form") return;
  e.preventDefault();
  join(e.target);
});

async function boot() {
  const [res] = await Promise.all([fetch("/data/game.json"), fetchCounts()]);
  game = await res.json();
  byId = new Map(game.docs.map((d) => [d.id, d]));
  models = Object.keys(game.models);
  // A saved round that refers to docs no longer in the data is dropped.
  if (state.round && !state.round.ids.every((id) => byId.has(id))) state.round = null;
  if (CH_CODE) {
    // A challenge link always shows its intro (even over a round in progress); a bad code doesn't.
    challenge = decodeChallenge(CH_CODE, byId);
    if (challenge) {
      showIntro();
      return;
    }
    leaveChallengeLink();
  }
  if (state.round && state.round.step !== "done") {
    render();
    return;
  }
  if (WANT_DAILY && hasDaily() && !todayRecord()) {
    startDaily();
    return;
  }
  showIntro();
}

decorateIntro(); // before the data loads: the daily's number, or today's done line
boot();
