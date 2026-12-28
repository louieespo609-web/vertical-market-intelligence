// Works across studies: what is out of date, what changed, how things compare, and how companies score. No page code here.
import { COMPANY_FIELDS, factStatus, isBlank, median, norm, recordStatus, sourcesOf } from './core.js';

/* Out of date */
export const STALE_DAYS = 60;
const days = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);
export const isStale = (x, now) => /^\d{4}-\d{2}-\d{2}$/.test(x?.checked ?? '') && days(x.checked, now) > STALE_DAYS;

// Every entry that carries a source, with a stable key so two visits can be compared.
function everything(study) {
  const out = [], used = new Map();
  const add = (key, x) => { const n = used.get(key) ?? 0; used.set(key, n + 1); out.push({ key: `${study.slug}/${key}${n ? `#${n + 1}` : ''}`, study, ...x }); };
  for (const f of study.market) add(`market/${norm(f.label)}`, { kind: 'market', title: f.label, value: f.value, item: f, status: factStatus(f) });
  for (const s of study.chain) add(`chain/${norm(s.name)}`, { kind: 'chain', title: s.name, value: s.description.value, item: s.description, status: factStatus(s.description) });
  for (const c of study.companies) for (const [k, label] of COMPANY_FIELDS) add(`company/${c.id}/${k}`, { kind: 'company', company: c, title: `${c.name}: ${label}`, field: k, value: c.facts[k].value, item: c.facts[k], status: factStatus(c.facts[k]) });
  for (const r of study.funding) add(`funding/${r.company.id}/${norm(r.round)}/${r.date}`, { kind: 'funding', company: r.company, title: `${r.company.name}: ${r.round || 'round'}`, value: [r.round || 'round', r.amountUsd, ...r.investors], item: r, status: recordStatus(r) });
  return out;
}
export function recheckList(studies, now) {
  const dated = studies.flatMap(everything).filter((e) => e.status === 'verified');
  const stale = dated.filter((e) => isStale(e.item, now)).sort((a, b) => a.item.checked.localeCompare(b.item.checked));
  const oldest = dated.reduce((m, e) => (!m || e.item.checked < m ? e.item.checked : m), '');
  return { stale: stale.map((e) => ({ ...e, age: days(e.item.checked, now), url: sourcesOf(e.item)[0] ?? '' })), checked: dated.length, oldest };
}

/* What changed since a saved point */
function hash(s) { let a = 5381; for (let i = 0; i < s.length; i++) a = (a * 33 ^ s.charCodeAt(i)) >>> 0; return a.toString(36); }
export function snapshot(studies) {
  const out = {};
  for (const s of studies) if (!s.errors.length) { out[`${s.slug}/`] = ''; for (const e of everything(s)) out[e.key] = isBlank(e.value) ? '' : `${hash(JSON.stringify(e.value))}|${e.item.checked}`; }
  return out;
}
export function changesSince(before, studies) {
  const out = [];
  for (const study of studies) {
    if (study.errors.length) continue; // a broken file would look like everything was deleted
    if (!(`${study.slug}/` in before)) { out.push({ type: 'study', study, title: study.name }); continue; }
    const now = everything(study), added = new Set();
    for (const c of study.companies) if (!(`${study.slug}/company/${c.id}/${COMPANY_FIELDS[0][0]}` in before)) { added.add(c); out.push({ type: 'company', study, company: c, title: c.name }); }
    for (const e of now) {
      const [was, wasChecked] = (before[e.key] ?? '').split('|'), is = isBlank(e.value) ? '' : hash(JSON.stringify(e.value));
      if (e.kind === 'company' && added.has(e.company)) continue;
      if (was === is && (!is || wasChecked === e.item.checked)) continue;
      const type = was === is ? 'rechecked' : !is ? 'cleared' : e.kind === 'funding' && !was ? 'funding' : !was ? 'filled' : 'edited';
      out.push({ ...e, type });
    }
    const left = new Set(now.map((e) => e.key)), gone = Object.keys(before).filter((k) => k.startsWith(`${study.slug}/`) && k !== `${study.slug}/` && !left.has(k));
    const names = new Set(gone.map((k) => { const [, kind, id] = k.split('/'); return kind === 'company' ? `Company ${id}` : `${{ funding: 'Funding round of', chain: 'Value chain step', market: 'Market fact' }[kind]} ${id}`; }));
    for (const title of names) out.push({ type: 'removed', study, title });
  }
  return out;
}
const isoBefore = (now, n) => new Date(Date.parse(`${now}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
export function recentRounds(studies, now, within = 90) {
  const from = isoBefore(now, within);
  return studies.flatMap((study) => study.funding.filter((r) => r.date.length >= 7 && r.date.padEnd(10, '-31') >= from && r.date <= now).map((r) => ({ ...r, study }))).sort((a, b) => b.date.localeCompare(a.date));
}

/* Comparing */
// Other names the same investor goes by in sources.
const ALSO = { sequoia: 'sequoia capital', a16z: 'andreessen horowitz', nea: 'new enterprise associates', 'kleiner perkins caufield & byers': 'kleiner perkins', bessemer: 'bessemer venture partners', gv: 'google ventures', yc: 'y combinator' };
const investorKey = (n) => ALSO[norm(n)] ?? norm(n);
const sure = (f) => (factStatus(f) === 'verified' ? f.value : null);
export const rowsOf = (studies) => studies.flatMap((study) => study.companies.map((company) => ({ key: `${study.slug}.${company.id}`, study, company, rounds: study.funding.filter((r) => r.company === company) })));
const backersOf = ({ company, rounds }) => new Map([...(factStatus(company.facts.investors) === 'verified' ? company.facts.investors.value : []), ...rounds.filter((r) => recordStatus(r) === 'verified').flatMap((r) => r.investors)].map((n) => [investorKey(n), n]));
// Investors behind two or more companies. The same company listed in two studies counts once.
export function sharedInvestors(studies) {
  const by = new Map();
  for (const row of rowsOf(studies)) for (const [k, name] of backersOf(row)) {
    const x = by.get(k) ?? { name, rows: [] };
    if (!x.rows.some((r) => norm(r.company.name) === norm(row.company.name))) x.rows.push(row);
    by.set(k, x);
  }
  return [...by.values()].filter((x) => x.rows.length > 1).map((x) => ({ ...x, sectors: new Set(x.rows.map((r) => r.study.slug)).size }))
    .sort((a, b) => b.sectors - a.sectors || b.rows.length - a.rows.length || a.name.localeCompare(b.name));
}
export function sectorRow(study, official) {
  const raised = study.companies.map((c) => sure(c.facts.totalRaisedUsd)).filter((n) => n !== null);
  const dates = study.funding.filter((r) => recordStatus(r) === 'verified' && r.date).map((r) => r.date);
  return { study, official, companies: study.companies.length, medianRaised: median(raised), raisedFrom: raised.length, lastRound: dates[0] ?? '',
    sales: official?.sales?.year ?? null, salesGrowth: official?.sales?.growth ?? null, jobs: official?.jobs?.value ?? null, jobsGrowth: official?.jobs?.growth ?? null };
}

/* Scoring */
export const CRITERIA = [
  ['growth', 'Sector growth', 3, 'Official sector sales, latest three months against a year earlier'],
  ['stage', 'Earlier stage', 2, 'Pre-seed ranks highest'],
  ['recent', 'Raised recently', 2, 'Date of the latest verified round'],
  ['raised', 'More money raised', 1, 'Verified total raised'],
  ['backers', 'Connected investors', 1, 'Investors who also back another company in this dataset'],
  ['crowd', 'Less competition', 2, 'Fewer companies in the same subsector of this dataset, not of the whole market'],
];
export const DEFAULT_WEIGHTS = Object.fromEntries(CRITERIA.map(([k, , w]) => [k, w]));
export const NEEDED = 0.6; // share of the weight that must rest on real data before a company is ranked

// Each measure becomes 0 to 100 by where the company stands among the others that have it. Missing data stays missing.
export function scoreAll(studies, weights, growthOf, { privateOnly = true } = {}) {
  const shared = new Set(sharedInvestors(studies).map((x) => investorKey(x.name)));
  const rows = rowsOf(studies).map((row) => {
    const { study, company } = row, f = company.facts, stage = sure(f.stage), at = stage === null ? -1 : study.stages.findIndex((s) => norm(s) === norm(stage));
    const backers = [...backersOf(row).keys()], sub = sure(f.subsector);
    const dates = row.rounds.filter((r) => recordStatus(r) === 'verified' && r.date).map((r) => r.date.padEnd(10, '-01'));
    return { ...row, stage, raw: { growth: growthOf(study) ?? null, stage: at < 0 ? null : -at, recent: dates.length ? Date.parse(dates.sort().at(-1)) || null : null, raised: sure(f.totalRaisedUsd),
      backers: backers.length ? backers.filter((k) => shared.has(k)).length : null, crowd: sub === null ? null : -study.companies.filter((c) => c !== company && norm(sure(c.facts.subsector)) === norm(sub)).length } };
  }).filter((r) => !privateOnly || !/^(public|acquired)$/i.test(r.stage ?? ''));
  const values = Object.fromEntries(CRITERIA.map(([k]) => [k, rows.map((r) => r.raw[k]).filter((v) => v !== null)]));
  const all = CRITERIA.reduce((n, [k]) => n + weights[k], 0);
  for (const r of rows) {
    r.parts = Object.fromEntries(CRITERIA.map(([k]) => {
      const v = r.raw[k], list = values[k];
      if (v === null || list.length < 2) return [k, null];
      const below = list.filter((x) => x < v).length, same = list.filter((x) => x === v).length - 1;
      return [k, (below + same / 2) / (list.length - 1) * 100];
    }));
    const has = CRITERIA.filter(([k]) => r.parts[k] !== null), w = has.reduce((n, [k]) => n + weights[k], 0);
    r.coverage = all ? w / all : 0;
    r.score = w ? has.reduce((n, [k]) => n + weights[k] * r.parts[k], 0) / w : null;
  }
  const ranked = rows.filter((r) => r.score !== null && r.coverage >= NEEDED).sort((a, b) => b.score - a.score || a.company.name.localeCompare(b.company.name));
  ranked.forEach((r, i) => { r.rank = i + 1; r.priority = i < ranked.length / 3 ? 'High' : i < ranked.length * 2 / 3 ? 'Medium' : 'Low'; });
  return { ranked, unranked: rows.filter((r) => !ranked.includes(r)) };
}
