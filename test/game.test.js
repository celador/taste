import { describe, it, expect } from "vitest";
import {
  isCaught, scoreRound, drawRound, shuffle, togglePick, descriptor, scoreLine, shareText, tally, seededRng,
} from "../src/lib/game.js";
import { HOST, SITE_URL, ROUND_SIZE } from "../src/lib/config.js";

const doc = (id, answer, sonnet, opus, type_label = "PRD") => ({
  id, answer, type_label,
  claude: { sonnet: { picks: sonnet, hit: sonnet.includes(answer) }, opus: { picks: opus, hit: opus.includes(answer) } },
});
const MODELS = ["sonnet", "opus"];

describe("config", () => {
  it("keeps the host in one constant", () => {
    expect(HOST).toBe("taste.elier.ai");
    expect(SITE_URL).toBe("https://taste.elier.ai");
    expect(ROUND_SIZE).toBe(5);
  });
});

describe("scoring", () => {
  it("pick 3: caught when the answer is among the picks", () => {
    const d = doc("E1", "c", ["a"], ["b"]);
    expect(isCaught(d, ["a", "c", "f"])).toBe(true);
    expect(isCaught(d, ["a", "b", "f"])).toBe(false);
  });

  it("pick 1: caught only when the single pick is the answer", () => {
    const d = doc("E1", "c", ["a"], ["b"]);
    expect(isCaught(d, ["c"])).toBe(true);
    expect(isCaught(d, ["a"])).toBe(false);
  });

  it("scores a round for the player and each model from the docs played", () => {
    const docs = [
      doc("E1", "a", ["a", "b", "c"], ["d", "e", "f"]),
      doc("E2", "b", ["a", "b", "c"], ["a", "b", "c"]),
      doc("E3", "c", ["d", "e", "f"], ["c", "d", "e"]),
      doc("E4", "d", ["a", "b", "c"], ["e", "f", "g"]),
      doc("E5", "e", ["e", "f", "g"], ["a", "b", "c"]),
    ];
    const picks = { E1: ["a", "g", "h"], E2: ["c", "d", "e"], E3: ["c", "a", "b"], E4: ["d", "a", "b"], E5: ["a", "b", "c"] };
    const s = scoreRound(docs, picks, MODELS);
    expect(s.total).toBe(5);
    expect(s.player).toBe(3);
    expect(s.models).toEqual({ sonnet: 3, opus: 2 });
    expect(s.perDoc.map((p) => p.caught)).toEqual([true, false, true, true, false]);
  });

  it("scores a pick-1 round", () => {
    const docs = [doc("E1", "a", ["a"], ["b"]), doc("E2", "b", ["a"], ["b"])];
    const s = scoreRound(docs, { E1: ["a"], E2: ["a"] }, MODELS);
    expect(s.player).toBe(1);
    expect(s.models).toEqual({ sonnet: 1, opus: 1 });
  });
});

describe("drawRound", () => {
  const ids = ["E107", "E0", "E1", "E2", "E3", "E4", "E5", "E6"];

  it("starts a first round with first_doc", () => {
    for (let seed = 1; seed < 30; seed++) {
      const r = drawRound({ docIds: ids, seen: [], firstDoc: "E107", firstRound: true, rng: seededRng(seed) });
      expect(r[0]).toBe("E107");
      expect(r).toHaveLength(ROUND_SIZE);
      expect(new Set(r).size).toBe(ROUND_SIZE);
    }
  });

  it("draws only unseen docs when there are enough", () => {
    const seen = ["E107", "E0", "E1"];
    for (let seed = 1; seed < 30; seed++) {
      const r = drawRound({ docIds: ids, seen, firstDoc: "E107", firstRound: false, rng: seededRng(seed) });
      expect(r).toHaveLength(5);
      expect(r.some((id) => seen.includes(id))).toBe(false);
    }
  });

  it("fills from seen docs, without repeats, when unseen run out", () => {
    const seen = ["E107", "E0", "E1", "E2", "E3", "E4"];
    const r = drawRound({ docIds: ids, seen, firstDoc: "E107", firstRound: false, rng: seededRng(7) });
    expect(r).toHaveLength(5);
    expect(new Set(r).size).toBe(5);
    expect(r.slice(0, 2).sort()).toEqual(["E5", "E6"]);
  });

  it("does not force first_doc after the first round", () => {
    const starts = new Set();
    for (let seed = 1; seed < 40; seed++) {
      starts.add(drawRound({ docIds: ids, seen: [], firstDoc: "E107", firstRound: false, rng: seededRng(seed) })[0]);
    }
    expect(starts.size).toBeGreaterThan(1);
  });
});

