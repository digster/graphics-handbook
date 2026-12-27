#!/usr/bin/env node
/**
 * Renders the site's bitmap images from its own Lantern Courtyard scene, so
 * no artwork is maintained by hand:
 *
 *   docs/assets/img/hero.webp            home page picture
 *   docs/assets/img/social-card.jpg      link preview (1200 x 630)
 *   docs/assets/img/favicon-32.png       from favicon.svg
 *   docs/assets/img/apple-touch-icon.png from favicon.svg
 *   docs/assets/img/fault/*.webp         the renderer broken on purpose, for
 *                                        the symptom cards
 *   docs/assets/img/pass/*.webp          the image after each pass, for 10.1
 *   docs/assets/img/style/*              one scene in four styles, for 7.7
 *   docs/assets/img/vr/*.webp            one picture per eye, for 10.4
 *
 * Needs a browser (Playwright). The output is committed; run this only after
 * changing the scene, the renderer or the icon. Renders differ slightly
 * between GPUs, so nothing tests these files byte for byte.
 *
 * Usage: npm run build:images
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { DOCS, ROOT } from "./lib/site.mjs";
import { logger } from "./lib/log.mjs";

const log = logger("images");
const { chromium } = createRequire(import.meta.url)("playwright");
const IMG = join(DOCS, "assets", "img");
const HARNESS = pathToFileURL(join(ROOT, "tools", "dev", "courtyard.html")).href;

/** PNG data URL of the harness canvas showing one view. */
async function capture(page, view) {
  const demo = page.locator("#cy-views");
  await demo.getByRole("button", { name: await page.evaluate((v) => window.HB.courtyard.labels[v], view), exact: true }).click();
  await page.waitForTimeout(500);
  const png = await demo.locator("canvas").screenshot();
  return `data:image/png;base64,${png.toString("base64")}`;
}

/** Draws one picture as slanted slices of several views, left to right. */
async function sliced(page, sources, width, height, { type = "image/webp", quality = 0.84, title = false } = {}) {
  const url = await page.evaluate(async ({ sources, width, height, type, quality, title }) => {
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const g = canvas.getContext("2d");
    const slant = height * 0.1;
    // Placed so each slice falls on something worth seeing: crates, left
    // pillar, banner and right pillar, lantern.
    const edge = (i) => width * [0, 0.405, 0.525, 0.64][i];
    for (let i = 0; i < sources.length; i++) {
      const img = new Image();
      img.src = sources[i];
      await img.decode();
      const scale = Math.max(width / img.width, height / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      g.save();
      g.beginPath();
      g.moveTo(i ? edge(i) + slant : 0, 0);
      g.lineTo(width, 0);
      g.lineTo(width, height);
      g.lineTo(i ? edge(i) - slant : 0, height);
      g.clip();
      g.filter = i ? "none" : "brightness(2.2)"; // thin wireframe lines need help
      g.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
      g.restore();
      if (i) {
        g.strokeStyle = "rgba(255,255,255,0.85)";
        g.lineWidth = Math.max(2, width / 600);
        g.beginPath();
        g.moveTo(edge(i) + slant, 0);
        g.lineTo(edge(i) - slant, height);
        g.stroke();
      }
    }
    if (title) {
      const shade = g.createLinearGradient(0, height * 0.45, 0, height);
      shade.addColorStop(0, "rgba(13,15,23,0)");
      shade.addColorStop(1, "rgba(13,15,23,0.92)");
      g.fillStyle = shade;
      g.fillRect(0, 0, width, height);
      await document.fonts.load('600 84px "Space Grotesk"');
      await document.fonts.load('400 34px "IBM Plex Sans"');
      g.fillStyle = "#fff";
      g.font = '600 84px "Space Grotesk"';
      g.fillText("Graphics Handbook", 56, height - 108);
      g.font = '400 34px "IBM Plex Sans"';
      g.fillText("How a game turns art and code into the image on screen", 60, height - 50);
    }
    return canvas.toDataURL(type, quality);
  }, { sources, width, height, type, quality, title });
  return Buffer.from(url.split(",")[1], "base64");
}

async function icon(browser, size) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const svg = readFileSync(join(IMG, "favicon.svg"), "utf8").replace("<svg ", `<svg width="${size}" height="${size}" `);
  await page.setContent(`<body style="margin:0">${svg}`);
  const png = await page.screenshot({ omitBackground: true });
  await page.close();
  return png;
}

function save(name, bytes) {
  writeFileSync(join(IMG, name), bytes);
  log.info(`${name}  ${(bytes.length / 1024).toFixed(0)} KB`);
}

/**
 * Pictures of the courtyard's faults. `split` puts the correct frame on the
 * left of a slanted line and the broken one on the right, for faults that
 * only show by comparison. `crop` is x, y and width as fractions of the
 * frame; the height follows from the cards' shape.
 */
