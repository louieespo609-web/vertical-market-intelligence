// Headline feeds from The New York Times and The Wall Street Journal. They carry recent stories only, so each is
// read section by section and filtered here. To tune a sector, edit its words below. No page code here.
import { norm, safeUrl } from './core.js';

const GENERAL = { nyt: ['Business', 'Technology', 'Economy'], wsj: ['WSJcomUSBusiness', 'RSSWSJD', 'RSSMarketsMain'] };
// Read for a vertical that is not listed below, along with the general sections.
const EXTRA = { nyt: ['Health', 'Science', 'EnergyEnvironment'], wsj: ['socialhealth', 'RSSWorldNews'] };
// For each study's search words: extra sections to read, and words that mark a story as being about the sector.
const TOPICS = {
  restaurants: { nyt: ['DiningandWine', 'Travel'], wsj: ['RSSLifestyle'], words: 'restaurants?|hotels?|fast food|fast-food|diners?|chefs?|hospitality|caterers?|catering' },
  'waste management': { nyt: ['EnergyEnvironment'], wsj: [], words: 'waste|recycling|landfills?|garbage|trash|staffing|janitorial|security guards?|hazardous' },
  agriculture: { nyt: ['EnergyEnvironment', 'Climate', 'US', 'Politics'], wsj: ['RSSUSnews'], words: 'agricultur\\w*|farm(s|ers?|ing|land)?|crops?|cattle|livestock|fisher(y|ies|men)|commercial fishing|forestry|timber|soybeans?|corn|wheat|dairy|ranchers?' },
  entertainment: { nyt: ['Arts', 'MediaandAdvertising'], wsj: ['RSSArtsCulture', 'rsssportsfeed'], words: 'entertainment|hollywood|box office|movies?|films?|concerts?|theaters?|theme parks?|museums?|casinos?|gambling|video games?|broadway|sports league|stadiums?' },
  construction: { nyt: ['RealEstate'], wsj: ['latestnewsrealestate', 'socialeconomyfeed'], words: 'construction|home ?builders?|housing starts|building permits?|contractors?|skyscrapers?' },
  education: { nyt: ['Education', 'US'], wsj: ['RSSUSnews'], words: 'education|schools?|colleges?|universit(y|ies)|students?|teachers?|tuition' },
  banking: { nyt: ['Dealbook'], wsj: ['socialeconomyfeed'], words: 'bank(s|ing|ers?)?|insur(ance|ers?)|lenders?|lending|loans?|private equity|private credit|hedge funds?|asset managers?|wall street (banks?|firms?)|fintech|payments?|mortgages?|credit cards?' },
  'health care': { nyt: ['Health'], wsj: ['socialhealth'], words: 'health ?care|health insur\\w*|hospitals?|medicare|medicaid|doctors?|physicians?|patients?|nurs(e|es|ing)|clinics?|medical|medicines?|therap(y|ies|ists?)|caregivers?|child ?care|vaccin\\w*|cancer|affordable care act|obamacare|drug ?makers?' },
  telecommunications: { nyt: ['MediaandAdvertising'], wsj: [], words: 'telecom\\w*|broadband|wireless (carriers?|networks?|service)|5g|cable (companies|company|tv|giant)|streaming|publish(ers?|ing)|newspapers?|software|data[- ]cent(er|ers)|cloud computing|broadcast\\w*' },
  'holding company': { nyt: ['Dealbook'], wsj: [], words: 'holding compan(y|ies)|conglomerates?|berkshire hathaway|spin-?offs?|parent company|subsidiar(y|ies)' },
  manufacturing: { nyt: ['Automobiles'], wsj: ['socialeconomyfeed'], words: 'manufactur\\w*|factor(y|ies)|industrial production|durable goods|assembly (line|plant)s?|auto ?makers?|car ?makers?|chip ?makers?|steel ?makers?|machinery|steel|aluminum' },
  mining: { nyt: ['EnergyEnvironment'], wsj: [], words: 'mining|miners?|mines?|oil|crude|natural gas|drill(ing|ers?)|shale|fracking|rare earths?|coal|lithium|copper|opec' },
  'repair services': { nyt: ['SmallBusiness', 'PersonalTech'], wsj: ['RSSPersonalFinance'], words: 'repairs?|mechanics?|salons?|barbers?|laundr(y|ies)|dry clean\\w*|funeral|pet care|auto shops?|right to repair|churches' },
  'engineering services': { nyt: ['Science'], wsj: [], words: 'engineering (firm|services?|company)s?|consult(ing|ants?|anc(y|ies))|law firms?|accounting firms?|accountants?|auditors?|architects?|advertising agenc(y|ies)|research and development|deloitte|mckinsey|accenture' },
  'public administration': { nyt: ['Politics', 'US'], wsj: ['socialpoliticsfeed', 'RSSUSnews'], words: 'federal (agency|agencies|workers?|employees|budget|government)|white house|congress|senate|state governments?|city council|mayors?|governors?|government shutdown|civil service' },
  'real estate': { nyt: ['RealEstate'], wsj: ['latestnewsrealestate'], words: 'real estate|housing|landlords?|tenants?|renters?|rents?|mortgages?|home sales|home (buyers?|sellers?|prices)|office (space|towers?|buildings?|market)|offices|apartments?|car rental|leasing' },
  retail: { nyt: ['SmallBusiness'], wsj: ['RSSStyle', 'socialeconomyfeed'], words: 'retail\\w*|shopp(ing|ers?)|stores?|e-commerce|supermarkets?|grocer(y|ies|s)?|walmart|target corporation|costco|kroger|home depot|consumer spending|malls?' },
  'commercial space': { nyt: ['Space', 'Science'], wsj: [], words: 'spacex|blue origin|rocket lab|rockets?|satellites?|starlink|starship|nasa|spacecraft|space (company|companies|force|industry|station|start-?ups?|launch\\w*)|lunar|orbital' },
  logistics: { nyt: ['Travel'], wsj: ['socialeconomyfeed'], words: 'logistics|freight|shipping|shippers?|truck(s|ing|ers?)|railroads?|airlines?|ports?|warehous\\w*|fedex|united parcel service|cargo|delivery (company|companies|drivers?|service)' },
  utilities: { nyt: ['EnergyEnvironment', 'Climate'], wsj: [], words: 'utilit(y|ies)|electric(ity)? (bills?|grid|prices|rates|companies|demand|power)|electricity|power (grid|plants?|lines?)|nuclear (power|plants?|reactors?|energy)|water (system|utility|utilities)s?|natural gas|solar|wind farms?|geothermal' },
  wholesale: { nyt: [], wsj: ['socialeconomyfeed'], words: 'wholesal\\w*|distributors?|distribution cent(er|ers)|sysco|mckesson|cardinal health|importers?|suppliers?' },
  'drone defense': { nyt: ['World', 'Politics'], wsj: ['RSSWorldNews', 'socialpoliticsfeed'], words: 'drones?|unmanned (aircraft|aerial|systems?)|counter-?drone|anduril|air defenses?' },
};
TOPICS.space = TOPICS['commercial space'];

