// HTML for every page. Pure functions of the data; the build writes their output to dist/.
import { marked } from "marked";
import { NAME, SITE_URL, REPO_URL, PODCAST_NAME, PODCAST_URL, ROUND_SIZE, DAILY_START, modelName } from "../lib/config.js";
import { descriptor } from "../lib/game.js";
import { MIN_DOCS, MIN_ROUNDS } from "../lib/board.js";
import { unavailableHtml } from "../lib/board-html.js";
import { parseClip, formatTime } from "../lib/clip.js";

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pct = (r) => `${Math.round(r * 1000) / 10}%`;
const pct0 = (r) => `${Math.round(r * 100)}%`;
const signed = (x) => (x < 0 ? `−${Math.abs(x)}` : `+${x}`);

// Document markdown → HTML. Tables get a scroll wrapper so a wide table never widens the page.
export function docHtml(md) {
  return marked.parse(md, { gfm: true }).replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, "</table></div>");
}

export const CREDIT = `<a href="${PODCAST_URL}" class="credit-link">From ${esc(PODCAST_NAME)}</a>`;

function layout({ path, title, description, body, fixture, scripts = "" }) {
  const url = `${SITE_URL}${path}`;
  const nav = [
    ["/", "Play"],
    ["/leaderboard/", "Leaderboard"],
    ["/how/", "How we measured"],
    ["/pain/", "Pain Index"],
  ]
    .map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ""}>${label}</a>`)
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${SITE_URL}/static/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${SITE_URL}/static/og.png">
<meta name="color-scheme" content="light">
<meta name="theme-color" content="#f4f2ec">
<link rel="icon" href="/static/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/static/fonts/oswald-latin-700.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/static/fonts/inter-latin-wght.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/style.css">
</head>
<body>
${fixture ? '<div class="fixture-banner" role="note">FIXTURE DATA: made-up options, picks and scores. Not for release.</div>\n' : ""}<div class="wrap">
<header class="site-head"><a class="brand" href="/">${NAME}<span class="brand-sep" aria-hidden="true">/</span><span class="brand-sub">PM docs vs Claude</span></a><nav aria-label="Site">${nav}</nav></header>
<main id="main">
${body}
</main>
<footer class="site-foot">
<p class="credit"><b>${NAME}</b> | ${CREDIT}. Quotes are a guest's own words, linked to the moment they said them.</p>
<p>Not affiliated with or endorsed by the podcast, its guests or Anthropic.</p>
<p>No sign-up, no cookies. Your progress stays in this browser unless you join the leaderboard. <a href="${REPO_URL}">Code and data</a></p>
</footer>
</div>
${scripts}
</body>
</html>
`;
}

function clipLink(link, label = "Watch") {
  const c = parseClip(link);
  const at = c ? ` (${formatTime(c.start)})` : "";
  return `<a class="clip-link" href="${esc(link)}" rel="noopener">${label}${at}</a>`;
}

// ---------- / ----------
const COLORS = { sonnet: "var(--sonnet)", opus: "var(--opus)" };

