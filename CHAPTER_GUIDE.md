# Chapter writing guide

How to write one chapter of the Graphics Handbook so it matches the rest.
Read this, then read `docs/04-2-vertex-buffers.html` end to end: it is the
reference chapter. `ARCHITECTURE.md` explains how the site works.

## The reader

A sharp game lead or developer who has never opened a renderer and will
direct AI agents to do much of the hands-on work. They need to recognise
techniques, know what they cost, spot how they fail, and brief and review
the work. They do not need to write a renderer. Explain everything they need
to follow the chapter; never assume graphics knowledge the book has not given
them yet.

## Voice

- Plain, direct, short sentences. Active voice. A knowledgeable colleague
  explaining at a whiteboard.
- Concrete over abstract: real numbers, real units, real engine names.
  "A 1080p frame has 2,073,600 pixels" beats "a frame has many pixels".
- No em-dash asides, no "not X but Y" constructions, no colon-then-reveal
  sentences, no scare quotes around invented labels, no stock phrases
  ("worth noting", "it's important to", "dive into", "in today's world").
- British spelling, matching the existing chapters (colour, optimise, grey).
- Every claim about an engine, a GPU, a paper or a number must be true.
  Check engine setting names, defaults and version details against the
  official documentation with web search before writing them, and record
  the versions checked in the engines `.stamp`. If you cannot verify
  something, leave it out rather than guess.
- When a simplification hides detail, say so in a `.note[data-kind="simplified"]`.

## Structure (enforced by the tests)

Copy the head, body attributes, shell containers and script tags from the
reference chapter and set the title, description and `data-page`. The build
fills in the rest of the head, the reading time, cross-reference labels and
the previous and next links. Then:

1. `<header class="chapter-head">`: eyebrow `Part N · Part title`, `<h1>` with
   `<span class="ch-num">N.M</span>` then the title from `nav.js`, a one or
   two sentence `.lead`, and a `.chapter-meta` list: Builds on, Leads to
   (cross-references), Reading time, Interactive (if any).
2. Eight sections, in this order, each exactly
   `<section class="beat" id="X" data-beat="X">` with
   `<h2 class="beat-title"><span class="beat-num">K</span> Name</h2>`
   (beat 1 uses `class="beat-title is-quiet"`):

   | # | id | Name | What goes in it |
   | --- | --- | --- | --- |
   | 1 | `picture` | The picture | One figure that holds the whole idea. |
   | 2 | `plain` | In plain words | The idea without jargon, an `.analogy` block (everyday comparison + the problem it solves), a `figure.vignette` that draws the comparison, and a `.note[data-kind="lead"]` "Why a lead cares". |
   | 3 | `how` | How it works | Numbered `.step` blocks, each with `<h3 class="step-title" id="...">`. The mechanism, step by step, with a figure for each important idea. Optional `details.fold` for maths or code. |
   | 4 | `cost` | What it costs | Milliseconds, memory, bandwidth, people-time or money as fits the topic. Worked numbers. A `.grows` list of what makes the cost grow. |
   | 5 | `breaks` | How it breaks | A `.symptoms` gallery: each `.symptom` has a thumbnail, an `<h3>`, a Cause and an Ask for. The thumbnail is a 240 × 130 SVG, or a photograph of the courtyard with that fault switched on (`assets/img/fault/`). Describe it in words a player would use: the symptom search reads the description. |
   | 6 | `engines` | In the engines | A `table.engines` comparing Unreal Engine 5, Unity 6 and Godot 4 (add URP/HDRP columns if they differ), then a `.stamp` with the doc versions checked. |
   | 7 | `ai` | Say it to your AI | Two `.prompt` briefs (head, body, why) and a `.review-list` of questions to ask when reviewing AI work on this topic. |
   | 8 | `check` | Check yourself | `ol.quiz` with three questions and `details` answers, a "Terms introduced" `.chips` list, and a `.next-card`. |

3. `<section class="sources" id="sources">` with real links (papers, talks,
   official docs). Every link must be one you opened.

