// Every text colour on the site against the background it sits on: WCAG AA (4.5:1) for body-size text.
// Colours come from the custom properties in static/style.css, so a token change that breaks contrast fails here.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../static/style.css", import.meta.url), "utf8");
const root = /:root\s*{([\s\S]*?)}/.exec(css)[1];
const vars = Object.fromEntries([...root.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2].toLowerCase()]));
const color = (v) => (v.startsWith("#") ? v : vars[v]);

function lum(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// [text, background, where]
const PAIRS = [
  ["ink", "bg", "headlines and body on the page"],
  ["body", "bg", "meta line, lede"],
  ["muted", "bg", "footer, nav"],
  ["red-ink", "bg", "the red label 'The Taste Game / PM docs vs Claude'"],
  ["red-ink", "#ffffff", "red circled numbers on white cards"],
  ["#ffffff", "red-ink", "a picked option's filled number"],
  ["ink", "yel", "highlighted headline text and picked option text"],
  ["ink", "#ffffff", "option text, document text"],
  ["muted", "#ffffff", "document context, card notes"],
  ["faint", "#ffffff", "unpicked options in the map"],
  ["you-ink", "#ffffff", "'You' in the map and score card"],
  ["sonnet", "#ffffff", "'Sonnet' in the map and score card"],
  ["opus-ink", "#ffffff", "'Opus' in the map and score card"],
  ["you-ink", "bg", "'You' bar label on the intro card"],
  ["amber-ink", "amber", "'missed it' pill, 'What … missed' label"],
  ["body", "amber", "explanation in the amber box"],
  ["ink", "amber", "the guest's point in the amber box"],
  ["green-ink", "green", "'caught it' pill, the guest's point in the map"],
  ["green-ink", "#ffffff", "'Copied' note"],
  ["body", "green", "explanation in the green box when all three caught it"],
  ["ink", "green", "the guest's point in the green box"],
  ["blue", "#ffffff", "links on cards"],
  ["blue", "bg", "links on the page"],
  ["#ffffff", "ink", "buttons"],
  ["off-ink", "off", "disabled Lock in"],
  ["muted", "#f7f5f0", "share text box, table heads"],
];

describe("contrast: WCAG AA for every text colour", () => {
  it("reads every token it needs from style.css", () => {
    for (const [fg, bg] of PAIRS) {
      expect(color(fg), fg).toMatch(/^#[0-9a-f]{6}$/);
      expect(color(bg), bg).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
  for (const [fg, bg, where] of PAIRS) {
    it(`${fg} on ${bg} (${where})`, () => {
      expect(ratio(color(fg), color(bg))).toBeGreaterThanOrEqual(4.5);
    });
  }
});
