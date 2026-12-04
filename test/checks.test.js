import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { checkGame, checkPain, checkHow, checkProduction } from "../src/lib/checks.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../fixtures/${f}`, import.meta.url)));
const clone = (o) => structuredClone(o);

describe("checkGame", () => {
  it("passes the fixture", () => {
    expect(checkGame(load("game.json"))).toEqual([]);
  });

  it("fails when a doc has fewer than 8 options", () => {
    const g = clone(load("game.json"));
    g.docs[1].options.pop();
    expect(checkGame(g).join("\n")).toMatch(/E000.*8 options/);
  });

  it("fails on duplicate option ids or texts", () => {
    const g = clone(load("game.json"));
    g.docs[0].options[1].id = g.docs[0].options[0].id;
    g.docs[2].options[3].text = g.docs[2].options[2].text;
    const out = checkGame(g).join("\n");
    expect(out).toMatch(/E107.*distinct/);
    expect(out).toMatch(/E001.*distinct/);
  });

  it("fails when the answer is not exactly one real option", () => {
    const g = clone(load("game.json"));
    g.docs[0].answer = "z";
    g.docs[1].answer = ["a", "b"];
    const out = checkGame(g).join("\n");
    expect(out).toMatch(/E107.*answer/);
    expect(out).toMatch(/E000.*answer/);
  });

  it("fails when a reveal lacks guest, quote or link", () => {
    const g = clone(load("game.json"));
    g.docs[0].guest = "";
    g.docs[1].quote = " ";
    g.docs[2].clip_url = "not a url";
    const out = checkGame(g).join("\n");
    expect(out).toMatch(/E107.*guest/);
    expect(out).toMatch(/E000.*quote/);
    expect(out).toMatch(/E001.*clip_url/);
  });

  it("fails when a Claude pick is not a real option, or the count is wrong", () => {
    const g = clone(load("game.json"));
    g.docs[0].claude.sonnet.picks = ["a", "c", "q"];
    g.docs[1].claude.opus.picks = ["a", "b"];
    const out = checkGame(g).join("\n");
    expect(out).toMatch(/E107.*sonnet.*q/);
    expect(out).toMatch(/E000.*opus.*3 picks/);
  });

  it("fails when a Claude hit flag disagrees with its picks", () => {
    const g = clone(load("game.json"));
    g.docs[0].claude.sonnet.hit = !g.docs[0].claude.sonnet.hit;
    expect(checkGame(g).join("\n")).toMatch(/E107.*sonnet.*hit/);
  });

  it("fails when the summary does not match the docs", () => {
    const g = clone(load("game.json"));
    g.summary.sonnet.hits += 1;
    g.summary.n_docs = 99;
    const out = checkGame(g).join("\n");
    expect(out).toMatch(/summary.*sonnet/);
    expect(out).toMatch(/n_docs/);
  });

  it("fails when first_doc is unknown, pick_count is odd, or the tagline is missing", () => {
    const g = clone(load("game.json"));
    g.first_doc = "E999";
    g.pick_count = 2;
    g.tagline = "";
    const out = checkGame(g).join("\n");
    expect(out).toMatch(/first_doc/);
    expect(out).toMatch(/pick_count/);
    expect(out).toMatch(/tagline/);
  });

  it("fails on an option longer than 12 words", () => {
    const g = clone(load("game.json"));
    g.docs[0].options[0].text = "one two three four five six seven eight nine ten eleven twelve thirteen";
    expect(checkGame(g).join("\n")).toMatch(/E107.*12 words/);
  });

  it("accepts a pick-1 game", () => {
    const g = clone(load("game.json"));
    g.format = "pick1";
    g.pick_count = 1;
    g.chance = 0.125;
    for (const d of g.docs) {
      for (const m of Object.keys(g.models)) {
        d.claude[m].picks = d.claude[m].picks.slice(0, 1);
        d.claude[m].hit = d.claude[m].picks.includes(d.answer);
      }
    }
    for (const m of Object.keys(g.models)) {
      g.summary[m].hits = g.docs.filter((d) => d.claude[m].hit).length;
    }
    expect(checkGame(g)).toEqual([]);
  });
});

describe("checkPain", () => {
  it("passes the fixture", () => {
    expect(checkPain(load("pain.json"))).toEqual([]);
  });

  it("fails when a theme lacks quotes or a quote lacks a link", () => {
    const p = clone(load("pain.json"));
    p.themes[0].quotes = [];
    p.themes[1].quotes[0].link = "";
    const out = checkPain(p).join("\n");
    expect(out).toMatch(/ai_job_fear.*quote/);
    expect(out).toMatch(/eval_confusion.*link/);
  });

  it("fails when family shares do not line up with halves", () => {
    const p = clone(load("pain.json"));
    p.families[0].shares.pop();
    expect(checkPain(p).join("\n")).toMatch(/career.*shares/);
  });

  it("fails when an unanswered item points at an unknown theme", () => {
    const p = clone(load("pain.json"));
    p.unanswered[0].theme = "nope";
    expect(checkPain(p).join("\n")).toMatch(/unanswered.*nope/);
  });
});

describe("checkHow", () => {
  it("passes the fixture", () => {
    expect(checkHow(load("how.json"))).toEqual([]);
  });

  it("fails on a missing number", () => {
    const h = clone(load("how.json"));
    delete h.grader_agreement;
    expect(checkHow(h).join("\n")).toMatch(/grader_agreement/);
  });
});

describe("checkProduction", () => {
  it("refuses any file flagged as a fixture", () => {
    const out = checkProduction({ "game.json": { fixture: true }, "pain.json": {} });
    expect(out.join("\n")).toMatch(/game\.json.*fixture/);
  });

  it("accepts real data", () => {
    expect(checkProduction({ "game.json": {}, "pain.json": {}, "how.json": { fixture: false } })).toEqual([]);
  });
});
