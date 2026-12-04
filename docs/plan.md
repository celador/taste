# Taste site: build plan (card t_5008016b)

Spec: `pain-index/docs/superpowers/specs/2026-12-03-taste-design.md` (read there, not copied).
This card builds the whole site on fixture data. Real data and deploy come in the ship card.

## Shape

- **Static build** (`scripts/build.mjs`): reads `fixtures/` (dev) or `data/` (prod), runs the data
  checks, renders `/`, `/how/`, `/pain/`, `404.html` to `dist/`, writes `dist/data/game.json` with
  each document's markdown pre-rendered to HTML. A prod build refuses any file with `"fixture": true`.
- **Shared pure modules** in `src/lib/` (ES modules, used by Node build, tests and the browser):
  `config.js` (the one HOST constant, repo URL, round size), `game.js` (scoring, round drawing,
  shuffling, share text, tally), `checks.js` (data checks), `clip.js` (YouTube id + start time).
- **Browser app** `src/client/app.js`: intro → read → pick → reveal ×5 → score card. Progress in
  `localStorage` only. Counts fetched from `/api/counts`; any failure hides percentages.
- **Worker** `src/worker.js`: `GET /api/counts`, `POST /api/answer`, D1 table `doc_counts`
  (doc id, answered, caught), Workers rate-limit binding (IP used only as an in-memory key),
  `COUNTS` var switch, unknown paths → 302 to `/`, legacy-host 301 to HOST.
- **Dev server** `scripts/serve.mjs`: runs the same Worker in Node with a static-assets shim and a
  `node:sqlite` D1 shim, so the site plays end to end without wrangler.

## Order (test first for every step)

1. Tooling: package.json, vitest, Playwright (headless only).
2. Fixtures: 8 real documents from `items.jsonl` (artifact, type, kind, context); everything else
   made up; `pick1` variant derived in tests. `docs/data-contract.md`.
3. `checks.js` → tests for each rule, then code.
4. `game.js` → scoring pick 3 / pick 1, draw (no repeats, fixed first doc), share text, tally.
5. `clip.js` → start-time parsing.
6. Worker + D1 migration + rate limit + switch; tests against the sqlite shim.
7. Build script + pages (`/how/`, `/pain/` incl. SVG shift chart, OG tags, footer + credit);
   test: prod build from fixtures exits non-zero, dev build passes checks.
8. Client app + CSS (phone first, paper document).
9. E2E (Playwright headless): full round at 390 and 1280, pick 1 round, score card + clipboard
   text, count endpoint down, counts shown at ≥30, no sideways scroll on any page/step at
   390/500/1280, credit on every page showing a quote.
10. OG image, screenshots to `docs/screens/`, README (build, test, swap data, deploy, move domain).

Out of this card: real data, deploy, D1 creation, public repo, verbatim-quote-vs-transcript check
(needs the private transcripts; the M0 export check covers it).
