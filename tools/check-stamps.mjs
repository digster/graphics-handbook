#!/usr/bin/env node
/**
 * Lists chapters whose engine facts were last checked against an older
 * version than the one in tools/engine-versions.json.
 *
 * A chapter's stamp (the .stamp under its engine table) names the versions
 * its author read the documentation for. Being behind does not mean being
 * wrong: it means nobody has looked since.
 *
 * Usage: npm run check:stamps
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, loadData, readPage, textOf } from "./lib/site.mjs";

const PATTERNS = {
  "Unreal Engine": /Unreal(?: Engine)? ((?:\d\.\d+(?: and |, )?)+)/g,
  Unity: /Unity (6\.\d+)/g,
  Godot: /Godot (\d\.\d+)/g,
};
const newest = (versions) => versions.sort((a, b) => a.split(".")[0] - b.split(".")[0] || a.split(".")[1] - b.split(".")[1]).at(-1);

/** { "8.3": { "Unreal Engine": "5.7", ... } } from every engine stamp. */
export function stampVersions() {
  const { nav } = loadData();
  const out = {};
  for (const ch of nav.chapters.filter((c) => c.status === "published")) {
    const section = readPage(ch.file).match(/<section class="beat" id="engines"[\s\S]*?<\/section>/)[0];
    const text = [...section.matchAll(/<p class="stamp"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => textOf(m[1])).join(" ");
    out[ch.num] = {};
    for (const [engine, re] of Object.entries(PATTERNS)) {
      const found = [...text.matchAll(re)].flatMap((m) => m[1].match(/\d\.\d+/g));
      if (found.length) out[ch.num][engine] = newest(found);
    }
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const current = JSON.parse(readFileSync(join(ROOT, "tools", "engine-versions.json"), "utf8"));
  const stamps = stampVersions();
  console.log(`Newest releases as of ${current.asOf}:`);
  for (const engine of Object.keys(PATTERNS)) {
    const behind = Object.entries(stamps).filter(([, s]) => s[engine] && newest([s[engine], current[engine]]) !== s[engine]);
    console.log(`\n${engine} ${current[engine]}: ${behind.length ? `${behind.length} chapters checked against an older version` : "every stamp is current"}`);
    const by = {};
    behind.forEach(([num, s]) => (by[s[engine]] ||= []).push(num));
    for (const [version, nums] of Object.entries(by)) console.log(`  ${version}: ${nums.join(", ")}`);
  }
  const missing = Object.entries(stamps).filter(([, s]) => !Object.keys(s).length).map(([num]) => num);
  if (missing.length) console.log(`\nNo version named in the stamp: ${missing.join(", ")}`);
}
