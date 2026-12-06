(() => {
  'use strict';

  // ---------------------------------------------------------------- helpers
  const $ = (id) => document.getElementById(id);
  const csrf = document.querySelector('meta[name="csrf-token"]').content;
  const pad = (n) => String(Math.max(0, Math.round(n))).padStart(3, '0');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const FLAG = 'PEN-TEST{LOGS_DONT_LIE}';
  const MAX_IMAGES = 3;
  const MAX_BYTES = 6 * 1024 * 1024;

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  };

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  let myFlags = parseInt(store.get('pt_flags', '0'), 10) || 0;
  let lastStats = null;
  let currentCat = '';
  let pickedFiles = [];
  const warned = new Set();
  const imageFindings = new Map(); // File -> ['GPS COORDINATES', ...]

  // ---------------------------------------------------- rank / streak / badges
  const RANKS = [[0, 'NEWBIE'], [50, 'SCRIPT KIDDIE'], [150, 'HACKER'], [300, 'RED TEAMER'], [500, 'ESCAPER']];
  const BADGES = [
    ['first', '◆', 'FIRST BLOOD', 'Post your first log'],
    ['clean', '✦', 'SQUEAKY CLEAN', 'Get an OPSEC grade S'],
    ['caught', '☠', 'CAUGHT RED-HANDED', 'Let the scanner catch you (grade C)'],
    ['ship', '★', 'SHIPPER', 'Ship a finished project'],
    ['hunter', '⚑', 'FLAG HUNTER', 'Claim the hidden flag'],
    ['root', '#', 'ROOT', 'Find the cheat code...'],
  ];
  const readJson = (k, d) => { try { return JSON.parse(store.get(k, '')) || d; } catch { return d; } };
  let unlocked = new Set(readJson('pt_badges', []));
  let myLogs = parseInt(store.get('pt_mylogs', '0'), 10) || 0;

  const rankOf = (f) => RANKS.reduce((acc, r, i) => (f >= r[0] ? i : acc), 0);
  const today = () => new Date().toLocaleDateString('en-CA');

  function calcStreak() {
    const days = new Set(readJson('pt_days', []));
    const d = new Date();
    if (!days.has(d.toLocaleDateString('en-CA'))) d.setDate(d.getDate() - 1);
    let n = 0;
    while (days.has(d.toLocaleDateString('en-CA'))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  function renderBuilder() {
    const i = rankOf(myFlags);
    const next = RANKS[i + 1];
    $('rankName').textContent = RANKS[i][1];
    let pct = 100, label = 'MAX RANK. YOU ESCAPED.';
    if (next) {
      pct = ((myFlags - RANKS[i][0]) / (next[0] - RANKS[i][0])) * 100;
      label = `${myFlags} / ${next[0]} FLAGS TO ${next[1]}`;
    }
    $('rankFill').style.width = Math.min(100, pct) + '%';
    $('rankBar').setAttribute('aria-valuenow', String(Math.round(pct)));
    $('rankNext').textContent = label;
    $('streakNum').textContent = String(calcStreak());
    $('myLogs').textContent = String(myLogs);
    $('badgeCount').textContent = `${unlocked.size}/${BADGES.length}`;
    const box = $('badges');
    box.replaceChildren();
    for (const [id, glyph, name, hint] of BADGES) {
      const on = unlocked.has(id);
      const b = el('div', 'badge' + (on ? ' on' : ''), glyph);
      b.title = on ? name : `${name}: ${hint}`;
      b.setAttribute('aria-label', b.title + (on ? ' (unlocked)' : ' (locked)'));
      box.appendChild(b);
    }
  }

  function unlock(id) {
    if (unlocked.has(id)) return;
    unlocked.add(id);
    store.set('pt_badges', JSON.stringify([...unlocked]));
    const badge = BADGES.find((b) => b[0] === id);
    PT.toast('BADGE UNLOCKED', badge[2], 'green');
    PT.confetti({ count: 70 });
    renderBuilder();
  }

  function addFlags(n) {
    const before = rankOf(myFlags);
    myFlags += n;
    store.set('pt_flags', String(myFlags));
    PT.countTo($('statMine'), myFlags);
    renderBuilder();
    const after = rankOf(myFlags);
    if (after > before) {
      PT.toast('RANK UP!', RANKS[after][1], 'gold');
      PT.confetti({ count: 180, power: 1.3 });
      print(`[OK] RANK UP: ${RANKS[after][1]}`, 'ok');
    }
  }

  addEventListener('pt:award', (e) => {
    addFlags(e.detail.flags || 0);
    if (e.detail.badge) unlock(e.detail.badge);
    print('[OK] ROOT ACCESS. +' + e.detail.flags + ' FLAGS', 'ok');
  });

  // --------------------------------------------------------------- terminal
  const termOut = $('termOut');

  function print(text, cls = '') {
    const p = el('p', cls, text);
    termOut.appendChild(p);
    termOut.scrollTop = termOut.scrollHeight;
    return p;
  }

  async function printLines(lines, delay = 150) {
    for (const [text, cls] of lines) {
      print(text, cls);
      await sleep(delay);
    }
  }

  async function boot() {
    await printLines([
      ['> INITIALIZING OPSEC SCANNER...', 'dim'],
      ['[OK] EXIF / GPS STRIPPER', 'ok'],
      ['[OK] SECRET SNIFFER (8 RULES)', 'ok'],
      ['[OK] STRICT CSP ACTIVE', 'ok'],
      ['[OK] OUTPUT ESCAPING', 'ok'],
      ['> everything you post gets scanned.', 'info'],
      ["> type 'help' for commands.", 'info'],
    ], 170);
  }

  // ---- text secret sniffer (mirrors the server rules, server is the authority)
  const RULES = [
    ['PRIVATE KEY', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
    ['GITHUB TOKEN', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
    ['AWS KEY', /\bAKIA[0-9A-Z]{16}\b/],
    ['SLACK TOKEN', /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
    ['JWT', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/],
    ['CREDENTIAL', /\b(?:api[_-]?key|secret|token|passwd|password|pwd)\b\s*[:=]\s*\S{4,}/i],
    ['EMAIL', /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/],
  ];
  const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;

  function isPublicIp(ip) {
    const p = ip.split('.').map(Number);
    if (p.length !== 4 || p.some((n) => n < 0 || n > 255)) return false;
    const [a, b] = p;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    return true;
  }

  function sniff(text) {
    const hits = [];
    for (const [label, re] of RULES) if (re.test(text)) hits.push(label);
    for (const ip of text.match(IPV4) || []) {
      if (isPublicIp(ip)) { hits.push('PUBLIC IP'); break; }
    }
    return hits;
  }

  // ---- tiny EXIF reader: only answers "is there GPS / camera info?"
  async function inspectImage(file) {
    const found = [];
    if (file.type !== 'image/jpeg') {
      if (file.type === 'image/png') {
        const head = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
        const text = String.fromCharCode(...head.slice(0, 4096));
        if (/tEXt|iTXt|eXIf/.test(text)) found.push('EMBEDDED METADATA');
      }
      return found;
    }
    const buf = await file.slice(0, 131072).arrayBuffer();
    const v = new DataView(buf);
    if (v.byteLength < 12 || v.getUint16(0) !== 0xffd8) return found;
    let off = 2;
    while (off + 4 < v.byteLength) {
      const marker = v.getUint16(off);
      const len = v.getUint16(off + 2);
      if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) {
        const tiff = off + 10;
        const little = v.getUint16(tiff) === 0x4949;
        const u16 = (o) => v.getUint16(o, little);
        const u32 = (o) => v.getUint32(o, little);
        const ifd0 = tiff + u32(tiff + 4);
        const count = u16(ifd0);
        found.push('EXIF BLOCK');
        for (let i = 0; i < count; i++) {
          const entry = ifd0 + 2 + i * 12;
          if (entry + 12 > v.byteLength) break;
          const tag = u16(entry);
          if (tag === 0x8825) {
            const gps = tiff + u32(entry + 8);
            if (gps + 2 < v.byteLength && u16(gps) > 0) found.push('GPS COORDINATES');
          }
          if (tag === 0x010f || tag === 0x0110) { if (!found.includes('CAMERA / DEVICE MODEL')) found.push('CAMERA / DEVICE MODEL'); }
        }
        return found;
      }
      if ((marker & 0xff00) !== 0xff00) break;
      off += 2 + len;
    }
    return found;
  }

  // ------------------------------------------------------------ live status
  function threatCount() {
    let n = sniff($('fText').value + ' ' + $('fProject').value).length;
    for (const f of pickedFiles) n += (imageFindings.get(f) || []).length;
    return n;
  }

  function updateEstimate() {
    const hours = parseFloat($('fHours').value);
    const mult = $('fShip').checked ? 1.5 : 1;
    let flags = Number.isFinite(hours) && hours > 0 ? Math.floor(hours * 10 * mult + 0.5) : 0;
    if (flags && threatCount() === 0) flags += 5;
    $('estFlags').textContent = '+' + flags;
    const s = $('scannerState');
    const n = threatCount();
    s.textContent = n ? n + ' ISSUE' + (n > 1 ? 'S' : '') + ' FOUND' : 'ARMED';
    s.className = n ? 'red' : 'green';
  }

  function liveScan() {
    const hits = sniff($('fText').value + ' ' + $('fProject').value);
    for (const h of hits) {
      if (!warned.has(h)) {
        warned.add(h);
        print(`[!!] ${h} DETECTED IN YOUR TEXT. it will be redacted.`, 'warn');
      }
    }
    for (const h of [...warned]) if (!hits.includes(h)) warned.delete(h);
    updateEstimate();
  }

  // ------------------------------------------------------------ image picker
  const dropzone = $('dropzone');
  const fileInput = $('fImages');

  async function addFiles(list) {
    for (const file of list) {
      if (pickedFiles.length >= MAX_IMAGES) { print(`[!!] max ${MAX_IMAGES} images per log.`, 'warn'); break; }
      if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) { print(`[!!] ${file.name}: not a supported image.`, 'warn'); continue; }
      if (file.size > MAX_BYTES) { print(`[!!] ${file.name}: over 6MB.`, 'warn'); continue; }
      pickedFiles.push(file);
      print(`> loaded ${file.name} (${Math.round(file.size / 1024)}KB)`, 'dim');
      const found = await inspectImage(file).catch(() => []);
      imageFindings.set(file, found);
      if (found.includes('GPS COORDINATES')) print(`[!!] ${file.name}: GPS COORDINATES inside. they will be wiped.`, 'warn');
      else if (found.length) print(`[!!] ${file.name}: ${found.join(', ').toLowerCase()} found. wiping on upload.`, 'gold');
      else print(`[OK] ${file.name}: no metadata found.`, 'ok');
    }
    renderPreviews();
    updateEstimate();
  }

  function renderPreviews() {
    const box = $('previews');
    box.replaceChildren();
    pickedFiles.forEach((file, i) => {
      const wrap = el('div', 'preview');
      const img = el('img');
      img.alt = file.name;
      img.src = URL.createObjectURL(file);
      img.onload = () => URL.revokeObjectURL(img.src);
      const rm = el('button', '', '×');
      rm.type = 'button';
      rm.setAttribute('aria-label', 'Remove ' + file.name);
      rm.addEventListener('click', (e) => {
        e.stopPropagation();
        imageFindings.delete(file);
        pickedFiles.splice(i, 1);
        renderPreviews();
        updateEstimate();
      });
      wrap.append(img, rm);
      box.appendChild(wrap);
    });
  }

  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener('change', () => { addFiles([...fileInput.files]); fileInput.value = ''; });
  ['dragenter', 'dragover'].forEach((t) => dropzone.addEventListener(t, (e) => { e.preventDefault(); dropzone.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => dropzone.addEventListener(t, (e) => { e.preventDefault(); dropzone.classList.remove('over'); }));
  dropzone.addEventListener('drop', (e) => addFiles([...e.dataTransfer.files]));

  // ---------------------------------------------------------------- your feed
  // Logbook = only YOUR logs (scope=mine). Everyone else's work lives on /community.
  const { renderCard, fillBand, fillTicker } = LogCards;

  function renderStats(s) {
    lastStats = s;
    PT.countTo($('statEntries'), s.entries);
    PT.countTo($('statHours'), s.hours);
    PT.countTo($('statLeaks'), s.leaks_blocked);
    $('statMine').textContent = pad(myFlags);
  }

  function renderTicker() {
    const tips = [
      'TIP: screenshots can carry GPS. we strip it, but you should still check.',
      'TIP: never paste tokens in a log. rotate them if you did.',
      'TIP: lab IPs are fine, public ones are not.',
      'TIP: ship something finished for x1.5 flags.',
      'TIP: log a little every day to keep your streak alive.',
    ];
    fillTicker($('tickerTrack'), tips.map((t) => el('span', '', t)));
    fillBand($('bandTrack'));
  }

  async function loadFeed(cat = currentCat) {
    currentCat = cat;
    const list = $('feedList');
    try {
      const r = await fetch('/api/journal?scope=mine' + (cat ? '&category=' + encodeURIComponent(cat) : ''));
      const d = await r.json();
      list.replaceChildren();
      if (!d.entries.length) {
        list.appendChild(el('div', 'empty', cat
          ? '> no ' + cat + ' logs in your journal yet.'
          : '> your journal is empty. write your first log above and it shows up here.'));
      }
      d.entries.forEach((e, i) => {
        const c = renderCard(e);
        c.classList.add('reveal');
        c.style.setProperty('--d', Math.min(i, 4) * 80 + 'ms');
        list.appendChild(c);
      });
      PT.observe(list);
      $('feedCount').textContent = `${d.entries.length} LOG${d.entries.length === 1 ? '' : 'S'}${cat ? ' // ' + cat : ''}`;
      if (!cat) renderStats(d.stats);
    } catch {
      list.replaceChildren(el('div', 'empty', '[!!] could not reach the server.'));
    }
  }

  $('filters').addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    document.querySelectorAll('#filters .chip').forEach((c) => c.classList.toggle('active', c === chip));
    loadFeed(chip.dataset.cat);
  });

  // ------------------------------------------------------------------ submit
  const form = $('logForm');
  const errBox = $('formError');
  let busy = false;

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (busy) return;
    errBox.textContent = '';

    const handle = $('fHandle').value.trim();
    const project = $('fProject').value.trim();
    const text = $('fText').value.trim();
    const hours = parseFloat($('fHours').value);
    if (!/^[A-Za-z0-9_-]{2,20}$/.test(handle)) return fail('handle: 2-20 chars, letters / numbers / _ / -');
    if (!project) return fail('give your project a name');
    if (!(hours >= 0.25 && hours <= 24)) return fail('hours must be between 0.25 and 24');
    if (!text) return fail('tell us what you did');

    busy = true;
    $('submitBtn').disabled = true;
    $('scannerState').textContent = 'SCANNING';
    $('scannerState').className = 'gold';
    store.set('pt_handle', handle);

    const fd = new FormData();
    fd.append('handle', handle);
    fd.append('project', project);
    fd.append('category', $('fCategory').value);
    fd.append('hours', String(hours));
    fd.append('text', text);
    fd.append('shipped', $('fShip').checked ? '1' : '0');
    pickedFiles.forEach((f) => fd.append('images', f));

    print('', '');
    print('> RUNNING OPSEC SCAN...', 'info');
    await sleep(250);
    if (pickedFiles.length) { print(`> re-encoding ${pickedFiles.length} image(s) from raw pixels...`, 'dim'); await sleep(300); }
    print('> sniffing text for secrets...', 'dim');

    try {
      const [r] = await Promise.all([
        fetch('/api/journal', { method: 'POST', headers: { 'X-CSRF-Token': csrf }, body: fd }),
        sleep(500),
      ]);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        print('[!!] REJECTED: ' + (d.error || r.status), 'warn');
        return fail(d.error || 'upload failed');
      }
      await showReport(d.entry);
      myLogs += 1;
      store.set('pt_mylogs', String(myLogs));
      const days = readJson('pt_days', []);
      if (!days.includes(today())) { days.push(today()); store.set('pt_days', JSON.stringify(days.slice(-90))); }
      const btn = $('submitBtn').getBoundingClientRect();
      PT.confetti({ x: btn.left + btn.width / 2, y: btn.top, count: d.entry.shipped ? 200 : 90, power: d.entry.shipped ? 1.3 : 1 });
      addFlags(d.entry.earned);
      if (myLogs === 1) unlock('first');
      if (d.entry.scan.grade === 'S') unlock('clean');
      if (d.entry.scan.grade === 'C') unlock('caught');
      if (d.entry.shipped) unlock('ship');
      const list = $('feedList');
      if (list.querySelector('.empty')) list.replaceChildren();
      if (!currentCat || currentCat === d.entry.category) list.prepend(renderCard(d.entry, { fresh: true }));
      renderStats(d.stats);
      $('feedCount').textContent = list.children.length + ' LOGS' + (currentCat ? ' // ' + currentCat : '');
      $('fText').value = '';
      $('fProject').value = '';
      $('fHours').value = '';
      $('fShip').checked = false;
      pickedFiles = [];
      imageFindings.clear();
      warned.clear();
      renderPreviews();
      updateEstimate();
      $('feed').scrollIntoView({ behavior: 'smooth' });
    } catch {
      print('[!!] NETWORK ERROR', 'warn');
      fail('could not reach the server');
    } finally {
      busy = false;
      $('submitBtn').disabled = false;
      updateEstimate();
    }
  });

  function fail(msg) {
    errBox.textContent = '[!!] ' + msg;
    updateEstimate();
    return false;
  }

  async function showReport(e) {
    const lines = [];
    e.scan.meta.forEach((m) => lines.push([`[!!] ${m} found in image → STRIPPED`, 'gold']));
    e.scan.secrets.forEach((s) => lines.push([`[!!] ${s} found in text → REDACTED`, 'warn']));
    if (!e.scan.meta.length && !e.scan.secrets.length) lines.push(['[OK] no leaks. squeaky clean.', 'ok']);
    lines.push([`> OPSEC SCORE: ${e.scan.score}/100  GRADE ${e.scan.grade}`, e.scan.grade === 'S' ? 'ok' : 'gold']);
    lines.push([`[OK] LOG #${e.id} PUBLISHED  +${e.earned} FLAGS`, 'ok']);
    await printLines(lines, 220);
  }

  // ---------------------------------------------------------- terminal input
  const history = [];
  let histIdx = 0;
  const commands = {
    help() {
      return [
        ['available commands:', 'info'],
        ['  help           this list', ''],
        ['  scan           scan what you have typed so far', ''],
        ['  stats          your numbers', ''],
        ['  whoami         your builder card', ''],
        ['  decode <b64>   base64 decoder', ''],
        ['  rot13 <text>   rot13 cipher', ''],
        ['  headers        security headers on this page', ''],
        ['  flag <flag>    claim a hidden flag', ''],
        ['  clear          wipe the screen', ''],
      ];
    },
    clear() { termOut.replaceChildren(); return []; },
    scan() {
      const hits = sniff($('fText').value + ' ' + $('fProject').value);
      const meta = pickedFiles.flatMap((f) => imageFindings.get(f) || []);
      if (!hits.length && !meta.length) return [['[OK] nothing leaking. you are clean.', 'ok']];
      return [...hits.map((h) => [`[!!] ${h} in text`, 'warn']), ...meta.map((m) => [`[!!] ${m} in image`, 'gold'])];
    },
    stats() {
      if (!lastStats) return [['> no data yet.', 'dim']];
      return [
        [`your logs ..... ${lastStats.entries}`, ''],
        [`your hours .... ${lastStats.hours}`, 'gold'],
        [`leaks caught .. ${lastStats.leaks_blocked}`, 'warn'],
        [`your flags .... ${myFlags}`, 'ok'],
      ];
    },
    whoami() {
      const h = $('fHandle').value.trim() || store.get('pt_handle', '') || 'anonymous';
      return [[`handle: ${h}`, 'you'], [`flags:  ${myFlags}`, 'ok'], ['rank:   ' + (myFlags >= 100 ? 'ESCAPER' : 'NEWBIE'), 'info']];
    },
    decode(arg) {
      if (!arg) return [['usage: decode <base64>', 'dim']];
      try {
        const out = atob(arg.trim());
        if (/[^\x20-\x7e\n]/.test(out)) return [['[!!] decoded, but it is not readable text.', 'warn']];
        const lines = [[out, 'ok']];
        if (/PEN-TEST\{.*\}/.test(out)) lines.push(['> that looks like a flag. try: flag ' + out, 'info']);
        return lines;
      } catch { return [['[!!] not valid base64.', 'warn']]; }
    },
    rot13(arg) {
      if (!arg) return [['usage: rot13 <text>', 'dim']];
      const rot = (c) => {
        const base = c <= 'Z' ? 65 : 97;
        return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
      };
      return [[arg.replace(/[a-z]/gi, rot), 'ok']];
    },
    headers() {
      return [
        ['content-security-policy:', 'info'],
        ['  default-src self; script-src self;', ''],
        ['  object-src none; frame-ancestors none', ''],
        ['x-content-type-options: nosniff', ''],
        ['x-frame-options: DENY', ''],
        ['csrf: token required on every write', 'ok'],
      ];
    },
    flag(arg) {
      if (!arg) return [['usage: flag PEN-TEST{...}', 'dim']];
      if (arg.trim() !== FLAG) return [['[!!] wrong flag.', 'warn']];
      if (store.get('pt_claimed', '') === '1') return [['> already claimed. nice try.', 'gold']];
      store.set('pt_claimed', '1');
      addFlags(100);
      unlock('hunter');
      PT.confetti({ count: 200, power: 1.3 });
      return [['[OK] FLAG ACCEPTED', 'ok'], ['[OK] +100 FLAGS', 'ok'], ['> you read the logs. most people skip them.', 'info']];
    },
  };

  $('termForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const input = $('termInput');
    const raw = input.value.trim();
    input.value = '';
    if (!raw) return;
    history.push(raw);
    histIdx = history.length;
    print('> ' + raw, 'you');
    const [cmd, ...rest] = raw.split(/\s+/);
    const fn = commands[cmd.toLowerCase()];
    if (!fn) return print(`command not found: ${cmd}. try 'help'`, 'dim');
    await printLines(fn(rest.join(' ')), 60);
  });

  $('termInput').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp' && history.length) { histIdx = Math.max(0, histIdx - 1); e.target.value = history[histIdx]; e.preventDefault(); }
    if (e.key === 'ArrowDown' && history.length) { histIdx = Math.min(history.length, histIdx + 1); e.target.value = history[histIdx] || ''; e.preventDefault(); }
  });

  // -------------------------------------------------------------------- init
  $('fText').addEventListener('input', () => { $('charCount').textContent = $('fText').value.length + '/800'; liveScan(); });
  $('fProject').addEventListener('input', liveScan);
  $('fHours').addEventListener('input', updateEstimate);
  $('fShip').addEventListener('change', updateEstimate);
  $('lightbox').addEventListener('click', () => $('lightbox').close());

  $('fHandle').value = store.get('pt_handle', '');
  $('statMine').textContent = pad(myFlags);
  if (store.get('pt_konami', '') === '1') unlocked.add('root');
  renderBuilder();
  updateEstimate();
  renderTicker();
  loadFeed('');
  boot();
})();
