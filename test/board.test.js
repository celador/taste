import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createHash, webcrypto } from "node:crypto";
import {
  MIN_DOCS, compareRows, buildBoard, claudeRows, headline, cleanName, scorePicks, answerKey, needed, neededText,
  rankLine, pct, newToken, hashToken, TOKEN_RE,
} from "../src/lib/board.js";
import { roundHits, shareText, scoreRound } from "../src/lib/game.js";

const game = JSON.parse(readFileSync(new URL("../fixtures/game.json", import.meta.url)));
const P = (id, caught, answered, qualified_at = id) => ({ id, name: `p${id}`, caught, answered, qualified_at });
const claude = [
  { claude: "sonnet", name: "Claude Sonnet", answered: 120, caught: 78, qualified_at: 0 },
  { claude: "opus", name: "Claude Opus", answered: 120, caught: 92, qualified_at: 0 },
];

describe("catch rate and order", () => {
  it("rate is caught / answered, shown as a whole percent", () => {
    expect(pct({ caught: 92, answered: 120 })).toBe("77%");
    expect(pct({ caught: 7, answered: 10 })).toBe("70%");
    expect(pct({ caught: 0, answered: 0 })).toBe("0%");
  });

  it("higher rate first; equal rates compare exactly (2/3 = 4/6)", () => {
    expect(compareRows(P(1, 9, 10), P(2, 8, 10))).toBeLessThan(0);
    expect(compareRows(P(1, 4, 6), P(2, 2, 3))).toBeLessThan(0); // tie on rate, more answered wins
  });

  it("tie on rate: more documents first, then whoever qualified first", () => {
    const rows = [P(1, 8, 10, 500), P(2, 16, 20, 900), P(3, 8, 10, 100)].sort(compareRows);
    expect(rows.map((r) => r.id)).toEqual([2, 3, 1]);
  });

  it("the minimum is 10 documents; needed() counts down to it", () => {
    expect(MIN_DOCS).toBe(10);
    expect(needed(0)).toBe(10);
    expect(needed(7)).toBe(3);
    expect(needed(12)).toBe(0);
    expect(neededText(9)).toBe("1 more document to join the leaderboard");
    expect(neededText(5)).toBe("5 more documents to join the leaderboard");
  });
});

describe("buildBoard", () => {
  it("ranks players, slots Claude's pinned rows in by rate, counts players ahead of Opus", () => {
    const players = [P(1, 10, 10), P(2, 7, 10), P(3, 8, 10), P(4, 3, 10)];
    const b = buildBoard({ players, claude, meId: 3 });
    expect(b.rows.map((r) => r.claude || r.name)).toEqual(["p1", "p3", "opus", "p2", "sonnet", "p4"]);
    expect(b.rows.filter((r) => r.rank).map((r) => r.rank)).toEqual([1, 2, 3, 4]);
    expect(b.ahead).toBe(2);
    expect(b.me).toEqual({ rank: 2, name: "p3", answered: 10, caught: 8, me: true });
    expect(b.rows.find((r) => r.name === "p3").me).toBe(true);
  });

  it("a tie with Opus on rate and documents goes to Opus (it got there first)", () => {
    const b = buildBoard({ players: [P(1, 92, 120, 5)], claude });
    expect(b.rows.map((r) => r.claude || r.name)).toEqual(["opus", "p1", "sonnet"]);
    expect(b.ahead).toBe(0);
  });

  it("top 100 only; the player's own rank comes back even outside it; Claude rows always shown", () => {
    const players = Array.from({ length: 150 }, (_, i) => P(i + 1, 10, 10));
    players.push(P(999, 1, 10));
    const b = buildBoard({ players, claude, meId: 999 });
    expect(b.rows.filter((r) => !r.claude)).toHaveLength(100);
    expect(b.rows.filter((r) => r.claude)).toHaveLength(2);
    expect(b.total).toBe(151);
    expect(b.me.rank).toBe(151);
  });

  it("headline", () => {
    expect(headline({ ahead: 0, bench: "opus" })).toEqual({ lead: "Nobody has", mark: "passed Claude Opus yet" });
    expect(headline({ ahead: 1, bench: "opus" })).toEqual({ lead: "1 player is", mark: "out-judging Claude Opus" });
    expect(headline({ ahead: 12, bench: "opus" })).toEqual({ lead: "12 players are", mark: "out-judging Claude Opus" });
  });
});

describe("Claude's rows come from the data", () => {
  it("counted from each doc's frozen picks, checked against the summary", () => {
    const rows = claudeRows(game);
    for (const r of rows) {
      expect(r.answered).toBe(game.docs.length);
      expect(r.caught).toBe(game.summary[r.claude].hits);
    }
  });
  it("a summary that disagrees with the picks throws", () => {
    const g = structuredClone(game);
    g.summary.opus.hits += 1;
    expect(() => claudeRows(g)).toThrow(/opus/);
  });
});

