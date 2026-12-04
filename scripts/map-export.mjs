#!/usr/bin/env node
// Map the M0 export (data/export/, copied verbatim from the private pain-index repo) onto the
// site's data contract (docs/data-contract.md). Writes data/game.json, data/pain.json, data/how.json.
// Deterministic: rerun after replacing data/export/ and the output only changes when the export does.
//   node scripts/map-export.mjs            write the three files
//   node scripts/map-export.mjs --check    exit 1 if the committed files differ from a fresh mapping
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "data/export");
const readJson = (p) => JSON.parse(readFileSync(join(src, p), "utf8"));
const readJsonl = (p) =>
  readFileSync(join(src, p), "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));

// In the open-ended benchmark, critic A is plain Claude Sonnet and critic C is plain Claude Opus.
// B is Sonnet with keyword-retrieved principles, B2 Sonnet with model-selected principles.
export const OPEN_ENDED_CRITICS = { sonnet: "A", opus: "C" };

// The Pain Index trend compares mentions per 100,000 spoken words in the first two half-years
// (2024 H2, 2025 H1) with the last two (2026 H1, 2026 H2). Defined in pain-index scripts/analyze.py.
const EARLY_LABEL = "Aug 2024 to Jun 2025";
const LATE_LABEL = "2026";

// Episode ideas: themes where the show offered a concrete fix on fewer than 30% of mentions.
export const IDEA_THRESHOLD = 0.7;

const halfLabel = (h) => h.replace(/^(\d{4})H(\d)$/, "$1 H$2");
const slug = (s) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const pct0 = (r) => `${Math.round(r * 100)}%`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ym = (s) => {
  const [y, m] = s.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
};

export function mapGame() {
  // game.json already follows the contract; pass it through untouched.
  return readJson("game.json");
}

export function mapPain() {
  const p = readJson("pain.json");
  const ideas = JSON.parse(readFileSync(join(root, "data/episode_ideas.json"), "utf8"));
  const famNames = Object.keys(p.family_share_by_half);
  const halves = Object.keys(p.family_share_by_half[famNames[0]]);
  const families = famNames.map((name) => ({
    id: slug(name),
    name: cap(name.replace(/&/g, "and")),
    shares: halves.map((h) => p.family_share_by_half[name][h].share),
  }));
  const direction = (arrow) => (arrow.startsWith("↑") ? "rising" : arrow.startsWith("↓") ? "falling" : "steady");
  const themes = p.themes
    .map((t) => ({
      id: t.id,
      name: t.name,
      definition: t.definition,
      rank: t.rank,
      episodes: t.episodes,
      mentions: t.mentions,
      mean_intensity: t.mean_intensity,
      pct_concrete: t.pct_concrete,
      pct_not_concrete: t.pct_not_concrete,
      pct_unsolved: t.pct_unsolved,
      trend: {
        direction: direction(t.trend_arrow),
        early_per_100k: t.early_per_100k,
        late_per_100k: t.late_per_100k,
        early_label: EARLY_LABEL,
        late_label: LATE_LABEL,
      },
      quotes: t.best_quotes.map((q) => ({ speaker: q.speaker, quote: q.quote, date: q.date, link: q.link })),
    }))
    .sort((a, b) => a.rank - b.rank);
  const unanswered = themes
    .filter((t) => t.pct_not_concrete >= IDEA_THRESHOLD)
    .sort((a, b) => b.pct_not_concrete - a.pct_not_concrete)
    .map((t) => {
      if (!ideas[t.id]) throw new Error(`data/episode_ideas.json has no idea for theme ${t.id} (${t.name})`);
      return {
        theme: t.id,
        idea: ideas[t.id],
        why: `${pct0(t.pct_not_concrete)} of ${t.mentions} mentions across ${t.episodes} episodes got no concrete fix. Intensity ${t.mean_intensity.toFixed(1)} of 5.`,
      };
    });
  const [from, to] = p.source.match(/\d{4}-\d{2}/g);
  return {
    generated: readJson("game.json").generated,
    n_episodes: p.n_episodes,
    n_pains: p.n_pains,
    span: `${ym(from)} to ${ym(to)}`,
    halves: halves.map(halfLabel),
    families,
    themes,
    idea_threshold: IDEA_THRESHOLD,
    unanswered,
  };
}

export function openEndedNeither(grades = readJsonl("benchmark/grades.jsonl")) {
  const by = new Map();
  for (const g of grades) {
    if (!by.has(g.item_id)) by.set(g.item_id, {});
    by.get(g.item_id)[g.critic] = g.verdict;
  }
  const crit = Object.values(OPEN_ENDED_CRITICS);
  return [...by.values()].filter((v) => crit.every((c) => v[c] !== "yes")).length;
}

export function mapHow() {
  const h = readJson("how.json");
  const g = readJson("game.json");
  const gr = readJson("benchmark/game_results.json");
  const opts = readJson("benchmark/game_options.json");
  const leak = readJson("benchmark/leak_check.json");
  const res = readJson("benchmark/results.json");
  const fmt = (k) => ({ hits: gr.scores[k].hits, n: gr.scores[k].n, rate: gr.scores[k].rate, ci95: gr.scores[k].ci95 });
  const other = g.pick_count === 3 ? "pick1" : "pick3";
  return {
    generated: g.generated,
    open_ended: {
      n_docs: h.n_items,
      n_episodes: h.n_heldout_episodes,
      sonnet_rate: h.open_ended.sonnet.strict.rate,
      opus_rate: h.open_ended.opus.strict.rate,
      sonnet_ci95: h.open_ended.sonnet.strict.ci95,
      opus_ci95: h.open_ended.opus.strict.ci95,
      neither: openEndedNeither(),
      instruction: h.instruction,
      grading: h.grading,
    },
    principle_in_context: h.right_principle_in_context,
    unique_points_rate: h.new_points.share,
    unique_points: { n: h.new_points.n, of: h.new_points.of },
    grader_agreement: h.handcheck.agreement,
    grader_sample: h.handcheck.n,
    principles_gain_points: Math.round(h.principles_gain.diff * 1000) / 10,
    principles_gain_ci95_points: h.principles_gain.ci95.map((x) => Math.round(x * 1000) / 10),
    principles_gain_significant: h.principles_gain.significant,
    docs_kept: opts.n_kept,
    docs_dropped: opts.n_dropped,
    drop_rules: opts.rules,
    leak_check: {
      chance: leak.chance,
      rate: leak.final.sonnet.rate,
      sonnet: { hits: leak.final.sonnet.hits, n: leak.final.sonnet.n, rate: leak.final.sonnet.rate },
      opus: { hits: leak.final.opus.hits, n: leak.final.opus.n, rate: leak.final.opus.rate },
    },
    other_format: {
      format: other,
      chance: gr.chance[other],
      sonnet: fmt(`sonnet_${other}`),
      opus: fmt(`opus_${other}`),
    },
    handcheck_kappa: res.handcheck.cohen_kappa_3way,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const out = { "game.json": mapGame(), "pain.json": mapPain(), "how.json": mapHow() };
  const check = process.argv.includes("--check");
  let stale = [];
  for (const [name, data] of Object.entries(out)) {
    const text = JSON.stringify(data, null, 1) + "\n";
    const p = join(root, "data", name);
    if (check) {
      let cur = "";
      try {
        cur = readFileSync(p, "utf8");
      } catch {}
      if (cur !== text) stale.push(name);
    } else writeFileSync(p, text);
  }
  if (check && stale.length) {
    process.stderr.write(`data/ is stale against data/export/: ${stale.join(", ")}. Run node scripts/map-export.mjs\n`);
    process.exit(1);
  }
  process.stdout.write(check ? "data/ matches data/export/\n" : "Wrote data/game.json, data/pain.json, data/how.json\n");
}
