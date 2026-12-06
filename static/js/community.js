(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const { el, fmtHours, renderCard, fillBand, fillTicker } = LogCards;
  let currentCat = '';

  function renderStats(s) {
    PT.countTo($('statEntries'), s.entries);
    PT.countTo($('statBuilders'), s.builders);
    PT.countTo($('statHours'), s.hours);
    PT.countTo($('statLeaks'), s.leaks_blocked);

    const box = $('leaders');
    box.replaceChildren();
    s.leaders.forEach((l, i) => {
      const row = el('div', 'leader');
      row.append(el('span', '', String(i + 1).padStart(2, '0')), el('strong', '', l.handle), el('b', '', fmtHours(l.hours)));
      box.appendChild(row);
    });
  }

  function renderTicker(entries) {
    const items = [];
    entries.slice(0, 8).forEach((e) => {
      const s = el('span');
      s.append(el('b', '', `[LOG #${e.id}] `), document.createTextNode(`@${e.handle} ${e.shipped ? 'shipped' : 'logged'} ${e.project} · ${fmtHours(e.hours)}`));
      items.push(s);
      const leaks = e.scan.secrets.length + e.scan.meta.length;
      if (leaks) {
        const w = el('span');
        w.append(el('em', '', '[BLOCKED] '), document.createTextNode(`@${e.handle}: ${leaks} leak${leaks > 1 ? 's' : ''} caught pre-publish`));
        items.push(w);
      }
    });
    items.push(el('span', '', 'TIP: flag the logs you like. it tells builders their work landed.'));
    fillTicker($('tickerTrack'), items);
  }

  async function loadFeed(cat = currentCat) {
    currentCat = cat;
    const list = $('feedList');
    try {
      const r = await fetch('/api/journal?scope=all' + (cat ? '&category=' + encodeURIComponent(cat) : ''));
      const d = await r.json();
      list.replaceChildren();
      if (!d.entries.length) list.appendChild(el('div', 'empty', '> nothing here yet. be the first to post in this category.'));
      d.entries.forEach((e, i) => {
        const c = renderCard(e, { interactive: true });
        c.classList.add('reveal');
        c.style.setProperty('--d', Math.min(i, 4) * 80 + 'ms');
        list.appendChild(c);
      });
      PT.observe(list);
      $('feedCount').textContent = `${d.entries.length} LOG${d.entries.length === 1 ? '' : 'S'}${cat ? ' // ' + cat : ''}`;
      if (!cat) { renderStats(d.stats); renderTicker(d.entries); }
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

  $('lightbox').addEventListener('click', () => $('lightbox').close());
  fillBand($('bandTrack'));
  loadFeed('');
})();
