// The online copy has no server. This answers the page's own requests from data.json, and asks the public
// sources straight from the visitor's browser. Loaded before app.js and report.js.
(() => {
  const real = window.fetch.bind(window);
  const EDITS = 'vertical-study-edits'; // a visitor's own changes last until they close the tab
  let base = null;
  const data = () => (base ??= real('data.json').then((r) => { if (!r.ok) throw new TypeError('data.json did not load'); return r.json(); }).catch((e) => { base = null; throw e; }));
  const edits = () => { try { return JSON.parse(sessionStorage.getItem(EDITS)) ?? {}; } catch { return {}; } };
  const reply = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  async function studies() {
    const all = new Map((await data()).studies.map((s) => [s.slug, s.files]));
    for (const [slug, files] of Object.entries(edits())) all.set(slug, { ...all.get(slug), ...files });
    return all;
  }
  function keep(slug, files) {
    const e = edits();
    const wrapped = Object.fromEntries(Object.entries(files).map(([k, text]) => [k, { text }]));
    e[slug] = { ...e[slug], ...wrapped };
    try { sessionStorage.setItem(EDITS, JSON.stringify(e)); return reply(200, { ok: true }); }
    catch { return reply(500, { error: 'This browser blocked saving.' }); }
  }

  const enc = encodeURIComponent;
  const ago = (years) => { const d = new Date(); d.setFullYear(d.getFullYear() - years); return d.toISOString().slice(0, 10); };
  const today = () => new Date().toISOString().slice(0, 10);
  const spending = (filter, years, limit) => ['https://api.usaspending.gov/api/v2/search/spending_by_award/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    filters: { ...filter, award_type_codes: ['A', 'B', 'C', 'D'], time_period: [{ start_date: ago(years), end_date: today() }] },
    fields: ['Award ID', 'Recipient Name', 'Award Amount', 'Awarding Agency', 'Start Date', 'Description', 'generated_internal_id'], limit, page: 1, sort: 'Award Amount', order: 'desc' }) }];
  const crossref = (type) => (q) => [`https://api.crossref.org/works?query.title=${enc(q)}&filter=type:${type},from-pub-date:${ago(3)},until-pub-date:${today()}&rows=30&select=DOI,title,author,publisher,published`];
  const trials = (field) => (q) => [`https://clinicaltrials.gov/api/v2/studies?query.${field}=${enc(`"${q}"`)}&pageSize=8&sort=LastUpdatePostDate:desc&fields=NCTId,BriefTitle,OverallStatus,Phase,LastUpdatePostDate,LeadSponsorName`];
  const wikidata = (rest) => [`https://www.wikidata.org/w/api.php?format=json&origin=*&${rest}`];
  const SOURCES = {
    hackernews: (q) => [`https://hn.algolia.com/api/v1/search_by_date?query=${enc(`"${q}"`)}&tags=story&hitsPerPage=40&restrictSearchableAttributes=title`],
    awards: (q) => spending({ keywords: [q] }, 1, 25),
    contracts: (q) => spending({ recipient_search_text: [q] }, 5, 8),
    'crossref-reports': crossref('report'), 'crossref-books': crossref('book'),
    archive: (q) => [`https://archive.org/advancedsearch.php?q=${enc(`(title:("${q}") OR subject:("${q}")) AND collection:inlibrary`)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=publicdate&fl[]=year&sort[]=publicdate+desc&rows=8&output=json`],
    openlibrary: (q) => [`https://openlibrary.org/search.json?title=${enc(q)}&sort=new&limit=30&fields=key,title,author_name,first_publish_year`],
    fedreg: (q) => [`https://www.federalregister.gov/api/v1/documents.json?conditions%5Bterm%5D=${enc(`"${q}"`)}&per_page=8&order=newest&fields%5B%5D=title&fields%5B%5D=html_url&fields%5B%5D=publication_date&fields%5B%5D=type&fields%5B%5D=agency_names`],
    openalex: (q) => [`https://api.openalex.org/works?search=${enc(`"${q}"`)}&filter=from_publication_date:${ago(2)},to_publication_date:${today()}&per-page=8&select=id,doi,title,publication_date,cited_by_count,primary_location`],
    github: (q) => [`https://api.github.com/search/repositories?q=${enc(`"${q}"`)}&sort=stars&per_page=30`],
    wikipedia: (q) => [`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&prop=extracts%7Cinfo&exintro=1&explaintext=1&exsentences=3&inprop=url&redirects=1&generator=search&gsrlimit=1&gsrsearch=${enc(q)}`],
    trials: trials('term'), 'trials-company': trials('spons'),
    wikidata: (q) => wikidata(`action=wbsearchentities&search=${enc(q)}&language=en&limit=4`),
    'wikidata-entity': (q) => wikidata(`action=wbgetentities&ids=${enc(q)}&props=claims%7Cdescriptions&languages=en`),
    'wikidata-labels': (q) => wikidata(`action=wbgetentities&ids=${enc(q)}&props=labels&languages=en`),
  };
  const answers = new Map();
  async function source(id, raw) {
    // Official figures change monthly, so they are saved with the site when it is built.
    if (id === 'jobs' || id === 'census') { const o = (await data()).official, d = id === 'jobs' ? o.jobs : o.census[raw]; return d ? reply(200, d) : reply(502, { error: 'Not saved with this copy.' }); }
    const q = raw.replace(/["\\\p{C}]/gu, ' ').trim().slice(0, 300), make = SOURCES[id], key = `${id}|${q}`;
    if (!make || !q) return reply(400, { error: 'Not part of the online copy.' });
    const hit = answers.get(key);
    if (hit && Date.now() - hit.at < 15 * 60 * 1000) return reply(200, hit.text);
    try {
      const [url, options = {}] = make(q);
      const res = await real(url, { ...options, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(25000) });
      if (!res.ok) return reply(502, { error: res.status === 429 || res.status === 403 ? 'Request limit reached. Try again later.' : `Answered with error ${res.status}.` });
      const text = await res.text();
      answers.set(key, { at: Date.now(), text });
      return reply(200, text);
    } catch { return reply(502, { error: 'Could not be reached.' }); }
  }

  window.fetch = async (input, options = {}) => {
    const path = typeof input === 'string' ? input : input.url;
    if (!path.startsWith('/api/')) return real(input, options);
    const url = new URL(path, 'https://local.invalid'), body = options.method === 'POST' && typeof options.body === 'string' ? JSON.parse(options.body) : null;
    if (url.pathname === '/api/all') return reply(200, { studies: [...await studies()].map(([slug, files]) => ({ slug, files })), connected: {}, dataDir: '' });
    if (url.pathname === '/api/inbox') return reply(200, { folder: '', wants: '', files: [], error: '' });
    if (url.pathname === '/api/source') return source(url.searchParams.get('id'), url.searchParams.get('q') ?? '');
    if (url.pathname === '/api/studies') return (await studies()).has(body.slug) ? reply(409, { error: 'A study with this name already exists.' }) : keep(body.slug, body.files);
    if (url.pathname === '/api/save') {
      const now = (await studies()).get(body.slug)?.[body.file]?.text;
      return now === body.expected ? keep(body.slug, { [body.file]: body.text }) : reply(409, { error: `${body.file} changed since the page loaded it. Try again.` });
    }
    return reply(404, { error: 'Not part of the online copy.' });
  };
})();
