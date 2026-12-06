<P align="center">
<img width="3780" height="1890" alt="ESCAPE YOUR FATE" src="https://github.com/user-attachments/assets/9aaa356e-a8a3-4cf1-9fa4-55eae4338c55" />
</p>

Welcome to **PEN-TEST**, a youth-driven cybersecurity community where teenagers explore, learn, and innovate in the world of application security.

## What We Do

PEN-TEST is a hackclub dedicated to developing practical cybersecurity projects. Members collaborate on real-world problems, from vulnerability assessments to security tool development, while building expertise in ethical hacking and defensive security practices.

## Why Join?

- **Build Real Skills** - Work on hands-on cybersecurity projects that matter
- **Learn from Peers** - Collaborate with like-minded teenagers passionate about security
- **Get Recognized** - Earn badges, certificates, and rewards for completed projects
- **Make an Impact** - Contribute to securing applications and systems

## Project Categories

We focus on various areas including:
- Web application security 
- penetration testing Tools
- Cryptography Tools
- OSINT Tools
- Infosec Tools
- Forensic Tools
- Security automation tools

## Getting Started

Interested in joining? We meet regularly to brainstorm ideas, share knowledge, and work on our next big project. Whether you're a beginner or experienced, there's a place for you in PEN-TEST.

**Let's secure the future, together.**

## Running locally

Run the demo with:

```sh
python main.py
```


## Logbook (`/journal`) and Community (`/community`)

- **Logbook** is your personal journal: you write entries and see only your own logs (tied to your browser with a signed session cookie).
- **Community** is where everyone's projects show up. Browse, filter by category, and flag the ones you like.

Builders post a **log**: project, category, hours spent, a write-up and up to 3 screenshots. Logs earn flags (10 per hour), can be flagged by others, filtered by category, and feed a "top builders" board.

### What makes it different: the OPSEC Scanner

Every post is scanned *before* it is published, and a live terminal shows what it finds:

- **Image sanitizer**: uploads are decoded and re-encoded from raw pixels, so EXIF / GPS / camera / timestamp / text-chunk metadata never reaches the feed.
- **Secret sniffer**: tokens, API keys, JWTs, private keys, credentials, emails and public IPs are redacted in the text (lab/private IPs are allowed).
- **OPSEC grade** (S/A/B/C) on every log, and +5 bonus flags for a perfectly clean post.
- **Hardening**: strict CSP, CSRF tokens on writes, nosniff / frame-deny, upload size and type limits, rate limiting, `textContent`-only rendering.
- **Terminal**: type `help` (commands: `scan`, `decode`, `rot13`, `headers`, `flag`...). There's a hidden flag in the feed for sharp-eyed builders.

Install and run: `pip install -r requirements.txt && python main.py`, then open `/journal`. Posts are stored in `data/journal.json` and uploads in `static/uploads/` (both created automatically).

## Making it feel alive (Hack Club YSWS style)

- **Ship logs**: tick "THIS IS A SHIP" for x1.5 flags, a stamped `SHIPPED` card and a Hours / Flags / Flags-per-hour summary, like Flavortown ships.
- **Builder card**: ranks (NEWBIE → SCRIPT KIDDIE → HACKER → RED TEAMER → ESCAPER) with a progress bar, a daily streak, and 6 unlockable badges (stored in your browser).
- **Confetti** on publish, ships, rank-ups, badges and flag claims, plus tilted stickers, toasts and a scrolling red band.
- **Code rain** behind the hero sections, glitch headings, scroll reveals and count-up numbers.
- **Easter egg**: try the Konami code on any page (↑ ↑ ↓ ↓ ← → ← → B A).

Shared effects live in `static/js/fx.js` and `static/styles/fx.css` and respect `prefers-reduced-motion`.
