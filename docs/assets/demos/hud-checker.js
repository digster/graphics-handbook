/*
 * hud-checker.js: a small game screen with a heads-up display, seen the way
 * different players see it (chapter 9.7).
 *
 * Controls: whose eyes, how bright the scene behind the text is, what sits
 * behind the text, which two team colours, and whether the teams also have
 * different shapes. The readout gives the contrast ratio of the subtitle
 * against the worst part of its background (WCAG 2 formula) and how far
 * apart the two team colours look.
 *
 * Colour vision deficiency is simulated with the matrices of Machado,
 * Oliveira and Fernandes (2009) at full severity, applied to linear RGB.
 * They describe how colours collapse together, not what a person feels.
 *
 * window.HB.hudChecker exposes the functions for the tests.
 */
(function () {
  "use strict";

  var HB = window.HB;
  var h = HB.html;
  var el = HB.svg.el;
  var log = HB.log.scope("hud-checker");

  /* Rows of 3 × 3 matrices on linear RGB. */
  var VISION = {
    typical: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
    deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.011820, 0.042940, 0.968881],
    tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.303900],
    grey: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722]
  };

  var TEAMS = {
    redgreen: { label: "Red and green", a: [0.86, 0.24, 0.2], b: [0.42, 0.55, 0.16], names: ["Red", "Green"] },
    orangeblue: { label: "Orange and blue", a: [0.96, 0.6, 0.16], b: [0.16, 0.38, 0.86], names: ["Orange", "Blue"] }
  };

  function toLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function toSrgb(c) {
    c = Math.max(0, Math.min(1, c));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }

  /* An sRGB colour as seen with one kind of vision, still sRGB 0 to 1. */
  function simulate(rgb, vision) {
    var m = VISION[vision];
    var l = rgb.map(toLinear);
    return [0, 1, 2].map(function (r) {
      return toSrgb(m[r * 3] * l[0] + m[r * 3 + 1] * l[1] + m[r * 3 + 2] * l[2]);
    });
  }

  function luminance(rgb) {
    var l = rgb.map(toLinear);
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  }

  /* WCAG 2 contrast ratio, 1 to 21. */
  function contrast(a, b) {
    var x = luminance(a) + 0.05;
    var y = luminance(b) + 0.05;
    return Math.max(x, y) / Math.min(x, y);
  }

  /* Distance between two colours in CIE Lab (D65): about 2 is just visible,
     and markers need far more than that to be told apart at a glance. */
  function lab(rgb) {
    var l = rgb.map(toLinear);
    var xyz = [
      (0.4124 * l[0] + 0.3576 * l[1] + 0.1805 * l[2]) / 0.95047,
      0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2],
      (0.0193 * l[0] + 0.1192 * l[1] + 0.9505 * l[2]) / 1.08883
    ].map(function (t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; });
    return [116 * xyz[1] - 16, 500 * (xyz[0] - xyz[1]), 200 * (xyz[1] - xyz[2])];
  }
  function difference(a, b) {
    var p = lab(a);
    var q = lab(b);
    return Math.sqrt((p[0] - q[0]) * (p[0] - q[0]) + (p[1] - q[1]) * (p[1] - q[1]) + (p[2] - q[2]) * (p[2] - q[2]));
  }

  function mix(a, b, t) { return a.map(function (v, i) { return v * (1 - t) + b[i] * t; }); }

  HB.hudChecker = { simulate: simulate, contrast: contrast, difference: difference, teams: TEAMS, visions: Object.keys(VISION) };

  function init(root) {
    var state = { vision: "typical", light: 70, backing: "none", teams: "redgreen", shapes: false };

    root.replaceChildren();
    root.appendChild(h("div", { class: "demo-head" }, [
      h("span", { class: "label", text: "Interactive" }),
      h("span", { class: "demo-title", text: "HUD checker" }),
      h("span", { class: "demo-hint", text: "Can everyone read the subtitle and tell the teams apart?" })
    ]));
    var shapes = h("input", { type: "checkbox", id: "hud-shapes" });
    shapes.addEventListener("change", function () { state.shapes = shapes.checked; draw(); });
    root.appendChild(h("div", { class: "demo-controls" }, [
      HB.segmented("Seen by", [
        { value: "typical", label: "Typical" }, { value: "protan", label: "Protan" }, { value: "deutan", label: "Deutan" },
        { value: "tritan", label: "Tritan" }, { value: "grey", label: "Greyscale" }
      ], state.vision, function (v) { state.vision = v; draw(); }),
      HB.segmented("Behind the text", [
        { value: "none", label: "Nothing" }, { value: "shadow", label: "Dark outline" }, { value: "panel", label: "Panel" }
      ], state.backing, function (v) { state.backing = v; draw(); }),
      HB.segmented("Team colours", Object.keys(TEAMS).map(function (k) { return { value: k, label: TEAMS[k].label }; }), state.teams, function (v) { state.teams = v; draw(); }),
      h("div", { class: "control" }, [h("span", { class: "label", text: "Second cue" }), h("div", { class: "checks" }, [h("label", null, [shapes, " Different shapes"])])]),
      HB.slider("hud-light", "Scene brightness", {
        min: 5, max: 100, step: 5, value: state.light, format: function (v) { return v + "%"; }
      }, function (v) { state.light = v; draw(); })
    ]));

    var svg = el("svg", { class: "dg is-mid", viewBox: "0 0 720 320", role: "img" });
    root.appendChild(h("div", { class: "demo-stage" }, [svg]));
    var readout = h("div", { class: "demo-readout", "aria-live": "polite" });
    root.appendChild(readout);

    function cell(label, value) {
      return h("span", { class: "r" }, [h("span", { class: "label", text: label }), h("span", { class: "v", text: value })]);
    }

    function draw() {
      var k = state.light / 100;
      var see = function (rgb) {
        return "rgb(" + simulate(rgb, state.vision).map(function (v) { return Math.round(v * 255); }).join(" ") + ")";
      };
      var night = function (rgb) { return rgb.map(function (v) { return v * (0.12 + 0.88 * k); }); };
      svg.replaceChildren();
      function rect(x, y, w, hh, rgb, extra) {
        return el("rect", Object.assign({ x: x, y: y, width: w, height: hh, fill: see(rgb) }, extra || {}), svg);
      }

      // The scene: sky, hills, a pale path that runs under the subtitle.
      var sky = night([0.62, 0.8, 0.96]);
      var grass = night([0.42, 0.62, 0.3]);
      var path = night([0.95, 0.9, 0.76]);
      rect(0, 0, 720, 190, sky);
      el("path", { d: "M0,190 C120,120 220,150 330,176 S560,120 720,170 V320 H0 Z", fill: see(night([0.34, 0.5, 0.34])) }, svg);
      rect(0, 206, 720, 114, grass);
      el("path", { d: "M330,206 L390,206 L560,320 L190,320 Z", fill: see(path) }, svg);

      // Markers over eight players, alternating between the teams.
      var team = TEAMS[state.teams];
      var spots = [[70, 176], [150, 158], [238, 180], [318, 168], [404, 180], [486, 156], [570, 172], [652, 150]];
      spots.forEach(function (p, i) {
        var second = i === 1 || i === 2 || i === 4 || i === 7;
        var fill = see(second ? team.b : team.a);
        var ink = see([0.08, 0.08, 0.1]);
        el("rect", { x: p[0] - 7, y: p[1] + 8, width: 14, height: 30, rx: 6, fill: see(night([0.3, 0.3, 0.36])) }, svg);
        var y = p[1] - 10;
        if (state.shapes && second) el("rect", { x: p[0] - 9, y: y - 9, width: 18, height: 18, fill: fill, stroke: ink, "stroke-width": 2 }, svg);
        else if (state.shapes) el("polygon", { points: (p[0] - 11) + "," + (y - 9) + " " + (p[0] + 11) + "," + (y - 9) + " " + p[0] + "," + (y + 10), fill: fill, stroke: ink, "stroke-width": 2 }, svg);
        else el("circle", { cx: p[0], cy: y, r: 9, fill: fill, stroke: ink, "stroke-width": 2 }, svg);
      });

      // Subtitle: white text over grass and the pale path.
      var white = [0.96, 0.96, 0.96];
      var behind = { grass: grass, path: path };
      if (state.backing === "panel") {
        var panel = [0.05, 0.05, 0.07];
        el("rect", { x: 160, y: 246, width: 400, height: 50, rx: 6, fill: see(panel), "fill-opacity": 0.8 }, svg);
        behind = { grass: mix(grass, panel, 0.8), path: mix(path, panel, 0.8) };
      } else if (state.backing === "shadow") {
        behind = { outline: [0.05, 0.05, 0.07] };
      }
      var t = el("text", {
        x: 360, y: 279, "text-anchor": "middle",
        // In the style, because diagrams.css sets the fill of every label.
        style: "fill:" + see(white) + ";font-size:24px;font-weight:600;paint-order:stroke" + (state.backing === "shadow" ? ";stroke:" + see([0.05, 0.05, 0.07]) + ";stroke-width:6px;stroke-linejoin:round" : "")
      }, svg);
      t.textContent = "Mara: Meet me at the old bridge.";

      var seen = simulate(white, state.vision);
      var ratio = Math.min.apply(null, Object.keys(behind).map(function (key) { return contrast(seen, simulate(behind[key], state.vision)); }));
      var gap = difference(simulate(team.a, state.vision), simulate(team.b, state.vision));
      var verdict = state.shapes ? "by colour or shape" : gap > 40 ? "easily" : gap > 22 ? "with effort" : "hardly at all";
      readout.replaceChildren(
        cell("Subtitle contrast, worst spot", ratio.toFixed(1) + " : 1"),
        cell("Against the 4.5 : 1 guideline", ratio >= 4.5 ? "passes" : "fails"),
        cell("Colour gap between teams", gap.toFixed(0)),
        cell("Teams can be told apart", verdict)
      );
      root.setAttribute("data-ratio", ratio.toFixed(2));
      root.setAttribute("data-gap", gap.toFixed(1));
      svg.setAttribute("aria-label", "A game screen with eight players marked in " + team.label.toLowerCase() +
        (state.shapes ? ", with a different marker shape for each team" : ", all with round markers") +
        ", and a white subtitle over a pale path" + ({ none: "", shadow: ", outlined in black", panel: ", on a dark panel" })[state.backing] +
        ". Subtitle contrast is " + ratio.toFixed(1) + " to 1. The teams can be told apart " + verdict + ".");
    }

    draw();
    log.debug("ready");
  }

  HB.demos.register("hud-checker", init);
})();
