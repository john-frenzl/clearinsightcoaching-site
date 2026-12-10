// Calendly booking (free discovery + paid coaching) and message form for /schedule.
(function () {
  "use strict";
  // Calendly event links. Swap these for Stef's account when moving over.
  var CALENDLY = {
    discovery: "https://calendly.com/john-johnfrenzl/30min",
    coaching: ""
  };
  // Payment links: a Stripe Payment Link and Stef's Venmo username (without the @).
  var PAY = {
    stripe: "https://buy.stripe.com/test_14A6oG4abe02bts6GHcfK00",
    venmo: "StefFrenzl"
  };
  document.querySelectorAll("[data-pay]").forEach(function (a) {
    var k = a.dataset.pay, v = PAY[k];
    if (!v) { a.hidden = true; return; }
    a.href = k === "venmo" ? "https://venmo.com/u/" + encodeURIComponent(v) : v;
  });
  var payBox = document.getElementById("pay-box");
  if (payBox && !PAY.stripe && !PAY.venmo) payBox.hidden = true;
  var STYLE = "hide_gdpr_banner=1&primary_color=eda241&text_color=111010";
  var box = document.getElementById("cal-embed");
  var tabs = document.querySelectorAll(".cal-choice");
  var scriptLoading = null;

  function loadWidget() {
    if (window.Calendly) return Promise.resolve();
    if (scriptLoading) return scriptLoading;
    scriptLoading = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "https://assets.calendly.com/assets/external/widget.js";
      s.async = true; s.onload = resolve; s.onerror = reject;
      document.head.appendChild(s);
    });
    return scriptLoading;
  }

  function show(kind) {
    tabs.forEach(function (t) { t.setAttribute("aria-selected", String(t.dataset.cal === kind)); });
    var url = CALENDLY[kind];
    box.innerHTML = "";
    if (!url) {
      box.innerHTML = '<p class="cal-empty">Online booking for this session opens soon. Leave Stef a message and you’ll hear back to set a time.</p>';
      return;
    }
    var full = url + (url.indexOf("?") > -1 ? "&" : "?") + STYLE;
    loadWidget().then(function () {
      window.Calendly.initInlineWidget({ url: full, parentElement: box });
    }).catch(function () {
      box.innerHTML = '<p class="cal-empty">The calendar couldn’t load. <a href="' + url + '" target="_blank" rel="noopener">Open it in a new tab</a>.</p>';
    });
  }

  tabs.forEach(function (t) { t.addEventListener("click", function () { show(t.dataset.cal); }); });
  show(location.hash === "#coaching" ? "coaching" : "discovery");

  // Send booked events to Google Analytics if present.
  window.addEventListener("message", function (e) {
    if (e.origin !== "https://calendly.com" || !e.data || !e.data.event) return;
    if (e.data.event === "calendly.event_scheduled" && window.gtag) window.gtag("event", "stef_booking", { type: (document.querySelector('.cal-choice[aria-selected="true"]') || {}).dataset ? document.querySelector('.cal-choice[aria-selected="true"]').dataset.cal : "" });
  });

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
