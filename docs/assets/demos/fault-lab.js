/*
 * fault-lab.js: the Lantern Courtyard with one thing broken at a time.
 *
 * Browse: pick a fault, flip between broken and fixed, read the cause and
 * the first thing to check. Quiz: a fault is shown without its name and the
 * reader picks from four.
 *
 * The faults themselves live in courtyard.js (FAULTS), where each one is a
 * real mistake in the renderer. This file adds what a reader needs to act on
 * it. Without WebGL 2 it falls back to photographs of the same faults.
 * Loads after the courtyard scripts. window.HB.faultLab exposes the
 * entries for the tests.
 */
(function () {
  "use strict";

  var HB = window.HB;
  var h = HB.html;
  var log = HB.log.scope("fault-lab");

  /* id -> [chapter that explains it, first thing to check, family]. Quiz
     answers come from the same family where possible, so the choice is
     between things that are easy to mix up. */
  var NOTES = {
    "shadow-acne": ["7.4", "Raise slope-scaled bias and normal offset a little, before constant bias.", "shadow"],
    "peter-panning": ["7.4", "Read the bias values per light; the fix for acne has usually gone too far.", "shadow"],
    "blocky-shadows": ["7.4", "How many centimetres one shadow texel covers near the camera.", "shadow"],
    "shadow-cutoff": ["7.5", "The shadow distance setting, and what fades in to replace shadows beyond it.", "shadow"],
    "ao-halos": ["8.3", "The radius and the range or thickness setting of the AO effect.", "dark"],
    "ao-noise": ["8.3", "Whether the AO blur or denoiser is running at this quality level.", "surface"],
    "ao-dirty": ["8.3", "Whether AO is applied to direct light, and whether baked AO is counted as well.", "dark"],
    "flipped-normals": ["6.4", "The import setting for the green channel: DirectX or OpenGL.", "surface"],
    "blurry-textures": ["6.3", "The streaming pool: wanted memory against available memory.", "surface"],
    "no-mips": ["6.2", "Whether the texture was imported with mipmaps.", "surface"],
    "missing-material": ["5.6", "The log, for a missing material or a shader that failed to compile.", "surface"],
    "inside-out": ["4.1", "The winding order, or a negative scale on export.", "surface"],
    "z-fighting": ["5.5", "Two surfaces at the same depth: move one, or push the near plane out.", "surface"],
    "washed-out": ["3.2", "How many times the sRGB curve is applied between the texture and the screen.", "colour"],
    "too-dark": ["3.2", "Whether the last step converts linear light to sRGB at all.", "colour"],
    "banding": ["3.2", "The bit depth of every buffer the gradient passes through, and dithering.", "colour"],
    "bloom-heavy": ["9.4", "The bloom threshold, in the same units as the scene's light.", "colour"],
    "nan": ["12.3", "A frame capture: find the first pass with NaN in it, then divisions, square roots and powers.", "dark"],
    "black-reflections": ["8.4", "What the reflection falls back to when a ray leaves the screen.", "dark"],
    "no-aa": ["9.2", "Which anti-aliasing is on, and whether it runs at this quality level.", "surface"]
  };

  HB.faultLab = { notes: NOTES };

  function init(root) {
    var ids = HB.courtyard.faults;
    var labels = HB.courtyard.labels;
    var state = { fault: ids[0], fixed: false, quiz: null, right: 0, asked: 0 };
    var rand = Math.random;

    root.replaceChildren();
    root.appendChild(h("div", { class: "demo-head" }, [
      h("span", { class: "label", text: "Interactive" }),
      h("span", { class: "demo-title", text: "Fault lab" }),
      h("span", { class: "demo-hint", text: "One real mistake at a time in a real renderer." })
    ]));

    var select = h("select", { id: "fault-pick" }, ids.map(function (id) { return h("option", { value: id, text: labels[id] }); }));
    var pick = h("div", { class: "control" }, [h("label", { class: "label", for: "fault-pick", text: "Fault" }), select]);
    var compare = HB.segmented("Show", [{ value: "broken", label: "Broken" }, { value: "fixed", label: "Fixed" }], "broken", function (v) {
      state.fixed = v === "fixed";
      show();
    });
    var mode = HB.segmented("Mode", [{ value: "browse", label: "Browse" }, { value: "quiz", label: "Quiz me" }], "browse", function (v) {
      if (v === "quiz") nextQuestion();
      else { state.quiz = null; describe(); show(); }
    });
    root.appendChild(h("div", { class: "demo-controls" }, [mode, pick, compare]));

    var stage = h("div", { class: "fault-stage", "data-bare": "on", "data-view": "final" });
    root.appendChild(stage);
    var view = HB.courtyard.mount(stage);
    var panel = h("div", { class: "demo-note", "aria-live": "polite" });
    root.appendChild(panel);

    var live = Boolean(view);
    if (!live) {
      // No WebGL 2: show the photographs taken for the symptom cards. They
      // have no repaired twin, so only the comparison goes.
      compare.hidden = true;
      var photo = h("img", { width: 480, height: 260, style: "display:block;width:100%;height:auto;border-radius:var(--radius-m)" });
      stage.replaceChildren(photo);
      view = {
        setView: function (id) {
          photo.src = "assets/img/fault/" + id + ".webp";
          photo.alt = state.quiz ? "The courtyard with one thing wrong." : HB.courtyard.descriptions[id];
        }
      };
    }

    function show() {
      view.setView(state.fault, state.fixed);
      root.setAttribute("data-fault", state.fault);
    }

    function setCompare(value) {
      compare.querySelectorAll("button").forEach(function (b, i) {
        b.setAttribute("aria-pressed", (i === 0) === (value === "broken") ? "true" : "false");
      });
      state.fixed = value === "fixed";
    }

    function explain() {
      var note = NOTES[state.fault];
      var ch = HB.nav.byNum(note[0]);
      return [
        h("p", null, [h("strong", { text: labels[state.fault] + ". " }), HB.courtyard.descriptions[state.fault]]),
        h("p", null, [h("strong", { text: "Check first: " }), note[1] + " ", h("a", { href: ch.file, text: "Explained in " + ch.num + " " + ch.title }), "."])
      ];
    }

    function describe() {
      pick.hidden = false;
      panel.replaceChildren.apply(panel, explain());
    }

    /* ---------- Quiz ---------- */

    function shuffle(list) {
      var out = list.slice();
      for (var i = out.length - 1; i > 0; i--) {
        var j = Math.floor(rand() * (i + 1));
        var t = out[i]; out[i] = out[j]; out[j] = t;
      }
      return out;
    }

    function nextQuestion() {
      var answer = shuffle(ids.filter(function (id) { return id !== state.fault; }))[0];
      var family = NOTES[answer][2];
      var others = shuffle(ids.filter(function (id) { return id !== answer; }));
      others.sort(function (a, b) { return (NOTES[b][2] === family) - (NOTES[a][2] === family); });
      state.fault = answer;
      state.quiz = shuffle([answer].concat(others.slice(0, 3)));
      pick.hidden = true;
      setCompare("broken");
      show();
      var buttons = state.quiz.map(function (id) {
        var b = h("button", { class: "btn", type: "button", "data-answer": id, text: labels[id] });
        b.addEventListener("click", function () { answerWith(id); });
        return b;
      });
      panel.replaceChildren(
        h("p", null, [h("strong", { text: "What is wrong with this picture? " }), live ? "Switch to Fixed if you need a hint." : ""]),
        h("p", { class: "review-actions" }, buttons)
      );
    }

    function answerWith(id) {
      var ok = id === state.fault;
      state.asked++;
      if (ok) state.right++;
      select.value = state.fault;
      var next = h("button", { class: "btn is-primary", type: "button", text: "Next picture" });
      next.addEventListener("click", nextQuestion);
      var verdict = h("p", { class: "quiz-verdict" }, [
        h("strong", { text: ok ? "Yes. " : "Not " + labels[id].toLowerCase() + ". " }),
        state.right + " of " + state.asked + " so far."
      ]);
      panel.replaceChildren.apply(panel, [verdict].concat(explain(), [h("p", { class: "review-actions" }, [next])]));
      next.focus({ preventScroll: true });
    }

    select.addEventListener("change", function () {
      state.fault = select.value;
      setCompare("broken");
      describe();
      show();
    });

    describe();
    show();
    log.debug("ready", ids.length + " faults");
  }

  HB.demos.register("fault-lab", init);
})();
