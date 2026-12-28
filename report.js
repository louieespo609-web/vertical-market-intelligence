// Builds the printed study: the vertical, and the company within it when one is chosen.
// It only restates what is in the data files and the official figures. Nothing is written by a model or guessed.
import { COMPANY_FIELDS, crossReference, evidence, factStatus, groupByStage, isBlank, norm, parseStudy, recordStatus, safeUrl, sourcesOf, today } from './core.js';
import { PROGRAMS, officialFor, readJobs } from './official.js';

// Numbers each page the first time it is cited.
export function createSources() {
  const at = new Map();
  return { cite: (urls) => [...new Set(urls)].map((u) => { if (!at.has(u)) at.set(u, at.size + 1); return at.get(u); }).sort((a, b) => a - b), all: () => [...at].map(([url, n]) => ({ n, url })) };
}
// Splits market.md into its headings, each with paragraphs and bullets. Links become the entry's sources.
export function readNarrative(text) {
  const out = [];
  let para = [];
  const add = (kind, t) => {
    const urls = [...t.matchAll(/\[[^\]]+\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g)].map((m) => safeUrl(m[1])).filter(Boolean);
    const words = t.replace(/\s*\[[^\]]+\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g, '').trim();
    if (!out.length) out.push({ title: '', items: [] });
    if (words) out.at(-1).items.push({ kind, text: words, urls });
  };
  const flush = () => { if (para.length) add('p', para.join(' ')); para = []; };
  for (const line of String(text).replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const head = line.match(/^#{1,6}\s+(.+)/), item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.+)/);
    if (head) { flush(); out.push({ title: head[1].trim(), items: [] }); } else if (item) { flush(); add('li', item[1]); } else if (line.trim()) para.push(line.trim()); else flush();
  }
  flush();
  return out.filter((s) => s.items.length);
}

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v != null && v !== false) el.setAttribute(k, v);
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false && x !== ''));
  return el;
}
const money = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 }).format(n);
const pct = (n) => `${n >= 0 ? 'Up' : 'Down'} ${Math.abs(n).toFixed(1)}%`;
const names = (list) => (list.length < 3 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
const stop = (s) => (/[.?!]$/.test(s) ? s : `${s}.`);
const day = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('en-US', { year: 'numeric', ...(m && { month: 'short' }), ...(d && { day: 'numeric' }) }); };

