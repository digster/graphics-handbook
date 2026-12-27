/**
 * Interactive tests: drive the interactives that expose a model (HB.*) or a
 * readout, and check two things:
 *
 *   1. the model is right: a BVH finds the same hit as testing every
 *      triangle, cascades tile the view range, tone curves keep mid-grey
 *      and never go backwards, TAA converges and clamping removes ghosts;
 *   2. the chapter's numbers come from the model: where a chapter quotes a
 *      figure the interactive produces (11.1's budget, 11.4's hitch session),
 *      the test reproduces it, so editing one without the other fails.
 *
 * Every page loads from file://, like the other browser tests.
 * Run: node --test tests/demos.test.mjs (or npm run test:browser)
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { DOCS, DRAFT_MODE, loadData } from "../tools/lib/site.mjs";

const require = createRequire(import.meta.url);
const playwright = require("playwright");

const { nav, glossary } = loadData();
const BROWSERS = (process.env.BROWSERS || "chromium").split(",").map((s) => s.trim()).filter(Boolean);
const url = (page) => pathToFileURL(join(DOCS, page)).href;

for (const browserName of BROWSERS) {
  let browser;

  before(async () => {
    browser = await playwright[browserName].launch();
  });
  after(async () => {
    await browser?.close();
  });

  /** Opens a chapter with empty storage and waits for the shell and demos. */
  async function open(page) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
    await context.addInitScript(() => {
      try {
        window.localStorage.clear();
      } catch (err) {
        /* storage blocked: nothing to clear */
      }
    });
    const tab = await context.newPage();
    const errors = [];
    tab.on("pageerror", (err) => errors.push(err.message));
    await tab.goto(url(page));
    await tab.waitForFunction(() => document.documentElement.classList.contains("hb-ready"));
    return { tab, context, errors };
  }

  const opts = { skip: DRAFT_MODE };

  test(`[${browserName}] budget builder (11.1): readout, v-sync and Apply match the chapter`, opts, async () => {
    const { tab, context, errors } = await open("11-1-frame-budgets.html");
    const demo = tab.locator('[data-demo="budget-builder"]');
    const readout = async () => (await demo.locator(".demo-readout").innerText()).replace(/\s+/g, " ").toLowerCase();

    // Defaults: the numbers the chapter's diagrams use.
    let r = await readout();
    assert.match(r, /budget 16\.7 ms/);
    assert.match(r, /gpu 14\.3 ms/, `default GPU time: ${r}`);
    assert.match(r, /limited by gpu/);
    assert.match(r, /with v-sync at 60 hz 60 fps/);

    // Real-time GI pushes the GPU over budget; with v-sync the game halves to 30.
    await demo.locator("#bb-gi").check();
    r = await readout();
    assert.match(r, /gpu 20\.9 ms/, `GI on: ${r}`);
    assert.match(r, /over by 4\.2 ms/);
    assert.match(r, /with v-sync at 60 hz 30 fps/);

    // The first suggested cut is the biggest saving; applying it restores the budget.
    const first = (await demo.locator("ul li").first().innerText()).replace(/\s+/g, " ");
    assert.match(first, /^Real-time GI off saves 6\.6 ms/);
    await demo.getByRole("button", { name: "Apply", exact: true }).first().click();
    r = await readout();
    assert.match(r, /gpu 14\.3 ms/);
    assert.equal(await demo.locator("#bb-gi").isChecked(), false, "Apply syncs the checkbox");
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`[${browserName}] hitch gallery (11.4): the session matches the chapter's figures`, opts, async () => {
    const { tab, context } = await open("11-4-memory-hitches.html");
    const s = await tab.evaluate(() => {
      const g = window.HB.hitchGallery;
      return { before: g.stats(g.build(false)), after: g.stats(g.build(true)) };
    });
    // 11.4: "a 60-second session averages 69 fps but has a 1% low of 19 fps,
    // with 217 frames over the 16.7 ms budget" and "after the fixes the 1% low
    // is 65 fps and no frame is over budget".
    assert.equal(Math.round(s.before.avgFps), 69);
    assert.equal(Math.round(s.before.low1), 19);
    assert.equal(s.before.over, 217);
    assert.ok(s.before.hitches > 0, "the broken session has hitches");
    assert.equal(Math.round(s.after.low1), 65);
    assert.equal(s.after.over, 0);
    assert.equal(s.after.hitches, 0);
    await context.close();
  });

  test(`[${browserName}] BVH traversal (8.6): same hit as testing every triangle, far fewer tests`, opts, async () => {
    const { tab, context } = await open("08-6-ray-tracing.html");
    const r = await tab.evaluate(() => {
      const { tris, bvh, traverse, rayTri } = window.HB.bvhTraversal;
      const rng = window.HB.rng(7);
      const box = bvh.root.box;
      const out = { rays: 0, mismatches: [], anyMismatches: 0, triTests: 0, hits: 0 };
      for (let i = 0; i < 300; i++) {
        const o = { x: box.x0 + rng() * (box.x1 - box.x0), y: box.y0 + rng() * (box.y1 - box.y0) };
        const a = rng() * Math.PI * 2;
        const d = { x: Math.cos(a), y: Math.sin(a) };
        const tMax = 2000;
        let best = Infinity;
        tris.forEach((t) => { best = Math.min(best, rayTri(o, d, t, tMax)); });
        const closest = traverse(bvh, tris, o, d, tMax, "closest");
        const any = traverse(bvh, tris, o, d, tMax, "any");
        const brute = best < Infinity ? best : null;
        if ((brute === null) !== (closest.tHit === null) || (brute !== null && Math.abs(brute - closest.tHit) > 1e-6)) {
          out.mismatches.push({ i, brute, bvh: closest.tHit });
        }
        if ((brute === null) !== (any.hit === null)) out.anyMismatches++;
        if (brute !== null) out.hits++;
        out.triTests += closest.triTests;
        out.rays++;
      }
      out.avgTriTests = out.triTests / out.rays;
      out.triangles = tris.length;
      return out;
    });
    assert.deepEqual(r.mismatches, [], "closest-hit traversal disagrees with brute force");
    assert.equal(r.anyMismatches, 0, "any-hit traversal disagrees on whether something is hit");
    assert.ok(r.hits > 50, `enough rays hit something to be meaningful (${r.hits})`);
    assert.ok(r.avgTriTests < r.triangles / 4, `BVH tests ${r.avgTriTests.toFixed(1)} of ${r.triangles} triangles per ray`);
    await context.close();
  });

  test(`[${browserName}] cascade splits (7.5): cascades tile the range and grow with distance`, opts, async () => {
    const { tab, context } = await open("07-5-shadows-at-scale.html");
    const r = await tab.evaluate(() => {
      const c = window.HB.cascadeSplits;
      return {
        near: c.NEAR,
        uniform: c.splits(4, 201, 0),
        log: c.splits(4, 10000, 1),
        list: c.cascades(4, 200, 0.75, 2048),
      };
    });
    // lambda 0 is uniform: equal steps from NEAR to far.
    r.uniform.forEach((z, i) => assert.ok(Math.abs(z - (r.near + 50 * (i + 1))) < 1e-9, `uniform split ${i}: ${z}`));
    // lambda 1 is logarithmic: each split ten times the last for 1 to 10,000 m.
    r.log.forEach((z, i) => assert.ok(Math.abs(z / 10 ** (i + 1) - 1) < 1e-9, `log split ${i}: ${z}`));
    assert.equal(r.list[0].z0, r.near, "the first cascade starts at the near plane");
    assert.equal(r.list.at(-1).z1, 200, "the last cascade ends at the shadow distance");
    for (let i = 1; i < r.list.length; i++) {
      assert.equal(r.list[i].z0, r.list[i - 1].z1, `cascade ${i} starts where ${i - 1} ends`);
      assert.ok(r.list[i].texel > r.list[i - 1].texel, `cascade ${i} has bigger texels than ${i - 1}`);
    }
    await context.close();
  });

  test(`[${browserName}] tone curve lab (9.1): every curve keeps mid-grey and never goes backwards`, opts, async () => {
    const { tab, context } = await open("09-1-tone-mapping.html");
    const r = await tab.evaluate(() => {
      const t = window.HB.toneCurveLab;
      const grey = t.linearToSrgb(0.18);
      return t.ops.map((op) => {
        let monotonic = true;
        let prev = -1;
        for (let s = -10; s <= 10; s += 0.05) {
          const v = t.curve(op, 0.18 * 2 ** s, 0);
          if (v < prev - 1e-9) monotonic = false;
          prev = v;
        }
        return {
          id: op.id,
          greyError: Math.abs(t.curve(op, 0.18, 0) - grey),
          monotonic,
          bright: t.curve(op, 0.18 * 2 ** 6, 0),
          black: t.curve(op, 0, 0),
        };
      });
    });
    assert.deepEqual(r.map((o) => o.id), ["clip", "reinhard", "aces", "agx"]);
    for (const o of r) {
      assert.ok(o.greyError < 2e-3, `${o.id}: mid-grey moves by ${o.greyError}`);
      assert.ok(o.monotonic, `${o.id}: brighter light gives a darker pixel somewhere`);
      assert.ok(o.black < 0.02, `${o.id}: black is not black (${o.black})`);
    }
    const byId = Object.fromEntries(r.map((o) => [o.id, o]));
    assert.ok(byId.clip.bright > 1 - 1e-9, "without tone mapping, six stops over grey clips to white");
    assert.ok(byId.reinhard.bright < 1, "Reinhard approaches white but never reaches it");
    await context.close();
  });

  test(`[${browserName}] TAA time machine (9.2): history converges, clamping removes ghosts`, opts, async () => {
    const { tab, context } = await open("09-2-anti-aliasing.html");
    const r = await tab.evaluate(() => {
      const t = window.HB.taaTimeMachine;
      function run(mode, frames, clamp) {
        const sim = t.simulate({ mode, frames, clamp, minWeight: 0.1, probe: [10, 4] });
        return t.measure(mode, frames, sim.history, sim.raw);
      }
      const jit = [];
      for (let k = 1; k <= 16; k++) jit.push(t.jitter(k));
      return {
        still8: run("still", 8, false),
        still16: run("still", 16, false),
        movingNoClamp: run("moving", 16, false),
        movingClamp: run("moving", 16, true),
        jitterInPixel: jit.every(([x, y]) => x >= -0.5 && x < 0.5 && y >= -0.5 && y < 0.5),
        jitterDistinct: new Set(jit.map((j) => j.join())).size,
      };
    });
    assert.ok(r.jitterInPixel, "jitter offsets stay inside the pixel");
    assert.equal(r.jitterDistinct, 16, "sixteen frames, sixteen different offsets");
    assert.ok(r.still8.edgeError < r.still8.rawError / 2, `history beats one frame on edges (${r.still8.edgeError} vs ${r.still8.rawError})`);
    assert.ok(r.still16.edgeError <= r.still8.edgeError + 1e-9, "more frames do not make a still image worse");
    assert.ok(r.movingNoClamp.ghosts > 0, "without clamping, the moving object leaves a ghost");
    assert.ok(r.movingClamp.ghosts < r.movingNoClamp.ghosts, `clamping removes ghost pixels (${r.movingClamp.ghosts} vs ${r.movingNoClamp.ghosts})`);
    await context.close();
  });

  test(`[${browserName}] bounce room (8.1): each bounce carries less light than the last`, opts, async () => {
    const { tab, context } = await open("08-1-indirect-light.html");
    const r = await tab.evaluate(() => {
      const b = window.HB.bounceRoom;
      const sol = b.solve(true);
      const direct = b.total(sol, 0);
      const all = b.total(sol, Infinity);
      const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      return {
        shares: sol.shares.slice(0, 6),
        bounces: sol.shares.length,
        brighter: all.every((c, i) => lum(c) >= lum(direct[i]) - 1e-12),
        unlitButLit: all.filter((c, i) => lum(direct[i]) === 0 && lum(c) > 0).length,
      };
    });
    assert.equal(r.shares[0], 1, "direct light is the reference");
    for (let i = 1; i < r.shares.length; i++) {
      assert.ok(r.shares[i] < r.shares[i - 1], `bounce ${i} carries less than bounce ${i - 1}`);
    }
    assert.ok(r.bounces < 400, "the bounces converge");
    assert.ok(r.brighter, "adding bounces never darkens a patch");
    assert.ok(r.unlitButLit > 0, "bounced light reaches patches the sun does not");
    await context.close();
  });

  test(`[${browserName}] symptom gallery (12.4): every bug points at a real chapter and term`, opts, async () => {
    const { tab, context, errors } = await open("12-4-visual-bug-guide.html");
    const g = await tab.evaluate(() => {
      const s = window.HB.symptomGallery;
      return {
        bugs: s.bugs.map((b) => ({ id: b.id, family: b.family, cue: b.cue, term: b.term, ch: b.ch, filled: [b.see, b.cause, b.check, b.ask].every((t) => t && t.length > 20) })),
        families: s.families.map((f) => f.id),
        cues: s.cues.map((c) => c.id),
        shadowsByLight: s.filter("shadows", "light").length,
        all: s.filter("all", "all").length,
      };
    });
    assert.equal(new Set(g.bugs.map((b) => b.id)).size, g.bugs.length, "bug ids are unique");
    for (const b of g.bugs) {
      assert.ok(nav.byNum(b.ch), `${b.id}: chapter ${b.ch} does not exist`);
      assert.ok(glossary[b.term], `${b.id}: glossary has no term "${b.term}"`);
      assert.ok(g.families.includes(b.family) && g.cues.includes(b.cue), `${b.id}: unknown family or cue`);
      assert.ok(b.filled, `${b.id}: every field is written`);
    }
    assert.equal(g.all, g.bugs.length, "no filter shows every bug");
    assert.ok(g.shadowsByLight > 0 && g.shadowsByLight < g.all, "filters narrow the list");

    // The UI: a filter narrows the thumbnails, and the readout counts them.
    const demo = tab.locator('[data-demo="symptom-gallery"]');
    await demo.getByRole("button", { name: "Shadows", exact: true }).click();
    const shown = g.bugs.filter((b) => b.family === "shadows").length;
    assert.match((await demo.innerText()).replace(/\s+/g, " "), new RegExp(`${shown} of ${g.bugs.length}`, "i"));

    // The thumbnails use the shared .thumb-grid / .thumb-btn styles: no
    // inline styles, and the selected look follows aria-pressed alone.
    const thumbs = demo.locator(".thumb-grid .thumb-btn");
    assert.equal(await thumbs.count(), g.bugs.length, "one .thumb-btn per bug inside .thumb-grid");
    assert.equal(await demo.locator(".thumb-btn[style]").count(), 0, "thumbnails carry no inline styles");
    const look = (el) => el.evaluate((b) => {
      const cs = getComputedStyle(b);
      return { pressed: b.getAttribute("aria-pressed"), border: cs.borderTopColor, bg: cs.backgroundColor };
    });
    // WebKit can report stale computed colours for a moment after
    // aria-pressed flips, so wait for each thumbnail to reach the look
    // expected of it rather than reading once.
    const reach = (el, want) => el.evaluate((b, want) => new Promise((resolve, reject) => {
      const t0 = performance.now();
      (function poll() {
        const cs = getComputedStyle(b);
        if (b.getAttribute("aria-pressed") === want.pressed && cs.backgroundColor === want.bg && cs.borderTopColor === want.border) return resolve();
        if (performance.now() - t0 > 3000) return reject(new Error(`${b.dataset.bug} never looked ${JSON.stringify(want)}`));
        requestAnimationFrame(poll);
      })();
    }), want);
    const first = thumbs.filter({ visible: true }).nth(0); // selected on load
    const second = thumbs.filter({ visible: true }).nth(1);
    const pressedLook = await look(first);
    const plainLook = await look(second);
    assert.equal(pressedLook.pressed, "true", "the first thumbnail is selected on load");
    assert.notEqual(pressedLook.bg, plainLook.bg, "the pressed thumbnail has its own background");
    assert.notEqual(pressedLook.border, plainLook.border, "the pressed thumbnail has the accent border");
    await second.click();
    await reach(second, pressedLook);
    await reach(first, plainLook);
    await first.click();
    await reach(first, pressedLook);
    await reach(second, plainLook);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test(`[${browserName}] fault lab (12.4): every fault is explained, and the quiz can be won`, opts, async () => {
    const { tab, context, errors } = await open("12-4-visual-bug-guide.html");
    const demo = tab.locator('[data-demo="fault-lab"]');
    await demo.scrollIntoViewIfNeeded();
    await demo.locator(".fault-stage > *").first().waitFor();
    const lab = await tab.evaluate(() => ({
      faults: window.HB.courtyard.faults,
      notes: Object.entries(window.HB.faultLab.notes).map(([id, [ch, first]]) => ({ id, ok: !!window.HB.nav.byNum(ch) && first.length > 20 })),
    }));
    assert.deepEqual(lab.notes.map((n) => n.id).sort(), [...lab.faults].sort(), "each fault has a note, and each note a fault");
    assert.deepEqual(lab.notes.filter((n) => !n.ok), [], "each note names a real chapter and a first check");

    await demo.getByLabel("Fault").selectOption("z-fighting");
    assert.match(await demo.locator(".demo-note").innerText(), /Z-fighting.*Check first:.*Explained in 5\.5/s);
    // Without WebGL 2 (headless Firefox) photographs stand in for the live
    // picture. They have no repaired version, so that switch is not offered.
    const live = await demo.locator("canvas").count() > 0;
    if (!live) {
      assert.match(await demo.locator(".fault-stage img").getAttribute("src"), /fault\/z-fighting\.webp$/);
      assert.ok(await demo.getByRole("button", { name: "Fixed", exact: true }).isHidden());
    } else {
      await demo.getByRole("button", { name: "Fixed", exact: true }).click();
      assert.equal(await demo.getByRole("button", { name: "Broken", exact: true }).getAttribute("aria-pressed"), "false");
    }

    // Quiz: four choices, the picker hidden so it cannot give the answer away.
    await demo.getByRole("button", { name: "Quiz me" }).click();
    assert.equal(await demo.locator("[data-answer]").count(), 4);
    if (!live) assert.doesNotMatch(await demo.locator(".fault-stage img").getAttribute("alt"), /shadow|mip|normal|bias/i, "the description does not give the answer away");
    assert.ok(await demo.getByLabel("Fault").isHidden(), "the fault picker is hidden during the quiz");
    await demo.locator(`[data-answer="${await demo.getAttribute("data-fault")}"]`).click();
    assert.match(await demo.locator(".demo-note").innerText(), /Yes\. 1 of 1 so far/);
    await demo.getByRole("button", { name: "Next picture" }).click();
    const answer = await demo.getAttribute("data-fault");
    await demo.locator(`[data-answer]:not([data-answer="${answer}"])`).first().click();
    assert.match(await demo.locator(".demo-note").innerText(), /^Not .*1 of 2 so far/s);
    assert.deepEqual(errors, [], "console errors");
    await context.close();
  });

  test(`[${browserName}] tall interactives keep their numbers on screen while the controls are used`, opts, async () => {
    const { tab, context, errors } = await open("09-2-anti-aliasing.html");
    const demo = tab.locator('[data-demo="taa-time-machine"]');
    const readout = demo.locator(".demo-readout");
    await demo.scrollIntoViewIfNeeded();
    await readout.waitFor();
    await demo.evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 80, behavior: "instant" }));
    const size = await demo.boundingBox();
    assert.ok(size.height > 900, "this interactive is taller than the test's screen");
    const box = await readout.boundingBox();
    assert.ok(box.y > 0 && box.y + box.height <= 901, `the readout is on screen (ends at ${Math.round(box.y + box.height)})`);
    assert.deepEqual(errors, [], "console errors");
    await context.close();
  });

  test(`[${browserName}] tilted square (5.3): only the affine blend is wrong, and only when tilted`, opts, async () => {
    const { tab, context, errors } = await open("05-3-rasterization.html");
    const demo = tab.locator('[data-demo="tilted-square"]');
    await demo.scrollIntoViewIfNeeded();
    const readout = demo.locator(".demo-readout");
    const tilt = demo.locator('input[type="range"]');
    const error = async () => /off by (\d+)%/.exec(await readout.innerText())?.[1] ?? "none";
    const setTilt = (v) => tilt.evaluate((el, value) => { el.value = value; el.dispatchEvent(new Event("input", { bubbles: true })); }, v);
    await setTilt(30);
    const small = Number(await error());
    await setTilt(70);
    const large = Number(await error());
    assert.ok(small > 0 && large > small, `the error grows with the tilt (${small}% then ${large}%)`);
    await setTilt(0);
    assert.equal(await error(), "none", "a square facing the camera has no error");
    await setTilt(70);
    await demo.getByRole("button", { name: "Perspective-correct" }).click();
    assert.equal(await error(), "none", "perspective-correct blending has no error at any tilt");
    assert.deepEqual(errors, [], "console errors");
    await context.close();
  });

  test(`[${browserName}] style bench (7.7): palettes limit colours, lines land where they should`, opts, async () => {
    const { tab, context, errors } = await open("07-7-stylised-looks.html");
    const r = await tab.evaluate(() => {
      const b = window.HB.styleBench;
      const buf = b.capture(160, 90);
      const nl = b.light(buf, 130);
      const run = (o) => { const { colours, lines } = b.render(buf, nl, { light: "smooth", lines: "none", palette: "full", pixel: 4, ...o }); return { colours, lines }; };
      return {
        objects: [...new Set(buf.id)].sort(),
        full: run({}), two: run({ light: "two" }), four: run({ palette: "four" }), bit: run({ palette: "two" }), twelve: run({ palette: "twelve" }),
        hull: run({ lines: "hull" }), edges: run({ lines: "edges" }),
        steps: ["two", "three"].map((m) => new Set(Array.from({ length: 101 }, (_, i) => b.ramp(i / 50 - 1, m))).size),
      };
    });
    assert.deepEqual(r.objects, [0, 1, 2, 3, 4], "sky, floor, crate and both balls are in view");
    assert.ok(r.full.colours > 200, "smooth light uses many colours");
    assert.ok(r.two.colours < r.full.colours / 3, "bands use far fewer");
    assert.ok(r.twelve.colours <= 12 && r.four.colours <= 4 && r.bit.colours === 2, "a palette is a hard limit");
    assert.deepEqual(r.steps, [2, 3], "two and three bands have two and three levels");
    assert.equal(r.full.lines, 0);
    assert.ok(r.hull.lines > 0 && r.edges.lines > r.hull.lines, "edge detection adds creases to the silhouettes");

    const demo = tab.locator('[data-demo="style-bench"]');
    await demo.scrollIntoViewIfNeeded();
    await demo.getByRole("group", { name: "Palette" }).getByRole("button", { name: "2", exact: true }).click();
    assert.equal(await demo.getAttribute("data-colours"), "2");
    assert.match(await demo.locator("canvas").getAttribute("aria-label"), /reduced to 2 colours/);
    assert.deepEqual(errors, [], "console errors");
    await context.close();
  });

  test(`[${browserName}] HUD checker (9.7): contrast and colour vision follow the published formulas`, opts, async () => {
    const { tab, context, errors } = await open("09-7-interface-text-2d.html");
    const r = await tab.evaluate(() => {
      const c = window.HB.hudChecker;
      const gap = (team, v) => c.difference(c.simulate(c.teams[team].a, v), c.simulate(c.teams[team].b, v));
      return {
        whiteBlack: c.contrast([1, 1, 1], [0, 0, 0]), same: c.contrast([0.5, 0.5, 0.5], [0.5, 0.5, 0.5]),
        grey: c.contrast([0x76 / 255, 0x76 / 255, 0x76 / 255], [1, 1, 1]),
        whites: c.visions.map((v) => Math.min(...c.simulate([1, 1, 1], v))),
        rg: { typical: gap("redgreen", "typical"), deutan: gap("redgreen", "deutan") },
        ob: c.visions.filter((v) => v !== "grey").map((v) => gap("orangeblue", v)),
      };
    });
    assert.ok(Math.abs(r.whiteBlack - 21) < 0.01 && Math.abs(r.same - 1) < 0.001, "the scale runs from 1 to 21");
    assert.ok(Math.abs(r.grey - 4.54) < 0.02, "mid grey #767676 on white is the textbook 4.54");
    assert.ok(r.whites.every((w) => w > 0.99), "white stays white for every kind of vision");
    assert.ok(r.rg.typical > 40 && r.rg.deutan < 10, "red and green collapse for deutan vision");
    assert.ok(Math.min(...r.ob) > 40, "orange and blue stay apart for all three types, as the text says");

    const demo = tab.locator('[data-demo="hud-checker"]');
    await demo.scrollIntoViewIfNeeded();
    const ratio = async () => Number(await demo.getAttribute("data-ratio"));
    assert.ok(await ratio() < 4.5, "it opens on a subtitle that fails");
    const [r0, g0, b0] = (await demo.locator("svg text").evaluate((el) => getComputedStyle(el).fill)).match(/\d+/g).map(Number);
    assert.ok(Math.min(r0, g0, b0) > 230, "the subtitle is drawn in the colour that is measured");
    await demo.getByRole("button", { name: "Panel" }).click();
    assert.ok(await ratio() > 4.5, "a panel fixes it");
    await demo.getByRole("button", { name: "Deutan" }).click();
    assert.match(await demo.locator(".demo-readout").innerText(), /hardly at all/);
    await demo.getByLabel("Different shapes").check();
    assert.match(await demo.locator(".demo-readout").innerText(), /by colour or shape/);
    assert.deepEqual(errors, [], "console errors");
    await context.close();
  });

  test(`[${browserName}] VR pixel budget (10.4): counts match the chapter's table`, opts, async () => {
    const { tab, context, errors } = await open("10-4-vr-frame.html");
    const r = await tab.evaluate(() => {
      const v = window.HB.vrPixels;
      const at = (o) => v.count({ headset: "quest", scale: 1, hz: 90, level: "off", gaze: 0, ...o });
      return {
        valve: at({ headset: "first", scale: 1.4 }), quest: at({}), low: at({ level: "low" }), high: at({ level: "high" }),
        eye: at({ level: "eye" }), side: at({ level: "eye", gaze: 0.5 }), flat: v.flat, budget: at({ hz: 120 }).budget,
      };
    });
    assert.deepEqual([r.valve.width, r.valve.height], [1512, 1680], "1.4 times the first PC headsets, as Valve published");
    assert.equal(Math.round(r.valve.drawn * 90 / 1e6), 457, "457 million pixels a second");
    assert.equal((r.quest.drawn * 90 / r.flat).toFixed(2), "1.65", "the standalone headset against 4K at 60");
    assert.ok(r.quest.share < 0.9 && r.quest.share > 0.78, "about a sixth of the picture is never seen");
    assert.ok(r.quest.share > r.low.share && r.low.share > r.high.share && r.high.share > r.eye.share, "each level shades less than the one before");
    assert.ok(r.high.share < 1 / 3 && Math.abs(r.eye.share - 1 / 7) < 0.02, "the fractions in the fallback text");
    assert.ok(Math.abs(r.side.share - r.eye.share) < 0.05, "looking aside costs about the same");
    assert.equal(r.budget.toFixed(1), "8.3");

    const demo = tab.locator('[data-demo="vr-pixels"]');
    await demo.scrollIntoViewIfNeeded();
    assert.ok(await demo.locator("#vr-gaze").isDisabled(), "the gaze slider needs eye tracking");
    await demo.getByRole("button", { name: "Follows the eye" }).click();
    assert.ok(await demo.locator("#vr-gaze").isEnabled());
    assert.equal(Number(await demo.getAttribute("data-shaded")), r.eye.shaded);
    assert.deepEqual(errors, [], "console errors");
    await context.close();
  });

  test(`[${browserName}] texture budget (6.3): the arithmetic matches the chapter`, opts, async () => {
    const { tab, context, errors } = await open("06-3-texture-memory.html");
    const r = await tab.evaluate(() => {
      const b = window.HB.textureBudget;
      const mb = (o) => b.total({ size: 2048, format: "best", count: 1, streaming: false, ...o }).mb;
      return { bc7: b.mapBytes(2048, 8) / 1048576, raw: b.mapBytes(2048, 32) / 1048576, hero: mb({ size: 4096 }) , four: mb({ count: 4 }), stream: mb({ streaming: true }) / mb({}) };
    });
    assert.equal(r.bc7.toFixed(1), "5.3");
    assert.equal(r.raw.toFixed(1), "21.3");
    assert.ok(Math.abs(r.hero - r.four) < 0.01, "twice the size costs as much as four materials");
    assert.equal(r.stream, 0.25, "a fifth at full size and the rest two mips lower is a quarter");
    const demo = tab.locator('[data-demo="texture-budget"]');
    await demo.scrollIntoViewIfNeeded();
    assert.match(await demo.locator(".demo-readout").innerText(), /too much/, "it opens on a level that does not fit");
    await demo.getByRole("button", { name: "BC7 and BC5" }).click();
    assert.match(await demo.locator(".demo-readout").innerText(), /fits/);
    assert.deepEqual(errors, [], "console errors");
    await context.close();
  });

  test(`[${browserName}] lightmap resolution (8.2): sharper costs the square`, opts, async () => {
    const { tab, context, errors } = await open("08-2-baked-lighting.html");
    const r = await tab.evaluate(() => {
      const l = window.HB.lightmapLab;
      return { err: [1, 2, 4, 8, 16, 32].map(l.error), mb: [4, 8].map((d) => l.megabytes(d)), dir: l.megabytes(8, true), size: [l.bake(4).w, l.bake(4).h] };
    });
    assert.ok(r.err.every((v, i) => i === 0 || v < r.err[i - 1]), "every step comes closer to the true light");
    assert.equal(r.mb[1] / r.mb[0], 4);
    assert.equal(r.dir, r.mb[1] * 2, "directional lightmaps double the memory");
    assert.deepEqual(r.size, [16, 8]);
    const demo = tab.locator('[data-demo="lightmap-lab"]');
    await demo.scrollIntoViewIfNeeded();
    const before = Number(await demo.getAttribute("data-mb"));
    await demo.locator("#lm-density").press("ArrowRight");
    assert.ok(Math.abs(Number(await demo.getAttribute("data-mb")) / before - 4) < 0.02);
    assert.deepEqual(errors, [], "console errors");
    await context.close();
  });

  test(`[${browserName}] light leak (8.5): thick walls, dense probes or a wall check stop it`, opts, async () => {
    const { tab, context, errors } = await open("08-5-realtime-gi.html");
    const r = await tab.evaluate(() => {
      const l = window.HB.leakLab;
      const m = (o) => l.measure({ thick: 0.1, gap: 1, shift: 0.5, test: false, ...o });
      const tested = [];
      for (const thick of [0.05, 0.1, 0.4, 1]) for (const gap of [0.5, 1, 2]) for (const shift of [0, 0.3, 0.5, 0.9]) tested.push(m({ thick, gap, shift, test: true }).worst);
      return { thin: m({}), thick: m({ thick: 1 }), dense: m({ gap: 0.5 }), worstTested: Math.max(...tested), inside: l.inside, outside: l.lightAt(1.2, { thick: 0.1, gap: 1, shift: 0.5, test: false }) };
    });
    assert.ok(r.thin.worst > 0.4 && r.thin.reach > 0.3, "a thin wall leaks");
    assert.equal(r.thick.reach, 0, "a wall as thick as the spacing does not");
    assert.ok(r.dense.reach < r.thin.reach, "denser probes leak less far");
    assert.ok(r.worstTested <= r.inside + 1e-6, "with the wall check nothing leaks, wherever the grid falls");
    assert.equal(r.outside, 1);
    assert.deepEqual(errors, [], "console errors");
    await context.close();
  });

  test(`[${browserName}] pixels, frames and response (9.3): the two routes to more frames differ`, opts, async () => {
    const { tab, context, errors } = await open("09-3-upscaling.html");
    const r = await tab.evaluate(() => {
      const m = (o) => window.HB.upscaleLab.model({ output: "2160", mode: "native", load: 1, gen: 1, ...o });
      return { native: m({}), perf: m({ mode: "performance" }), quality: m({ mode: "quality" }), gen: m({ gen: 4 }) };
    });
    assert.deepEqual([r.perf.w, r.perf.h, r.perf.share, r.perf.recover], [1920, 1080, 0.25, 4], "Performance at 4K, as in the table");
    assert.deepEqual([r.quality.w, r.quality.h], [2560, 1440]);
    assert.ok(r.perf.shown > r.native.shown && r.perf.latency < r.native.latency, "upscaling: more frames, quicker response");
    assert.ok(r.gen.shown > r.native.shown && r.gen.latency > r.native.latency, "frame generation: more frames, slower response");
    assert.equal(r.gen.rendered, r.native.rendered);
    assert.deepEqual(errors, [], "console errors");
    await context.close();
  });

  test(`[${browserName}] stack planner (12.5): answers follow the decision trees`, opts, async () => {
    const { tab, context, errors } = await open("12-5-decision-guides.html");
    const r = await tab.evaluate(() => {
      const s = window.HB.stackPlanner;
      const base = { platform: "pc", engine: "unreal", look: "real", light: "sun", lights: "many" };
      const p = (o) => s.plan({ ...base, ...o });
      // Every combination must give four complete rows that point at real chapters.
      let combos = 0;
      const bad = [];
      const walk = (i, a) => {
        if (i === s.questions.length) {
          combos++;
          const out = s.plan(a);
          for (const k of ["path", "shadows", "gi", "aa"]) if (!out[k] || /undefined/.test(out[k].join()) || !window.HB.nav.byNum(out[k][2])) bad.push(JSON.stringify(a) + k);
          if (/undefined/.test(s.brief(a))) bad.push("brief " + JSON.stringify(a));
          return;
        }
        for (const [v] of s.questions[i].options) walk(i + 1, { ...a, [s.questions[i].id]: v });
      };
      walk(0, {});
      return {
        combos, bad, pc: p({}), still: p({ light: "still" }), phone: p({ platform: "phone", engine: "unity" }), vr: p({ platform: "vr" }),
        pixel: p({ look: "pixel", engine: "godot" }), godot: p({ engine: "godot" }),
      };
    });
    assert.equal(r.combos, 4 * 3 * 3 * 3 * 2);
    assert.deepEqual(r.bad, []);
    assert.match(r.pc.shadows[0], /Virtual shadow maps/);
    assert.match(r.pc.gi[0], /Lumen/);
    assert.match(r.still.gi[0], /Lightmaps/);
    assert.match(r.phone.path[0], /Forward/);
    assert.match(r.phone.aa[0], /MSAA/);
    assert.match(r.vr.aa[0], /no temporal/);
    assert.match(r.pixel.aa[0], /whole numbers/);
    assert.match(r.godot.path[0], /no deferred/);
    const demo = tab.locator('[data-demo="stack-planner"]');
    await demo.scrollIntoViewIfNeeded();
    await demo.getByRole("button", { name: "Standalone VR" }).click();
    assert.match(await demo.locator('[data-row="aa"]').innerText(), /MSAA 4×/);
    assert.match(await demo.locator(".prompt-body").innerText(), /Standalone VR[\s\S]*Known tensions/);
    assert.deepEqual(errors, [], "console errors");
    await context.close();
  });

  test(`[${browserName}] brief builder (12.2): scores, composes and copies the brief`, opts, async () => {
    const { tab, context, errors } = await open("12-2-briefing-ai.html");
    const r = await tab.evaluate(() => {
      const b = window.HB.briefBuilder;
      const none = {};
      const all = {};
      b.elements.forEach((el) => { all[el.id] = true; });
      return {
        elements: b.elements.map((el) => el.id),
        none: b.score(none),
        all: b.score(all),
        tasks: b.tasks.map((task) => ({
          id: task.id,
          ask: task.ask,
          composedNone: b.compose(task.id, none),
          composedAll: b.compose(task.id, all),
          parts: b.elements.map((el) => task.parts[el.id]),
        })),
      };
    });
    assert.equal(r.elements.length, 7, "seven elements of a strong brief");
    assert.deepEqual({ ...r.none }, { count: 0, left: 7, verdict: "Weak", checkable: false });
    assert.deepEqual({ ...r.all }, { count: 7, left: 0, verdict: "Strong", checkable: true });
    for (const task of r.tasks) {
      assert.equal(task.composedNone, task.ask, `${task.id}: with nothing on, the brief is the one-line ask`);
      assert.ok(task.parts.every((p) => typeof p === "string" && p.length > 20), `${task.id}: every element has text`);
      assert.equal(task.composedAll, [task.ask, ...task.parts].join("\n\n"), `${task.id}: elements appear in template order`);
    }
    // The UI starts from the one-line ask of the first task; switching the
    // first element on adds its paragraph, and "Add all" gives the full brief.
    const demo = tab.locator('[data-demo="brief-builder"]');
    const body = async () => (await demo.locator("pre.prompt-body").textContent()).trim();
    const first = r.tasks[0];
    assert.equal(await body(), first.ask, "the brief starts as one line");
    await demo.locator(`#bb2-${r.elements[0]}`).check();
    assert.equal(await body(), [first.ask, first.parts[0]].join("\n\n"), "one element adds one paragraph");
    await demo.getByRole("button", { name: "Add all", exact: true }).click();
    assert.equal(await body(), first.composedAll, "Add all assembles the full brief");
    await demo.getByRole("button", { name: "Back to one line", exact: true }).click();
    assert.equal(await body(), first.ask, "Back to one line resets the brief");
    assert.deepEqual(errors, []);
    await context.close();
  });
}
