// Site-wide constants. To move the site to another domain: change HOST, change the route in
// wrangler.toml, and add the old host to LEGACY_HOSTS so the Worker 301s it here.
export const HOST = "taste.elier.ai";
export const SITE_URL = `https://${HOST}`;
export const LEGACY_HOSTS = [];

export const NAME = "The Taste Game";

export const REPO_URL = "https://github.com/celador/taste";
export const PODCAST_NAME = "The Growth Podcast with Aakash Gupta";
export const PODCAST_URL = "https://www.news.aakashg.com";

export const ROUND_SIZE = 5;
export const MIN_ANSWERS_FOR_PCT = 30;
// Daily #1 (UTC). The day boundary is UTC midnight, so every player gets the same 5 each day.
export const DAILY_START = "2026-12-08";

const MODEL_NAMES = { sonnet: "Claude Sonnet", opus: "Claude Opus" };
export const modelName = (key) => MODEL_NAMES[key] || `Claude ${key[0].toUpperCase()}${key.slice(1)}`;
