import {
  COMPANY_FIELDS, UNKNOWN, addCompany, applyFilters, crossReference, evidence, factStatus, groupByStage, isBlank,
  newStudyFiles, norm, parseStudy, recordStatus, researchBrief, safeUrl, slugify, sourcesOf, today,
} from './core.js';
import { STALE_DAYS, isStale } from './insight.js';
import { PAGES, createPages } from './pages.js';
import { joinStudies } from './corpus.js';
import { createLive } from './live.js';
import { startBackground } from './brain.js';
import { AGENT_SLUG, agentBrief, agentEntries, readDelivery, readInbox, sortInbox } from './inbox.js';
import { createWorkspace } from './workspace.js';

const $ = (id) => document.getElementById(id);
// Builds page elements. Text is always inserted as text, so data files cannot inject code.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}
const money = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(n);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

let state = { dataDir: '', studies: [], connected: {} };
let lastPayload = '';
let study = null;
let company = null;
let world = false; // the view that joins every study

/* Loading and saving */
async function load() {
  const res = await fetch('/api/all');
  if (!res.ok) throw new Error('The data files could not be loaded.');
  const text = await res.text();
  if (text === lastPayload) return false;
  lastPayload = text;
  const data = JSON.parse(text);
  state = { connected: data.connected ?? {}, dataDir: data.dataDir, studies: data.studies.map((s) => parseStudy(s.slug, s.files)).sort((a, b) => a.name.localeCompare(b.name)) };
  return true;
}
// Deliveries from your own agents. If this fails, the rest of the app carries on.
let inboxPayload = '', inbox = { folder: '', wants: '', items: [], problems: [], error: '', at: 0, files: 0 };
async function loadInbox(resort = false) {
  let text = inboxPayload;
  try { const res = await fetch('/api/inbox'); if (res.ok) text = await res.text(); } catch { /* load() reports this */ }
  if (!text || (text === inboxPayload && !resort)) return false;
  inboxPayload = text;
  const d = JSON.parse(text), read = readInbox(d.files ?? []);
  inbox = { ...read, items: sortInbox(read.items, state.studies), folder: d.folder, wants: d.wants, error: d.error, files: (d.files ?? []).length };
  if (document.activeElement !== $('wants') && !wantsEdited) $('wants').value = inbox.wants;
  $('inbox-state').replaceChildren(
    inbox.error ? h('span', { class: 'warn' }, `${inbox.error} `) : `${plural(inbox.items.length, 'item')} from ${plural(inbox.files, 'delivery', 'deliveries')}. Agents on this computer can save files straight into `, h('code', {}, inbox.folder), ' ',
    h('button', { type: 'button', onclick: () => post('/api/open-inbox', {}).catch((e) => notice(explain(e), null, true)) }, 'Open folder'),
    inbox.problems.length ? h('span', { class: 'warn' }, ` Could not read ${inbox.problems.join(' ')}`) : '');
  renderSent();
  return true;
}
let wantsEdited = false;
async function saveWants() {
  await post('/api/wants', { text: $('wants').value });
  wantsEdited = false;
  await loadInbox();
}
async function copyAgentBrief() {
  try { await saveWants(); } catch (e) { notice(explain(e), null, true); return; }
  const text = agentBrief($('wants').value, state.studies.map((s) => s.name), inbox.folder, `${location.origin}/`, state.dataDir);
  try { await navigator.clipboard.writeText(text); notice('Instructions copied. Paste them into your agent.'); }
  catch {
    const area = h('textarea', { readonly: true, rows: '10', 'aria-label': 'Instructions for your agent' });
    area.value = text;
    notice('Copying was blocked. Select the text below and copy it.', area);
    area.select();
  }
}
async function addPasted() {
  const text = $('sent').value, name = $('agent').value.trim() || 'Your agent';
  const { items, problem } = readDelivery(text, name);
  if (!items.length) { notice(problem, null, true); return; }
  try {
    const res = await fetch('/api/inbox', { method: 'POST', headers: { 'X-Vertical-Study': '1', 'X-Agent': slugify(name) }, body: text });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Saving failed.');
    $('sent').value = '';
    const missing = items.filter((x) => !x.url).length;
    notice(`${plural(items.length, 'item')} from ${name} added.${missing ? ` ${missing} had no link, so check them with care.` : ''}`);
    if (await loadInbox()) live.redraw();
  } catch (e) { notice(explain(e), null, true); }
}
async function post(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vertical-Study': '1' }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || 'Saving failed.');
  return out;
}
const OFFLINE = 'The studies could not be loaded. Check your connection and reload the page.';
const explain = (e) => (e instanceof TypeError ? OFFLINE : e.message);
function notice(text = '', action = null, bad = false) {
  $('notice').className = bad ? 'bad' : '';
  $('notice').replaceChildren(...(text ? [h('p', {}, text), action].filter(Boolean) : []));
}
async function refresh() {
  try {
    const wasOffline = $('notice').textContent === OFFLINE;
    const changed = await load();
    if (wasOffline) notice();
    const sent = await loadInbox(changed);
    if (changed) route(false); else if (sent) live.redraw();
  } catch (e) { notice(explain(e), null, true); }
}