describe("scoring picks on the server", () => {
  const key = answerKey(game);
  const d = game.docs[0];
  const others = d.options.map((o) => o.id).filter((o) => o !== d.answer);
  it("caught when the picks include the guest's point", () => {
    expect(scorePicks(key, 3, d.id, [others[0], d.answer, others[1]])).toEqual({ ok: true, caught: true });
    expect(scorePicks(key, 3, d.id, others.slice(0, 3))).toEqual({ ok: true, caught: false });
  });
  it("exactly 3 distinct real options of a known doc", () => {
    for (const picks of [others.slice(0, 2), others.slice(0, 4), [others[0], others[0], others[1]], [others[0], others[1], "zz"], null]) {
      expect(scorePicks(key, 3, d.id, picks).ok).toBe(false);
    }
    expect(scorePicks(key, 3, "E999", others.slice(0, 3)).ok).toBe(false);
    expect(scorePicks(key, 3, "__proto__", others.slice(0, 3)).ok).toBe(false);
  });
});

describe("display names", () => {
  it("2-24 characters of letters, digits, _, - and spaces; trimmed and collapsed", () => {
    expect(cleanName("  ada   lovelace  ")).toEqual({ ok: true, name: "ada lovelace", key: "ada lovelace" });
    expect(cleanName("John-A_Nelson 2")).toMatchObject({ ok: true, key: "john-a_nelson 2" });
    expect(cleanName("Zoë Ñandú")).toMatchObject({ ok: true });
    expect(cleanName("ab").ok).toBe(true);
    expect(cleanName("tab\there").name).toBe("tab here");
    expect(cleanName("x".repeat(24)).ok).toBe(true);
    for (const bad of ["a", "", "   ", "x".repeat(25), "a.b", "a@b", "<script>", "🙂🙂", "zero\u200bwidth"]) {
      expect(cleanName(bad).ok, bad).toBe(false);
    }
  });
  it("blocks a basic list of slurs and swears, with digit swaps, without catching ordinary names", () => {
    for (const bad of ["fuck", "F_U_C_K", "sh1t", "big dick", "b1tch", "Nazi", "puta madre"]) expect(cleanName(bad).ok, bad).toBe(false);
    for (const ok of ["Hancock", "grapefruit", "Kshitij", "therapist", "Dickens", "Scott", "computable", "Vergara", "spicy"]) {
      expect(cleanName(ok).ok, ok).toBe(true);
    }
  });
  it("Claude's names are reserved", () => {
    expect(cleanName("Claude Opus")).toEqual({ ok: false, error: "That name is taken." });
    expect(cleanName("not_claude")).toMatchObject({ ok: false });
  });
});

describe("tokens", () => {
  it("random 32-byte url-safe tokens", () => {
    const a = newToken(webcrypto);
    const b = newToken(webcrypto);
    expect(a).toMatch(TOKEN_RE);
    expect(a).toHaveLength(43);
    expect(a).not.toBe(b);
  });
  it("hashToken is sha256 hex", async () => {
    const t = newToken(webcrypto);
    expect(await hashToken(t, webcrypto)).toBe(createHash("sha256").update(t).digest("hex"));
  });
});

describe("live scoreboard and share text", () => {
  const docs = game.docs.slice(0, 5);
  const picks = Object.fromEntries(docs.map((d, i) => [d.id, i % 2 ? d.claude.sonnet.picks : [d.answer, ...d.options.map((o) => o.id).filter((o) => o !== d.answer).slice(0, 2)]]));
  it("counts guest points caught on the documents revealed so far", () => {
    expect(roundHits(docs, picks, ["sonnet", "opus"], 0)).toEqual({ you: 0, sonnet: 0, opus: 0 });
    const full = roundHits(docs, picks, ["sonnet", "opus"], 5);
    const s = scoreRound(docs, picks, ["sonnet", "opus"]);
    expect(full).toEqual({ you: s.player, sonnet: s.models.sonnet, opus: s.models.opus });
    expect(roundHits(docs, picks, ["sonnet", "opus"], 1).you).toBe(1);
  });
  it("the share text gains a rank line above the link", () => {
    const s = scoreRound(docs, picks, ["sonnet", "opus"]);
    const me = { rank: 3, total: 41, caught: 14, answered: 20 };
    expect(rankLine(me)).toBe("Leaderboard: #3 of 41, catching 70% of guest points");
    const lines = shareText(s, "Can you out-judge Claude?", "https://taste.elier.ai", [rankLine(me)]).split("\n");
    expect(lines.slice(-2)).toEqual(["Leaderboard: #3 of 41, catching 70% of guest points", "https://taste.elier.ai"]);
    expect(shareText(s, "Can you out-judge Claude?").split("\n")).toHaveLength(4);
  });
});
