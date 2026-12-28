// Official US figures: sales or revenue from the Census Bureau, jobs from the Labor Department. No page code here.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PAGES = {
  QSS: 'https://www.census.gov/services/qss/qss-current.pdf', MRTS: 'https://www.census.gov/retail/index.html', MWTS: 'https://www.census.gov/wholesale/index.html',
  M3: 'https://www.census.gov/manufacturing/m3/index.html', VIP: 'https://www.census.gov/construction/c30/c30index.html',
};
// For each industry code: the Labor Department series, then the Census survey, its row and what the row measures.
// Farms, mining, holding companies and government have no regular Census sales survey, so they show jobs at most.
const SECTORS = {
  21: ['CES1021000001'], 22: ['CES4422000001', 'QSS', '22T', 'Revenue'], 23: ['CES2000000001', 'VIP', 'XXXX', 'Construction spending'],
  '31-33': ['CES3000000001', 'M3', 'MTM', 'Factory shipments'], 42: ['CES4142000001', 'MWTS', '42', 'Wholesale sales'], '44-45': ['CES4200000001', 'MRTS', '44000', 'Retail sales'],
  '48-49': ['CES4300000001', 'QSS', '4849YT', 'Revenue'], 51: ['CES5000000001', 'QSS', '51T', 'Revenue'], 52: ['CES5552000001', 'QSS', '52T', 'Revenue'], 53: ['CES5553000001', 'QSS', '53T', 'Revenue'],
  54: ['CES6054000001', 'QSS', '54T', 'Revenue'], 55: ['CES6055000001'], 56: ['CES6056000001', 'QSS', '56T', 'Revenue'], 61: ['CES6561000001', 'QSS', '61A', 'Revenue, except schools and colleges'],
  62: ['CES6562000001', 'QSS', '62A', 'Revenue'], 71: ['CES7071000001', 'QSS', '71A', 'Revenue'], 72: ['CES7072000001', 'MRTS', '722', 'Restaurant and bar sales'],
  81: ['CES8000000001', 'QSS', '81A', 'Revenue'], 92: ['CES9000000001'],
};
export const PROGRAMS = Object.keys(PAGES);

// "Q3-2026" or "Oct-2026" as a number that counts up by one each period.
function position(period) {
  const [name, year] = period.split('-');
  const q = /^Q([1-4])$/.exec(name);
  return { quarterly: Boolean(q), at: q ? Number(year) * 4 + Number(q[1]) - 1 : Number(year) * 12 + MONTHS.indexOf(name), year };
}
const change = (now, before) => (before > 0 ? (now - before) / before * 100 : null);

// Compares the latest three months with the same months a year earlier, so seasons do not distort it.
export function readSales(text) {
  const rows = String(text ?? '').split(' ').map((s) => s.split(',')).filter((r) => r.length === 2 && /^\d+$/.test(r[1])).map(([period, v]) => ({ period, value: Number(v), ...position(period) }));
  const last = rows.at(-1);
  if (!last) return null;
  const by = new Map(rows.map((r) => [r.at, r.value]));
  const sum = (end, n) => { let t = 0; for (let i = 0; i < n; i++) { if (!by.has(end - i)) return null; t += by.get(end - i); } return t; };
  const [short, year] = last.quarterly ? [1, 4] : [3, 12];
  const now = sum(last.at, short), before = sum(last.at - year, short), total = sum(last.at, year);
  const first = MONTHS[(last.at - 2) % 12];
  return { period: last.quarterly ? last.period.replace('-', ' ') : `${first} to ${last.period.replace('-', ' ')}`, latest: now === null ? null : now * 1e6, year: total === null ? null : total * 1e6, growth: now === null || before === null ? null : change(now, before) };
}
export function readJobs(reply) {
  const out = {};
  for (const s of reply?.Results?.series ?? []) {
    const rows = (s.data ?? []).filter((r) => /^M(0[1-9]|1[0-2])$/.test(r.period) && Number.isFinite(Number.parseFloat(r.value)));
    const last = rows[0], before = last && rows.find((r) => r.period === last.period && Number(r.year) === Number(last.year) - 1);
    if (last) out[s.seriesID] = { period: `${last.periodName} ${last.year}`, value: Number(last.value) * 1000, growth: before ? change(Number(last.value), Number(before.value)) : null, preliminary: (last.footnotes ?? []).some((f) => f?.code === 'P') };
  }
  return out;
}
// The figures for one study. Returns null when the study is not one of the standard sectors.
export function officialFor(naics, data) {
  const s = SECTORS[naics];
  if (!s) return null;
  const [series, program, row, measure] = s;
  const jobs = data.jobs?.[series], sales = program && readSales(data.census?.[program]?.series?.[row]);
  return { measure: measure ?? '', jobs: jobs ? { ...jobs, url: `https://data.bls.gov/timeseries/${series}` } : null,
    sales: sales ? { ...sales, url: PAGES[program], updated: data.census[program].updated ?? '' } : null, noSurvey: !program };
}
