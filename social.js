// Stef's social profiles. Paste a full profile URL to show that icon in the footer; leave "" to hide it.
var SOCIAL = {
  linkedin: "",
  x: "",
  facebook: "",
  instagram: "",
  youtube: ""
};
(function () {
  var box = document.getElementById("social");
  if (!box) return;
  var I = {
    linkedin: ['LinkedIn', '<rect x="2" y="2" width="20" height="20" rx="3" fill="currentColor"/><rect x="6" y="10" width="2.6" height="8" fill="var(--fbg)"/><circle cx="7.3" cy="6.9" r="1.6" fill="var(--fbg)"/><path d="M11 10h2.5v1.2c.5-.8 1.5-1.4 2.8-1.4 2 0 3 1.3 3 3.6V18h-2.6v-4.2c0-1.1-.4-1.8-1.4-1.8s-1.7.7-1.7 1.9V18H11z" fill="var(--fbg)"/>'],
    x: ['X', '<path d="M4 3h4.6l4.1 5.6L17.6 3H20l-6.2 7.1L21 21h-4.6l-4.5-6.1L6.5 21H4l6.8-7.8z" fill="currentColor"/>'],
    facebook: ['Facebook', '<circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M13.2 21v-6.8h2.3l.4-2.7h-2.7V9.8c0-.8.3-1.3 1.4-1.3H16V6.1c-.3 0-1.1-.1-2-.1-2 0-3.4 1.2-3.4 3.5v2H8.3v2.7h2.3V21z" fill="var(--fbg)"/>'],
    instagram: ['Instagram', '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.3" cy="6.7" r="1.2" fill="currentColor"/>'],
    youtube: ['YouTube', '<rect x="2" y="5" width="20" height="14" rx="4" fill="currentColor"/><path d="M10 9l5 3-5 3z" fill="var(--fbg)"/>']
  };
  Object.keys(I).forEach(function (k) {
    if (!SOCIAL[k]) return;
    var a = document.createElement("a");
    a.href = SOCIAL[k]; a.target = "_blank"; a.rel = "noopener me";
    a.setAttribute("aria-label", "Stef on " + I[k][0]);
    a.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">' + I[k][1] + "</svg>";
    box.appendChild(a);
  });
  if (!box.children.length) box.hidden = true;
})();
