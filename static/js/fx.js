/* PEN-TEST shared FX: code rain, confetti, toasts, reveal-on-scroll,
   count-up numbers, konami easter egg. No dependencies. */
(() => {
  'use strict';

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const COLORS = ['#ff3030', '#a78bfa', '#b7f34a', '#f4c95d', '#f5f1e8'];
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  };
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };

  // ------------------------------------------------------------- confetti
  let cv = null, ctx = null, parts = [], raf = 0;

  function ensureCanvas() {
    if (cv) return;
    cv = el('canvas', 'fx-confetti');
    cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cv);
    ctx = cv.getContext('2d');
    const size = () => { cv.width = innerWidth; cv.height = innerHeight; };
    size();
    addEventListener('resize', size);
  }

  function tick() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    parts = parts.filter((p) => p.life > 0 && p.y < cv.height + 40);
    for (const p of parts) {
      p.vy += 0.22; p.vx *= 0.992; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life--;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.min(1, p.life / 30);
      ctx.fillStyle = p.color;
      if (p.glyph) { ctx.font = `${p.size * 2.2}px "Space Mono", monospace`; ctx.fillText(p.glyph, 0, 0); }
      else ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    }
    raf = parts.length ? requestAnimationFrame(tick) : 0;
    if (!parts.length) ctx.clearRect(0, 0, cv.width, cv.height);
  }

  function confetti(opts = {}) {
    if (reduce) return;
    ensureCanvas();
    const { x = innerWidth / 2, y = innerHeight * 0.35, count = 90, spread = 1, power = 1 } = opts;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (3 + Math.random() * 8) * power;
      parts.push({
        x, y,
        vx: Math.cos(a) * v * spread,
        vy: Math.sin(a) * v - 4 * power,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
        size: 6 + Math.random() * 6,
        color: COLORS[(Math.random() * COLORS.length) | 0],
        glyph: Math.random() < 0.14 ? '⚑' : '',
        life: 90 + Math.random() * 70,
      });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- toasts
  let toastBox = null;
  function toast(title, body, tone = 'purple') {
    if (!toastBox) { toastBox = el('div', 'fx-toasts'); toastBox.setAttribute('aria-live', 'polite'); document.body.appendChild(toastBox); }
    const t = el('div', 'fx-toast ' + tone);
    t.append(el('b', '', title), el('span', '', body));
    toastBox.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, 4200);
  }

  // ------------------------------------------------------------- code rain
  const GLYPHS = '01ABCDEF<>/{}[]#$%&*+=;:'.split('');

  function rain(host) {
    const c = el('canvas', 'fx-rain');
    c.setAttribute('aria-hidden', 'true');
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.prepend(c);
    const g = c.getContext('2d');
    const fs = 15;
    let cols = 0, drops = [], w = 0, h = 0, visible = true, last = 0;

    const size = () => {
      w = c.width = host.clientWidth; h = c.height = host.clientHeight;
      cols = Math.ceil(w / fs);
      drops = Array.from({ length: cols }, () => (Math.random() * -h) / fs);
    };
    size();
    addEventListener('resize', size);
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(host);

    const draw = (t) => {
      requestAnimationFrame(draw);
      if (!visible || document.hidden || t - last < 55) return;
      last = t;
      g.fillStyle = 'rgba(5,5,5,0.14)';
      g.fillRect(0, 0, w, h);
      g.font = fs + 'px "Space Mono", monospace';
      for (let i = 0; i < cols; i++) {
        const ch = GLYPHS[(Math.random() * GLYPHS.length) | 0];
        const head = Math.random() < 0.04;
        g.fillStyle = head ? '#b7f34a' : (i % 7 === 0 ? '#ff3030' : '#a78bfa');
        g.fillText(ch, i * fs, drops[i] * fs);
        if (drops[i] * fs > h && Math.random() > 0.975) drops[i] = 0;
        drops[i] += 1;
      }
    };
    g.fillStyle = '#050505';
    g.fillRect(0, 0, w, h);
    if (!reduce) requestAnimationFrame(draw);
  }

  // ------------------------------------------------------- reveal on scroll
  let io = null;
  function observe(root = document) {
    if (reduce || !('IntersectionObserver' in window)) return;
    if (!io) {
      io = new IntersectionObserver((entries) => {
        for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      }, { threshold: 0.06, rootMargin: '0px 0px -30px 0px' });
    }
    root.querySelectorAll('.reveal:not(.in)').forEach((n) => io.observe(n));
  }

  function autoReveal() {
    if (reduce) return;
    document.querySelectorAll('.card, .step, .tool, .shop-item, .product-card, .leaderboard-row:not(.header), .project-lines a, .section-heading, .live-card, .side-box').forEach((n, i) => {
      n.classList.add('reveal');
      n.style.setProperty('--d', (i % 6) * 70 + 'ms');
    });
    observe();
  }

  // -------------------------------------------------------------- count-up
  function countTo(node, target, pad = 3, ms = 900) {
    if (reduce) { node.textContent = String(Math.round(target)).padStart(pad, '0'); return; }
    const from = parseInt(node.textContent, 10) || 0;
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      node.textContent = String(Math.round(from + (target - from) * eased)).padStart(pad, '0');
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ------------------------------------------------------ click sparks
  document.addEventListener('click', (e) => {
    if (e.target.closest('.red-button, .button, .primary-button, .chip, .flag-btn')) {
      confetti({ x: e.clientX, y: e.clientY, count: 14, power: 0.55 });
    }
  });

  // --------------------------------------------------------------- konami
  const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  let ki = 0;
  addEventListener('keydown', (e) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    ki = k === KONAMI[ki] ? ki + 1 : (k === KONAMI[0] ? 1 : 0);
    if (ki === KONAMI.length) { ki = 0; rootAccess(); }
  });

  function rootAccess() {
    const ov = el('div', 'fx-root');
    const box = el('div', 'fx-root-box');
    ov.appendChild(box);
    document.body.appendChild(ov);
    const lines = ['> sudo escape --fate', '[OK] bypassing the matrix...', '[OK] privilege escalation complete', '', 'ROOT ACCESS GRANTED', '', 'you found the cheat code. +50 FLAGS (once).'];
    let i = 0;
    const next = () => {
      if (i >= lines.length) { setTimeout(() => ov.classList.add('out'), 1800); setTimeout(() => ov.remove(), 2300); return; }
      const p = el('p', i === 4 ? 'big' : '', lines[i++]);
      box.appendChild(p);
      setTimeout(next, 330);
    };
    next();
    ov.addEventListener('click', () => ov.remove());
    confetti({ count: 220, power: 1.5 });
    setTimeout(() => confetti({ count: 160, power: 1.2, x: innerWidth * 0.2 }), 600);
    setTimeout(() => confetti({ count: 160, power: 1.2, x: innerWidth * 0.8 }), 900);
    if (store.get('pt_konami', '') !== '1') {
      store.set('pt_konami', '1');
      dispatchEvent(new CustomEvent('pt:award', { detail: { flags: 50, badge: 'root' } }));
      if (!document.getElementById('statMine')) store.set('pt_flags', String((parseInt(store.get('pt_flags', '0'), 10) || 0) + 50));
    }
  }

  // ------------------------------------------------------------------ init
  window.PT = { confetti, toast, countTo, observe, store };

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-rain]').forEach(rain);
    autoReveal();
  });
})();
