#!/usr/bin/env node
/**
 * Generates the pages that gather one part of every chapter in one place:
 *
 *   docs/symptoms.html  every "How it breaks" card
 *   docs/briefs.html    every "Say it to your AI" brief
 *   docs/review.html    every "Check yourself" question
 *   docs/sitemap.xml    every page, for search engines
 *
 * The chapters stay the single source: edit a card, brief or question there
 * and run npm run build. All three pages are complete, readable lists without
 * JavaScript; filter-page.js and review-page.js add filtering and the quiz.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DOCS, SITE_URL, briefsIn, escapeHtml, listPages, loadData, questionsIn, readPage, symptomsIn } from "./lib/site.mjs";
import { renderPage } from "./lib/page.mjs";
import { logger } from "./lib/log.mjs";

const log = logger("library-pages");
const GENERATED_BY = "tools/build-library-pages.mjs";

const key = (ch) => ch.num.replace(".", "-");
const chapterLink = (ch, anchor) => `<a href="${ch.file}${anchor ? `#${anchor}` : ""}">${escapeHtml(`${ch.num} ${ch.title}`)}</a>`;

/** Ids inside a copied SVG must not clash with those of other copies. */
function namespaceIds(svg, prefix) {
  return svg
    .replace(/\bid="([^"]+)"/g, `id="${prefix}-$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${prefix}-$1)`)
    .replace(/(\shref|xlink:href)="#([^"]+)"/g, `$1="#${prefix}-$2"`);
}

/* ---------- Symptoms ---------- */

/** What the reader sees going wrong. Chapters give the default; words in the
    title add more, so a slow shadow appears under both. */
export const SEEN = [
  { id: "shadows", label: "Shadows", chapters: ["7.4", "7.5"], words: /\bshadow/i },
  { id: "light", label: "Light and reflections", chapters: ["7.1", "7.2", "7.3", "7.6", "7.7", "8.1", "8.2", "8.3", "8.4", "8.5", "8.6", "8.7"], words: /\b(light|lit|reflection|glow|lamp|highlight)/i },
  { id: "shape", label: "Shape and movement", chapters: ["0.1", "3.3", "3.4", "4.1", "4.2", "4.4", "4.5", "4.6", "5.2"], words: /\b(spike|stretch|feet|limb|mesh|pop\b|popping)/i },
  { id: "surface", label: "Textures and materials", chapters: ["6.1", "6.2", "6.3", "6.4", "6.5"], words: /\b(texture|material|seam|bump)/i },
  { id: "edges", label: "Edges, blur and trails", chapters: ["5.3", "7.7", "9.2", "9.3", "10.4"], words: /\b(edge|blur|smear|trail|ghost|shimmer|jagged|stair|crawl|flicker)/i },
  { id: "colour", label: "Colour and the whole image", chapters: ["3.1", "3.2", "7.7", "9.1", "9.4", "9.5", "9.7"], words: /\b(colou?r|grey|dark|washed|banding|bands|black|tear|torn)/i },
  { id: "effects", label: "Transparency and effects", chapters: ["5.5", "9.6"], words: /\b(glass|smoke|particle|water|transparent|hair|foliage)/i },
  { id: "speed", label: "Speed and hitches", chapters: ["0.2", "2.2", "3.5", "4.3", "5.1", "5.4", "5.6", "10.1", "10.2", "10.3", "10.4", "11.1", "11.2", "11.3", "11.4", "11.5"], words: /\b(slow|frame rate|fps|freeze|hitch|stutter|spike|cost|budget)/i },
  { id: "build", label: "Builds and content", chapters: ["1.3", "1.4", "2.1", "2.3", "2.4"], words: /\b(build|import|version)/i },
  { id: "team", label: "Team and AI work", chapters: ["1.1", "1.2", "12.1", "12.2", "12.3", "12.4", "12.5"], words: /\b(schedule|review|brief)/i },
];

export function tagsFor(num, title) {
  return SEEN.filter((s) => s.chapters.includes(num) || s.words.test(title)).map((s) => s.id);
}

function filterTools({ id, label, placeholder, chips, group }) {
  const buttons = [{ id: "all", label: "All" }, ...chips]
    .map((c) => `<button type="button" data-tag="${c.id}" aria-pressed="${c.id === "all"}">${escapeHtml(c.label)}</button>`)
    .join("");
  return `          <div class="glossary-tools needs-js" data-filter-tools>
            <label class="visually-hidden" for="${id}">${label}</label>
            <input id="${id}" type="search" placeholder="${placeholder}" autocomplete="off">
            <span class="muted" data-filter-count aria-live="polite"></span>
          </div>
          <div class="chip-row needs-js" role="group" aria-label="${group}" data-filter-tags>${buttons}</div>`;
}

export function buildSymptomsPage() {
  const { nav } = loadData();
  let total = 0;
  const blocks = nav.parts.map((part) => {
    const cards = part.chapters.filter((c) => c.status === "published").flatMap((ch) =>
      symptomsIn(readPage(ch.file)).map((s, i) => {
        total++;
        const id = `s-${key(ch)}-${i + 1}`;
        return `            <article class="symptom" id="${id}" data-tags="${tagsFor(ch.num, s.title).join(" ")}">
              <div class="thumb">${namespaceIds(s.thumb, id)}</div>
              <h3>${escapeHtml(s.title)}</h3>
              <dl>
                <div><dt>Cause</dt><dd>${escapeHtml(s.cause)}</dd></div>
                <div><dt>Ask for</dt><dd>${escapeHtml(s.ask)}</dd></div>
                <div><dt>Explained in</dt><dd>${chapterLink(ch, s.id)}</dd></div>
              </dl>
            </article>`;
      }));
    return `        <section class="section" aria-labelledby="p-${part.n}" data-filter-group>
          <h2 id="p-${part.n}">Part ${part.n} · ${escapeHtml(part.title)}</h2>
          <div class="symptoms">