export function drawReport(root, study, company, studies, official) {
  const sources = createSources();
  const sup = (urls) => { const n = sources.cite(urls); return n.length ? h('sup', {}, n.join(', ')) : null; };
  const flag = () => h('span', { class: 'flag' }, ' Unverified');
  const proof = (x, status) => [sup(sourcesOf(x)), status === 'unverified' && flag()];
  const show = (k, f) => (k === 'totalRaisedUsd' ? money(f.value) : Array.isArray(f.value) ? f.value.join(', ') : String(f.value));
  const said = (k, f) => [show(k, f), proof(f, factStatus(f))];
  const row = (label, ...body) => h('div', { class: 'fact' }, h('dt', {}, label), h('dd', {}, ...body));
  const facts = (list) => h('dl', {}, list.filter(Boolean));
  const table = (heads, rows) => h('table', {}, h('thead', {}, h('tr', {}, heads.map((x) => h('th', { class: x === 'Amount' || x === 'Raised' ? 'num' : null }, x)))), h('tbody', {}, rows));
  const bold = (t) => t.split(/\*\*([^*]+)\*\*/).map((s, i) => (i % 2 ? h('strong', {}, s) : s));
  const about = (label) => study.market.find((f) => norm(f.label) === norm(label) && !isBlank(f.value));
  const filled = (c, k) => !isBlank(c.facts[k].value) && c.facts[k];
  const e = evidence(study), narrative = readNarrative(study.marketText), x = company && crossReference(study, company, studies);
  const out = [];

  /* Opening */
  out.push(h('h1', {}, company ? `${company.name} in ${study.name}` : study.name),
    h('p', { class: 'sub' }, company ? 'Market study and company profile' : 'Market study'),
    h('p', { class: 'made' }, `${day(today())}. ${e.verified} of ${e.total} facts verified, ${e.unverified} unverified, ${e.blank} blank. Small numbers refer to the sources at the end.`));
  const top = ['Market size', 'Growth rate', 'Why now', 'Key risks'].map(about).filter(Boolean);
  if (top.length) out.push(h('div', { class: 'lead' }, h('h3', {}, 'The market at a glance'), facts(top.map((f) => row(f.label, said('', f))))));

  const standing = () => {
    const f = x.funding, peers = (k) => x.peers[k]?.map((c) => c.name) ?? [];
    const of = (k) => String(company.facts[k].value);
    return [
      filled(company, 'valueChain') && row('Place in the market', stop(`${of('valueChain')}${peers('valueChain').length ? `, alongside ${names(peers('valueChain'))}` : '. No other company in this study works there'}`)),
      filled(company, 'subsector') && row('Same subsector', peers('subsector').length ? stop(names(peers('subsector'))) : `None in this study. ${company.name} is the only one in ${of('subsector')}.`),
      filled(company, 'stage') && row('Same stage', peers('stage').length ? stop(`${names(peers('stage'))} ${peers('stage').length === 1 ? 'is' : 'are'} also at ${of('stage')}`) : `No other company in this study is at ${of('stage')}.`),
      row('Money raised', f.own === null ? 'No verified total for this company, so it can’t be ranked.' : `${money(f.own)}.${f.counted ? ` The median is ${money(f.median)} across the ${f.counted} of ${f.peers} other companies with a verified total. It ranks ${f.rank} of ${f.counted + 1}.` : ' No other company here has a verified total.'}`),
      row('Shared investors', x.sharedInvestors.length ? stop(x.sharedInvestors.map((s) => `${names(s.investors)} (also in ${s.company.name})`).join('; ')) : 'None found in this study.'),
      x.elsewhere.length > 0 && row('Other sectors', stop(`Also studied in ${names(x.elsewhere.map((o) => o.study.name))}`)),
    ];
  };
  if (company) {
    const latest = x.rounds.find((r) => r.date) ?? x.rounds[0];
    out.push(h('div', { class: 'lead' }, h('h3', {}, `${company.name} at a glance`), facts([
      ...[['description', 'What it does'], ['stage', 'Stage']].map(([k, label]) => filled(company, k) && row(label, said(k, company.facts[k]))),
      latest && row('Latest round', [latest.round || 'Round not named', latest.amountUsd === null ? 'amount not known' : money(latest.amountUsd), latest.date && day(latest.date)].filter(Boolean).join(', '), proof(latest, recordStatus(latest))),
      ...[['differentiation', 'What sets it apart'], ['risks', 'Main risks']].map(([k, label]) => filled(company, k) && row(label, said(k, company.facts[k]))),
    ])));
  }

  /* Market */
  out.push(h('h2', {}, 'The market'));
  if (official?.sales?.year != null || official?.jobs) {
    out.push(h('h3', {}, 'Official figures'), facts([
      official.sales?.year != null && row(`${official.measure}, last 12 months`, `${money(official.sales.year)}. ${official.sales.growth === null ? '' : `${pct(official.sales.growth)} on a year earlier in the latest period, ${official.sales.period}.`}`, sup([official.sales.url])),
      official.jobs && row('Jobs', `${official.jobs.value.toLocaleString('en-US')} in ${official.jobs.period}${official.jobs.preliminary ? ' (preliminary)' : ''}. ${official.jobs.growth === null ? '' : `${pct(official.jobs.growth)} on a year earlier.`}`, sup([official.jobs.url])),
    ]), h('p', { class: 'note' }, 'United States only. Sales are not adjusted for inflation.'));
  }
  const rest = study.market.filter((f) => !isBlank(f.value) && !top.includes(f) && !(official?.jobs && /^u\.?s\.? job/i.test(f.label)));
  if (rest.length) out.push(h('h3', {}, 'What shapes it'), facts(rest.map((f) => row(f.label, said('', f)))));
  const isOpen = (s) => /question/i.test(s.title);
  const prose = (s) => {
    const kids = [];
    for (const i of s.items) {
      const body = [bold(i.text), sup(i.urls), !i.urls.length && !isOpen(s) && flag()];
      if (i.kind === 'p') kids.push(h('p', {}, body)); else { if (kids.at(-1)?.tagName !== 'UL') kids.push(h('ul')); kids.at(-1).append(h('li', {}, body)); }
    }
    return kids;
  };
  for (const s of narrative.filter((s) => !isOpen(s))) out.push(s.title && h('h3', {}, s.title), ...prose(s));

  if (study.chain.length) out.push(h('h2', {}, 'How the work flows'), table(['Step', 'What happens', 'Companies here'], study.chain.map((s) => {
    const here = study.companies.filter((c) => norm(c.facts.valueChain.value) === norm(s.name));
    return h('tr', { class: company && here.includes(company) ? 'here' : null }, h('td', {}, s.name), h('td', {}, isBlank(s.description.value) ? 'Not described yet' : said('', s.description)), h('td', {}, here.length ? here.map((c) => c.name).join(', ') : 'None yet'));
  })));

  /* The company */
  if (company) {
    const top2 = ['description', 'stage', 'differentiation', 'risks'];
    out.push(h('h2', {}, company.name), h('h3', {}, 'Against the market'), facts(standing()),
      h('h3', {}, 'Company details'), facts(COMPANY_FIELDS.filter(([k]) => !top2.includes(k) && filled(company, k)).map(([k, label]) => row(label.replace(' (USD)', ''), said(k, company.facts[k])))));
    if (x.watch && (x.watch.reason || x.watch.nextStep)) out.push(h('h3', {}, 'Why it is on the watchlist'), h('p', {}, x.watch.reason, x.watch.nextStep && ` Next step: ${x.watch.nextStep}`, flag()));
  }

  /* Everyone else */
  const others = study.companies.filter((c) => c !== company);
  if (others.length) {
    out.push(h('h2', {}, company ? 'Other companies in this market' : 'Companies'));
    for (const g of groupByStage(study, others)) for (const c of g.companies) {
      const line = (label, k) => filled(c, k) && h('p', {}, h('strong', {}, `${label}: `), said(k, c.facts[k]));
      out.push(h('div', { class: 'company' }, h('h3', {}, c.name), h('p', { class: 'kind' }, [g.stage ?? 'Stage not known', !isBlank(c.facts.subsector.value) && String(c.facts.subsector.value), !isBlank(c.facts.hq.value) && String(c.facts.hq.value)].filter(Boolean).join('  |  '), sup(['stage', 'subsector', 'hq'].flatMap((k) => (isBlank(c.facts[k].value) ? [] : sourcesOf(c.facts[k]))))),
        filled(c, 'description') && h('p', {}, said('description', c.facts.description)), line('Customers', 'customers'), line('Sets it apart', 'differentiation'), line('Risks', 'risks'), line('Total raised', 'totalRaisedUsd')));
    }
  }
  if (study.funding.length) out.push(h('h2', {}, 'Funding rounds'), table(['Date', 'Company', 'Round', 'Amount', 'Investors'], study.funding.map((r) => h('tr', { class: r.company === company ? 'here' : null },
    h('td', { class: 'plain' }, r.date ? day(r.date) : 'Not known'), h('td', {}, r.company.name), h('td', {}, (r.round || 'Not named').replace(/Series (?=\S)/g, 'Series\u00a0')), h('td', { class: 'num' }, r.amountUsd === null ? 'Not known' : money(r.amountUsd)), h('td', {}, r.investors.join(', ') || 'Not known', proof(r, recordStatus(r)))))));

  /* What is left */
  const open = narrative.filter(isOpen), watch = study.watchlist.filter((w) => w.company !== company && (w.reason || w.nextStep));
  const gaps = [...study.market.filter((f) => isBlank(f.value)).map((f) => f.label)];
  const missing = (company ? [company] : study.companies).map((c) => [c.name, COMPANY_FIELDS.filter(([k]) => isBlank(c.facts[k].value)).map(([, label]) => label.replace(' (USD)', '').toLowerCase())]).filter(([, g]) => g.length);
  if (open.length || watch.length || gaps.length || missing.length) {
    out.push(h('h2', {}, 'What is still open'));
    for (const s of open) out.push(h('h3', {}, 'Questions to answer'), ...prose(s));
    if (watch.length) out.push(h('h3', {}, 'Companies to follow'), h('ul', {}, watch.map((w) => h('li', {}, h('strong', {}, `${w.company.name}. `), w.reason, w.nextStep && ` Next step: ${w.nextStep}`, flag()))));
    if (gaps.length || missing.length) out.push(h('h3', {}, 'Not found yet'), h('ul', {}, gaps.length > 0 && h('li', {}, h('strong', {}, 'Market: '), stop(gaps.join(', ').toLowerCase())), missing.map(([n, g]) => h('li', {}, h('strong', {}, `${n}: `), stop(g.join(', '))))));
  }
  out.push(h('h2', {}, 'Sources'), h('p', { class: 'note' }, 'A verified fact has a source link and the date the page was opened. Company figures are often the company’s own claims. This is research, not investment advice.'),
    h('ol', { class: 'sources' }, sources.all().map((s) => h('li', {}, h('b', {}, String(s.n)), h('span', {}, h('a', { href: s.url }, s.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')))))));
  root.replaceChildren(...out.filter(Boolean));
  document.title = company ? `${company.name} in ${study.name}` : study.name;
}

async function start(root) {
  const want = new URLSearchParams(location.search);
  const data = await (await fetch('/api/all')).json();
  const studies = data.studies.map((s) => parseStudy(s.slug, s.files));
  const study = studies.find((s) => s.slug === want.get('study')), id = want.get('company');
  const company = id ? study?.companies.find((c) => c.id === id) : null;
  if (!study || (id && !company)) throw new Error('That study or company was not found.');
  const figures = { jobs: null, census: {} };
  const ask = async (source, q) => { const r = await fetch(`/api/source?id=${source}&q=${q}`, { headers: { 'X-Vertical-Study': '1' } }); if (!r.ok) throw new Error('No answer'); return r.json(); };
  // The study is still complete without the official figures, so a source that fails is left out.
  await Promise.allSettled([ask('jobs', 'all').then((d) => { figures.jobs = readJobs(d); }), ...PROGRAMS.map((p) => ask('census', p).then((d) => { figures.census[p] = d; }))]);
  drawReport(root, study, company, studies, officialFor(study.naics, figures));
}
const root = typeof document === 'undefined' ? null : document.getElementById('report');
if (root) start(root).then(() => window.studyReady()).catch((e) => { root.textContent = `The study could not be prepared. ${e.message}`; });
