# Data contract

The site reads three JSON files. Dev builds read them from `fixtures/`, production builds from
`data/`. `scripts/build.mjs` runs the checks in `src/lib/checks.js` on all three and stops the build
on any error. A production build also stops if any file has `"fixture": true`.

The ship card maps the M0 export (`pain-index/export/`) onto these shapes. Keep extra fields out;
unknown fields are ignored, missing ones fail the checks.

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
  "generated": "2026-12-03",
  "n_episodes": 166,
  "n_pains": 4011,
  "span": "2024 to 2026",
  "halves": ["2024 H1", "2024 H2", "2025 H1", "2025 H2", "2026 H1"],
  "families": [
    {"id": "career", "name": "Career and the AI shift", "shares": [0.12, 0.15, 0.21, 0.27, 0.33]}
  ],                               // shares: one per half, each half sums to ~1 across families
  "themes": [{
    "id": "ai_job_fear",
    "name": "AI might make my PM job disappear",
    "family": "career",            // a families[].id
    "definition": "one sentence",
    "rank": 1,                     // 1..n, unique; page lists themes by rank
    "episodes": 60, "mentions": 240,
    "mean_intensity": 3.78,        // 1–5
    "pct_concrete": 0.06, "pct_not_concrete": 0.94, "pct_unsolved": 0.90,   // 0–1
    "trend": {"direction": "rising", "early_share": 0.02, "late_share": 0.06,
              "early_label": "2024", "late_label": "2026"},   // direction: rising | falling | steady
    "quotes": [{"speaker": "…", "quote": "verbatim", "date": "2025-03-10",
                "link": "https://www.youtube.com/watch?v=…&t=…s"}]          // 1–3
  }],
  "unanswered": [                  // "pains the show hasn't answered yet", shown as episode ideas
    {"theme": "ai_job_fear", "idea": "episode idea, one line", "why": "one line"}
  ]
}
```

Nothing about the host's own framing, who raised a pain, hooks or products goes in this file.

## `how.json`

```json
{
  "generated": "2026-12-03",
  "open_ended": {"n_docs": 120, "n_episodes": 46, "sonnet_rate": 0.56, "opus_rate": 0.59, "neither": 43},
  "principle_in_context": {"hits": 22, "n": 23},
  "unique_points_rate": 0.71,      // held-out expert points that appear nowhere else in the catalogue
  "grader_agreement": 0.90,        // hand-check agreement with the Claude grader
  "principles_gain_points": 6.7,   // not significant at 120 docs; /how/ says so
  "docs_kept": 120, "docs_dropped": 0,
  "leak_check": {"rate": 0.14, "chance": 0.125}
}
```

Rates are 0–1 everywhere; the pages format them as percentages.
