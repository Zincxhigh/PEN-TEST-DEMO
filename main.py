import io
import ipaddress
import json
import os
import re
import secrets
import threading
import time
import warnings
from datetime import datetime, timedelta, timezone

from flask import Flask, abort, jsonify, render_template, request, send_from_directory, session
from PIL import Image, ImageOps, UnidentifiedImageError

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
BUNDLED_UPLOAD_DIR = os.path.join(BASE_DIR, "static", "uploads")  # read-only seed images

# Serverless hosts (Vercel / Lambda) have a read-only filesystem except /tmp.
# Writing to the project folder at import time is what caused FUNCTION_INVOCATION_FAILED.
SERVERLESS = bool(os.environ.get("VERCEL") or os.environ.get("AWS_LAMBDA_FUNCTION_NAME"))
if SERVERLESS:
    WRITE_ROOT = os.path.join("/tmp", "pen-test")
    UPLOAD_DIR = os.path.join(WRITE_ROOT, "uploads")
    DATA_DIR = os.path.join(WRITE_ROOT, "data")
else:
    UPLOAD_DIR = BUNDLED_UPLOAD_DIR
    DATA_DIR = os.path.join(BASE_DIR, "data")
DATA_FILE = os.path.join(DATA_DIR, "journal.json")
BUNDLED_DATA_FILE = os.path.join(BASE_DIR, "data", "journal.json")

app = Flask(__name__, template_folder=BASE_DIR)
if SERVERLESS:
    # Behind Vercel's proxy: use the real client IP (rate limiting) and scheme.
    from werkzeug.middleware.proxy_fix import ProxyFix
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)


def _load_secret_key():
    """Env var wins; otherwise keep a key on disk so sessions (and 'my logs') survive restarts.

    Never raises: if the disk is not writable we fall back to an in-memory key.
    Set SECRET_KEY in the environment on Vercel so sessions survive cold starts.
    """
    env = os.environ.get("SECRET_KEY")
    if env:
        return env
    path = os.path.join(DATA_DIR, "secret.key")
    try:
        with open(path, "r", encoding="utf-8") as fh:
            key = fh.read().strip()
            if key:
                return key
    except OSError:
        pass
    key = secrets.token_hex(32)
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(key)
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
    except OSError:
        pass
    return key


app.secret_key = _load_secret_key()
app.permanent_session_lifetime = timedelta(days=365)
app.config["MAX_CONTENT_LENGTH"] = 20 * 1024 * 1024  # whole request
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"

# Treat decompression bombs as errors, not warnings.
Image.MAX_IMAGE_PIXELS = 40_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)

for _d in (UPLOAD_DIR, DATA_DIR):
    try:
        os.makedirs(_d, exist_ok=True)
    except OSError:
        pass  # never crash at import time because of the filesystem

# --------------------------------------------------------------------------
# Journal limits
# --------------------------------------------------------------------------
CATEGORIES = ["WEB", "PENTEST", "CRYPTO", "OSINT", "FORENSICS", "AUTOMATION"]
HANDLE_RE = re.compile(r"^[A-Za-z0-9_-]{2,20}$")
MAX_IMAGES = 3
MAX_IMAGE_BYTES = 6 * 1024 * 1024
FLAGS_PER_HOUR = 10
CLEAN_BONUS = 5
SHIP_MULTIPLIER = 1.5
MAX_ENTRIES = 500
POST_COOLDOWN = 4  # seconds between posts per IP

_lock = threading.Lock()
_last_post = {}

