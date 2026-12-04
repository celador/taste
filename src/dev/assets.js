// A stand-in for the Workers static-assets binding, for tests and the local dev server only.
// Mirrors html_handling = "auto-trailing-slash": /how → 307 /how/, /how/ → how/index.html.
import { readFile, stat } from "node:fs/promises";
import { join, extname, normalize } from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
};

const isFile = async (p) => (await stat(p).catch(() => null))?.isFile() ?? false;

export function staticAssets(dir) {
  return {
    async fetch(request) {
      const url = new URL(request.url);
      const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
      let file = join(dir, rel);
      if (rel.endsWith("/")) file = join(file, "index.html");
      else if (!(await isFile(file)) && (await isFile(join(file, "index.html")))) {
        return new Response(null, { status: 307, headers: { location: `${url.pathname}/${url.search}` } });
      }
      if (!(await isFile(file)) || rel.startsWith("/_headers")) return new Response("Not found", { status: 404 });
      const body = await readFile(file);
      return new Response(request.method === "HEAD" ? null : body, {
        status: 200,
        headers: { "content-type": TYPES[extname(file)] || "application/octet-stream" },
      });
    },
  };
}
