// News and outside data for the open study. Nothing here is saved unless the user presses a button.
import { addRound, isBlank, setFact, today } from './core.js';
import { AGENTS, ALL, NEWS, VERTICAL_SIGNALS, about, mergeNews, parseEntity, parseFiling, parseLabels, rankByName } from './sources.js';
import { matcher, sectionsFor } from './papers.js';
import { relevant, suits } from './relevance.js';
import { AGENT_SLUG } from './inbox.js';

const results = new Map();
const entities = new Map();
const MINUTE = 60 * 1000;
// How often a source is checked again, to stay within free limits.
const every = (world) => (world ? 60 : 15) * MINUTE;
const due = (id, r, world) => Date.now() - r.at > (r.state === 'failed' ? 2 * MINUTE : every(world)); // a failed search is tried again sooner
const PAUSE = { news: 2500, data: 4000, reports: 3000, books: 3000 }; // rest between one agent's searches
const lanes = new Map(); // services that refuse two searches at once
let redraw = 0;

// Asks the app's own server, which knows each source's address.
export async function request(id, q) {
  const res = await fetch(`/api/source?id=${encodeURIComponent(id)}&q=${encodeURIComponent(q)}`, { headers: { 'X-Vertical-Study': '1' } });
  const text = await res.text();
  if (res.ok) return text;
  let body = {};
  try { body = JSON.parse(text); } catch { /* keep the general message */ }
  throw new Error(body.error || 'Did not answer.');
}

