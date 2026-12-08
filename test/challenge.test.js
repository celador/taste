import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  encodeChallenge, decodeChallenge, challengeUrl, challengeLine, challengeTitle, verdict, challengeShareText,
} from "../src/lib/challenge.js";

const game = JSON.parse(readFileSync(new URL("../data/game.json", import.meta.url)));
const known = new Set(game.docs.map((d) => d.id));
const round = { ids: ["E042", "E111", "E009", "E000", "E119"], caught: [true, false, true, true, false] };

describe("challenge code", () => {
  it("packs 5 ids, the 5 results and the initials into 14 lowercase base-36 characters", () => {
    const code = encodeChallenge({ ...round, initials: "JAN" });
    expect(code).toBe("163309003bdjan");
    expect(code).toMatch(/^[0-9a-z]+$/);
    expect(challengeUrl(code)).toBe("https://taste.elier.ai/c/163309003bdjan");
  });

  it("round-trips, with and without initials", () => {
    for (const initials of ["JAN", null]) {
      const code = encodeChallenge({ ...round, initials });
      expect(code).toHaveLength(initials ? 14 : 11);
      expect(decodeChallenge(code, known)).toEqual({ code, ids: round.ids, caught: round.caught, initials });
    }
  });

  it("round-trips every result pattern and random rounds of real ids", () => {
    const ids = [...known];
    for (let bits = 0; bits < 32; bits++) {
      const pick = Array.from({ length: 5 }, (_, i) => ids[(bits * 7 + i * 23) % ids.length]);
      const caught = pick.map((_, i) => Boolean(bits & (1 << i)));
      const code = encodeChallenge({ ids: pick, caught, initials: "ZZZ" });
      expect(decodeChallenge(code, known)).toMatchObject({ ids: pick, caught, initials: "ZZZ" });
    }
  });

  it("reads an upper-case code too (some apps capitalise links)", () => {
    const code = encodeChallenge({ ...round, initials: "JAN" });
    expect(decodeChallenge(code.toUpperCase(), known)?.ids).toEqual(round.ids);
  });

  it("leaves out initials that aren't valid leaderboard initials", () => {
    expect(encodeChallenge({ ...round, initials: "XXX" })).toHaveLength(11);
    expect(encodeChallenge({ ...round, initials: "J4" })).toHaveLength(11);
  });

  it("can't pack a round that isn't 5 distinct E-numbered ids", () => {
    expect(encodeChallenge({ ids: round.ids.slice(0, 4), caught: round.caught.slice(0, 4) })).toBeNull();
    expect(encodeChallenge({ ids: ["E042", "E042", "E009", "E000", "E119"], caught: round.caught })).toBeNull();
    expect(encodeChallenge({ ids: ["X1", "E111", "E009", "E000", "E119"], caught: round.caught })).toBeNull();
    expect(encodeChallenge({ ids: ["E1296", "E111", "E009", "E000", "E119"], caught: round.caught })).toBeNull();
    expect(encodeChallenge({ ids: round.ids, caught: [true] })).toBeNull();
  });

  it("rejects bad or tampered codes", () => {
    const good = encodeChallenge({ ...round, initials: "JAN" });
    const bad = [
      "", "abc", good.slice(0, 10), good.slice(0, 12), `${good}x`, // wrong length
      `${good.slice(0, 11)}j4n`, // initials not letters
      `${good.slice(0, 11)}xxx`, // blocked initials
      `${good.slice(0, 10)}w`, // results out of range (w = 32)
      `zz${good.slice(2)}`, // unknown id (E1295)
      `${good.slice(0, 2)}${good.slice(0, 2)}${good.slice(4)}`, // the same id twice
      "163309003bd-jan", "163309003bd jan", "../../etc/pa",
      null, undefined,
    ];
    for (const b of bad) expect(decodeChallenge(b, known), String(b)).toBeNull();
  });
});

describe("challenge wording", () => {
  const ch = decodeChallenge(encodeChallenge({ ...round, initials: "JAN" }), known);
  const anon = decodeChallenge(encodeChallenge(round), known);

  it("intro line and link preview", () => {
    expect(challengeLine(ch)).toBe("JAN caught 3 of 5. Can you beat them?");
    expect(challengeLine(anon)).toBe("A friend caught 3 of 5. Can you beat them?");
    expect(challengeTitle(ch)).toBe("JAN caught 3 of 5 on The Taste Game. Can you beat them?");
    expect(challengeTitle(anon)).toBe("A friend caught 3 of 5 on The Taste Game. Can you beat them?");
    expect(challengeShareText(4, 5)).toBe("I caught 4 of 5 on The Taste Game. Can you beat me?");
  });

  it("verdict: You beat JAN, JAN wins, Tie", () => {
    expect(verdict(4, 3, "JAN")).toBe("You beat JAN");
    expect(verdict(2, 3, "JAN")).toBe("JAN wins");
    expect(verdict(3, 3, "JAN")).toBe("Tie");
    expect(verdict(0, 0, "JAN")).toBe("Tie");
    expect(verdict(5, 0, null)).toBe("You beat your friend");
    expect(verdict(1, 2, null)).toBe("Your friend wins");
    expect(verdict(2, 2, null)).toBe("Tie");
  });
});
