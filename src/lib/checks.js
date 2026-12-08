// Data checks. Each returns a list of error strings; empty means the data is fit to ship.
// Shared by the build (which stops on any error) and the tests.

const isStr = (v) => typeof v === "string" && v.trim().length > 0;
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isRate = (v) => isNum(v) && v >= 0 && v <= 1;
const isUrl = (v) => isStr(v) && /^https:\/\/\S+$/.test(v);
const words = (s) => s.trim().split(/\s+/).length;

export function checkGame(g) {
  const err = [];
  if (!g || !Array.isArray(g.docs)) return ["game: docs missing"];
  if (![1, 3].includes(g.pick_count)) err.push(`game: pick_count must be 1 or 3, got ${g.pick_count}`);
  if (g.format !== `pick${g.pick_count}`) err.push(`game: format ${g.format} does not match pick_count ${g.pick_count}`);
  if (!isRate(g.chance)) err.push("game: chance must be a rate 0–1");
  if (!isStr(g.tagline)) err.push("game: tagline missing");
  const models = Object.keys(g.models || {});
  if (models.length === 0) err.push("game: models missing");
  for (const m of models) if (!isStr(g.models[m])) err.push(`game: models.${m} needs the exact version`);

  const ids = new Set();
  for (const d of g.docs) {
    const at = `doc ${d.id}`;
    if (!isStr(d.id) || ids.has(d.id)) err.push(`${at}: id missing or duplicated`);
    ids.add(d.id);
    for (const k of ["type", "type_label", "kind", "context", "body_md", "explain", "episode_title", "episode_date"]) {
      if (!isStr(d[k])) err.push(`${at}: ${k} missing`);
    }
    for (const k of ["guest", "quote"]) if (!isStr(d[k])) err.push(`${at}: reveal needs a ${k}`);
    if (!isUrl(d.clip_url)) err.push(`${at}: reveal needs a clip_url link`);
    if (typeof d.clip_aligned !== "boolean") err.push(`${at}: clip_aligned must be true or false`);

    const opts = Array.isArray(d.options) ? d.options : [];
    if (opts.length !== 8) err.push(`${at}: needs 8 options, has ${opts.length}`);
    const optIds = new Set(opts.map((o) => o.id));
    const optTexts = new Set(opts.map((o) => (o.text || "").trim().toLowerCase()));
    if (optIds.size !== opts.length || optTexts.size !== opts.length) err.push(`${at}: options must be distinct`);
    for (const o of opts) {
      if (!isStr(o.text)) err.push(`${at}: option ${o.id} has no text`);
      else if (words(o.text) > 12) err.push(`${at}: option ${o.id} is over 12 words`);
    }
    if (typeof d.answer !== "string" || !optIds.has(d.answer)) err.push(`${at}: answer must be exactly one real option id`);

    for (const m of models) {
      const c = d.claude?.[m];
      if (!c || !Array.isArray(c.picks)) {
        err.push(`${at}: claude.${m} missing`);
        continue;
      }
      if (c.picks.length !== g.pick_count || new Set(c.picks).size !== c.picks.length) {
        err.push(`${at}: claude.${m} needs ${g.pick_count} picks, distinct`);
      }
      for (const p of c.picks) if (!optIds.has(p)) err.push(`${at}: claude.${m} picked ${p}, not an option`);
      if (c.hit !== c.picks.includes(d.answer)) err.push(`${at}: claude.${m} hit flag disagrees with its picks`);
    }
  }
  if (!ids.has(g.first_doc)) err.push(`game: first_doc ${g.first_doc} is not a doc`);
  if (g.docs.length < 5) err.push("game: a round needs at least 5 docs");

  const s = g.summary || {};
  if (s.n_docs !== g.docs.length) err.push(`game: summary n_docs ${s.n_docs} != ${g.docs.length} docs`);
  for (const m of models) {
    const hits = g.docs.filter((d) => d.claude?.[m]?.hit).length;
    if (s[m]?.hits !== hits) err.push(`game: summary ${m} hits ${s[m]?.hits} != ${hits} from the docs`);
    if (!isRate(s[m]?.rate)) err.push(`game: summary ${m} rate missing`);
    if (!Array.isArray(s[m]?.ci95) || s[m].ci95.length !== 2) err.push(`game: summary ${m} ci95 missing`);
  }
  return err;
}

