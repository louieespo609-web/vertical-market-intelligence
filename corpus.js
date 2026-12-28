// Turns a study and its live results into one list of entries for the Brain and Table views. No page code here.
import { COMPANY_FIELDS, factStatus, isBlank, norm, recordStatus, sourcesOf, safeUrl } from './core.js';

export const FOLDERS = [
  ['market', 'Market', '#9a8cff'], ['chain', 'Value chain', '#2fd0b0'], ['companies', 'Companies', '#4fa8ff'], ['funding', 'Funding', '#f5d547'],
  ['watchlist', 'Watchlist', '#ff9d3d'], ['news', 'News', '#7be35f'], ['records', 'Records and reference', '#e8ecef'], ['regulation', 'Regulation', '#ff6b62'],
  ['research', 'Research', '#ee74d9'], ['code', 'Open source', '#c79a6a'], ['trials', 'Clinical trials', '#8fd3ff'],
  ['reports', 'Reports', '#ffb3a1'], ['books', 'Books', '#c3e88d'], ['agents', 'From your agents', '#ff8fb8'],
];
export const STATUSES = [['verified', 'Verified'], ['unverified', 'Unverified'], ['blank', 'Blank'], ['lead', 'Outside lead']];
export const SOURCE_FOLDER = {
  nyt: 'news', wsj: 'news', hackernews: 'news', fedreg: 'regulation', openalex: 'research', github: 'code',
  trials: 'trials', 'trials-company': 'trials', wikipedia: 'records', sec: 'records', contracts: 'records', wikidata: 'records',
  awards: 'records', inbox: 'agents', 'crossref-reports': 'reports', worldbank: 'reports', archive: 'books', openlibrary: 'books', 'crossref-books': 'books',
};
export const NO_FILTER = { folders: [], statuses: [], text: '', from: '', to: '' };
export const isFiltered = (f) => Boolean(f.folders.length || f.statuses.length || f.text || f.from || f.to);
const label = (list, id) => list.find(([k]) => k === id)?.[1] ?? id;
export const folderName = (id) => label(FOLDERS, id);
export const statusName = (id) => label(STATUSES, id);

const show = (v) => (Array.isArray(v) ? v.join(', ') : String(v ?? ''));
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildEntries(study, leads = []) {
  const out = [];
  const add = (e) => out.push({ detail: '', date: '', url: '', source: '', urls: [], companies: [], stage: '', vertical: '', ...e });
  const cite = (x) => { const urls = sourcesOf(x); return { urls, url: urls[0] ?? '', source: [...new Set(urls.map((u) => new URL(u).hostname.replace(/^www\./, '')))].join(', ') }; };
  const fact = (id, folder, title, f, extra = {}) => add({ id, folder, title, detail: show(f.value), status: factStatus(f), date: f.checked, ...cite(f), ...extra });
  study.market.forEach((f, i) => fact(`market:${i}:${f.label}`, 'market', f.label, f));
  study.chain.forEach((s, i) => fact(`chain:${i}:${s.name}`, 'chain', s.name, s.description, {
    companies: study.companies.filter((c) => norm(c.facts.valueChain.value) === norm(s.name)).map((c) => c.id),
  }));
  for (const c of study.companies) {
    for (const [key, name] of COMPANY_FIELDS) fact(`company:${c.id}:${key}`, 'companies', `${c.name}: ${name}`, c.facts[key], { companies: [c.id], stage: show(c.facts.stage.value) });
  }
  study.funding.forEach((r, i) => add({ id: `funding:${i}:${r.company.id}`, folder: 'funding', title: `${r.company.name}: ${r.round || 'round'}`,
    detail: [r.amountUsd === null ? 'Amount blank' : `$${r.amountUsd.toLocaleString('en-US')}`, r.investors.join(', ')].filter(Boolean).join('. '),
    status: recordStatus(r), date: r.date, ...cite(r), companies: [r.company.id], stage: show(r.company.facts.stage.value) }));
  study.watchlist.forEach((w, i) => add({ id: `watch:${i}:${w.company.id}`, folder: 'watchlist', title: w.company.name, detail: [w.priority, w.reason, w.nextStep && `Next: ${w.nextStep}`].filter(Boolean).join('. '),
    status: 'unverified', date: w.added, companies: [w.company.id], stage: show(w.company.facts.stage.value) }));

  // A live result belongs to a company when its title names that company.
  const names = study.companies.map((c) => [c.id, new RegExp(`(^|[^\\p{L}\\p{N}])${escape(c.name)}($|[^\\p{L}\\p{N}])`, 'iu')]);
  const seen = new Set();
  for (const { source, sourceLabel, item } of leads) {
    const id = `lead:${source}:${item.url || item.title}`;
    if (!item.title || seen.has(id)) continue;
    seen.add(id);
    add({ id, folder: SOURCE_FOLDER[source] ?? 'records', title: source === 'contracts' || source === 'awards' ? `${item.title}: ${item.detail || 'contract'}` : item.title,
      detail: [item.publisher, item.amount != null && `$${Math.round(item.amount).toLocaleString('en-US')}`, source !== 'contracts' && source !== 'awards' && item.detail].filter(Boolean).join('. '), status: 'lead', date: item.date, url: item.url ?? '', urls: item.url ? [item.url] : [],
      source: sourceLabel, companies: names.filter(([, re]) => re.test(item.title)).map(([cid]) => cid) });
  }
  return out;
}

