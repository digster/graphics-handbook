/*
 * review-page.js: turns the full question list on review.html into short
 * quiz sessions with spaced repetition.
 *
 * Each question sits in a box. "Got it" moves it up a box and "Not yet" sends
 * it back to the first; a box says how many days until the question returns.
 * State lives in localStorage under hb.review as { "8.3-1": [box, dueDay] },
 * where dueDay counts days since 1970 in the reader's own time zone.
 */
(function () {
  "use strict";

  var HB = window.HB;
  var h = HB.html;
  var log = HB.log.scope("review");
  var root = document.getElementById("quiz-session");
  var all = document.getElementById("quiz-all");
  if (!root || !all) return;

  var DAYS = [1, 3, 7, 21, 60];  // wait after reaching box 1, 2, 3...
  var SESSION = 10;

  /* Pure scheduling, exposed for the tests. */
  var schedule = {
    today: function (now) {
      var d = now || new Date();
      return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
    },
    /* The state after an answer. */
    next: function (state, knew, today) {
      if (!knew) return [0, today + 1];
      var box = Math.min((state ? state[0] : 0) + 1, DAYS.length);
      return [box, today + DAYS[box - 1]];
    },
    /* Due reviews first, oldest first, then questions never asked. */
    pick: function (ids, states, today, limit) {
      var due = ids.filter(function (id) { return states[id] && states[id][1] <= today; })
        .sort(function (a, b) { return states[a][1] - states[b][1]; });
      var fresh = ids.filter(function (id) { return !states[id]; });
      return due.concat(fresh).slice(0, limit);
    }
  };
  HB.review = schedule;

  var questions = {};
  var order = [];
  all.querySelectorAll("section[data-ch]").forEach(function (section) {
    var ch = HB.nav.byNum(section.getAttribute("data-ch"));
    section.querySelectorAll("li[data-q]").forEach(function (li) {
      var id = li.getAttribute("data-q");
      order.push(id);
      questions[id] = { ch: ch, q: li.querySelector(".q"), a: li.querySelector("details") };
    });
  });

  var states = HB.store.get("hb.review", {});
  if (!states || typeof states !== "object" || Array.isArray(states)) states = {};
  var scope = HB.store.get("hb.reviewScope", "read");

  function inScope() {
    return order.filter(function (id) {
      var ch = questions[id].ch;
      if (scope === "core") return ch.core;
      if (scope === "all") return true;
      return HB.progress.isRead(ch.num);
    });
  }

  function count(ids) {
    var today = schedule.today();
    return {
      due: ids.filter(function (id) { return states[id] && states[id][1] <= today; }).length,
      fresh: ids.filter(function (id) { return !states[id]; }).length,
      known: ids.filter(function (id) { return states[id] && states[id][0] >= 3; }).length,
      total: ids.length
    };
  }

  function plural(n, word) {
    return n + " " + word + (n === 1 ? "" : "s");
  }

  function start() {
    var ids = inScope();
    var c = count(ids);
    var session = schedule.pick(ids, states, schedule.today(), SESSION);
    var picker = HB.segmented("Questions from", [
      { value: "read", label: "Chapters I have read" },
      { value: "core", label: "Core path" },
      { value: "all", label: "Whole book" }
    ], scope, function (value) {
      scope = value;
      HB.store.set("hb.reviewScope", value);
      start();
    });
    var go = h("button", { class: "btn is-primary", type: "button", text: "Start " + plural(session.length, "question"), disabled: !session.length });
    go.addEventListener("click", function () { ask(session, 0, { knew: 0, missed: [] }); });

    var message = !ids.length
      ? "No chapters read yet. Finish one, or choose the core path or the whole book."
      : !session.length
        ? "Nothing is due today. The next questions come back later; come back tomorrow, or widen the choice."
        : plural(c.due, "question") + " due again, " + c.fresh + " not asked yet, " + c.known + " of " + c.total + " well known.";
    root.replaceChildren(h("div", { class: "review-card" }, [
      picker,
      h("p", { class: "review-count", text: message }),
      h("p", { class: "review-actions" }, [go])
    ]));
    log.debug("session ready", { scope: scope, size: session.length });
  }

  function ask(session, at, score) {
    if (at >= session.length) return finish(session, score);
    var item = questions[session[at]];
    var show = h("button", { class: "btn is-primary", type: "button", text: "Show answer" });
    var actions = h("p", { class: "review-actions" }, [show]);
    var question = item.q.cloneNode(true);
    question.setAttribute("tabindex", "-1");
    var card = h("div", { class: "review-card" }, [
      h("p", { class: "label", text: "Question " + (at + 1) + " of " + session.length }),
      question,
      actions
    ]);
    root.replaceChildren(card);
    question.focus({ preventScroll: true });

    show.addEventListener("click", function () {
      var answer = h("div", { class: "review-answer" }, Array.prototype.slice.call(item.a.children, 1).map(function (n) { return n.cloneNode(true); }));
      answer.appendChild(h("p", { class: "muted" }, ["From ", h("a", { href: item.ch.file, text: item.ch.num + " " + item.ch.title })]));
      var knew = h("button", { class: "btn is-primary", type: "button", text: "Got it" });
      var missed = h("button", { class: "btn", type: "button", text: "Not yet" });
      knew.addEventListener("click", function () { answerWith(true); });
      missed.addEventListener("click", function () { answerWith(false); });
      card.insertBefore(answer, actions);
      actions.replaceChildren(knew, missed);
      knew.focus({ preventScroll: true });
    });

    function answerWith(ok) {
      var id = session[at];
      states[id] = schedule.next(states[id], ok, schedule.today());
      HB.store.set("hb.review", states);
      if (ok) score.knew++;
      else score.missed.push(id);
      ask(session, at + 1, score);
    }
  }

  function finish(session, score) {
    var again = h("button", { class: "btn is-primary", type: "button", text: "Continue" });
    again.addEventListener("click", start);
    var seen = {};
    var chapters = score.missed.map(function (id) { return questions[id].ch; }).filter(function (ch) {
      if (seen[ch.num]) return false;
      seen[ch.num] = true;
      return true;
    });
    var kids = [h("p", { class: "review-score", role: "status", text: score.knew + " of " + session.length })];
    if (chapters.length) {
      kids.push(h("p", { text: "Worth another look before tomorrow:" }));
      kids.push(h("ul", null, chapters.map(function (ch) { return h("li", null, [h("a", { href: ch.file, text: ch.num + " " + ch.title })]); })));
    } else {
      kids.push(h("p", { text: "All known. They come back in a few days, then less and less often." }));
    }
    kids.push(h("p", { class: "review-actions" }, [again]));
    root.replaceChildren(h("div", { class: "review-card" }, kids));
    again.focus({ preventScroll: true });
  }

  // The full list stays available, folded away under the session.
  var fold = h("details", { class: "fold", id: "quiz-list" }, [h("summary", { text: "All questions, by chapter" })]);
  all.parentNode.insertBefore(fold, all);
  fold.appendChild(all);
  start();
})();
