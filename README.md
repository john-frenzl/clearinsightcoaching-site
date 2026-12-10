# clearinsightcoaching.com

Stef Frenzl's ClearInsight coaching site. Static HTML at the repo root, served by the Cloudflare Worker `clearinsightcoaching-site`, which deploys automatically on every push to `main` (goes live in about a minute).

- Pages: `index.html`, `about.html`, `coaching.html`, `consulting.html`, `who-i-work-with.html`, `testimonials.html`, `schedule.html` (flat files; `/about` serves `about.html`). Images in `img/`, styles in `stef.css`.
- Booking: Calendly embed (`calendly.js`). The message form posts to `/api/stef/message` (`worker/index.js`) and falls back to Web3Forms until Resend is set up.
- `worker/stef-config.js` holds the in-house booking calendar settings (off; Calendly is used instead).

Moved from johnfrenzl.com/stef/ in December 2026.
