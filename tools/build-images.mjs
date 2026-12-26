#!/usr/bin/env node
/**
 * Renders the site's bitmap images from its own Lantern Courtyard scene, so
 * no artwork is maintained by hand:
 *
 *   docs/assets/img/hero.webp            home page picture
 *   docs/assets/img/social-card.jpg      link preview (1200 x 630)
 *   docs/assets/img/favicon-32.png       from favicon.svg
 *   docs/assets/img/apple-touch-icon.png from favicon.svg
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

const browser = await chromium.launch();
mkdirSync(IMG, { recursive: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
await page.goto(HARNESS);
await page.waitForSelector("#cy-views[data-demo-ready] canvas");
const views = {};
for (const view of ["wireframe", "normals", "lighting", "final"]) views[view] = await capture(page, view);
const slices = [views.wireframe, views.normals, views.lighting, views.final];
save("hero.webp", await sliced(page, slices, 1600, 900));
save("social-card.jpg", await sliced(page, slices, 1200, 630, { type: "image/jpeg", title: true }));
save("favicon-32.png", await icon(browser, 32));
save("apple-touch-icon.png", await icon(browser, 180));
await browser.close();
