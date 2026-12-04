# Data contract

The site reads three JSON files. Dev builds read them from `fixtures/`, production builds from
`data/`. `scripts/build.mjs` runs the checks in `src/lib/checks.js` on all three and stops the build
on any error. A production build also stops if any file has `"fixture": true`.

`data/export/` is a verbatim copy of the M0 export (`pain-index/export/` at commit 1bf8f6b).
`node scripts/map-export.mjs` maps it onto these shapes and writes `data/game.json`, `data/pain.json`
and `data/how.json`; `--check` fails when they are stale. `test/numbers.test.js` recounts every
printed number from the raw files in `data/export/benchmark/` and fails on any mismatch or on any
number on `/` or `/how/` it can't trace. Unknown fields are ignored, missing ones fail the checks.

## `game.json`

```json
{
  "format": "pick3",              // "pick3" | "pick1"
  "pick_count": 3,                 // 3 | 1; must match format
  "chance": 0.375,                 // printed on /how/
  "tagline": "Can you out-judge Claude?",
  "generated": "2026-12-04",
  "models": {"sonnet": "<exact version>", "opus": "<exact version>"},
  "summary": {
    "n_docs": 120,                 // must equal docs.length
    "sonnet": {"hits": 0, "rate": 0.0, "ci95": [0.0, 0.0]},
    "opus":   {"hits": 0, "rate": 0.0, "ci95": [0.0, 0.0]}
  },
  "first_doc": "E107",             // must be a doc id
  "docs": [{
    "id": "E107",
    "type": "metrics_experiment",
    "type_label": "Metrics / experiment plan",
    "kind": "Beta plan",
    "context": "one line about the made-up product",
    "body_md": "the document, markdown (headings, bold, lists, tables)",
    "options": [{"id": "a", "text": "one line, 12 words max"}],   // exactly 8, distinct ids and texts
    "answer": "c",                 // exactly one, a real option id
    "explain": "one or two plain sentences on the guest's point",
    "guest": "Itamar Gilad",
    "quote": "verbatim",
    "episode_title": "…",
    "episode_date": "2025-01-01",
    "clip_url": "https://www.youtube.com/watch?v=…&t=…s",
    "clip_aligned": true,          // false adds "the clip may start a little early or late"
    "claude": {
      "sonnet": {"picks": ["a", "c", "f"], "hit": true},           // pick_count real, distinct option ids
      "opus":   {"picks": ["b", "d", "e"], "hit": false}           // hit must equal answer ∈ picks
    }
  }]
}
```

Models are generic: every key in `models` must appear in every doc's `claude` and in `summary`
(with `hits` equal to the count of `hit: true`). Dropping Opus means dropping the `opus` key in all
three places; the site then shows Sonnet only. Display names: `sonnet` → "Claude Sonnet",
`opus` → "Claude Opus" (`src/lib/config.js`).

The build writes `dist/data/game.json`: the same object with `body_md` replaced by `body_html`.

## `pain.json`

```json
{
  "generated": "2026-12-04",
  "n_episodes": 166,
  "n_pains": 4011,
  "span": "Aug 2024 to Nov 2026",
  "halves": ["2024 H2", "2025 H1", "2025 H2", "2026 H1", "2026 H2"],
  "families": [
    {"id": "ai_building_and_quality", "name": "AI building and quality", "shares": [0.022, 0.102, 0.279, 0.497, 0.343]}
  ],                               // shares: one per half, each half sums to ~1 across families
  "themes": [{
    "id": "T13",
    "name": "AI output is wrong, generic and needs babysitting",
    "family": "…",                 // optional; the export has no theme→family map
    "definition": "one sentence",
    "rank": 1,                     // 1..n, unique; page lists themes by rank
    "episodes": 88, "mentions": 224,
    "mean_intensity": 2.59,        // 1–5
    "pct_concrete": 0.571, "pct_not_concrete": 0.429, "pct_unsolved": 0.027,   // 0–1
    "trend": {"direction": "rising", "early_per_100k": 3.33, "late_per_100k": 22.73,
              "early_label": "Aug 2024 to Jun 2025", "late_label": "2026"},  // direction: rising | falling | steady
    "quotes": [{"speaker": "…", "quote": "verbatim", "date": "2025-03-10",
                "link": "https://www.youtube.com/watch?v=…&t=…s"}]          // 1–3
  }],
  "idea_threshold": 0.7,           // themes with pct_not_concrete >= this become episode ideas
  "unanswered": [                  // shown as episode ideas; idea text from data/episode_ideas.json
    {"theme": "T01", "idea": "episode idea, one line", "why": "94% of 83 mentions across 57 episodes got no concrete fix. …"}
  ]
}
```

Nothing about the host's own framing, who raised a pain, hooks or products goes in this file.

## `how.json`

```json
{
  "generated": "2026-12-04",
  "open_ended": {"n_docs": 120, "n_episodes": 46, "sonnet_rate": 0.558, "opus_rate": 0.592,
                 "sonnet_ci95": [0.467, 0.65], "opus_ci95": [0.5, 0.683], "neither": 43,
                 "instruction": "…", "grading": "…"},       // sonnet = critic A, opus = critic C
  "principle_in_context": {"hits": 22, "n": 23},
  "unique_points_rate": 0.708, "unique_points": {"n": 85, "of": 120},
  "grader_agreement": 0.9, "grader_sample": 20,
  "principles_gain_points": 6.7, "principles_gain_ci95_points": [-0.8, 14.2], "principles_gain_significant": false,
  "docs_kept": 120, "docs_dropped": 0, "drop_rules": ["…"],
  "leak_check": {"chance": 0.125, "rate": 0.108,
                 "sonnet": {"hits": 13, "n": 120, "rate": 0.108}, "opus": {"hits": 25, "n": 120, "rate": 0.208}},
  "other_format": {"format": "pick1", "chance": 0.125,
                   "sonnet": {"hits": 57, "n": 120, "rate": 0.475, "ci95": [0.388, 0.564]}, "opus": {"…": "…"}},
  "handcheck_kappa": 0.815
}
```

Rates are 0–1 everywhere; the pages format them as percentages.
