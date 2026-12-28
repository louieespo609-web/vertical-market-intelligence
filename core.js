// Rules for reading, checking and cross-referencing study data. No page code here.

export const STAGES = ['Pre-seed', 'Seed', 'Series A', 'Series B', 'Series C', 'Series D+', 'Public', 'Acquired'];
export const UNKNOWN = '__unknown';

export const COMPANY_FIELDS = [
  ['description', 'What it does'],
  ['website', 'Website'],
  ['stage', 'Stage'],
  ['subsector', 'Subsector'],
  ['valueChain', 'Place in value chain'],
  ['hq', 'Headquarters'],
  ['founded', 'Founded'],
  ['leadership', 'Leadership'],
  ['businessModel', 'Business model'],
  ['customers', 'Customers'],
  ['differentiation', 'Differentiation'],
  ['risks', 'Risks'],
  ['totalRaisedUsd', 'Total raised (USD)'],
  ['investors', 'Investors'],
];
export const MARKET_FACTS = ['Market size', 'Growth rate', 'Main buyers', 'Incumbents', 'Regulation', 'Why now', 'Key risks'];

export const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
export const isBlank = (v) => v == null || (Array.isArray(v) ? v.every(isBlank) : String(v).trim() === '');
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : isBlank(v) ? [] : [v]).filter((x) => !isBlank(x)).map(String);

export function slugify(name) {
  const s = String(name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  if (!s) {
    let hash = 7;
    for (const c of norm(name)) hash = (hash * 31 + c.codePointAt(0)) >>> 0;
    return `item-${hash.toString(36)}`;
  }
  return /^(con|prn|aux|nul|com\d|lpt\d)$/.test(s) ? `${s}-study` : s;
}

export function safeUrl(s) {
  try {
    const u = new URL(String(s).trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}
export function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''))) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
// Every page given for a fact: the main source first, then any others.
export const sourcesOf = (x) => [...new Set([x?.source, ...(x?.also ?? [])].map(safeUrl).filter(Boolean))];
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const hasEvidence = (x) => Boolean(safeUrl(x.source)) && validDate(x.checked) && x.checked <= today();

// blank: nothing entered. unverified: no source link or no valid checked date. verified: both.
export function factStatus(f) {
  if (isBlank(f?.value)) return 'blank';
  return hasEvidence(f) ? 'verified' : 'unverified';
}
export const recordStatus = (r) => (hasEvidence(r) ? 'verified' : 'unverified');

function toFact(raw) {
  if (!isObject(raw)) return { value: raw ?? null, source: '', also: [], checked: '' };
  const value = isObject(raw.value) ? JSON.stringify(raw.value) : raw.value ?? null;
  return { value, source: String(raw.source ?? ''), also: list(raw.alsoSources), checked: String(raw.checked ?? '') };
}