export function homePage(game, { fixture }) {
  const title = descriptor(ROUND_SIZE, game.tagline);
  const picks = game.pick_count === 1 ? "the 1 problem" : `the ${game.pick_count} problems`;
  const models = Object.keys(game.models);
  const bars = [
    ...models.map((m) => ({ who: modelName(m), rate: game.summary[m].rate, color: COLORS[m] || "var(--ink)", label: pct0(game.summary[m].rate) })),
    { who: "Random picks", rate: game.chance, color: "var(--random)", label: pct(game.chance) },
  ]
    .map(
      (b) => `<li><span class="bar-who">${esc(b.who)}</span><span class="bar-track"><span class="bar-fill" style="width:${(b.rate * 100).toFixed(1)}%;background:${b.color}"></span></span><span class="bar-val">${b.label}</span></li>`,
    )
    .join("");
  const body = `<section id="app" class="screen intro" data-pick-count="${game.pick_count}">
<div class="intro-cols">
<div class="intro-text">
<h1>${ROUND_SIZE} PM docs. <mark>${esc(game.tagline)}</mark></h1>
<p class="lede">Read a short PM document, pick ${picks} that matter most, and see whether you caught the one a guest on the show called out. Claude took the same test.</p>
<p class="intro-note"><strong>Daily:</strong> the same ${ROUND_SIZE} documents for everyone, new at midnight UTC.</p>
<div class="intro-act">
<div class="daily-slot"><button class="btn primary" id="daily" type="button" disabled>Play today's ${ROUND_SIZE} (Daily #<span class="dn"></span>)</button></div>
<button class="btn ghost" id="start" type="button" disabled>Random round</button>
</div>
<noscript><p>The game needs JavaScript. <a href="/how/">How we measured</a> works without it.</p></noscript>
</div>
<figure class="card stat-card">
<p class="card-kicker">Who caught the guest's point</p>
<ul class="bars" aria-hidden="true">${bars}<li class="bar-you"><span class="bar-who">You</span><span class="bar-track"></span><span class="bar-val">?</span></li></ul>
<figcaption class="bar">${models
    .map((m, i) =>
      i === 0
        ? `${esc(modelName(m))} caught the guest's point on ${pct0(game.summary[m].rate)} of ${game.summary.n_docs} documents`
        : `${esc(modelName(m))} on ${pct0(game.summary[m].rate)}`,
    )
    .join(", ")}. Random picks catch it ${pct(game.chance)} of the time.</figcaption>
</figure>
</div>
</section>`;
  return layout({
    path: "/",
    title,
    description: `Five short PM documents. Pick ${picks} that matter most, then see what a guest on The Growth Podcast said and how Claude did.`,
    body,
    fixture,
    // The daily's number before first paint (UTC days from DAILY_START), so the button never resizes.
    scripts: `<script>(function(){var e=document.querySelector("#daily .dn");if(e)e.textContent=Math.max(1,Math.floor((Date.now()-${Date.parse(`${DAILY_START}T00:00:00Z`)})/864e5)+1)})()</script>