${cards.join("\n")}
          </div>
        </section>`;
  });
  return renderPage({
    file: "symptoms.html",
    id: "symptoms",
    title: "Symptom index",
    description: "Every graphics fault the handbook describes, with a picture, the usual cause and what to ask for.",
    lead: `Something looks wrong or runs slowly, and you do not know what to call it. Pick where you see it, or describe it in your own words. Each of the ${total} cards gives the usual cause and what to ask for.`,
    tools: filterTools({ id: "symptom-filter", label: "Describe what you see", placeholder: "For example: stripes on the floor", chips: SEEN, group: "Where you see it" }),
    content: blocks.join("\n"),
    scripts: ["assets/js/filter-page.js"],
    generatedBy: GENERATED_BY,
  });
}

/* ---------- Briefs ---------- */

const BRIEF_KINDS = [
  { id: "task", label: "Tasks" },
  { id: "bug", label: "Bug reports" },
  { id: "think", label: "Plan, diagnose and review" },
];
const briefKind = (label) => (label === "Brief" ? "task" : label === "Bug report" ? "bug" : "think");

export function buildBriefsPage() {
  const { nav } = loadData();
  let total = 0;
  const blocks = nav.parts.map((part) => {
    const cards = part.chapters.filter((c) => c.status === "published").flatMap((ch) =>
      briefsIn(readPage(ch.file)).map((b) => {
        total++;
        return `            <article class="brief-item" id="b-${key(ch)}-${b.id.replace("brief-", "")}" data-tags="${briefKind(b.kind)}">
              <h3>${escapeHtml(b.when)}</h3>
              <div class="prompt">
                <div class="prompt-head"><span class="label">${escapeHtml(b.kind)}</span><span class="use-when">From ${chapterLink(ch, b.id)}</span></div>
                <pre class="prompt-body">${b.body}</pre>
              </div>
            </article>`;
      }));
    return `        <section class="section" aria-labelledby="p-${part.n}" data-filter-group>
          <h2 id="p-${part.n}">Part ${part.n} · ${escapeHtml(part.title)}</h2>
          <div class="brief-list">
${cards.join("\n")}
          </div>
        </section>`;
  });
  return renderPage({
    file: "briefs.html",
    id: "briefs",
    title: "Brief library",
    description: "Every AI brief in the handbook, ready to copy: tasks, bug reports, plans and reviews for graphics work.",
    lead: `Every brief from the chapters, ready to copy and adapt: ${total} in all. Change the engine, version, platform and numbers to yours before sending one; a brief with someone else's numbers gets someone else's answer. Each links to its chapter, which explains why it is written that way.`,
    tools: filterTools({ id: "brief-filter", label: "Filter briefs", placeholder: "For example: shadows flicker", chips: BRIEF_KINDS, group: "Kind of brief" }),
    content: blocks.join("\n"),
    scripts: ["assets/js/filter-page.js"],
    generatedBy: GENERATED_BY,
  });
}

/* ---------- Review ---------- */

export function buildReviewPage() {
  const { nav } = loadData();
  let total = 0;
  const blocks = nav.parts.map((part) => {
    const chapters = part.chapters.filter((c) => c.status === "published").map((ch) => {
      const items = questionsIn(readPage(ch.file)).map((q, i) => {
        total++;
        return `              <li data-q="${ch.num}-${i + 1}">
                <p class="q">${q.question}</p>
                <details><summary>Show answer</summary>${q.answer}</details>
              </li>`;
      });
      return `            <section data-ch="${ch.num}" aria-labelledby="q-${key(ch)}">
            <h3 id="q-${key(ch)}">${chapterLink(ch)}</h3>
            <ol class="quiz">
${items.join("\n")}
            </ol>
            </section>`;
    });
    return `        <section class="section" aria-labelledby="p-${part.n}">
          <h2 id="p-${part.n}">Part ${part.n} · ${escapeHtml(part.title)}</h2>
${chapters.join("\n")}
        </section>`;
  });
  return renderPage({
    file: "review.html",
    id: "review",
    title: "Review",
    description: "Every question from the handbook's chapters as a short daily quiz that brings back the ones you missed.",
    lead: `All ${total} questions from the chapters. Answer in your head, check, and say how it went. The ones you miss come back tomorrow; the ones you know come back later and later. Progress is kept in this browser only.`,
    content: `        <section class="section needs-js" id="quiz-session" aria-label="Review session"></section>
        <div id="quiz-all">
${blocks.join("\n")}
        </div>`,
    scripts: ["assets/demos/kit.js", "assets/js/review-page.js"],
    generatedBy: GENERATED_BY,
  });
}

/* ---------- Sitemap ---------- */

export function buildSitemap() {
  const urls = listPages().filter((p) => p !== "404.html").map((p) => `  <url><loc>${SITE_URL}${p === "index.html" ? "" : p}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

/** File name -> builder. The structure tests compare each with the disk. */
export const LIBRARY = {
  "symptoms.html": buildSymptomsPage,
  "briefs.html": buildBriefsPage,
  "review.html": buildReviewPage,
  "sitemap.xml": buildSitemap,
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [file, build] of Object.entries(LIBRARY)) {
    writeFileSync(join(DOCS, file), build());
    log.info(`wrote ${file}`);
  }
}
