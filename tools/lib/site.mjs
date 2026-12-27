/**
 * Shared helpers for the author tools and the structure tests.
 *
 * The site's data files (nav.js, glossary.js) are browser scripts that
 * assign to window.HB. loadData() runs them in a Node vm sandbox, so the
 * tools and tests read exactly what the browser reads, with no copy.
 *
 * HTML is parsed with small regular expressions. That is deliberate: the
 * pages are hand-written to a fixed template (see ARCHITECTURE.md), and the
 * tests fail loudly if a page drifts from it.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const DOCS = join(ROOT, "docs");
export const DATA_DIR = join(DOCS, "assets", "js", "data");
/** Where GitHub Pages serves docs/. Used only in tags that need full addresses. */
export const SITE_URL = "https://digster.github.io/graphics-handbook/";

/** Evaluates the browser data scripts and returns { nav, glossary }. */
export function loadData() {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  for (const file of ["nav.js", "glossary.js"]) {
    vm.runInContext(readFileSync(join(DATA_DIR, file), "utf8"), sandbox, { filename: file });
  }
  const { nav, glossary } = sandbox.window.HB;
  applyOverrides(nav, glossary);
  return { nav, glossary };
}

/**
 * Draft overrides, used by tools/check-chapter.mjs while a chapter is being
 * written and before it is merged into the shared data files:
 *   HB_PUBLISH          comma-separated chapter numbers to treat as published
 *   HB_GLOSSARY_EXTRA   comma-separated paths to JSON files of extra glossary
 *                       entries, in the same shape as glossary.js
 */
function applyOverrides(nav, glossary) {
  const publish = (process.env.HB_PUBLISH || "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const num of publish) {
    const ch = nav.byNum(num);
    if (ch) ch.status = "published";
  }
  const extras = (process.env.HB_GLOSSARY_EXTRA || "").split(",").map((s) => s.trim()).filter(Boolean);
  for (const file of extras) {
    Object.assign(glossary, JSON.parse(readFileSync(file, "utf8")));
  }
}

/** Pages to check: HB_ONLY (comma-separated file names) or every page. */
export function pagesInScope() {
  const only = (process.env.HB_ONLY || "").split(",").map((s) => s.trim()).filter(Boolean);
  return only.length ? only : listPages();
}

/** True when checking a draft subset of pages rather than the whole site. */
export const DRAFT_MODE = Boolean(process.env.HB_ONLY);

/** Evaluates the generated search index file and returns its array. */
export function loadSearchIndex() {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(join(DATA_DIR, "search-index.js"), "utf8"), sandbox);
  return sandbox.window.HB.searchIndex;
}

/** Top-level .html files in docs/ (the site is flat by design). */
export function listPages() {
  return readdirSync(DOCS).filter((f) => f.endsWith(".html")).sort();
}

export function readPage(file) {
  return readFileSync(join(DOCS, file), "utf8");
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", times: "×", rarr: "→", minus: "−" };

/** Text made safe for HTML content and double-quoted attributes. */
export function escapeHtml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Strips tags and decodes the few entities the pages use. */
export function textOf(html) {
  return html
    .replace(/<(script|style|svg|noscript)\b[\s\S]*?<\/\1>/gi, " ")
    // Inline tags join the words around them ("<a>maps</a>," stays "maps,");
    // every other tag is a boundary and becomes a space.
    .replace(/<\/?(a|abbr|b|code|dfn|em|i|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, code) => {
      if (code[0] === "#") {
        const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return String.fromCodePoint(n);
      }
      return ENTITIES[code.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Value of one attribute in a single tag string, or null. */
export function attr(tag, name) {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i"));
  return m ? m[1] : null;
}

/** Every opening tag of a given name, as raw strings. */
export function tags(html, name) {
  return html.match(new RegExp(`<${name}\\b[^>]*>`, "gi")) || [];
}

/** Body data-page value. */
export function pageId(html) {
  const body = tags(html, "body")[0];
  return body ? attr(body, "data-page") : null;
}

/** All headings of a level that carry an id: [{ id, text }]. */
export function headingsWithId(html, level) {
  const out = [];
  const re = new RegExp(`<h${level}\\b([^>]*)>([\\s\\S]*?)</h${level}>`, "gi");
  let m;
  while ((m = re.exec(html))) {
    const id = attr(m[1], "id");
    if (id) out.push({ id, text: textOf(m[2]) });
  }
  return out;
}

/** First match of a tag with a class, returning its inner text. */
export function firstText(html, tagName, className) {
  const re = new RegExp(`<${tagName}\\b[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>([\\s\\S]*?)</${tagName}>`, "i");
  const m = html.match(re);
  return m ? textOf(m[1]) : "";
}

/** Every id attribute in the page. */
export function idsIn(html) {
  return new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
}

/** "4.2" vs "8.3" in book order. */
export function compareNum(a, b) {
  const [x1, x2] = a.split(".").map(Number);
  const [y1, y2] = b.split(".").map(Number);
  return x1 - y1 || x2 - y2;
}

/** Every "How it breaks" card: [{ id, title, cause, ask, looks, thumb }]. */
export function symptomsIn(html) {
  return [...html.matchAll(/<article class="symptom"(?: id="([^"]+)")?>([\s\S]*?)<\/article>/g)].map(([, id, body]) => {
    const dds = [...body.matchAll(/<dd>([\s\S]*?)<\/dd>/g)].map((m) => m[1]);
    const svg = (body.match(/<svg[\s\S]*?<\/svg>/) || [""])[0];
    return {
      id,
      title: textOf((body.match(/<h3>([\s\S]*?)<\/h3>/) || ["", ""])[1]),
      cause: textOf(dds[0] || ""),
      ask: textOf(dds[1] || ""),
      // A thumbnail is a drawing (described by aria-label) or a photograph of
      // the courtyard renderer with a fault switched on (described by alt).
      looks: textOf(attr(svg.slice(0, svg.indexOf(">") + 1), "aria-label") || attr((body.match(/<img[^>]*>/) || [""])[0], "alt") || ""),
      thumb: (body.match(/<div class="thumb">([\s\S]*?)<\/div>/) || ["", ""])[1].trim(),
    };
  });
}

/** Every "Say it to your AI" brief: [{ id, kind, when, body, why }]. */
export function briefsIn(html) {
  return [...html.matchAll(/<div class="prompt"(?: id="([^"]+)")?>\s*<div class="prompt-head">([\s\S]*?)<\/div>\s*<pre class="prompt-body">([\s\S]*?)<\/pre>([\s\S]*?)(?=<div class="prompt"|<h3|<\/section>)/g)].map(([, id, head, body, rest]) => ({
    id,
    kind: firstText(head, "span", "label"),
    when: firstText(head, "span", "use-when"),
    body: body.trim(),
    why: (rest.match(/<(ul|ol)[^>]*class="[^"]*prompt-why[^"]*"[^>]*>[\s\S]*?<\/\1>/) || [""])[0],
  }));
}

/** Every "Check yourself" question: [{ question, answer }], as HTML with
    glossary links flattened (the glossary cards belong to the chapter). */
export function questionsIn(html) {
  const list = (html.match(/<ol class="quiz">([\s\S]*?)<\/ol>\s*<h3/) || ["", ""])[1];
  return [...list.matchAll(/<p class="q">([\s\S]*?)<\/p>\s*<details><summary>[\s\S]*?<\/summary>([\s\S]*?)<\/details>/g)].map((m) => ({
    question: m[1].trim(),
    answer: m[2].trim().replace(/\sdata-forward(="")?/g, ""),
  }));
}
