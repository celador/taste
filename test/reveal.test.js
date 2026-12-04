import { describe, it, expect } from "vitest";
import { revealHeadline, missedLabel, mapRows, viewStep, docRows, nameList } from "../src/lib/reveal.js";

const models = ["sonnet", "opus"];
const H = (you, sonnet, opus) => ({ you, sonnet, opus });

describe("revealHeadline: who caught it, who missed it", () => {
  it("you caught it, one Claude missed", () => {
    expect(revealHeadline(H(true, false, true), models)).toEqual({ lead: "You caught it.", mark: "Claude Sonnet missed it." });
  });
  it("you caught it, both Claudes missed", () => {
    expect(revealHeadline(H(true, false, false), models)).toEqual({
      lead: "You caught it.",
      mark: "Claude Sonnet and Claude Opus missed it.",
    });
  });
  it("you caught it, so did Claude", () => {
    expect(revealHeadline(H(true, true, true), models)).toEqual({ lead: "You caught it.", mark: "So did Claude." });
  });
  it("you missed it, so did Claude", () => {
    expect(revealHeadline(H(false, false, false), models)).toEqual({ lead: "You missed it.", mark: "So did Claude." });
  });
  it("you missed it, a Claude caught it", () => {
    expect(revealHeadline(H(false, false, true), models)).toEqual({ lead: "You missed it.", mark: "Claude Opus caught it." });
    expect(revealHeadline(H(false, true, true), models)).toEqual({
      lead: "You missed it.",
      mark: "Claude Sonnet and Claude Opus caught it.",
    });
  });
});

describe("missedLabel: the amber or green box", () => {
  it("names everyone who missed, you first", () => {
    expect(missedLabel(H(true, false, true), models)).toEqual({ text: "What Claude Sonnet missed", all: false });
    expect(missedLabel(H(false, false, true), models)).toEqual({ text: "What you and Claude Sonnet missed", all: false });
    expect(missedLabel(H(false, false, false), models)).toEqual({
      text: "What you, Claude Sonnet and Claude Opus missed",
      all: false,
    });
  });
  it("turns green when nobody missed", () => {
    expect(missedLabel(H(true, true, true), models)).toEqual({ text: "What all three caught", all: true });
  });
});

describe("nameList", () => {
  it("joins with commas and a final 'and'", () => {
    expect(nameList(["a"])).toBe("a");
    expect(nameList(["a", "b"])).toBe("a and b");
    expect(nameList(["a", "b", "c"])).toBe("a, b and c");
  });
});

describe("mapRows: the 'Who picked what' map", () => {
  const doc = {
    answer: "c",
    options: "abcdefgh".split("").map((id) => ({ id, text: `Option ${id}` })),
    claude: { sonnet: { picks: ["a", "b", "d"], hit: false }, opus: { picks: ["c", "a", "e"], hit: true } },
  };
  const order = ["h", "g", "f", "e", "d", "c", "b", "a"];
  const m = mapRows({ doc, order, picks: ["c", "a", "h"], models });

  it("lists the options in the player's order, numbered as on the pick screen", () => {
    expect(m.rows.map((r) => r.id)).toEqual(order);
    expect(m.rows.map((r) => r.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(m.rows[0].text).toBe("Option h");
  });

  it("marks the guest's point and who picked each option", () => {
    const c = m.rows.find((r) => r.id === "c");
    expect(c.answer).toBe(true);
    expect(c.pickedBy).toEqual(["you", "opus"]);
    expect(m.rows.find((r) => r.id === "a").pickedBy).toEqual(["you", "sonnet", "opus"]);
    expect(m.rows.find((r) => r.id === "g").pickedBy).toEqual([]);
    expect(m.rows.filter((r) => r.answer)).toHaveLength(1);
  });

  it("gives every row a screen-reader line", () => {
    expect(m.rows.find((r) => r.id === "c").sr).toBe("The guest's point. Picked by you and Claude Opus.");
    expect(m.rows.find((r) => r.id === "a").sr).toBe("Picked by you, Claude Sonnet and Claude Opus.");
    expect(m.rows.find((r) => r.id === "g").sr).toBe("Nobody picked this.");
  });

  it("draws one line per pick, thick when it hits the guest's point", () => {
    expect(m.lines).toHaveLength(9);
    expect(m.lines.filter((l) => l.who === "you").map((l) => l.option)).toEqual(["h", "c", "a"]);
    expect(m.lines.filter((l) => l.hit)).toEqual([
      { who: "you", option: "c", hit: true },
      { who: "opus", option: "c", hit: true },
    ]);
  });

  it("knows who caught it", () => {
    expect(m.hits).toEqual({ you: true, sonnet: false, opus: true });
  });
});

describe("viewStep: document and options side by side on wide screens", () => {
  it("skips the separate read step at 1000 px and wider", () => {
    expect(viewStep("read", true)).toBe("pick");
    expect(viewStep("pick", true)).toBe("pick");
  });
  it("keeps the read step on narrow screens", () => {
    expect(viewStep("read", false)).toBe("read");
    expect(viewStep("pick", false)).toBe("pick");
  });
  it("leaves reveal and done alone", () => {
    for (const w of [true, false]) {
      expect(viewStep("reveal", w)).toBe("reveal");
      expect(viewStep("done", w)).toBe("done");
    }
  });
});

describe("docRows: the score card, one row per document", () => {
  it("gives the type and who caught it", () => {
    const docs = [
      { id: "E1", type_label: "PRD", answer: "a", claude: { sonnet: { hit: true }, opus: { hit: false } } },
      { id: "E2", type_label: "Eval plan", answer: "b", claude: { sonnet: { hit: false }, opus: { hit: true } } },
    ];
    expect(docRows(docs, { E1: ["a", "c", "d"], E2: ["c", "d", "e"] }, models)).toEqual([
      { id: "E1", type_label: "PRD", hits: { you: true, sonnet: true, opus: false } },
      { id: "E2", type_label: "Eval plan", hits: { you: false, sonnet: false, opus: true } },
    ]);
  });
});
