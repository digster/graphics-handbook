/**
 * Diagram legibility: measures every hand-written diagram in a browser.
 *
 * SVG has no layout, so nothing stops two labels landing on each other when
 * one is reworded. These tests catch that:
 *   - no label overlaps another
 *   - no label runs past the edge of its diagram
 *   - no line runs through a label, unless the label has a halo (.t-halo)
 *     and is drawn after the line
 *   - on a phone, the drawings under "In plain words" keep readable labels
 *     (theirs grow there, see .vignette in site.css) that still fit
 *
 * A drawing that overlaps labels on purpose, such as a ghosted caption,
 * carries data-labels="overlap" on its <svg>. Text inside a clipped group is
 * ignored, and so are the interactives, which lay themselves out.
 */
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { DOCS, pagesInScope } from "../tools/lib/site.mjs";

const require = createRequire(import.meta.url);

/** Runs in the page. Returns one line per problem. */
function measure() {
  const problems = [];
  const diagrams = [...document.querySelectorAll("main svg.dg")].filter((s) => !s.closest("[data-demo]") && s.dataset.labels !== "overlap");
  for (const svg of diagrams) {
    const frame = svg.getBoundingClientRect();
    if (!frame.width) continue;
    const name = (svg.getAttribute("aria-label") || "").slice(0, 50);
    const order = new Map([...svg.querySelectorAll("*")].map((el, i) => [el, i]));
    const labels = [...svg.querySelectorAll("text")]
      .filter((t) => t.textContent.trim() && !t.closest("[clip-path]") && !t.closest('[transform*="rotate"]'))
      .map((el) => ({ el, text: el.textContent.trim().slice(0, 40), r: el.getBoundingClientRect() }));

    labels.forEach((a, i) => {
      if (a.r.right > frame.right + 2 || a.r.left < frame.left - 2) problems.push(`"${a.text}" runs off the edge of: ${name}`);
      for (const b of labels.slice(i + 1)) {
        const across = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const down = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (across > 1 && down > Math.min(a.r.height, b.r.height) * 0.42) problems.push(`"${a.text}" overlaps "${b.text}" in: ${name}`);
      }
    });

    for (const line of svg.querySelectorAll("line, path, polyline")) {
      if (line.closest("defs, [clip-path]")) continue;
      const style = getComputedStyle(line);
      // Grid lines (s-line) are faint enough to sit behind a label.
      if (style.stroke === "none" || Number(style.strokeOpacity) < 0.6 || /\bs-line\b/.test(line.getAttribute("class") || "")) continue;
      const length = line.getTotalLength();
      if (!length || length > 6000) continue;
      const m = line.getScreenCTM();
      const steps = Math.min(500, Math.ceil(length / 2));
      const crossed = new Map();
      for (let k = 0; k <= steps; k++) {
        const p = line.getPointAtLength((length * k) / steps);
        const x = p.x * m.a + p.y * m.c + m.e;
        const y = p.x * m.b + p.y * m.d + m.f;
        for (const label of labels) {
          const { left, right, top, bottom, height } = label.r;
          if (x > left + 2 && x < right - 2 && y > top + height * 0.3 && y < bottom - height * 0.3) crossed.set(label, (crossed.get(label) || 0) + 1);
        }
      }
      for (const [label, hits] of crossed) {
        if (hits < 3) continue;
        const after = order.get(label.el) > order.get(line);
        if (after && label.el.classList.contains("t-halo")) continue;
        const covered = after && [...svg.querySelectorAll("rect, circle")].some((box) => {
          const at = order.get(box);
          if (at < order.get(line) || at > order.get(label.el) || getComputedStyle(box).fill === "none") return false;
          const b = box.getBoundingClientRect();
          return b.left <= label.r.left + 4 && b.right >= label.r.right - 4 && b.top <= label.r.top + 4 && b.bottom >= label.r.bottom - 4;
        });
        if (!covered) problems.push(`a line crosses "${label.text}" in: ${name}`);
      }
    }
  }
  return [...new Set(problems)];
}

/** Runs in the page at phone width, for the .vignette drawings only. */
function measureOnPhone() {
  const problems = [];
  for (const svg of document.querySelectorAll(".vignette svg.dg")) {
    const frame = svg.getBoundingClientRect();
    const scale = frame.width / svg.viewBox.baseVal.width;
    const labels = [...svg.querySelectorAll("text")].map((el) => ({
      text: el.textContent, box: el.getBoundingClientRect(), px: parseFloat(getComputedStyle(el).fontSize) * scale,
    }));
    labels.forEach((a, i) => {
      if (a.px < 9) problems.push(`"${a.text}" is ${a.px.toFixed(1)}px on a phone`);
      if (a.box.left < frame.left - 3 || a.box.right > frame.right + 3) problems.push(`"${a.text}" runs off the drawing on a phone`);
      for (const b of labels.slice(i + 1)) {
        const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (w > 1 && h > 3) problems.push(`"${a.text}" overlaps "${b.text}" on a phone`);
      }
    });
  }
  return problems;
}

describe("diagram labels", { concurrency: 6 }, () => {
  let browser;
  before(async () => { browser = await require("playwright").chromium.launch(); });
  after(async () => { await browser?.close(); });

  for (const page of pagesInScope()) {
    test(page, async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
      const tab = await context.newPage();
      await tab.goto(pathToFileURL(join(DOCS, page)).href);
      await tab.waitForFunction(() => document.documentElement.classList.contains("hb-ready"));
      await tab.evaluate(() => document.fonts.ready);
      const problems = await tab.evaluate(measure);
      await tab.setViewportSize({ width: 390, height: 844 });
      // The phone styles land a frame or two after the window changes size.
      await tab.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50)))));
      problems.push(...await tab.evaluate(measureOnPhone));
      await context.close();
      assert.deepEqual(problems, []);
    });
  }
});
