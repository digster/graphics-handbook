/*
 * filter-page.js: filters the symptom index and the brief library.
 *
 * Both are static lists of [data-tags] items inside [data-filter-group]
 * sections. The text box matches with the same forgiving rules as site search
 * (spelling, endings, typos), which load on first use; the buttons filter by
 * tag. The current filter is kept in the address, so a filtered list can be
 * linked: symptoms.html?see=shadows&q=stripes
 */
(function () {
  "use strict";

  var HB = window.HB;
  var log = HB.log.scope("filter");
  var tools = document.querySelector("[data-filter-tools]");
  if (!tools) return;

  var input = tools.querySelector("input");
  var count = tools.querySelector("[data-filter-count]");
  var buttons = Array.prototype.slice.call(document.querySelectorAll("[data-filter-tags] button"));
  var groups = Array.prototype.slice.call(document.querySelectorAll("[data-filter-group]")).map(function (el) {
    return {
      el: el,
      items: Array.prototype.slice.call(el.querySelectorAll("[data-tags]")).map(function (item) {
        var picture = item.querySelector("svg[aria-label], img[alt]");
        return {
          el: item,
          tags: item.getAttribute("data-tags").split(" "),
          text: item.textContent + " " + (picture ? picture.getAttribute("aria-label") || picture.getAttribute("alt") : "")
        };
      })
    };
  });
  var total = groups.reduce(function (n, g) { return n + g.items.length; }, 0);
  var tag = "all";

  function apply() {
    var query = input.value.trim();
    // Until the search code arrives, match plain text so typing never waits.
    var matches = query && HB.textMatcher ? HB.textMatcher(query) : function (text) {
      return text.toLowerCase().indexOf(query.toLowerCase()) !== -1;
    };
    var shown = 0;
    groups.forEach(function (group) {
      var any = false;
      group.items.forEach(function (item) {
        var ok = (tag === "all" || item.tags.indexOf(tag) !== -1) && (!query || matches(item.text));
        item.el.hidden = !ok;
        if (ok) { any = true; shown++; }
      });
      group.el.hidden = !any;
    });
    buttons.forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-tag") === tag ? "true" : "false"); });
    count.textContent = shown === total ? total + " in all" : shown ? shown + " of " + total : "Nothing matches. Try fewer or simpler words.";
    remember(query);
  }

  /* replaceState can be refused on file:// pages; the filter still works. */
  function remember(query) {
    var params = [];
    if (tag !== "all") params.push("see=" + encodeURIComponent(tag));
    if (query) params.push("q=" + encodeURIComponent(query));
    try {
      window.history.replaceState(null, "", window.location.pathname + (params.length ? "?" + params.join("&") : "") + window.location.hash);
    } catch (err) {
      log.debug("address not updated", err.message);
    }
  }

  function fromAddress(name) {
    var m = window.location.search.match(new RegExp("[?&]" + name + "=([^&]*)"));
    return m ? decodeURIComponent(m[1].replace(/\+/g, " ")) : "";
  }

  buttons.forEach(function (b) {
    b.addEventListener("click", function () {
      tag = b.getAttribute("data-tag");
      apply();
    });
  });
  input.addEventListener("focus", function () { HB.loadSearch(apply); }, { once: true });
  input.addEventListener("input", apply);

  var wanted = fromAddress("see");
  if (buttons.some(function (b) { return b.getAttribute("data-tag") === wanted; })) tag = wanted;
  input.value = fromAddress("q");
  if (input.value) HB.loadSearch(apply);
  apply();

  // Filtering can hide the card a link points at only if the address asked
  // for both; the card wins.
  if (window.location.hash) {
    var target = document.getElementById(window.location.hash.slice(1));
    if (target && target.closest("[hidden]")) {
      tag = "all";
      input.value = "";
      apply();
    }
    if (target) target.scrollIntoView({ block: "center" });
  }
  log.debug("filter ready", total);
})();