export function checkPain(p) {
  const err = [];
  if (!p || !Array.isArray(p.themes)) return ["pain: themes missing"];
  for (const k of ["n_episodes", "n_pains"]) if (!isNum(p[k])) err.push(`pain: ${k} missing`);
  if (!isStr(p.span)) err.push("pain: span missing");
  const halves = Array.isArray(p.halves) ? p.halves : [];
  if (halves.length < 2) err.push("pain: halves missing");
  const fams = new Set();
  for (const f of p.families || []) {
    fams.add(f.id);
    if (!isStr(f.name)) err.push(`pain: family ${f.id} name missing`);
    if (!Array.isArray(f.shares) || f.shares.length !== halves.length || !f.shares.every(isRate)) {
      err.push(`pain: family ${f.id} shares must be one rate per half`);
    }
  }
  if (fams.size === 0) err.push("pain: families missing");
  const ranks = new Set();
  const themeIds = new Set();
  for (const t of p.themes) {
    const at = `theme ${t.id}`;
    themeIds.add(t.id);
    for (const k of ["name", "definition"]) if (!isStr(t[k])) err.push(`${at}: ${k} missing`);
    if (t.family !== undefined && !fams.has(t.family)) err.push(`${at}: family ${t.family} unknown`);
    if (!Number.isInteger(t.rank) || ranks.has(t.rank)) err.push(`${at}: rank missing or duplicated`);
    ranks.add(t.rank);
    for (const k of ["episodes", "mentions", "mean_intensity"]) if (!isNum(t[k])) err.push(`${at}: ${k} missing`);
    for (const k of ["pct_concrete", "pct_not_concrete", "pct_unsolved"]) if (!isRate(t[k])) err.push(`${at}: ${k} must be 0–1`);
    if (!["rising", "falling", "steady"].includes(t.trend?.direction)) err.push(`${at}: trend.direction missing`);
    for (const k of ["early_per_100k", "late_per_100k"]) if (!isNum(t.trend?.[k])) err.push(`${at}: trend.${k} missing`);
    for (const k of ["early_label", "late_label"]) if (!isStr(t.trend?.[k])) err.push(`${at}: trend.${k} missing`);
    const qs = Array.isArray(t.quotes) ? t.quotes : [];
    if (qs.length < 1 || qs.length > 3) err.push(`${at}: needs 1–3 quotes`);
    for (const q of qs) {
      if (!isStr(q.speaker) || !isStr(q.quote)) err.push(`${at}: quote needs speaker and words`);
      if (!isUrl(q.link)) err.push(`${at}: quote needs a link`);
    }
  }
  for (const u of p.unanswered || []) {
    if (!themeIds.has(u.theme)) err.push(`pain: unanswered points at unknown theme ${u.theme}`);
    if (!isStr(u.idea)) err.push(`pain: unanswered ${u.theme} needs an idea`);
  }
  return err;
}

export function checkHow(h) {
  const err = [];
  const need = {
    "open_ended.n_docs": h?.open_ended?.n_docs,
    "open_ended.n_episodes": h?.open_ended?.n_episodes,
    "open_ended.neither": h?.open_ended?.neither,
    "principle_in_context.hits": h?.principle_in_context?.hits,
    "principle_in_context.n": h?.principle_in_context?.n,
    principles_gain_points: h?.principles_gain_points,
    docs_kept: h?.docs_kept,
    docs_dropped: h?.docs_dropped,
  };
  const rates = {
    "open_ended.sonnet_rate": h?.open_ended?.sonnet_rate,
    "open_ended.opus_rate": h?.open_ended?.opus_rate,
    unique_points_rate: h?.unique_points_rate,
    grader_agreement: h?.grader_agreement,
    "leak_check.sonnet.rate": h?.leak_check?.sonnet?.rate,
    "leak_check.opus.rate": h?.leak_check?.opus?.rate,
    "leak_check.chance": h?.leak_check?.chance,
  };
  for (const [k, v] of Object.entries(need)) if (!isNum(v)) err.push(`how: ${k} missing`);
  for (const m of ["sonnet", "opus"]) {
    const l = h?.leak_check?.[m];
    if (l && !(isNum(l.hits) && isNum(l.n))) err.push(`how: leak_check.${m} needs hits and n`);
  }
  for (const [k, v] of Object.entries(rates)) if (!isRate(v)) err.push(`how: ${k} must be 0–1`);
  return err;
}

// A production build must never ship fixture data.
export function checkProduction(files) {
  return Object.entries(files)
    .filter(([, data]) => data && data.fixture === true)
    .map(([name]) => `${name} is fixture data ("fixture": true); production builds need real data in data/`);
}

// The daily order (data/daily.json): every document id exactly once, starting on DAILY_START, and the
// fixed first document (every new player's first random document) in the last slot, so the first
// cycle's dailies show it as late as possible (with 120 documents: Daily #24, document 5).
export function checkDaily(daily, game, start) {
  if (!daily || !Array.isArray(daily.order)) return ["daily: order missing"];
  const err = [];
  if (daily.start !== start) err.push(`daily: start ${daily.start} != DAILY_START ${start}`);
  const ids = (game?.docs || []).map((d) => d.id);
  const order = daily.order;
  if (new Set(order).size !== order.length) err.push("daily: order has a duplicate id");
  const known = new Set(ids);
  for (const id of order) if (!known.has(id)) err.push(`daily: ${id} is not a doc`);
  const inOrder = new Set(order);
  for (const id of ids) if (!inOrder.has(id)) err.push(`daily: ${id} is missing from the order`);
  if (game?.first_doc && order.at(-1) !== game.first_doc) err.push(`daily: first_doc ${game.first_doc} must be the last id in the order`);
  return err;
}
