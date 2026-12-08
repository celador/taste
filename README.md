# The Taste Game: 5 PM docs. Can you out-judge Claude?

**Play it: https://taste.elier.ai**

The Taste Game is a web game built on the transcripts of
[The Growth Podcast with Aakash Gupta](https://www.news.aakashg.com). You read a short PM document,
pick the 3 problems that matter most out of 8, and see whether you caught the one a guest on the
show called out. Claude Sonnet and Claude Opus took the same test on all 120 documents.

| | Caught the guest's point (pick 3 of 8) | 95% range |
|---|---|---|
| Claude Sonnet (`claude-sonnet-5-5`) | 78 of 120 (65%) | 56–73% |
| Claude Opus (`claude-opus-5-5`) | 92 of 120 (77%) | 68–83% |
| Random picks | 37.5% | |

Asked cold for the 3 biggest problems in the same documents, with no options to choose from,
Claude Sonnet fully caught the guest's point on 56% and Claude Opus on 59%. On 43 of 120, neither
did.

No install, no sign-up, no cookies, no model calls at play time. Progress stays in the player's
browser (`localStorage`). The server keeps a per-document count of answers and catches, and, for
players who choose to join the leaderboard, a display name and their answers.

- `/` the game: rounds of 5 documents, read → pick → reveal, then a score card with a text score
  you can paste into a comment. A small scoreboard ("Doc 3 of 5 · You 2 · Sonnet 1 · Opus 2") sits
  on every step of a round and counts up on each reveal. At 1000 px and wider the document and the 8 options sit side by
  side; phones read first, then pick. Every player's first random round opens with the same document
  (E009, a PQL definition); `/how/` says how Claude did on it.
- **Daily #N** (`/daily/` opens straight into it): the same 5 documents for every player each UTC
  day, from a fixed seeded order checked into `data/daily.json` (`scripts/daily-order.mjs` wrote it
  once; day N plays positions 5(N-1) to 5(N-1)+4, so 120 documents make a 24-day cycle that uses each
  once, with E009 last). Daily #1 was 2026-12-08. One daily per day per device; afterwards the intro
  and the score card say "Daily #N done: 3 of 5. Next daily in 5h 12m". Its share text reads "The
  Taste Game Daily #N" with the squares and the score line, linking to `/daily/`. No server state:
  the answers go to `POST /api/answer` like any other.
- **Challenge a friend** (every score card): a link like `https://taste.elier.ai/c/163309003bdjan`
  that packs the round's 5 document ids, the challenger's result on each and, if they joined the
  leaderboard, their initials into 11 or 14 base-36 characters (`src/lib/challenge.js`). Phones get
  the share sheet; elsewhere the link is copied. The friend sees "JAN caught 3 of 5. Can you beat
  them?", plays the same 5 in order, and gets a head-to-head card (You, JAN, Claude Sonnet, Claude
  Opus, a square per document) with "You beat JAN", "JAN wins" or "Tie", plus their own Challenge a
  friend link. Nothing is stored; a bad code opens the normal intro. The Worker gives `/c/<code>` its
  own link preview title ("JAN caught 3 of 5 on The Taste Game. Can you beat them?").
- [`/leaderboard/`](https://taste.elier.ai/leaderboard/) players ranked by catch rate (guest points
  caught ÷ documents answered, every round counted; on the board after 10 documents), with Claude
  Sonnet and Claude Opus pinned at their results on all 120 documents.
