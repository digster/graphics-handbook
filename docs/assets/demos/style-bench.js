/*
 * style-bench.js: one small scene, restyled (chapter 7.7).
 *
 * The scene (a ball, a crate with a smaller ball on top, and a floor) is
 * traced once into the same buffers a renderer has: position, normal, depth
 * and an object number per pixel. Every control then works on those buffers,
 * the way a stylised renderer does:
 *   light    how N·L becomes brightness: smooth, bands, or bands with
 *            coloured shadows
 *   lines    none, silhouettes only (what an inverted hull draws), or edges
 *            found in depth, normals and object numbers
 *   palette  every colour, twelve, four, or two with dithering
 *   pixels   the size of a pixel; the picture is shaded at that size and
 *            enlarged without smoothing
 *
 * window.HB.styleBench exposes the pure functions for the tests.
 */
(function () {
  "use strict";

  var HB = window.HB;
  var h = HB.html;
  var log = HB.log.scope("style-bench");

  var W = 640;
  var H = 360;

  /* ---------- Small vector helpers ---------- */

  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function norm(a) { var l = Math.sqrt(dot(a, a)); return [a[0] / l, a[1] / l, a[2] / l]; }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

  /* ---------- The scene ---------- */

  // Object numbers: 0 sky, 1 floor, 2 crate, 3 big ball, 4 small ball.
  var BALLS = [{ id: 3, c: [-1.15, 0.8, 0], r: 0.8 }, { id: 4, c: [1.1, 1.62, 0.05], r: 0.42 }];
  var CRATE = { id: 2, c: [1.1, 0.6, 0.05], s: 0.6, cos: Math.cos(0.6), sin: Math.sin(0.6) };
  var EYE = [0.3, 2.3, 6.2];
  // Base colours in sRGB, 0 to 1.
  var BASE = [[0.62, 0.78, 0.9], [0.75, 0.7, 0.6], [0.72, 0.46, 0.24], [0.8, 0.24, 0.2], [0.24, 0.55, 0.5]];

  /* Nearest hit along a ray: { t, id, n } or null. */
  function trace(o, d) {
    var best = null;
    function take(t, id, n) { if (t > 1e-3 && (!best || t < best.t)) best = { t: t, id: id, n: n }; }
    if (d[1] < -1e-5) take(-o[1] / d[1], 1, [0, 1, 0]);
    BALLS.forEach(function (b) {
      var oc = sub(o, b.c);
      var B = dot(oc, d);
      var disc = B * B - dot(oc, oc) + b.r * b.r;
      if (disc < 0) return;
      var t = -B - Math.sqrt(disc);
      if (t > 1e-3) take(t, b.id, norm(sub([o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], b.c)));
    });
    // The crate is turned about its vertical axis: test in its own space.
    var c = CRATE;
    var q = sub(o, c.c);
    var lo = [q[0] * c.cos - q[2] * c.sin, q[1], q[0] * c.sin + q[2] * c.cos];
    var ld = [d[0] * c.cos - d[2] * c.sin, d[1], d[0] * c.sin + d[2] * c.cos];
    var near = -Infinity;
    var far = Infinity;
    var axis = 0;
    for (var i = 0; i < 3; i++) {
      var inv = 1 / (Math.abs(ld[i]) < 1e-9 ? 1e-9 : ld[i]);
      var a = (-c.s - lo[i]) * inv;
      var b = (c.s - lo[i]) * inv;
      if (a > b) { var swap = a; a = b; b = swap; }
      if (a > near) { near = a; axis = i; }
      if (b < far) far = b;
    }
    if (near <= far && near > 1e-3) {
      var ln = [0, 0, 0];
      ln[axis] = ld[axis] > 0 ? -1 : 1;
      take(near, c.id, [ln[0] * c.cos + ln[2] * c.sin, ln[1], -ln[0] * c.sin + ln[2] * c.cos]);
    }
    return best;
  }

  /* Fills the buffers for a picture of w × h pixels. */
  function capture(w, h) {
    var buf = { w: w, h: h, id: new Uint8Array(w * h), depth: new Float32Array(w * h), n: new Float32Array(w * h * 3), p: new Float32Array(w * h * 3) };
    var forward = norm(sub([0, 0.85, 0], EYE));
    var right = norm([-forward[2], 0, forward[0]]);
    var up = [right[1] * forward[2] - right[2] * forward[1], right[2] * forward[0] - right[0] * forward[2], right[0] * forward[1] - right[1] * forward[0]];
    var zoom = 0.36;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var u = ((x + 0.5) / w * 2 - 1) * zoom * (w / h);
        var v = (1 - (y + 0.5) / h * 2) * zoom;
        var d = norm([forward[0] + right[0] * u + up[0] * v, forward[1] + right[1] * u + up[1] * v, forward[2] + right[2] * u + up[2] * v]);
        var i = y * w + x;
        var hit = trace(EYE, d);
        buf.depth[i] = hit ? hit.t : 60;
        if (!hit) continue;
        buf.id[i] = hit.id;
        for (var k = 0; k < 3; k++) {
          buf.n[i * 3 + k] = hit.n[k];
          buf.p[i * 3 + k] = EYE[k] + d[k] * hit.t;
        }
      }
    }
    return buf;
  }

  /* N·L with the cast shadow in it: 0 where the sun is blocked. */
  function light(buf, angle) {
    var a = angle * Math.PI / 180;
    var L = norm([Math.cos(a) * 0.95, 0.9, Math.sin(a) * 0.95]);
    var out = new Float32Array(buf.w * buf.h);
    for (var i = 0; i < out.length; i++) {
      if (!buf.id[i]) continue;
      var n = [buf.n[i * 3], buf.n[i * 3 + 1], buf.n[i * 3 + 2]];
      var nl = dot(n, L);
      if (nl <= 0) { out[i] = nl; continue; }
      var p = [buf.p[i * 3] + n[0] * 0.01, buf.p[i * 3 + 1] + n[1] * 0.01, buf.p[i * 3 + 2] + n[2] * 0.01];
      out[i] = trace(p, L) ? 0 : nl;
    }
    return out;
  }

  /* ---------- Styles ---------- */

  /* Brightness from N·L. Bands use fixed steps, so the edges are hard. */
  function ramp(nl, mode) {
    if (mode === "smooth") return 0.32 + 0.68 * clamp01(nl);
    if (mode === "two") return nl > 0.12 ? 1 : 0.5;
    return nl > 0.55 ? 1 : nl > 0.1 ? 0.76 : 0.46;
  }

  // Coloured shadows: darker tones slide towards blue-violet instead of grey.
  var COOL = [0.34, 0.3, 0.58];

  function shade(base, nl, mode) {
    var b = ramp(nl, mode);
    if (mode !== "tinted") return [base[0] * b, base[1] * b, base[2] * b];
    var k = (1 - b) * 0.85;
    return base.map(function (c, i) { return c * (1 - k) + c * COOL[i] * 1.5 * k; });
  }

  var PALETTES = {
    twelve: [[0.1, 0.09, 0.16], [0.28, 0.2, 0.32], [0.46, 0.16, 0.2], [0.8, 0.24, 0.2], [0.93, 0.5, 0.36], [0.45, 0.28, 0.2], [0.72, 0.46, 0.24], [0.16, 0.34, 0.38], [0.24, 0.55, 0.5], [0.45, 0.42, 0.44], [0.78, 0.73, 0.62], [0.64, 0.79, 0.9]],
    four: [[0.06, 0.22, 0.06], [0.19, 0.38, 0.19], [0.55, 0.67, 0.06], [0.78, 0.86, 0.32]],
    two: [[0.12, 0.12, 0.1], [0.9, 0.93, 0.88]]
  };
  // Order in which a 4 × 4 block of pixels switches on as a tone gets lighter.
  var BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

  function nearest(list, c) {
    var best = 0;
    var bestD = Infinity;
    list.forEach(function (p, i) {
      var d = (p[0] - c[0]) * (p[0] - c[0]) * 0.3 + (p[1] - c[1]) * (p[1] - c[1]) * 0.59 + (p[2] - c[2]) * (p[2] - c[2]) * 0.11;
      if (d < bestD) { bestD = d; best = i; }
    });
    return list[best];
  }

  function toPalette(c, x, y, name) {
    var list = PALETTES[name];
    if (!list) return c;
    if (name === "twelve") return nearest(list, c);
    // Few colours: go by brightness, and dither between neighbours.
    var luma = clamp01((c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) * 1.15);
    var step = luma * (list.length - 1) + (BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16 - 0.5;
    return list[Math.max(0, Math.min(list.length - 1, Math.round(step)))];
  }

  /* Is there a line on this pixel? `r` is the line's half width in pixels. */
  function isLine(buf, x, y, mode, r) {
    if (mode === "none") return false;
    var w = buf.w;
    var i = y * w + x;
    var id = buf.id[i];
    for (var dy = -r; dy <= r; dy++) {
      for (var dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r + 0.5) continue;
        var nx = Math.max(0, Math.min(w - 1, x + dx));
        var ny = Math.max(0, Math.min(buf.h - 1, y + dy));
        var j = ny * w + nx;
        var other = buf.id[j];
        // A silhouette: a nearer object's edge, drawn just outside it.
        if (other > 1 && other !== id && buf.depth[j] < buf.depth[i]) return true;
        if (mode === "edges" && other === id && id > 1) {
          var same = buf.n[i * 3] * buf.n[j * 3] + buf.n[i * 3 + 1] * buf.n[j * 3 + 1] + buf.n[i * 3 + 2] * buf.n[j * 3 + 2];
          if (same < 0.6) return true;
        }
      }
    }
    return false;
  }

  /* The whole picture as RGBA bytes, plus how many colours it uses. */
  function render(buf, nl, o) {
    var w = buf.w;
    var data = new Uint8ClampedArray(w * buf.h * 4);
    var used = new Set();
    var lines = 0;
    var radius = o.pixel > 1 ? 1 : 2;
    for (var y = 0; y < buf.h; y++) {
      for (var x = 0; x < w; x++) {
        var i = y * w + x;
        var id = buf.id[i];
        var c;
        if (isLine(buf, x, y, o.lines, radius)) { c = [0.09, 0.07, 0.13]; lines++; }
        else if (!id) c = BASE[0].map(function (v) { return v * (0.9 + 0.1 * y / buf.h); });
        else c = shade(BASE[id], nl[i], o.light);
        c = toPalette(c, x, y, o.palette);
        var r = Math.round(c[0] * 255);
        var g = Math.round(c[1] * 255);
        var b = Math.round(c[2] * 255);
        used.add((r << 16) | (g << 8) | b);
        data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255;
      }
    }
    return { data: data, colours: used.size, lines: lines };
  }

  HB.styleBench = { capture: capture, light: light, render: render, ramp: ramp, palettes: PALETTES };

  /* ---------- One instance ---------- */

  function init(root) {
    var state = { light: "tinted", lines: "edges", palette: "full", pixel: 1, angle: 130 };
    var buffers = {}; // pixel size -> buffers, traced on first use

    root.replaceChildren();
    root.appendChild(h("div", { class: "demo-head" }, [
      h("span", { class: "label", text: "Interactive" }),
      h("span", { class: "demo-title", text: "Style bench" }),
      h("span", { class: "demo-hint", text: "The same scene and the same light. Only the last few decisions change." })
    ]));
    var controls = h("div", { class: "demo-controls" }, [
      HB.segmented("Light", [
        { value: "smooth", label: "Smooth" }, { value: "two", label: "2 bands" },
        { value: "three", label: "3 bands" }, { value: "tinted", label: "3 bands, cool shadows" }
      ], state.light, function (v) { state.light = v; draw(); }),
      HB.segmented("Lines", [
        { value: "none", label: "None" }, { value: "hull", label: "Silhouette" }, { value: "edges", label: "All edges" }
      ], state.lines, function (v) { state.lines = v; draw(); }),
      HB.segmented("Palette", [
        { value: "full", label: "Full" }, { value: "twelve", label: "12" }, { value: "four", label: "4" }, { value: "two", label: "2" }
      ], state.palette, function (v) { state.palette = v; draw(); }),
      HB.segmented("Pixel size", [
        { value: "1", label: "1×" }, { value: "4", label: "4×" }, { value: "8", label: "8×" }
      ], "1", function (v) { state.pixel = Number(v); draw(); }),
      HB.slider("sb-angle", "Sun direction", {
        min: 20, max: 160, step: 5, value: state.angle, format: function (v) { return v + "°"; }
      }, function (v) { state.angle = v; draw(); })
    ]);
    root.appendChild(controls);

    var canvas = h("canvas", {
      width: W, height: H, role: "img",
      style: "display:block;width:100%;max-width:760px;height:auto;margin-inline:auto;border-radius:var(--radius-m)"
    });
    root.appendChild(canvas);
    var ctx = canvas.getContext("2d");
    var readout = h("div", { class: "demo-readout", "aria-live": "polite" });
    root.appendChild(readout);

    function cell(label, value) {
      return h("span", { class: "r" }, [h("span", { class: "label", text: label }), h("span", { class: "v", text: value })]);
    }

    function draw() {
      var s = state.pixel;
      if (!buffers[s]) buffers[s] = capture(W / s, H / s);
      var buf = buffers[s];
      var out = render(buf, light(buf, state.angle), state);
      canvas.width = buf.w;
      canvas.height = buf.h;
      canvas.style.imageRendering = s > 1 ? "pixelated" : "";
      var img = ctx.createImageData(buf.w, buf.h);
      img.data.set(out.data);
      ctx.putImageData(img, 0, 0);
      canvas.setAttribute("aria-label", "A red ball, a wooden crate and a small green ball on a floor, " + describe());
      readout.replaceChildren(
        cell("Picture size", buf.w + " × " + buf.h),
        cell("Colours used", out.colours.toLocaleString("en-GB")),
        cell("Pixels on a line", (100 * out.lines / (buf.w * buf.h)).toFixed(1) + "%"),
        cell("Extra work", state.lines === "none" ? "none" : state.lines === "hull" ? "second draw per object" : "one full-screen pass")
      );
      root.setAttribute("data-colours", String(out.colours));
    }

    function describe() {
      return ({ smooth: "smoothly shaded", two: "shaded in two flat tones", three: "shaded in three flat tones", tinted: "shaded in three flat tones with violet shadows" })[state.light] +
        ({ none: ", without outlines", hull: ", with dark outlines around each object", edges: ", with dark lines around and inside each object" })[state.lines] +
        (state.palette === "full" ? "" : ", reduced to " + PALETTES[state.palette].length + " colours") +
        (state.pixel === 1 ? "." : ", drawn with large square pixels.");
    }

    draw();
    log.debug("ready");
  }

  HB.demos.register("style-bench", init);
})();
