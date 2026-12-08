// Challenge a friend: a short link that carries one round's 5 document ids, the challenger's result
// on each (caught or not) and, if they joined the leaderboard, their 3 initials. Nothing is stored on
// the server; the score comes from the link.
//
// The code is lowercase base 36, 11 or 14 characters:
//   5 × 2 chars  the documents' numbers (E009 → 9 → "09"), 0..1295 each
//   1 char       the 5 results as bits, document 1 in the lowest bit (0..31 → "0".."v")
//   0 or 3 chars the initials, a-z
// e.g. https://taste.elier.ai/c/163309003bdjan (E042 E111 E009 E000 E119; caught 1, 3 and 4; JAN)
// Pure functions shared by the browser, the Worker and the tests.
import { NAME, ROUND_SIZE, SITE_URL } from "./config.js";
import { cleanInitials } from "./board.js";

const ID_RE = /^E(\d{1,4})$/;
const CODE_RE = /^[0-9a-z]{11}(?:[a-z]{3})?$/;

const idNum = (id) => {
  const m = ID_RE.exec(String(id));
  return m ? Number(m[1]) : -1;
};
const numId = (n) => `E${String(n).padStart(3, "0")}`;

// ids: 5 document ids; caught: 5 booleans; initials: "JAN" or null. Returns the code, or null when
// the round can't be packed (not 5 distinct ids, or an id that isn't E + a number under 1296).
export function encodeChallenge({ ids, caught, initials = null }) {
  if (!Array.isArray(ids) || ids.length !== ROUND_SIZE || new Set(ids).size !== ROUND_SIZE) return null;
  if (!Array.isArray(caught) || caught.length !== ROUND_SIZE) return null;
  let code = "";
  for (const id of ids) {
    const n = idNum(id);
    if (n < 0 || n >= 36 * 36 || numId(n) !== id) return null;
    code += n.toString(36).padStart(2, "0");
  }
  code += caught.reduce((b, c, i) => b | (c ? 1 << i : 0), 0).toString(36);
  const ini = initials ? cleanInitials(initials) : null;
  if (ini?.ok) code += ini.initials.toLowerCase();
  return code;
}

// known: a Set (or anything with .has) of the document ids in play. Returns
// { code, ids, caught, initials } or null for anything malformed or tampered with.
export function decodeChallenge(raw, known) {
  const code = String(raw ?? "").toLowerCase();
  if (!CODE_RE.test(code)) return null;
  const ids = [];
  for (let i = 0; i < ROUND_SIZE; i++) ids.push(numId(parseInt(code.slice(2 * i, 2 * i + 2), 36)));
  if (new Set(ids).size !== ROUND_SIZE || !ids.every((id) => known.has(id))) return null;
  const bits = parseInt(code[10], 36);
  if (!(bits >= 0 && bits < 32)) return null;
  const caught = ids.map((_, i) => Boolean(bits & (1 << i)));
  let initials = null;
  if (code.length === 14) {
    const ini = cleanInitials(code.slice(11));
    if (!ini.ok) return null;
    initials = ini.initials;
  }
  return { code, ids, caught, initials };
}

export const challengeUrl = (code) => `${SITE_URL}/c/${code}`;
export const challengeCaught = (ch) => ch.caught.filter(Boolean).length;
const who = (ch) => ch.initials || "A friend";

// The intro line: "JAN caught 3 of 5. Can you beat them?"
export const challengeLine = (ch) => `${who(ch)} caught ${challengeCaught(ch)} of ${ch.ids.length}. Can you beat them?`;
// The link preview (og:title, twitter:title).
export const challengeTitle = (ch) =>
  `${who(ch)} caught ${challengeCaught(ch)} of ${ch.ids.length} on ${NAME}. Can you beat them?`;

// The score card's verdict: "You beat JAN", "JAN wins" or "Tie".
export function verdict(you, them, initials = null) {
  if (you > them) return initials ? `You beat ${initials}` : "You beat your friend";
  if (you < them) return initials ? `${initials} wins` : "Your friend wins";
  return "Tie";
}

// What navigator.share sends with the link.
export const challengeShareText = (caught, total) => `I caught ${caught} of ${total} on ${NAME}. Can you beat me?`;