For non-technical chapters (production, roles, platforms) keep all eight
beats and interpret them sensibly: "What it costs" is time, money,
headcount or risk; "How it breaks" is how projects and pipelines fail;
"In the engines" compares how each engine handles the topic.

## Visuals

The handbook is highly visual. Aim for one figure per important idea: a
typical chapter has 8 to 12 figures, not counting the symptom thumbnails. Give every step a
figure, a table or an interactive.

A figure that is mostly words is a table, a set of cards or annotated code
(`figure.is-text` with `.fig-table`, `.fig-cards`, `.check-cols`,
`.code-notes`). Draw only what has a shape.

- Diagrams are inline SVG inside `<figure>` with `<figcaption>`. Start the caption
  with a bold one-line claim (`<b>...</b>`), then explain.
- `<svg class="dg is-wide" viewBox="0 0 900 H" role="img" aria-label="...">`.
  The aria-label states what the picture shows, as a sentence.
- Use only the classes in `docs/assets/css/diagrams.css`: `t-*` text roles,
  `f-*` fills, `s-*` strokes, `w2 w3 w15 dash dot-dash round`, `mid end`
  for text anchoring, `stop-*` for gradient stops. Never a literal colour.
- Colour meaning is fixed across the book: accent (blue) = the idea this
  chapter is about; geo (teal) = geometry and vertex data; lit (amber) =
  light; pix (rose) = screen-space data (depth, G-buffer, post). Neutral
  shapes use `f-surface s-strong`, `f-solid`, `f-sunken`.
- Put `t-*` classes on each `<text>` element: on a `<g>` they do not reach
  the text inside it.
- Label sizes come from the classes: 13px by default, `t-small` 12, `t-caps`
  11, `t-head` 14. Use `t-tight` only when nothing else fits. SVG collapses
  spaces, so align columns with separate `<text>` elements.
- No label may touch another, leave the drawing or have a line through it. If
  a label must sit on a line, add `t-halo` (and `on-sunken`, `on-acc-soft`...
  for its background) and place it after the line.
- A diagram that contains links uses `role="group"` instead of `role="img"`.
- Ids inside `<defs>` (markers, gradients, filters, patterns) must be unique
  in the page: prefix them per figure (`pic-arr`, `lay-arr`).
- Compute positions that encode numbers (bars to scale, angles, byte
  offsets). Check every number in a figure against the prose.
- Pictures of GPU buffers (depth images, AO textures) use `f-buf-hi`,
  `f-buf-lo`, `stop-buf-lo`, which stay the same in both themes. Label text
  on top of them with `t-on-buf` (on light buffer areas) or
  `t-on-buf-dark` (on dark ones), never the theme text colours.
- Real-world colours shown as content (a red wall, candlelight, daylight,
  blue sky) use `f-paint-red`, `f-paint-green`, `f-paint-candle`,
  `f-paint-tungsten`, `f-paint-daylight`, `f-paint-sky` (and the matching
  `--paint-*` tokens in canvas demos). Never borrow the semantic hues for
  them.
- Soft shading and blur: SVG filters (`feGaussianBlur`, `feTurbulence`) are
  fine; see the ambient occlusion chapter for examples.

## Terms and links

- Introduce each new term once with `<dfn class="term" data-term="id">`.
  Every glossary entry whose `ch` is your chapter must be introduced this way.
- Mention a term from another chapter with
  `<a class="term" data-term="id" href="glossary.html#id">text</a>`.
  If that term's chapter comes after yours in the book, add `data-forward`.
  Only link ids that exist in `docs/assets/js/data/glossary.js` or in your
  own draft file. Otherwise write the word as plain text.
- Link other chapters with `<a class="xref" data-ch="N.M">N.M Title</a>`;
  the shell turns it into a link or points it at the contents. This also
  works for an `<a class="xref" data-ch="N.M">` wrapping `<text>` inside an
  SVG diagram.
- External links use full `https://` URLs. Never link to local files outside
  `docs/`.

## Interactives