export function parseStudy(slug, files) {
  const errors = [];
  const fail = (file, message) => errors.push({ file, message });
  const broken = new Set();
  const read = (name) => {
    const f = files[name];
    if (f && typeof f.text === 'string') return f.text;
    broken.add(name);
    fail(name, f?.error ? `Could not be read: ${f.error}` : 'File is missing.');
    return null;
  };
  const json = (name, wantArray) => {
    const text = read(name);
    if (text === null) return wantArray ? [] : {};
    try {
      const v = JSON.parse(text);
      if (wantArray ? Array.isArray(v) : isObject(v)) return v;
      fail(name, wantArray ? 'Must be a list, starting with [ and ending with ].' : 'Must be a group, starting with { and ending with }.');
    } catch (e) { fail(name, `Not valid JSON: ${e.message}`); }
    broken.add(name);
    return wantArray ? [] : {};
  };
  const rows = (name) => json(name, true).filter((r, i) => {
    if (isObject(r)) return true;
    fail(name, `Entry ${i + 1} must be a group in { }.`);
    return false;
  });
  const amount = (file, label, v) => {
    if (isBlank(v)) return null;
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v;
    fail(file, `${label} must be a plain number such as 1500000, not ${JSON.stringify(v)}. It is shown as blank.`);
    return null;
  };

  const meta = json('study.json', false);
  const stages = list(meta.stages).length ? list(meta.stages) : STAGES;
  const market = rows('market.json').map((r, i) => {
    if (isBlank(r.label)) fail('market.json', `Entry ${i + 1} has no label.`);
    return { label: String(r.label ?? 'Unnamed fact'), ...toFact(r) };
  });
  const chain = rows('value-chain.json').flatMap((r, i) => {
    if (isBlank(r.name)) { fail('value-chain.json', `Entry ${i + 1} has no name.`); return []; }
    return [{ name: String(r.name), description: toFact(r.description) }];
  });

  const byId = new Map();
  const names = new Set();
  const companies = rows('companies.json').flatMap((r, i) => {
    if (isBlank(r.name) || isBlank(r.id)) { fail('companies.json', `Entry ${i + 1} needs both an id and a name.`); return []; }
    const id = String(r.id);
    if (byId.has(id)) { fail('companies.json', `The id "${id}" is used more than once. Only the first is shown.`); return []; }
    if (names.has(norm(r.name))) fail('companies.json', `"${r.name}" is listed more than once.`);
    names.add(norm(r.name));
    const facts = Object.fromEntries(COMPANY_FIELDS.map(([k]) => [k, toFact(r[k])]));
    facts.totalRaisedUsd.value = amount('companies.json', `${r.name}: totalRaisedUsd`, facts.totalRaisedUsd.value);
    facts.investors.value = list(facts.investors.value);
    const link = facts.valueChain.value;
    if (!isBlank(link) && !broken.has('value-chain.json') && !chain.some((c) => norm(c.name) === norm(link))) {
      fail('companies.json', `${r.name}: "${link}" is not a stage in value-chain.json.`);
    }
    const c = { id, name: String(r.name), facts };
    byId.set(id, c);
    return [c];
  });
  const known = (file, r, i) => {
    if (byId.has(String(r.companyId ?? ''))) return true;
    if (!broken.has('companies.json')) fail(file, `Entry ${i + 1}: companyId "${r.companyId ?? ''}" does not match any company.`);
    return false;
  };
  const funding = rows('funding.json').flatMap((r, i) => {
    if (!known('funding.json', r, i)) return [];
    const company = byId.get(String(r.companyId));
    let date = isBlank(r.date) ? '' : String(r.date);
    if (date && !(validDate(date) || /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(date))) {
      fail('funding.json', `${company.name}: date "${date}" must look like 2026, 2026-03 or 2026-03-15. It is shown as blank.`);
      date = '';
    }
    return [{
      company, date, round: String(r.round ?? ''), amountUsd: amount('funding.json', `${company.name}: amountUsd`, r.amountUsd),
      investors: list(r.investors), source: String(r.source ?? ''), also: list(r.alsoSources), checked: String(r.checked ?? ''),
    }];
  }).sort((a, b) => (a.date ? 0 : 1) - (b.date ? 0 : 1) || b.date.localeCompare(a.date));
  const watchlist = rows('watchlist.json').flatMap((r, i) => (known('watchlist.json', r, i) ? [{
    company: byId.get(String(r.companyId)), priority: String(r.priority ?? ''), reason: String(r.reason ?? ''),
    nextStep: String(r.nextStep ?? ''), added: String(r.added ?? ''),
  }] : []));

  const pool = [...list(meta.subsectors), ...companies.map((c) => c.facts.subsector.value)].filter((s) => !isBlank(s)).map(String);
  const subsectors = [...new Map(pool.map((s) => [norm(s), s])).values()];
  const extra = companies.map((c) => c.facts.stage.value).filter((s) => !isBlank(s) && !stages.some((x) => norm(x) === norm(s))).map(String);
  const allStages = [...stages, ...new Map(extra.map((s) => [norm(s), s])).values()];

  return {
    slug, name: isBlank(meta.name) ? slug : String(meta.name), naics: String(meta.naics ?? ''), stages: allStages, subsectors, market,
    marketText: read('market.md') ?? '', chain, companies, funding, watchlist, errors,
    companiesText: files['companies.json']?.text ?? null, fundingText: files['funding.json']?.text ?? null,
    fundingBroken: broken.has('funding.json'), searchTerms: isBlank(meta.searchTerms) ? '' : String(meta.searchTerms), companiesBroken: broken.has('companies.json'),
  };
}

