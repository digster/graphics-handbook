#!/usr/bin/env node
/**
 * Generates docs/sources.html: every chapter's "Sources and further reading"
 * list, in book order, on one reference page.
 *
 * The chapters stay the single source of truth: this tool copies each
 * chapter's <section class="sources"> list items verbatim. The structure
 * tests fail if the generated page is stale.
 *
 * Usage: npm run build:sources      (LOG_LEVEL=debug for detail)
 */
import { writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DOCS, loadData, readPage, escapeHtml } from "./lib/site.mjs";
import { renderPage } from "./lib/page.mjs";
import { logger } from "./lib/log.mjs";

const log = logger("sources-page");
const OUT = join(DOCS, "sources.html");

/** Inner HTML of a chapter's sources list (its <li> items), or "". */
function sourceItems(html) {
  const section = html.match(/<section class="sources" id="sources"[^>]*>([\s\S]*?)<\/section>/);
  if (!section) return "";
  const list = section[1].match(/<ul>([\s\S]*)<\/ul>/);
  return list ? list[1].trim() : "";
}

/** Builds the full page. Exported so the tests can compare it to disk. */
export function buildSourcesPage() {
  const { nav } = loadData();
  const blocks = [];
  let chapters = 0;
  let items = 0;
  for (const part of nav.parts) {
    const written = part.chapters.filter((c) => c.status === "published" && existsSync(join(DOCS, c.file)));
    if (!written.length) continue;
    const chapterBlocks = written.map((ch) => {
      const inner = sourceItems(readPage(ch.file));
      if (!inner) {
        log.warn(`${ch.file} has no sources list`);
        return "";
      }
      chapters++;
      items += (inner.match(/<li\b/g) || []).length;
      const id = `src-${ch.num.replace(".", "-")}`;
      return [
        `          <section class="sources-chapter" id="${id}" aria-labelledby="${id}-t">`,
        `            <h3 id="${id}-t"><a href="${ch.file}">${ch.num} ${escapeHtml(ch.title)}</a></h3>`,
        `            <ul>`,
        `              ${inner}`,
        `            </ul>`,
        `          </section>`,
      ].join("\n");
    });
    blocks.push([
      `        <section class="section" aria-labelledby="part-${part.n}">`,
      `          <h2 id="part-${part.n}">Part ${part.n} · ${escapeHtml(part.title)}</h2>`,
      chapterBlocks.filter(Boolean).join("\n"),
      `        </section>`,
    ].join("\n"));
  }

  return renderPage({
    file: "sources.html",
    id: "sources",
    title: "Sources and further reading",
    description: "Every paper, talk and documentation page the Graphics Handbook cites, grouped by chapter.",
    lead: `Every paper, conference talk and documentation page the chapters cite, grouped by chapter: ${items} sources across ${chapters} chapters. Engine documentation changes between versions; each chapter's engine table states which versions were checked.`,
    content: blocks.join("\n"),
    generatedBy: "tools/build-sources-page.mjs",
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(OUT, buildSourcesPage());
  log.info(`wrote ${OUT}`);
}
