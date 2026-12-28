// Turns each outside source's reply into the same simple list. No page code here.
import { norm, safeUrl } from './core.js';
import { parseFeed } from './papers.js';

import { readDelivery } from './inbox.js';

const day = (s) => (/^\d{4}-\d{2}-\d{2}/.test(String(s ?? '')) ? String(s).slice(0, 10) : '');
const arr = (v) => (Array.isArray(v) ? v : []);
const clean = (s) => String(s ?? '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<\/?[a-z][^>]*>/gi, '').replace(/\s+/g, ' ').trim();
const words = (s) => clean(s).toLowerCase().replace(/_/g, ' ');
const item = (title, url, date, publisher, detail = '') => ({ title: clean(title), url: safeUrl(url), date: day(date), publisher: clean(publisher), detail: clean(detail) });
const host = (u) => { const s = safeUrl(u); return s ? new URL(s).hostname.replace(/^www\./, '') : ''; };
const trials = (d) => arr(d.studies).map(({ protocolSection: p = {} }) => item(
  p.identificationModule?.briefTitle, `https://clinicaltrials.gov/study/${p.identificationModule?.nctId}`, p.statusModule?.lastUpdatePostDateStruct?.date,
  p.sponsorCollaboratorsModule?.leadSponsor?.name, [words(p.statusModule?.overallStatus), arr(p.designModule?.phases).map((x) => words(x).replace(/phase(\d)/, 'phase $1')).join(' and ')].filter(Boolean).join(', ')));

const awards = (d) => arr(d.results).map((x) => ({ ...item(x['Recipient Name'], `https://www.usaspending.gov/award/${encodeURIComponent(x.generated_internal_id)}`, x['Start Date'], x['Awarding Agency'], x.Description), amount: Number.isFinite(x['Award Amount']) ? x['Award Amount'] : null }));
// Crossref gives a year, a month or a full date. Only a full date goes on the timeline.
const crossref = (d) => arr(d.message?.items).map((x) => {
  const p = arr(x.published?.['date-parts']?.[0]).map((n) => String(n).padStart(2, '0'));
  return item(arr(x.title)[0], `https://doi.org/${x.DOI}`, p.length === 3 ? p.join('-') : '', x.publisher,
    [arr(x.author).slice(0, 3).map((a) => a.name || [a.given, a.family].filter(Boolean).join(' ')).join(', '), p.length && p.length < 3 && `published ${p.join('-')}`].filter(Boolean).join(', '));
});

// Keeps results whose title has every word searched for. For services that match any one word.
export function about(title, q) {
  const has = norm(title);
  return norm(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && w !== 'and' && w !== 'the').every((w) => has.includes(w.replace(/s$/, '')));
}
export const NEWS = {
  hackernews: { label: 'Hacker News', parse: (d) => arr(d.hits).map((x) => item(x.title, x.url || `https://news.ycombinator.com/item?id=${x.objectID}`, x.created_at, host(x.url) || 'Hacker News')) },
};
export const VERTICAL_SIGNALS = {

  awards: { label: 'US contracts on this topic, USAspending', parse: awards },
  wikipedia: { label: 'Wikipedia, closest match', parse: (d) => Object.values(d.query?.pages ?? {}).map((p) => item(p.title, p.fullurl, '', 'Wikipedia, CC BY-SA', p.extract)) },
  fedreg: { label: 'US regulation, Federal Register', parse: (d) => arr(d.results).map((x) => item(x.title, x.html_url, x.publication_date, arr(x.agency_names).join(', '), x.type)) },
  'crossref-reports': { label: 'Reports, Crossref', about: true, parse: crossref },
  archive: { label: 'Books, Internet Archive', parse: (d) => arr(d.response?.docs).map((x) => item(x.title, `https://archive.org/details/${encodeURIComponent(x.identifier)}`, x.publicdate, [x.creator].flat().filter(Boolean).slice(0, 3).join(', '), `${x.year ? `Published ${x.year}, a` : 'A'}dded to the archive on this date`)) },
  openlibrary: { label: 'Books, Open Library', about: true, parse: (d) => arr(d.docs).map((x) => item(x.title, `https://openlibrary.org${x.key}`, '', arr(x.author_name).slice(0, 3).join(', '), x.first_publish_year ? `First published ${x.first_publish_year}` : '')) },
  'crossref-books': { label: 'Books, Crossref', about: true, parse: crossref },
  openalex: { label: 'Research papers, OpenAlex', parse: (d) => arr(d.results).map((x) => item(x.title, x.doi || x.id, x.publication_date, x.primary_location?.source?.display_name, `${x.cited_by_count ?? 0} citations`)) },
  github: { label: 'Open-source projects, GitHub', parse: (d) => arr(d.items).map((x) => item(x.full_name, x.html_url, x.pushed_at, `${x.stargazers_count ?? 0} stars`, x.description)) },
  trials: { label: 'Clinical trials', parse: trials },
};
export const COMPANY_SIGNALS = {
  contracts: {
    label: 'US government contracts, USAspending',
    parse: awards,
  },
  wikidata: { label: 'Company facts, Wikidata', parse: (d) => arr(d.search).filter((x) => /^Q\d+$/.test(x.id)).map((x) => ({ ...item(x.label ?? x.id, `https://www.wikidata.org/wiki/${x.id}`, '', '', x.description), qid: x.id })) },
  'trials-company': { label: 'Clinical trials it sponsors', parse: trials },
};
export const ALL = { ...NEWS, ...VERTICAL_SIGNALS, ...COMPANY_SIGNALS,
  inbox: { label: 'Your agents', parse: (d) => readDelivery(JSON.stringify(d)).items } };
// Four agents, each reading its own kind of source. They run at the same time. The last row is what your own agents send in.
export const AGENTS = [

  { id: 'news', label: 'News', sources: ['hackernews'] },
  { id: 'data', label: 'Data', sources: ['awards', 'github', 'wikipedia', 'trials', 'contracts', 'wikidata', 'trials-company'] },
  { id: 'reports', label: 'Reports', sources: ['fedreg', 'openalex', 'crossref-reports'] },
  { id: 'books', label: 'Books', sources: ['archive', 'openlibrary', 'crossref-books'] },
  { id: 'inbox', label: 'Yours', sources: ['inbox'] },
];

function parseSec(d) {
  return arr(d.hits?.hits).flatMap(({ _source: s = {} }) => {
    const cik = String(Number(s.ciks?.[0]));
    const acc = String(s.adsh ?? '').replace(/-/g, '');
    if (!/^\d+$/.test(cik) || !/^\d{18}$/.test(acc)) return [];
    const name = clean(s.display_names?.[0]).replace(/\s*\(CIK.*$/, '');
    return [{ ...item(name, `https://www.sec.gov/Archives/edgar/data/${cik}/${acc}/${s.adsh}-index.htm`, s.file_date, s.biz_locations?.[0], s.form === 'D/A' ? 'Amended filing' : 'Filing'), filing: `${cik}/${acc}` }];
  });
}
const plainName = (s) => norm(s).replace(/[.,]/g, '').replace(/\b(inc|llc|ltd|corp|corporation|co|company|lp|plc|limited)\b/g, '').replace(/\s+/g, ' ').trim();
// Exact company names first. The rest may be unrelated businesses with a similar name.
export function rankByName(items, name) {
  const want = plainName(name);
  return items.map((x) => ({ ...x, exact: plainName(x.title) === want })).sort((a, b) => b.exact - a.exact);
}
export function mergeNews(lists) {
  const seen = new Set();
  return lists.flat().filter((x) => {
    const keys = [x.url, norm(x.title)];
    if (!x.title || !x.url || keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  }).sort((a, b) => b.date.localeCompare(a.date));
}
export function parseFiling(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('The filing could not be read.');
  const get = (s) => doc.querySelector(s)?.textContent.trim() ?? '';
  const sold = get('totalAmountSold');
  return { sold: /^\d+(\.\d+)?$/.test(sold) ? Number(sold) : null, firstSale: day(get('dateOfFirstSale > value')) };
}
// Reads a company's Wikidata entry. People and places come back as ids that need names looked up.
export function parseEntity(d, qid) {
  const e = d.entities?.[qid] ?? {};
  const values = (prop) => {
    const live = arr(e.claims?.[prop]).filter((c) => c.rank !== 'deprecated' && !c.qualifiers?.P582 && c.mainsnak?.snaktype === 'value');
    const best = live.filter((c) => c.rank === 'preferred');
    return (best.length ? best : live).map((c) => c.mainsnak.datavalue.value);
  };
  const ids = (prop) => values(prop).map((v) => v.id).filter((x) => /^Q\d+$/.test(x)).slice(0, 5);
  const year = values('P571')[0]?.time?.match(/^\+(\d{4})/)?.[1] ?? '';
  return { description: clean(e.descriptions?.en?.value), website: safeUrl(values('P856')[0]) ?? '', founded: year, hq: ids('P159'), leadership: ids('P169') };
}
export const parseLabels = (d) => Object.fromEntries(Object.entries(d.entities ?? {}).map(([k, v]) => [k, clean(v.labels?.en?.value)]));
