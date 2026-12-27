/*
 * leak-lab.js: why probes let light through walls (chapter 8.5).
 *
 * A view from above: bright daylight on the left, a dark room on the right,
 * a wall between them. Probes on a regular grid each know the light at their
 * own position. A point on the floor blends its four nearest probes. If some
 * of them stand outside, daylight leaks in.
 *
 * With the visibility test on, a probe on the far side of the wall is
 * ignored and the remaining ones are reweighted, which is the idea behind
 * DDGI. A probe that lands inside the wall counts as black.
 *
 * window.HB.leakLab exposes the calculation.
 */
(function () {
  "use strict";

  var HB = window.HB;
  var h = HB.html;
  var el = HB.svg.el;
  var log = HB.log.scope("leak-lab");

  var ROOM = { w: 7, h: 3 };    // metres shown
  var WALL = 3;                 // where the wall's outer face stands
  var OUT = 1;
  var IN = 0.06;

  /* Light at a probe standing at x. */
  function probe(x, thick) { return x < WALL ? OUT : x <= WALL + thick ? 0 : IN; }

  /* Light a floor point receives at x. The scene is the same along y, so the
     four-probe blend reduces to the two columns on either side. */
  function lightAt(x, o) {
    var a = (Math.floor(x / o.gap - o.shift) + o.shift) * o.gap;
    var b = a + o.gap;
    var t = (x - a) / o.gap;
    var inside = x > WALL + o.thick;
    var wa = 1 - t;
    var wb = t;
    if (o.test) {
      // Hidden: the wall stands between the probe and the point.
      if (inside && a <= WALL + o.thick) wa = 0;
      if (!inside && b >= WALL) wb = 0;
      if (wa + wb < 1e-6) return inside ? IN : OUT;
    }
    return (probe(a, o.thick) * wa + probe(b, o.thick) * wb) / (wa + wb);
  }

  /* How far into the room the light is more than double what it should be,
     and the worst value just inside the wall. */
  function measure(o) {
    var reach = 0;
    var worst = 0;
    for (var x = WALL + o.thick + 0.01; x < ROOM.w; x += 0.01) {
      var v = lightAt(x, o);
      worst = Math.max(worst, v);
      if (v > IN * 2) reach = x - WALL - o.thick;
    }
    return { reach: reach, worst: worst };
  }

  HB.leakLab = { lightAt: lightAt, measure: measure, wall: WALL, inside: IN };

  function init(root) {
    var state = { thick: 0.1, gap: 1, shift: 0.5, test: false };
    root.replaceChildren(HB.demoHead("Light leak", "Keep the daylight out of the room on the right."));
    root.appendChild(h("div", { class: "demo-controls" }, [
      HB.slider("lk-thick", "Wall thickness", { min: 0.05, max: 1.2, step: 0.05, value: 0.1, format: function (v) { return Math.round(v * 100) + " cm"; } }, function (v) { state.thick = Number(v); draw(); }),
      HB.slider("lk-gap", "Probe spacing", { min: 0.5, max: 2, step: 0.25, value: 1, format: function (v) { return Number(v).toFixed(2) + " m"; } }, function (v) { state.gap = Number(v); draw(); }),
      HB.slider("lk-shift", "Move the grid", { min: 0, max: 0.9, step: 0.1, value: 0.5, format: function (v) { return Math.round(v * 100) + "%"; } }, function (v) { state.shift = Number(v); draw(); }),
      HB.segmented("Probes", [{ value: "plain", label: "Blend the nearest" }, { value: "test", label: "Check for walls" }], "plain", function (v) { state.test = v === "test"; draw(); })
    ]));
    var S = 100;
    var svg = el("svg", { class: "dg is-mid", viewBox: "0 0 720 330", role: "img" });
    root.appendChild(h("div", { class: "demo-stage" }, [svg]));
    var read = HB.readout();
    root.appendChild(read.node);

    function draw() {
      svg.replaceChildren();
      var g = el("g", { transform: "translate(10 6)" }, svg);
      el("rect", { x: 0, y: 0, width: 700, height: 300, class: "f-buf-lo" }, g);
      for (var x = 0; x < 700; x += 5) {
        el("rect", { x: x, y: 0, width: 5.4, height: 300, class: "f-lit", opacity: Math.sqrt(lightAt((x + 2.5) / S, state)).toFixed(3) }, g);
      }
      el("rect", { x: WALL * S, y: 0, width: state.thick * S, height: 300, class: "f-ink" }, g);
      for (var px = state.shift * state.gap; px < ROOM.w; px += state.gap) {
        for (var py = 0.5; py < ROOM.h; py += state.gap) {
          var v = probe(px, state.thick);
          el("circle", { cx: px * S, cy: py * S, r: 8, class: (v === OUT ? "f-lit" : v ? "f-muted" : "f-pix") + " s-surface w2" }, g);
        }
      }
      el("text", { x: 14, y: 24, class: "t-small t-strong t-on-buf", text: "daylight" }, g);
      el("text", { x: 686, y: 24, class: "t-small t-strong t-on-buf-dark end", text: "should be dark" }, g);
      el("text", { x: 10, y: 324, class: "t-small t-muted", text: "Circles are probes: amber sees daylight, grey is inside the room, rose is stuck in the wall and reads black." }, svg);
      var m = measure(state);
      read.set([
        ["Light just inside the wall", Math.round(100 * m.worst) + "% of daylight"],
        ["It should be", Math.round(IN * 100) + "%"],
        ["Leak reaches", m.reach < 0.02 ? "nowhere" : Math.round(m.reach * 100) + " cm into the room"],
        ["Wall against probe spacing", (state.thick / state.gap).toFixed(2) + "×"]
      ]);
      root.setAttribute("data-worst", m.worst.toFixed(3));
      svg.setAttribute("aria-label", "A bright area and a dark room separated by a wall " + Math.round(state.thick * 100) + " centimetres thick, with probes every " + state.gap + " metres. " +
        (m.reach < 0.02 ? "No light leaks into the room." : "Light leaks " + Math.round(m.reach * 100) + " centimetres into the room."));
    }
    draw();
    log.debug("ready");
  }

  HB.demos.register("leak-lab", init);
})();