# --------------------------------------------------------------------------
# OPSEC SCANNER  (the thing that makes this YSWS different)
#
# 1. Every uploaded picture is decoded, rotated, and RE-ENCODED from raw
#    pixels, which drops EXIF / GPS / PNG text chunks. We report what we found.
# 2. Journal text is sniffed for leaked secrets (tokens, keys, creds, emails,
#    public IPs) and they are redacted *before* anything is stored.
# 3. Each post gets an OPSEC grade. Clean posts earn bonus flags.
# --------------------------------------------------------------------------
SECRET_PATTERNS = [
    ("PRIVATE KEY", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)")),
    ("GITHUB TOKEN", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}\b")),
    ("AWS KEY", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("SLACK TOKEN", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}\b")),
    ("JWT", re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b")),
    ("CREDENTIAL", re.compile(r"(?i)\b(?:api[_-]?key|secret|token|passwd|password|pwd)\b\s*[:=]\s*\S{4,}")),
    ("EMAIL", re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.-]+\b")),
]
IPV4_RE = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")


def scan_text(text):
    """Return (clean_text, [finding types]). Redacts secrets in place."""
    found = []

    def make_sub(label):
        def sub(match):
            found.append(label)
            return f"[REDACTED:{label}]"
        return sub

    for label, pattern in SECRET_PATTERNS:
        text = pattern.sub(make_sub(label), text)

    def ip_sub(match):
        try:
            ip = ipaddress.ip_address(match.group(0))
        except ValueError:
            return match.group(0)
        if ip.is_global:  # lab / loopback / RFC1918 addresses are fine
            found.append("PUBLIC IP")
            return "[REDACTED:PUBLIC IP]"
        return match.group(0)

    text = IPV4_RE.sub(ip_sub, text)
    return text, found


def sanitize_image(storage):
    """Validate + re-encode an upload. Returns (filename, metadata_findings)."""
    raw = storage.read(MAX_IMAGE_BYTES + 1)
    if not raw or len(raw) > MAX_IMAGE_BYTES:
        raise ValueError("image too large (max 6MB)")
    try:
        img = Image.open(io.BytesIO(raw))
        if img.format not in ("JPEG", "PNG", "GIF", "WEBP"):
            raise ValueError("only JPG, PNG, GIF or WEBP images")
        img.load()
    except (UnidentifiedImageError, Image.DecompressionBombError, Image.DecompressionBombWarning, OSError):
        raise ValueError("that file is not a valid image")

    meta = []
    exif = img.getexif()
    if exif:
        try:
            if exif.get_ifd(0x8825):
                meta.append("GPS COORDINATES")
        except Exception:
            pass
        if exif.get(271) or exif.get(272):
            meta.append("CAMERA / DEVICE MODEL")
        if exif.get(305):
            meta.append("SOFTWARE TAG")
        if exif.get(306) or exif.get(36867):
            meta.append("CAPTURE TIMESTAMP")
        if not meta:
            meta.append("EXIF BLOCK")
    text_chunks = [k for k in img.info if k in ("Comment", "comment", "Author", "Software", "Description", "Title") or str(k).startswith("XML")]
    if text_chunks:
        meta.append("EMBEDDED TEXT CHUNKS")
    if img.info.get("icc_profile"):
        meta.append("ICC PROFILE")

    # Re-encode from pixels only: nothing else survives.
    img = ImageOps.exif_transpose(img)
    img.thumbnail((1600, 1600))
    has_alpha = img.mode in ("RGBA", "LA", "P") and (img.mode != "P" or "transparency" in img.info)
    name = secrets.token_hex(8)
    if has_alpha:
        rgba = img.convert("RGBA")
        clean = Image.frombytes("RGBA", rgba.size, rgba.tobytes())
        filename = f"{name}.png"
        clean.save(os.path.join(UPLOAD_DIR, filename), "PNG", optimize=True)
    else:
        rgb = img.convert("RGB")
        clean = Image.frombytes("RGB", rgb.size, rgb.tobytes())
        filename = f"{name}.jpg"
        clean.save(os.path.join(UPLOAD_DIR, filename), "JPEG", quality=86, optimize=True)
    return filename, meta


def earned_flags(hours, shipped, grade):
    base = hours * FLAGS_PER_HOUR * (SHIP_MULTIPLIER if shipped else 1)
    return int(base + 0.5) + (CLEAN_BONUS if grade == "S" else 0)


def grade_scan(secrets_found, meta_found):
    score = 100
    score -= 20 * len(secrets_found)
    for m in meta_found:
        score -= 30 if m == "GPS COORDINATES" else 5
    score = max(score, 0)
    if score == 100:
        grade = "S"
    elif score >= 80:
        grade = "A"
    elif score >= 60:
        grade = "B"
    else:
        grade = "C"
    return grade, score


# --------------------------------------------------------------------------
# Storage (flat JSON file, plenty for a demo)
# --------------------------------------------------------------------------
def _ago(**kw):
    return (datetime.now(timezone.utc) - timedelta(**kw)).isoformat()


def _seed():
    return [
        {
            "id": 1, "handle": "ghostbyte", "project": "NMAP-LITE", "category": "PENTEST", "hours": 3.5,
            "text": "wrote a port scanner in python from scratch. first version took 4 minutes per host. threaded it and now it's 11 seconds. also found a mysql port wide open on my own lab box... classic.",
            "images": ["seed_scan.png"], "flags": 14, "created": _ago(hours=3), "shipped": True,
            "scan": {"grade": "S", "score": 100, "secrets": [], "meta": []}, "earned": 58,
        },
        {
            "id": 2, "handle": "0xfern", "project": "PCAP ARCHAEOLOGY", "category": "FORENSICS", "hours": 4.25,
            "text": "digging through capture3.pcap for the club CTF. found a weird string in a TCP payload that looks like base64 but i can't tell what it means. anyone want to take a look? hint: it's in the picture too.\n\nUEVOLVRFU1R7TE9HU19ET05UX0xJRX0=",
            "images": ["seed_pcap.png"], "flags": 23, "created": _ago(hours=9),
            "scan": {"grade": "S", "score": 100, "secrets": [], "meta": []}, "earned": 47,
        },
        {
            "id": 3, "handle": "n00bslayer", "project": "DVWA SPEEDRUN", "category": "WEB", "hours": 2,
            "text": "first time doing SQL injection on purpose. admin'-- - and i'm in. then spent an hour learning why parameterized queries stop it. feels illegal but it's my own lab, promise.",
            "images": ["seed_sqli.png"], "flags": 9, "created": _ago(days=1, hours=2),
            "scan": {"grade": "S", "score": 100, "secrets": [], "meta": []}, "earned": 25,
        },
        {
            "id": 4, "handle": "mothlamp", "project": "WHOIS STALKER", "category": "OSINT", "hours": 2.75,
            "text": "built a little recon tool that chains whois + DNS + cert transparency logs. tested it on my club's site. server lives at [REDACTED:PUBLIC IP] (the PEN-TEST scanner caught me pasting the real one, thanks bot).",
            "images": [], "flags": 6, "created": _ago(days=1, hours=11),
            "scan": {"grade": "A", "score": 80, "secrets": ["PUBLIC IP"], "meta": []}, "earned": 27,
        },
        {
            "id": 5, "handle": "cipherpunk_k", "project": "CAESAR BREAKER", "category": "CRYPTO", "hours": 1.5,
            "text": "frequency analysis cracks a caesar cipher in like 8 lines of python. next up: vigenere. wish me luck.",
            "images": ["seed_caesar.png"], "flags": 17, "created": _ago(days=2, hours=4), "shipped": True,
            "scan": {"grade": "S", "score": 100, "secrets": [], "meta": []}, "earned": 28,
        },
    ]


def load_entries():
    if not os.path.exists(DATA_FILE):
        # First run on this instance: start from the bundled file if there is one, else the seed.
        seed = None
        try:
            with open(BUNDLED_DATA_FILE, "r", encoding="utf-8") as fh:
                seed = json.load(fh)
        except (OSError, ValueError):
            pass
        entries = seed if isinstance(seed, list) and seed else _seed()
        try:
            save_entries(entries)
        except OSError:
            return entries  # read-only disk: still show the page
        return entries
    try:
        with open(DATA_FILE, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return []


def save_entries(entries):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = DATA_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(entries, fh, indent=2)
    os.replace(tmp, DATA_FILE)


def compute_stats(entries):
    hours = sum(e["hours"] for e in entries)
    leaks = sum(len(e["scan"]["secrets"]) + len(e["scan"]["meta"]) for e in entries)
    per = {}
    for e in entries:
        per[e["handle"].lower()] = per.get(e["handle"].lower(), [e["handle"], 0])
        per[e["handle"].lower()][1] += e["hours"]
    leaders = sorted(per.values(), key=lambda x: -x[1])[:5]
    return {
        "entries": len(entries),
        "hours": round(hours, 2),
        "builders": len(per),
        "leaks_blocked": leaks,
        "leaders": [{"handle": h, "hours": round(v, 2)} for h, v in leaders],
    }


def public(entry):
    out = dict(entry)
    owner = out.pop("owner", None)  # never send owner ids to the browser
    out["mine"] = bool(owner) and owner == session.get("owner")
    out["images"] = [f"/static/uploads/{name}" for name in entry["images"]]
    out["flagged"] = entry["id"] in session.get("flagged", [])
    out["shipped"] = bool(entry.get("shipped", False))
    return out


# --------------------------------------------------------------------------
# Security helpers
# --------------------------------------------------------------------------
def csrf_token():
    session.permanent = True
    if "csrf" not in session:
        session["csrf"] = secrets.token_urlsafe(24)
    if "owner" not in session:
        session["owner"] = secrets.token_hex(12)
    return session["csrf"]


def require_csrf():
    sent = request.headers.get("X-CSRF-Token", "")
    expected = session.get("csrf", "")
    if not expected or not secrets.compare_digest(sent, expected):
        abort(403)


JOURNAL_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' https://fonts.googleapis.com; "
    "font-src https://fonts.gstatic.com; "
    "img-src 'self' data: blob:; "
    "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
)


@app.after_request
def security_headers(resp):
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    if request.path.startswith(("/journal", "/community", "/api/journal")):
        resp.headers["Content-Security-Policy"] = JOURNAL_CSP
        resp.headers["X-Frame-Options"] = "DENY"
    return resp


# --------------------------------------------------------------------------
# Uploaded images: new uploads live in UPLOAD_DIR (/tmp on Vercel), seed images
# ship with the code in static/uploads.
# --------------------------------------------------------------------------
@app.route("/static/uploads/<path:filename>")
def uploaded_file(filename):
    for folder in (UPLOAD_DIR, BUNDLED_UPLOAD_DIR):
        full = os.path.join(folder, filename)
        if os.path.isfile(os.path.realpath(full)) and os.path.realpath(full).startswith(os.path.realpath(folder) + os.sep):
            return send_from_directory(folder, filename)
    abort(404)


# --------------------------------------------------------------------------
# Pages
# --------------------------------------------------------------------------
@app.route("/")
@app.route("/index")
def index():
    return render_template("index.html")


@app.route("/dashboard")
def dashboard():
    return render_template("dashboard.html")


@app.route("/shop")
def shop():
    return render_template("shop.html")


@app.route("/journal")
def journal():
    """LOGBOOK: write your own entries and see only your own logs."""
    return render_template("journal.html", csrf=csrf_token(), categories=CATEGORIES)


@app.route("/community")
def community():
    """COMMUNITY: everyone's logs."""
    return render_template("community.html", csrf=csrf_token(), categories=CATEGORIES)


# --------------------------------------------------------------------------
# Journal API
# --------------------------------------------------------------------------
@app.route("/api/journal")
def api_journal():
    category = request.args.get("category", "").upper()
    entries = load_entries()
    if request.args.get("scope") == "mine":
        owner = session.get("owner")
        entries = [e for e in entries if owner and e.get("owner") == owner]
    stats = compute_stats(entries)
    entries = sorted(entries, key=lambda e: e["created"], reverse=True)
    if category in CATEGORIES:
        entries = [e for e in entries if e["category"] == category]
    return jsonify({"entries": [public(e) for e in entries], "stats": stats})


@app.route("/api/journal", methods=["POST"])
def api_journal_post():
    require_csrf()

    ip = request.remote_addr or "?"
    now = time.time()
    if now - _last_post.get(ip, 0) < POST_COOLDOWN:
        return jsonify(error="slow down, builder. rate limit tripped."), 429

    handle = request.form.get("handle", "").strip()
    project = request.form.get("project", "").strip()
    category = request.form.get("category", "").strip().upper()
    text = request.form.get("text", "").strip()
    shipped = request.form.get("shipped", "") in ("1", "true", "on")
    try:
        hours = round(float(request.form.get("hours", "")), 2)
    except ValueError:
        return jsonify(error="hours must be a number"), 400

    if not HANDLE_RE.match(handle):
        return jsonify(error="handle: 2-20 chars, letters / numbers / _ / -"), 400
    if not 1 <= len(project) <= 60:
        return jsonify(error="project name must be 1-60 characters"), 400
    if category not in CATEGORIES:
        return jsonify(error="pick a valid category"), 400
    if not 1 <= len(text) <= 800:
        return jsonify(error="write something (max 800 characters)"), 400
    if not 0.25 <= hours <= 24:
        return jsonify(error="hours must be between 0.25 and 24"), 400

    files = [f for f in request.files.getlist("images") if f and f.filename]
    if len(files) > MAX_IMAGES:
        return jsonify(error=f"max {MAX_IMAGES} images per log"), 400

    # --- OPSEC SCAN ---
    clean_text, secret_hits = scan_text(text)
    clean_project, project_hits = scan_text(project)
    secret_hits += project_hits

    saved, meta_hits = [], []
    try:
        for f in files:
            name, meta = sanitize_image(f)
            saved.append(name)
            meta_hits.extend(meta)
    except ValueError as exc:
        for name in saved:
            try:
                os.remove(os.path.join(UPLOAD_DIR, name))
            except OSError:
                pass
        return jsonify(error=str(exc)), 400

    grade, score = grade_scan(secret_hits, meta_hits)
    earned = earned_flags(hours, shipped, grade)

    with _lock:
        entries = load_entries()
        entry = {
            "id": max([e["id"] for e in entries], default=0) + 1,
            "handle": handle,
            "project": clean_project,
            "category": category,
            "hours": hours,
            "text": clean_text,
            "images": saved,
            "flags": 0,
            "created": datetime.now(timezone.utc).isoformat(),
            "scan": {"grade": grade, "score": score, "secrets": secret_hits, "meta": meta_hits},
            "earned": earned,
            "shipped": shipped,
            "owner": session["owner"],
        }
        entries.append(entry)
        entries = sorted(entries, key=lambda e: e["created"])[-MAX_ENTRIES:]
        save_entries(entries)
        stats = compute_stats([e for e in entries if e.get("owner") == session["owner"]])

    _last_post[ip] = now
    return jsonify(entry=public(entry), stats=stats), 201


@app.route("/api/journal/<int:entry_id>/flag", methods=["POST"])
def api_journal_flag(entry_id):
    require_csrf()
    with _lock:
        entries = load_entries()
        entry = next((e for e in entries if e["id"] == entry_id), None)
        if not entry:
            abort(404)
        flagged = list(session.get("flagged", []))
        if entry_id in flagged:
            flagged.remove(entry_id)
            entry["flags"] = max(entry["flags"] - 1, 0)
            state = False
        else:
            flagged.append(entry_id)
            entry["flags"] += 1
            state = True
        session["flagged"] = flagged[-200:]
        save_entries(entries)
    return jsonify(flags=entry["flags"], flagged=state)


@app.errorhandler(413)
def too_big(_):
    return jsonify(error="upload too large (20MB total, 6MB per image)"), 413


@app.errorhandler(403)
def forbidden(_):
    if request.path.startswith("/api/"):
        return jsonify(error="forbidden (bad CSRF token, refresh the page)"), 403
    return "Forbidden", 403


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port)
