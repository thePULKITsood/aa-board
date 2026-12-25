/* AA phone page: read-only. Downloads data.json (encrypted on the Mac), opens it with the passphrase, draws three pages.
 * The passphrase is never stored: the device keeps a non-extractable key in IndexedDB. Nothing is sent anywhere. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); }, D = null, tab = "overview", F = { q: "", out: "", ch: "", tr: "" }, shown = 50, picked = null, lastText = "";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var n = function (v) { return v == null ? "–" : Number(v).toLocaleString("en-IN"); };
  var pl = function (v, one, many) { return n(v) + " " + (v === 1 ? one : many || one + "s"); };
  var unb64 = function (s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var day = function (d) { return d ? Number(d.slice(8, 10)) + " " + MON[Number(d.slice(5, 7)) - 1] : ""; };
  var ist = function (t) { return new Date(new Date(t).getTime() + 19800000).toISOString(); };          // Mac times are IST
  var when = function (s) { return s ? (s.slice(0, 10) === ist(Date.now()).slice(0, 10) ? "today" : day(s)) + " " + s.slice(11, 16) : ""; };

  // ---------------------------------------------------------------- key store
  function db() { return new Promise(function (ok, no) { var r = indexedDB.open("aa", 1); r.onupgradeneeded = function () { r.result.createObjectStore("k"); }; r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; }); }
  function kv(mode, fn) { return db().then(function (d) { return new Promise(function (ok, no) { var r = fn(d.transaction("k", mode).objectStore("k")); r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; }); }); }
  var loadKey = function () { return kv("readonly", function (s) { return s.get("key"); }).catch(function () { return null; }); };
  var saveKey = function (v) { return kv("readwrite", function (s) { return s.put(v, "key"); }).catch(function () { /* private window: ask again next time */ }); };
  function derive(pass, env) {
    var p = new TextEncoder().encode(pass.toLowerCase().replace(/[^a-z0-9]/g, ""));
    return crypto.subtle.importKey("raw", p, "PBKDF2", false, ["deriveKey"]).then(function (k) {
      return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: unb64(env.salt), iterations: env.iter }, k, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    });
  }
  function open(env, key) {
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(env.iv) }, key, unb64(env.ct)).then(function (z) {
      return new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
    });
  }
  function download() {
    return fetch("data.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); });
  }

  // ---------------------------------------------------------------- start / refresh
  function lock(env, msg) {
    $("app").hidden = true; $("lock").hidden = false; $("lockmsg").textContent = msg || "";
    $("lockform").onsubmit = function (e) {
      e.preventDefault(); var b = $("unlock"); b.disabled = true; b.textContent = "Unlocking…"; $("lockmsg").textContent = "";
      derive($("pw").value, env).then(function (key) { return open(env, key).then(function (d) { saveKey({ salt: env.salt, key: key }); $("pw").value = ""; show(d); }); })
        .catch(function () { $("lockmsg").textContent = "That passphrase did not work. It is under the Phone button on your laptop."; })
        .then(function () { b.disabled = false; b.textContent = "Unlock"; });
    };
  }
  function refresh(byHand) {
    var b = $("reload"); if (byHand) { b.disabled = true; b.textContent = "Checking…"; }
    return download().then(function (t) {
      if (t === lastText && D) { fresh(!navigator.onLine ? "You are offline. " : byHand ? "Nothing newer yet. " : ""); return; }
      var env = JSON.parse(t);
      return loadKey().then(function (k) {
        if (!k || k.salt !== env.salt) return lock(env, k ? "The passphrase was changed on your laptop." : "");
        return open(env, k.key).then(function (d) { lastText = t; show(d); }, function () { lock(env, "Please enter the passphrase again."); });
      });
    }).catch(function () {
      if (D) fresh("Could not check just now. "); else { $("lock").hidden = false; $("lockmsg").textContent = "Could not load the data. Check your connection and reopen this page."; }
    }).then(function () { b.disabled = false; b.textContent = "Check for new"; });
  }
  function fresh(pre) {
    var h = (Date.now() - new Date(D.sent_at)) / 3600000, el = $("fresh"), old = h > 7;      // the Mac sends at least every 6 h while awake
    el.className = "fresh" + (old ? " old" : "");
    el.textContent = (pre || "") + (old ? "Your Mac has not sent anything since " + when(ist(D.sent_at)) + "." : "Sent from your Mac " + when(ist(D.sent_at)) + " IST.");
  }
  function show(d) { D = d; $("lock").hidden = true; $("app").hidden = false; fresh(); draw(); }

  // ---------------------------------------------------------------- pages
  var OUT = { "": ["No reply yet", "dim"], ACK: ["Acknowledged", "mid"], REJECTED: ["Rejected", "bad"], INTERVIEW: ["Interview", "good"], OFFER: ["Offer", "good"] };
  function state(a) { return a[6] === "OFFER" ? OUT.OFFER : a[8] === 2 ? ["Interview", "good"] : a[8] === 1 ? ["Test", "good"] : OUT[a[6]] || [a[6], "dim"]; }
  function row(l, sub, v, vs) { return "<li><span>" + esc(l) + (sub ? '<span class="sub">' + esc(sub) + "</span>" : "") + '</span><span class="r"><span class="n">' + esc(v) + "</span>" + (vs ? '<span class="sub">' + esc(vs) + "</span>" : "") + "</span></li>"; }
  function kpi(v, l, s) { return '<div class="kpi"><b>' + esc(v) + "</b><span>" + esc(l) + "</span>" + (s ? "<small>" + esc(s) + "</small>" : "") + "</div>"; }
  function last30() {
    var by = {}, out = [], t = new Date(ist(D.sent_at).slice(0, 10) + "T00:00:00Z").getTime(); D.days.forEach(function (d) { by[d[0]] = d; });
    for (var i = 29; i >= 0; i--) { var k = new Date(t - i * 86400000).toISOString().slice(0, 10); out.push(by[k] || [k, 0, 0, 0, 0, 0]); }
    return out;
  }
  function pickText(d) {
    var rep = [d[4] ? pl(d[4], "rejection") : "", d[3] ? pl(d[3], "acknowledgement") : "", d[5] ? pl(d[5], "interview or test", "interviews or tests") : ""].filter(Boolean);
    return "<b>" + esc(day(d[0])) + ": " + esc(pl(d[1], "application")) + "</b><br>" + esc((d[2] ? "plus " + n(d[2]) + " on Instahyre. " : "") + (rep.length ? "Replies: " + rep.join(", ") : "No replies that day"));
  }
  function overview() {
    var k = D.kpis, o = D.open, ds = last30(), mx = Math.max.apply(null, ds.map(function (d) { return d[1]; }).concat([1])), sum = ds.reduce(function (a, d) { return a + d[1]; }, 0);
    if (picked == null || picked > 29) picked = 29;
    var ch = D.channels.map(function (c, i) { var r = D.apps.filter(function (a) { return a[4] === i; }); return { c: c, n: r.length, rep: r.filter(function (a) { return a[6]; }).length, iv: r.filter(function (a) { return a[8]; }).length }; }).sort(function (a, b) { return b.n - a.n; });
    return '<div class="kpis">' + kpi(n(k.applied), "applications", "plus " + n(k.instahyre) + " on Instahyre") + kpi(k.reply_rate + "%", "got a reply", n(k.replies) + " replies, " + n(k.rejections) + " rejections") +
      kpi(n(k.interviews), "led to an interview", "") + kpi(n(k.tests), "led to a test", "") + kpi(n(k.companies), "companies", "") + kpi(n(o.you), "jobs waiting on you", "of " + n(o.total) + " still open") + "</div>" +
      "<h2>Applications per day</h2>" + '<div class="panel"><p class="pick" id="pick" aria-live="polite">' + pickText(ds[picked]) + '</p><div class="bars">' + ds.map(function (d, i) {
        return '<button type="button" data-d="' + i + '" aria-pressed="' + (i === picked) + '" aria-label="' + esc(day(d[0]) + ", " + pl(d[1], "application")) + '"><i data-h="' + (d[1] ? Math.max(3, 100 * d[1] / mx) : 0) + '"></i></button>'; }).join("") +
      '</div><div class="axis"><span>' + esc(day(ds[0][0])) + "</span><span>" + esc(n(sum) + " in 30 days") + "</span><span>" + esc(day(ds[29][0])) + "</span></div></div>" +
      '<h2>Where they came from</h2><div class="panel"><ul class="rows">' + ch.map(function (c) { return row(c.c, c.n ? Math.round(100 * c.rep / c.n) + "% replied" + (c.iv ? ", " + pl(c.iv, "interview or test", "interviews or tests") : "") : "", n(c.n)); }).join("") + "</ul></div>" +
      '<h2>Jobs still open</h2><div class="panel"><ul class="rows">' + row("Bots can apply now", "", n(o.bots)) + row("Waiting on you", "", n(o.you)) + row("In progress", "", n(o.progress)) + row("Blocked for now", "", n(o.blocked)) + row("Will not apply", "", n(o.never)) + row("Total", "Google jobs are not counted", n(o.total)) + "</ul></div>";
  }
  function match() {
    var q = F.q.toLowerCase().split(/\s+/).filter(Boolean);
    return D.apps.filter(function (a) {
      if (F.tr !== "" && a[9] !== Number(F.tr)) return false;
      if (F.ch !== "" && a[4] !== Number(F.ch)) return false;
      if (F.out && state(a)[0] !== F.out) return false;
      var h = (a[0] + " " + a[1] + " " + a[2]).toLowerCase(); return q.every(function (w) { return h.indexOf(w) >= 0; });
    });
  }
  function list() {
    var m = match(), s1 = D.apps.some(function (a) { return a[9]; });
    $("count").textContent = m.length === D.apps.length ? pl(m.length, "application") + ", newest first" : n(m.length) + " of " + pl(D.apps.length, "application");
    $("list").innerHTML = m.slice(0, shown).map(function (a) {
      var st = state(a), t = esc(a[1] || "Untitled role");
      return '<li><span class="st ' + st[1] + '">' + esc(st[0]) + (a[7] ? " " + esc(day(a[7])) : "") + '</span><div class="co">' + esc(a[0]) + '</div><div class="ti">' + (/^https:\/\//.test(a[11]) ? '<a href="' + esc(a[11]) + '" target="_blank" rel="noopener noreferrer">' + t + "</a>" : t) +
        '</div><div class="me">' + esc([day(a[3]), D.channels[a[4]], a[10] ? "Remote" : a[2], s1 ? (a[9] ? "SDE-1" : "SDE-2") : ""].filter(Boolean).join(" · ")) + "</div></li>";
    }).join("") || "<li>No applications match. Try fewer words or reset the filters.</li>";
    $("more").hidden = m.length <= shown;
  }
  function opts(v, a) { return a.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(v) === String(o[0]) ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join(""); }
  function apps() {
    return '<div class="find"><input id="q" type="search" placeholder="Company, role or city" aria-label="Search applications" value="' + esc(F.q) + '"><div class="sel">' +
      '<label>Result<select data-f="out">' + opts(F.out, [["", "All"], ["Interview", "Interview"], ["Test", "Test"], ["Offer", "Offer"], ["Acknowledged", "Acknowledged"], ["Rejected", "Rejected"], ["No reply yet", "No reply yet"]]) + "</select></label>" +
      '<label>Source<select data-f="ch">' + opts(F.ch, [["", "All"]].concat(D.channels.map(function (c, i) { return [i, c]; }))) + "</select></label>" +
      '<label>Track<select data-f="tr">' + opts(F.tr, [["", "Both"], ["0", "SDE-2"], ["1", "SDE-1"]]) + '</select></label></div></div><p class="count" id="count" role="status"></p><ul class="apps" id="list"></ul><button type="button" class="btn more" id="more">Show 50 more</button>';
  }
  function dur(r) { if (!r.started || !r.ended) return ""; var m = Math.round((new Date(r.ended.replace(" ", "T")) - new Date(r.started.replace(" ", "T"))) / 60000); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min"; }
  function res(r) { return r.result === "OK" ? "Finished" : r.result ? "Had a problem" : "Not closed"; }
  function bots() {
    var ap = function (r) { return r.applied == null ? "" : r.applied ? n(r.applied) + " applied" : ""; };
    return "<h2>Running when sent</h2>" + '<div class="panel">' + (D.live.length ? '<ul class="rows">' + D.live.map(function (r) { return row(r.bot, "started " + when(r.started), "Running"); }).join("") + "</ul>" : "No bot was running.") + "</div>" +
      '<h2>Last run of each bot</h2><div class="panel"><ul class="rows">' + D.last.slice().sort(function (a, b) { return a.started < b.started ? 1 : -1; }).map(function (r) { return row(r.bot, when(r.started) + (dur(r) ? ", took " + dur(r) : ""), res(r)); }).join("") + "</ul></div>" +
      '<h2>Recent runs</h2><div class="panel"><ul class="rows">' + D.runs.map(function (r) { return row(r.bot, when(r.started) + (dur(r) ? ", took " + dur(r) : ""), ap(r) || res(r), ap(r) && r.result !== "OK" ? res(r) : ""); }).join("") + "</ul></div>";
  }
  var PAGES = { overview: ["Overview", overview], apps: ["Applications", apps], bots: ["Bots", bots] };
  function draw() {
    $("title").textContent = PAGES[tab][0]; $("page").innerHTML = PAGES[tab][1]();
    [].forEach.call(document.querySelectorAll(".tabs button"), function (b) { if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    [].forEach.call(document.querySelectorAll(".bars i"), function (i) { i.style.height = i.dataset.h + "%"; });   // CSP: no inline styles in markup
    if (tab === "apps") list();
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.dataset.tab) { tab = b.dataset.tab; shown = 50; draw(); scrollTo(0, 0); }
    else if (b.dataset.d) { picked = Number(b.dataset.d); [].forEach.call(document.querySelectorAll(".bars button"), function (x) { x.setAttribute("aria-pressed", String(x === b)); }); $("pick").innerHTML = pickText(last30()[picked]); }
    else if (b.id === "more") { shown += 50; list(); }
    else if (b.id === "reload") refresh(true);
  });
  document.addEventListener("input", function (e) { if (e.target.id === "q") { F.q = e.target.value; shown = 50; list(); } else if (e.target.dataset.f) { F[e.target.dataset.f] = e.target.value; shown = 50; list(); } });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && D) refresh(false); });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () { /* works without it */ });
  refresh(false);
})();
