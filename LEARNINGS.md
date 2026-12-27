# Learnings

Things this codebase taught us the hard way. Read before changing the
related area.

## CSS and layout

- **Auto-fit grids overflow phones unless the minimum can shrink.**
  `repeat(auto-fit, minmax(220px, 1fr))` made a 390px page scroll sideways to
  480px. Always write `minmax(min(220px, 100%), 1fr)`.
- **`display: grid` or `flex` on a component beats the browser's `[hidden]`
  rule**, so `el.hidden = true` did nothing on the term card. `site.css` has
  a global `[hidden] { display: none !important; }`; keep it.
- **Unsized inline SVG icons render at 300 × 150.** A search icon inside a
  flex row squeezed the input to 0px wide. The shell's `icon()` sets
  `width`/`height` attributes; any new SVG icon needs a size too.

## SVG diagrams

- **SVG `<text>` collapses runs of spaces**, so column-aligned text in one
  string does not line up. Use one `<text>` per column with its own `x`.
- **Stroke classes must not reset fill on shapes that also have a fill
  class.** `diagrams.css` sets `fill: none` only for elements with an `s-*`
  class token and no `f-*` token, matched on class-token boundaries so names
  such as `is-wide` are not caught.
- **`<use>` clones ignore the diagram classes** and render black, because
  the class rules match the original element's place in the tree, not the
  clone's. Draw repeated shapes inline.
- **Text classes on a `<g>` do nothing.** `svg.dg text` sets font, size
  and fill on every `<text>` directly, so `<g class="t-small t-muted">`
  does not reach its children. Put `t-*` classes on each `<text>`.
- When a figure claims numbers (angles, bytes, percentages), compute them
  rather than eyeballing. Two early drafts had a 128-byte bracket spanning
  2.5 vertices and a "same corner" marked at a point that was not shared.

## Tests and tooling

- **Arrays from a `vm` sandbox fail `assert.deepStrictEqual`** against
  normal arrays, because their prototype belongs to another realm. Spread
  them (`[...x]`) before comparing.
- **ES `import` ignores `NODE_PATH`.** The cloud session's Playwright is
  global, so tests load it with `createRequire(import.meta.url)("playwright")`.
- **Chromium keeps `file://` localStorage across Playwright contexts and
  launches.** A theme saved by one test leaked into the next run. Browser
  tests clear storage with `context.addInitScript` before every page.
- **Headless Chromium can report a stale computed style for a moment** after
  a root attribute change (seen with `data-theme`). Wait for the style with
  `waitForFunction` rather than reading it once.
- **`has-text("On")` matches "Hexagon fan"** (case-insensitive substring).
  Use `getByRole("button", { name, exact: true })`.
- **`<input type="search">` spends the first Escape clearing itself**, so
  the search dialog did not close. The shell handles Escape on the input.

## Content accuracy

- Engine setting names drift between versions. Check them against current
  docs for every chapter and print the versions checked in the `.stamp`.
  Epic's documentation pages only render with `?application_version=X.Y` in
  the URL; Unity's documentation has moved to `docs.unity.com`.
- Epic's own docs disagree on the bit depth behind "Use High Precision
  Tangent Basis", so the handbook does not print one.
- HDRP's documentation does not say its AO is GTAO; only its source does.
  Say so, rather than presenting it as documented.
- In the horizon explorer, GTAO's hard radius cut-off can skip a tall
  feature whose top sits just outside the radius, which hid the very
  artifact the demo exists to show. The default position of P was moved
  beside the table so the halo is visible on load.

## WebGL (courtyard renderer)

- GLSL ES reserves `half` as an identifier, and `#if` on an undefined macro
  is a compile error; use `#ifdef`.
- `getExtension()` returns null once a context is lost, so keep the
  `WEBGL_lose_context` object obtained before the loss.
- Point-sampling the sky, sun disc included, for rough reflections put a
  warm haze over the whole image; reflections must leave out the sun disc.
- `replaceChildren(null)` inserts the text "null"; filter nulls first.

## Writing chapters in parallel

- Writers work in the shared tree but must not touch shared files; they
  put new glossary terms in draft JSON files, and `tools/merge-drafts.mjs`
  refuses an id already owned by another chapter. Two drafts still claimed
  `command-buffer` and `unified-memory` after earlier chapters owned them,
  so check every draft for conflicts before merging.
- While other drafts sit untracked in `docs/`, the whole-site tests fail
  locally ("page exists but chapter planned"). Verify each batch in a
  clean `git worktree` of the commit, which is what CI sees, and stage
  exact paths, never `git add -A`.
- About nine parallel writers exhausted the 5-hour usage window in roughly
  an hour; the agents stop cleanly and resume with `SendMessage`.
- Writers sharing one scratch folder overwrote each other's generator
  scripts; give each its own.

## Auto-linking terms (tools/link-terms.mjs)