Chapters marked interactive in the plan get one. Build it as
`docs/assets/demos/<name>.js`, registered with
`HB.demos.register("<name>", init)` and placed in the page as
`<div class="demo" data-demo="<name>"><p class="demo-hint">no-JS fallback sentence</p></div>`
inside a figure. Load `assets/demos/kit.js` then your script after
`shell.js`. Read `docs/assets/demos/kit.js` and one existing demo first.

- Prefer SVG built with `HB.svg.el` and diagram classes; it themes itself.
  Use a canvas only for per-pixel work; read colours with
  `HB.demos.color("ink")` and redraw on the `hb:themechange` event.
- Heading and numbers: `HB.demoHead(title, hint)` and `HB.readout()`.
- Controls: `HB.segmented`, `HB.slider`, checkboxes in `.checks`. Dragging:
  `HB.draggable` (it adds keyboard arrows). Every control must change what is
  shown from the opening state; switch off the ones that do not apply with
  `HB.setDisabled`.
- Expose the arithmetic as `window.HB.<name>` and test it, especially any
  number the chapter quotes.
- Picking one of many drawn examples: use the thumbnail picker classes in
  `diagrams.css` (`.thumb-picker`, `.thumb-grid`, `.thumb-btn`,
  `.thumb-preview`); set only `aria-pressed` on the buttons and let the
  stylesheet draw the selected state. `symptom-gallery.js` is the example.
  No layout or colour in inline styles.
- Open in a meaningful state that already shows the point, with a readout
  (`.demo-readout`).
- No `fetch`, no modules, no timers that run while off screen, respect
  `HB.demos.reducedMotion()`. Log with `HB.log.scope("<name>")`.
- Must not throw or log errors; it must reach `data-demo-ready`.

## The Lantern Courtyard

Chapters from Part 4 onward can show the shared 3D scene and its buffers:

```html
<figure>
  <div class="demo" data-demo="courtyard" data-view="normals" data-views="final,normals,depth">
    <p class="demo-hint">Fallback sentence describing what the view shows.</p>
  </div>
  <figcaption><b>Claim.</b> Explanation.</figcaption>
</figure>
```

Load `assets/demos/kit.js`, then `courtyard-gl.js`, `courtyard-shaders.js`
and `courtyard.js`, in that order. Views: `final, wireframe, albedo,
normals, depth, roughness, shadow-map, ao, lighting, no-ao, no-shadows,
ssr, fog-off, bloom, hdr-clipped, triangles`, and the faults listed in `FAULTS`
in `courtyard.js`, such as `shadow-acne`. Use `data-views` to let the
reader switch between the views your chapter discusses (keep it to the
relevant few), `data-orbit="on"` when moving the camera helps, and
`data-passes="on"` only in 10.1. Each instance costs GPU time, so embed at
most two per chapter. Write the caption for the default view.

## Glossary drafts

Do not edit `glossary.js`. Put the terms your chapter introduces in a JSON
draft file (the path is given in your brief):

```json
{
  "game-loop": { "term": "Game loop", "aka": ["main loop"], "def": "One or two plain sentences.", "ch": "0.2" }
}
```

Ids are lowercase-hyphenated. Check the existing glossary first: if a term
you need is already there with `ch` set to your chapter, introduce it with a
`<dfn>` and do not redefine it. Definitions must stand alone in one or two
sentences.

## Checking your work

```bash
node tools/check-chapter.mjs 1.1 1.2 --glossary /path/to/draft.json
```

```bash
node tools/screenshot.mjs 01-1-idea-to-gold.html --each "main figure" --out /path/to/shots
```

Fix every failure. Look at every figure in light mode and at least the
complex ones with `--dark`, and fix overlaps, clipping, off-by-one geometry
and unreadable labels. Check `--phone` once for sideways overflow. Delete the
screenshots when you are done.

## Do not touch

Shared files are merged by the editor: `nav.js`, `glossary.js`,
`search-index.js`, the CSS files, `shell.js`, `kit.js`, the tests, other
chapters. Do not run git. If you need a new shared CSS component, say so in
your report instead.
