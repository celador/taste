// What the reveal and score screens say and draw. Pure functions, shared by the browser app and the tests.
import { modelName } from "./config.js";
import { isCaught } from "./game.js";

// "a", "a and b", "a, b and c"
export const nameList = (a) => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a[0] || "");

// hits: { you, [model]: bool }. The headline's second half (the Claude half) carries the highlight.
export function revealHeadline(hits, models) {
  const lead = hits.you ? "You caught it." : "You missed it.";
  const missed = models.filter((m) => !hits[m]).map(modelName);
  const caught = models.filter((m) => hits[m]).map(modelName);
  let mark;
  if (hits.you) mark = missed.length ? `${nameList(missed)} missed it.` : "So did Claude.";
  else mark = caught.length ? `${nameList(caught)} caught it.` : "So did Claude.";
  return { lead, mark };
}

export function missedLabel(hits, models) {
  const who = ["you", ...models];
  const missed = who.filter((k) => !hits[k]).map((k) => (k === "you" ? "you" : modelName(k)));
  if (!missed.length) return { text: `What ${who.length === 3 ? "all three" : `all ${who.length}`} caught`, all: true };
  return { text: `What ${nameList(missed)} missed`, all: false };
}

// The options in the player's order with who picked each, and one line per pick.
export function mapRows({ doc, order, picks, models }) {
  const who = ["you", ...models];
  const picksOf = { you: picks, ...Object.fromEntries(models.map((m) => [m, doc.claude[m].picks])) };
  const label = (k) => (k === "you" ? "you" : modelName(k));
  const rows = order.map((id, i) => {
    const pickedBy = who.filter((k) => picksOf[k].includes(id));
    const answer = id === doc.answer;
    const by = pickedBy.length ? `Picked by ${nameList(pickedBy.map(label))}.` : "Nobody picked this.";
    return {
      id,
      n: i + 1,
      text: doc.options.find((o) => o.id === id).text,
      answer,
      pickedBy,
      sr: answer ? `The guest's point. ${by}` : by,
    };
  });
  const lines = [];
  for (const k of who) for (const r of rows) if (r.pickedBy.includes(k)) lines.push({ who: k, option: r.id, hit: r.answer });
  const hits = Object.fromEntries(who.map((k) => [k, picksOf[k].includes(doc.answer)]));
  return { rows, lines, hits };
}

// At 1000 px and wider the document and the options share one screen, so "read" shows as "pick".
export const viewStep = (step, wide) => (step === "read" && wide ? "pick" : step);

export function docRows(docs, picks, models) {
  return docs.map((d) => ({
    id: d.id,
    type_label: d.type_label,
    hits: { you: isCaught(d, picks[d.id] || []), ...Object.fromEntries(models.map((m) => [m, !!d.claude[m]?.hit])) },
  }));
}
