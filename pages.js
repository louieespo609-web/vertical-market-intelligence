// The three pages that look across every study: What changed, Compare and Score.
import { COMPANY_FIELDS, factStatus, isBlank, norm, recordStatus, today } from './core.js';
import { CRITERIA, DEFAULT_WEIGHTS, STALE_DAYS, changesSince, recentRounds, recheckList, rowsOf, scoreAll, sectorRow, sharedInvestors, snapshot } from './insight.js';
import { PROGRAMS, officialFor, readJobs } from './official.js';

import { aboutCompany } from './relevance.js';
import { ALL, mergeNews } from './sources.js';
import { request } from './live.js';

export const PAGES = [['~changes', 'What changed'], ['~compare', 'Compare'], ['~score', 'Score']];
const SEEN = 'vertical-study-seen', WEIGHTS = 'vertical-study-weights', HOURS = 36e5;
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export function createPages({ $, h, money, link, evidenceLine, showValue, studies, onOfficial, notice }) {
  let page = '', arg = '', sort = { by: 'salesGrowth', down: true }, only = true, shown = 40;
  const official = { data: { jobs: null, census: {} }, errors: [], at: 0, busy: false };
  const news = { items: [], state: 'idle', at: 0, failed: 0, key: '' };
  const pct = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}%`;
  const blank = (why = 'No verified figure') => h('span', { class: 'none', title: why }, 'No data');
  const ext = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text);
  const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
  const at = (r) => h('a', { href: link(r.study, r.company) }, r.company.name);
  const table = (heads, rows) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map((x) => (x instanceof Node ? x : h('th', { scope: 'col' }, x))))), h('tbody', {}, rows)));

  /* Official figures, read once and again after 12 hours */
  async function loadOfficial() {
    if (official.busy || Date.now() - official.at < (official.errors.length ? HOURS / 6 : 12 * HOURS)) return;
    official.busy = true;
    const errors = [];
    const one = async (label, run) => { try { await run(); } catch (e) { errors.push(`${label}: ${e instanceof SyntaxError ? 'Sent a reply that could not be read.' : e.message}`); } };
    await Promise.all([one('Labor Department', async () => { official.data.jobs = readJobs(JSON.parse(await request('jobs', 'all'))); }),
      ...PROGRAMS.map((p) => one(`Census ${p}`, async () => { official.data.census[p] = JSON.parse(await request('census', p)); }))]);
    Object.assign(official, { errors, at: Date.now(), busy: false });
    onOfficial(); draw();
  }
  const figures = (study) => officialFor(study.naics, official.data);
  const growthOf = (study) => figures(study)?.sales?.growth ?? null;
  const officialProblem = () => (official.busy && !official.at ? h('p', { class: 'hint' }, 'Loading official figures') : official.errors.length ? h('p', { class: 'warn' }, `Some official figures could not be loaded. ${official.errors.join(' ')}`) : '');
  // Shown at the top of the Market section of each study.
  function officialPanel(study) {
    const f = figures(study);
    if (!f) return '';
    const row = (label, value, change, x) => h('div', { class: 'fact' }, h('dt', {}, label), h('dd', {}, h('div', { class: 'figure' }, value), h('div', {}, change), h('span', { class: 'evidence' }, ext(x.url, new URL(x.url).hostname.replace(/^www\./, '')), ` ${x.period}${x.preliminary ? ', preliminary' : ''}`)));
    const rows = [
      f.sales?.year != null && row(`${f.measure}, last 12 months`, money(f.sales.year), f.sales.growth === null ? '' : `${pct(f.sales.growth)} in the latest three months, against a year earlier`, f.sales),
      f.jobs && row('Jobs', f.jobs.value.toLocaleString('en-US'), f.jobs.growth === null ? '' : `${pct(f.jobs.growth)} against a year earlier`, f.jobs)].filter(Boolean);
    return h('div', { class: 'official' }, h('h3', {}, 'Official figures'), h('p', { class: 'hint' }, 'US only, from the Census Bureau and Labor Department. They update by themselves. Sales are not adjusted for inflation.'),
      rows.length ? h('dl', { class: 'facts' }, rows) : '', f.noSurvey ? h('p', { class: 'hint' }, 'The Census Bureau has no monthly or quarterly sales survey for this sector.') : '', officialProblem());
  }

  /* What changed */
  const start = () => { if (!read(SEEN)?.snap && studies().length) write(SEEN, { at: new Date().toISOString(), snap: snapshot(studies()) }); };
  const watched = () => studies().flatMap((study) => study.watchlist.map((w) => ({ study, company: w.company })));
  // Reads each paper's sections once and looks for every watched company in them, then asks Hacker News company by company.
  async function loadNews() {
    const list = watched(), key = list.map((r) => r.company.name).join('|');
    if (!list.length || news.state === 'loading' || (news.key === key && Date.now() - news.at < HOURS / 2)) return;
    Object.assign(news, { state: 'loading', key, failed: 0 });
    const found = [], from = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
    const queue = [];
    
    for (const r of list) queue.push(['hackernews', r.company.name, [r]]);
    const work = async () => {
      for (let job; (job = queue.shift());) {
        const [id, q, who] = job;
        try {
          const items = ALL[id].parse(ALL[id].paper ? await request(id, q) : JSON.parse(await request(id, q)));
          for (const r of who) { const is = aboutCompany(r.company, r.study.searchTerms || r.study.name); for (const x of items) if (x.date >= from && is(x)) found.push({ ...x, row: r }); }
        } catch { news.failed++; }
      }
    };
    await Promise.all([1, 2, 3, 4].map(work));
    Object.assign(news, { items: mergeNews([found]), state: 'ok', at: Date.now() });
    draw();
  }
  const WORDS = { study: 'New study', company: 'New company', funding: 'New funding', filled: 'Filled in', edited: 'Edited', rechecked: 'Checked again', cleared: 'Cleared', removed: 'Removed' };
  function changesPage() {
    const now = today(), base = read(SEEN), list = base?.snap ? changesSince(base.snap, studies()) : [];
    const rank = Object.keys(WORDS); list.sort((a, b) => rank.indexOf(a.type) - rank.indexOf(b.type));
    const since = base?.at ? new Date(base.at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const rounds = recentRounds(studies(), now), old = recheckList(studies(), now);
    const more = (all, render) => [h('ul', { class: 'log' }, all.slice(0, shown).map(render)), all.length > shown ? h('button', { type: 'button', onclick: () => { shown += 100; draw(); } }, `Show more of ${all.length}`) : ''];
    return [h('h2', {}, 'What changed'),
      h('section', {}, h('h3', {}, 'Data since you last looked', h('span', { class: 'count' }, ` ${list.length}`)),
        h('p', { class: 'hint' }, since ? `Compared with ${since}. Kept in this browser. ` : 'This browser could not save a starting point, so there is nothing to compare with. ',
          list.length ? h('button', { type: 'button', onclick: () => { write(SEEN, { at: new Date().toISOString(), snap: snapshot(studies()) }); draw(); } }, 'Mark all as seen') : ''),
        list.length ? more(list, (c) => h('li', {}, h('b', {}, WORDS[c.type]), h('span', {}, c.company && c.type !== 'removed' ? h('a', { href: link(c.study, c.company) }, c.title) : c.type === 'removed' ? c.title : h('a', { href: link(c.study) }, c.title), c.type === 'filled' || c.type === 'edited' ? h('span', { class: 'detail' }, shorten(c)) : ''), h('span', { class: 'count' }, c.type === 'study' ? '' : c.study.name)))
          : h('p', {}, 'Nothing has changed.')),
      h('section', {}, h('h3', {}, 'Funding in the last 90 days', h('span', { class: 'count' }, ` ${rounds.length}`)),
        rounds.length ? table(['Date', 'Company', 'Round', 'Amount', 'Evidence'], rounds.map((r) => h('tr', {}, h('td', {}, r.date), h('td', {}, at(r), h('span', { class: 'detail' }, r.study.name)), h('td', {}, r.round), h('td', {}, r.amountUsd === null ? blank('Amount not entered') : money(r.amountUsd)), h('td', {}, evidenceLine(r, recordStatus(r))))))
          : h('p', { class: 'hint' }, 'No rounds in this dataset are that recent.')),
      h('section', {}, h('h3', {}, 'News naming watchlist companies', h('span', { class: 'count' }, news.state === 'ok' ? ` ${news.items.length}` : '')),
        h('p', { class: 'hint' }, 'From the last 90 days of Hacker News. Matched by name only, so a story may be about something else with the same name.'),
        news.state !== 'ok' ? h('p', {}, watched().length ? 'Looking for headlines' : 'Your watchlists are empty.') : news.items.length ? h('ul', { class: 'feed' }, news.items.slice(0, 60).map((x) => h('li', {}, ext(x.url, x.title), h('span', { class: 'meta' }, [x.publisher, x.date].filter(Boolean).join(', ')), h('span', { class: 'detail' }, 'Names ', at(x.row))))) : h('p', {}, 'No recent headlines name a watched company.'),
        news.state === 'ok' && news.failed ? h('p', { class: 'warn' }, `${plural(news.failed, 'search', 'searches')} did not get an answer, so some headlines may be missing.`) : ''),
      h('section', {}, h('h3', {}, 'Facts to check again', h('span', { class: 'count' }, ` ${old.stale.length}`)),
        h('p', { class: 'hint' }, `Verified facts last checked more than ${STALE_DAYS} days ago. After opening the source, update the checked date in the data file.`),
        old.stale.length ? [h('button', { type: 'button', onclick: () => copy(old.stale) }, 'Copy this list for my agent'), more(old.stale, (e) => h('li', {}, h('b', {}, `${e.age} days`), h('span', {}, ext(e.url, e.title)), h('span', { class: 'count' }, e.study.name)))]
          : h('p', {}, old.checked ? `None. All ${plural(old.checked, 'verified fact')} were checked within ${STALE_DAYS} days, the oldest on ${old.oldest}.` : 'No verified facts yet.'))];
  }
  const shorten = (c) => { const v = Array.isArray(c.value) ? c.value.join(', ') : c.field === 'totalRaisedUsd' ? money(c.value) : String(c.value); return v.length > 160 ? `${v.slice(0, 157)}...` : v; };
  async function copy(list) {
    const text = `Open each source below and check that it still supports the fact. If it does, change "checked" to today's date in the data file. If the fact has changed, update the value, source and date. Never guess.\n\n${list.map((e) => `- ${e.study.name}, ${e.title}: ${Array.isArray(e.value) ? e.value.filter((x) => x != null).join(', ') : e.value} (${e.url}, checked ${e.item.checked})`).join('\n')}\n`;
    try { await navigator.clipboard.writeText(text); notice('List copied.'); } catch { notice('Copying was blocked by the browser.', null, true); }
  }

  /* Compare */
  const setPicked = (keys) => { history.replaceState(null, '', `#/~compare${keys.length ? `/${keys.map(encodeURIComponent).join(',')}` : ''}`); arg = keys.join(','); draw(); };
  function comparePage() {
    const all = rowsOf(studies()), keys = arg.split(',').filter(Boolean), picked = keys.map((k) => all.find((r) => r.key === k)).filter(Boolean);
    const name = (r) => `${r.company.name} (${r.study.name})`;
    const input = h('input', { id: 'pick', list: 'pick-list', placeholder: 'Type a company', autocomplete: 'off' });
    const add = (e) => { e.preventDefault(); const v = norm(input.value), r = all.find((x) => norm(name(x)) === v) ?? all.find((x) => norm(x.company.name) === v);
      if (!r) notice(`No company called “${input.value.trim()}” is in your studies.`, null, true); else { notice(); setPicked([...new Set([...picked.map((x) => x.key), r.key])].slice(-4)); $('pick')?.focus(); } };
    const cell = (r, k) => { const f = r.company.facts[k]; return h('td', {}, isBlank(f.value) ? blank('Blank') : [h('div', {}, showValue(k, f)), evidenceLine(f, factStatus(f))]); };
    const lead = (r) => r.rounds[0];
    const sectors = studies().filter((s) => s.companies.length || s.naics).map((s) => sectorRow(s, figures(s)));
    const dir = sort.down ? -1 : 1, val = (r) => (sort.by === 'name' ? r.study.name : r[sort.by]);
    sectors.sort((a, b) => { const x = val(a), y = val(b), none = (v) => v === null || v === ''; if (none(x) || none(y)) return none(x) - none(y); return dir * (typeof x === 'string' ? x.localeCompare(y) : x - y); });
    const head = (by, label) => h('th', { scope: 'col', 'aria-sort': sort.by === by ? (sort.down ? 'descending' : 'ascending') : null }, h('button', { type: 'button', class: 'sort', onclick: () => { sort = { by, down: sort.by === by ? !sort.down : by !== 'name' }; draw(); } }, label, sort.by === by ? (sort.down ? ' ↓' : ' ↑') : ''));
    const shared = sharedInvestors(studies()), across = shared.filter((x) => x.sectors > 1).length;
    return [h('h2', {}, 'Compare'),
      h('section', {}, h('h3', {}, 'Companies side by side'),
        h('form', { class: 'pick', onsubmit: add }, h('label', {}, 'Add up to four companies', input), h('button', { class: 'primary' }, 'Add'), h('datalist', { id: 'pick-list' }, all.map((r) => h('option', { value: name(r) })))),
        picked.length ? table(['', ...picked.map((r) => h('th', { scope: 'col' }, at(r), h('span', { class: 'detail' }, r.study.name), h('button', { type: 'button', class: 'sort', 'aria-label': `Remove ${r.company.name}`, onclick: () => setPicked(picked.filter((x) => x !== r).map((x) => x.key)) }, 'Remove')))],
          [...['stage', 'totalRaisedUsd', 'investors', 'customers', 'businessModel', 'differentiation', 'risks', 'description', 'subsector', 'founded', 'hq', 'leadership'].map((k) => h('tr', {}, h('th', { scope: 'row' }, COMPANY_FIELDS.find(([x]) => x === k)[1]), picked.map((r) => cell(r, k)))),
            h('tr', {}, h('th', { scope: 'row' }, 'Latest round'), picked.map((r) => h('td', {}, lead(r) ? [h('div', {}, `${lead(r).date || 'No date'}: ${lead(r).round}${lead(r).amountUsd === null ? '' : `, ${money(lead(r).amountUsd)}`}`), evidenceLine(lead(r), recordStatus(lead(r)))] : blank('None recorded'))))])
          : h('p', { class: 'hint' }, 'Choose companies from any sector to see their stage, funding, investors and customers together.')),
      h('section', {}, h('h3', {}, 'Sectors'), h('p', { class: 'hint' }, 'Sales and jobs are official US figures. Sales change compares the latest three months with a year earlier, before inflation. Surveys measure sales in different ways, so compare growth, not size. Funding covers only the companies in this dataset.'), officialProblem(),
        table([head('name', 'Sector'), head('sales', 'Sales, 12 months'), head('salesGrowth', 'Sales change'), head('jobs', 'Jobs'), head('jobsGrowth', 'Jobs change'), head('companies', 'Companies'), head('medianRaised', 'Median raised'), head('lastRound', 'Latest round')],
          sectors.map((r) => h('tr', {}, h('td', {}, h('a', { href: link(r.study) }, r.study.name), r.sales !== null && r.official.measure !== 'Revenue' ? h('span', { class: 'detail' }, r.official.measure) : ''),
            h('td', {}, r.sales === null ? blank() : ext(r.official.sales.url, money(r.sales))), h('td', {}, r.salesGrowth === null ? blank() : pct(r.salesGrowth)),
            h('td', {}, r.jobs === null ? blank() : ext(r.official.jobs.url, r.jobs.toLocaleString('en-US'))), h('td', {}, r.jobsGrowth === null ? blank() : pct(r.jobsGrowth)),
            h('td', {}, String(r.companies)), h('td', {}, r.medianRaised === null ? blank() : [money(r.medianRaised), h('span', { class: 'detail' }, `from ${r.raisedFrom} of ${r.companies}`)]), h('td', {}, r.lastRound || blank()))))),
      h('section', {}, h('h3', {}, 'Investors in more than one company', h('span', { class: 'count' }, ` ${shared.length}`)), h('p', { class: 'hint' }, `${plural(across, 'investor')} ${across === 1 ? 'appears' : 'appear'} in more than one sector. Based on verified entries in this dataset, not on full portfolios.`),
        table(['Investor', 'Sectors', 'Companies'], shared.slice(0, shown).map((x) => h('tr', {}, h('td', {}, x.name), h('td', {}, String(x.sectors)), h('td', {}, x.rows.flatMap((r, i) => [i ? ', ' : '', at(r), ` (${r.study.name})`]))))),
        shared.length > shown ? h('button', { type: 'button', onclick: () => { shown += 100; draw(); } }, `Show all ${shared.length}`) : '')];
  }

  /* Score */
  const weights = () => { const w = read(WEIGHTS) ?? {}; return Object.fromEntries(CRITERIA.map(([k]) => [k, Number.isFinite(w[k]) && w[k] >= 0 && w[k] <= 5 ? w[k] : DEFAULT_WEIGHTS[k]])); };
  // What a company's blank watchlist priority would be, using your weights.
  const priorities = () => new Map(scoreAll(studies(), weights(), growthOf).ranked.map((r) => [r.key, r]));
  function scorePage() {
    const w = weights(), { ranked, unranked } = scoreAll(studies(), w, growthOf, { privateOnly: only }), watch = new Set(studies().flatMap((s) => s.watchlist.map((x) => `${s.slug}.${x.company.id}`)));
    const set = (k, v) => { write(WEIGHTS, { ...weights(), [k]: v }); draw(); $(`w-${k}`)?.focus(); };
    return [h('h2', {}, 'Score'), h('p', { class: 'lede' }, 'Ranks the companies in this dataset by what matters to you. It is a way to sort your research, not investment advice.'),
      h('section', {}, h('h3', {}, 'What matters'), h('div', { class: 'weights' }, CRITERIA.map(([k, label, , about]) => h('label', { for: `w-${k}` }, h('span', {}, label, h('output', {}, w[k] ? ` ${w[k]}` : ' ignored')), h('input', { id: `w-${k}`, type: 'range', min: 0, max: 5, step: 1, value: w[k], onchange: (e) => set(k, Number(e.target.value)) }), h('small', {}, about)))),
        h('div', { class: 'actions' }, h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: only, onchange: (e) => { only = e.target.checked; draw(); } }), 'Leave out public and acquired companies'), h('button', { type: 'button', onclick: () => { write(WEIGHTS, DEFAULT_WEIGHTS); draw(); } }, 'Reset'))),
      officialProblem(),
      h('section', {}, h('h3', {}, 'Ranking', h('span', { class: 'count' }, ` ${ranked.length}`)), h('p', { class: 'hint' }, 'Each measure runs from 0 to 100 by how the company compares with the others here. Only verified facts count. Missing facts are left out, never counted as zero. The top third is High priority, the next Medium, the rest Low.'),
        ranked.length ? table(['Rank', 'Company', 'Score', 'Priority', 'Based on', ...CRITERIA.map(([, label]) => label)], ranked.slice(0, shown).map((r) => h('tr', {}, h('td', {}, String(r.rank)), h('td', {}, at(r), h('span', { class: 'detail' }, r.study.name, watch.has(r.key) ? ', on watchlist' : '')), h('td', {}, h('b', {}, String(Math.round(r.score)))), h('td', {}, r.priority), h('td', {}, `${Math.round(r.coverage * 100)}% of weight`),
          CRITERIA.map(([k]) => h('td', {}, r.parts[k] === null ? blank() : String(Math.round(r.parts[k]))))))) : h('p', {}, 'No company has enough verified facts for these weights.'),
        ranked.length > shown ? h('button', { type: 'button', onclick: () => { shown += 100; draw(); } }, `Show all ${ranked.length}`) : ''),
      unranked.length ? h('section', {}, h('h3', {}, 'Not ranked', h('span', { class: 'count' }, ` ${unranked.length}`)), h('p', { class: 'hint' }, 'Less than 60% of the weight rests on verified facts, so a score would mislead.'),
        h('ul', { class: 'log' }, unranked.map((r) => h('li', {}, h('b', {}, at(r)), h('span', {}, `Missing: ${CRITERIA.filter(([k]) => r.parts[k] === null && w[k]).map(([, l]) => l.toLowerCase()).join(', ')}`), h('span', { class: 'count' }, r.study.name))))) : ''];
  }

  function draw() {
    if (!page) return;
    const typing = document.activeElement?.id === 'pick' ? $('pick').value : null;
    $('page').replaceChildren(...{ '~changes': changesPage, '~compare': comparePage, '~score': scorePage }[page]().filter(Boolean));
    if (typing !== null) { $('pick').value = typing; $('pick').focus(); }
  }
  return {
    officialPanel, priorities, start, loadOfficial, redraw: draw,
    changed: () => { const base = read(SEEN); return base?.snap ? changesSince(base.snap, studies()).length : 0; },
    show(id, rest, moved) {
      if (moved) shown = 40;
      page = PAGES.some(([k]) => k === id) ? id : ''; arg = rest ?? '';
      $('page').hidden = !page;
      if (page === '~changes') loadNews();
      draw();
      return PAGES.find(([k]) => k === page)?.[1] ?? '';
    },
  };
}