async function saveFile(s, file, expected, text) {
  try { await post('/api/save', { slug: s.slug, file, expected, text }); }
  finally { if (await load()) route(false); }
}

/* Navigation: #/vertical/company */
const link = (s, c) => `#/${encodeURIComponent(s.slug)}${c ? `/${encodeURIComponent(c.id)}` : ''}`;
function go(slug, id = '') {
  const target = `#/${encodeURIComponent(slug)}${id ? `/${encodeURIComponent(id)}` : ''}`;
  if (location.hash === target) route(true); else location.hash = target;
}
function route(moved = true) {
  let parts = [];
  try { parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent); } catch { /* unreadable address: show home */ }
  const before = study?.slug;
  const named = pages.show(parts[0], parts.slice(1).join('/'), moved);
  world = parts[0] === '*' && state.studies.length > 0;
  study = state.studies.find((s) => s.slug === parts[0]) ?? null;
  company = study?.companies.find((c) => c.id === parts[1]) ?? null;
  $('home').hidden = Boolean(study) || world || Boolean(named);
  drawViews(parts[0]);
  $('study').hidden = !study && !world;
  $('vertical-list').replaceChildren(...state.studies.map((s) => h('option', { value: s.name })));
  if (moved) {
    $('vertical').value = study?.name ?? '';
    $('company').value = company?.name ?? '';
  }
  suggestCompanies();
  if (world) { document.title = 'All verticals'; live.showAll(state.studies); if (moved) window.scrollTo(0, 0); return; }
  if (!study) { document.title = named || 'Vertical Market Intelligence Platform'; if (named && moved) window.scrollTo(0, 0); live.show(null); workspace.home(); renderHome(); feedBackground([]); return; }
  document.title = company ? `${company.name} in ${study.name}` : `${study.name} study`;
  if (before !== study.slug) { $('q').value = ''; $('terms').value = study.searchTerms || study.name; }
  fillFilters(before === study.slug);
  renderStudy();
  if (moved) window.scrollTo(0, 0);
}
function drawViews(at) {
  const n = pages.changed();
  $('views').replaceChildren(...[['*', 'All verticals'], ...PAGES].map(([id, label]) => h('a', { href: `#/${id}`, 'aria-current': at === id ? 'page' : null }, label, id === '~changes' && n ? h('b', { 'aria-label': `${n} changes` }, n > 99 ? '99+' : String(n)) : '')));
}
function suggestCompanies() {
  const s = state.studies.find((x) => x.slug === slugify($('vertical').value));
  $('company-list').replaceChildren(...(s?.companies ?? []).map((c) => h('option', { value: c.name })));
}