// Joins every study into one, so the Brain can hold all verticals at once. leads: { slug: [results] }
export function joinStudies(studies, leads = {}) {
  return {
    slug: '*', name: 'All verticals', world: true, verticals: studies.map(({ slug, name }) => ({ slug, name })),
    stages: [...new Set(studies.flatMap((s) => s.stages))],
    companies: studies.flatMap((s) => s.companies.map((c) => ({ id: `${s.slug}/${c.id}`, name: c.name, home: s.slug, own: c.id }))),
    entries: studies.flatMap((s) => buildEntries(s, leads[s.slug]).map((e) => ({ ...e, id: `${s.slug}/${e.id}`, companies: e.companies.map((c) => `${s.slug}/${c}`), vertical: s.name, slug: s.slug }))),
  };
}

export function matches(e, f) {
  if (f.folders.length && !f.folders.includes(e.folder)) return false;
  if (f.statuses.length && !f.statuses.includes(e.status)) return false;
  if (f.from && !(e.date && e.date >= f.from)) return false;
  if (f.to && !(e.date && e.date.slice(0, f.to.length) <= f.to)) return false;
  if (f.text) {
    const hay = norm([e.title, e.detail, e.source, e.stage, e.vertical, folderName(e.folder)].join(' '));
    if (!norm(f.text).split(' ').every((w) => hay.includes(w))) return false;
  }
  return true;
}

// Entries about the same company come first, then ones that share a source page.
export function related(e, entries, limit = 14) {
  return entries.map((x) => [x, x === e ? 0 : (x.companies.some((c) => e.companies.includes(c)) ? 2 : 0) + (e.url && x.url === e.url ? 1 : 0)])
    .filter(([, score]) => score).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([x]) => x);
}

const next = (p) => { if (p.length === 4) return String(Number(p) + 1); const [y, m] = p.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
export function timeline(entries) {
  const dated = entries.filter((e) => /^\d{4}/.test(e.date));
  if (!dated.length) return { unit: 'month', bins: [] };
  const sorted = dated.map((e) => e.date).sort();
  const months = (d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7) || 1);
  const byYear = months(sorted.at(-1)) - months(sorted[0]) > 36 || dated.some((e) => e.date.length === 4);
  const size = byYear ? 4 : 7;
  const count = new Map();
  for (const d of sorted) count.set(d.slice(0, size), (count.get(d.slice(0, size)) ?? 0) + 1);
  const last = sorted.at(-1).slice(0, size);
  let all = [];
  for (let p = sorted[0].slice(0, size), n = 0; p <= last && n < 400; p = next(p), n++) all.push({ period: p, count: count.get(p) ?? 0 });
  return { unit: byYear ? 'year' : 'month', bins: all.slice(-40) };
}

