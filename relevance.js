// Decides which sources suit a sector and which of their results are about it. No page code here.
import { norm } from './core.js';
import { matcher } from './papers.js';

// Sources that only make sense for some industries, by industry code. A study without a code is judged by its name.
const ONLY = {
  trials: { codes: ['62'], names: /health|medic|bio|pharma/i },
  github: { codes: ['11', '31-33', '42', '44-45', '48-49', '51', '52', '56', '62', '72'], names: /./ },
};
// For search words that mean something else elsewhere: results that match these are left out.
const NOT_ABOUT = {
  construction: 'ships?|shipbuilding|submarines?|ddg|cvn|euclid\\w*|games?|drawings?|graph|regular expressions?|oneshots?|transformers?',
  mining: 'crypto\\w*|bitcoin|data[- ]mining|text mining|web mining|games?|transformer|botnets?|metric|lunar|electronic attack|rigs? into',
  utilities: 'unix|linux|python|github|cli|custom utilities|maildir|command[- ]line|javascript|bell textron|vertical lift',
  retail: 'retail (traders?|investors?)|investors?.? exposure',
  wholesale: 'plagiarism|wholesale (financial|supply|cbdc)|digital euro|accounts',
  entertainment: 'mistaking entertainment',
  education: 'self-education|europa|deep space|mars|astronomy|pain neuroscience',
  banking: 'cryo-?banking|banking on',
  restaurants: 'damn vulnerable|dictatorship|exhaust fan',
  telecommunications: 'europa|deep space|mars|remote-working',
  agriculture: 'usaid|software gardening|industrial agriculture\\?',
  logistics: 'logistics of|telegram|simulator|instance generator',
  manufacturing: 'ghost shift|molecular|mqtt|f-?35|lrip|kc-x|space station',
};
// Services that match a word anywhere in long texts, so their results are checked against the sector's own words.
const CHECKED = ['awards', 'github', 'hackernews', 'crossref-reports', 'worldbank'];
const whole = (words) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`, 'iu');

export function suits(id, study) {
  const rule = ONLY[id];
  return !rule || (study.naics ? rule.codes.includes(study.naics) : rule.names.test(study.name));
}
export function relevant(id, q, items) {
  if (!CHECKED.includes(id)) return items;
  const words = Object.hasOwn(NOT_ABOUT, norm(q)) ? NOT_ABOUT[norm(q)] : null, not = words && whole(words), is = matcher(q, false);
  const seen = new Set();
  return items.filter((x) => {
    const text = `${x.title} | ${x.detail}`.replace(/[_/]/g, ' '), key = id === 'awards' ? x.url : norm(x.title);
    if (seen.has(key) || !is({ text }) || not?.test(text)) return false;
    seen.add(key);
    return true;
  });
}
const BUSINESS = /\b(raises?|raised|funding|valuation|valued|start-?ups?|series [a-e]\b|acqui\w+|ipo|ceo|co-?founders?|investors?|customers?)/i;
const site = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
// A story that names a company. When the name is one ordinary word, such as Mercury, the story must also link to the
// company's site, mention its sector or read like business news. Names such as OpenEvidence are clear enough alone.
export function aboutCompany(company, terms) {
  const named = matcher(company.name, true), sector = matcher(terms, false), home = site(company.facts.website.value);
  const clear = /\s|[a-z][A-Z]|\d|\./.test(company.name.trim());
  return (x) => {
    const text = x.text ?? x.title, host = site(x.url);
    return named({ text, names: x.names ?? '' }) && (clear || Boolean(home && (host === home || host.endsWith(`.${home}`))) || BUSINESS.test(text) || sector({ text }));
  };
}