async function openTyped(event) {
  event.preventDefault();
  const v = $('vertical').value.trim();
  const c = $('company').value.trim();
  if (!v) return;
  try { await load(); } catch (e) { notice(explain(e), null, true); return; }
  const found = state.studies.find((s) => s.slug === slugify(v) || norm(s.name) === norm(v));
  if (!found) {
    notice(`There’s no “${v}” study yet.`, h('button', { class: 'primary', onclick: () => createStudy(v, c) }, c ? `Create it and add ${c}` : 'Create blank study'));
    return;
  }
  const match = c && found.companies.find((x) => norm(x.name) === norm(c));
  if (c && !match) {
    if (found.companiesBroken) { notice(`${c} can’t be added until companies.json is fixed.`, null, true); go(found.slug); return; }
    notice(`${c} isn’t in the ${found.name} study yet.`, h('button', { class: 'primary', onclick: () => createCompany(found.slug, c) }, `Add ${c}`));
    return;
  }
  notice();
  go(found.slug, match?.id);
}
async function createStudy(v, c) {
  try {
    const slug = slugify(v);
    const files = newStudyFiles(v, c);
    await post('/api/studies', { slug, files });
    await load();
    notice('Blank study created. It lasts until you close this tab.');
    go(slug, c ? JSON.parse(files['companies.json'])[0].id : '');
  } catch (e) { notice(explain(e), null, true); }
}
async function createCompany(slug, name) {
  try {
    const s = state.studies.find((x) => x.slug === slug);
    const next = addCompany(s.companiesText, name);
    await saveFile(s, 'companies.json', s.companiesText, next.text);
    notice(`${name} added with blank fields. It lasts until you close this tab.`);
    go(slug, next.id);
  } catch (e) { await refresh(); notice(explain(e), null, true); }
}

/* Small pieces */
const TAGS = { blank: 'Blank, unverified', unverified: 'Unverified', verified: 'Verified' };
const tag = (status) => h('span', { class: `tag ${status}` }, TAGS[status]);
function evidenceLine(x, status) {
  return h('span', { class: 'evidence' }, tag(status),
    sourcesOf(x).flatMap((url, i) => [i ? ', ' : '', h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, new URL(url).hostname.replace(/^www\./, ''))]),
    x.checked && ` checked ${x.checked}`,
    status === 'verified' && isStale(x, today()) && h('span', { class: 'tag unverified', title: `Last checked more than ${STALE_DAYS} days ago` }, 'Check again'));
}
function showValue(key, f) {
  if (isBlank(f.value)) return h('span', { class: 'empty', 'aria-label': 'Blank' });
  if (key === 'totalRaisedUsd') return money(f.value);
  if (key === 'website' && safeUrl(f.value)) return h('a', { href: safeUrl(f.value), target: '_blank', rel: 'noopener noreferrer' }, String(f.value));
  return Array.isArray(f.value) ? f.value.join(', ') : String(f.value);
}
const factRow = (label, key, f) => h('div', { class: 'fact' }, h('dt', {}, label), h('dd', {}, h('div', {}, showValue(key, f)), evidenceLine(f, factStatus(f))));
const companyLink = (c) => h('a', { href: link(study, c) }, c.name);
const joined = (cs) => cs.flatMap((c, i) => (i ? [', ', companyLink(c)] : [companyLink(c)]));
const hint = (file, text) => h('p', { class: 'hint' }, text, ' ', h('code', {}, file));

