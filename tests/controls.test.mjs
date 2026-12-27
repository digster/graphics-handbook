/**
 * Every control of every interactive must do something.
 *
 * Opens each chapter that has an interactive and tries its controls one at a
 * time, each from the state the interactive opens in: presses each button
 * that is not already pressed, moves each slider, ticks each box and picks
 * each menu entry. It compares what the interactive shows (its markup
 * outside the control row, and the pixels of its canvases) before and after,
 * then puts the control back. A control that is offered and changes nothing
 * is a bug, and so is one that throws. Controls that are hidden or disabled
 * are not offered, so they are left alone.
 *
 * demos.test.mjs checks that particular interactives give the right answers.
 * The courtyard renderer has its own suite and is left out here.
 *
 * Run: node --test tests/controls.test.mjs   (BROWSERS as elsewhere)
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { DOCS, pagesInScope } from "../tools/lib/site.mjs";

const require = createRequire(import.meta.url);
const BROWSERS = (process.env.BROWSERS || "chromium").split(",").map((s) => s.trim()).filter(Boolean);
const SKIP = new Set(["courtyard", "fault-lab"]); // WebGL, covered elsewhere

/** Runs in the page. Works through one interactive's controls. */
async function exercise(name) {
  const root = document.querySelector(`[data-demo="${name}"]`);
  const pause = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 25)));
  const hash = (text) => { let h = 5381; for (let i = 0; i < text.length; i++) h = (h * 33 ^ text.charCodeAt(i)) >>> 0; return h; };
  // What the reader sees, without the controls themselves.
  const picture = () => {
    const copy = root.cloneNode(true);
    copy.querySelectorAll(".control, .demo-controls button, .demo-controls input").forEach((el) => el.remove());
    copy.querySelectorAll("button").forEach((el) => el.removeAttribute("aria-pressed"));
    const canvases = [...root.querySelectorAll("canvas")].map((c) => hash(c.toDataURL())).join();
    return hash(copy.innerHTML) + "/" + canvases;
  };
  const label = (el) => (el.getAttribute("aria-label") || el.closest("label")?.textContent || el.labels?.[0]?.textContent || el.textContent || el.id).trim().slice(0, 60);
  const dead = [];
  const tried = [];

  const offered = (el) => el.isConnected && !el.disabled && el.checkVisibility();

  for (const button of [...root.querySelectorAll(".demo-controls [aria-pressed]")]) {
    if (button.getAttribute("aria-pressed") === "true" || !offered(button)) continue;
    const before = [...button.parentElement.children].find((b) => b.getAttribute("aria-pressed") === "true");
    const was = picture();
    button.click();
    await pause();
    tried.push(label(button));
    if (picture() === was) dead.push(`button "${label(button)}"`);
    (before || button).click();
    await pause();
  }
  for (const input of root.querySelectorAll('input[type="range"]')) {
    if (!offered(input)) continue;
    const start = input.value;
    const seen = new Set();
    const set = async (value) => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      await pause();
    };
    // Not only the two ends: a camera path may loop back to where it began.
    const span = input.max - input.min;
    for (const value of [input.min, Number(input.min) + span * 0.37, input.max]) { await set(value); seen.add(picture()); }
    await set(start);
    tried.push(label(input));
    if (seen.size < 2) dead.push(`slider "${label(input)}"`);
  }
  for (const box of root.querySelectorAll('input[type="checkbox"]')) {
    if (!offered(box)) continue;
    const was = picture();
    box.click();
    await pause();
    tried.push(label(box));
    if (picture() === was) dead.push(`checkbox "${label(box)}"`);
    box.click();
    await pause();
  }
  for (const select of root.querySelectorAll("select")) {
    if (!offered(select)) continue;
    const seen = new Set();
    for (const option of select.options) {
      select.value = option.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      await pause();
      seen.add(picture());
    }
    tried.push(label(select));
    if (seen.size < select.options.length) dead.push(`menu "${label(select)}": ${seen.size} pictures for ${select.options.length} entries`);
  }
  return { dead, tried: tried.length };
}

for (const browserName of BROWSERS) {
  describe(`[${browserName}] every control does something`, { concurrency: 4 }, () => {
    let browser;
    before(async () => { browser = await require("playwright")[browserName].launch(); });
    after(async () => { await browser?.close(); });

    for (const page of pagesInScope()) {
      const names = [...new Set([...readFileSync(join(DOCS, page), "utf8").matchAll(/data-demo="([^"]+)"/g)].map((m) => m[1]))].filter((n) => !SKIP.has(n));
      for (const name of names) {
        test(`${page}: ${name}`, async () => {
          const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
          const tab = await context.newPage();
          const errors = [];
          tab.on("pageerror", (err) => errors.push(err.message));
          await tab.goto(pathToFileURL(join(DOCS, page)).href);
          await tab.locator(`[data-demo="${name}"][data-demo-ready]`).first().waitFor({ state: "attached" });
          await tab.locator(`[data-demo="${name}"]`).first().scrollIntoViewIfNeeded();
          const { dead, tried } = await tab.evaluate(exercise, name);
          await context.close();
          assert.deepEqual(errors, [], "errors while using the controls");
          assert.deepEqual(dead, [], "controls that change nothing");
          assert.ok(tried > 0, "the interactive has at least one control");
        });
      }
    }
  });
}
