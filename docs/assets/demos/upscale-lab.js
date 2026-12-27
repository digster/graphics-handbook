/*
 * upscale-lab.js: what upscaling and frame generation do to frame rate and
 * to response (chapter 9.3).
 *
 * A simple model, meant for the shape of the trade-off and not for real
 * budgets: GPU time per rendered frame is a fixed part (shadows, geometry)
 * plus a part per rendered pixel plus the upscaler's own cost at output
 * resolution. Frame generation shows extra frames between two real ones, so
 * the newer real frame has to wait: half a rendered frame at 2×, three
 * quarters at 4×, plus the time to generate, as in the chapter's timeline.
 *
 * window.HB.upscaleLab exposes the model.
 */
(function () {
  "use strict";

  var HB = window.HB;
  var h = HB.html;
  var el = HB.svg.el;
  var log = HB.log.scope("upscale-lab");

  var OUTPUT = { "1080": [1920, 1080], "1440": [2560, 1440], "2160": [3840, 2160] };
  // Ratio per axis, as shared by DLSS and FSR.
  var MODES = [["native", "Native", 1], ["quality", "Quality", 1.5], ["performance", "Performance", 2], ["ultra", "Ultra Performance", 3]];
  var FIXED = 3.5;         // ms that do not depend on resolution
  var PER_MPIX = 2.1;      // ms per million rendered pixels
  var UPSCALE = 0.12;      // ms per million output pixels
  var GENERATE = { 1: 0, 2: 1.7, 4: 3.3 };

  function model(o) {
    var out = OUTPUT[o.output];
    var ratio = MODES.filter(function (m) { return m[0] === o.mode; })[0][2];
    var w = Math.round(out[0] / ratio);
    var hh = Math.round(out[1] / ratio);
    var ms = (FIXED + PER_MPIX * w * hh / 1e6) * o.load + (ratio > 1 ? UPSCALE * out[0] * out[1] / 1e6 : 0);
    var hold = o.gen === 1 ? 0 : ms * (o.gen === 2 ? 0.5 : 0.75) + GENERATE[o.gen];
    return {
      w: w, h: hh, share: w * hh / (out[0] * out[1]),
      ms: ms, rendered: 1000 / ms, shown: 1000 / ms * o.gen,
      latency: ms * 2 + hold, hold: hold,
      recover: Math.round(ratio * ratio)     // frames until every shown pixel had a real sample
    };
  }

  HB.upscaleLab = { model: model };

  function init(root) {
    var state = { output: "2160", mode: "native", load: 1, gen: 1 };
    root.replaceChildren(HB.demoHead("Pixels, frames and response", "Reach 120 on the counter. Then look at the response time."));
    root.appendChild(h("div", { class: "demo-controls" }, [
      HB.segmented("Output", [{ value: "1080", label: "1080p" }, { value: "1440", label: "1440p" }, { value: "2160", label: "4K" }], state.output, function (v) { state.output = v; draw(); }),
      HB.segmented("Upscaling", MODES.map(function (m) { return { value: m[0], label: m[1] }; }), state.mode, function (v) { state.mode = v; draw(); }),
      HB.segmented("Frame generation", [{ value: "1", label: "Off" }, { value: "2", label: "2×" }, { value: "4", label: "4×" }], "1", function (v) { state.gen = Number(v); draw(); }),
      HB.slider("up-load", "Scene weight", { min: 0.5, max: 2, step: 0.1, value: 1, format: function (v) { return Number(v).toFixed(1) + "×"; } }, function (v) { state.load = Number(v); draw(); })
    ]));
    var svg = el("svg", { class: "dg is-mid", viewBox: "0 0 720 236", role: "img" });
    root.appendChild(h("div", { class: "demo-stage" }, [svg]));
    var read = HB.readout();
    root.append(read.node, h("p", { class: "demo-hint", text: "An illustrative cost model. The ratios and the waiting rule are real, the milliseconds are not your game's." }));

    function draw() {
      var m = model(state);
      svg.replaceChildren();
      // Left: how much of the output picture is really rendered.
      var W = 200;
      var H = 112.5;
      el("text", { x: 20, y: 20, class: "t-caps", text: "PIXELS SHADED" }, svg);
      el("rect", { x: 20, y: 34, width: W, height: H, class: "f-sunken s-strong" }, svg);
      el("rect", { x: 20, y: 34, width: W * Math.sqrt(m.share), height: H * Math.sqrt(m.share), class: "f-acc-soft s-acc w15" }, svg);
      el("text", { x: 20, y: 168, class: "t-small t-strong t-acc", text: m.w + " × " + m.h }, svg);
      el("text", { x: 20, y: 185, class: "t-small t-muted", text: Math.round(m.share * 100) + "% of the picture" }, svg);
      // Right: a tenth of a second of frames.
      var x0 = 262;
      var X = function (ms) { return x0 + ms * 4.3; };
      el("text", { x: x0, y: 20, class: "t-caps", text: "ONE TENTH OF A SECOND" }, svg);
      var i;
      for (i = 0; i * m.ms < 100; i++) {
        var end = Math.min(100, (i + 1) * m.ms);
        el("rect", { x: X(i * m.ms), y: 34, width: Math.max(1, (end - i * m.ms) * 4.3 - 1.5), height: 30, class: "f-lit-soft s-lit" }, svg);
      }
      el("text", { x: x0, y: 80, class: "t-small t-muted", text: "the GPU renders" }, svg);
      var step = m.ms / state.gen;
      for (i = 0; i * step < 100; i++) {
        var real = i % state.gen === 0;
        el("rect", { x: X(i * step), y: 94, width: Math.max(1, Math.min(step, 100 - i * step) * 4.3 - 1.5), height: 30, class: real ? "f-acc" : "f-surface s-acc dash" }, svg);
      }
      el("text", { x: x0, y: 140, class: "t-small t-muted", text: state.gen === 1 ? "the screen shows" : "the screen shows: solid is rendered, dashed is generated" }, svg);
      var L = Math.min(100, m.latency);
      el("line", { x1: X(0), y1: 162, x2: X(L), y2: 162, class: "s-pix w3" }, svg);
      el("line", { x1: X(0), y1: 155, x2: X(0), y2: 169, class: "s-pix w2" }, svg);
      el("line", { x1: X(L), y1: 155, x2: X(L), y2: 169, class: "s-pix w2" }, svg);
      el("text", { x: X(0), y: 185, class: "t-small t-pix", text: "from button to picture, " + Math.round(m.latency) + " ms" }, svg);
      el("text", { x: 20, y: 222, class: "t-small t-muted", text: "After a camera cut, every pixel has had a real sample after " + (m.recover === 1 ? "1 frame." : m.recover + " frames, " + Math.round(m.recover * m.ms) + " ms.") }, svg);
      read.set([
        ["Rendered", Math.round(m.rendered) + " fps"],
        ["Shown", Math.round(m.shown) + " fps"],
        ["GPU time per rendered frame", m.ms.toFixed(1) + " ms"],
        ["Button to picture", Math.round(m.latency) + " ms"]
      ]);
      root.setAttribute("data-shown", String(Math.round(m.shown)));
      svg.setAttribute("aria-label", "The game renders " + m.w + " by " + m.h + " pixels, " + Math.round(m.share * 100) + " percent of the output, at " + Math.round(m.rendered) +
        " frames per second. The screen shows " + Math.round(m.shown) + ". A button press reaches the screen after about " + Math.round(m.latency) + " milliseconds.");
    }
    draw();
    log.debug("ready");
  }

  HB.demos.register("upscale-lab", init);
})();
