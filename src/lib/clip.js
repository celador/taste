// YouTube clip links: video id + start second, for the link and the embedded player.

function seconds(t) {
  if (!t) return 0;
  if (/^\d+s?$/.test(t)) return parseInt(t, 10);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (!m) return 0;
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
}

export function parseClip(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  let id = null;
  if (/(^|\.)youtube\.com$/.test(u.hostname)) id = u.searchParams.get("v");
  else if (u.hostname === "youtu.be") id = u.pathname.slice(1);
  if (!id || !/^[\w-]{6,}$/.test(id)) return null;
  const start = seconds(u.searchParams.get("t") || u.searchParams.get("start"));
  return {
    id,
    start,
    watchUrl: url,
    embedUrl: `https://www.youtube-nocookie.com/embed/${id}?start=${start}&rel=0`,
  };
}

export function formatTime(total) {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
