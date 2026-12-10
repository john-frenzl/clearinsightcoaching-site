// Message form and Venmo payment link for /schedule.
(function () {
  "use strict";
  // Stef's Venmo username (without the @).
  var PAY = {
    venmo: "StefFrenzl"
  };
  document.querySelectorAll("[data-pay]").forEach(function (a) {
    var k = a.dataset.pay, v = PAY[k];
    if (!v) { a.hidden = true; return; }
    a.href = k === "venmo" ? "https://venmo.com/u/" + encodeURIComponent(v) : v;
  });
  var payBox = document.getElementById("pay-box");
  if (payBox && !PAY.venmo) payBox.hidden = true;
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
    fd.append("access_key", "c7eba6a5-a775-40bb-80af-156976fa7f9e");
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
