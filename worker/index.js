// Worker for clearinsightcoaching.com. Static files are served from the repo;
// only /api/* requests reach this code (see run_worker_first in wrangler.jsonc).
import { DurableObject } from "cloudflare:workers";
import { STEF } from "./stef-config.js";

const DAY = 86400000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Google Search Console verification file: serve it as-is (the asset server would 307 it to the extensionless URL).
    if (/^\/google[0-9a-f]+\.html$/.test(url.pathname)) {
      const file = await env.ASSETS.fetch(new Request(new URL(url.pathname.replace(/\.html$/, ""), url), request));
      return new Response(file.body, { status: file.status, headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (url.pathname.startsWith("/api/stef/")) {
      try {
        return await stefApi(request, env, url);
      } catch (err) {
        console.error("stef api error", err && err.stack || err);
        return json({ error: "Something went wrong. Please try again." }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
};

// ---------------------------------------------------------------- API

async function stefApi(request, env, url) {
  const route = url.pathname.replace("/api/stef/", "");
  const live = STEF.enabled && !!env.RESEND_API_KEY;

  if (route === "availability" && request.method === "GET") {
    const base = {
      enabled: live,
      timeZone: STEF.timeZone,
      durationMin: STEF.durationMin,
    };
    if (!live) return json({ ...base, slots: [] });
    const m = /^(\d{4})-(\d{2})$/.exec(url.searchParams.get("month") || "");
    const now = Date.now();
    let from, to;
    if (m) {
      from = Date.UTC(+m[1], +m[2] - 1, 1) - DAY; // pad a day either side for time-zone edges
      to = Date.UTC(+m[1], +m[2], 1) + DAY;
    } else {
      from = now;
      to = now + STEF.maxDaysAhead * DAY;
    }
    const slots = await openSlots(env, Math.max(from, now), to);
    return json({ ...base, slots: slots.map((t) => new Date(t).toISOString()) }, 200, { "cache-control": "no-store" });
  }

  if (route === "book" && request.method === "POST") {
    if (!live) return json({ error: "Online booking isn’t open yet. Please leave Stef a message instead." }, 503);
    const body = await readJson(request);
    if (body.company) return json({ ok: true }); // honeypot
    const name = clean(body.name, 120);
    const email = clean(body.email, 200);
    const phone = clean(body.phone, 40);
    const note = clean(body.note, 2000, true);
    const start = Date.parse(body.start || "");
    if (!name || !validEmail(email) || !Number.isFinite(start)) {
      return json({ error: "Please add your name, a valid email and pick a time." }, 400);
    }
    const end = start + STEF.durationMin * 60000;
    const open = await openSlots(env, start - 60000, start + 60000);
    if (!open.includes(start)) return json({ error: "Sorry, that time was just taken. Please pick another." }, 409);

    const store = env.STEF_BOOKINGS.get(env.STEF_BOOKINGS.idFromName("stef"));
    const uid = crypto.randomUUID() + "@clearinsightcoaching.com";
    const held = await store.reserve({ start, end, blockEnd: end + STEF.bufferMin * 60000, name, email, uid });
    if (!held) return json({ error: "Sorry, that time was just taken. Please pick another." }, 409);

    try {
      await sendBookingEmails(env, { start, end, name, email, phone, note, uid });
    } catch (err) {
      await store.release(start);
      console.error("booking email failed", err && err.message);
      return json({ error: "We couldn’t send the confirmation, so the time wasn’t booked. Please try again or leave a message." }, 502);
    }
    return json({ ok: true, start: new Date(start).toISOString(), end: new Date(end).toISOString() });
  }

  if (route === "message" && request.method === "POST") {
    if (!env.RESEND_API_KEY) return json({ error: "not configured", fallback: true }, 503);
    const body = await readJson(request);
    if (body.company) return json({ ok: true });
    const first = clean(body.first, 80), last = clean(body.last, 80);
    const email = clean(body.email, 200), phone = clean(body.phone, 40);
    const message = clean(body.message, 4000, true);
    if (!first || !validEmail(email) || !message) return json({ error: "Please add your name, a valid email and a message." }, 400);
    const who = `${first} ${last}`.trim();
    await resend(env, {
      from: STEF.from,
      to: [STEF.email],
      reply_to: email,
      subject: `New message from ${who} (ClearInsight site)`,
      html: `<p><b>${esc(who)}</b> left a message on the ClearInsight site.</p>
<p>Email: <a href="mailto:${esc(email)}">${esc(email)}</a><br>Phone: ${esc(phone || "—")}</p>
<p style="white-space:pre-wrap">${esc(message)}</p><p style="color:#777">Reply to this email to answer ${esc(first)} directly.</p>`,
      text: `${who} left a message on the ClearInsight site.\nEmail: ${email}\nPhone: ${phone || "-"}\n\n${message}`,
    });
    return json({ ok: true });
  }

  return json({ error: "Not found" }, 404);
}

// ---------------------------------------------------------------- availability

async function openSlots(env, from, to) {
  const now = Date.now();
  const earliest = now + STEF.minNoticeHours * 3600000;
  const latest = now + STEF.maxDaysAhead * DAY;
  from = Math.max(from, earliest);
  to = Math.min(to, latest);
  if (to <= from) return [];

  const candidates = [];
  const step = (STEF.durationMin + STEF.bufferMin) * 60000;
  // Walk calendar days in Stef's time zone.
  let [y, mo, d] = localDate(from - DAY, STEF.timeZone);
  for (let i = 0; i < 400; i++) {
    const dayUtc = Date.UTC(y, mo - 1, d);
    if (dayUtc > to + DAY) break;
    const dow = new Date(dayUtc).getUTCDay();
    for (const [a, b] of STEF.hours[dow] || []) {
      const [ah, am] = a.split(":").map(Number), [bh, bm] = b.split(":").map(Number);
      const winStart = zonedToUtc(y, mo, d, ah, am, STEF.timeZone);
      const winEnd = zonedToUtc(y, mo, d, bh, bm, STEF.timeZone);
      for (let t = winStart; t + STEF.durationMin * 60000 <= winEnd; t += step) {
        if (t >= from && t <= to) candidates.push(t);
      }
    }
    const next = new Date(dayUtc + DAY);
    y = next.getUTCFullYear(); mo = next.getUTCMonth() + 1; d = next.getUTCDate();
  }
  if (!candidates.length) return [];

  const store = env.STEF_BOOKINGS.get(env.STEF_BOOKINGS.idFromName("stef"));
  const busy = await store.busy(from - DAY, to + DAY);
  if (env.STEF_BUSY_ICS_URL) busy.push(...(await calendarBusy(env.STEF_BUSY_ICS_URL, from - DAY, to + DAY)));
  const buffer = STEF.bufferMin * 60000;
  return candidates.filter((t) => {
    const e = t + STEF.durationMin * 60000;
    return !busy.some(([bs, be]) => t < be + buffer && e + buffer > bs);
  });
}

// Optional: Stef's private calendar feed (Google Calendar "secret address in iCal format"),
// set as the STEF_BUSY_ICS_URL secret, so busy times there are not offered.
async function calendarBusy(feedUrl, from, to) {
  try {
    const res = await fetch(feedUrl, { cf: { cacheTtl: 120 } });
    if (!res.ok) return [];
    const text = (await res.text()).replace(/\r?\n[ \t]/g, "");
    const out = [];
    for (const block of text.split("BEGIN:VEVENT").slice(1)) {
      const ev = block.split("END:VEVENT")[0];
      if (/^TRANSP:TRANSPARENT/m.test(ev) || /^STATUS:CANCELLED/m.test(ev)) continue;
      const s = icsTime(ev, "DTSTART"), e = icsTime(ev, "DTEND") ?? (s != null ? s + 3600000 : null);
      if (s == null) continue;
      const rrule = /^RRULE:(.*)$/m.exec(ev);
      if (!rrule) { if (e > from && s < to) out.push([s, e]); continue; }
      // Expand simple weekly/daily repeats.
      const r = Object.fromEntries(rrule[1].split(";").map((p) => p.split("=")));
      const inc = r.FREQ === "DAILY" ? DAY : r.FREQ === "WEEKLY" ? 7 * DAY : 0;
      if (!inc) continue;
      const iv = (+r.INTERVAL || 1) * inc;
      const until = r.UNTIL ? parseIcsDate(r.UNTIL) : Infinity;
      let count = +r.COUNT || Infinity;
      const days = r.FREQ === "WEEKLY" && r.BYDAY ? r.BYDAY.split(",").map((x) => ["SU","MO","TU","WE","TH","FR","SA"].indexOf(x.slice(-2))) : null;
      const dur = e - s;
      for (let base = s; base <= Math.min(until, to) && count > 0; base += iv) {
        const offsets = days ? days.map((wd) => ((wd - new Date(base).getUTCDay() + 7) % 7) * DAY) : [0];
        for (const off of offsets) {
          const os = base + off;
          if (os < s || os > until) continue;
          count--;
          if (os + dur > from && os < to) out.push([os, os + dur]);
        }
      }
    }
    return out;
  } catch (err) {
    console.error("busy feed failed", err && err.message);
    return [];
  }
}

function icsTime(ev, key) {
  const m = new RegExp(`^${key}(;[^:]*)?:(.*)$`, "m").exec(ev);
  if (!m) return null;
  const params = m[1] || "", val = m[2].trim();
  const tz = /TZID=([^;:]+)/.exec(params);
  return parseIcsDate(val, tz ? tz[1] : null);
}

function parseIcsDate(val, tzid) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/.exec(val);
  if (!m) return null;
  const [y, mo, d, h = "0", mi = "0", , z] = m.slice(1);
  if (z) return Date.UTC(+y, +mo - 1, +d, +h, +mi);
  try { return zonedToUtc(+y, +mo, +d, +h, +mi, tzid || STEF.timeZone); }
  catch { return zonedToUtc(+y, +mo, +d, +h, +mi, STEF.timeZone); }
}

// ---------------------------------------------------------------- time zones

function partsIn(ms, tz) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return [+p.year, +p.month, +p.day, +p.hour, +p.minute, +p.second];
}
function localDate(ms, tz) { return partsIn(ms, tz).slice(0, 3); }
function offsetMs(ms, tz) {
  const [y, mo, d, h, mi, s] = partsIn(ms, tz);
  return Date.UTC(y, mo - 1, d, h, mi, s) - Math.floor(ms / 1000) * 1000;
}
function zonedToUtc(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - offsetMs(guess, tz);
  const off2 = offsetMs(t, tz);
  if (guess - off2 !== t) t = guess - off2;
  return t;
}
function fmtIn(ms, tz, opts) {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, ...opts }).format(new Date(ms));
}

// ---------------------------------------------------------------- email + invites

async function sendBookingEmails(env, b) {
  const when = (tz) =>
    `${fmtIn(b.start, tz, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}, ` +
    `${fmtIn(b.start, tz, { hour: "numeric", minute: "2-digit" })}–${fmtIn(b.end, tz, { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}`;
  const ics = buildIcs(b);
  const attachment = [{ filename: "invite.ics", content: b64(ics), content_type: "text/calendar; method=REQUEST; charset=UTF-8" }];
  const link = STEF.meetingUrl ? `<p>Join: <a href="${esc(STEF.meetingUrl)}">${esc(STEF.meetingUrl)}</a></p>` : "";

  await resend(env, {
    from: STEF.from,
    to: [STEF.email],
    reply_to: b.email,
    subject: `New discovery session: ${b.name}, ${fmtIn(b.start, STEF.timeZone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`,
    html: `<p><b>${esc(b.name)}</b> booked a ${STEF.durationMin}-minute discovery session.</p>
<p><b>When:</b> ${esc(when(STEF.timeZone))}<br><b>Email:</b> <a href="mailto:${esc(b.email)}">${esc(b.email)}</a><br><b>Phone:</b> ${esc(b.phone || "—")}</p>
${b.note ? `<p><b>Note:</b></p><p style="white-space:pre-wrap">${esc(b.note)}</p>` : ""}${link}
<p style="color:#777">The calendar invite is attached. Reply to this email to reach ${esc(b.name)}.</p>`,
    text: `${b.name} booked a discovery session.\nWhen: ${when(STEF.timeZone)}\nEmail: ${b.email}\nPhone: ${b.phone || "-"}\n${b.note ? "\nNote:\n" + b.note + "\n" : ""}`,
    attachments: attachment,
  });

  await resend(env, {
    from: STEF.from,
    to: [b.email],
    reply_to: STEF.email,
    subject: `You’re booked: ${STEF.sessionTitle}`,
    html: `<p>Hi ${esc(b.name.split(" ")[0])},</p>
<p>Thanks for booking a free discovery session with Stef Frenzl. Here are the details:</p>
<p><b>${esc(when(STEF.timeZone))}</b><br>(${esc(STEF.durationMin + " minutes")})</p>${link}
<p>A calendar invite is attached. If you need to change the time, just reply to this email.</p>
<p>— Stef<br>ClearInsight · Coaching &amp; consulting for changemakers</p>`,
    text: `Hi ${b.name.split(" ")[0]},\n\nThanks for booking a free discovery session with Stef Frenzl.\nWhen: ${when(STEF.timeZone)}\n${STEF.meetingUrl ? "Join: " + STEF.meetingUrl + "\n" : ""}\nA calendar invite is attached. If you need to change the time, just reply to this email.\n\n— Stef`,
    attachments: attachment,
  });
}

function buildIcs(b) {
  const z = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const t = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const desc = [
    `Discovery session between ${b.name} and ${STEF.name}.`,
    STEF.meetingUrl ? `Join: ${STEF.meetingUrl}` : "",
    b.phone ? `Phone: ${b.phone}` : "",
    b.note ? `Note: ${b.note}` : "",
  ].filter(Boolean).join("\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//ClearInsight//Booking//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${b.uid}`,
    `DTSTAMP:${z(Date.now())}`,
    `DTSTART:${z(b.start)}`,
    `DTEND:${z(b.end)}`,
    `SUMMARY:${t(STEF.sessionTitle)}`,
    `DESCRIPTION:${t(desc)}`,
    `LOCATION:${t(STEF.meetingUrl || "Stef will send call details")}`,
    `ORGANIZER;CN=${t(STEF.name)}:mailto:${STEF.email}`,
    `ATTENDEE;CN=${t(STEF.name)};ROLE=CHAIR;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${STEF.email}`,
    `ATTENDEE;CN=${t(b.name)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${b.email}`,
    "STATUS:CONFIRMED",
    "SEQUENCE:0",
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Reminder",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = "", len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; len = 0; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

async function resend(env, payload) {
  const res = await fetch(env.RESEND_ENDPOINT || "https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
  return res.json();
}

// ---------------------------------------------------------------- helpers

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
}
async function readJson(request) {
  const type = request.headers.get("content-type") || "";
  if (type.includes("application/json")) return (await request.json().catch(() => ({}))) || {};
  const fd = await request.formData().catch(() => null);
  return fd ? Object.fromEntries(fd) : {};
}
function clean(v, max, multiline = false) {
  if (typeof v !== "string") return "";
  let s = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  if (!multiline) s = s.replace(/\s+/g, " ");
  return s.slice(0, max);
}
function validEmail(e) { return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e); }
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function b64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

// ---------------------------------------------------------------- storage

// One instance holds every booking, so reserving a time is atomic.
export class StefBookings extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS bookings (
      start INTEGER PRIMARY KEY, end_at INTEGER NOT NULL, block_end INTEGER NOT NULL,
      name TEXT, email TEXT, uid TEXT, created INTEGER)`);
  }
  busy(from, to) {
    return this.sql.exec("SELECT start, end_at FROM bookings WHERE block_end > ? AND start < ?", from, to)
      .toArray().map((r) => [r.start, r.end_at]);
  }
  reserve(b) {
    const clash = this.sql.exec("SELECT COUNT(*) AS n FROM bookings WHERE start < ? AND block_end > ?", b.blockEnd, b.start).one().n;
    if (clash) return false;
    this.sql.exec("INSERT INTO bookings (start, end_at, block_end, name, email, uid, created) VALUES (?, ?, ?, ?, ?, ?, ?)",
      b.start, b.end, b.blockEnd, b.name, b.email, b.uid, Date.now());
    return true;
  }
  release(start) {
    this.sql.exec("DELETE FROM bookings WHERE start = ?", start);
    return true;
  }
}
