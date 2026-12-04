# Taste: 5 PM docs vs Claude

A web game for The Growth Podcast transcripts contest. Read a short PM document, pick the problems
that matter most, and see whether you caught the one a guest on the show called out. Claude Sonnet
and Opus took the same test. Lives at **https://taste.elier.ai** (not deployed yet).

- `/` the game: rounds of 5 documents, read → pick → reveal, then a score card with a copyable
  text score.
- `/how/` how it was measured: the game results, the open-ended benchmark, the limits.
- `/pain/` the Pain Index: what the show's episodes say hurts, and episode ideas.

No install, no sign-up, no cookies, no model calls at play time. Progress stays in the player's
browser (`localStorage`). The only server state is a per-document count of answers and catches.

## Layout

| Path | What |
|---|---|
| `src/lib/` | Pure modules shared by the build, the browser and the tests: `config.js` (HOST and other constants), `game.js` (scoring, round drawing, share text, tally), `checks.js` (data checks), `clip.js` (YouTube start times) |
| `src/client/app.js` | The game in the browser |
| `src/build/pages.js` | HTML for `/`, `/how/`, `/pain/` |
| `src/worker.js` | Cloudflare Worker: static assets, `GET /api/counts`, `POST /api/answer` |
| `src/dev/` | Node stand-ins for the assets binding and D1 (tests and local dev only) |
| `scripts/build.mjs` | Builds `dist/`, runs the data checks |
| `scripts/serve.mjs` | Local server running the real Worker in Node |
| `scripts/og.mjs` | Renders `static/og.png` (link preview) |
| `scripts/screens.mjs` | Screenshots to `docs/screens/` |
| `fixtures/` | Made-up game data on 8 real documents (`"fixture": true`) |
| `data/` | Real data (added by the ship card) |
| `migrations/` | D1 schema |
| `docs/data-contract.md` | The exact shape of `game.json`, `pain.json`, `how.json` |

## Build and run

Node 24.

```bash
npm install
npm run build:dev        # dist/ from fixtures/, FIXTURE banner on every page
node scripts/serve.mjs   # http://127.0.0.1:4780 (--port, --counts off)
npm run build            # dist/ from data/; refuses fixture data and any failed check
```

`npm run build` stops with a list of problems when a data check fails or when any file in the data
folder has `"fixture": true`. That is on purpose: a production build can't ship fixtures.

## Tests

```bash
npm test                 # unit + build + Worker tests (vitest)
npm run test:e2e         # dev build, then Playwright, headless Chromium only
npm run check            # both
npm run screens          # screenshots of every step at 390 and 1280 wide → docs/screens/
```

- Data checks (`test/checks.test.js`, run by every build): 8 distinct options per doc, exactly one
  answer, guest + quote + link on every reveal, every Claude pick a real option with the right
  count, hit flags and summary consistent with the picks, no fixture flag in production.
- Unit (`test/game.test.js`, `test/clip.test.js`): scoring for pick 3 and pick 1, round drawing (no
  repeats, fixed first doc, unseen first), share text, tally.
- Worker (`test/worker.test.js`): counts only shown at 30+ answers, stored columns, no cookies,
  validation, origin check, rate limit, switch off, D1 failure, routing.
- End to end (`e2e/`): a full pick-3 round at phone and laptop widths with the score card and the
  clipboard text checked, a pick-1 round, a round with the count endpoint down, percentages shown
  and hidden, no sideways scroll on any page or step at 390/500/1280, credit line on every page
  with a quote, unknown paths.

The e2e server listens on port 4783, screenshots on 4784. YouTube is blocked in the e2e tests.

The check that every quote is word for word in its transcript needs the private transcripts, so it
runs in the data export (`pain-index/scripts/check_export.py`), not here.

## Swapping in real data

1. Copy the three files from the M0 export into `data/`: `game.json`, `pain.json`, `how.json`.
   Map field names onto `docs/data-contract.md` if they differ; nothing else from the private repo.
2. `npm run build`. Fix whatever the checks list.
3. If the tagline changed, `node scripts/og.mjs --data data` and commit `static/og.png`.
4. Pick 1 vs pick 3 is the `pick_count` (and `format`, `chance`) in `game.json`; the site follows it.
   Dropping Opus means dropping the `opus` key from `models`, `summary` and every doc's `claude`.
5. `npm run check`, then `npm run screens` and look at them.

## Deploy (ship card)

Wrangler with the OAuth login, Node 24, `unset CLOUDFLARE_API_TOKEN`.

```bash
npx wrangler d1 create taste                      # paste database_id into wrangler.toml
npx wrangler d1 migrations apply taste --remote
npm run build                                     # real data only
npx wrangler deploy                               # custom domain taste.elier.ai, workers_dev = false
```

Check after deploy: `/`, `/how/`, `/pain/` return 200; a real round posts to `/api/answer` (204)
and `GET /api/counts` answers `{"enabled": true, ...}`.

**Live count switch:** `COUNTS = "on"` in `wrangler.toml` `[vars]`. Set `"off"` and redeploy to stop
counting; the game keeps working and hides the percentages. The same happens on its own if D1 or
the endpoint fails. Percentages appear for a document once it has 30 answers.

**What is stored:** table `doc_counts (doc_id, answered, caught)`. No cookies, accounts, IPs or
timestamps. `POST /api/answer` accepts same-origin posts for known doc ids only, bodies under 200
bytes, and goes through the Workers rate limiter (20 per minute per client, kept in edge memory by
Cloudflare, never stored by the site). Worker observability logs are off.

## Moving to another domain

One constant, one route, one redirect:

1. `src/lib/config.js`: set `HOST` to the new host, and add the old host to `LEGACY_HOSTS`.
2. `wrangler.toml`: add a route for the new host and keep the old one, so the Worker still
   receives the old host's traffic.
3. `npm run build && npx wrangler deploy`. The Worker 301s every old-host request to the same path
   on the new host. Rerun `node scripts/og.mjs` if the image shows the host.

Never use a `*.workers.dev` address for this site; `workers_dev = false` stays.

## Credit

Quotes and clips are from [The Growth Podcast with Aakash Gupta](https://www.news.aakashg.com).
Not affiliated with or endorsed by the podcast, its guests or Anthropic.
