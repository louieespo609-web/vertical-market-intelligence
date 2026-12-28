// Brain and Table views: every entry in a study as a dot you can search, light up and open.
import { AGENTS } from './sources.js';
import { AGENT_SLUG } from './inbox.js';
import { AXES, FOLDERS, NO_FILTER, STATUSES, buildEntries, describe, folderName, isFiltered, matches, parseCommand, pivot, related, statusName, timeline } from './corpus.js';
import { agentRows, createLog, drawFeed, sourceRows } from './feed.js';

const COLOR = Object.fromEntries(FOLDERS.map(([id, , c]) => [id, c]));
const REGION = Object.fromEntries(FOLDERS.map(([id], i) => [id, i]));
const SECTION = { market: 'market', chain: 'chain', companies: 'companies', funding: 'funding', watchlist: 'watchlist', news: 'news' };
const plural = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;

export function createWorkspace({ $, h, background, companyHash, onPdf }) {
  let study = null, company = null, entries = [], all = [], sources = [], loading = false;
  const logs = new Map(), flying = new Map(); // a log for each study opened, and dots sent in from the feed
  let log = createLog(), tab = 'feed', cameFrom = '', flights = 0, dripTimer = 0;
  let filter = NO_FILTER, history = [], selected = null, chosen = null;
  let view = background.supported ? 'brain' : 'table';
  let rows = 'folder', cols = 'status', shown = 40, restart = false, sections = [], toastTimer = 0;

  const lit = () => entries.filter((e) => matches(e, filter));
  const byId = (id) => entries.find((e) => e.id === id);
  const dot = (e, extra = '') => h('i', { class: `dot ${e.status === 'blank' ? 'ring' : ''} ${extra}`, style: `--c:${COLOR[e.folder]}`, 'aria-hidden': 'true' });

  function setView(v, section) {
    view = v;
    document.body.dataset.view = study ? v : 'home';
    $('doc').hidden = v !== 'study' || Boolean(study?.world);
    $('agents-doc').hidden = v !== 'study' || !study?.world;
    if (v !== 'brain') fill(false);
    $('size').hidden = v !== 'brain';
    $('space').hidden = v === 'study';
    $('brain-stage').hidden = v !== 'brain';
    $('table').hidden = v !== 'table';
    background.setStage(study && v === 'brain' ? $('brain-stage') : null);
    drawNav();
    if (v !== 'study') draw();
    if (section) $(section)?.scrollIntoView();
    else window.scrollTo(0, 0);
  }
  // Hides the panels around the brain so it can use the whole window.
  function fill(on) {
    document.body.classList.toggle('filled', on);
    $('full').setAttribute('aria-pressed', String(on));
    $('full').textContent = on ? 'Show panels' : 'Fill the screen';
    background.zoom(0);
  }
  $('full').addEventListener('click', () => fill(!document.body.classList.contains('filled')));
  $('larger').addEventListener('click', () => background.zoom(1.2));
  $('smaller').addEventListener('click', () => background.zoom(1 / 1.2));
  function setFilter(next, { quiet = false } = {}) {
    history.push(filter);
    if (history.length > 30) history.shift();
    filter = { ...NO_FILTER, ...next };
    selected = null; chosen = null; shown = 40; tab = 'entries'; cameFrom = '';
    if (quiet) $('toast').replaceChildren(); else toast();
    draw();
  }
  const toggle = (key, id) => setFilter({ ...filter, [key]: filter[key].includes(id) ? filter[key].filter((x) => x !== id) : [...filter[key], id] });
  function toast(keepTimer = false) {
    const n = lit().length;
    $('toast').replaceChildren(h('span', {}, `Showing ${describe(filter)}: ${plural(n)}`), h('button', { type: 'button', onclick: undo }, 'Undo'));
    if (keepTimer) return;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').replaceChildren(), 8000);
  }
  function undo() {
    if (!history.length) return;
    filter = history.pop();
    selected = null; chosen = null;
    $('toast').replaceChildren();
    draw();
  }
  function select(id) {
    if (id && tab === 'feed') { cameFrom = 'feed'; tab = 'entries'; } else if (!id && cameFrom) { tab = cameFrom; cameFrom = ''; }
    selected = id; draw(); if (id) $('panel').scrollTop = 0; }

  /* Drawing */
  function drawNav() {
    const item = (label, on, fn) => h('button', { type: 'button', 'aria-current': on ? 'page' : null, onclick: fn }, label);
    $('nav').replaceChildren(
      h('button', { type: 'button', class: 'command', onclick: openPalette }, 'Search or command', h('kbd', {}, 'Ctrl K')),
      background.supported ? item('Brain', view === 'brain', () => setView('brain')) : '',
      item('Table', view === 'table', () => setView('table')),
      ...(study?.world ? [h('p', { class: 'nav-title' }, `Verticals ${study.verticals.length}`), h('div', { class: 'verticals' }, study.verticals.map((v) => h('a', { href: `#/${encodeURIComponent(v.slug)}` }, v.name)))]
        : [h('a', { href: '#/*' }, 'All verticals'), h('p', { class: 'nav-title' }, 'Full study')]),
      ...(study?.world ? [] : sections).map(([id, label]) => item(label, false, () => setView('study', id))),
      study && !study.world ? h('button', { type: 'button', class: 'pdf', onclick: onPdf }, 'Make study PDF') : '');
  }
  function draw() {
    if (!study || view === 'study') return;
    const on = lit();
    const ids = new Set(chosen ? chosen.ids : on.map((e) => e.id));
    const pick = selected && byId(selected);
    const links = pick ? related(pick, entries) : [];
    background.setEntries(entries.map((e) => ({ id: e.id, region: REGION[e.folder], color: COLOR[e.folder], kind: e.status === 'blank' ? 'ring' : 'solid', lit: ids.has(e.id) || links.includes(e), fly: flying.get(e.id) })),
      { palette: FOLDERS.map(([, , c]) => c), dim: isFiltered(filter) || Boolean(pick), selected: pick?.id ?? null, links: links.map((e) => e.id), restart });
    restart = false;
    keepFocus($('folders'), drawFolders);
    drawTime();
    if (view === 'table') drawTable(on);
    keepFocus($('panel'), () => drawPanel(on, pick, links));
  }
  // Redrawing replaces the buttons, so put keyboard focus and scroll position back.
  function keepFocus(box, render) {
    const list = () => [...box.querySelectorAll('button, a, select')];
    const at = list().indexOf(document.activeElement), key = document.activeElement?.dataset?.k, top = box.scrollTop;
    render();
    box.scrollTop = top;
    if (at >= 0) ((key && box.querySelector(`[data-k="${CSS.escape(key)}"]`)) || list()[Math.min(at, list().length - 1)])?.focus({ preventScroll: true });
  }
  function drawFolders() {
    const base = entries.filter((e) => matches(e, { ...filter, folders: [] }));
    const byStatus = entries.filter((e) => matches(e, { ...filter, statuses: [] }));
    $('folders').replaceChildren(
      h('h3', {}, 'Folders', h('span', {}, loading ? 'loading live results' : '')),
      h('ul', {}, FOLDERS.filter(([id]) => entries.some((e) => e.folder === id)).map(([id, name]) => h('li', {}, h('button', { type: 'button', 'data-k': `f:${id}`, 'aria-pressed': String(filter.folders.includes(id)), class: filter.folders.length && !filter.folders.includes(id) ? 'off' : '', onclick: () => toggle('folders', id) },
        h('i', { class: 'dot', style: `--c:${COLOR[id]}`, 'aria-hidden': 'true' }), h('span', {}, name), h('b', {}, String(base.filter((e) => e.folder === id).length)))))),
      h('div', { class: 'chips' }, STATUSES.map(([id, name]) => h('button', { type: 'button', 'aria-pressed': String(filter.statuses.includes(id)), onclick: () => toggle('statuses', id) },
        h('i', { class: `dot ${id === 'blank' ? 'ring' : ''}`, style: '--c:#fff', 'aria-hidden': 'true' }), `${name} ${byStatus.filter((e) => e.status === id).length}`))));
  }
  function drawTime() {
    const t = timeline(entries.filter((e) => matches(e, { ...filter, from: '', to: '' })));
    if (!t.bins.length) { $('time').replaceChildren(h('p', { class: 'hint' }, 'The timeline fills in as dated entries arrive.')); return; }
    const top = Math.max(...t.bins.map((b) => b.count));
    const inside = (p) => !filter.from || (p >= filter.from.slice(0, p.length) && p <= filter.to.slice(0, p.length));
    const range = (a, b) => { const [from, to] = a <= b ? [a, b] : [b, a]; setFilter({ ...filter, from, to }); };
    let start = null;
    const periodAt = (ev) => document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('[data-period]')?.dataset.period;
    const bars = h('div', { class: 'bars', onpointerdown: (ev) => { start = periodAt(ev); }, onpointerup: (ev) => { const end = periodAt(ev); if (start && end && end !== start) range(start, end); start = null; } },
      t.bins.map((b) => h('button', { type: 'button', 'data-period': b.period, class: inside(b.period) ? '' : 'off', title: `${b.period}: ${plural(b.count)}`, 'aria-label': `${b.period}, ${plural(b.count)}`,
        onclick: () => (filter.from === b.period && filter.to === b.period ? setFilter({ ...filter, from: '', to: '' }) : range(b.period, b.period)) },
      h('i', { style: `height:${b.count ? Math.max(6, b.count / top * 100) : 0}%` }))));
    $('time').replaceChildren(bars, h('div', { class: 'ends' }, h('span', {}, t.bins[0].period), h('span', {}, filter.from ? (filter.from === filter.to ? filter.from : `${filter.from} to ${filter.to}`) : 'Click or drag to pick a period'), h('span', {}, t.bins.at(-1).period)));
  }
  function drawTable(on) {
    const p = pivot(on, rows, cols, study);
    const axis = (label, value, other, set) => h('label', {}, label, h('select', { onchange: (e) => { set(e.target.value); draw(); } },
      Object.entries(AXES).filter(([k]) => k !== other && (study.world || k !== 'vertical')).map(([k, name]) => h('option', { value: k, selected: k === value }, name))));
    $('table').replaceChildren(
      h('div', { class: 'axes' }, h('h2', {}, `${AXES[rows]} by ${AXES[cols].toLowerCase()}`), axis('Down the side', rows, cols, (v) => { rows = v; }), axis('Across the top', cols, rows, (v) => { cols = v; })),
      on.length ? h('div', { class: 'scroll' }, h('table', { class: 'dots' }, h('thead', {}, h('tr', {}, h('td'), p.cols.map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, p.rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, r.title), r.cells.map((cell, i) => h('td', {}, cell.length ? h('button', { type: 'button', 'aria-label': `${r.title}, ${p.cols[i]}: ${plural(cell.length)}`,
          onclick: () => { tab = 'entries'; cameFrom = ''; chosen = { ids: cell.map((e) => e.id), label: `${r.title}, ${p.cols[i]}` }; selected = null; shown = 40; draw(); } },
        cell.slice(0, 72).map((e) => dot(e)), cell.length > 72 ? h('span', { class: 'count' }, `+${cell.length - 72}`) : '') : ''))))))) : h('p', { class: 'hint' }, 'Nothing matches. Clear the filter to see every entry.'));
  }
  const rowFor = (e) => h('li', {}, h('button', { type: 'button', 'data-k': `e:${e.id}`, onclick: () => select(e.id) }, dot(e), h('span', {}, e.title, h('small', {}, [statusName(e.status), e.date].filter(Boolean).join(', ')))));
  // Lets waiting items into the brain a few at a time. With motion paused they all appear at once.
  function drip() {
    clearTimeout(dripTimer);
    if (!study || !log.queue.length) return;
    dripTimer = setTimeout(() => {
      const n = background.moving() && !document.hidden ? Math.ceil(log.queue.length / 36) : Infinity;
      const before = log.queue.map((x) => x.id);
      log.reveal(all, n);
      const waiting = new Set(log.queue.map((x) => x.id));
      for (const id of before) if (!waiting.has(id)) flying.set(id, ++flights);
      entries = all.filter((e) => !waiting.has(e.id));
      draw(); drip();
    }, 300);
  }
  function tabs() {
    const one = (id, label) => h('button', { type: 'button', 'data-k': `tab:${id}`, 'aria-pressed': String(tab === id), onclick: () => { tab = id; cameFrom = ''; selected = null; if (id === 'feed') chosen = null; draw(); $('panel').scrollTop = 0; } }, label);
    return h('div', { class: 'tabs' }, one('feed', 'Live feed'), one('entries', 'Entries'));
  }
  function drawPanel(on, pick, links) {
    if (tab === 'feed') {
      $('panel').replaceChildren(tabs(), ...drawFeed({ h, dot, log, rows: sourceRows(sources), agents: agentRows(sourceRows(sources), AGENTS), world: study.world, entries,
        cited: new Set(entries.filter((e) => e.status !== 'lead').flatMap((e) => e.urls)).size,
        onSelect: select, onSource: (label) => setFilter({ text: label }), onCited: () => setFilter({ statuses: ['verified'] }) }));
      return;
    }
    if (pick) {
      const own = pick.companies.map((id) => study.companies.find((c) => c.id === id)).filter(Boolean);
      $('panel').replaceChildren(tabs(),
        h('button', { type: 'button', class: 'back', onclick: () => select(null) }, cameFrom === 'feed' ? 'Back to live feed' : 'Back to list'),
        h('p', { class: 'where' }, dot(pick), folderName(pick.folder)),
        h('h2', {}, pick.title),
        h('p', { class: pick.detail ? '' : 'hint' }, pick.detail || (pick.status === 'blank' ? 'Nothing entered yet.' : 'No further detail.')),
        h('dl', {}, [['Vertical', pick.vertical], ['Status', statusName(pick.status)], ['Date', pick.date], ['Source', pick.urls.length > 1 ? '' : pick.source]].filter(([, v]) => v).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
        pick.urls.length > 1 ? [h('h3', {}, `Sources ${pick.urls.length}`), h('ul', { class: 'cites' }, pick.urls.map((u) => h('li', {}, h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, new URL(u).hostname.replace(/^www\./, '')))))] : '',
        h('div', { class: 'actions' },
          pick.url && pick.urls.length < 2 ? h('a', { href: pick.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open source page') : '',
          pick.slug === AGENT_SLUG ? '' : study.world ? h('a', { href: `#/${encodeURIComponent(pick.slug)}` }, `Open the ${pick.vertical} study`)
            : h('button', { type: 'button', onclick: () => setView('study', SECTION[pick.folder] ?? 'signals') }, 'Show in full study'),
          own.filter((c) => c !== company).map((c) => h('a', { href: companyHash(c) }, `Study ${c.name}`))),
        h('h3', {}, `Connected entries ${links.length}`),
        links.length ? h('ul', { class: 'entries' }, links.map(rowFor)) : h('p', { class: 'hint' }, 'Entries connect when they are about the same company or share a source page.'));
      return;
    }
    const list = chosen ? chosen.ids.map(byId).filter(Boolean) : on;
    $('panel').replaceChildren(tabs(),
      h('h2', {}, chosen ? chosen.label : isFiltered(filter) ? describe(filter).replace(/^./, (c) => c.toUpperCase()) : 'Everything'),
      h('p', { class: 'hint' }, plural(list.length)),
      chosen || isFiltered(filter) ? h('button', { type: 'button', class: 'back', onclick: () => (chosen ? (chosen = null, draw()) : setFilter(NO_FILTER, { quiet: true })) }, chosen ? 'Back to list' : 'Clear filter') : '',
      h('ul', { class: 'entries' }, list.slice(0, shown).map(rowFor)),
      list.length > shown ? h('button', { type: 'button', onclick: () => { shown += 60; draw(); } }, `Show ${Math.min(60, list.length - shown)} more`) : '');
  }

  /* Search and commands */
  function run(text) {
    const c = parseCommand(text);
    $('palette').close();
    if (c.view === 'table') { if (c.rows) { rows = c.rows; cols = c.cols; } if (view !== 'table') setView('table'); }
    else if (view === 'study') setView(background.supported ? 'brain' : 'table');
    setFilter(c.filter);
  }
  const SUGGEST = ['What is blank', 'Unverified', 'Funding', 'News', 'Table of folder by status', 'Table of company by status', 'Table of folder by month'];
  function drawPalette() {
    const q = $('command').value.trim();
    const hits = q ? entries.filter((e) => matches(e, { ...NO_FILTER, text: q })).slice(0, 8) : [];
    $('results').replaceChildren(
      ...(q ? [h('li', {}, h('button', { type: 'button', onclick: () => run(q) }, `Light up ${describe(parseCommand(q).filter)}`))] : []),
      ...hits.map((e) => h('li', {}, h('button', { type: 'button', onclick: () => { $('palette').close(); if (view === 'study') setView(background.supported ? 'brain' : 'table'); select(e.id); } }, dot(e), e.title))),
      ...(q ? [] : SUGGEST.map((s) => h('li', {}, h('button', { type: 'button', onclick: () => run(s) }, s)))));
    if (q && parseCommand(q).view === 'table') $('results').firstChild.firstChild.textContent = 'Open this table';
  }
  function openPalette() {
    if (!study || $('palette').open) return;
    $('command').value = '';
    drawPalette();
    $('palette').showModal();
  }
  $('command').addEventListener('input', drawPalette);
  $('command-form').addEventListener('submit', (e) => { e.preventDefault(); if ($('command').value.trim()) run($('command').value); });
  $('palette').addEventListener('click', (e) => { if (e.target === $('palette')) $('palette').close(); });
  $('palette').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [$('command'), ...$('results').querySelectorAll('button')];
    all[(all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus();
  });
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { if (study) { e.preventDefault(); openPalette(); } }
    else if (e.key === 'Escape' && selected && !$('palette').open) select(null);
    else if (e.key === 'Escape' && !$('palette').open && document.body.classList.contains('filled')) fill(false);
  });

  /* Pointing at the brain */
  const stage = $('brain-stage');
  let drag = null;
  const tip = (hit) => {
    const e = hit && byId(hit.id);
    $('tip').hidden = !e;
    stage.style.cursor = e ? 'pointer' : 'grab';
    if (!e) return;
    const r = stage.getBoundingClientRect();
    $('tip').replaceChildren(dot(e), e.title);
    $('tip').style.left = `${Math.min(Math.max(hit.x - r.left, 110), r.width - 110)}px`;
    $('tip').style.top = `${hit.y - r.top - 14}px`;
  };
  stage.addEventListener('wheel', (e) => { if (innerWidth <= 900) return; e.preventDefault(); background.zoom(Math.exp(-e.deltaY * 0.0012)); tip(null); }, { passive: false });
  stage.addEventListener('pointerenter', () => background.hold(true));
  stage.addEventListener('pointerleave', () => { background.hold(false); drag = null; tip(null); });
  stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: 0 }; });
  stage.addEventListener('pointermove', (e) => {
    if (drag && e.buttons) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 4) { background.turn(dx, dy); tip(null); return; }
    }
    tip(background.pick(e.clientX, e.clientY));
  });
  stage.addEventListener('pointerup', (e) => {
    if (drag && drag.moved <= 4) { const hit = background.pick(e.clientX, e.clientY); if (hit || selected) select(hit?.id ?? null); }
    drag = null;
  });

  return {
    sections(list) { sections = list; drawNav(); },
    update(nextStudy, nextCompany, leads, nextSources) {
      const newStudy = nextStudy.slug !== study?.slug;
      const companyChanged = newStudy || nextCompany?.id !== company?.id;
      if (newStudy && Boolean(nextStudy.world) !== Boolean(study?.world)) { rows = nextStudy.world ? 'vertical' : 'folder'; cols = nextStudy.world ? 'folder' : 'status'; }
      if (newStudy && nextStudy.world && view === 'study') view = background.supported ? 'brain' : 'table';
      study = nextStudy; company = nextCompany; sources = nextSources;
      loading = sources.some((s) => s.state === 'loading');
      if (newStudy) { if (!logs.has(study.slug)) logs.set(study.slug, createLog()); log = logs.get(study.slug); tab = 'feed'; cameFrom = ''; }
      all = study.entries ?? buildEntries(study, leads);
      const newest = log.events[0];
      log.update(all, sources, Date.now());
      for (const e of log.events) { if (e === newest) break; if (e.type === 'saved') flying.set(e.id, ++flights); }
      const waiting = new Set(log.queue.map((x) => x.id));
      entries = all.filter((e) => !waiting.has(e.id));
      if (selected && !byId(selected)) selected = null;
      if (newStudy) { restart = true; history = []; $('toast').replaceChildren(); }
      if (companyChanged) {
        selected = null; chosen = null; shown = 40;
        filter = company ? { ...NO_FILTER, text: company.name } : NO_FILTER;
        if (company) { history = [NO_FILTER]; toast(); }
      }
      if (!companyChanged && $('toast').childElementCount) toast(true);
      if (newStudy) setView(view); else draw();
      drip();
    },
    home() { fill(false); clearTimeout(dripTimer); study = null; company = null; document.body.dataset.view = 'home'; background.setStage(null); },
  };
}
