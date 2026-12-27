/*
 * texture-budget.js: a level's texture memory, added up (chapter 6.3).
 *
 * Every number is arithmetic: width × height × bits per texel, plus a third
 * for the mip chain. Streaming is modelled by one assumption, that a share
 * of the materials is close enough to need full size while the rest sits two
 * mips lower, a sixteenth of the memory.
 *
 * window.HB.textureBudget exposes the arithmetic.
 */
(function () {
  "use strict";

  var HB = window.HB;
  var h = HB.html;
  var el = HB.svg.el;
  var log = HB.log.scope("texture-budget");

  // Bits per texel for the base colour, normal and packed-mask maps.
  var FORMATS = {
    raw: { label: "Uncompressed", bits: [32, 32, 32], note: "RGBA8 for everything" },
    small: { label: "BC1 and BC5", bits: [4, 8, 4], note: "BC1 colour and masks, BC5 normals" },
    best: { label: "BC7 and BC5", bits: [8, 8, 8], note: "BC7 colour and masks, BC5 normals" },
    astc: { label: "ASTC 6 × 6", bits: [3.56, 3.56, 3.56], note: "phones and tablets" }
  };
  var BUDGETS = [["phone", "Phone", 512], ["handheld", "Handheld", 1536], ["console", "Console, PC", 3072]];
  var NEAR = 0.2;          // share of materials at full size when streaming

  /* Bytes for one map with its mip chain. */
  function mapBytes(size, bits) { return size * size * bits / 8 * 4 / 3; }

  function total(o) {
    var each = FORMATS[o.format].bits.map(function (b) { return mapBytes(o.size, b); });
    var one = each[0] + each[1] + each[2];
    var factor = o.streaming ? NEAR + (1 - NEAR) / 16 : 1;
    var MB = 1024 * 1024;
    return {
      material: one / MB,
      maps: each.map(function (b) { return b * o.count * factor / MB; }),
      mb: one * o.count * factor / MB
    };
  }

  HB.textureBudget = { total: total, mapBytes: mapBytes, budgets: BUDGETS };

  function init(root) {
    var state = { size: 2048, format: "raw", count: 100, streaming: false, budget: "console" };
    root.replaceChildren(HB.demoHead("Texture budget", "Fit the level into the budget without making anything look worse up close."));
    var stream = h("input", { type: "checkbox", id: "tb-stream" });
    stream.addEventListener("change", function () { state.streaming = stream.checked; draw(); });
    root.appendChild(h("div", { class: "demo-controls" }, [
      HB.segmented("Texture size", [{ value: "1024", label: "1K" }, { value: "2048", label: "2K" }, { value: "4096", label: "4K" }], "2048", function (v) { state.size = Number(v); draw(); }),
      HB.segmented("Formats", Object.keys(FORMATS).map(function (k) { return { value: k, label: FORMATS[k].label }; }), state.format, function (v) { state.format = v; draw(); }),
      HB.slider("tb-count", "Materials in the level", { min: 20, max: 400, step: 10, value: 100 }, function (v) { state.count = Number(v); draw(); }),
      h("div", { class: "control" }, [h("span", { class: "label", text: "Streaming" }), h("div", { class: "checks" }, [h("label", null, [stream, " Load only the mips in view"])])]),
      HB.segmented("Budget", BUDGETS.map(function (b) { return { value: b[0], label: b[1] }; }), state.budget, function (v) { state.budget = v; draw(); })
    ]));
    var svg = el("svg", { class: "dg is-mid", viewBox: "0 0 720 150", role: "img" });
    root.appendChild(h("div", { class: "demo-stage" }, [svg]));
    var read = HB.readout();
    root.appendChild(read.node);

    function size(mb) { return mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb.toFixed(mb < 10 ? 1 : 0) + " MB"; }

    function draw() {
      var t = total(state);
      var budget = BUDGETS.filter(function (b) { return b[0] === state.budget; })[0][2];
      var span = Math.max(budget * 1.35, t.mb * 1.06);
      var X = function (mb) { return mb / span * 680; };
      svg.replaceChildren();
      el("rect", { x: 20, y: 40, width: X(budget), height: 56, class: "f-geo-soft s-geo" }, svg);
      var x = 20;
      t.maps.forEach(function (mb, i) {
        var w = X(mb);
        el("rect", { x: x, y: 48, width: Math.max(1, w), height: 40, class: ["f-acc", "f-lit", "f-pix"][i] }, svg);
        x += w;
      });
      el("line", { x1: 20 + X(budget), y1: 30, x2: 20 + X(budget), y2: 106, class: "s-geo w3" }, svg);
      var right = X(budget) > 560;
      el("text", { x: 20 + X(budget) + (right ? -8 : 0), y: 24, class: "t-small t-geo t-strong " + (right ? "end" : "mid"), text: "budget " + size(budget) }, svg);
      [["f-acc", "base colour"], ["f-lit", "normals"], ["f-pix", "roughness, metal, AO"]].forEach(function (k, i) {
        el("rect", { x: 20 + i * 130, y: 122, width: 12, height: 12, class: k[0] }, svg);
        el("text", { x: 38 + i * 130, y: 132, class: "t-small", text: k[1] }, svg);
      });
      el("text", { x: 700, y: 132, class: "t-small t-muted end", text: FORMATS[state.format].note }, svg);
      var ok = t.mb <= budget;
      read.set([
        ["One material, three maps", size(t.material)],
        ["In memory", size(t.mb)],
        ["Of the budget", Math.round(100 * t.mb / budget) + "%"],
        ["Result", ok ? "fits" : size(t.mb - budget) + " too much"]
      ]);
      root.setAttribute("data-mb", t.mb.toFixed(1));
      svg.setAttribute("aria-label", "A bar of " + size(t.mb) + " of textures against a budget of " + size(budget) + ". " + (ok ? "It fits." : "It does not fit."));
    }
    draw();
    log.debug("ready");
  }

  HB.demos.register("texture-budget", init);
})();
