/*
 * stack-planner.js: five answers in, a rendering set-up out (chapter 12.5).
 *
 * plan() follows the chapter's decision trees for render path, shadows,
 * global illumination and anti-aliasing, and names the engine's own version
 * of each choice. It also collects warnings where two answers pull against
 * each other. The result is a starting point to argue with, written out as
 * a brief the reader can copy.
 *
 * window.HB.stackPlanner exposes plan() and brief() for the tests.
 */
(function () {
  "use strict";

  var HB = window.HB;
  var h = HB.html;
  var log = HB.log.scope("stack-planner");

  var QUESTIONS = [
    { id: "platform", label: "Weakest target", options: [["phone", "Phone"], ["vr", "Standalone VR"], ["handheld", "Handheld console"], ["pc", "PC, big consoles"]] },
    { id: "engine", label: "Engine", options: [["unreal", "Unreal 5"], ["unity", "Unity 6"], ["godot", "Godot 4"]] },
    { id: "look", label: "Look", options: [["real", "Realistic"], ["style", "Stylised"], ["pixel", "Pixel art"]] },
    { id: "light", label: "While playing, light", options: [["still", "Stays the same"], ["sun", "Sun moves"], ["all", "Anything can change"]] },
    { id: "lights", label: "Lights in view", options: [["few", "A few"], ["many", "Dozens"]] }
  ];
  var START = { platform: "pc", engine: "unreal", look: "real", light: "sun", lights: "many" };

  function plan(a) {
    var tile = a.platform === "phone" || a.platform === "vr";  // tile-based GPUs
    var small = tile || a.platform === "handheld";
    var warn = [];
    var out = {};

    /* Render path: 12.5, step 1. */
    if (tile) {
      out.path = [
        { unreal: "Forward, in the mobile renderer", unity: "Forward or Forward+ in URP", godot: "Mobile renderer (forward)" }[a.engine],
        "Tile-based GPUs do forward shading and MSAA cheaply, and a large G-buffer badly.", "7.3"];
      if (a.lights === "many") warn.push("Dozens of lights on a tile-based GPU: bake most of them, or give each small area its own few.");
    } else if (a.lights === "few") {
      out.path = [
        { unreal: "Deferred (the default), or the desktop forward renderer for MSAA", unity: "Forward+ in URP", godot: "Forward+" }[a.engine],
        "With few lights either path works, so take the engine's best supported one.", "7.3"];
    } else {
      out.path = [
        { unreal: "Deferred", unity: a.look === "real" ? "Deferred+ in URP, or HDRP" : "Forward+ in URP", godot: "Forward+ (Godot has no deferred path)" }[a.engine],
        "Many lights need lists per tile or cluster, whichever path carries them.", "7.3"];
    }

    /* Shadows: step 2. */
    if (a.light === "still") out.shadows = ["Baked shadows, plus one small real-time map for things that move", "Nothing changes, so pay for shadows once, in the editor.", "8.2"];
    else if (a.engine === "unreal" && a.platform === "pc") out.shadows = ["Virtual shadow maps, with Nanite geometry", "Unreal's default here. Epic calls it a likely poor fit without Nanite.", "7.5"];
    else out.shadows = [(small ? "Cascaded shadow maps, 1 or 2 cascades" : "Cascaded shadow maps, 3 or 4 cascades") + (a.engine === "unity" && !tile ? ", cached where the renderer allows" : ""), small ? "Each cascade redraws the scene, so keep them few and the distance short." : "The standard answer for a moving sun.", "7.5"];

    /* Global illumination: step 3. */
    if (a.look === "pixel") out.gi = ["Flat ambient light, or light painted into the art", "Bounced light brings back the smooth gradients pixel art leaves out.", "7.7"];
    else if (a.light === "still") out.gi = ["Lightmaps, with light probes for moving things", "The best quality per millisecond, for lighting that never changes.", "8.2"];
    else if (small) {
      out.gi = [a.engine === "unreal" && a.platform === "handheld" ? "Lumen Lite if you can carry a Beta feature, otherwise baked probes" : { unreal: "Baked lighting and probes, with a small real-time term", unity: "Adaptive Probe Volumes, baked, with scenario blending", godot: "LightmapGI, with the probes it generates" }[a.engine],
        "Full dynamic GI does not fit this budget. Blend between a few baked states instead.", "8.2"];
      warn.push(a.light === "all" ? "“Anything can change” and this platform pull against each other. Decide which rooms really need it." : "A moving sun with baked probes needs several bakes, one for each time of day.");
    } else out.gi = [{ unreal: "Lumen, with software ray tracing as the base", unity: "Adaptive Probe Volumes; screen-space or ray-traced GI in HDRP", godot: "SDFGI for large spaces, VoxelGI for small ones" }[a.engine], "Light changes and the hardware can follow it.", "8.5"];

    /* Anti-aliasing and upscaling: step 4. */
    if (a.look === "pixel") out.aa = ["None on the art. Render small, enlarge by whole numbers", "Anti-aliasing and upscalers would blur the pixels you drew.", "7.7"];
    else if (tile) out.aa = [a.platform === "vr" ? "MSAA 4×, no temporal methods" : "MSAA 2× or 4×", a.platform === "vr" ? "A head never holds still, and temporal methods turn that into blur." : "Cheap on tile-based GPUs, and it costs no history buffers.", a.platform === "vr" ? "10.4" : "9.2"];
    else out.aa = [{ unreal: "TSR, plus DLSS, FSR or XeSS as options on PC", unity: "STP; in HDRP also DLSS and FSR 2.2", godot: "FSR 2.2, in the Forward+ renderer" }[a.engine] + (a.platform === "handheld" ? ", at half the output resolution" : ""), "One temporal pass gives anti-aliasing and buys back resolution.", "9.3"];

    if (a.look === "style") warn.push("Stylised: decide early whether a tone curve is on, and draw outlines after the temporal pass (7.7).");
    if (a.look === "pixel" && a.engine === "unreal") warn.push("Pixel art uses little of what Unreal is good at, and you will spend time switching defaults off.");
    if (a.engine === "godot" && (a.platform === "handheld" || a.platform === "pc")) warn.push("Console versions of Godot games go through third-party porting companies. Ask for a quote before you promise a date.");
    if (a.engine === "unreal" && a.platform === "phone") warn.push("On phones Unreal runs a separate mobile renderer. Nanite and Lumen in full are not part of it, so do not judge the look on a PC.");
    out.warnings = warn;
    return out;
  }

  var ROWS = [["path", "Render path"], ["shadows", "Shadows"], ["gi", "Bounced light"], ["aa", "Edges and resolution"]];

  function name(q, value) {
    return QUESTIONS.filter(function (x) { return x.id === q; })[0].options.filter(function (o) { return o[0] === value; })[0][1];
  }

  /* The result as a brief to give to an AI or a colleague. */
  function brief(a) {
    var p = plan(a);
    return ["We are choosing a rendering set-up. Weakest target: " + name("platform", a.platform) + ". Engine: " + name("engine", a.engine) + ". Look: " + name("look", a.look).toLowerCase() + ".",
      "Lighting while playing: " + name("light", a.light).toLowerCase() + ". Lights in view: " + name("lights", a.lights).toLowerCase() + ". Target frame rate: [fill in].",
      "Our starting point:"
    ].concat(ROWS.map(function (r) { return "- " + r[1] + ": " + p[r[0]][0] + "."; }),
      p.warnings.length ? ["Known tensions:"].concat(p.warnings.map(function (w) { return "- " + w; })) : [],
      ["1. Challenge each choice for our case. Say what would have to be true for the alternative to win.",
        "2. Name the exact project settings for this engine version, and which of them are hard to change later.",
        "3. Give a frame budget in milliseconds for each item, and a test scene that would prove or break it on the weakest target."]).join("\n");
  }

  HB.stackPlanner = { plan: plan, brief: brief, questions: QUESTIONS };

  function init(root) {
    var state = Object.assign({}, START);
    root.replaceChildren(HB.demoHead("Stack planner", "Five answers, one starting point, and the places where your answers disagree."));
    root.appendChild(h("div", { class: "demo-controls" }, QUESTIONS.map(function (q) {
      return HB.segmented(q.label, q.options.map(function (o) { return { value: o[0], label: o[1] }; }), state[q.id], function (v) { state[q.id] = v; draw(); });
    })));
    var body = h("tbody");
    root.appendChild(h("div", { class: "table-wrap" }, [h("table", { class: "fig-table planner-table", "aria-live": "polite" }, [
      h("thead", null, [h("tr", null, [h("th", { scope: "col", text: "Decision" }), h("th", { scope: "col", text: "Start with" }), h("th", { scope: "col", text: "Why" })])]),
      body
    ])]));
    var warnings = h("ul", { class: "demo-hint planner-warnings" });
    root.appendChild(warnings);
    var text = h("pre", { class: "prompt-body" });
    root.appendChild(h("div", { class: "prompt" }, [
      h("div", { class: "prompt-head" }, [h("span", { class: "label", text: "Brief" }), h("span", { class: "use-when", text: "Fill in the frame rate, then let someone argue with it" }), HB.copyButton(text, "Copy brief")]),
      text
    ]));

    function draw() {
      var p = plan(state);
      body.replaceChildren.apply(body, ROWS.map(function (r) {
        var ch = HB.nav.byNum(p[r[0]][2]);
        return h("tr", { "data-row": r[0] }, [
          h("th", { scope: "row", text: r[1] }),
          h("td", null, [h("strong", { text: p[r[0]][0] })]),
          h("td", null, [p[r[0]][1] + " ", h("a", { href: ch.file, text: ch.num + " " + ch.title })])
        ]);
      }));
      warnings.hidden = !p.warnings.length;
      warnings.replaceChildren.apply(warnings, p.warnings.map(function (w) { return h("li", { text: w }); }));
      text.textContent = brief(state);
    }
    draw();
    log.debug("ready");
  }

  HB.demos.register("stack-planner", init);
})();