function inline(text) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(/\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\*\*([^*]+)\*\*/g)) {
    out.push(text.slice(at, m.index));
    const url = m[2] && safeUrl(m[2]);
    out.push(m[3] ? h('strong', {}, m[3]) : url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, m[1]) : m[1]);
    at = m.index + m[0].length;
  }
  return [...out, text.slice(at)];
}
// Supports headings, paragraphs, bullets, bold and links. Text with no source link is marked.
function markdown(src) {
  const out = [];
  let para = [];
  const cited = (t) => [...t.matchAll(/\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g)].some((m) => safeUrl(m[1]));
  const block = (name, t) => h(name, {}, inline(t), cited(t) ? null : [' ', tag('unverified')]);
  const flush = () => { if (para.length) out.push(block('p', para.join(' '))); para = []; };
  for (const line of src.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const head = line.match(/^#{1,6}\s+(.+)/);
    const item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.+)/);
    if (head) { flush(); out.push(h('h3', {}, head[1])); }
    else if (item) {
      flush();
      if (out.at(-1)?.tagName !== 'UL') out.push(h('ul'));
      out.at(-1).append(block('li', item[1]));
    } else if (line.trim()) para.push(line.trim());
    else flush();
  }
  flush();
  return out.flatMap((el, i) => (el.tagName === 'H3' && (!out[i + 1] || out[i + 1].tagName === 'H3') ? [el, h('p', {}, h('span', { class: 'empty', 'aria-label': 'Blank' }), ' ', tag('blank'))] : [el]));
}