export function createLive({ $, h, money, tag, save, notice, onHeadlines, onItems, connected, inbox }) {
  let view = null; // { study, company, terms } or { world: studies }

  function get(id, q) {
    const key = `${id}|${q}`;
    let r = results.get(key);
    if (!r) {
      r = { state: 'loading', items: [] };
      results.set(key, r);
      ask(id, q, r);
    }
    return r;
  }
  // A paper has one feed per section. A section that fails is skipped as long as another one answers.
  async function readPaper(id, q) {
    const isCompany = q === view?.company?.name;
    const got = await Promise.allSettled(sectionsFor(id, isCompany ? view.terms : q).map((section) => request(id, section).then(ALL[id].parse)));
    if (got.every((x) => x.status === 'rejected')) throw got[0].reason;
    return mergeNews(got.map((x) => x.value ?? [])).filter(matcher(q, isCompany)).slice(0, 15);
  }
  // A failed check keeps the items from the last good one.
  function ask(id, q, r) {
    r.asking = true;
    const isCompany = q === view?.company?.name;
    let first = Promise.resolve();
    if (id.startsWith('crossref')) first = lanes.get('crossref') ?? first;
    const sent = first.then(() => (ALL[id].paper ? readPaper(id, q) : request(id, q)));
    if (id.startsWith('crossref')) lanes.set('crossref', sent.catch(() => {}).then(() => new Promise((done) => setTimeout(done, 1000))));
    return sent.then((text) => {
      const items = ALL[id].paper ? text : ALL[id].parse(JSON.parse(text));
      r.items = isCompany ? items : relevant(id, q, ALL[id].about ? items.filter((x) => about(x.title, q)) : items).slice(0, 15);
      r.state = 'ok'; r.error = '';
    })
      .catch((e) => { r.state = 'failed'; r.error = e instanceof SyntaxError ? 'Sent a reply that could not be read.' : e.message; })
      .finally(() => { r.asking = false; r.at = Date.now(); schedule(); });
  }
  const current = () => {
    const wanted = new Set([view.terms, view.company?.name]);
    return [...results].map(([k, r]) => ({ id: k.slice(0, k.indexOf('|')), q: k.slice(k.indexOf('|') + 1), r })).filter((x) => wanted.has(x.q));
  };
  setInterval(() => {
    if (!view || view.world || document.hidden) return;
    current().filter(({ id, r }) => !r.asking && due(id, r, false)).slice(0, 2).forEach(({ id, q, r }) => ask(id, q, r));
  }, 20000);

  /* All verticals: each agent works through every study by itself, one search at a time. */
  const termsOf = (s) => s.searchTerms || s.name;
  const workers = AGENTS.map((a) => ({ ...a, busy: false, next: 0 }));
  const jobs = (w) => view.world.flatMap((s) => w.sources.filter((id) => (NEWS[id] || VERTICAL_SIGNALS[id])
    && suits(id, s)).map((id) => ({ id, q: termsOf(s), s })));
  function nextJob(w) {
    const list = jobs(w).map((j) => ({ ...j, r: results.get(`${j.id}|${j.q}`) }));
    return list.find((j) => !j.r) ?? list.filter((j) => !j.r.asking && due(j.id, j.r, true)).sort((a, b) => a.r.at - b.r.at)[0];
  }
  setInterval(() => {
    if (!view?.world || document.hidden) return;
    for (const w of workers) {
      if (w.busy || Date.now() < w.next) continue;
      const job = nextJob(w);
      if (!job) continue;
      let r = job.r;
      if (!r) { r = { state: 'loading', items: [] }; results.set(`${job.id}|${job.q}`, r); }
      w.busy = true;
      ask(job.id, job.q, r).then(() => { w.busy = false; w.next = Date.now() + (r.state === 'failed' ? 4 : 1) * PAUSE[w.id]; });
      schedule();
    }
  }, 500);
  function drawWorld() {
    const leads = {}, sources = [], titles = [];
    for (const w of workers) {
      for (const { id, q, s } of jobs(w)) {
        const r = results.get(`${id}|${q}`);
        if (!r) continue;
        (leads[s.slug] ??= []).push(...r.items.map((item) => ({ source: id, sourceLabel: ALL[id].label, field: s.name, item })));
        sources.push({ id, q, vertical: s.name, label: ALL[id].label, state: r.state, asking: r.asking, count: r.items.length, at: r.at, error: r.error });
        if (NEWS[id]) titles.push(...r.items.slice(0, 4).map((x) => x.title));
      }
    }
    // What your own agents sent goes to the study its topic names. The rest only appears in the joined brain.
    const sent = inbox(), by = new Map();
    for (const item of sent.items) {
      (leads[item.slug || AGENT_SLUG] ??= []).push({ source: 'inbox', sourceLabel: ALL.inbox.label, field: item.field, item });
      by.set(item.field, (by.get(item.field) ?? 0) + 1);
    }
    for (const [name, count] of by) sources.push({ id: 'inbox', q: name, vertical: name, label: ALL.inbox.label, state: 'ok', count, at: sent.at, error: '' });
    titles.unshift(...sent.items.slice(0, 8).map((x) => x.title));
    onHeadlines(titles);
    onItems(leads, sources);
  }
  function schedule() {
    clearTimeout(redraw);
    redraw = setTimeout(draw, 80);
  }
  function retry(match) {
    for (const [k, r] of results) if (match(k, r)) results.delete(k);
    draw();
  }

  const ext = (x) => !x.url ? h('span', {}, x.title) : h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.title);
  const meta = (x) => h('span', { class: 'meta' }, [x.publisher, x.date, x.amount != null && money(x.amount)].filter(Boolean).join(', '));

  function newsColumn(title, q) {
    const got = Object.keys(NEWS).map((id) => [id, get(id, q)]);
    const items = mergeNews(got.map(([, r]) => r.items)).slice(0, 15);
    const loading = got.some(([, r]) => r.state === 'loading');
    return { items, el: h('div', {}, h('h3', {}, title),
      items.length ? h('ul', { class: 'feed' }, items.map((x) => h('li', {}, ext(x), meta(x), x.detail && h('span', { class: 'detail' }, x.detail))))
        : h('p', { class: 'hint' }, loading ? 'Looking for headlines' : 'No headlines found in the connected sources.')) };
  }
  function sourceStatus(q) {
    const text = { loading: 'loading', ok: 'connected', failed: 'failed' };
    return h('ul', { class: 'status' }, Object.entries(NEWS).map(([id, s]) => {
      const r = get(id, q);
      return h('li', { class: r.state }, `${s.label}: ${r.state === 'failed' ? r.error : text[r.state]}`);
    }));
  }
  function group(id, q, body) {
    const r = get(id, q);
    const count = r.state === 'ok' ? String(r.items.length) : { loading: 'loading', failed: 'failed' }[r.state];
    const open = openGroups.has(id);
    const el = h('details', { open }, h('summary', {}, ALL[id].label, ' ', h('span', { class: 'count' }, count)),
      r.state === 'failed' ? h('p', { class: 'hint' }, `${r.error} `, h('button', { type: 'button', onclick: () => retry((k) => k === `${id}|${q}`) }, 'Try again'))
        : r.state === 'ok' && !r.items.length ? h('p', { class: 'hint' }, 'Nothing found.')
          : h('ul', { class: 'feed' }, (body ?? plain)(r.items)));
    el.addEventListener('toggle', () => (el.open ? openGroups.add(id) : openGroups.delete(id)));
    return el;
  }
  const openGroups = new Set(['wikipedia', 'sec', 'wikidata']);
  const plain = (items) => items.map((x) => h('li', {}, ext(x), meta(x), x.detail && h('span', { class: 'detail' }, x.detail)));
  const similar = (x) => (x.exact ? null : h('span', { class: 'tag unverified' }, 'Not an exact name match. May be another company, or an investor’s fund that bought its shares.'));

  /* SEC filings */
  const secRows = (items) => rankByName(items, view.company.name).slice(0, 10).map((x) => {
    const saved = view.study.funding.some((r) => r.company === view.company && r.source === x.url);
    return h('li', {}, ext(x), meta(x), h('span', { class: 'detail' }, x.detail), similar(x),
      saved ? h('span', { class: 'tag verified' }, 'In funding timeline')
        : h('button', { type: 'button', onclick: (e) => addFiling(e.currentTarget, x) }, `This is ${view.company.name}, add it`));
  });
  async function addFiling(button, x) {
    const { study, company } = view;
    button.disabled = true;
    try {
      if (study.fundingBroken) throw new Error('Fix funding.json first, then add this filing.');
      let detail = { sold: null, firstSale: '' };
      let note = '';
      if (connected().contactEmail) {
        try { detail = parseFiling(await request('sec-filing', x.filing)); } catch (e) { note = ` The amount is blank because the filing could not be opened: ${e.message}`; }
      } else note = ' The amount is blank because no contact email is set. Open the filing to read it.';
      const round = { companyId: company.id, round: x.detail === 'Amended filing' ? 'SEC Form D, amended' : 'SEC Form D', date: detail.firstSale || x.date, amountUsd: detail.sold, investors: [], source: x.url, checked: today() };
      await save(study, 'funding.json', study.fundingText, addRound(study.fundingText, round));
      notice(`Filing added to the funding timeline.${note}`);
    } catch (e) { button.disabled = false; notice(e.message, null, true); }
  }

  /* Wikidata facts */
  const FACTS = { description: 'What it does', website: 'Website', founded: 'Founded', hq: 'Headquarters', leadership: 'Leadership' };
  const wikidataRows = (items) => items.map((x) => {
    const e = entities.get(x.qid);
    return h('li', {}, ext(x), h('span', { class: 'detail' }, x.detail),
      !e ? h('button', { type: 'button', onclick: () => openEntity(x.qid) }, 'Show facts')
        : e.state === 'loading' ? h('span', { class: 'hint' }, 'Loading facts')
          : e.state === 'failed' ? h('span', { class: 'hint' }, e.error)
            : h('dl', { class: 'found' }, Object.entries(FACTS).map(([key, label]) => {
              const value = e.facts[key];
              if (!value) return null;
              const filled = !isBlank(view.company.facts[key].value);
              return h('div', {}, h('dt', {}, label), h('dd', {}, value, ' ',
                filled ? h('span', { class: 'count' }, 'Already filled in') : h('button', { type: 'button', onclick: (ev) => useFact(ev.currentTarget, key, value, x.url) }, 'Use')));
            })));
  });
  async function openEntity(qid) {
    const slot = { state: 'loading' };
    entities.set(qid, slot);
    draw();
    try {
      const f = parseEntity(JSON.parse(await request('wikidata-entity', qid)), qid);
      const ids = [...new Set([...f.hq, ...f.leadership])];
      const names = ids.length ? parseLabels(JSON.parse(await request('wikidata-labels', ids.join('|')))) : {};
      const named = (list) => list.map((id) => names[id]).filter(Boolean).join(', ');
      slot.facts = { ...f, hq: named(f.hq), leadership: named(f.leadership) };
      slot.state = 'ok';
    } catch (e) { slot.state = 'failed'; slot.error = e.message; }
    draw();
  }
  async function useFact(button, key, value, url) {
    const { study, company } = view;
    button.disabled = true;
    try {
      // Anyone can edit Wikidata, so the checked date stays empty and the fact stays unverified.
      await save(study, 'companies.json', study.companiesText, setFact(study.companiesText, company.id, key, { value, source: url, checked: '' }));
      notice(`${FACTS[key]} saved as unverified. Check it, then add a checked date in companies.json.`);
    } catch (e) { button.disabled = false; notice(e.message, null, true); }
  }

  function draw() {
    if (!view) return;
    if (view.world) { drawWorld(); return; }
    const { study, company, terms } = view;
    const c = connected();
    const all = inbox(), sent = all.items.filter((x) => x.slug === study.slug);
    const columns = [newsColumn(`On ${terms}`, terms)];
    if (company) columns.unshift(newsColumn(`On ${company.name}`, company.name));
    $('news-body').replaceChildren(
      sourceStatus(terms),
      c.settingsError ? h('p', { class: 'warn' }, 'settings.json is not valid JSON, so its settings are not being used. Open it and check the commas and quotes.') : '',
      h('div', { class: company ? 'pair' : '' }, columns.map((x) => x.el)));
    $('signals-body').replaceChildren(
      h('div', { class: company ? 'pair' : '' },
        company ? h('div', {}, h('h3', {}, company.name), group('wikidata', company.name, wikidataRows),
          group('contracts', company.name, (items) => plain(items)), group('trials-company', company.name)) : null,
        h('div', {}, h('h3', {}, terms), sent.length ? h('details', { open: true }, h('summary', {}, ALL.inbox.label, ' ', h('span', { class: 'count' }, String(sent.length))), h('ul', { class: 'feed' }, plain(sent))) : '',
          Object.keys(VERTICAL_SIGNALS).filter((id) => suits(id, study)).map((id) => group(id, terms)))));
    onHeadlines(columns.flatMap((x) => x.items).map((x) => x.title));
    const now = current();
    onItems([...sent.map((item) => ({ source: 'inbox', sourceLabel: ALL.inbox.label, item })), ...now.flatMap(({ id, r }) => r.items.map((item) => ({ source: id, sourceLabel: ALL[id].label, item })))],
      [...now.map(({ id, q, r }) => ({ id, q, label: ALL[id].label, state: r.state, asking: r.asking, count: r.items.length, at: r.at, error: r.error })),
        ...(sent.length ? [{ id: 'inbox', q: study.name, label: ALL.inbox.label, state: 'ok', count: sent.length, at: all.at, error: '' }] : [])]);
  }
  return {
    show(study, company, terms) { view = study ? { study, company, terms } : null; draw(); },
    showAll(studies) { view = { world: studies }; draw(); },
    redraw: draw,
  };
}