<script type="module" src="/static/client/app.js"></script>`,
  });
}

// ---------- /how/ ----------
export function howPage(game, how, { fixture }) {
  const models = Object.keys(game.models);
  const n = game.summary.n_docs;
  const fmtCi = (ci) => `${pct0(ci[0])}–${pct0(ci[1])}`;
  const rows = models
    .map((m) => {
      const s = game.summary[m];
      return `<tr><th scope="row">${esc(modelName(m))}</th><td><code>${esc(game.models[m])}</code></td><td>${s.hits} of ${n}</td><td>${pct0(s.rate)}</td><td>${fmtCi(s.ci95)}</td></tr>`;
    })
    .join("\n");
  const oe = how.open_ended;
  const pic = how.principle_in_context;
  const lk = how.leak_check;
  const of = how.other_format;
  const aligned = game.docs.filter((d) => d.clip_aligned).length;
  const fmtName = (pc) => `pick ${pc} of 8`;
  const otherPc = of ? Number(of.format.replace("pick", "")) : null;
  const otherLine = of
    ? `<p>Claude also played ${fmtName(otherPc)} on the same options, where random picks catch the guest's point ${pct(of.chance)} of the time. ${models
        .filter((m) => of[m])
        .map((m) => `${esc(modelName(m))} caught ${of[m].hits} of ${of[m].n} (${pct0(of[m].rate)})`)
        .join(" and ")}. The game uses ${fmtName(game.pick_count)}.</p>`
    : "";
  const leakLine = lk.sonnet
    ? `<p>Leak check: shown only the 8 options, without the document, Claude Sonnet picked the guest's point ${lk.sonnet.hits} of ${lk.sonnet.n} times (${pct0(lk.sonnet.rate)}). Random guessing gets ${pct(lk.chance)}. Claude Opus picked it ${lk.opus.hits} of ${lk.opus.n} times (${pct0(lk.opus.rate)}), so a strong reader can spot some guest points from the options alone. That also helps Claude when it plays.</p>`
    : "";
  const gain = how.principles_gain_ci95_points
    ? `${how.principles_gain_points} points (95% range ${signed(how.principles_gain_ci95_points[0])} to ${signed(how.principles_gain_ci95_points[1])})`
    : `${how.principles_gain_points} points`;
  const first = game.docs.find((d) => d.id === game.first_doc);
  const firstLine = first
    ? `<p class="first-disclosure">Every player's first random round starts with the same document (${esc(first.kind)}). On it, ${models
        .map((m, i) => `${esc(modelName(m))} ${first.claude[m].hit ? "caught" : "missed"} ${i === 0 ? "the guest's point" : "it"}`)
        .join(" and ")}, so a first-round score against Claude starts from there.</p>`
    : "";
  const title = `${NAME}: how we measured Claude against the show's guests`;
  const body = `<article class="prose how">
<h1>How we measured Claude <mark>against the show's guests</mark></h1>
<p class="lede">Every number on this page comes from a file in <a href="${REPO_URL}">the public repo</a>.</p>

<div class="how-cols">
<div class="how-col">
<section class="card sec">
<h2>The game</h2>
<p>Each document is a one-page PM document for a made-up product. Claude wrote it to contain one problem that a guest on the show called out. You see 8 options. One is the guest's point. The other 7 are real problems Claude found when asked to critique the same document. The format is <strong>${fmtName(game.pick_count)}</strong>. Picking at random catches the guest's point ${pct(game.chance)} of the time.</p>
${firstLine}
<p class="daily-how">The daily is the same ${ROUND_SIZE} documents for every player, in the same order, and a new set starts at midnight UTC. A challenge link carries only the ${ROUND_SIZE} documents and the challenger's result on each, plus their initials if they joined the leaderboard; nothing else about them, and nothing is stored.</p>
<p>Claude took the same test: the same document, the same 8 options in shuffled order, the same instruction, no other context. Each model answered each document once. The options were frozen in the repo before Claude played.</p>
<div class="table-wrap"><table class="results">
<thead><tr><th>Model</th><th>Exact version</th><th>Caught</th><th>Rate</th><th>95% range</th></tr></thead>
<tbody>
${rows}
</tbody></table></div>
${otherLine}
<p>Documents kept: ${how.docs_kept} of ${how.docs_kept + how.docs_dropped}. ${how.docs_dropped ? `${how.docs_dropped} were dropped` : "None were dropped"}. The drop rules were set before Claude played: a document goes if it has fewer than 7 distinct other problems, or if a blind check finds another option that makes the guest's point and no replacement is left.</p>
${leakLine}
</section>

<section class="card sec" id="leaderboard">
<h2>Leaderboard</h2>
<p>Your leaderboard score is your catch rate: the guest's points you caught divided by the documents you answered, across every round you play. Each document counts once, your first answer. You appear on <a href="/leaderboard/">the leaderboard</a> after ${MIN_DOCS} documents (${MIN_ROUNDS} rounds). Ties go to whoever answered more documents, then to whoever got there first. The rows for ${models.map((m) => esc(modelName(m))).join(" and ")} are their results in this game on all ${n} documents. The server scores every answer from your picks. Start over on the score card clears your progress on this device; it doesn't change a leaderboard score.</p>
<p>Joining is optional: you enter 3 initials, arcade style, and they need not be unique. It stores your initials, your answers (document, picks, whether you caught the point, when) and a fingerprint of a random key kept in your browser. No email, no IP address, no cookies.</p>
</section>
</div>
<div class="how-col">

<section class="card sec">
<h2>The open-ended test</h2>
<p>Before the game, Claude was asked cold for the 3 biggest problems in each of ${oe.n_docs} documents from ${oe.n_episodes} held-out episodes. A separate Claude Sonnet call graded each answer against the guest's point. Claude Sonnet fully caught the point on ${pct0(oe.sonnet_rate)} of them and Claude Opus on ${pct0(oe.opus_rate)}. On ${oe.neither} of ${oe.n_docs}, neither did. This earlier run recorded the models only as "sonnet" and "opus", not exact versions.</p>
<p>With the right principle from the show in its context, Claude caught the point on ${pic.hits} of ${pic.n} documents. ${pct0(how.unique_points_rate)} of the held-out guests' points appear nowhere in the principles mined from the show's other episodes.</p>
</section>

<section class="card sec">
<h2>Limits</h2>
<ul class="limits">
<li class="limit">The documents were written by Claude to contain one flaw a guest named. They are not real company documents.</li>
<li class="limit">The open-ended test was graded by Claude. A hand-check of ${how.grader_sample ? `${how.grader_sample} grades` : "a sample"} agreed with the grader ${pct0(how.grader_agreement)} of the time.</li>
<li class="limit">Adding the show's principles raised the open-ended score by ${gain}. That is not statistically significant at ${oe.n_docs} documents. The ${pic.hits} of ${pic.n} is exactly that: ${pic.n} documents.</li>
<li class="limit">A ${ROUND_SIZE}-document score is a game score, not an assessment of anyone.</li>
<li class="limit">Guests are quoted, not consulted. Nobody on the show has reviewed or endorsed this.</li>
<li class="limit">Claude answered each document once. Another run could land a few points higher or lower; the 95% ranges show how much.</li>
<li class="limit">The clips for ${aligned} of ${n} documents were matched to the video's captions. The rest start at the transcript's time and may start a little early or late.</li>
</ul>
</section>

<section class="card sec">
<h2>Code and data</h2>
<p>The documents, options, Claude's answers, the grades and the scripts: <a href="${REPO_URL}">${REPO_URL.replace("https://", "")}</a>. Data generated ${esc(game.generated)}.</p>
</section>
</div>
</div>
</article>`;
  return layout({
    path: "/how/",
    title,
    description: `How ${NAME} measures Claude Sonnet and Opus against points made by guests on The Growth Podcast: the game, the open-ended test, the limits.`,
    body,
    fixture,
  });
}