export function applyFilters(study, { q = '', stage = '', subsector = '' } = {}) {
  const words = norm(q).split(' ').filter(Boolean);
  const pick = (f, want) => !want || (want === UNKNOWN ? isBlank(f.value) : norm(f.value) === norm(want));
  const hit = (text) => words.every((w) => norm(text).includes(w));
  const text = (c) => [c.name, ...Object.values(c.facts).map((f) => list(f.value).join(' '))].join(' ');
  const base = (c) => pick(c.facts.stage, stage) && pick(c.facts.subsector, subsector);
  return {
    companies: study.companies.filter((c) => base(c) && hit(text(c))),
    funding: study.funding.filter((r) => base(r.company) && hit([text(r.company), r.round, r.date, ...r.investors].join(' '))),
    watchlist: study.watchlist.filter((w) => base(w.company) && hit([text(w.company), w.reason, w.nextStep, w.priority].join(' '))),
  };
}

export function groupByStage(study, companies) {
  const groups = study.stages.map((s) => ({ stage: s, companies: companies.filter((c) => norm(c.facts.stage.value) === norm(s)) }));
  groups.push({ stage: null, companies: companies.filter((c) => isBlank(c.facts.stage.value)) });
  return groups.filter((g) => g.companies.length);
}

export function evidence(study) {
  const facts = [...study.market, ...study.chain.map((c) => c.description), ...study.companies.flatMap((c) => Object.values(c.facts))];
  const count = { verified: 0, unverified: 0, blank: 0, total: facts.length };
  for (const f of facts) count[factStatus(f)]++;
  return count;
}

