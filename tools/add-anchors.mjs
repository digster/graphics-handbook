#!/usr/bin/env node
/**
 * Gives every "How it breaks" card and every AI brief an id, so search, the
 * symptom index and the brief library can link straight to it.
 *
 *   <article class="symptom">  ->  id="symptom-<slug of its title>"
 *   <div class="prompt">       ->  id="brief-1", "brief-2"... in page order
 *
 * Ids that are already there are never changed: links to them may exist.
 * Idempotent; a structure test fails if a page is missing one.
 *
 * Usage: node tools/add-anchors.mjs [--dry-run]
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DOCS, listPages, readPage, idsIn, textOf } from "./lib/site.mjs";
import { logger } from "./lib/log.mjs";

const log = logger("add-anchors");

export function slug(text) {
  return text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
}

/** Returns { html, added } for one page. */
export function addAnchors(html) {
  const taken = idsIn(html);
  let added = 0;
  const claim = (base) => {
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    added++;
    return id;
  };
  let out = html.replace(/<article class="symptom">([\s\S]*?)<h3>([\s\S]*?)<\/h3>/g, (m, before, title) =>
    `<article class="symptom" id="${claim(`symptom-${slug(textOf(title))}`)}">${before}<h3>${title}</h3>`);
  let n = 0;
  out = out.replace(/<div class="prompt"( id="[^"]*")?>/g, (m, id) => {
    n++;
    return id ? m : `<div class="prompt" id="${claim(`brief-${n}`)}">`;
  });
  return { html: out, added };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dry = process.argv.includes("--dry-run");
  let total = 0;
  for (const page of listPages().filter((p) => /^\d/.test(p))) { // chapters only
    const { html, added } = addAnchors(readPage(page));
    if (!added) continue;
    total += added;
    log.debug(`${page}: ${added}`);
    if (!dry) writeFileSync(join(DOCS, page), html);
  }
  log.info(`${dry ? "would add" : "added"} ${total} anchors`);
}
