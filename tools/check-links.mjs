#!/usr/bin/env node
/**
 * Checks that the sources the chapters cite still exist.
 *
 * Prints every link that is gone (404 or 410) and, separately, those that
 * could not be checked: many sites refuse automated requests, which says
 * nothing about the page. Exits 1 only when a link is gone.
 *
 * Needs network access, so it is not part of npm test. Run it now and then:
 *   npm run check:links
 */
import { DOCS, listPages, readPage } from "./lib/site.mjs";
import { logger } from "./lib/log.mjs";

const log = logger("check-links");
const PER_HOST = 4;       // at most this many requests to one site at a time
const AT_ONCE = 24;
const TIMEOUT_MS = 15000;
// A generic name: never identify the project or its author to other sites.
const HEADERS = { "user-agent": "Mozilla/5.0 (compatible; link-check)" };

/** URL (without #fragment) -> the pages that cite it. */
export function collectLinks() {
  const links = new Map();
  for (const page of listPages().filter((p) => /^\d/.test(p))) {
    for (const [, raw] of readPage(page).matchAll(/<a [^>]*href="(https?:\/\/[^"]+)"/g)) {
      const url = raw.replace(/&amp;/g, "&").split("#")[0];
      if (!links.has(url)) links.set(url, new Set());
      links.get(url).add(page);
    }
  }
  return links;
}

async function status(url) {
  try {
    const res = await fetch(url, { redirect: "follow", headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
    await res.body?.cancel();
    return res.status;
  } catch (err) {
    return err.name === "TimeoutError" ? "timed out" : "no answer";
  }
}

const links = collectLinks();
const queue = [...links.keys()];
const busy = new Map();
const results = new Map();
log.info(`checking ${queue.length} links from ${DOCS}`);

async function worker() {
  while (queue.length) {
    const at = queue.findIndex((u) => (busy.get(new URL(u).host) || 0) < PER_HOST);
    if (at === -1) {
      await new Promise((r) => setTimeout(r, 50));
      continue;
    }
    const [url] = queue.splice(at, 1);
    const { host } = new URL(url);
    busy.set(host, (busy.get(host) || 0) + 1);
    results.set(url, await status(url));
    busy.set(host, busy.get(host) - 1);
  }
}
await Promise.all(Array.from({ length: AT_ONCE }, worker));

const list = (pick) => [...results].filter(([, s]) => pick(s)).map(([url, s]) => `  ${s}  ${url}  (${[...links.get(url)].join(", ")})`);
const gone = list((s) => s === 404 || s === 410);
const unsure = list((s) => s !== 404 && s !== 410 && !(s >= 200 && s < 300));
if (unsure.length) console.log(`Could not check ${unsure.length} (blocked or no answer; open one by hand if in doubt):\n${unsure.sort().join("\n")}\n`);
if (gone.length) console.log(`Gone, ${gone.length}:\n${gone.sort().join("\n")}`);
else console.log(`No dead links among ${results.size}.`);
process.exitCode = gone.length ? 1 : 0;