const CARD = { width: 480, height: 260 };
const FAULTS = {
  "shadow-acne": { crop: [0.3, 0.3, 0.68] },
  "peter-panning": { crop: [0.28, 0.08, 0.6] },
  "blocky-shadows": { crop: [0.06, 0.1, 0.78] },
  "shadow-cutoff": { split: true },
  "ao-halos": { split: true, crop: [0.12, 0, 0.8] },
  "ao-noise": { crop: [0.22, 0.28, 0.42] },
  "ao-dirty": { split: true, crop: [0.1, 0.1, 0.72] },
  "flipped-normals": { split: true, crop: [0.1, 0.3, 0.7] },
  "blurry-textures": { split: true },
  "no-mips": { crop: [0.12, 0.42, 0.62] },
  "missing-material": { crop: [0.1, 0.36, 0.62] },
  "inside-out": { crop: [0.24, 0.24, 0.62] },
  "z-fighting": { crop: [0.12, 0.3, 0.88] },
  "washed-out": { split: true },
  "too-dark": { split: true },
  banding: { crop: [0, 0, 0.9] },
  "bloom-heavy": { split: true },
  nan: { crop: [0.2, 0.05, 0.6] },
  "black-reflections": { crop: [0.12, 0.38, 0.62] },
  "no-aa": { crop: [0.18, 0.06, 0.42] },
};

/** Draws a card picture from one or two captures. */
async function card(page, broken, fixed, [x, y, w] = [0, 0, 1]) {
  const url = await page.evaluate(async ({ broken, fixed, x, y, w, width, height }) => {
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const g = canvas.getContext("2d");
    const load = async (src) => { const img = new Image(); img.src = src; await img.decode(); return img; };
    const draw = (img) => {
      const sw = img.width * w;
      const sh = (sw * height) / width;
      g.drawImage(img, img.width * x, Math.min(img.height * y, img.height - sh), sw, sh, 0, 0, width, height);
    };
    draw(await load(broken));
    if (fixed) {
      const slant = height * 0.12;
      g.save();
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(width / 2 + slant, 0); g.lineTo(width / 2 - slant, height); g.lineTo(0, height);
      g.clip();
      draw(await load(fixed));
      g.restore();
      g.strokeStyle = "rgba(255,255,255,0.9)";
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(width / 2 + slant, 0); g.lineTo(width / 2 - slant, height);
      g.stroke();
    }
    return canvas.toDataURL("image/webp", 0.82);
  }, { broken, fixed, x, y, w, ...CARD });
  return Buffer.from(url.split(",")[1], "base64");
}

const dataUrl = (png) => `data:image/png;base64,${png.toString("base64")}`;

/** Puts a bare courtyard on the harness page; window.faultView drives it. */
async function mountBare(page) {
  await page.evaluate(() => {
    const el = Object.assign(document.createElement("div"), { id: "faults", className: "demo" });
    el.dataset.bare = "on";
    document.querySelector("article").prepend(el);
    window.faultView = window.HB.courtyard.mount(el);
  });
}

async function faults(page) {
  const canvas = page.locator("#faults canvas");
  const shoot = async (id, repaired) => {
    await page.evaluate(([v, r]) => window.faultView.setView(v, r), [id, repaired]);
    await page.waitForTimeout(400);
    return dataUrl(await canvas.screenshot());
  };
  for (const id of await page.evaluate(() => window.HB.courtyard.faults)) {
    const { split, crop } = FAULTS[id];
    save(`fault/${id}.webp`, await card(page, await shoot(id, false), split ? await shoot(id, true) : null, crop));
  }
}

/** The picture after each pass, from the harness's pass scrubber. */
async function passes(page) {
  const demo = page.locator("#cy-passes");
  const ids = await page.evaluate(() => window.HB.courtyard.passes);
  for (const [i, id] of ids.entries()) {
    if (id === "tonemap" || id === "final") continue; // comparisons() covers these
    await demo.locator('input[type="range"]').evaluate((el, v) => {
      el.value = v;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, i + 1);
    await page.waitForTimeout(400);
    const url = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: 720, height: 405 });
      canvas.getContext("2d").drawImage(img, 0, 0, 720, 405);
      return canvas.toDataURL("image/webp", 0.82);
    }, dataUrl(await demo.locator("canvas").screenshot()));
    save(`pass/${id}.webp`, Buffer.from(url.split(",")[1], "base64"));
  }
}

/** Two more for 10.1: the light values without a tone curve, and an edge
    before and after the last pass, enlarged. Needs faults() to have run. */
async function comparisons(page) {
  const canvas = page.locator("#faults canvas");
  const shoot = async (id, repaired = false) => {
    await page.evaluate(([v, r]) => window.faultView.setView(v, r), [id, repaired]);
    await page.waitForTimeout(400);
    return dataUrl(await canvas.screenshot());
  };
  save("pass/clipped.webp", await card(page, await shoot("hdr-clipped"), null));
  save("pass/tone-mapped.webp", await card(page, await shoot("final"), null));
  save("pass/edges.webp", await card(page, await shoot("no-aa", true), await shoot("no-aa"), [0.18, 0.06, 0.42]));
}

/** The courtyard as a headset draws it, for 10.4: one picture per eye, from
    two points 63 mm apart, round like the visible part of a lens. The right
    file also shows the left eye's picture squeezed by the lens correction. */
