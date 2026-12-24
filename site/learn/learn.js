/* WEB Bible Out Loud — Learn. No frameworks, no accounts. Streak and scores live only in this browser (localStorage). */
(function () {
  "use strict";
  var KEY = "webLearn.v1";
  var CHANNEL = "https://www.youtube.com/@WEBBibleOutLoud";
  function el(tag, attrs) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) { if (k === "class") n.className = attrs[k]; else if (k === "text") n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); }
    for (var i = 2; i < arguments.length; i++) { var c = arguments[i]; if (c == null) continue; n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); }
    return n;
  }
  function load() { try { var s = JSON.parse(localStorage.getItem(KEY) || "{}"); return s && typeof s === "object" ? s : {}; } catch (e) { return {}; } }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage blocked: the page still works */ } }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dayKey(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function dayNumber(d) { return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); }
  function yesterdayKey() { var d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d); }
  function get(url) { return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(url); return r.json(); }); }

  // Count which printed code brought someone here (shirt, mug, video, ...). Only a fixed list is counted, no personal data.
  (function qr() {
    var m = /[?&]from=([a-z]+)/.exec(location.search); if (!m) return;
    var ok = { shirt: 1, mug: 1, video: 1, hoodie: 1, crewneck: 1, book: 1, poster: 1, sticker: 1 };
    if (!ok[m[1]]) return;
    var tries = 0, t = setInterval(function () {
      tries++;
      if (window.goatcounter && window.goatcounter.count) { clearInterval(t); window.goatcounter.count({ path: "qr-" + m[1], title: "QR scan: " + m[1], event: true }); }
      else if (tries > 20) clearInterval(t);
    }, 500);
  })();

  function linkBtn(v, cls) {
    if (!v) return el("a", { class: "btn " + (cls || ""), href: CHANNEL, target: "_blank", rel: "noopener noreferrer", text: "Watch more on our YouTube channel" });
    var internal = v.url.charAt(0) === "/";
    var a = el("a", { class: "btn " + (cls || ""), href: v.url, text: "\u25B6 " + v.label });
    if (!internal) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
    return a;
  }
  function verseBox(q) {
    return el("figure", { class: "verse" },
      el("blockquote", { text: q.text }),
      el("figcaption", { text: q.ref + " \u2014 World English Bible" }));
  }

  // One question with four big answer buttons. onDone(correct, choiceIndex) runs after a tap.
  function renderQuestion(host, q, opts) {
    opts = opts || {};
    host.textContent = "";
    var group = el("div", { class: "answers", role: "group", "aria-labelledby": "q-text" });
    var title = el("h2", { class: "q-text", id: "q-text", text: q.question });
    var result = el("div", { class: "result", tabindex: "-1", "aria-live": "polite" });
    var buttons = [];
    q.options.forEach(function (text, i) {
      var b = el("button", { type: "button", class: "answer" }, el("span", { class: "letter", "aria-hidden": "true", text: "ABCD".charAt(i) }), el("span", { class: "a-text", text: text }), el("span", { class: "mark", "aria-hidden": "true" }));
      b.addEventListener("click", function () { choose(i); });
      buttons.push(b); group.appendChild(b);
    });
    host.appendChild(title); host.appendChild(group); host.appendChild(result);
    var done = false;
    function show(i, quiet) {
      done = true;
      var ok = i === q.answerIndex;
      buttons.forEach(function (b, j) {
        b.disabled = true;
        b.classList.toggle("is-right", j === q.answerIndex);
        b.classList.toggle("is-wrong", j === i && !ok);
        b.querySelector(".mark").textContent = j === q.answerIndex ? "\u2713 Correct" : (j === i ? "\u2717 Not this one" : "");
      });
      result.textContent = "";
      result.appendChild(el("p", { class: "verdict " + (ok ? "good" : "bad"), text: ok ? "Correct!" : "Not quite. The answer is: " + q.options[q.answerIndex] }));
      result.appendChild(el("p", { class: "result-lead", text: "Here is what the World English Bible says:" }));
      result.appendChild(verseBox(q));
      if (opts.showVideo !== false) result.appendChild(el("p", null, linkBtn(q.video)));
      if (opts.extra) opts.extra(result, ok, i);
      if (!quiet) { result.focus({ preventScroll: false }); }
      return ok;
    }
    function choose(i) { if (done) return; var ok = show(i, false); if (opts.onDone) opts.onDone(ok, i); }
    if (typeof opts.answered === "number") show(opts.answered, true);
  }

  // ---------- Today's question ----------
  function initDaily(host) {
    var streakBox = document.getElementById("streak");
    function paintStreak(s) {
      if (!streakBox) return;
      var n = (s.streak || 0), today = dayKey(new Date());
      var alive = (s.last === today || s.last === yesterdayKey()) && n > 0;
      streakBox.textContent = "";
      streakBox.appendChild(el("span", { class: "streak-label", text: "Streak " }));
      streakBox.appendChild(el("span", { class: "streak-n", text: String(alive ? n : 0) }));
      streakBox.appendChild(el("span", { class: "streak-label", text: (alive && n === 1) ? " day" : " days" }));
      if (alive && s.best > n) streakBox.appendChild(el("span", { class: "streak-best", text: " \u00B7 best " + s.best }));
    }
    paintStreak(load());
    get("/learn/questions.json").then(function (data) {
      var qs = data.questions, now = new Date(), today = dayKey(now);
      var idx = ((dayNumber(now) - 20794) % qs.length + qs.length) % qs.length; // 20794 = Dec 7, 2026, the first day of the bank
      var q = qs[idx], s = load();
      var prior = s.daily && s.daily.day === today && s.daily.id === q.id ? s.daily.choice : undefined;
      function more() {
        var box = document.getElementById("more-wrap"); if (!box) return;
        box.hidden = false;
      }
      renderQuestion(host, q, {
        answered: prior,
        onDone: function (ok, i) {
          var st = load();
          if (st.last !== today) { st.streak = (st.last === yesterdayKey() ? (st.streak || 0) : 0) + 1; st.best = Math.max(st.best || 0, st.streak); st.last = today; }
          st.daily = { day: today, id: q.id, choice: i }; save(st); paintStreak(st); more();
        }
      });
      if (typeof prior === "number") more();
      var practice = document.getElementById("practice");
      if (practice) practice.addEventListener("click", function () {
        var r = qs[Math.floor(Math.random() * qs.length)];
        var ph = document.getElementById("practice-host"); ph.hidden = false;
        renderQuestion(ph, r, {});
        ph.scrollIntoView({ block: "start" });
      });
    }).catch(function () { host.textContent = "The question could not load. Please check your connection and try again."; });
  }

  // ---------- Story quiz ----------
  function initStory(host, id) {
    get(host.getAttribute("data-src") || "/learn/stories.json").then(function (data) {
      var st = data.stories.filter(function (s) { return s.id === id; })[0];
      if (!st) { host.textContent = "That quiz was not found."; return; }
      var n = st.questions.length, at = 0, score = 0;
      function step() {
        host.textContent = "";
        var q = st.questions[at];
        host.appendChild(el("p", { class: "progress", text: "Question " + (at + 1) + " of " + n }));
        host.appendChild(el("div", { class: "bar", "aria-hidden": "true" }, el("span", { style: "width:" + Math.round(at / n * 100) + "%" })));
        var qh = el("div");
        host.appendChild(qh);
        renderQuestion(qh, q, {
          showVideo: false,
          onDone: function (ok) { if (ok) score++; },
          extra: function (result) {
            result.appendChild(el("p", null, (function () {
              var b = el("button", { type: "button", class: "btn primary", text: at + 1 < n ? "Next question \u2192" : "See my score \u2192" });
              b.addEventListener("click", function () { at++; if (at < n) step(); else finish(); window.scrollTo(0, 0); });
              return b;
            })()));
          }
        });
      }
      function finish() {
        var s = load(); s.scores = s.scores || {}; if (!(s.scores[id] >= score)) s.scores[id] = score; save(s);
        host.textContent = "";
        host.appendChild(el("h2", { class: "q-text", text: "You got " + score + " of " + n + (score === n ? ". Perfect!" : ".") }));
        host.appendChild(el("p", { class: "result-lead", text: st.lead || "Watch the story to hear every word read aloud, word for word from the World English Bible:" }));
        st.videos.forEach(function (v) { host.appendChild(el("p", null, linkBtn(v, "primary"))); });
        var again = el("button", { type: "button", class: "btn", text: "Try this quiz again" });
        again.addEventListener("click", function () { at = 0; score = 0; step(); window.scrollTo(0, 0); });
        host.appendChild(el("p", null, again));
        host.appendChild(el("p", null, el("a", { class: "btn", href: st.backUrl || "/learn/stories/", text: st.backLabel || "More story quizzes" })));
        host.appendChild(el("p", null, el("a", { class: "btn", href: "/learn/", text: "Today\u2019s question" })));
      }
      step();
    }).catch(function () { host.textContent = "The quiz could not load. Please check your connection and try again."; });
  }

  // ---------- Story list: show best scores ----------
  function initList() {
    var s = load(); if (!s.scores) return;
    var cards = document.querySelectorAll("[data-best]");
    for (var i = 0; i < cards.length; i++) {
      var id = cards[i].getAttribute("data-best");
      if (typeof s.scores[id] === "number") cards[i].textContent = "Your best: " + s.scores[id] + " of " + (cards[i].getAttribute("data-n") || 5);
    }
  }

  var daily = document.getElementById("daily"); if (daily) initDaily(daily);
  var story = document.getElementById("quiz"); if (story) initStory(story, story.getAttribute("data-story"));
  initList();
})();
