/*
 * vr-pixels.js: how many pixels a headset asks for, and what foveated
 * rendering gives back (chapter 10.4).
 *
 * Both eye buffers are drawn as grids of tiles. A tile's shade shows how
 * many pixels share one shading result: one, four (2 × 2) or sixteen
 * (4 × 4). Tiles outside the lens are never seen and are not shaded.
 *
 * The resolutions are real. Per-eye sizes come from the headsets' published
 * panels; 1.4 is the render scale Valve used in 2015 to keep the centre
 * sharp after the lens correction. The foveation rings are illustrative:
 * every headset has its own.
 *
 * window.HB.vrPixels exposes the arithmetic for the tests.
 */
(function () {
  "use strict";

  var HB = window.HB;
  var h = HB.html;
  var el = HB.svg.el;
  var log = HB.log.scope("vr-pixels");

  var HEADSETS = {
    first: { label: "PC, 2016", w: 1080, h: 1200 },
    quest: { label: "Standalone, 2023", w: 2064, h: 2208 },
    future: { label: "4K per eye", w: 3840, h: 3840 }
  };
  // Rings as [radius, pixels per shading result], outwards. Radius 1 is the
  // edge of the lens. The last entry covers everything beyond it.
  var LEVELS = {
    off: { label: "Off", rings: [[2, 1]] },
    low: { label: "Low", rings: [[0.75, 1], [2, 4]] },
    high: { label: "High", rings: [[0.5, 1], [0.8, 4], [2, 16]] },
    eye: { label: "Follows the eye", rings: [[0.28, 1], [0.55, 4], [2, 16]] }
  };
  var COLS = 18;
  var ROWS = 18;
  var FLAT = 3840 * 2160 * 60; // a 4K television at 60 fps, in pixels a second

  /* Shading rate of each tile of one eye, row by row. 0 means not visible. */
  function tiles(level, gaze) {
    var out = [];
    for (var y = 0; y < ROWS; y++) {
      for (var x = 0; x < COLS; x++) {
        var u = (x + 0.5) / COLS * 2 - 1;
        var v = (y + 0.5) / ROWS * 2 - 1;
        if (u * u + v * v > 1.12) { out.push(0); continue; }
        var r = Math.sqrt((u - gaze) * (u - gaze) + v * v);
        var ring = LEVELS[level].rings.filter(function (q) { return r <= q[0]; })[0] || LEVELS[level].rings[LEVELS[level].rings.length - 1];
        out.push(ring[1]);
      }
    }
    return out;
  }

  /* Pixel counts for one set-up. */
  function count(o) {
    var set = HEADSETS[o.headset];
    var perEye = Math.round(set.w * o.scale) * Math.round(set.h * o.scale);
    var t = tiles(o.level, o.level === "eye" ? o.gaze : 0);
    var share = t.reduce(function (sum, rate) { return sum + (rate ? 1 / rate : 0); }, 0) / t.length;
    return {
      width: Math.round(set.w * o.scale), height: Math.round(set.h * o.scale),
      drawn: perEye * 2,                      // pixels in both eye buffers
      shaded: Math.round(perEye * 2 * share), // shading results in both
      share: share,
      perSecond: perEye * 2 * share * o.hz,
      budget: 1000 / o.hz
    };
  }

  HB.vrPixels = { count: count, tiles: tiles, flat: FLAT, headsets: HEADSETS };

  function init(root) {
    var state = { headset: "quest", scale: 1, hz: 90, level: "off", gaze: 0 };

    root.replaceChildren();
    root.appendChild(h("div", { class: "demo-head" }, [
      h("span", { class: "label", text: "Interactive" }),
      h("span", { class: "demo-title", text: "Pixel budget for two eyes" }),
      h("span", { class: "demo-hint", text: "Pick a headset, then find the pixels nobody would miss." })
    ]));
    var gaze = HB.slider("vr-gaze", "Eye looks", {
      min: -60, max: 60, step: 10, value: 0,
      format: function (v) { return v === 0 ? "straight ahead" : Math.abs(v) + "% " + (v < 0 ? "left" : "right"); }
    }, function (v) { state.gaze = v / 100; draw(); });
    root.appendChild(h("div", { class: "demo-controls" }, [
      HB.segmented("Headset", Object.keys(HEADSETS).map(function (k) { return { value: k, label: HEADSETS[k].label }; }), state.headset, function (v) { state.headset = v; draw(); }),
      HB.segmented("Refresh rate", [{ value: "72", label: "72" }, { value: "90", label: "90" }, { value: "120", label: "120 Hz" }], "90", function (v) { state.hz = Number(v); draw(); }),
      HB.slider("vr-scale", "Render scale", {
        min: 0.7, max: 1.5, step: 0.1, value: 1, format: function (v) { return Number(v).toFixed(1) + "×"; }
      }, function (v) { state.scale = Number(v); draw(); }),
      HB.segmented("Foveation", Object.keys(LEVELS).map(function (k) { return { value: k, label: LEVELS[k].label }; }), state.level, function (v) {
        state.level = v;
        HB.setDisabled(gaze, v !== "eye");
        draw();
      }),
      gaze
    ]));
    HB.setDisabled(gaze, true);

    var svg = el("svg", { class: "dg is-mid", viewBox: "0 0 720 312", role: "img" });
    root.appendChild(h("div", { class: "demo-stage" }, [svg]));
    var layer = el("g", null, svg);
    var SIZE = 14.6;
    [["Left eye", 60], ["Right eye", 394]].forEach(function (e) {
      el("text", { x: e[1] + COLS * SIZE / 2, y: 18, class: "t-small t-strong mid", text: e[0] }, svg);
    });
    [["f-acc", "every pixel shaded"], ["f-acc-soft s-acc", "1 result per 4 pixels"], ["f-sunken s-strong", "1 per 16"], ["f-none s-line", "never seen"]].forEach(function (k, i) {
      el("rect", { x: 60 + [0, 160, 330, 430][i], y: 296, width: 12, height: 12, class: k[0] }, svg);
      el("text", { x: 78 + [0, 160, 330, 430][i], y: 306, class: "t-small", text: k[1] }, svg);
    });
    var readout = h("div", { class: "demo-readout", "aria-live": "polite" });
    root.appendChild(readout);

    function cell(label, value) {
      return h("span", { class: "r" }, [h("span", { class: "label", text: label }), h("span", { class: "v", text: value })]);
    }

    function draw() {
      var c = count(state);
      var t = tiles(state.level, state.level === "eye" ? state.gaze : 0);
      layer.replaceChildren();
      [60, 394].forEach(function (x0) {
        t.forEach(function (rate, i) {
          var cls = { 0: "f-none s-line", 1: "f-acc", 4: "f-acc-soft s-acc", 16: "f-sunken s-strong" }[rate];
          el("rect", { x: x0 + (i % COLS) * SIZE, y: 26 + Math.floor(i / COLS) * SIZE, width: SIZE - 1.6, height: SIZE - 1.6, class: cls }, layer);
        });
        if (state.level === "eye") el("circle", { cx: x0 + (state.gaze + 1) / 2 * COLS * SIZE, cy: 26 + ROWS * SIZE / 2, r: 7, class: "f-pix s-surface w2" }, layer);
      });
      readout.replaceChildren(
        cell("Each eye", c.width + " × " + c.height),
        cell("Time per frame", c.budget.toFixed(1) + " ms"),
        cell("Shaded per frame", (c.shaded / 1e6).toFixed(1) + " of " + (c.drawn / 1e6).toFixed(1) + " million"),
        cell("Compared with 4K at 60 fps", (c.perSecond / FLAT).toFixed(2) + "×")
      );
      root.setAttribute("data-shaded", String(c.shaded));
      svg.setAttribute("aria-label", "Two eye buffers drawn as grids of tiles. " + ({
        off: "Every visible tile is shaded in full.",
        low: "Tiles near the edge of the lens are shaded at a quarter of the rate.",
        high: "Only the middle is shaded in full; a ring around it at a quarter and the edge at a sixteenth.",
        eye: "A small area around the point the eye looks at is shaded in full, and the rest far more coarsely."
      })[state.level] + " " + Math.round(c.share * 100) + " percent of the pixels are shaded.");
    }

    draw();
    log.debug("ready");
  }

  HB.demos.register("vr-pixels", init);
})();
