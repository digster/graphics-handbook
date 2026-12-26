/*
 * search.js: finds chapters, sections, terms, symptoms and briefs.
 *
 * Loaded by shell.js together with data/search-index.js the first time the
 * reader opens search, so ordinary page views never download the index. It
 * touches no DOM, which lets tests/search.test.mjs run it in plain Node.
 *
 * Readers rarely know the book's exact words, so matching is forgiving:
 *
 *   spelling   British and American forms fold together (optimise/optimize,
 *              colour/color, grey/gray)
 *   endings    "flickering textures" matches "flicker" and "texture"
 *   joining    "gbuffer", "g buffer" and "G-buffer" are the same thing, and
 *              so are "mip maps" and "mipmaps"
 *   synonyms   "jaggies" also looks for aliasing, "pink" for magenta
 *   typos      a word found nowhere is replaced by the closest one that is
 *
 * HB.search(query, limit) returns { results, corrected }: index entries, best
 * first, and the corrected query when a typo was fixed (otherwise null).
 */
(function () {
  "use strict";

  var HB = (window.HB = window.HB || {});

  /* ---------- Words ---------- */

  /* Question words and glue that say nothing about the topic. They are
     dropped unless the query has nothing else in it. */
  var STOP = {};
  ("a an and are at be by can do does for from how i in is it its my of on or our so that the their them " +
   "there they this to up we what when where which who why will with you your").split(" ").forEach(function (w) { STOP[w] = true; });

  /* What readers type -> what the book says. One direction only. */
  var SYNONYMS = {
    pink: ["magenta"], purple: ["magenta"], jaggies: ["aliasing", "stair"], jagged: ["aliasing", "stair", "edge"],
    jaggy: ["aliasing", "stair"], lag: ["latency"], laggy: ["latency"], slow: ["cost"], optimize: ["performance", "faster"], fps: ["frame"],
    choppy: ["stutter"], jerky: ["stutter", "judder"], sparkle: ["shimmer", "firefly"], crawl: ["shimmer"], blurry: ["blur", "soft"],
    fuzzy: ["blur", "soft"], stripes: ["acne", "banding"], floating: ["float", "peter"], hud: ["interface"],
    ui: ["interface"], gui: ["interface"], vfx: ["particle"], smoke: ["particle"], sss: ["subsurface"],
    antialias: ["aliasing"], raytracing: ["ray"], crash: ["memory"], glow: ["bloom"], transparent: ["transparency"]
  };

  var BRIEF = /^(brief|briefs|prompt|prompts)$/;

  /* Folds British and American spelling to one form. Both the index and the
     query pass through here, so the result need not be a real word. */
  function fold(word) {
    return word
      .replace(/^grey/, "gray")
      .replace(/our(?=$|s$|ed$|ing$|less$|ful$)/, "or")
      .replace(/(cent|met|lit|fib|theat)re(s?)$/, "$1er$2")
      .replace(/is(e|es|ed|er|ers|ing|ation|ations)$/, "iz$1")
      .replace(/ys(e|es|ed|ing)$/, "yz$1")
      .replace(/ence$/, "ense")
      .replace(/ll(ed|ing|er)$/, "l$1");
  }

  /* Trims common endings so "shimmering", "shimmers" and "shimmer" meet.
     Deliberately light: "-er" stays, or "shader" would match "shadow". */
  function stem(word) {
    var w = word;
    if (w.length > 3 && /[^su]s$/.test(w)) w = w.slice(0, -1);
    if (w.length > 6 && /ation$/.test(w)) w = w.slice(0, -5);
    else if (w.length > 5 && /ing$/.test(w)) w = w.slice(0, -3);
    else if (w.length > 4 && /[^e]ed$/.test(w)) w = w.slice(0, -2);
    if (/([bdgmnprt])\1$/.test(w)) w = w.slice(0, -1);
    if (w.length > 4 && /e$/.test(w)) w = w.slice(0, -1);
    return w;
  }

  function tokenize(text) {
    return String(text || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/[^a-z0-9.+]+/)
      .map(function (t) { return t.replace(/^\.+|\.+$/g, ""); })
      .filter(Boolean)
      .map(fold);
  }

  /* "g", "buffer" -> also "gbuffer", so spacing and hyphens do not matter. */
  function withJoins(tokens) {
    var out = tokens.slice();
    for (var i = 0; i + 1 < tokens.length; i++) out.push(tokens[i] + tokens[i + 1]);
    return out;
  }

  /* ---------- Index ---------- */

  var prepared = null;

  function prepare() {
    if (prepared) return prepared;
    var df = {};     // stem -> number of entries containing it
    var items = (HB.searchIndex || []).map(function (entry) {
      var item = { entry: entry, title: tokenize(entry.t).join(" "), t: {}, k: {}, aliases: {} };
      // A term's other names count as exact matches: "ao" is Ambient occlusion.
      if (entry.k === "term") {
        String(entry.w || "").split("|").forEach(function (name) { item.aliases[tokenize(name).join("")] = true; });
      }
      withJoins(tokenize(entry.t)).forEach(function (tok) { item.t[tok] = true; });
      withJoins(tokenize((entry.w || "") + " " + (entry.s || ""))).forEach(function (tok) { item.k[tok] = true; });
      item.tStems = stems(item.t);
      item.kStems = stems(item.k);
      var seen = {};
      [item.tStems, item.kStems].forEach(function (set) {
        Object.keys(set).forEach(function (s) {
          if (!seen[s]) { seen[s] = true; df[s] = (df[s] || 0) + 1; }
        });
      });
      return item;
    });
    prepared = { items: items, df: df, vocabulary: Object.keys(df) };
    return prepared;
  }

  function stems(set) {
    var out = {};
    Object.keys(set).forEach(function (tok) { out[stem(tok)] = true; });
    return out;
  }

  /* ---------- Typos ---------- */

  /* Edit distance with swapped neighbours counted as one slip, giving up
     once it passes `max`. */
  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev2 = null;
    var prev = [];
    for (var j = 0; j <= b.length; j++) prev[j] = j;
    for (var i = 1; i <= a.length; i++) {
      var row = [i];
      var best = i;
      for (j = 1; j <= b.length; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        var d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
        if (prev2 && i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) {
          d = Math.min(d, prev2[j - 2] + 1);
        }
        row[j] = d;
        if (d < best) best = d;
      }
      if (best > max) return max + 1;
      prev2 = prev;
      prev = row;
    }
    return prev[b.length];
  }

  /* The closest known word to one that appears nowhere, or null. Ties go to
     the more common word. */
  function correct(word, data) {
    var target = stem(word);
    if (target.length < 4 || /\d/.test(target)) return null;
    var max = target.length >= 7 ? 2 : 1;
    var best = null;
    data.vocabulary.forEach(function (v) {
      if (v.length < 3 || v.charAt(0) !== target.charAt(0)) return; // people rarely miss the first letter
      var d = distance(target, v, max);
      if (d > max) return;
      if (!best || d < best.d || (d === best.d && data.df[v] > data.df[best.v])) best = { v: v, d: d };
    });
    return best ? best.v : null;
  }

  /* ---------- Scoring ---------- */

  function known(word, data) {
    var s = stem(word);
    if (data.df[s]) return true;
    return data.vocabulary.some(function (v) { return v.indexOf(s) === 0; });
  }

  /* How well one query word matches one entry, 0 to 30. */
  function matchWord(word, item) {
    if (item.t[word]) return 30;
    var s = stem(word);
    if (item.tStems[s]) return 26;
    var best = 0;
    var tok;
    for (tok in item.tStems) {
      if (tok.indexOf(s) === 0) best = Math.max(best, 18);
      else if (s.length >= 4 && tok.indexOf(s) !== -1) best = Math.max(best, 8);
    }
    if (item.k[word]) best = Math.max(best, 14);
    else if (item.kStems[s]) best = Math.max(best, 12);
    else if (!best && s.length >= 3) {
      for (tok in item.kStems) {
        if (tok.indexOf(s) === 0) { best = 7; break; }
      }
    }
    return best;
  }

  /* A whole chapter answers "shadow" better than one more shadow term. */
  var KIND_BONUS = { chapter: 14, term: 6, symptom: 5, page: 4, section: 2, brief: 0 };
  /* Each further result of a kind counts for a little less, so one kind
     never fills the list. */
  var REPEAT = 0.86;

  function search(query, limit) {
    var data = prepare();
    var raw = tokenize(query);
    var words = raw.filter(function (w) { return !STOP[w]; });
    // "brief for shadows" asks for a kind of result, not for the word.
    var wantsBrief = words.length > 1 && words.some(function (w) { return BRIEF.test(w); });
    if (wantsBrief) words = words.filter(function (w) { return !BRIEF.test(w); });
    if (!words.length) words = raw;
    if (!words.length) return { results: [], corrected: null };

    // "mip maps": try the pair as one word when the book knows it that way.
    var joined = [];
    for (var i = 0; i + 1 < words.length; i++) {
      var pair = words[i] + words[i + 1];
      if (data.df[stem(pair)]) joined.push({ word: pair, covers: [i, i + 1] });
    }

    var fixed = false;
    words = words.map(function (word, at) {
      if (known(word, data) || SYNONYMS[word]) return word;
      if (joined.some(function (p) { return p.covers.indexOf(at) !== -1; })) return word;
      var better = correct(word, data);
      if (!better) return word;
      fixed = true;
      return better;
    });

    // Rare words say more about what the reader wants than common ones.
    var total = data.items.length || 1;
    var weights = words.map(function (word) {
      var n = data.df[stem(word)] || 1;
      return 0.5 + Math.log(1 + total / n) / Math.log(1 + total);
    });
    var weightSum = weights.reduce(function (a, b) { return a + b; }, 0);
    var whole = words.join(" ");
    var compact = words.join("");

    var scored = [];
    data.items.forEach(function (item) {
      var hit = words.map(function (word) {
        var best = matchWord(word, item);
        (SYNONYMS[word] || []).forEach(function (alt) { best = Math.max(best, matchWord(fold(alt), item) * 0.8); });
        return best;
      });
      joined.forEach(function (pair) {
        var got = matchWord(pair.word, item);
        pair.covers.forEach(function (at) { hit[at] = Math.max(hit[at], got); });
      });
      var score = 0;
      var covered = 0;
      hit.forEach(function (h, at) {
        score += h * weights[at];
        if (h) covered += weights[at];
      });
      if (!covered) return;
      var share = covered / weightSum;
      if (share < 0.5) return;
      // Entries that miss a word stay in the running, well behind.
      score *= share * share;
      if (item.title.replace(/ /g, "") === compact) score += 60;
      else if (item.aliases[compact]) score += 45;
      else if (item.title.indexOf(whole) === 0) score += 12;
      score += KIND_BONUS[item.entry.k] || 0;
      if (wantsBrief && item.entry.k === "brief") score += 40;
      if (item.entry.p) score -= 10;
      scored.push({ score: score, item: item });
    });
    scored.sort(function (a, b) {
      return b.score - a.score || a.item.entry.t.length - b.item.entry.t.length;
    });

    return { results: mix(scored.slice(0, 120), limit || 12), corrected: fixed ? words.join(" ") : null };
  }

  /* Takes the best remaining entry each time, discounting kinds that have
     already appeared. */
  function mix(scored, limit) {
    var out = [];
    var seen = {};
    while (out.length < limit && scored.length) {
      var bestAt = 0;
      var best = -1;
      scored.forEach(function (s, at) {
        var value = s.score * Math.pow(REPEAT, seen[s.item.entry.k] || 0);
        if (value > best) { best = value; bestAt = at; }
      });
      var entry = scored.splice(bestAt, 1)[0].item.entry;
      seen[entry.k] = (seen[entry.k] || 0) + 1;
      out.push(entry);
    }
    return out;
  }

  HB.search = search;

  /* The same forgiving match for one piece of text: returns a function that
     says whether a text contains every word of the query. Used by the
     filters on the symptom index and the brief library. */
  HB.textMatcher = function (query) {
    var data = prepare();
    var words = tokenize(query).filter(function (w) { return !STOP[w]; });
    if (!words.length) words = tokenize(query);
    words = words.map(function (w) { return known(w, data) || SYNONYMS[w] ? w : correct(w, data) || w; });
    var cache = {};
    return function (text) {
      if (!cache[text]) {
        var set = {};
        withJoins(tokenize(text)).forEach(function (t) { set[t] = true; });
        cache[text] = Object.keys(stems(set));
      }
      function has(word) {
        var s = stem(word);
        return cache[text].some(function (t) { return t.indexOf(s) === 0; });
      }
      return words.every(function (w) { return has(w) || (SYNONYMS[w] || []).some(function (alt) { return has(fold(alt)); }); });
    };
  };
})();
