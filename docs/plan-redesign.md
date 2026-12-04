# Redesign plan: newsletter-graphic look (t_9fc53bd1)

Spec: the approved mockup `~/Documents/Taste/designs/10-combined-light.html` and the taste file
`~/.hermes/cos/taste/taste.md`. Re-skin plus two layout changes. Rules, data, scoring, share text,
count API, numbers and copy claims stay as they are. Nothing from `designs/ref/` enters the repo.

## Decisions added 2026-12-04 (John)
- Name: **The Taste Game** everywhere it is shown (titles, OG/Twitter, header label, footer, OG image,
  share text first line via `descriptor()`, README, package.json, GitHub description). Domain, repo,
  Worker, D1, localStorage keys and paths keep "taste". Test: no title or share text starts "Taste:".
- First document: **E009**, changed at the source (`pain-index/scripts/taste_export.py`), export
  re-run and checked, `export/` copied verbatim, `map-export`. `/how/` gets one data-generated
  disclosure sentence about the shared first document and how Sonnet and Opus did on it.
- Intro headline is "5 PM docs. <mark>{tagline}</mark>"; the page title keeps the name in front.

## Logic that changes (test-first, `src/lib/reveal.js`, `test/reveal.test.js`)
- `revealHeadline(hits, models)`: the four cases from the mockup's `head` code →
  `{ lead: "You caught it." | "You missed it.", mark: "<names> missed it." | "<names> caught it." | "So did Claude." }`.
- `missedLabel(hits, models)`: "What you and Claude Sonnet missed" … or "What all three caught".
- `mapRows(doc, order, picks, models)`: the 8 options in the player's order, each with its number,
  who picked it, whether it is the guest's point, and a screen-reader line; plus one line per pick
  `{ who, option, hit }` (thick when it hits the guest's point).
- `firstStep(wide)`: "pick" at ≥1000 px (document and options side by side), "read" below.
- Contrast test (`test/contrast.test.js`): every text/background pair in `static/style.css` ≥ 4.5:1.

## Markup / style
- Shell: 6 px red bar, red spaced-caps label "The Taste Game / PM docs vs Claude" + nav, Oswald headline with
  yellow `<mark>`, white 14 px cards with 1 px line, ink buttons. Light only (`color-scheme: light`).
- Fonts: Inter (variable, 400–800) and Oswald 700, latin woff2 self-hosted in `static/fonts/` with
  OFL licences; both preloaded; `font-display: swap` plus size-matched local fallbacks.
- Pick ≥1000 px: document card left, options right (2 columns from 1200 px); phones: read step, then
  options in one column with "Read the document again" above them and a sticky count + Lock in bar.
- Reveal: headline cases, "Who picked what" map (SVG lines from element positions, redrawn on
  resize, font load and orientation change; SVG aria-hidden, each row carries who picked it as text),
  amber/green "What … missed" card with the guest's words, thumbnail, episode, "Watch from".
- Intro, score card, /how/, /pain/ in the same language; /pain/ chart palette without teal.
- OG image, favicon, docs/screens regenerated.

## Checks
- All unit, build, Worker and number tests; e2e updated only where markup changed.
- `scripts/sweep-docs.mjs`: 120 docs × read/pick/reveal × 390/1280, no sideways scroll, map lines never
  cross a label (each line's x-range sits between the player labels and the option text).
- Capture matrix 390/1440 × light/dark for every screen; deploy; live-check; push; entry images.