- [`/how/`](https://taste.elier.ai/how/) how it was measured, with every number and the limits.
- [`/pain/`](https://taste.elier.ai/pain/) the Pain Index: what 166 episodes say hurts for PMs,
  and episode ideas for the pains that rarely get a concrete fix.

## How the benchmark was built

1. **Documents.** From 46 held-out episodes, Claude took 120 specific points a guest made about a
   kind of PM document (a PRD, an eval plan, a launch plan and so on) and wrote a one-page document
   for a made-up product that contains that flaw. The guest's own words and timestamp stay attached
   to each document.
2. **Open-ended test.** Claude Sonnet and Claude Opus were asked cold for the 3 biggest problems in
   each document. A separate Claude Sonnet call graded each answer against the guest's point (yes,
   partial or no). A hand-check of 20 grades agreed with the grader on 18.
3. **Game options.** Each document gets 8 one-line options: the guest's point, rewritten without
   the guest's name or words, and 7 real problems Claude critics raised on the same document. Any
   critic problem the grader had matched to the guest's point was removed first.
4. **Checks before Claude played.** A blind overlap check (no other option makes the guest's point)
   and a blind leak check (shown only the options, without the document, can a model spot the
   guest's line?). Claude Sonnet spotted it 13 of 120 times (11%; chance is 12.5%), Claude Opus 25
   of 120 (21%). The options were frozen before Claude played. No document was dropped.
5. **Claude plays.** Each model answered each document once, in pick 3 and in pick 1: the same
   document, the same 8 options in a seeded shuffled order, the same instruction, no other context.
   Every answer is in `data/export/benchmark/game_runs.jsonl`. Pick 1: Claude Sonnet 57 of 120
   (48%), Claude Opus 77 of 120 (64%), chance 12.5%. Sonnet stayed at or below 85% on pick 3, the
   rule set beforehand, so the game ships pick 3.

Every quote was checked word for word against its transcript when the data was exported. That check
needs the transcripts, which are not in this repo.

## Limits

- The documents were written by Claude to contain one flaw a guest named. They are not real
  company documents.
- The open-ended test was graded by Claude. A hand-check of 20 grades agreed with the grader 90% of
  the time.
- Adding the show's principles to Claude's context raised the open-ended score by 6.7 points (95%
  range −0.8 to +14.2), which is not statistically significant at 120 documents. With the right
  principle in context, Claude caught the point on 22 of 23 documents; that is exactly 23
  documents.
- A 5-document score is a game score, not an assessment of anyone.
- Guests are quoted, not consulted. Nobody on the show has reviewed or endorsed this.
- Claude answered each document once. A rerun can land a few points either way.
- 12 of 120 clips were matched to YouTube's captions. The rest start at the transcript's timestamp
  and may start a little early or late.

## What's in this repo

| Path | What |
|---|---|
| `data/export/` | The benchmark as exported from the analysis. `game.json`: documents, options, answers, quotes, clip links, Claude's picks. `pain.json`, `how.json`. `benchmark/`: `items.jsonl` (documents), `critiques.jsonl` and `grades.jsonl` (open-ended test), `results.json`, `game_options.json` (frozen options and where each came from), `leak_check.json`, `game_runs.jsonl` (every Claude answer in the game), `game_results.json` |
| `data/game.json`, `data/pain.json`, `data/how.json` | What the site reads, generated from `data/export/` by `scripts/map-export.mjs` (`docs/data-contract.md`) |
| `data/episode_ideas.json` | The episode-idea lines on `/pain/` |
| `data/daily.json` | The daily's fixed order of all 120 document ids (seed 20261208; never regenerate after launch) |
| `scripts/replay_claude.py` | Replays Claude on the game from `data/export/` |
| `src/lib/` | Game logic (scoring, round drawing, share text, tally), the daily (`daily.js`: day number, schedule, countdown), challenge links (`challenge.js`: the code, the verdict), the leaderboard (`board.js`: catch rate, order, Claude's rows, names, tokens; `board-html.js`: its rows), data checks, clip times, config (`HOST`) |
| `src/client/app.js` | The game in the browser |
| `src/client/leaderboard.js` | Marks the player's own row on `/leaderboard/` |
| `src/build/pages.js` | HTML for `/`, `/how/`, `/pain/` and the `/leaderboard/` shell |
| `src/worker.js` | Cloudflare Worker: static assets (the game page also at `/daily/`, and at `/c/<code>` with the challenge's link preview), `GET /api/counts`, `POST /api/answer`, `POST /api/player`, `GET /api/leaderboard`, and `/leaderboard/` rendered with the board |
| `migrations/` | D1 schema: `doc_counts` (the live count), `players` and `answers` (the leaderboard) |
| `scripts/` | `build.mjs`, `serve.mjs` (local server running the real Worker in Node), `live-check.mjs`, `sweep-docs.mjs`, `capture.mjs` (screenshot matrix), `cls.mjs` (layout shift while fonts load), `screens.mjs`, `og.mjs`, `entry-images.mjs` + `gif-frames.mjs` (stills and GIF frames for posts, never the first document) |
| `static/fonts/` | Inter and Oswald, self-hosted (SIL Open Font License, licence files beside them); no font or script requests to third parties |
| `test/`, `e2e/` | Unit, build, Worker and number-traceability tests; headless end-to-end tests |
| `fixtures/` | Made-up data for development (`"fixture": true`); a production build refuses it |
| `docs/screens/` | Screenshots of every step and page at 390 and 1440 px |

Not in this repo: the transcripts, and any bulk dump of quotes. Quotes appear only where the site
shows them, each with the guest's name and a link to the moment in the episode.

## Rerun it

Node 24 and Python 3.

```bash
npm install
node scripts/map-export.mjs      # data/export/ → data/*.json (--check verifies they match)
npm run build                    # dist/ from data/; stops on any failed data check or fixture data
npm test                         # unit, build, Worker and number-traceability tests
npx playwright install chromium
npm run test:e2e                 # headless end-to-end tests on fixtures
node scripts/serve.mjs           # http://127.0.0.1:4780: the real Worker in Node with a local D1
node scripts/sweep-docs.mjs      # every document, every step, 390 and 1280 px: no sideways scroll,
                                 # no reveal-map line crossing a label
```

Replay Claude on the game with the [Claude Code](https://docs.claude.com/en/docs/claude-code) CLI
and whatever login it has:

```bash
python3 scripts/replay_claude.py --model sonnet --format pick3 --limit 10
python3 scripts/replay_claude.py --model opus --format pick1
```

It writes `replay/<model>_<format>.jsonl` and prints its score next to the recorded one.

`test/numbers.test.js` guards the copy. It rebuilds the site, recounts each number on `/`, `/how/`
and `/pain/` from the raw files (`game_runs.jsonl`, `grades.jsonl`, `leak_check.json`,
`results.json`, `pain.json`), and fails on any mismatch, or on any number on `/` or `/how/` it can't
trace.

## Deploy

A Cloudflare Worker serving `dist/` with one D1 table for the live count, on the custom domain
`taste.elier.ai` (`workers_dev = false`; never use a workers.dev address for this site).

```bash
npx wrangler d1 migrations apply taste --remote
npm run build && npx wrangler deploy
node scripts/live-check.mjs      # real rounds at 390 and 1280 px, the count, the count endpoint down
node scripts/live-daily-challenge.mjs  # one daily (390 px), its challenge link played (1440 px), the
                                       # /c/ link preview, a bad code; 10 answers, never joins the board
```

**Live count:** `COUNTS = "on"` in `wrangler.toml`. Set `"off"` and redeploy to stop counting; the
game keeps working and hides the percentages, and it does the same on its own if D1 or the endpoint
fails. A document shows "N% of players caught this" once it has 30 answers. Stored: `doc_counts
(doc_id, answered, caught)` and nothing else. No cookies, accounts, IP addresses or timestamps.
`POST /api/answer` accepts same-origin posts for known documents only, bodies under 200 bytes, and
goes through the Workers rate limiter (20 per minute per client, held in Cloudflare's edge memory,
never stored by the site). Worker logs are off.

**Leaderboard:** `BOARD = "on"` in `wrangler.toml` (`"off"` hides it; the game plays as before, and
it does the same on its own if D1 or the API fails: the board page says "Leaderboard unavailable").
Joining is optional: a player enters 3 arcade initials (A-Z, not unique, a small blocklist of
offensive combinations). The browser makes a random 32-byte token and keeps it in `localStorage`;
the token, not the initials, identifies the player. The server stores `players (id, token_hash =
sha256(token), name = the initials, created_at)` and `answers (player_id, doc_id, picks, caught,
answered_at)`. No IP addresses, no cookies, no email.

- `POST /api/player {token, initials, history}` joins (or, with a known token, changes the
  initials). `history` is the browser's earlier answers (`{doc, picks}`); the Worker re-scores each.
- `POST /api/answer {doc, picks, token?}` is the count endpoint; with a token the answer also goes on
  the player's record. The Worker works out `caught` from the picks and its own answer key (the
  deploy's `data/game.json`); a `caught` flag from the browser is ignored. Exactly 3 valid option
  ids; each document counts once per player (first answer wins); an answer less than 15 s after the
  same player's previous one gets a 429. Same origin check and rate limit as before.
- `GET /api/leaderboard?me=<token>`: the top 100 with Claude's two rows, how many players rank above
  Claude Opus, and the asking player's rank even outside the top 100. The board is cached 30 s per
  Worker instance; the asking player's own numbers are always read fresh.

Delete a player (initials and answers). Initials are not unique, so pick the row by initials and
`created_at` (ms), listed with `npx wrangler d1 execute taste --remote --command "SELECT id, name,
created_at FROM players WHERE name = 'JAN'"`:

```bash
npx wrangler d1 execute taste --remote --command "DELETE FROM answers WHERE player_id IN (SELECT id FROM players WHERE name = 'JAN' AND created_at = 1796400000000); DELETE FROM players WHERE name = 'JAN' AND created_at = 1796400000000;"
```

**Moving to another domain:** set `HOST` in `src/lib/config.js` and add the old host to
`LEGACY_HOSTS`; add a route for the new host in `wrangler.toml` and keep the old one; build and
deploy. The Worker 301s old-host requests to the same path on the new host.

## Credit

Quotes, clips and the guests' points are from
[The Growth Podcast with Aakash Gupta](https://www.news.aakashg.com), using the transcripts at
[aakashg/growth-podcast-transcripts](https://github.com/aakashg/growth-podcast-transcripts).
Every quote on the site names the guest and links to the moment they said it.

Not affiliated with or endorsed by the podcast, its guests or Anthropic.
