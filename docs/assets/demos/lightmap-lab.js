/*
 * lightmap-lab.js: how sharp a baked shadow can be, and what that costs
 * (chapter 8.2).
 *
 * A window with one cross bar lights a 4 × 2 metre patch of floor. The true
 * light is computed from the geometry, with a soft edge that widens with
 * distance from the window, then averaged over lightmap texels of the chosen
 * size, the way a bake does, and shown with bilinear filtering or as the raw
 * texels.
 *
 * window.HB.lightmapLab exposes the light function and the arithmetic.
 */
(function () {
  "use strict";

  var HB = window.HB;
  var h = HB.html;
  var log = HB.log.scope("lightmap-lab");

  var FLOOR = { w: 4, h: 2 };   // metres
  var LEVEL = 50000;            // square metres of lightmapped surface
  var DENSITIES = [1, 2, 4, 8, 16, 32];

  function smooth(a, b, x) {
    var t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  /* Light arriving at a point of the floor, 0 to 1. x runs away from the
     window, so the edges get softer to the right. */
  function truth(x, y) {
    var soft = 0.015 + 0.035 * x;
    function band(v, lo, hi) { return smooth(lo - soft, lo + soft, v) * (1 - smooth(hi - soft, hi + soft, v)); }
    var pane = band(x, 0.45, 3.4) * band(y, 0.45, 1.55);
    var bars = 1 - Math.max(band(x, 1.82, 1.94), band(y, 0.96, 1.04));
    return 0.12 + 0.88 * pane * bars;
  }

  /* The baked picture: one averaged value per texel, row by row. */
  function bake(density) {
    var w = FLOOR.w * density;
    var hh = FLOOR.h * density;
    var out = new Float32Array(w * hh);
    var S = 6; // samples per texel along each side
    for (var y = 0; y < hh; y++) {
      for (var x = 0; x < w; x++) {
        var sum = 0;
        for (var j = 0; j < S; j++) for (var i = 0; i < S; i++) sum += truth((x + (i + 0.5) / S) / density, (y + (j + 0.5) / S) / density);
        out[y * w + x] = sum / (S * S);
      }
    }
    return { w: w, h: hh, data: out };
  }

  /* Average error against the true light, 0 to 1. */
  function error(density) {
    var b = bake(density);
    var sum = 0;
    var n = 0;
    for (var y = 0.02; y < FLOOR.h; y += 0.04) for (var x = 0.02; x < FLOOR.w; x += 0.04) { sum += Math.abs(sample(b, density, x, y, true) - truth(x, y)); n++; }
    return sum / n;
  }

  function sample(b, density, x, y, filter) {
    function at(i, j) { return b.data[Math.max(0, Math.min(b.h - 1, j)) * b.w + Math.max(0, Math.min(b.w - 1, i))]; }
    if (!filter) return at(Math.floor(x * density), Math.floor(y * density));
    var u = x * density - 0.5;
    var v = y * density - 0.5;
    var i = Math.floor(u);
    var j = Math.floor(v);
    var a = u - i;
    var c = v - j;
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - c) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * c;
  }

  /* Megabytes for the whole level at one byte per texel (BC6H). */
  function megabytes(density, directional) { return LEVEL * density * density * (directional ? 2 : 1) / (1024 * 1024); }

  HB.lightmapLab = { bake: bake, truth: truth, error: error, megabytes: megabytes };

  function init(root) {
    var state = { density: 4, filter: true, directional: false };
    root.replaceChildren(HB.demoHead("Lightmap resolution", "Find the lowest density at which the window still reads."));
    var dir = h("input", { type: "checkbox", id: "lm-dir" });
    dir.addEventListener("change", function () { state.directional = dir.checked; draw(); });
    root.appendChild(h("div", { class: "demo-controls" }, [
      HB.slider("lm-density", "Texels per metre", {
        min: 0, max: DENSITIES.length - 1, step: 1, value: 2, format: function (v) { return String(DENSITIES[v]); }
      }, function (v) { state.density = DENSITIES[v]; draw(); }),
      HB.segmented("Show", [{ value: "smooth", label: "As the player sees it" }, { value: "texels", label: "Raw texels" }], "smooth", function (v) { state.filter = v === "smooth"; draw(); }),
      h("div", { class: "control" }, [h("span", { class: "label", text: "Second texture" }), h("div", { class: "checks" }, [h("label", null, [dir, " Directional"])])])
    ]));
    var canvas = h("canvas", {
      width: 640, height: 320, role: "img",
      style: "display:block;width:100%;max-width:760px;height:auto;margin-inline:auto;border-radius:var(--radius-m)"
    });
    var read = HB.readout();
    root.append(canvas, read.node);
    var g = canvas.getContext("2d");

    function draw() {
      var b = bake(state.density);
      var img = g.createImageData(640, 320);
      for (var y = 0; y < 320; y++) {
        for (var x = 0; x < 640; x++) {
          var v = sample(b, state.density, (x + 0.5) / 160, (y + 0.5) / 160, state.filter);
          // Floor boards, so the picture is a lit surface and not a graph.
          var board = ((x % 160 < 2 || (y % 40 < 2)) ? 0.86 : 1) * (0.96 + 0.04 * Math.sin(x * 0.21 + Math.floor(y / 40) * 2));
          var k = Math.pow(v, 1 / 2.2) * board * 255;
          var i = (y * 640 + x) * 4;
          img.data[i] = k; img.data[i + 1] = k * 0.86; img.data[i + 2] = k * 0.66; img.data[i + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      var mb = megabytes(state.density, state.directional);
      read.set([
        ["One texel covers", (100 / state.density).toFixed(state.density > 8 ? 1 : 0) + " cm"],
        ["This patch of floor", b.w + " × " + b.h + " texels"],
        ["A level of 50,000 m²", mb < 1 ? (mb * 1024).toFixed(0) + " KB" : mb.toFixed(1) + " MB"],
        ["Texels to bake, against 1 per metre", (state.density * state.density).toLocaleString("en-GB") + "×"]
      ]);
      root.setAttribute("data-mb", mb.toFixed(3));
      canvas.setAttribute("aria-label", "Sunlight through a window with a cross bar on a wooden floor, baked at " + state.density + " texels per metre. " +
        (state.density <= 2 ? "The window is a shapeless bright area." : state.density <= 8 ? "The window's outline shows but the bars are faint or missing." : "The window and its bars are clear."));
    }
    draw();
    log.debug("ready");
  }

  HB.demos.register("lightmap-lab", init);
})();
