/*
 * shell.js: builds the chrome around every page and wires shared behaviour.
 *
 * Pages ship their own content as static HTML. This script adds what is the
 * same everywhere, generated from data/nav.js and data/glossary.js so the
 * book has one source of truth:
 *
 *   header tools   contents button (narrow screens), search, progress, theme
 *   sidebar        the book's chapter list (#sidebar)
 *   rail           "on this page" and the chapter's new terms (#rail)
 *   pager          previous / next chapter (#pager); on the core path when
 *                  the reader chose it on the home page
 *   footer         status line (#site-footer)
 *   term cards     hover, focus or tap any .term to see its definition
 *   cross-refs     a.xref[data-ch] become links, or muted if not written yet
 *   copy buttons   on every .prompt brief
 *   progress       what has been read, and where the reader stopped
 *   wide content   figures and tables that scroll get keyboard access and a
 *                  faded edge; figures get an Enlarge button
 *
 * Everything here is a classic script (no modules, no fetch) so the site
 * works when opened straight from disk. It degrades to plain readable pages
 * without JavaScript.
 */
(function () {
  "use strict";

  var HB = (window.HB = window.HB || {});
  var log = HB.log.scope("shell");
  var nav = HB.nav;
  var glossary = HB.glossary || {};

  if (!nav) {
    log.error("data/nav.js did not load; the page will render without navigation.");
    return;
  }

  var pageId = document.body.getAttribute("data-page") || "";
  var current = nav.byNum(pageId);
  var publishedChapters = nav.chapters.filter(function (c) { return c.status === "published"; });
  // The book is complete, but new chapters can still be listed as "planned"
  // while they are being written; only then does the shell mention it.
  var bookComplete = publishedChapters.length === nav.chapters.length;

  /* ---------- Small utilities ---------- */

  /* localStorage can throw (blocked storage, some file:// setups). Reading or
     writing is always optional: the page must work without it. */
  var store = {
    get: function (key, fallback) {
      try {
        var raw = window.localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch (err) {
        return fallback;
      }
    },
    set: function (key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch (err) {
        log.debug("storage unavailable; not saving", key);
      }
    }
  };
  HB.store = store;

  /* h("a", { class: "x", href: "#" }, ["text", childNode]) */
  function h(tag, attrs, kids) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value === null || value === undefined || value === false) return;
        if (key === "text") node.textContent = value;
        else if (value === true) node.setAttribute(key, "");
        else node.setAttribute(key, String(value));
      });
    }
    (kids || []).forEach(function (kid) {
      if (kid === null || kid === undefined) return;
      node.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
    });
    return node;
  }

  /* Static, trusted icon markup only. Never pass page or user data here. */
  var ICONS = {
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    enlarge: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>'
  };

  function icon(name) {
    var tpl = document.createElement("template");
    // width/height attributes keep the icon small even where no CSS sizes it.
    tpl.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">' + ICONS[name] + "</svg>";
    return tpl.content.firstChild;
  }

  function chapterLabel(ch) {
    return ch.num + " " + ch.title;
  }

  /* ---------- Theme ---------- */

  var darkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function effectiveTheme() {
    var explicit = document.documentElement.getAttribute("data-theme");
    if (explicit === "light" || explicit === "dark") return explicit;
    return darkQuery && darkQuery.matches ? "dark" : "light";
  }

  function buildThemeToggle() {
    var btn = h("button", { class: "icon-btn theme-toggle", type: "button" });
    function sync() {
      var theme = effectiveTheme();
      btn.replaceChildren(icon(theme === "dark" ? "sun" : "moon"));
      btn.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
      btn.title = btn.getAttribute("aria-label");
    }
    btn.addEventListener("click", function () {
      var next = effectiveTheme() === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      store.set("hb.theme", next);
      sync();
      document.dispatchEvent(new CustomEvent("hb:themechange", { detail: { theme: next } }));
      log.debug("theme", next);
    });
    if (darkQuery && darkQuery.addEventListener) {
      darkQuery.addEventListener("change", function () {
        sync();
        document.dispatchEvent(new CustomEvent("hb:themechange", { detail: { theme: effectiveTheme() } }));
      });
    }
    sync();
    return btn;
  }

  /* ---------- Reading progress ---------- */

  function readSet() {
    var list = store.get("hb.read", []);
    return Array.isArray(list) ? list : [];
  }

  function isRead(num) {
    return readSet().indexOf(num) !== -1;
  }

  function setRead(num, done) {
    var list = readSet().filter(function (n) { return n !== num; });
    if (done) list.push(num);
    store.set("hb.read", list);
    log.info(done ? "marked read" : "marked unread", num);
    renderProgress();
    refreshTocStates();
    if (readToggle) readToggle.sync();
  }

  /* For the home and review pages, which show the same progress. */
  HB.progress = {
    isRead: isRead,
    setRead: setRead,
    /* Where the reader stopped: { num, id, label } or null. */
    last: function () { return store.get("hb.last", null); },
    onCorePath: function () { return store.get("hb.path", "all") === "core"; }
  };

  var progressEl = null;
  var readToggle = null;

  function buildProgress() {
    progressEl = h("a", { class: "progress", href: "index.html#contents" });
    renderProgress();
    return progressEl;
  }

  function renderProgress() {
    if (!progressEl) return;
    var read = publishedChapters.filter(function (c) { return isRead(c.num); }).length;
    var total = publishedChapters.length;
    var circumference = 2 * Math.PI * 8;
    var filled = total ? (read / total) * circumference : 0;
    var tpl = document.createElement("template");
    // A zero-length dash with round caps still draws a dot, so skip it.
    tpl.innerHTML =
      '<svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true"><circle class="ring-bg" cx="11" cy="11" r="8"/>' +
      (read ? '<circle class="ring-fg" cx="11" cy="11" r="8" stroke-dasharray="' + filled.toFixed(2) + " " + circumference.toFixed(2) + '"/>' : "") + "</svg>";
    progressEl.replaceChildren(tpl.content.firstChild, document.createTextNode(read + "/" + total));
    progressEl.title = read + " of " + total + " chapters read";
    progressEl.setAttribute("aria-label", read + "/" + total + " chapters read");
  }

  /* A chapter counts as read when its last section is reached after most of
     the others have been on screen. Jumping straight to "Check yourself"
     does not count. The reader can always set it by hand. */
  var SECTIONS_NEEDED = 5;

  function watchCompletion() {
    if (!current) return;
    var check = document.getElementById("check");
    if (!check) return;
    readToggle = buildReadToggle();
    check.appendChild(readToggle.el);

    if (!("IntersectionObserver" in window)) return;
    var seen = {};
    var count = 0;
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting && !seen[entry.target.id]) {
          seen[entry.target.id] = true;
          count++;
        }
      });
      if (!seen.check || count < SECTIONS_NEEDED) return;
      if (!isRead(current.num)) setRead(current.num, true);
      observer.disconnect();
    }, { threshold: 0.05 });
    document.querySelectorAll("main section.beat[id]").forEach(function (s) { observer.observe(s); });
  }

  function buildReadToggle() {
    var btn = h("button", { class: "btn read-toggle", type: "button" });
    function sync() {
      var done = isRead(current.num);
      btn.setAttribute("aria-pressed", done ? "true" : "false");
      btn.textContent = done ? "\u2713 Read. Mark as not read" : "Mark as read";
    }
    btn.addEventListener("click", function () { setRead(current.num, !isRead(current.num)); });
    sync();
    return { el: h("p", { class: "read-row" }, [btn]), sync: sync };
  }

  /* ---------- Book contents (sidebar and mobile dialog) ---------- */

  var tocInstances = [];

  function buildBookToc() {
    var root = h("div", { class: "toc-book" });
    nav.parts.forEach(function (part) {
      var hasCurrent = current && current.part === part.n;
      // Only the part being read is open, so the list stays short enough to
      // see the whole book at once.
      var details = h("details", { open: hasCurrent });
      details.appendChild(h("summary", null, [
        h("span", { class: "part-name", text: "Part " + part.n + " · " + part.title }),
        h("span", { class: "part-count", "data-count-for": part.n })
      ]));
      var list = h("ol");
      part.chapters.forEach(function (ch) {
        var isCurrent = current && current.num === ch.num;
        var state = h("span", { class: "state", "data-state-for": ch.num });
        var row;
        if (ch.status === "published") {
          row = h("a", { class: "ch-link", href: ch.file, "aria-current": isCurrent ? "page" : null }, [
            h("span", { class: "n", text: ch.num }), h("span", { text: ch.title }), state
          ]);
        } else {
          row = h("span", { class: "ch-link is-planned", title: "Not written yet" }, [
            h("span", { class: "n", text: ch.num }), h("span", { text: ch.title }), h("span", { class: "state", text: "soon" })
          ]);
        }
        list.appendChild(h("li", null, [row]));
      });
      details.appendChild(list);
      root.appendChild(details);
    });
    tocInstances.push(root);
    refreshTocStates();
    return root;
  }

  function refreshTocStates() {
    tocInstances.forEach(function (root) {
      root.querySelectorAll("[data-state-for]").forEach(function (el) {
        var done = isRead(el.getAttribute("data-state-for"));
        el.textContent = done ? "read" : "";
        el.classList.toggle("is-read", done);
      });
      root.querySelectorAll("[data-count-for]").forEach(function (el) {
        var chapters = nav.parts[Number(el.getAttribute("data-count-for"))].chapters;
        var done = chapters.filter(function (c) { return isRead(c.num); }).length;
        el.textContent = done + "/" + chapters.length;
        el.title = done + " of " + chapters.length + " chapters read";
      });
    });
  }

  /* Scrolls a contents list so the current chapter is in view. Sets
     scrollTop rather than calling scrollIntoView, which would also move
     the page. */
  function revealCurrent(scroller) {
    var link = scroller.querySelector('[aria-current="page"]');
    if (!link) return;
    var offset = link.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    if (offset < 0 || offset > scroller.clientHeight - 80) {
      scroller.scrollTop += offset - scroller.clientHeight / 3;
    }
  }

  function buildSidebar() {
    var sidebar = document.getElementById("sidebar");
    if (!sidebar) return;
    sidebar.replaceChildren(
      h("p", { class: "label", text: "Contents" }),
      buildBookToc(),
      buildReferenceList(),
      bookComplete ? "" : h("p", { class: "sidebar-note", text: publishedChapters.length + " of " + nav.chapters.length + " chapters written so far." })
    );
    revealCurrent(sidebar);
  }

  /* Reference pages (glossary, acronyms...) listed under the parts. */
  function buildReferenceList() {
    var list = h("ol");
    (nav.reference || []).forEach(function (ref) {
      var isCurrent = pageId === ref.id;
      list.appendChild(h("li", null, [
        h("a", { class: "ch-link", href: ref.file, "aria-current": isCurrent ? "page" : null }, [
          h("span", { class: "n", text: "Ref" }), h("span", { text: ref.title }), h("span", { class: "state" })
        ])
      ]));
    });
    var details = h("details", { open: true }, [
      h("summary", null, [h("span", { class: "part-name", text: "Reference" }), h("span", { class: "part-count", text: String((nav.reference || []).length) })]),
      list
    ]);
    return h("div", { class: "toc-book toc-ref" }, [details]);
  }

  function buildNavDialog() {
    var dialog = h("dialog", { class: "sheet is-nav", "aria-label": "Contents" });
    var closeBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Close contents" }, [icon("close")]);
    closeBtn.addEventListener("click", function () { dialog.close(); });
    dialog.appendChild(h("div", { class: "sheet-head" }, [
      h("a", { class: "brand", href: "index.html", text: "Graphics Handbook" }),
      closeBtn
    ]));
    dialog.appendChild(h("div", { class: "sheet-body" }, [buildBookToc(), buildReferenceList()]));
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) dialog.close(); // click on the backdrop
    });
    document.body.appendChild(dialog);
    return {
      open: function () {
        dialog.showModal();
        revealCurrent(dialog);
      }
    };
  }

  /* ---------- Search ---------- */

  /* The index is the largest file on the site, so it loads the first time a
     reader reaches for search: a script tag, because pages opened from disk
     may not request data. Runs the callbacks once both scripts are in. */
  var searchState = "idle";
  var searchWaiting = [];

  function loadSearch(done) {
    if (done) searchWaiting.push(done);
    if (searchState === "ready") flush();
    if (searchState !== "idle") return;
    searchState = "loading";
    var left = 2;
    ["assets/js/data/search-index.js", "assets/js/search.js"].forEach(function (src) {
      var script = h("script", { src: src });
      script.onload = function () {
        if (--left) return;
        searchState = "ready";
        flush();
      };
      script.onerror = function () {
        searchState = "failed";
        log.error("search did not load:", src);
        flush();
      };
      document.head.appendChild(script);
    });
    function flush() {
      searchWaiting.splice(0).forEach(function (fn) { fn(); });
    }
  }
  HB.loadSearch = loadSearch;

  var KIND_LABEL = { chapter: "Chapter", section: "Section", term: "Term", symptom: "Symptom", brief: "Brief", page: "Page" };

  function buildSearchDialog() {
    var dialog = h("dialog", { class: "sheet search-sheet", "aria-label": "Search the handbook" });
    var input = h("input", {
      class: "search-input",
      id: "search-input",
      type: "search",
      placeholder: "A term, or what you see on screen",
      autocomplete: "off",
      spellcheck: "false",
      role: "combobox",
      "aria-expanded": "false",
      "aria-controls": "search-results",
      "aria-autocomplete": "list"
    });
    var closeBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Close search" }, [icon("close")]);
    var results = h("ul", { class: "search-results", id: "search-results", role: "listbox", "aria-label": "Results" });
    var status = h("p", { class: "search-status", "aria-live": "polite", hidden: true });
    dialog.appendChild(h("div", { class: "sheet-head" }, [icon("search"), input, closeBtn]));
    dialog.appendChild(h("div", { class: "sheet-body" }, [status, results]));
    document.body.appendChild(dialog);

    var selected = -1;
    var links = [];

    function select(i) {
      links.forEach(function (a, j) { a.setAttribute("aria-selected", j === i ? "true" : "false"); });
      selected = i;
      if (i >= 0 && links[i]) {
        input.setAttribute("aria-activedescendant", links[i].id);
        links[i].scrollIntoView({ block: "nearest" });
      } else {
        input.removeAttribute("aria-activedescendant");
      }
    }

    function render() {
      var q = input.value.trim();
      if (searchState !== "ready") {
        say(searchState === "failed" ? "Search could not load. The contents list and the glossary still work." : "Loading search\u2026");
        return;
      }
      var answer = q ? HB.search(q, 12) : { results: defaultResults(), corrected: null };
      var found = answer.results;
      results.replaceChildren();
      links = [];
      found.forEach(function (entry, i) {
        var title = h("span", { class: "title" }, [entry.t]);
        if (entry.p) title.appendChild(h("span", { class: "soon", text: "not written yet" }));
        var a = h("a", { href: entry.u, id: "sr-" + i, role: "option", "aria-selected": "false" }, [
          h("span", { class: "kind", text: KIND_LABEL[entry.k] || entry.k }),
          title,
          h("span", { class: "sub", text: entry.s || "" })
        ]);
        a.addEventListener("click", function () { dialog.close(); });
        links.push(a);
        results.appendChild(h("li", { role: "presentation" }, [a]));
      });
      input.setAttribute("aria-expanded", found.length ? "true" : "false");
      if (!found.length) say("Nothing matches “" + q + "”. Try a term such as stride, or what you see: stripes, flicker, blur.");
      else if (answer.corrected) say("Showing results for “" + answer.corrected + "”.");
      else say("");
      select(found.length ? 0 : -1);
    }

    function say(text) {
      status.textContent = text;
      status.hidden = !text;
    }

    /* With an empty box, list the chapters. */
    function defaultResults() {
      return (HB.searchIndex || []).filter(function (e) { return e.k === "chapter" && !e.p; });
    }

    input.addEventListener("input", render);
    input.addEventListener("keydown", function (event) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (links.length) select((selected + 1) % links.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        if (links.length) select((selected - 1 + links.length) % links.length);
      } else if (event.key === "Enter") {
        if (selected >= 0 && links[selected]) {
          event.preventDefault();
          dialog.close();
          window.location.href = links[selected].getAttribute("href");
        }
      } else if (event.key === "Escape") {
        // A search box would otherwise spend the first Escape clearing itself.
        event.preventDefault();
        dialog.close();
      }
    });
    closeBtn.addEventListener("click", function () { dialog.close(); });
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) dialog.close();
    });

    return {
      open: function (prefill) {
        if (!dialog.open) dialog.showModal();
        if (typeof prefill === "string") input.value = prefill;
        loadSearch(render);
        render();
        input.focus();
        input.select();
      }
    };
  }

  function buildSearchTrigger(searchUi) {
    var btn = h("button", { class: "search-trigger", type: "button", "aria-label": "Search the handbook" }, [
      icon("search"),
      h("span", { class: "search-hint", text: "Search the handbook" }),
      h("kbd", { text: "/", "aria-hidden": "true" })
    ]);
    btn.addEventListener("click", function () { searchUi.open(); });
    // Start loading as soon as the pointer or focus arrives.
    btn.addEventListener("pointerenter", function () { loadSearch(); });
    btn.addEventListener("focus", function () { loadSearch(); });
    document.addEventListener("keydown", function (event) {
      var tag = (event.target && event.target.tagName) || "";
      var typing = /INPUT|TEXTAREA|SELECT/.test(tag) || (event.target && event.target.isContentEditable);
      if (typing) return;
      if (event.key === "/" || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k")) {
        event.preventDefault();
        searchUi.open();
      }
    });
    return btn;
  }

  /* ---------- Header ---------- */

  function buildHeader() {
    var tools = document.getElementById("header-tools");
    if (!tools) return;
    var searchUi = buildSearchDialog();
    HB.openSearch = searchUi.open;
    tools.replaceChildren(buildSearchTrigger(searchUi), buildProgress(), buildThemeToggle());

    if (document.getElementById("sidebar")) {
      var navDialog = buildNavDialog();
      var menuBtn = h("button", { class: "icon-btn menu-btn", type: "button", "aria-label": "Open contents" }, [icon("menu")]);
      menuBtn.addEventListener("click", navDialog.open);
      var header = tools.parentNode;
      header.insertBefore(menuBtn, header.firstChild);
    }
  }

  /* ---------- Right rail ---------- */

  /* Remembers where the reader is, for "Continue reading" on the home page.
     The opening picture is not a place worth returning to. */
  function rememberPlace(id, label) {
    if (!current || id === "picture") return;
    store.set("hb.last", { num: current.num, id: id, label: label });
  }

  function buildRail() {
    var rail = document.getElementById("rail");
    if (!rail) return;
    var beats = Array.prototype.slice.call(document.querySelectorAll("main section.beat[id]"));
    var blocks = [];

    if (beats.length) {
      var list = h("ol", { class: "rail-toc" });
      var linkFor = {};   // section or step id -> its link
      var stepOf = {};    // step id -> the section it belongs to
      beats.forEach(function (section) {
        var heading = section.querySelector("h2");
        if (!heading) return;
        var text = heading.textContent.replace(/^\s*\d+\s*/, "").trim();
        var a = h("a", { href: "#" + section.id, text: text });
        linkFor[section.id] = a;
        var item = h("li", null, [a]);
        var steps = section.querySelectorAll("h3.step-title[id]");
        if (steps.length) {
          var sub = h("ol", { class: "rail-steps" });
          steps.forEach(function (step) {
            var label = step.textContent.replace(/^\s*\d+\s*/, "").trim();
            var link = h("a", { href: "#" + step.id, text: label });
            linkFor[step.id] = link;
            stepOf[step.id] = section.id;
            sub.appendChild(h("li", null, [link]));
          });
          item.appendChild(sub);
        }
        list.appendChild(item);
      });
      blocks.push(h("div", { class: "rail-block" }, [h("span", { class: "label", text: "On this page" }), list]));

      /* Highlight the beat currently in view. */
      if ("IntersectionObserver" in window) {
        var visible = {};
        var spy = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) { visible[entry.target.id] = entry.isIntersecting; });
          var active = null;
          for (var i = 0; i < beats.length; i++) {
            if (visible[beats[i].id]) { active = beats[i].id; break; }
          }
          var step = Object.keys(stepOf).filter(function (id) { return visible[id]; })[0] || null;
          Object.keys(linkFor).forEach(function (id) {
            linkFor[id].classList.toggle("is-active", id === active || id === step);
          });
          if (active) rememberPlace(step || active, linkFor[step || active].textContent);
        }, { rootMargin: "-20% 0px -60% 0px" });
        beats.forEach(function (section) { spy.observe(section); });
        // A step's heading scrolls away long before the step does, so watch
        // the whole step but report it under its heading's id.
        document.querySelectorAll("main .step").forEach(function (step) {
          var title = step.querySelector("h3.step-title[id]");
          if (!title) return;
          new IntersectionObserver(function (entries) {
            visible[title.id] = entries[entries.length - 1].isIntersecting;
          }, { rootMargin: "-20% 0px -60% 0px" }).observe(step);
        });
      }
    }

    var seen = {};
    var chips = h("ul", { class: "chips" });
    document.querySelectorAll("main dfn.term[data-term]").forEach(function (dfn) {
      var id = dfn.getAttribute("data-term");
      if (seen[id] || !glossary[id]) return;
      seen[id] = true;
      chips.appendChild(h("li", null, [h("a", { class: "chip term", "data-term": id, href: "glossary.html#" + id, text: glossary[id].term })]));
    });
    if (chips.childNodes.length) {
      blocks.push(h("div", { class: "rail-block" }, [h("span", { class: "label", text: "New terms" }), chips]));
    }
    rail.replaceChildren.apply(rail, blocks);
  }

  /* ---------- Pager and footer ---------- */

  /* The chapter after this one on the path the reader is following. */
  function neighbour(step, coreOnly) {
    for (var i = publishedChapters.indexOf(current) + step; publishedChapters[i]; i += step) {
      if (!coreOnly || publishedChapters[i].core) return publishedChapters[i];
    }
    return null;
  }

  function buildPager() {
    var pager = document.getElementById("pager");
    if (!pager || !current) return;
    var core = HB.progress.onCorePath();
    var prev = neighbour(-1, core);
    var next = neighbour(1, core);
    var bookNext = neighbour(1, false);
    function link(ch, dir, rel) {
      return h("a", { href: ch.file, rel: rel, class: rel === "next" ? "is-next" : null }, [
        h("span", { class: "dir", text: dir }), h("span", { class: "title", text: chapterLabel(ch) })
      ]);
    }
    var kids = [];
    if (prev) kids.push(link(prev, core ? "Previous on the core path" : "Previous", "prev"));
    if (next) kids.push(link(next, core ? "Next on the core path" : "Next", "next"));
    kids.push(h("a", { href: "index.html#contents", class: prev && next ? null : "is-next" }, [
      h("span", { class: "dir", text: "All chapters" }), h("span", { class: "title", text: "Back to contents" })
    ]));
    // Following the core path skips chapters; say what comes next in the book too.
    if (core && bookNext && bookNext !== next) kids.push(link(bookNext, "Next in the book", "next"));
    pager.replaceChildren.apply(pager, kids);
  }

  function buildFooter() {
    var footer = document.getElementById("site-footer");
    if (!footer) return;
    footer.replaceChildren(h("div", { class: "footer-inner" }, [
      h("span", { text: "Graphics Handbook" }),
      h("span", { text: publishedChapters.length === nav.chapters.length
        ? nav.chapters.length + " chapters"
        : "Early access: " + publishedChapters.length + " of " + nav.chapters.length + " chapters written" }),
      h("a", { href: "glossary.html", text: "Glossary" }),
      h("a", { href: "https://github.com/digster/graphics-handbook", text: "Source on GitHub" }),
      h("span", { text: "MIT licence" })
    ]));
  }

  /* ---------- Cross-references ---------- */

  /* Works for HTML <a> and SVG <a> alike, so diagrams can link chapters:
     SVG anchors have no .href or .title properties, only attributes. */
  function wireXrefs() {
    document.querySelectorAll("a.xref[data-ch]").forEach(function (a) {
      var ch = nav.byNum(a.getAttribute("data-ch"));
      if (!ch) {
        log.warn("cross-reference to unknown chapter", a.getAttribute("data-ch"));
        return;
      }
      if (!a.textContent.trim()) a.textContent = chapterLabel(ch);
      if (ch.status === "published") {
        var anchor = a.getAttribute("data-anchor");
        a.setAttribute("href", ch.file + (anchor ? "#" + anchor : ""));
      } else {
        a.setAttribute("href", nav.contentsHref(ch.num));
        a.classList.add("is-planned");
        a.setAttribute("title", chapterLabel(ch) + " is not written yet. This opens its entry in the contents.");
      }
    });
  }

  /* ---------- Term cards ---------- */

  function whereText(entry) {
    var ch = nav.byNum(entry.ch);
    if (!ch) return "";
    if (current && entry.ch === current.num) return "Introduced in this chapter";
    var label = chapterLabel(ch);
    if (current && nav.compare(entry.ch, current.num) > 0) {
      return "Covered later, in " + label + (ch.status === "published" ? "" : " (not written yet)");
    }
    return "Taught in " + label + (ch.status === "published" ? "" : " (not written yet)");
  }

  function wireTermCards() {
    var card = h("div", { class: "term-card", id: "term-card", role: "tooltip", hidden: true });
    document.body.appendChild(card);
    var activeEl = null;
    var hideTimer = null;
    var lastPointer = "mouse";

    /* asSheet: opened by a tap. The card then sits at the bottom of the
       screen, takes focus, and carries the links a hover card leaves to the
       term itself. */
    function show(el, asSheet) {
      var id = el.getAttribute("data-term");
      var entry = glossary[id];
      if (!entry) {
        log.warn("term not in glossary", id);
        return;
      }
      clearTimeout(hideTimer);
      activeEl = el;
      var kids = [h("span", { class: "tc-term", text: entry.term })];
      if (entry.aka && entry.aka.length) kids.push(h("span", { class: "tc-aka", text: "Also: " + entry.aka.join(", ") }));
      kids.push(h("span", { text: entry.def }));
      var where = whereText(entry);
      if (where) kids.push(h("span", { class: "tc-where", text: where }));
      card.classList.toggle("is-sheet", Boolean(asSheet));
      if (asSheet) {
        var ch = nav.byNum(entry.ch);
        var close = h("button", { class: "btn", type: "button", text: "Close" });
        close.addEventListener("click", function () { hide(true, true); });
        kids.push(h("p", { class: "tc-actions" }, [
          ch && ch.status === "published" && ch !== current ? h("a", { class: "btn", href: ch.file, text: "Go to " + ch.num }) : null,
          h("a", { class: "btn", href: "glossary.html#" + id, text: "Glossary" }),
          close
        ]));
        card.setAttribute("role", "dialog");
        card.setAttribute("aria-label", entry.term);
        card.setAttribute("tabindex", "-1");
        card.style.left = card.style.top = "";
      } else {
        card.setAttribute("role", "tooltip");
        card.removeAttribute("aria-label");
        card.removeAttribute("tabindex");
      }
      card.replaceChildren.apply(card, kids);
      card.hidden = false;
      if (asSheet) {
        card.focus({ preventScroll: true });
      } else {
        el.setAttribute("aria-describedby", "term-card");
        place(el);
      }
    }

    function isSheet() {
      return !card.hidden && card.classList.contains("is-sheet");
    }

    function place(el) {
      var r = el.getBoundingClientRect();
      var cw = card.offsetWidth;
      var chh = card.offsetHeight;
      var left = Math.min(Math.max(12, r.left), window.innerWidth - cw - 12);
      var top = r.bottom + 8;
      if (top + chh > window.innerHeight - 12) top = Math.max(12, r.top - chh - 8);
      card.style.left = left + "px";
      card.style.top = top + "px";
    }

    function hide(immediate, returnFocus) {
      clearTimeout(hideTimer);
      var run = function () {
        card.hidden = true;
        if (activeEl) activeEl.removeAttribute("aria-describedby");
        if (returnFocus && activeEl && activeEl.focus) {
          reopening = true; // focusing the term must not open its card again
          activeEl.focus({ preventScroll: true });
          reopening = false;
        }
        activeEl = null;
      };
      if (immediate) run();
      else hideTimer = setTimeout(run, 120);
    }

    var reopening = false;

    function termFrom(target) {
      return target && target.closest ? target.closest(".term[data-term]") : null;
    }

    document.addEventListener("pointerover", function (event) {
      if (event.pointerType === "touch") return; // taps are handled on click
      var el = termFrom(event.target);
      if (el && !isSheet()) show(el);
    });
    // Phones have no hover. The first tap on a term shows its definition in
    // place instead of leaving the chapter for the glossary.
    document.addEventListener("pointerdown", function (event) {
      lastPointer = event.pointerType || "mouse";
      if (isSheet() && !card.contains(event.target)) hide(true);
    }, true);
    document.addEventListener("click", function (event) {
      var el = termFrom(event.target);
      if (!el || lastPointer !== "touch" || !glossary[el.getAttribute("data-term")]) return;
      event.preventDefault();
      show(el, true);
    });
    document.addEventListener("pointerout", function (event) {
      var el = termFrom(event.target);
      if (el && !el.contains(event.relatedTarget)) hide(false);
    });
    document.addEventListener("focusin", function (event) {
      var el = termFrom(event.target);
      if (el && !reopening && lastPointer !== "touch") show(el);
    });
    document.addEventListener("focusout", function (event) {
      if (termFrom(event.target) && !isSheet()) hide(true);
    });
    document.addEventListener("keydown", function (event) {
      lastPointer = "keyboard";
      if (event.key === "Escape" && !card.hidden) hide(true, isSheet());
    });
    // Keep the card attached to its term while the page scrolls; hide it
    // only once the term has left the viewport.
    var scrollQueued = false;
    window.addEventListener("scroll", function () {
      if (!activeEl || scrollQueued || isSheet()) return;
      scrollQueued = true;
      requestAnimationFrame(function () {
        scrollQueued = false;
        if (!activeEl) return;
        var r = activeEl.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight) hide(true);
        else place(activeEl);
      });
    }, { passive: true });
  }

  /* ---------- Wide figures and tables ---------- */

  /* Content wider than its frame scrolls inside it. Such a frame needs to be
     reachable by keyboard and to show that there is more to see. */
  function wireScrollers() {
    var frames = document.querySelectorAll(".fig-frame, .table-wrap, .formula, .code, .code-notes pre");
    var used = {};
    /* "Table, scrolls sideways: What it costs": each name is unique, so a
       reader moving between regions can tell them apart. */
    function nameOf(el) {
      var kind = el.classList.contains("fig-frame") ? "Figure" : el.classList.contains("table-wrap") ? "Table" : "Code";
      var figure = el.closest("figure");
      var part = el.closest(".step, .beat, section");
      var about = (figure && figure.querySelector("figcaption b")) || (part && part.querySelector("h2, h3"));
      var name = kind + ", scrolls sideways" + (about ? ": " + about.textContent.replace(/^\s*\d+\s*/, "").trim() : "");
      used[name] = (used[name] || 0) + 1;
      return used[name] > 1 ? name + " (" + used[name] + ")" : name;
    }
    function update(el) {
      var hidden = el.scrollWidth - el.clientWidth;
      var scrolls = hidden > 4;
      el.classList.toggle("has-more-right", scrolls && el.scrollLeft < hidden - 4);
      el.classList.toggle("has-more-left", scrolls && el.scrollLeft > 4);
      if (scrolls && !el.hasAttribute("tabindex")) {
        el.setAttribute("tabindex", "0");
        el.setAttribute("role", "region");
        el.setAttribute("aria-label", nameOf(el));
      } else if (!scrolls && el.getAttribute("role") === "region") {
        ["tabindex", "role", "aria-label"].forEach(function (name) { el.removeAttribute(name); });
      }
    }
    frames.forEach(function (el) {
      el.addEventListener("scroll", function () { update(el); }, { passive: true });
      update(el);
    });
    var queued = false;
    window.addEventListener("resize", function () {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; frames.forEach(update); });
    });
  }

  /* An Enlarge button under each wide figure. The figure itself moves into
     the dialog and back: copying it would duplicate the ids its gradients
     and arrowheads refer to. */
  function wireEnlarge() {
    var figures = document.querySelectorAll("main figure");
    var dialog = null;
    var stage = null;
    var home = null; // comment node marking where the figure came from

    function restore() {
      if (home) home.parentNode.replaceChild(stage.firstChild, home);
      home = null;
    }
    function build() {
      var close = h("button", { class: "icon-btn", type: "button", "aria-label": "Close enlarged figure" }, [icon("close")]);
      stage = h("div", { class: "zoom-stage", tabindex: "0", role: "region", "aria-label": "Enlarged figure" });
      var title = h("span", { class: "zoom-title" });
      dialog = h("dialog", { class: "sheet zoom-sheet", "aria-label": "Enlarged figure" }, [
        h("div", { class: "sheet-head" }, [title, close]), stage
      ]);
      dialog.titleEl = title;
      close.addEventListener("click", function () { dialog.close(); });
      dialog.addEventListener("close", restore);
      document.body.appendChild(dialog);
    }

    figures.forEach(function (figure) {
      var svg = figure.querySelector(".fig-frame > svg.dg.is-wide");
      var caption = figure.querySelector("figcaption");
      if (!svg || !caption) return;
      var claim = caption.querySelector("b");
      var name = claim ? claim.textContent.trim() : "figure";
      var btn = h("button", { class: "enlarge-btn", type: "button", "aria-label": "Enlarge: " + name }, [icon("enlarge"), h("span", { text: "Enlarge", "aria-hidden": "true" })]);
      btn.addEventListener("click", function () {
        if (!dialog) build();
        home = document.createComment("enlarged figure");
        svg.parentNode.replaceChild(home, svg);
        stage.replaceChildren(svg);
        dialog.titleEl.textContent = name;
        dialog.showModal();
        stage.scrollLeft = stage.scrollTop = 0;
      });
      caption.appendChild(btn);
    });
  }

  /* ---------- Copying briefs ---------- */

  /* A button that copies `body`'s text and says so for a moment. Also used by
     the interactives that compose a brief. */
  HB.copyButton = function (body, label) {
    var btn = h("button", { class: "btn copy-btn", type: "button", text: label || "Copy" });
    function done(message) {
      btn.textContent = message;
      setTimeout(function () { btn.textContent = label || "Copy"; }, 1800);
    }
    function fallback() {
      // Older app views refuse the async clipboard: select the text instead.
      var range = document.createRange();
      range.selectNodeContents(body);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      done(ok ? "Copied" : "Selected, press Ctrl+C");
    }
    btn.addEventListener("click", function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(body.textContent.trim()).then(function () { done("Copied"); }, fallback);
      } else {
        fallback();
      }
    });
    return btn;
  };

  function wireCopyButtons() {
    document.querySelectorAll(".prompt").forEach(function (prompt) {
      var head = prompt.querySelector(".prompt-head");
      var body = prompt.querySelector(".prompt-body");
      if (head && body) head.appendChild(HB.copyButton(body));
    });
  }

  /* ---------- Printing ---------- */

  /* Answers and fold-outs that are closed on screen would be missing on
     paper. Open them for the print, then put them back. */
  function wirePrint() {
    var opened = [];
    window.addEventListener("beforeprint", function () {
      opened = Array.prototype.slice.call(document.querySelectorAll("main details:not([open])"));
      opened.forEach(function (d) { d.open = true; });
    });
    window.addEventListener("afterprint", function () {
      opened.forEach(function (d) { d.open = false; });
      opened = [];
    });
  }

  /* ---------- Boot ---------- */

  function boot() {
    var steps = [buildHeader, buildSidebar, buildRail, buildPager, buildFooter, wireXrefs, wireTermCards, wireCopyButtons, wireScrollers, wireEnlarge, wirePrint, watchCompletion];
    steps.forEach(function (step) {
      try {
        step();
      } catch (err) {
        log.error("shell step failed:", step.name, err);
      }
    });
    document.documentElement.classList.add("hb-ready");
    log.info("shell ready", { page: pageId || "(none)", published: publishedChapters.length });
  }

  boot();
})();
