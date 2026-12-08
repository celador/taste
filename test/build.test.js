import { describe, it, expect, beforeAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, cpSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const tmp = () => mkdtempSync(join(process.env.TMPDIR || tmpdir(), "taste-build-"));
const build = (args) =>
  spawnSync(process.execPath, ["scripts/build.mjs", ...args], { cwd: root, encoding: "utf8" });

describe("production build", () => {
  it("refuses fixture data", () => {
    const out = tmp();
    const r = build(["--data", "fixtures", "--mode", "prod", "--out", out]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/fixture/i);
    expect(existsSync(join(out, "index.html"))).toBe(false);
  });

  it("refuses data that fails the checks", () => {
    const data = tmp();
    cpSync(join(root, "fixtures"), data, { recursive: true });
    const g = JSON.parse(readFileSync(join(data, "game.json")));
    g.docs[0].options.pop();
    writeFileSync(join(data, "game.json"), JSON.stringify(g));
    const r = build(["--data", data, "--mode", "dev", "--out", tmp()]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/E107.*8 options/);
  });
});

describe("dev build from fixtures", () => {
  let out;
  const page = (p) => readFileSync(join(out, p), "utf8");
  beforeAll(() => {
    out = tmp();
    const r = build(["--data", "fixtures", "--mode", "dev", "--out", out]);
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("writes every page", () => {
    for (const p of ["index.html", "how/index.html", "pain/index.html", "data/game.json",
      "static/client/app.js", "static/lib/game.js", "static/style.css", "static/og.png", "_headers"]) {
      expect(existsSync(join(out, p)), p).toBe(true);
    }
  });

  it("ships documents as HTML, not markdown", () => {
    const g = JSON.parse(page("data/game.json"));
    expect(g.docs[0].body_md).toBeUndefined();
    expect(g.docs[0].body_html).toMatch(/<h2[^>]*>Ledgerly Tax Estimates/);
    expect(g.docs[0].body_html).toMatch(/<div class="table-wrap"><table>/);
  });

  it("ships the daily order from daily.json and puts both choices on the intro", () => {
    const g = JSON.parse(page("data/game.json"));
    const d = JSON.parse(readFileSync(join(root, "fixtures/daily.json")));
    expect(g.daily).toEqual({ start: "2026-12-08", order: d.order });
    const html = page("index.html");
    expect(html).toMatch(/<button class="btn primary" id="daily" type="button" disabled>Play today's 5 \(Daily #<span class="dn"><\/span>\)<\/button>/);
    expect(html).toMatch(/<button class="btn ghost" id="start" type="button" disabled>Random round<\/button>/);
    expect(html).toContain(String(Date.UTC(2026, 11, 8)));
  });

  it("stops on a daily order that doesn't cover every document", () => {
    const data = tmp();
    cpSync(join(root, "fixtures"), data, { recursive: true });
    const d = JSON.parse(readFileSync(join(data, "daily.json")));
    d.order = d.order.slice(1);
    writeFileSync(join(data, "daily.json"), JSON.stringify(d));
    const r = build(["--data", data, "--mode", "dev", "--out", tmp()]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/daily: .* is missing from the order/);
  });

  it("shows the fixture banner", () => {
    for (const p of ["index.html", "how/index.html", "pain/index.html"]) expect(page(p)).toMatch(/class="fixture-banner"/);
  });

  it("names the product The Taste Game in every title, preview and header, never a bare 'Taste:'", () => {
    for (const p of ["index.html", "how/index.html", "pain/index.html"]) {
      const html = page(p);
      const title = /<title>([^<]*)<\/title>/.exec(html)[1];
      const og = /<meta property="og:title" content="([^"]*)">/.exec(html)[1];
      const tw = /<meta name="twitter:title" content="([^"]*)">/.exec(html)?.[1];
      for (const t of [title, og, tw]) {
        expect(t, p).toMatch(/^The Taste Game: /);
        expect(t, p).not.toMatch(/^Taste:/);
      }
      expect(html).toMatch(/<header[^>]*>[\s\S]*The Taste Game[\s\S]*<\/header>/);
      expect(/<footer[^>]*>[\s\S]*<\/footer>/.exec(html)[0]).toMatch(/The Taste Game/);
      expect(html).not.toMatch(/>Taste</);
    }
    expect(page("index.html")).toMatch(/<title>The Taste Game: 5 PM docs\. Can you out-judge Claude\?<\/title>/);
    expect(page("how/index.html")).toMatch(/<title>The Taste Game: how we measured Claude against the show&#39;s guests<\/title>/);
    expect(page("pain/index.html")).toMatch(/<title>The Taste Game: the Pain Index\. What \d+ episodes of the show say hurts<\/title>/);
  });

  it("has link previews on every page", () => {
    for (const p of ["index.html", "how/index.html", "pain/index.html"]) {
      const html = page(p);
      expect(html).toMatch(/<meta property="og:title" content="[^"]+">/);
      expect(html).toMatch(/<meta property="og:description" content="[^"]+">/);
      expect(html).toMatch(/<meta property="og:image" content="https:\/\/taste\.elier\.ai\/static\/og\.png">/);
    }
  });

  it("carries the credit line, link and disclaimer on every page", () => {
    for (const p of ["index.html", "how/index.html", "pain/index.html"]) {
      const html = page(p);
      expect(html).toMatch(/<a href="https:\/\/www\.news\.aakashg\.com"[^>]*>From The Growth Podcast with Aakash Gupta<\/a>/);
      expect(html).toMatch(/Not affiliated with or endorsed by the podcast, its guests or Anthropic/);
    }
  });

  it("never prints a workers.dev address", () => {
    for (const p of ["index.html", "how/index.html", "pain/index.html", "static/client/app.js"]) {
      expect(page(p)).not.toMatch(/workers\.dev/);
    }
  });

  it("/how/ wires the numbers, the model versions, all five limits and the repo", () => {
    const html = page("how/index.html");
    expect(html).toMatch(/fixture-sonnet-version/);
    expect(html).toMatch(/fixture-opus-version/);
    expect(html).toMatch(/37\.5%/); // chance for pick 3
    expect(html).toMatch(/56%/);
    expect(html).toMatch(/59%/);
    expect(html).toMatch(/22 of 23/);
    expect(html).toMatch(/71%/);
    expect(html).toMatch(/90%/);
    expect(html).toMatch(/6\.7 points/);
    expect((html.match(/<li class="limit">/g) || []).length).toBe(7);
    expect(html).toMatch(/href="https:\/\/github\.com\/celador\/taste"/);
    expect(html).not.toMatch(/undefined|NaN/);
  });

  it("/pain/ has the shift chart, ranked themes, episode ideas with clips", () => {
    const html = page("pain/index.html");
    expect(html).toMatch(/<svg[^>]*class="shift-chart"/);
    const ranks = [...html.matchAll(/data-rank="(\d+)"/g)].map((m) => +m[1]);
    expect(ranks).toEqual([1, 2, 3, 4, 5, 6]);
    expect((html.match(/class="idea"/g) || []).length).toBe(3);
    expect(html).toMatch(/a guest on the show, said/i);
    expect(html).not.toMatch(/undefined|NaN/);
  });
});
