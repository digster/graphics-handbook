/**
 * Search tests: run docs/assets/js/search.js in plain Node against the real
 * index. The queries are ones a newcomer would type, including the ones that
 * used to find nothing.
 *
 * Run: npm run test:structure (no browser needed)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { DOCS, DRAFT_MODE } from "../tools/lib/site.mjs";

const sandbox = { window: {} };
vm.createContext(sandbox);
for (const file of ["data/search-index.js", "search.js"]) {
  vm.runInContext(readFileSync(join(DOCS, "assets", "js", file), "utf8"), sandbox, { filename: file });
}
const { search, textMatcher } = sandbox.window.HB;
const titles = (query, limit = 12) => search(query, limit).results.map((e) => e.t);
const opts = { skip: DRAFT_MODE };

test("search: an exact term or its abbreviation comes first", opts, () => {
  for (const [query, first] of [["stride", "Stride"], ["GTAO", "GTAO"], ["ao", "Ambient occlusion"], ["lod", "Level of detail"], ["csm", "Cascaded shadow maps"]]) {
    assert.equal(titles(query)[0], first, query);
  }
});

test("search: spacing, hyphens and British or American spelling do not matter", opts, () => {
  assert.equal(titles("gbuffer")[0], "G-buffer");
  assert.equal(titles("g buffer")[0], "G-buffer");
  assert.deepEqual(titles("mip maps").slice(0, 2), titles("mipmaps").slice(0, 2));
  assert.deepEqual(titles("color grading"), titles("colour grading"));
  assert.deepEqual(titles("optimize"), titles("optimise"));
  assert.deepEqual(titles("gray"), titles("grey"));
  assert.ok(titles("antialiasing").includes("9.2 Anti-aliasing"));
});

test("search: describing what is on screen finds the symptom", opts, () => {
  const symptoms = (q) => search(q, 12).results.filter((e) => e.k === "symptom").map((e) => e.t);
  assert.ok(symptoms("shimmering").length >= 2);
  assert.ok(symptoms("flickering textures").length >= 1);
  assert.ok(symptoms("pink material").includes("A flat, bright magenta object"));
  assert.ok(symptoms("stripes on the floor").includes("Stripes on lit surfaces"));
  assert.ok(symptoms("why are my shadows jagged").includes("Blocky, stair-stepped shadow edges"));
});

test("search: typos are corrected, and the correction is reported", opts, () => {
  const { results, corrected } = search("ambient oclusion", 5);
  assert.equal(corrected, "ambient occlusion");
  assert.equal(results[0].t, "Ambient occlusion");
  assert.equal(search("stride", 5).corrected, null);
});

test("search: results mix kinds, so a broad word still finds its chapter", opts, () => {
  for (const word of ["shadow", "light", "texture"]) {
    const kinds = new Set(search(word, 12).results.map((e) => e.k));
    assert.ok(kinds.has("chapter") && kinds.has("term") && kinds.has("symptom"), `${word}: ${[...kinds]}`);
  }
  assert.equal(search("brief for shadows", 3).results[0].k, "brief");
});

test("search: nonsense and empty queries return nothing", opts, () => {
  for (const q of ["zzzz-nothing", "", "   ", "?!"]) assert.equal(search(q, 5).results.length, 0, JSON.stringify(q));
});

test("text filter: every word must match, in any form", () => {
  const match = textMatcher("flickering shadow");
  assert.ok(match("Shadows that flicker at night"));
  assert.ok(!match("Shadows that stay put"));
  assert.ok(textMatcher("colour")("Color banding"));
});