export function median(ns) {
  if (!ns.length) return null;
  const s = [...ns].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function crossReference(study, company, allStudies = []) {
  const others = study.companies.filter((c) => c !== company);
  const peers = Object.fromEntries(['stage', 'subsector', 'valueChain'].map((k) => {
    const value = company.facts[k].value;
    return [k, isBlank(value) ? null : others.filter((c) => norm(c.facts[k].value) === norm(value))];
  }));

  // Only verified totals are compared; blanks are left out, never treated as zero.
  const total = (c) => (factStatus(c.facts.totalRaisedUsd) === 'verified' ? c.facts.totalRaisedUsd.value : null);
  const peerTotals = others.map(total).filter((n) => n !== null);
  const own = total(company);
  const funding = {
    own, median: median(peerTotals), counted: peerTotals.length, peers: others.length,
    rank: own === null || !peerTotals.length ? null : 1 + peerTotals.filter((n) => n > own).length,
  };

  const backers = (c) => new Map([...c.facts.investors.value, ...study.funding.filter((r) => r.company === c).flatMap((r) => r.investors)].map((n) => [norm(n), n]));
  const mine = backers(company);
  const sharedInvestors = others.flatMap((c) => {
    const shared = [...backers(c).keys()].filter((k) => mine.has(k)).map((k) => mine.get(k));
    return shared.length ? [{ company: c, investors: shared }] : [];
  });
  const gaps = { blank: [], unverified: [] };
  for (const [k, label] of COMPANY_FIELDS) gaps[factStatus(company.facts[k])]?.push(label);
  const elsewhere = allStudies.filter((s) => s.slug !== study.slug)
    .flatMap((s) => s.companies.filter((c) => norm(c.name) === norm(company.name)).map((c) => ({ study: s, company: c })));
  return { peers, funding, sharedInvestors, gaps, elsewhere, rounds: study.funding.filter((r) => r.company === company), watch: study.watchlist.find((w) => w.company === company) ?? null };
}

const pretty = (v) => `${JSON.stringify(v, null, 2)}\n`;
const blankFact = () => ({ value: null, source: '', checked: '' });

export function newCompany(name, usedIds = []) {
  const base = slugify(name);
  let id = base;
  for (let n = 2; usedIds.includes(id); n++) id = `${base}-${n}`;
  const c = { id, name: name.trim() };
  for (const [k] of COMPANY_FIELDS) c[k] = k === 'investors' ? { ...blankFact(), value: [] } : blankFact();
  return c;
}
export function addCompany(text, name) {
  const rows = JSON.parse(text);
  const company = newCompany(name, rows.map((r) => String(r?.id)));
  return { id: company.id, text: pretty([...rows, company]) };
}
export function newStudyFiles(name, companyName = '') {
  return {
    'study.json': pretty({ name: name.trim(), subsectors: [], stages: STAGES }),
    'market.md': '## Overview\n\n## What is changing\n\n## Open questions\n',
    'market.json': pretty(MARKET_FACTS.map((label) => ({ label, ...blankFact() }))),
    'value-chain.json': '[]\n',
    'companies.json': companyName.trim() ? pretty([newCompany(companyName)]) : '[]\n',
    'funding.json': '[]\n',
    'watchlist.json': '[]\n',
  };
}

export function researchBrief(study, company, dataDir) {
  const folder = `${dataDir}\\${study.slug}`;
  const fact = '{ "value": null, "source": "", "checked": "" }';
  return `Research the "${study.name}" vertical as a whole${company ? `, and ${company.name} in depth, then cross-reference the two` : ''}.

Rules
- Never guess or estimate. If you cannot find a fact, leave its value null (or [] for investors).
- Every fact needs "source" (a full https link to the page that states it) and "checked" (the date you opened it, YYYY-MM-DD). Without both, the app labels it unverified.
- Where a second, independent page agrees, add "alsoSources": ["https://..."] next to "source".
- Amounts are plain US dollar numbers: 1500000, not "$1.5M".
- Keep existing entries and ids. Do not replace a verified fact unless a newer source contradicts it.

Files, in ${folder}
If you cannot edit these files directly, reply with the full contents of each file you changed.

1. study.json: fill "subsectors" with a list of names. Keep "name" and "stages".
2. market.md: a short narrative. Put a [source](https://...) link in every paragraph and bullet.
3. market.json: fill the value, source and checked of each labelled fact. Add facts if useful.
4. value-chain.json: a list, in order from upstream to downstream:
   { "name": "", "description": ${fact} }
5. companies.json: one entry per company. Copy an existing entry's shape:
   { "id": "lowercase-with-dashes", "name": "", ${COMPANY_FIELDS.map(([k]) => `"${k}": ${k === 'investors' ? fact.replace('null', '[]') : fact}`).join(', ')} }
   - stage must be one of: ${study.stages.join(', ')}
   - valueChain must match a name in value-chain.json exactly.
6. funding.json: one entry per funding round:
   { "companyId": "", "round": "", "date": "YYYY-MM-DD", "amountUsd": null, "investors": [], "source": "", "checked": "" }
7. watchlist.json: leave this to me unless I ask. Shape:
   { "companyId": "", "priority": "", "reason": "", "nextStep": "", "added": "YYYY-MM-DD" }
${company ? `
For ${company.name} (id "${company.id}")
- Fill every field you can source, and add all of its funding rounds.
- Add its closest competitors as companies in this vertical, so the cross-reference has peers to compare.
- Set its stage, subsector and valueChain using the same wording as its peers.
` : ''}
When finished, list what you could not verify and any sources that disagree.
`;
}

// Fills one blank company fact. Anything already entered is never replaced.
export function setFact(text, companyId, key, fact) {
  const rows = JSON.parse(text);
  const row = rows.find((r) => String(r?.id) === companyId);
  if (!row || !COMPANY_FIELDS.some(([k]) => k === key)) throw new Error('That company or field was not found.');
  if (!isBlank(toFact(row[key]).value)) throw new Error('That field already has a value.');
  row[key] = fact;
  return pretty(rows);
}
export function addRound(text, round) {
  const rows = JSON.parse(text);
  if (rows.some((r) => r?.companyId === round.companyId && r?.source === round.source)) throw new Error('That filing is already saved.');
  return pretty([...rows, round]);
}
export { today };
