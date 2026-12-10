// Booking calendar + message form for /schedule.
(function () {
  "use strict";
  var root = document.getElementById("booker");
  var viewerTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  var monthEl = root.querySelector(".m");
  var grid = root.querySelector(".cal-grid");
  var slotsBox = root.querySelector(".slots");
  var slotList = root.querySelector(".slot-list");
  var form = root.querySelector(".book-form");
  var status = root.querySelector(".status");
  var note = root.querySelector(".note");
  var prev = root.querySelector('[data-step="-1"]');
  var next = root.querySelector('[data-step="1"]');
  var today = new Date();
  var view = { y: today.getFullYear(), m: today.getMonth() }; // month shown, viewer's local calendar
  var byDay = {}; // "YYYY-MM-DD" (viewer local) -> [Date]
  var selectedDay = null, selectedSlot = null, enabled = true, cache = {};

  root.querySelector(".tz-name").textContent = viewerTz.replace(/_/g, " ");

  function key(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function monthKey(y, m) { return y + "-" + pad(m + 1); }

  function load(y, m) {
    var k = monthKey(y, m);
    if (cache[k]) return Promise.resolve(cache[k]);
    return fetch("/api/stef/availability?month=" + k, { headers: { accept: "application/json" } })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { cache[k] = d; return d; });
  }

  function render() {
    monthEl.textContent = new Date(view.y, view.m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
    prev.disabled = view.y === today.getFullYear() && view.m === today.getMonth();
    var maxAhead = new Date(today.getFullYear(), today.getMonth() + 2, 1);
    next.disabled = new Date(view.y, view.m + 1, 1) >= maxAhead;
    grid.innerHTML = "";
    ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].forEach(function (d) {
      var el = document.createElement("div"); el.className = "dow"; el.textContent = d; grid.appendChild(el);
    });
    var first = new Date(view.y, view.m, 1);
    var days = new Date(view.y, view.m + 1, 0).getDate();
    for (var i = 0; i < first.getDay(); i++) { var e = document.createElement("span"); e.className = "cal-day other"; grid.appendChild(e); }
    for (var d = 1; d <= days; d++) {
      var date = new Date(view.y, view.m, d), k = key(date);
      var b = document.createElement("button");
      b.type = "button"; b.className = "cal-day"; b.textContent = d;
      if (byDay[k] && byDay[k].length) {
        b.className += " avail"; b.dataset.day = k;
        b.setAttribute("aria-label", date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }) + ", times available");
        if (k === selectedDay) b.className += " sel";
      } else { b.disabled = true; }
      grid.appendChild(b);
    }
  }

  function refresh() {
    status.textContent = ""; status.className = "status";
    render();
    load(view.y, view.m).then(function (data) {
      enabled = data.enabled;
      if (!enabled) {
        note.hidden = false;
        note.textContent = "Online booking opens soon. In the meantime, leave Stef a message to find a time.";
        return;
      }
      (data.slots || []).forEach(function (iso) {
        var t = new Date(iso), k = key(t);
        byDay[k] = byDay[k] || [];
        if (!byDay[k].some(function (x) { return +x === +t; })) byDay[k].push(t);
      });
      Object.keys(byDay).forEach(function (k) { byDay[k].sort(function (a, b) { return a - b; }); });
      render();
      var any = Object.keys(byDay).some(function (k) { return k.indexOf(monthKey(view.y, view.m)) === 0; });
      note.hidden = any;
      note.textContent = any ? "" : "No open times this month. Try the next month, or leave a message.";
    }).catch(function () {
      note.hidden = false;
      note.textContent = "The calendar couldn’t load right now. Please leave a message instead.";
    });
  }

  grid.addEventListener("click", function (e) {
    var b = e.target.closest(".cal-day.avail");
    if (!b) return;
    selectedDay = b.dataset.day; selectedSlot = null; form.hidden = true;
    render();
    var day = byDay[selectedDay];
    slotsBox.hidden = false;
    slotsBox.querySelector("h4").textContent = day[0].toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    slotList.innerHTML = "";
    day.forEach(function (t) {
      var s = document.createElement("button");
      s.type = "button"; s.className = "slot"; s.dataset.t = t.toISOString();
      s.textContent = t.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
      slotList.appendChild(s);
    });
  });

  slotList.addEventListener("click", function (e) {
    var s = e.target.closest(".slot");
    if (!s) return;
    slotList.querySelectorAll(".slot").forEach(function (x) { x.classList.toggle("sel", x === s); });
    selectedSlot = s.dataset.t;
    var t = new Date(selectedSlot);
    form.querySelector(".chosen").textContent = t.toLocaleString(undefined, { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
    form.hidden = false;
    form.querySelector('[name="name"]').focus();
  });

  [prev, next].forEach(function (btn) {
    btn.addEventListener("click", function () {
      var m = view.m + Number(btn.dataset.step);
      view = { y: view.y + Math.floor(m / 12), m: ((m % 12) + 12) % 12 };
      slotsBox.hidden = true; form.hidden = true; selectedDay = null;
      refresh();
    });
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (!selectedSlot) return;
    var btn = form.querySelector('button[type="submit"]');
    var fd = new FormData(form), body = { start: selectedSlot };
    fd.forEach(function (v, k) { body[k] = v; });
    btn.disabled = true; btn.textContent = "Booking…";
    status.className = "status"; status.textContent = "";
    fetch("/api/stef/book", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        if (res.ok) {
          form.hidden = true; slotsBox.hidden = true;
          status.className = "status ok";
          status.textContent = "You’re booked! Check your email for the calendar invite.";
          cache = {}; byDay = {}; selectedDay = null; refresh();
          status.className = "status ok";
          status.textContent = "You’re booked! Check your email for the calendar invite.";
        } else {
          status.className = "status err";
          status.textContent = res.d.error || "Booking failed. Please try again.";
          if (res.d && /taken/.test(res.d.error || "")) { cache = {}; byDay = {}; refresh(); }
        }
      })
      .catch(function () { status.className = "status err"; status.textContent = "Booking failed. Please check your connection and try again."; })
      .then(function () { btn.disabled = false; btn.textContent = "Book my session"; });
  });

  refresh();

  // ---- Leave a message ----
  var mf = document.getElementById("msg-form");
  var ms = mf.querySelector(".form-status");
  mf.addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = mf.querySelector('button[type="submit"]');
    var body = {};
    new FormData(mf).forEach(function (v, k) { body[k] = v; });
    btn.disabled = true; ms.textContent = "Sending…";
    fetch("/api/stef/message", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (res) {
        if (res.ok) return true;
        if (res.d && res.d.fallback) return fallback(body);
        throw new Error(res.d && res.d.error);
      })
      .then(function () { mf.reset(); ms.textContent = "Thanks! Your message is on its way."; })
      .catch(function (err) { ms.textContent = (err && err.message) || "Sending failed. Please try again."; })
      .then(function () { btn.disabled = false; });
  });

  // Until the site's email sender is set up, messages go through the site's existing contact form service.
  function fallback(b) {
    if (b.company) return Promise.resolve(true);
    var fd = new FormData();
    fd.append("access_key", "6fd300e1-7223-4063-946d-e10abb1a46a5");
    fd.append("subject", "ClearInsight site: message for Stef from " + (b.first + " " + b.last).trim());
    fd.append("from_name", "ClearInsight website");
    fd.append("name", (b.first + " " + b.last).trim());
    fd.append("email", b.email);
    fd.append("phone", b.phone || "");
    fd.append("message", b.message);
    return fetch("https://api.web3forms.com/submit", { method: "POST", body: fd })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (!d.success) throw new Error("Sending failed. Please try again."); return true; });
  }
})();