// ---------- /leaderboard/ ----------
// A shell: the Worker fills the board in between <!--LB--> and <!--/LB--> on every request, so the
// page needs no script to show it. Served as is (no Worker), it says the board is unavailable.
export function leaderboardPage(game, { fixture }) {
  const body = `<article class="lb">
<!--LB-->${unavailableHtml}<!--/LB-->
<p class="lb-foot">How the score works and what is stored: <a href="/how/#leaderboard">How we measured</a>.</p>
</article>`;
  return layout({
    path: "/leaderboard/",
    title: `${NAME}: leaderboard. Who out-judges Claude?`,
    description: `Players ranked by how often they catch the point a guest on The Growth Podcast called out, next to Claude Sonnet and Claude Opus on all ${game.docs.length} documents.`,
    body,
    fixture,
    scripts: '<script type="module" src="/static/client/leaderboard.js"></script>',
  });
}

// ---------- /pain/ ----------
// Page palette: ink, red, highlighter yellow, the two Claude colours, amber, green, warm grey. No teal.
export const PALETTE = ["#1b1713", "#e2372b", "#f6cc1f", "#3d5a88", "#7c5cd6", "#c98a1b", "#1f9d5c", "#b8b2a6"];

export function shiftChart(pain) {
  const W = 640, H = 260, padL = 36, padB = 28, padT = 8;
  const n = pain.halves.length;
  const bw = (W - padL) / n;
  const ih = H - padB - padT;
  let rects = "";
  pain.halves.forEach((label, i) => {
    let y = padT + ih;
    const total = pain.families.reduce((s, f) => s + f.shares[i], 0) || 1;
    pain.families.forEach((f, k) => {
      const h = (f.shares[i] / total) * ih;
      y -= h;
      rects += `<rect x="${(padL + i * bw + bw * 0.12).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw * 0.76).toFixed(1)}" height="${h.toFixed(1)}" fill="${PALETTE[k % PALETTE.length]}" stroke="#fff" stroke-width="1"><title>${esc(f.name)}, ${esc(label)}: ${pct0(f.shares[i])}</title></rect>`;
    });
    rects += `<text x="${(padL + i * bw + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${esc(label)}</text>`;
  });
  const axis = [0, 0.5, 1]
    .map((v) => `<text x="${padL - 6}" y="${(padT + ih - v * ih + 4).toFixed(1)}" text-anchor="end">${v * 100}%</text>`)
    .join("");
  const legend = pain.families
    .map((f, k) => `<li><span class="swatch" style="background:${PALETTE[k % PALETTE.length]}"></span>${esc(f.name)} <span class="muted">${pct0(f.shares[0])} → ${pct0(f.shares[f.shares.length - 1])}</span></li>`)
    .join("");
  return `<figure class="chart">
<svg class="shift-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Share of pains by family, per half-year">${axis}${rects}</svg>
<figcaption><ul class="legend">${legend}</ul></figcaption>
</figure>`;
}