describe("shuffle", () => {
  it("returns every item once and leaves the input alone", () => {
    const a = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const s = shuffle(a, seededRng(3));
    expect([...s].sort()).toEqual(a);
    expect(a).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
  });

  it("produces different orders for different seeds", () => {
    const a = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const orders = new Set([1, 2, 3, 4, 5].map((s) => shuffle(a, seededRng(s)).join("")));
    expect(orders.size).toBeGreaterThan(1);
  });
});

describe("togglePick", () => {
  it("adds up to the limit and ignores extra picks (pick 3)", () => {
    let p = [];
    for (const id of ["a", "b", "c", "d"]) p = togglePick(p, id, 3);
    expect(p).toEqual(["a", "b", "c"]);
  });

  it("removes a pick when tapped again", () => {
    expect(togglePick(["a", "b"], "a", 3)).toEqual(["b"]);
  });

  it("switches the single pick (pick 1)", () => {
    expect(togglePick(["a"], "b", 1)).toEqual(["b"]);
  });
});

describe("text", () => {
  it("never shows the name alone, and uses the full name", () => {
    expect(descriptor(5, "Can you out-judge Claude?")).toBe("The Taste Game: 5 PM docs. Can you out-judge Claude?");
  });

  it("never starts the share text with a bare 'Taste:'", () => {
    const s = { player: 0, total: 5, models: {}, perDoc: [] };
    expect(shareText(s, "Can you out-judge Claude?")).not.toMatch(/^Taste:/);
  });

  it("writes the score line", () => {
    const s = { player: 3, total: 5, models: { sonnet: 4, opus: 3 } };
    expect(scoreLine(s, "You")).toBe("You caught 3 of 5. Claude Sonnet caught 4. Claude Opus caught 3.");
    expect(scoreLine(s, "I")).toBe("I caught 3 of 5. Claude Sonnet caught 4. Claude Opus caught 3.");
  });

  it("builds the share text: squares, score line, descriptor, link", () => {
    const s = {
      player: 3, total: 5, models: { sonnet: 4, opus: 3 },
      perDoc: [true, false, true, true, false].map((caught, i) => ({ id: `E${i}`, caught })),
    };
    expect(shareText(s, "Can you out-judge Claude?")).toBe(
      "The Taste Game: 5 PM docs. Can you out-judge Claude?\n" +
      "🟩🟥🟩🟩🟥\n" +
      "I caught 3 of 5. Claude Sonnet caught 4. Claude Opus caught 3.\n" +
      "https://taste.elier.ai",
    );
  });

  it("drops a model that is not in the data", () => {
    const s = { player: 1, total: 5, models: { sonnet: 2 }, perDoc: [] };
    expect(scoreLine(s, "You")).toBe("You caught 1 of 5. Claude Sonnet caught 2.");
  });
});

describe("tally", () => {
  it("counts caught of answered per doc type, in plain numbers", () => {
    const history = [
      { id: "E1", type_label: "Eval plan", caught: true },
      { id: "E2", type_label: "PRD", caught: false },
      { id: "E3", type_label: "Eval plan", caught: false },
      { id: "E4", type_label: "Eval plan", caught: true },
    ];
    expect(tally(history)).toEqual([
      { type_label: "Eval plan", caught: 2, answered: 3 },
      { type_label: "PRD", caught: 0, answered: 1 },
    ]);
  });
});