async function stereo(page) {
  const canvas = page.locator("#faults canvas");
  const yaw = 0.42;
  const eye = async (side) => {
    const half = 0.0315 * side; // half the distance between the eyes, in metres
    const target = [2.42 + Math.cos(yaw) * half, 2.3, 1.28 - Math.sin(yaw) * half];
    await page.evaluate((cam) => window.faultView.setView("final", false, cam), { target, dist: 1.3, yaw, pitch: 0.02 });
    await page.waitForTimeout(400);
    return dataUrl(await canvas.screenshot());
  };
  const left = await eye(-1);
  const right = await eye(1);
  for (const [name, src, warp] of [["left", left, 0], ["right", right, 0], ["warped", left, 1]]) {
    const url = await page.evaluate(async ({ src, warp }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const size = 420;
      const make = () => Object.assign(document.createElement("canvas"), { width: size, height: size });
      const flat = make();
      const s = img.height;
      flat.getContext("2d").drawImage(img, (img.width - s) / 2, 0, s, s, 0, 0, size, size);
      const from = flat.getContext("2d").getImageData(0, 0, size, size);
      const out = make();
      const g = out.getContext("2d");
      const to = g.createImageData(size, size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const u = (x + 0.5) / size * 2 - 1;
          const v = (y + 0.5) / size * 2 - 1;
          const r2 = u * u + v * v;
          // Barrel distortion: the picture is pulled in towards the edges,
          // so that the lens, which stretches them, cancels it out.
          const k = warp ? 0.72 + 0.42 * r2 : 1;
          const a = u * k;
          const b = v * k;
          if ((warp ? a * a + b * b : r2) > 0.98) continue;
          const sx = Math.min(size - 1, Math.max(0, Math.round((a + 1) / 2 * size)));
          const sy = Math.min(size - 1, Math.max(0, Math.round((b + 1) / 2 * size)));
          to.data.set(from.data.subarray((sy * size + sx) * 4, (sy * size + sx) * 4 + 4), (y * size + x) * 4);
        }
      }
      g.putImageData(to, 0, 0);
      return out.toDataURL("image/webp", 0.85);
    }, { src, warp });
    save(`vr/${name}.webp`, Buffer.from(url.split(",")[1], "base64"));
  }
}

/** One scene in four styles, for 7.7. Drawn by the chapter's own bench. */
async function styles(page) {
  await page.goto(pathToFileURL(join(ROOT, "docs", "07-7-stylised-looks.html")).href);
  const looks = {
    smooth: { light: "smooth", lines: "none", palette: "full", pixel: 1 },
    inked: { light: "tinted", lines: "edges", palette: "full", pixel: 1 },
    pixel: { light: "three", lines: "none", palette: "twelve", pixel: 5 },
    onebit: { light: "smooth", lines: "edges", palette: "two", pixel: 2 },
  };
  for (const [id, look] of Object.entries(looks)) {
    const url = await page.evaluate((o) => {
      const bench = window.HB.styleBench;
      const buf = bench.capture(640 / o.pixel, 360 / o.pixel);
      const out = bench.render(buf, bench.light(buf, 130), o);
      const small = Object.assign(document.createElement("canvas"), { width: buf.w, height: buf.h });
      small.getContext("2d").putImageData(new ImageData(out.data, buf.w, buf.h), 0, 0);
      const big = Object.assign(document.createElement("canvas"), { width: 640, height: 360 });
      const g = big.getContext("2d");
      g.imageSmoothingEnabled = false;
      g.drawImage(small, 0, 0, 640, 360);
      // Dither patterns compress badly as photographs and well as a PNG.
      return o.palette === "two" ? big.toDataURL("image/png") : big.toDataURL("image/webp", 0.9);
    }, look);
    save(`style/${id}.${look.palette === "two" ? "png" : "webp"}`, Buffer.from(url.split(",")[1], "base64"));
  }
}

const browser = await chromium.launch();
for (const dir of ["", "fault", "pass", "style", "vr"]) mkdirSync(join(IMG, dir), { recursive: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
// Name a group to rebuild just that one: npm run build:images -- styles
const only = process.argv[2];
if (!only || only === "renderer") {
  await page.goto(HARNESS);
  await page.waitForSelector("#cy-views[data-demo-ready] canvas");
  const views = {};
  for (const view of ["wireframe", "normals", "lighting", "final"]) views[view] = await capture(page, view);
  const slices = [views.wireframe, views.normals, views.lighting, views.final];
  save("hero.webp", await sliced(page, slices, 1600, 900));
  save("social-card.jpg", await sliced(page, slices, 1200, 630, { type: "image/jpeg", title: true }));
  save("favicon-32.png", await icon(browser, 32));
  save("apple-touch-icon.png", await icon(browser, 180));
  await mountBare(page);
  await faults(page);
  await passes(page);
  await comparisons(page);
  await stereo(page);
}
if (only === "stereo") {
  await page.goto(HARNESS);
  await page.waitForSelector("#cy-views[data-demo-ready] canvas");
  await mountBare(page);
  await page.locator("#faults canvas").waitFor();
  await stereo(page);
}
if (!only || only === "styles") await styles(page);
await browser.close();
