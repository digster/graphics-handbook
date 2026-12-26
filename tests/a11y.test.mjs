/**
 * Accessibility tests: run axe-core over every page in Chromium.
 *
 * axe finds the mechanical problems (contrast, names, roles, heading order,
 * keyboard access); it cannot judge whether a description is a good one.
 * Pages are checked in the light theme, and a sample in the dark one, since
 * both use the same tokens.
 *
 * axe-core is a development dependency. Without `npm ci` (cloud sessions use
 * a preinstalled Playwright) these tests skip themselves; set AXE_PATH to a
 * copy of axe.min.js to run them anyway.
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { DOCS, pagesInScope } from "../tools/lib/site.mjs";

const require = createRequire(import.meta.url);

function findAxe() {
  if (process.env.AXE_PATH && existsSync(process.env.AXE_PATH)) return process.env.AXE_PATH;
  try {
    return require.resolve("axe-core/axe.min.js");
  } catch {
    return null;
  }
}

const axePath = findAxe();
const skip = axePath ? false : "axe-core is not installed; run npm ci or set AXE_PATH";
const PAGES = pagesInScope();
const runs = [...PAGES.map((p) => [p, "light"]), ...PAGES.filter((p, i) => i % 6 === 0).map((p) => [p, "dark"])];

describe("accessibility", { concurrency: 4, skip }, () => {
  let browser;
  let source;
  before(async () => {
    source = readFileSync(axePath, "utf8");
    browser = await require("playwright").chromium.launch();
  });
  after(async () => {
    await browser?.close();
  });

  for (const [page, colorScheme] of runs) {
    test(`${page} (${colorScheme})`, async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme, reducedMotion: "reduce" });
      const tab = await context.newPage();
      await tab.goto(pathToFileURL(join(DOCS, page)).href);
      await tab.waitForFunction(() => document.documentElement.classList.contains("hb-ready"));
      await tab.evaluate(source);
      const found = await tab.evaluate(async () => {
        const { violations } = await window.axe.run(document, { resultTypes: ["violations"] });
        return violations.flatMap((v) => v.nodes.slice(0, 3).map((n) => `${v.id}: ${n.target.join(" ")}`));
      });
      await context.close();
      assert.deepEqual(found, []);
    });
  }
});
