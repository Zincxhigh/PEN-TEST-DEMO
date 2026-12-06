/* Shared log-card renderer used by the Logbook (your logs) and Community (everyone's logs).
   Everything is built with textContent / DOM nodes, never innerHTML. */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const csrf = () => (document.querySelector('meta[name="csrf-token"]') || {}).content || '';

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function timeAgo(iso) {
    const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return 'JUST NOW';
    const m = Math.floor(s / 60);
    if (m < 60) return m + 'M AGO';
    const h = Math.floor(m / 60);
    if (h < 24) return h + 'H AGO';
    return Math.floor(h / 24) + 'D AGO';
  }

  function fmtHours(h) {
    return (Number.isInteger(h) ? h : h.toFixed(2).replace(/0$/, '')) + 'H';
  }

  function renderRedactions(container, text) {
    const parts = text.split(/(\[REDACTED:[^\]]+\])/g);
    for (const part of parts) {
      if (/^\[REDACTED:[^\]]+\]$/.test(part)) container.appendChild(el('span', 'redacted', part));
      else if (part) container.appendChild(document.createTextNode(part));
    }
  }

  /** opts.fresh: highlight animation. opts.interactive: show the clickable flag button (community). */
  function renderCard(e, opts = {}) {
    const { fresh = false, interactive = false } = opts;
    const card = el('article', 'log-card' + (fresh ? ' fresh' : '') + (e.shipped ? ' shipped' : '') + (e.mine ? ' mine' : ''));
    card.id = 'log-' + e.id;
    if (e.shipped) card.appendChild(el('span', 'stamp', '★ SHIPPED'));

    const head = el('div', 'log-head');
    const avatar = el('div', 'avatar c' + (e.handle.length % 5), e.handle[0].toUpperCase());
    const who = el('div', 'who');
    who.append(el('strong', '', '@' + e.handle + (e.mine && interactive ? ' (you)' : '')), el('small', '', `${timeAgo(e.created)} // LOG #${e.id}`));
    head.append(avatar, who, el('span', 'tag', e.category));

    const body = el('div', 'log-body');
    body.appendChild(el('h3', '', e.project));
    const txt = el('p', 'log-text');
    renderRedactions(txt, e.text);
    body.appendChild(txt);
    card.append(head, body);

    if (e.images.length) {
      const shots = el('div', 'shots n' + e.images.length);
      for (const src of e.images) {
        const b = el('button');
        b.type = 'button';
        b.setAttribute('aria-label', 'Open screenshot');
        const img = el('img');
        img.src = src;
        img.alt = `Screenshot from ${e.project}`;
        img.loading = 'lazy';
        b.appendChild(img);
        b.addEventListener('click', () => { $('lightboxImg').src = src; $('lightbox').showModal(); });
        shots.appendChild(b);
      }
      card.appendChild(shots);
    }

    if (e.shipped) {
      const sum = el('div', 'ship-summary');
      [['HOURS', fmtHours(e.hours)], ['FLAGS', '+' + e.earned], ['FLAGS/HR', (e.earned / e.hours).toFixed(1)]].forEach(([k, v]) => {
        const d = el('div');
        d.append(el('span', '', k), el('strong', '', v));
        sum.appendChild(d);
      });
      card.appendChild(sum);
    }

    const foot = el('div', 'log-foot');
    foot.append(el('span', 'pill hours', '⏱ ' + fmtHours(e.hours)), el('span', 'pill earned', '+' + e.earned + ' FLAGS'));
    const opsec = el('span', `pill opsec g-${e.scan.grade}`, 'OPSEC ' + e.scan.grade);
    opsec.title = `OPSEC score ${e.scan.score}/100`;
    foot.appendChild(opsec);

    if (interactive) {
      const fb = el('button', 'flag-btn' + (e.flagged ? ' on' : ''), '⚑ ' + e.flags);
      fb.type = 'button';
      fb.setAttribute('aria-label', 'Flag this log');
      fb.addEventListener('click', async () => {
        fb.disabled = true;
        try {
          const r = await fetch(`/api/journal/${e.id}/flag`, { method: 'POST', headers: { 'X-CSRF-Token': csrf() } });
          if (r.ok) {
            const d = await r.json();
            fb.textContent = '⚑ ' + d.flags;
            fb.classList.toggle('on', d.flagged);
          }
        } finally { fb.disabled = false; }
      });
      foot.appendChild(fb);
    } else {
      const count = el('span', 'pill flags-count', '⚑ ' + e.flags);
      count.title = 'flags from the community';
      count.style.marginLeft = 'auto';
      foot.appendChild(count);
    }
    card.appendChild(foot);

    const issues = [...e.scan.secrets.map((s) => s + ' REDACTED'), ...e.scan.meta.map((m) => m + ' STRIPPED')];
    if (issues.length) {
      const note = el('div', 'scan-note');
      note.appendChild(el('b', '', '[OPSEC] '));
      note.appendChild(document.createTextNode('scanner caught: ' + issues.join(' · ').toLowerCase() + ' '));
      note.appendChild(el('i', '', '→ fixed before publishing'));
      card.appendChild(note);
    }
    return card;
  }

  function fillBand(band) {
    if (!band || band.children.length) return;
    const words = ['KEEP SHIPPING', '★', 'SECURE EVERYTHING', '⚑', 'ESCAPE YOUR FATE', '★', 'BREAK IT SAFELY', '⚑'];
    for (let k = 0; k < 4; k++) words.forEach((w) => band.appendChild(el('span', '', w)));
  }

  /** items: array of DOM nodes. Doubles them for a seamless marquee loop. */
  function fillTicker(track, items) {
    track.replaceChildren();
    for (let k = 0; k < 2; k++) items.forEach((n) => track.appendChild(n.cloneNode(true)));
  }

  window.LogCards = { el, timeAgo, fmtHours, renderCard, fillBand, fillTicker };
})();