function quoteList(quotes) {
  return `<ul class="quotes">${quotes
    .map(
      (q) => `<li><p class="said">${esc(q.speaker)}, a guest on the show, said:</p><blockquote><p>${esc(q.quote)}</p></blockquote><p class="said-meta">${esc(q.date)} · ${clipLink(q.link)}</p></li>`,
    )
    .join("")}</ul>`;
}

export function painPage(pain, { fixture }) {
  const themes = [...pain.themes].sort((a, b) => a.rank - b.rank);
  const byId = new Map(themes.map((t) => [t.id, t]));
  const per = (x) => (Math.round(x * 10) / 10).toFixed(1);
  const trendText = (t) =>
    `${t.trend.direction}: ${per(t.trend.early_per_100k)} → ${per(t.trend.late_per_100k)} mentions per 100,000 words (${esc(t.trend.early_label)} vs ${esc(t.trend.late_label)})`;
  const themeItems = themes
    .map(
      (t) => `<li class="theme" data-rank="${t.rank}">
<h3><span class="num rank" aria-hidden="true">${t.rank}</span><span class="theme-name"><span class="sr-only">${t.rank}. </span>${esc(t.name)}</span></h3>
<p>${esc(t.definition)}</p>
<p class="stats">${t.episodes} episodes · ${t.mentions} mentions · intensity ${t.mean_intensity.toFixed(1)} of 5 · concrete fix on ${pct0(t.pct_concrete)} · no fix at all on ${pct0(t.pct_unsolved)} · ${trendText(t)}</p>
<details><summary>What guests said</summary>${quoteList(t.quotes)}</details>
</li>`,
    )
    .join("\n");
  const ideas = (pain.unanswered || [])
    .map((u) => {
      const t = byId.get(u.theme);
      return `<li class="idea">
<h3>${esc(u.idea)}</h3>
<p>${esc(u.why || "")} <span class="muted">Theme: ${esc(t.name)}.</span></p>
${quoteList(t.quotes)}
</li>`;
    })
    .join("\n");
  const title = `${NAME}: the Pain Index. What ${pain.n_episodes} episodes of the show say hurts`;
  const body = `<article class="prose wide">
<h1>The Pain Index: what ${pain.n_episodes} episodes of the show <mark>say hurts</mark></h1>
<p class="lede">${pain.n_pains.toLocaleString("en-US")} pains described across ${pain.n_episodes} episodes of ${esc(PODCAST_NAME)}, ${esc(pain.span)}, grouped into ${themes.length} themes.</p>
<p>Claude read every transcript and pulled out each pain someone on the show described. Every quote below was checked word for word against its transcript.</p>

<section class="card sec">
<h2>How the pains shifted</h2>
<p>Share of all pains in each half-year, by family. ${esc(pain.halves[pain.halves.length - 1])} runs to the last episode in the set.</p>
${shiftChart(pain)}
</section>

<h2>The ranked themes</h2>
<p>Intensity is rated 1 to 5 from the speaker's own words. A concrete fix means someone on the show gave a specific way to solve it. Trends compare how often a theme comes up per 100,000 words spoken.</p>
<ol class="themes">
${themeItems}
</ol>

<h2>Episode ideas: pains that rarely get a concrete fix</h2>
<p>Themes where the show gave a concrete fix on fewer than ${pct0(1 - (pain.idea_threshold ?? 0.7))} of mentions. The ideas are suggestions from this site; the quotes are guests describing the pain.</p>
<ol class="ideas">
${ideas}
</ol>
</article>`;
  return layout({
    path: "/pain/",
    title,
    description: `What ${pain.n_episodes} episodes of The Growth Podcast say hurts for product managers, ${pain.span}: the shift, the ranked themes and the pains nobody has answered yet.`,
    body,
    fixture,
  });
}
