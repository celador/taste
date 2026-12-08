// Every number printed on the production site must trace to a file in data/export/ (the verbatim
// M0 export). These tests recount the numbers from the raw benchmark files, independently of
// scripts/map-export.mjs, and fail when a printed number and its source disagree.
import { describe, it, expect, beforeAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MIN_DOCS, MIN_ROUNDS, claudeRows } from "../src/lib/board.js";

const root = new URL("..", import.meta.url).pathname;
const src = (p) => join(root, "data/export", p);
const json = (p) => JSON.parse(readFileSync(src(p), "utf8"));
const jsonl = (p) =>
  readFileSync(src(p), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
const pct0 = (k, n) => `${Math.round((k / n) * 100)}%`;
const r0 = (r) => `${Math.round(r * 100)}%`;

// Visible text of <main>, with <code> (model version ids) and quotes removed.
const text = (html) =>
  html
    .replace(/^[\s\S]*<main id="main">/, "")
    .replace(/<\/main>[\s\S]*$/, "")
    .replace(/<code>[\s\S]*?<\/code>/g, " ")
    .replace(/<blockquote>[\s\S]*?<\/blockquote>/g, " ")
    .replace(/<title>[\s\S]*?<\/title>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
const numbers = (t) => [...t.matchAll(/\d{4}-\d{2}-\d{2}|[−+]?\d(?:[\d,]*\d)?(?:\.\d+)?%?/g)].map((m) => m[0]);
const MODEL_NAMES = { sonnet: "Claude Sonnet", opus: "Claude Opus" };
const one = (x) => (Math.round(x * 10) / 10).toFixed(1);

let out;
const page = (p) => readFileSync(join(out, p), "utf8");

beforeAll(() => {
  out = mkdtempSync(join(process.env.TMPDIR || tmpdir(), "taste-prod-"));
  const r = spawnSync(process.execPath, ["scripts/build.mjs", "--data", "data", "--mode", "prod", "--out", out], {
    cwd: root,
    encoding: "utf8",
  });
  expect(r.stderr).toBe("");
  expect(r.status).toBe(0);
});

describe("data/ is a mapping of data/export/", () => {
  it("map-export --check finds nothing stale", () => {
    const r = spawnSync(process.execPath, ["scripts/map-export.mjs", "--check"], { cwd: root, encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });
  it("the production build has no fixture banner", () => {
    for (const p of ["index.html", "how/index.html", "pain/index.html"]) expect(page(p)).not.toMatch(/fixture/i);
  });
});

describe("game numbers match the raw Claude runs", () => {
  const game = json("game.json");
  const runs = jsonl("benchmark/game_runs.jsonl");
  const fmt = game.format;
  const other = fmt === "pick3" ? "pick1" : "pick3";
  const hits = (model, f) => runs.filter((r) => r.model === model && r.format === f && r.hit).length;
  const n = (model, f) => runs.filter((r) => r.model === model && r.format === f).length;
  const models = Object.keys(game.models);

  it("every doc's Claude picks are the picks in game_runs.jsonl", () => {
    for (const d of game.docs)
      for (const m of models) {
        const r = runs.find((x) => x.id === d.id && x.model === m && x.format === fmt);
        expect(r.picks, `${d.id} ${m}`).toEqual(d.claude[m].picks);
        expect(r.answer).toBe(d.answer);
      }
  });

  it("exact model versions are the ones the runs recorded", () => {
    for (const m of models) {
      const versions = new Set(runs.filter((r) => r.model === m).flatMap((r) => r.model_version));
      expect([...versions]).toEqual([game.models[m]]);
      expect(page("how/index.html")).toContain(`<code>${game.models[m]}</code>`);
    }
  });

  it("/how/ and / print the recounted scores", () => {
    const how = text(page("how/index.html"));
    const home = text(page("index.html"));
    for (const m of models) {
      const k = hits(m, fmt);
      const N = n(m, fmt);
      expect(how).toContain(`${k} of ${N} ${pct0(k, N)}`);
      expect(home).toContain(pct0(k, N));
      const k1 = hits(m, other);
      expect(how).toContain(`caught ${k1} of ${n(m, other)} (${pct0(k1, n(m, other))})`);
    }
    expect(home).toContain(`of ${game.docs.length} documents`);
    expect(how).toContain(`${fmt === "pick3" ? "37.5%" : "12.5%"} of the time`);
  });

  it("/how/ discloses the shared first document and how Claude did on it, from the raw runs", () => {
    const first = game.first_doc;
    expect(first).toBe("E009"); // John, 2026-12-04
    const d = game.docs.find((x) => x.id === first);
    const did = (m, i) => {
      const r = runs.find((x) => x.id === first && x.model === m && x.format === fmt);
      return `${MODEL_NAMES[m]} ${r.hit ? "caught" : "missed"} ${i === 0 ? "the guest's point" : "it"}`;
    };
    const how = text(page("how/index.html"));
    expect(how).toContain(`Every player's first random round starts with the same document (${d.kind}).`);
    expect(how).toContain(`On it, ${models.map(did).join(" and ")}, so a first-round score against Claude starts from there.`);
  });

  it("the leaderboard's pinned Claude rows are the pick-3 runs on all documents (game_results.json)", () => {
    const shipped = JSON.parse(readFileSync(join(out, "data/game.json"), "utf8"));
    const results = json("benchmark/game_results.json");
    for (const row of claudeRows(shipped)) {
      expect(row.answered).toBe(n(row.claude, "pick3"));
      expect(row.answered).toBe(results.n_docs);
      expect(row.caught).toBe(hits(row.claude, "pick3"));
      expect(row.caught).toBe(results.scores[`${row.claude}_pick3`].hits);
    }
  });

  it("/how/ explains the leaderboard: the score, the minimum, Claude's rows, what is stored", () => {
    const how = text(page("how/index.html"));
    expect(how).toContain(`after ${MIN_DOCS} documents (${MIN_ROUNDS} rounds)`);
    expect(how).toContain(`are their results in this game on all ${game.docs.length} documents`);
    expect(how).toContain("No email, no IP address, no cookies.");
  });

  it("clip alignment count matches game.json", () => {
    const aligned = game.docs.filter((d) => d.clip_aligned).length;
    expect(text(page("how/index.html"))).toContain(`clips for ${aligned} of ${game.docs.length} documents`);
  });
});

describe("open-ended and leak numbers match the raw benchmark files", () => {
  const grades = jsonl("benchmark/grades.jsonl");
  const by = new Map();
  for (const g of grades) by.set(g.item_id, { ...(by.get(g.item_id) || {}), [g.critic]: g.verdict });
  const items = [...by.values()];
  const yes = (c) => items.filter((v) => v[c] === "yes").length;
  const res = json("benchmark/results.json");
  const leak = json("benchmark/leak_check.json");
  const opts = json("benchmark/game_options.json");
  let how;
  beforeAll(() => (how = text(page("how/index.html"))));

  it("Sonnet (critic A) and Opus (critic C) open-ended strict rates and the 'neither' count", () => {
    expect(how).toContain(`Claude Sonnet fully caught the point on ${pct0(yes("A"), items.length)}`);
    expect(how).toContain(`Claude Opus on ${pct0(yes("C"), items.length)}`);
    const neither = items.filter((v) => v.A !== "yes" && v.C !== "yes").length;
    expect(how).toContain(`On ${neither} of ${items.length}, neither did`);
    expect(how).toContain(`${items.length} documents from ${json("how.json").n_heldout_episodes} held-out episodes`);
  });

  it("right principle in context: B2 hits when the matching principle was retrieved", () => {
    const b2 = res.retrieval.B2;
    const k = Math.round(b2.B2_strict_hit_when_retrieved * b2.n_when_retrieved);
    expect(how).toContain(`${k} of ${b2.n_when_retrieved} documents`);
  });

  it("hand-check, unique points, principle gain", () => {
    expect(how).toContain(`hand-check of ${res.handcheck.n} grades agreed with the grader ${r0(res.handcheck.exact_agreement)}`);
    const np = json("how.json").new_points;
    expect(how).toContain(`${pct0(np.n, np.of)} of the held-out guests' points`);
    const d = res.paired["B2-A_strict"];
    expect(how).toContain(`${Math.round(d.diff * 1000) / 10} points`);
    expect(how).toContain(`−${Math.abs(Math.round(d.ci95[0] * 1000) / 10)} to +${Math.round(d.ci95[1] * 1000) / 10}`);
  });

  it("leak check recounted from per-doc guesses", () => {
    for (const m of ["sonnet", "opus"]) {
      const per = leak.final[m].per_doc;
      const k = per.filter((p) => p.guess === p.answer).length;
      expect(how).toContain(`${k} of ${per.length} times (${pct0(k, per.length)})`);
    }
  });

  it("kept and dropped documents", () => {
    expect(opts.dropped.length).toBe(opts.n_dropped);
    expect(how).toContain(`Documents kept: ${opts.n_kept} of ${opts.n_kept + opts.n_dropped}`);
  });
});

describe("no stray numbers", () => {
  it("every number on / and /how/ is one the tests above trace, or a fixed game rule", () => {
    const game = json("game.json");
    const fixed = new Set(["1", "3", "5", "7", "8", "95%", "37.5%", "12.5%", game.generated, "2026-12-04", String(MIN_DOCS), String(MIN_ROUNDS)]);
    for (const p of ["index.html", "how/index.html"]) {
      const t = text(page(p));
      const allowed = new Set([...fixed]);
      // Recompute the same allowlist from sources: every number the describe blocks assert.
      const runs = jsonl("benchmark/game_runs.jsonl");
      for (const m of Object.keys(game.models))
        for (const f of ["pick3", "pick1"]) {
          const k = runs.filter((r) => r.model === m && r.format === f && r.hit).length;
          allowed.add(String(k)).add(pct0(k, 120));
          const s = json("benchmark/game_results.json").scores[`${m}_${f}`];
          allowed.add(r0(s.ci95[0])).add(r0(s.ci95[1]));
        }
      const res = json("benchmark/results.json");
      const how = json("how.json");
      const leak = json("benchmark/leak_check.json");
      for (const v of [
        "120", "46", "43", "22", "23", "20", "6.7", "−0.8", "+14.2", "100,000",
        r0(how.open_ended.sonnet.strict.rate), r0(how.open_ended.opus.strict.rate),
        r0(how.new_points.share), r0(res.handcheck.exact_agreement),
        String(leak.final.sonnet.hits), String(leak.final.opus.hits), r0(leak.final.sonnet.rate), r0(leak.final.opus.rate),
        String(game.docs.filter((d) => d.clip_aligned).length),
      ])
        allowed.add(v);
      const stray = numbers(t).filter((x) => !allowed.has(x));
      expect(stray, `${p}: ${stray.join(", ")}`).toEqual([]);
    }
  });
});

describe("/pain/ numbers match export/pain.json", () => {
  const pain = json("pain.json");
  let html;
  beforeAll(() => (html = page("pain/index.html")));

  it("headline counts", () => {
    const t = text(html);
    expect(t).toContain(`${pain.n_pains.toLocaleString("en-US")} pains described across ${pain.n_episodes} episodes`);
    expect(t).toContain(`grouped into ${pain.themes.length} themes`);
  });

  it("each theme's stats line", () => {
    for (const th of pain.themes) {
      const li = new RegExp(`<li class="theme" data-rank="${th.rank}">[\\s\\S]*?</li>\\n`).exec(html)[0];
      const s = text(`<main id="main">${/<p class="stats">([\s\S]*?)<\/p>/.exec(li)[1]}</main>`);
      expect(s).toContain(`${th.episodes} episodes · ${th.mentions} mentions · intensity ${th.mean_intensity.toFixed(1)} of 5`);
      expect(s).toContain(`concrete fix on ${r0(th.pct_concrete)} · no fix at all on ${r0(th.pct_unsolved)}`);
      expect(s).toContain(`${one(th.early_per_100k)} → ${one(th.late_per_100k)} mentions per 100,000 words`);
    }
  });

  it("family shares in the chart", () => {
    for (const [name, halves] of Object.entries(pain.family_share_by_half)) {
      const label = name[0].toUpperCase() + name.slice(1).replace(/&/g, "and");
      for (const [h, v] of Object.entries(halves)) {
        expect(html).toContain(`${label.replace(/&/g, "&amp;")}, ${h.replace("H", " H")}: ${r0(v.share)}`);
      }
    }
  });

  it("episode ideas are the themes under the concrete-fix threshold, with their numbers", () => {
    const under = pain.themes.filter((t) => t.pct_not_concrete >= 0.7);
    expect((html.match(/class="idea"/g) || []).length).toBe(under.length);
    for (const t of under) expect(text(html)).toContain(`${r0(t.pct_not_concrete)} of ${t.mentions} mentions across ${t.episodes} episodes`);
  });

  it("says nothing about the host's framing or products", () => {
    expect(html).not.toMatch(/raised by (the )?host|host lens|hook|newsletter|his products|Aakash (says|sells)/i);
  });
});
