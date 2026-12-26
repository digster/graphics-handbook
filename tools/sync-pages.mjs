#!/usr/bin/env node
/**
 * Keeps the parts every page shares identical, so changing them means editing
 * this file and running it, not editing 70 pages by hand.
 *
 * It owns, on every page:
 *   - everything in <head> (title and description are read from the page)
 *   - the shared script tags at the end of <body>
 *   - href and empty labels on cross-references (a.xref[data-ch])
 *   - a static previous/next pager on chapters
 *   - each chapter's reading time, worked out from its content
 * and on the home page, the counts and the static contents list.
 *
 * The static links mean the book can be read, and crawled by search engines,
 * without JavaScript; shell.js and home.js replace them with live versions.
 *
 * Idempotent. A structure test fails if any page is out of date.
 *
 * Usage: node tools/sync-pages.mjs [--dry-run]
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DOCS, attr, escapeHtml, listPages, loadData, pageId, readPage, textOf } from "./lib/site.mjs";
import { headFor, scriptTags } from "./lib/page.mjs";
import { logger } from "./lib/log.mjs";

const log = logger("sync-pages");

/** Where a cross-reference leads, written or not. */
function hrefOf(ch, anchor, nav) {
  if (ch.status !== "published") return nav.contentsHref(ch.num);
  return ch.file + (anchor ? `#${anchor}` : "");
}

const labelOf = (ch) => escapeHtml(`${ch.num} ${ch.title}`);

function syncXrefs(html, nav) {
  return html.replace(/<a\b([^>]*\bclass="[^"]*\bxref\b[^"]*"[^>]*)>(\s*<\/a>)?/g, (whole, attrs, empty) => {
    const tag = `<a${attrs}>`;
    const ch = nav.byNum(attr(tag, "data-ch"));
    if (!ch) return whole;
    const clean = attrs.replace(/\s+href="[^"]*"/, "");
    const open = `<a${clean} href="${hrefOf(ch, attr(tag, "data-anchor"), nav)}">`;
    return empty === undefined ? open : `${open}${labelOf(ch)}</a>`;
  });
}

function pagerFor(ch, nav) {
  const written = nav.chapters.filter((c) => c.status === "published");
  const at = written.indexOf(ch);
  const link = (c, dir, rel) =>
    `<a href="${c.file}" rel="${rel}"${rel === "next" ? ' class="is-next"' : ""}><span class="dir">${dir}</span><span class="title">${labelOf(c)}</span></a>`;
  return [
    written[at - 1] && link(written[at - 1], "Previous", "prev"),
    written[at + 1] && link(written[at + 1], "Next", "next"),
  ].filter(Boolean).join("");
}

/**
 * Minutes to read a chapter, to the nearest five: 220 words a minute, twenty
 * seconds for each figure and three minutes for each interactive. One rule
 * for every chapter, so the numbers can be compared.
 */
export function readingMinutes(html) {
  const body = html.match(/<article class="chapter">([\s\S]*?)<section class="sources"/)[1];
  const words = textOf(body).split(" ").length;
  const figures = (body.match(/<figure\b/g) || []).length;
  const demos = (body.match(/\sdata-demo="/g) || []).length;
  return Math.max(5, Math.round((words / 220 + figures / 3 + demos * 3) / 5) * 5);
}

function staticContents(nav) {
  return nav.parts.map((part) => {
    // home.js reads the minutes from here before it replaces the list.
    const items = part.chapters.filter((c) => c.status === "published")
      .map((c) => `<li data-num="${c.num}" data-min="${readingMinutes(readPage(c.file))}"><a href="${c.file}">${labelOf(c)}</a></li>`);
    return `            <h3>Part ${part.n} · ${escapeHtml(part.title)}</h3>\n            <ul>${items.join("")}</ul>`;
  }).join("\n");
}

/** Returns the page with every shared part brought up to date. */
export function syncPage(page, html, nav) {
  const title = html.match(/<title>([^<]+)<\/title>/)[1];
  const description = html.match(/<meta name="description" content="([^"]*)">/)[1];
  let out = html.replace(/<head>[\s\S]*?<\/head>/, () => headFor(page, title, description));

  out = out.replace(/ {2}<script src="assets\/js\/log\.js"><\/script>[\s\S]*?<script src="assets\/js\/shell\.js"><\/script>/, () => scriptTags());

  out = syncXrefs(out, nav);

  const ch = nav.byNum(pageId(html));
  if (ch) {
    out = out.replace(/(<nav class="pager" id="pager"[^>]*>)[\s\S]*?(<\/nav>)/, (m, open, close) => open + pagerFor(ch, nav) + close);
  }
  if (ch) {
    out = out.replace(/(<dt>Reading time<\/dt><dd>)[^<]*/, (m, open) => `${open}About ${readingMinutes(html)} minutes`);
  }
  if (page === "index.html") {
    const written = nav.chapters.filter((c) => c.status === "published");
    const hours = (list) => Math.round(list.reduce((sum, c) => sum + readingMinutes(readPage(c.file)), 0) / 60);
    const counts = {
      parts: nav.parts.length,
      chapters: written.length,
      core: written.filter((c) => c.core).length,
      hours: hours(written),
      "core-hours": hours(written.filter((c) => c.core)),
    };
    out = out.replace(/(<[a-z]+ data-count="([a-z-]+)">)[^<]*/g, (m, open, key) => (key in counts ? open + counts[key] : m));
    out = out.replace(/(<div class="contents" id="contents-list">)[\s\S]*?(\n {10}<\/div>)/, (m, open, close) => `${open}\n${staticContents(nav)}${close}`);
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dry = process.argv.includes("--dry-run");
  const { nav } = loadData();
  let changed = 0;
  for (const page of listPages()) {
    const before = readPage(page);
    const after = syncPage(page, before, nav);
    if (after === before) continue;
    changed++;
    log.debug(page);
    if (!dry) writeFileSync(join(DOCS, page), after);
  }
  log.info(`${dry ? "would update" : "updated"} ${changed} pages`);
}