export const AXES = { vertical: 'Vertical', folder: 'Folder', company: 'Company', status: 'Status', stage: 'Company stage', year: 'Year', month: 'Month' };
export function pivot(entries, rows, cols, study) {
  const nameOf = new Map(study.companies.map((c) => [c.id, c.name]));
  const keys = (axis, e) => {
    if (axis === 'folder') return [e.folder];
    if (axis === 'vertical') return [e.vertical ?? ''];
    if (axis === 'status') return [e.status];
    if (axis === 'company') return e.companies.length ? e.companies : [''];
    if (axis === 'stage') return [e.stage];
    if (axis === 'year') return [e.date.slice(0, 4)];
    return [e.date.length >= 7 ? e.date.slice(0, 7) : ''];
  };
  const title = (axis, k) => (!k ? { vertical: 'This vertical', company: 'No company', stage: 'No stage', year: 'No date', month: 'No month' }[axis] : axis === 'folder' ? folderName(k) : axis === 'status' ? statusName(k) : axis === 'company' ? nameOf.get(k) ?? k : k);
  const order = (axis, used) => {
    const fixed = { folder: FOLDERS.map(([k]) => k), status: STATUSES.map(([k]) => k), company: [...nameOf.keys()], stage: study.stages }[axis];
    const list = fixed ? [...fixed.filter((k) => used.has(k)), ...[...used].filter((k) => k && !fixed.includes(k))] : [...used].filter(Boolean).sort().slice(axis === 'vertical' ? 0 : -18);
    return used.has('') ? [...list, ''] : list;
  };
  const cells = new Map();
  const usedR = new Set(), usedC = new Set();
  for (const e of entries) for (const r of keys(rows, e)) for (const c of keys(cols, e)) {
    usedR.add(r); usedC.add(c);
    const k = `${r}\u0000${c}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(e);
  }
  const R = order(rows, usedR), C = order(cols, usedC);
  return { cols: C.map((c) => title(cols, c)), rows: R.map((r) => ({ title: title(rows, r), cells: C.map((c) => cells.get(`${r}\u0000${c}`) ?? []) })) };
}

/* Search box. It understands folder names, statuses, dates and "table of X by Y"; anything else is a text search. */
const FOLDER_WORDS = [[/\b(from )?(my|your) agents?\b/, 'agents'], [/\breports?\b/, 'reports'], [/\bbooks?\b/, 'books'], [/\b(value|supply) chain\b/, 'chain'], [/\bopen[- ]source\b|\bgithub\b|\brepos(itories)?\b/, 'code'], [/\bclinical trials?\b|\btrials?\b/, 'trials'], [/\b(news|headlines?|articles?)\b/, 'news'],
  [/\b(funding|rounds?|raises?|raised)\b/, 'funding'], [/\bwatch ?list\b/, 'watchlist'], [/\b(regulations?|rules)\b/, 'regulation'], [/\b(research|papers?)\b/, 'research'],
  [/\b(records|reference|filings?|contracts?)\b/, 'records'], [/\bmarket\b/, 'market'], [/\bcompanies\b/, 'companies']];
const STATUS_WORDS = [[/\b(blanks?|missing|gaps?|empty|unknown)\b/, 'blank'], [/\b(unverified|unchecked)\b/, 'unverified'], [/\bverified\b/, 'verified'], [/\b(outside )?leads?\b/, 'lead']];
const AXIS_WORDS = { vertical: 'vertical', verticals: 'vertical', folder: 'folder', folders: 'folder', section: 'folder', sections: 'folder', company: 'company', companies: 'company', status: 'status', stage: 'stage', stages: 'stage', year: 'year', years: 'year', month: 'month', months: 'month' };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const FILLER = /\b(show|me|open|find|list|give|everything|all|about|the|what|whats|which|is|are|my|for|in|from|of|a|an|on|to|and|entries|facts?|still|with|please|timeline|clear|reset)\b/g;

export function parseCommand(input, now = new Date()) {
  let s = ` ${norm(input).replace(/[“”"?!,]/g, ' ').replace(/[’']s\b/g, '')} `;
  const table = s.match(/\btable(?: of)? (?:the |my )?(\w+) by (\w+)/);
  if (table && AXIS_WORDS[table[1]] && AXIS_WORDS[table[2]] && AXIS_WORDS[table[1]] !== AXIS_WORDS[table[2]]) {
    return { view: 'table', rows: AXIS_WORDS[table[1]], cols: AXIS_WORDS[table[2]], filter: NO_FILTER };
  }
  const filter = { ...NO_FILTER, folders: [], statuses: [] };
  const take = (list, into) => { for (const [re, id] of list) if (re.test(s)) { into.push(id); s = s.replace(re, ' '); } };
  take(STATUS_WORDS, filter.statuses);
  take(FOLDER_WORDS, filter.folders);
  const pad = (n) => String(n).padStart(2, '0');
  // "may" is only a month when a year follows, because it is also an ordinary word.
  const m = s.match(new RegExp(`\\b(${MONTHS.filter((x) => x !== 'may').join('|')})(?: (20\\d\\d|19\\d\\d))?\\b`)) ?? s.match(/\b(may) (20\d\d|19\d\d)\b/);
  const y = s.match(/\b(19\d\d|20\d\d)\b/);
  if (m) {
    const month = MONTHS.indexOf(m[1]) + 1;
    const year = m[2] ?? (month > now.getMonth() + 1 ? now.getFullYear() - 1 : now.getFullYear());
    filter.from = filter.to = `${year}-${pad(month)}`;
    s = s.replace(m[0], ' ');
  } else if (y) { filter.from = filter.to = y[1]; s = s.replace(y[0], ' '); }
  filter.text = s.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  return { view: /\btable\b/.test(filter.text) ? 'table' : null, filter: { ...filter, text: filter.text.replace(/\btable\b/, '').trim() } };
}
export function describe(f) {
  const parts = [f.statuses.map((s) => statusName(s).toLowerCase()).join(' and '), f.folders.map(folderName).join(', '), f.text && `“${f.text}”`, f.from && (f.from === f.to ? f.from : `${f.from} to ${f.to}`)].filter(Boolean);
  return parts.join(', ') || 'everything';
}
