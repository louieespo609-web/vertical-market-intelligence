// The live feed: what each source has sent, when it arrived, and which dots are still on their way.
// Only real arrivals are listed. Items that come in together are shown one after another so they can be followed.
const clock = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const short = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const savedKey = (e) => [e.slug, e.folder, e.title, e.detail, e.status, e.urls.join(' ')].join('|');
const isSaved = (e) => e.status === 'verified' || e.status === 'unverified';

// One row per source, joining its searches for the vertical and for the company.
export function sourceRows(sources) {
  const rows = new Map();
  for (const s of sources) {
    const r = rows.get(s.id) ?? { id: s.id, label: s.label, count: 0, at: 0, states: [], error: '', reading: '' };
    if (s.state === 'loading' || s.asking) r.reading = s.vertical || s.q || '';
    r.count += s.count; r.at = Math.max(r.at, s.at || 0); r.states.push(s.state); r.error ||= s.error || '';
    rows.set(s.id, r);
  }
  // A source counts as failed only when every search failed. Partial failures are counted beside it.
  return [...rows.values()].map(({ states, ...r }) => ({ ...r, failures: states.filter((x) => x === 'failed').length,
    state: ['ok', 'loading', 'failed'].find((x) => states.includes(x)) ?? 'ok' }));
}
// Groups the sources under the agent that reads them.
export function agentRows(rows, agents) {
  return agents.map((a) => {
    const own = rows.filter((r) => a.sources.includes(r.id)), busy = own.find((r) => r.reading);
    return { id: a.id, label: a.label, rows: own, count: own.reduce((n, r) => n + r.count, 0), at: Math.max(0, ...own.map((r) => r.at)),
      doing: busy ? { source: busy.label, on: busy.reading } : null };
  }).filter((a) => a.rows.length);
}

export function createLog() {
  let known = null;
  const seen = new Set(), checks = new Map();
  const log = { queue: [], events: [] };
  const push = (e) => { log.events.unshift(e); if (log.events.length > 200) log.events.pop(); };
  // Notes what is new since the last call. Results wait in the queue until reveal() lets them in.
  log.update = (entries, sources, now) => {
    const arrived = new Set();
    for (const e of entries) if (e.status === 'lead' && !seen.has(e.id)) { seen.add(e.id); arrived.add(`${e.source}|${e.vertical ?? ''}`); log.queue.push({ id: e.id, at: now }); }
    const saved = new Set(entries.filter(isSaved).map(savedKey));
    if (known) for (const e of entries) if (isSaved(e) && !known.has(savedKey(e))) push({ type: 'saved', id: e.id, title: e.title, vertical: e.vertical, folder: e.folder, label: e.source || 'no source yet', at: now });
    known = saved;
    for (const s of sources) {
      const key = `${s.id}|${s.q}`;
      if (!s.at || checks.get(key) === s.at) continue;
      checks.set(key, s.at);
      if (s.state === 'failed') push({ type: 'failed', title: s.error || 'Did not answer.', label: s.label, at: s.at });
      else if (s.state === 'ok' && !arrived.has(`${s.label}|${s.vertical ?? ''}`)) push({ type: 'check', title: `Checked “${s.q}”: nothing new`, label: s.label, at: s.at });
    }
  };
  log.reveal = (entries, n) => {
    let left = n;
    while (left > 0 && log.queue.length) {
      const { id, at } = log.queue.shift();
      const e = entries.find((x) => x.id === id);
      if (!e) { seen.delete(id); continue; } // the search changed before it was shown
      push({ type: 'item', id, title: e.title, vertical: e.vertical, folder: e.folder, label: e.source, at });
      left--;
    }
  };
  return log;
}

export function drawFeed({ h, dot, log, rows, agents, world, cited, entries, onSelect, onSource, onCited }) {
  const has = new Set(entries.map((e) => e.id));
  const working = rows.filter((r) => r.state === 'ok' || r.state === 'loading').length;
  const newest = log.events.find((e) => e.type === 'item' || e.type === 'saved');
  const checked = Math.max(0, ...rows.map((r) => r.at));
  const line = log.queue.length ? `${log.queue.length} more on the way in`
    : agents.some((a) => a.doing) ? `${agents.filter((a) => a.doing).length} of ${agents.length} agents reading now`
      : newest ? `Up to date. Last arrival ${short(newest.at)}, last check ${short(checked)}.` : 'Nothing has arrived yet.';
  const status = (r) => (r.state === 'ok' ? (r.failures ? `${r.failures} failed` : short(r.at)) : { loading: 'loading', failed: 'failed' }[r.state]);
  return [
    h('p', { class: 'live' }, h('i', { class: log.queue.length || rows.some((r) => r.reading) ? 'pulse on' : 'pulse', 'aria-hidden': 'true' }), line),
    h('h3', {}, 'Agents', h('span', {}, `${working} of ${rows.length} sources connected`)),
    h('ul', { class: 'agents' }, agents.map((a) => h('li', {},
      h('p', { class: a.doing ? 'on' : '' }, h('strong', {}, a.label), h('b', {}, a.count.toLocaleString('en-US')),
        h('small', {}, a.doing ? `Reading ${a.doing.source} on ${a.doing.on}` : a.id === 'inbox' ? 'Checking for deliveries' : world ? 'Between searches' : 'Watching')),
      h('ul', { class: 'sources' }, a.rows.map((r) => h('li', { class: r.state }, h('button', { type: 'button', 'data-k': `s:${r.id}`, title: r.error || null, disabled: r.count === 0, onclick: () => onSource(r.label) },
        h('span', {}, r.label), h('b', {}, String(r.count)), h('small', {}, status(r))))))))),
    h('ul', { class: 'sources' },
      h('li', {}, h('button', { type: 'button', 'data-k': 'cited', onclick: onCited }, h('span', {}, 'Pages cited in saved facts'), h('b', {}, String(cited)), h('small', {}, 'saved')))),
    h('h3', {}, 'Arrivals', h('span', {}, 'newest first')),
    log.events.length ? h('ol', { class: 'arrivals' }, log.events.slice(0, 80).map((e) => {
      const body = [h('small', {}, h('time', {}, clock(e.at)), ' ', e.type === 'saved' ? `Saved from ${e.label}` : e.label, e.vertical ? `, ${e.vertical}` : ''), h('span', {}, e.title)];
      return h('li', { class: e.type }, e.folder ? h('button', { type: 'button', 'data-k': `e:${e.id}`, disabled: !has.has(e.id), onclick: () => onSelect(e.id) }, dot(e), h('span', {}, body)) : h('div', {}, body));
    })) : h('p', { class: 'hint' }, 'Items appear here as sources answer.'),
    h('p', { class: 'hint' }, world ? 'The agents take turns through every vertical while this page is on screen, then check each one again after an hour.'
      : 'Each source is checked again every 15 minutes while this page is open.'),
  ];
}