/* Views */
function renderHome() {
  $('home').replaceChildren(
    h('h2', {}, state.studies.length ? 'Your studies' : 'Start a study'),
    h('p', { class: 'lede' }, 'Type a vertical above to study the whole market. Add a company to see how it fits within that market.'),
    state.studies.length > 1 ? h('p', {}, h('a', { class: 'all', href: '#/*' }, `See all ${state.studies.length} verticals in one live brain`)) : '',

    h('ul', { class: 'studies' }, state.studies.map((s) => {
      const e = evidence(s);
      return h('li', {}, h('a', { href: link(s) }, s.name),
        h('span', {}, `${plural(s.companies.length, 'company', 'companies')}, ${e.verified} of ${e.total} facts verified`),
        s.errors.length ? h('span', { class: 'tag unverified' }, plural(s.errors.length, 'file problem')) : null);
    })));
}
async function copyBrief(event) {
  const button = event.currentTarget;
  const text = researchBrief(study, company, state.dataDir);
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
    setTimeout(() => { button.textContent = 'Copy research brief'; }, 2000);
  } catch {
    const area = h('textarea', { readonly: true, rows: '10', 'aria-label': 'Research brief' });
    area.value = text;
    notice('Copying was blocked. Select the text below and copy it.', area);
    area.select();
  }
}
// The server prints the study, so this asks for it and then waits until the file is ready.
let making = false;
async function makePdf() {
  if (making || !study) return;
  if (!evidence(study).total || evidence(study).total === evidence(study).blank) { notice(`There is nothing in the ${study.name} study yet, so there is nothing to print. Fill it in first.`, null, true); return; }
  const report = `report.html?${new URLSearchParams({ study: study.slug, ...(company ? { company: company.id } : {}) })}`;
  if (!window.open(report, '_blank')) notice('Your browser blocked the new tab.', h('a', { href: report, target: '_blank' }, 'Open the study PDF'));
}
function renderStudy() {
  const e = evidence(study);
  $('heading').replaceChildren(
    h('div', {}, h('h2', {}, study.name),
      h('p', { class: 'lede' }, `${plural(study.companies.length, 'company', 'companies')}. ${e.verified} of ${e.total} facts verified, ${e.unverified} unverified, ${e.blank} blank.`)),
    h('div', { class: 'actions' }, h('button', { class: 'primary', onclick: makePdf }, 'Make study PDF')));
  $('errors').replaceChildren(...(study.errors.length ? [h('div', { class: 'problems', role: 'alert' },
    h('strong', {}, `${plural(study.errors.length, 'problem')} in the data files`),
    h('ul', {}, study.errors.map((x) => h('li', {}, h('code', {}, x.file), ` ${x.message}`))))] : []));
  renderCross();
  $('market').replaceChildren(h('h2', {}, 'Market'), pages.officialPanel(study),
    h('dl', { class: 'facts' }, study.market.map((f) => factRow(f.label, '', f))),
    h('div', { class: 'prose' }, markdown(study.marketText)));
  $('chain').replaceChildren(h('h2', {}, 'Value chain'),
    study.chain.length ? h('ol', { class: 'chain' }, study.chain.map((s) => {
      const here = company && norm(company.facts.valueChain.value) === norm(s.name);
      const members = study.companies.filter((c) => norm(c.facts.valueChain.value) === norm(s.name));
      return h('li', { class: here ? 'here' : null }, h('h3', {}, s.name), h('div', {}, showValue('', s.description)), evidenceLine(s.description, factStatus(s.description)),
        h('p', { class: 'members' }, members.length ? joined(members) : 'No companies placed here'));
    })) : hint('value-chain.json', 'No stages yet. Add them, from upstream to downstream, in'));
  workspace.sections([company && ['cross', company.name], ['news', 'News'], ['signals', 'Outside data'], ['market', 'Market'], ['chain', 'Value chain'], ['companies', 'Companies'], ['funding', 'Funding timeline'], ['watchlist', 'Watchlist']].filter(Boolean));
  renderLists();
  live.show(study, company, $('terms').value.trim() || study.name);
}
function renderCross() {
  $('cross').hidden = !company;
  if (!company) { $('cross').replaceChildren(); return; }
  const x = crossReference(study, company, state.studies);
  const peer = (label, key) => {
    const value = company.facts[key].value;
    return h('div', { class: 'fact' }, h('dt', {}, label), h('dd', {},
      x.peers[key] === null ? ['Can’t compare until this company’s ', label.toLowerCase(), ' is filled in.']
        : [h('div', {}, String(value), ' ', tag(factStatus(company.facts[key]))),
          h('div', {}, x.peers[key].length ? ['Alongside ', joined(x.peers[key])] : 'No other company in this study matches.')]));
  };
  const f = x.funding;
  const fundingText = [
    f.own === null ? 'No verified total for this company.' : `${company.name} has raised ${money(f.own)}.`,
    f.counted ? `Median across peers is ${money(f.median)}, from ${f.counted} of ${plural(f.peers, 'peer')} with a verified total.` : 'No peers have a verified total yet.',
    f.rank ? `Ranks ${f.rank} of ${f.counted + 1} by verified total.` : '',
  ].filter(Boolean).join(' ');
  const row = (label, ...body) => h('div', { class: 'fact' }, h('dt', {}, label), h('dd', {}, ...body));
  $('cross').replaceChildren(
    h('div', { class: 'cross-head' }, h('h2', {}, `${company.name} within ${study.name}`), h('a', { href: link(study) }, 'Close company')),
    h('div', { class: 'pair' },
      h('div', {}, h('h3', {}, 'The company'), h('dl', { class: 'facts single' }, COMPANY_FIELDS.map(([k, label]) => factRow(label, k, company.facts[k])))),
      h('div', {}, h('h3', {}, 'Against the vertical'), h('dl', { class: 'facts single' },
        peer('Stage', 'stage'), peer('Subsector', 'subsector'), peer('Value chain', 'valueChain'),
        row('Funding', fundingText),
        row('Funding rounds', x.rounds.length ? h('ul', { class: 'plain' }, x.rounds.map((r) => h('li', {}, `${r.date || 'Date blank'}: ${r.round || 'round blank'}, ${r.amountUsd === null ? 'amount blank' : money(r.amountUsd)} `, tag(recordStatus(r))))) : 'None recorded.'),
        row('Shared investors', x.sharedInvestors.length ? h('ul', { class: 'plain' }, x.sharedInvestors.map((s) => h('li', {}, companyLink(s.company), `: ${s.investors.join(', ')}`))) : 'None found in the data so far.'),
        row('In other verticals', x.elsewhere.length ? x.elsewhere.flatMap((o, i) => [i ? ', ' : '', h('a', { href: link(o.study, o.company) }, o.study.name)]) : 'Not in any other study.'),
        row('Watchlist', x.watch ? [x.watch.priority, x.watch.reason, x.watch.nextStep && `Next: ${x.watch.nextStep}`].filter(Boolean).join('. ') || 'On the watchlist.' : 'Not on the watchlist.'),
        row('Still to find', x.gaps.blank.length ? x.gaps.blank.join(', ') : 'Nothing is blank.'),
        row('Still to verify', x.gaps.unverified.length ? x.gaps.unverified.join(', ') : 'Nothing entered is awaiting a source.')))));
}
function fillFilters(keep) {
  for (const [id, options] of [['stage', study.stages], ['subsector', study.subsectors]]) {
    const el = $(id);
    const old = keep ? el.value : '';
    el.replaceChildren(h('option', { value: '' }, 'All'), ...options.map((o) => h('option', { value: o }, o)), h('option', { value: UNKNOWN }, 'Unknown'));
    el.value = old;
    if (el.selectedIndex < 0) el.value = '';
  }
}
function renderLists() {
  const filter = { q: $('q').value, stage: $('stage').value, subsector: $('subsector').value };
  const on = Boolean(filter.q.trim() || filter.stage || filter.subsector);
  const r = applyFilters(study, filter);
  $('clear').disabled = !on;
  const title = (text, shown, all) => h('h2', {}, text, ' ', h('span', { class: 'count' }, on ? `${shown} of ${all}` : String(all)));
  const none = (all, empty) => (all ? h('p', { class: 'hint' }, 'Nothing matches these filters.') : empty);
  const table = (heads, rows) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map((x) => h('th', { scope: 'col' }, x)))), h('tbody', {}, rows)));
  const scored = r.watchlist.some((w) => !w.priority) ? pages.priorities() : null;
  const priority = (w) => { const s = scored?.get(`${study.slug}.${w.company.id}`); return w.priority || !s ? cell(w.priority) : h('td', {}, s.priority, h('span', { class: 'detail' }, h('a', { href: '#/~score' }, `by score, ${Math.round(s.score)}`))); };
  const cell = (v) => h('td', {}, isBlank(v) ? h('span', { class: 'empty', 'aria-label': 'Blank' }) : v);

  $('companies').replaceChildren(title('Companies by stage', r.companies.length, study.companies.length),
    ...(r.companies.length ? groupByStage(study, r.companies).map((g) => h('div', { class: 'group' },
      h('h3', {}, g.stage ?? 'Stage unknown', ' ', h('span', { class: 'count' }, String(g.companies.length))),
      h('ul', { class: 'companies' }, g.companies.map((c) => {
        const facts = Object.values(c.facts);
        return h('li', { class: c === company ? 'here' : null }, h('span', {}, companyLink(c), factStatus(c.facts.stage) === 'unverified' ? h('span', { class: 'tag unverified' }, ' Stage unverified') : null),
          h('span', {}, showValue('', c.facts.subsector), ' ', tag(factStatus(c.facts.subsector))),
          h('span', { class: 'desc' }, showValue('', c.facts.description), ' ', tag(factStatus(c.facts.description))),
          h('span', { class: 'count' }, `${facts.filter((f) => factStatus(f) === 'verified').length} of ${facts.length} verified`));
      })))) : [none(study.companies.length, h('p', { class: 'hint' }, 'No companies yet. Type one at the top of the page to add it.'))]));

  $('funding').replaceChildren(title('Funding timeline', r.funding.length, study.funding.length),
    r.funding.length ? table(['Date', 'Company', 'Round', 'Amount', 'Investors', 'Evidence'], r.funding.map((x) => h('tr', {},
      cell(x.date), h('td', {}, companyLink(x.company)), cell(x.round), cell(x.amountUsd === null ? null : money(x.amountUsd)), cell(x.investors.join(', ')), h('td', {}, evidenceLine(x, recordStatus(x))))))
      : none(study.funding.length, hint('funding.json', 'No rounds yet. Add them in')));

  $('watchlist').replaceChildren(title('Watchlist', r.watchlist.length, study.watchlist.length),
    r.watchlist.length ? table(['Company', 'Priority', 'Why', 'Next step', 'Added'], r.watchlist.map((w) => h('tr', {},
      h('td', {}, companyLink(w.company)), priority(w), cell(w.reason), cell(w.nextStep), cell(w.added))))
      : none(study.watchlist.length, hint('watchlist.json', 'Nothing here yet. Add companies you want to follow in')));
}

