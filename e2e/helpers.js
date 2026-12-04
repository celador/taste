import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";

export const built = () => JSON.parse(readFileSync(new URL("../dist/data/game.json", import.meta.url)));

// The same game in pick-1 format: Claude keeps its first pick.
export function asPick1(game) {
  const g = structuredClone(game);
  g.format = "pick1";
  g.pick_count = 1;
  g.chance = 0.125;
  for (const d of g.docs) {
    for (const m of Object.keys(g.models)) {
      d.claude[m].picks = d.claude[m].picks.slice(0, 1);
      d.claude[m].hit = d.claude[m].picks[0] === d.answer;
    }
  }
  return g;
}

export async function blockYouTube(page) {
  await page.route(/youtube(-nocookie)?\.com|ytimg\.com|googlevideo\.com/, (r) => r.abort());
}

export async function startFresh(page) {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.goto("/");
  await expect(page.locator("#start")).toBeEnabled();
  await page.locator("#start").click();
  // Phones start on the read step; at 1000 px and wider the document sits beside the options.
  await expect(page.locator("#app")).toHaveAttribute("data-step", /^(read|pick)$/);
}

// Phones: read → pick. Wide screens are already on pick.
export async function toPick(page) {
  if ((await page.locator("#app").getAttribute("data-step")) === "read") await page.locator("#to-pick").click();
  await expect(page.locator("#app")).toHaveAttribute("data-step", "pick");
}

export const currentDocId = (page) => page.locator("#app").getAttribute("data-doc-id");

// Play the doc on screen. catchIt: include the answer in the picks or not. Returns the picks.
export async function playDoc(page, game, catchIt) {
  const id = await currentDocId(page);
  const doc = game.docs.find((d) => d.id === id);
  await expect(page.locator(".fictional")).toHaveText("Fictional, written for this test");
  await toPick(page);
  const others = doc.options.map((o) => o.id).filter((o) => o !== doc.answer);
  const picks = catchIt ? [doc.answer, ...others.slice(0, game.pick_count - 1)] : others.slice(0, game.pick_count);
  for (const p of picks) await page.locator(`[data-option-id="${p}"]`).click();
  await expect(page.locator("#lock")).toBeEnabled();
  await page.locator("#lock").click();
  await expect(page.locator("#app")).toHaveAttribute("data-step", "reveal");
  return { doc, picks };
}

export async function noSidewaysScroll(page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over, `page is ${over}px wider than the viewport`).toBeLessThanOrEqual(0);
}
