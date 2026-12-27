/*
 * home.js: the home page's live parts. Replaces the static contents list
 * with one that can be filtered and shows what has been read, and turns the
 * start button into "Continue reading" for a returning reader.
 *
 * Needs demos/kit.js loaded first, for HB.html and HB.segmented.
 */
(function () {
  "use strict";

  var HB = window.HB;
  var log = HB.log.scope("home");
  var nav = HB.nav;
  var h = HB.html;

  /* A returning reader goes back to the section they stopped at. */
  var start = document.getElementById("start-link");
  var last = HB.progress.last();
  var lastChapter = last && nav.byNum(last.num);
  if (start && lastChapter && lastChapter.status === "published") {
    // The first section has no useful anchor, and the id may have changed
    // since it was saved; the browser then simply opens the page's top.
    start.href = lastChapter.file + "#" + last.id;
    start.textContent = "Continue " + lastChapter.num + " " + lastChapter.title;
    if (last.label) start.title = "At: " + last.label;
  }

  /* Reference pages, from nav.reference so the sidebar and the home page
     always agree. The static links in the markup are the no-script view. */
  var refList = document.getElementById("reference-list");
  if (refList && nav.reference) {
    refList.replaceChildren.apply(refList, nav.reference.map(function (ref) {
      return h("li", null, [
        h("a", { href: ref.file, text: ref.title }),
        h("span", { text: ref.blurb })
      ]);
    }));
  }

  var list = document.getElementById("contents-list");
  var filterRow = document.getElementById("contents-filter");
  if (!list) return;

  /* Reading times are worked out by tools/sync-pages.mjs and arrive in the
     static list this script is about to replace. */
  var minutes = {};
  list.querySelectorAll("li[data-num]").forEach(function (li) {
    minutes[li.getAttribute("data-num")] = Number(li.getAttribute("data-min"));
  });

  var FILTERS = [
    { value: "all", label: "Whole book" },
    { value: "core", label: "Core path" },
    { value: "unread", label: "Not read yet" }
  ];
  var active = HB.store.get("hb.contentsFilter", "all");
  if (!FILTERS.some(function (f) { return f.value === active; })) active = "all";
  var note = h("p", { class: "muted filter-note", "aria-live": "polite" });

  function keep(ch) {
    if (active === "core") return ch.core;
    if (active === "unread") return !HB.progress.isRead(ch.num);
    return true;
  }

  function hours(total) {
    return total < 90 ? total + " minutes" : Math.round(total / 60) + " hours";
  }

  function render() {
    list.replaceChildren();
    var left = 0;
    nav.parts.forEach(function (part) {
      var chapters = part.chapters.filter(keep);
      if (!chapters.length) return;
      var read = chapters.filter(function (c) { return HB.progress.isRead(c.num); }).length;
      var block = h("div", { class: "contents-part" }, [
        h("div", { class: "contents-part-head" }, [
          h("h3", { text: "Part " + part.n + " · " + part.title }),
          read ? h("span", { class: "label", text: read + " of " + chapters.length + " read" }) : null,
          h("p", { text: part.blurb })
        ])
      ]);
      chapters.forEach(function (ch) {
        var isWritten = ch.status === "published";
        var isRead = HB.progress.isRead(ch.num);
        if (!isRead) left += minutes[ch.num] || 0;
        var title = isWritten ? h("a", { href: ch.file, text: ch.title }) : document.createTextNode(ch.title);
        var flags = h("div", { class: "flags" }, [
          isRead ? h("span", { class: "tag is-read", text: "Read" }) : null,
          !isWritten ? h("span", { class: "tag", text: "Coming" }) : null,
          ch.core ? h("span", { class: "tag is-core", text: "Core" }) : null,
          minutes[ch.num] ? h("span", { class: "minutes", text: minutes[ch.num] + " min" }) : null
        ]);
        block.appendChild(h("div", { class: "contents-ch", id: "ch-" + ch.num.replace(".", "-") }, [
          h("span", { class: "n", text: ch.num }),
          h("span", { class: "t" }, [title]),
          flags,
          h("span", { class: "terms", text: ch.terms })
        ]));
      });
      list.appendChild(block);
    });
    if (!list.childNodes.length) list.appendChild(h("p", { text: "Every chapter is read. The Review page keeps it fresh." }));
    note.textContent = active === "core"
      ? "Next buttons now follow the core path. " + (left ? "About " + hours(left) + " left." : "")
      : active === "unread" && left ? "About " + hours(left) + " left." : "";
  }

  if (filterRow) {
    filterRow.appendChild(HB.segmented("Show", FILTERS, active, function (value) {
      active = value;
      HB.store.set("hb.contentsFilter", value);
      // Choosing a route here also decides where "Next" leads in chapters.
      if (value !== "unread") HB.store.set("hb.path", value);
      render();
    }));
    filterRow.appendChild(note);
  }

  render();

  /* A link like index.html#ch-8-5 targets a row that only exists after
     rendering, so scroll to it now. */
  if (window.location.hash.indexOf("#ch-") === 0) {
    if (active !== "all") {
      active = "all";
      render();
    }
    var target = document.getElementById(window.location.hash.slice(1));
    if (target) target.scrollIntoView({ block: "center" });
  }
  log.debug("contents rendered", active);
})();
