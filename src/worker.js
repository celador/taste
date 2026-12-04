// The Taste Game Worker: static site from ASSETS plus the live answer count.
// The count stores, per document, answered and caught. No cookies, accounts, IPs or timestamps.
import { SITE_URL, LEGACY_HOSTS, MIN_ANSWERS_FOR_PCT } from "./lib/config.js";

const MAX_BODY = 200;
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
const empty = (status) => new Response(null, { status });

export function legacyRedirect(url, hosts = LEGACY_HOSTS) {
  if (!hosts.includes(url.hostname)) return null;
  return Response.redirect(`${SITE_URL}${url.pathname}${url.search}`, 301);
}

let docIds = null; // cached per isolate
async function knownDocs(env, url) {
  if (!docIds) {
    const r = await env.ASSETS.fetch(new Request(new URL("/data/game.json", url)));
    if (!r.ok) throw new Error("game.json missing");
    docIds = new Set((await r.json()).docs.map((d) => d.id));
  }
  return docIds;
}

async function getCounts(env) {
  if (env.COUNTS !== "on") return json({ enabled: false });
  try {
    const { results } = await env.DB.prepare(
      "SELECT doc_id, answered, caught FROM doc_counts WHERE answered >= ?1",
    ).bind(MIN_ANSWERS_FOR_PCT).all();
    const docs = {};
    for (const r of results) docs[r.doc_id] = { answered: r.answered, caught: r.caught };
    return json({ enabled: true, min: MIN_ANSWERS_FOR_PCT, docs }, 200, { "cache-control": "public, max-age=60" });
  } catch {
    return json({ enabled: false }, 503);
  }
}

async function postAnswer(request, env, url) {
  if (env.COUNTS !== "on") return empty(204);
  const origin = request.headers.get("origin");
  if (origin !== url.origin) return empty(403);
  const text = await request.text();
  if (text.length > MAX_BODY) return empty(413);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return empty(400);
  }
  if (!body || typeof body.doc !== "string" || typeof body.caught !== "boolean") return empty(400);
  if (env.ANSWER_LIMITER) {
    // The IP is only the in-memory key for the edge rate limiter; it is never stored.
    const { success } = await env.ANSWER_LIMITER.limit({ key: request.headers.get("cf-connecting-ip") || "unknown" });
    if (!success) return empty(429);
  }
  try {
    if (!(await knownDocs(env, url)).has(body.doc)) return empty(400);
    await env.DB.prepare(
      "INSERT INTO doc_counts (doc_id, answered, caught) VALUES (?1, 1, ?2) " +
        "ON CONFLICT(doc_id) DO UPDATE SET answered = answered + 1, caught = caught + excluded.caught",
    ).bind(body.doc, body.caught ? 1 : 0).run();
    return empty(204);
  } catch {
    return empty(503);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const moved = legacyRedirect(url);
    if (moved) return moved;

    if (url.pathname.startsWith("/api/")) {
      if (url.pathname === "/api/counts" && request.method === "GET") return getCounts(env);
      if (url.pathname === "/api/answer" && request.method === "POST") return postAnswer(request, env, url);
      return json({ error: "not found" }, 404);
    }

    const res = await env.ASSETS.fetch(request);
    if (res.status === 404 && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(null, { status: 302, headers: { location: "/" } });
    }
    return res;
  },
};