const unique = (list) => [...new Set(list)];
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const whole = (source, flags) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`, flags);
const topicOf = (terms) => (Object.hasOwn(TOPICS, norm(terms)) ? TOPICS[norm(terms)] : null);

export function sectionsFor(paper, terms) {
  return unique([...GENERAL[paper], ...(topicOf(terms) ?? EXTRA)[paper]]);
}
// A story is kept if its headline, summary or topic tags mention the sector. Tags for people and organizations
// count only when looking for a company: "Senate Committee on Banking" does not make a story about banking.
export function matcher(q, isCompany) {
  if (isCompany) {
    const name = q.replace(/[,.]?\s+(inc|llc|ltd|corp|corporation|plc)\.?$/i, '').trim();
    const re = whole(escape(name), 'u'); // capital letters count, so "Target" does not match "target"
    return (x) => re.test(`${x.text} | ${x.names}`);
  }
  const topic = topicOf(q);
  if (topic) { const re = whole(topic.words, 'iu'); return (x) => re.test(x.text); }
  const each = norm(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && w !== 'and' && w !== 'the').map((w) => whole(`${escape(w.replace(/s$/, ''))}(s|es)?`, 'iu'));
  return (x) => each.length > 0 && each.every((re) => re.test(x.text));
}
export function parseFeed(xml, publisher) {
  if (typeof xml !== 'string') return [];
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror') || !doc.querySelector('channel')) throw new Error('Sent a reply that could not be read.');
  // Some summaries hold web markup. It is turned into plain text without running it.
  const plain = (s) => (new DOMParser().parseFromString(s ?? '', 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim();
  return [...doc.querySelectorAll('item')].map((el) => {
    const get = (name) => [...el.children].find((c) => c.nodeName === name)?.textContent ?? '';
    const when = new Date(get('pubDate'));
    const url = safeUrl(get('link').trim());
    const title = plain(get('title')), detail = plain(get('description'));
    const tags = (named) => [...el.children].filter((c) => c.nodeName === 'category' && /nyt_(per|org)/.test(c.getAttribute('domain') ?? '') === named).map((c) => c.textContent);
    return { title, url: url ? url.split(/[?#]/)[0] : url, date: Number.isNaN(when.getTime()) ? '' : when.toISOString().slice(0, 10), publisher, detail, text: [title, detail, ...tags(false)].join(' | '), names: tags(true).join(' | ') };
  }).filter((x) => x.title && x.url);
}