/* What your own agents sent, by topic */
function renderSent() {
  const topics = [...new Set(inbox.items.map((x) => x.field))];
  const row = (x) => h('li', {}, x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.title) : h('span', {}, x.title), h('span', { class: 'meta' }, [x.publisher, x.detail, x.date].filter(Boolean).join(', ')));
  $('sent-list').replaceChildren(...(topics.length ? [h('section', {}, h('h2', {}, 'From your agents'), h('p', { class: 'hint' }, 'Agents can get facts, numbers and links wrong. Open the link before relying on one.'),
    h('div', { class: 'fields' }, topics.map((t) => h('div', {}, h('h3', {}, t), h('ul', { class: 'feed' }, inbox.items.filter((x) => x.field === t).map(row))))))] : []));
}

const background = startBackground($('brain'), $('motion'));
// The moving lines carry the study's own names, entered facts and headlines.
function feedBackground(headlines) {
  const own = study ? [study.name, company?.name, ...study.subsectors, ...study.chain.map((c) => c.name), ...study.companies.map((c) => c.name),
    ...study.market.map((f) => (isBlank(f.value) ? f.label : `${f.label}: ${f.value}`))] : [...state.studies.map((s) => s.name), 'Market', 'Value chain', 'Companies by stage', 'Funding timeline', 'Watchlist', 'News', 'Research papers', 'Regulation', 'Government contracts'];
  background.feed([...headlines, ...own].filter(Boolean));
}
const workspace = createWorkspace({ $, h, background, onPdf: makePdf, companyHash: (c) => (c.home ? `#/${encodeURIComponent(c.home)}/${encodeURIComponent(c.own)}` : link(study, c)) });
const live = createLive({ $, h, money, tag, save: saveFile, notice, onHeadlines: feedBackground, onItems: (leads, sources) => {
  if (!world) { workspace.update(study, company, leads, sources); return; }

  const all = joinStudies(state.studies, leads);
  all.entries.push(...agentEntries(leads[AGENT_SLUG]));
  workspace.update(all, null, [], sources);
}, connected: () => state.connected, inbox: () => inbox });
const pages = createPages({ $, h, money, link, evidenceLine, showValue, notice, studies: () => state.studies, onOfficial: () => { if (study) renderStudy(); } });
$('wants').addEventListener('input', () => { wantsEdited = true; });
$('wants-form').addEventListener('submit', (e) => { e.preventDefault(); saveWants().then(() => notice('Saved.'), (err) => notice(explain(err), null, true)); });
$('copy-agent').addEventListener('click', copyAgentBrief);
$('paste-form').addEventListener('submit', (e) => { e.preventDefault(); addPasted(); });
$('terms-form').addEventListener('submit', (e) => { e.preventDefault(); live.show(study, company, $('terms').value.trim() || study.name); });

$('open-form').addEventListener('submit', openTyped);
$('vertical').addEventListener('input', suggestCompanies);
for (const id of ['q', 'stage', 'subsector']) $(id).addEventListener('input', renderLists);
$('clear').addEventListener('click', () => { for (const id of ['q', 'stage', 'subsector']) $(id).value = ''; renderLists(); });
window.addEventListener('hashchange', () => route(true));
// Edited a data file? Coming back to this tab picks up the change.
window.addEventListener('focus', refresh);
setInterval(() => pages.loadOfficial(), 10 * 60 * 1000);
setInterval(() => { if ((study || world || !$('page').hidden) && !document.hidden) refresh(); }, 15000);
load().then(() => loadInbox(true)).then(() => { pages.start(); route(true); pages.loadOfficial(); }).catch((e) => notice(explain(e), null, true));