- **Scan for the earliest match, not the first candidate.** Trying each
  candidate in turn and keeping only the text after a match never rescans
  the text before it, so a second run found 30 more links. The pass now
  links the earliest match in the remaining text each time (the longest name
  wins a tie), and a structure test asserts a dry run adds nothing.
- **Only multi-word names and acronyms are linked.** Single words such as
  "point" or "build" have everyday meanings; a wrong link is worse than none.
- **`textOf()` must drop inline tags without a space.** Replacing `<a>` with
  a space turned "virtual shadow maps," into "virtual shadow maps ," in the
  search index once the phrase became a link. Inline tags (`a`, `em`,
  `strong`, `code`, `dfn`, `span`...) now vanish; block tags still become a
  space.

## Reference pages and print (cheat sheets)

- **Check a class name is free before styling it.** `.sheet` and
  `.sheet-head` already belonged to the shell's search and contents
  dialogs; a page-level `.sheet-head { display: flex }` would have
  restyled them on every page. New page components take a prefix
  (`cs-` on the cheat sheets).
- **Content tables use `.table-wrap`; `.table-scroll` is the demos'.**
  `.table-scroll` (diagrams.css) caps height at 320 px and scrolls, which
  silently clipped a ten-row table.
- **`:first-of-type` counts element types, not classes.** The first
  `section.cs-sheet` is not `:first-of-type` when a `section.hero` comes
  before it; use `.hero + .cs-sheet`.
- **Print styles land over several frames after `emulateMedia`.** Measuring
  straight away gave heights halfway between screen and print. Poll until
  two readings agree.

## Cross-browser (found when CI had been red for a while)

- **Run WebKit locally before trusting a green Chromium run.** CI runs all
  three engines (now only when started by hand, so local runs are the
  main check); the local default is Chromium only. WebKit for the pinned
  Playwright can be installed into the scratchpad with
  `PLAYWRIGHT_BROWSERS_PATH=<dir> npx playwright@1.63.0 install webkit`
  plus `npx playwright@1.63.0 install-deps webkit`, then
  `PLAYWRIGHT_BROWSERS_PATH=<dir> BROWSERS=webkit npm run test:browser`.
- **WebKit shows a WebGL canvas one draw behind.** The newest frame reaches
  the screen only when the next one is drawn. A renderer that draws on
  demand left the previous view showing after every switch. The courtyard
  now draws its last on-demand frame twice, and its tests wait for both
  draws.
- **Test phone layouts at 320 px, not 390.** A long API name in a sources
  list fitted with 4 px to spare locally and overflowed by 5 px on CI.
  `overflow-wrap: break-word` does not lower an element's min-content
  width, so a grid column still grows to the longest word: grid children
  need `min-width: 0`, and lists of titles and URLs need
  `overflow-wrap: anywhere`.
- **WebKit can return stale computed styles for a moment after an attribute
  changes.** Reading `getComputedStyle` once after flipping `aria-pressed`
  gave the old colours in WebKit, and a check that compared two such stale
  readings passed for the wrong reason. Capture the expected looks from a
  settled state, then poll until each element reaches its own.

## Diagrams and layout measured in a browser

- **SVG has no layout, so labels collide silently.** Raising the label size
  exposed 354 labels that no longer fitted. `tests/diagrams.test.mjs` now
  measures every label. Drawings made of words were the worst; as HTML they
  wrap, and nobody has to place anything.
- **Count figures without the interactives.** Demo scripts add their own
  `<svg class="dg">`, so "the fifth diagram on the page" is a different one
  before and after scripts run. Filter `.demo svg` first.
- **`diagrams.css` sets the fill of every label.** A `fill` attribute on a
  `<text>` loses to it. The HUD checker drew its white subtitle in dark ink
  while measuring white. Set the colour in `style`, and test the colour that
  is drawn, not only the one that is computed.
- **Hidden labels escape a scrolling table.** `.visually-hidden` is absolutely
  positioned, so without `position: relative` on the scroll box it widened the
  whole page on a phone.
- **Wait two frames after resizing the window** before reading sizes. Media
  queries apply a moment after `setViewportSize`.
- **Nested grids do not break across printed pages.** Text overlapped at page
  ends until chapters switched to block layout for print.

## Interactives

- **Try every control from the opening state.** Four interactives had a
  control that did nothing there: right in theory, broken to a reader. The
  controls suite now checks all of them.
- **WebGL draws only near the screen.** The courtyard pauses when it is off
  screen, so a test that adds one has to scroll to it or wait for ever.
- **Real NaN behaves differently per driver.** The "black squares" fault marks
  bad pixels with a huge value and works out the spread itself, so it looks the
  same everywhere.
- **Dither patterns are PNG, not WebP.** A two-colour dithered picture was 82
  KB as WebP and 24 KB as PNG.

## Engine facts

- **Look for the newest release note on the day you write.** The neural shading
  API left preview in the same month as this pass, and one report from three
  months earlier still called it a preview.
- **`tools/engine-versions.json` and `npm run check:stamps`** show which
  chapters were checked against an older release. Older is not wrong: update a
  stamp only after checking the chapter.
