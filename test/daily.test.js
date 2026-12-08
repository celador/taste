import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import {
  DAY_MS, DAILY_URL, dayNumber, dayDate, dailyIds, makeOrder, msToNextDay, countdown, doneText, nextText, dailyShareText, dailyRecord,
} from "../src/lib/daily.js";
import { DAILY_START } from "../src/lib/config.js";
import { checkDaily } from "../src/lib/checks.js";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const game = read("data/game.json");
const daily = read("data/daily.json");
const ids = game.docs.map((d) => d.id);
const utc = (s) => Date.parse(s);

describe("daily: day numbers (UTC days from 2026-12-08)", () => {
  it("Daily #1 is 2026-12-08 UTC, all day long", () => {
    expect(DAILY_START).toBe("2026-12-08");
    expect(dayNumber(utc("2026-12-08T00:00:00Z"))).toBe(1);
    expect(dayNumber(utc("2026-12-08T23:59:59.999Z"))).toBe(1);
    expect(dayDate(1)).toBe("2026-12-08");
  });

  it("the number changes at UTC midnight, whatever the player's time zone", () => {
    expect(dayNumber(utc("2026-12-09T00:00:00Z"))).toBe(2);
    // 21:30 on the 8th in Montevideo (UTC-3) is already the 9th in UTC.
    expect(dayNumber(utc("2026-12-08T21:30:00-03:00"))).toBe(2);
    // 08:59 on the 9th in Tokyo (UTC+9) is still the 8th in UTC.
    expect(dayNumber(utc("2026-12-09T08:59:00+09:00"))).toBe(1);
    expect(dayNumber(utc("2026-12-31T12:00:00Z"))).toBe(24);
    expect(dayNumber(utc("2027-01-01T00:00:00Z"))).toBe(25);
    expect(dayDate(25)).toBe("2027-01-01");
  });

  it("before the start counts as Daily #1", () => {
    expect(dayNumber(utc("2026-12-01T12:00:00Z"))).toBe(1);
  });

  it("dayDate is the inverse of dayNumber", () => {
    for (const n of [1, 2, 23, 24, 25, 100, 400]) expect(dayNumber(utc(`${dayDate(n)}T12:00:00Z`))).toBe(n);
  });
});

describe("daily: the schedule (data/daily.json)", () => {
  it("is the same 5 ids for everyone on a given UTC date", () => {
    const a = dailyIds(daily.order, dayNumber(utc("2026-12-10T00:00:01Z")));
    const b = dailyIds(daily.order, dayNumber(utc("2026-12-10T23:59:59Z")));
    expect(a).toEqual(b);
    expect(a).toEqual(daily.order.slice(10, 15));
    expect(new Set(a).size).toBe(5);
  });

  it("day N takes positions 5(N-1) to 5(N-1)+4 and wraps after 24 days", () => {
    expect(dailyIds(daily.order, 1)).toEqual(daily.order.slice(0, 5));
    expect(dailyIds(daily.order, 24)).toEqual(daily.order.slice(115, 120));
    expect(dailyIds(daily.order, 25)).toEqual(dailyIds(daily.order, 1));
    expect(dailyIds(daily.order, 49)).toEqual(dailyIds(daily.order, 1));
  });

  it("uses all 120 ids once per 24-day cycle", () => {
    expect(daily.order).toHaveLength(120);
    for (const start of [1, 25, 49]) {
      const cycle = Array.from({ length: 24 }, (_, i) => dailyIds(daily.order, start + i)).flat();
      expect(new Set(cycle).size).toBe(120);
      expect([...cycle].sort()).toEqual([...ids].sort());
    }
  });

  it("keeps E009 (every new player's first random document) out of Dailies #1 to #23: it is the cycle's last document", () => {
    expect(game.first_doc).toBe("E009");
    for (let n = 1; n <= 23; n++) expect(dailyIds(daily.order, n)).not.toContain("E009");
    expect(dailyIds(daily.order, 24)[4]).toBe("E009");
  });

  it("is the checked-in seeded shuffle, and the build's check passes on it", () => {
    expect(daily.order).toEqual(makeOrder(ids, game.first_doc));
    expect(checkDaily(daily, game, DAILY_START)).toEqual([]);
    const r = spawnSync(process.execPath, ["scripts/daily-order.mjs", "--check"], { cwd: root, encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("works for a data set whose size isn't a multiple of 5 (the 16-doc fixtures)", () => {
    const fx = read("fixtures/game.json");
    const fd = read("fixtures/daily.json");
    expect(checkDaily(fd, fx, DAILY_START)).toEqual([]);
    for (let n = 1; n <= 20; n++) expect(new Set(dailyIds(fd.order, n)).size).toBe(5);
    expect(dailyIds(fd.order, 4)).toEqual([...fd.order.slice(15), ...fd.order.slice(0, 4)]);
  });

  it("the check rejects a broken order", () => {
    const bad = (order, start = DAILY_START) => checkDaily({ start, order }, game, DAILY_START);
    expect(bad(daily.order.slice(1))).toEqual(expect.arrayContaining([expect.stringMatching(/missing from the order/)]));
    expect(bad([...daily.order.slice(0, 119), daily.order[0]]).join(" ")).toMatch(/duplicate/);
    expect(bad([...daily.order.slice(0, 119), "E999"]).join(" ")).toMatch(/E999 is not a doc/);
    expect(bad(["E009", ...daily.order.slice(0, 119)]).join(" ")).toMatch(/must be the last/);
    expect(bad(daily.order, "2026-12-09").join(" ")).toMatch(/start/);
    expect(checkDaily(null, game, DAILY_START)).toEqual(["daily: order missing"]);
  });
});

describe("daily: countdown, record and share text", () => {
  it("counts down to the next UTC midnight", () => {
    expect(msToNextDay(utc("2026-12-09T18:48:00Z"))).toBe((5 * 60 + 12) * 60_000);
    expect(nextText(utc("2026-12-09T18:48:00Z"))).toBe("Next daily in 5h 12m");
    expect(msToNextDay(utc("2026-12-09T00:00:00Z"))).toBe(DAY_MS);
    expect(countdown(12 * 60_000)).toBe("12m");
    expect(countdown(1)).toBe("1m");
    expect(countdown(60 * 60_000)).toBe("1h 0m");
    expect(countdown(59 * 60_000 + 1)).toBe("1h 0m");
  });

  const score = {
    total: 5, player: 3, models: { sonnet: 3, opus: 4 },
    perDoc: [true, false, true, true, false].map((caught, i) => ({ id: `E00${i}`, caught })),
  };

  it("keeps a small record per day", () => {
    const rec = dailyRecord(2, score);
    expect(rec).toEqual({ n: 2, caught: 3, total: 5, perDoc: [1, 0, 1, 1, 0], models: { sonnet: 3, opus: 4 } });
    expect(doneText(2, rec)).toBe("Daily #2 done: 3 of 5.");
  });

  it("share text: Daily #N, the squares, the score line, the /daily/ link", () => {
    expect(DAILY_URL).toBe("https://taste.elier.ai/daily/");
    expect(dailyShareText(score, 7)).toBe(
      "The Taste Game Daily #7\n🟩🟥🟩🟩🟥\nI caught 3 of 5. Claude Sonnet caught 3. Claude Opus caught 4.\nhttps://taste.elier.ai/daily/",
    );
  });
});
