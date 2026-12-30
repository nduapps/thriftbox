// Chooses the language of the screens. English is always loaded, so a missing word shows in English.
// To add a language: put its file in js/lang/, add one line here and one in sw.js.
import { L as EN } from './lang-en-GB.js';
import { phoneCountry } from './countries.js';
import { setLanguage } from './format.js';

export const LANGS = [
  ['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['ha', 'Hausa'], ['sw', 'Kiswahili'], ['pt', 'Português']
];
// Used only when none of the phone's own languages is in the list above.
const BY_COUNTRY = {
  fr: 'BJ BF BI CM CF TD KM CG CD CI DJ GA GN HT MG ML MC NE SN TG FR GF GP MQ RE YT NC PF WF BL MF PM LU',
  es: 'AR BO CL CO CR CU DO EC SV GQ GT HN MX NI PA PY PE ES UY VE PR',
  pt: 'AO BR CV GW MZ PT ST TL',
  sw: 'TZ KE'
};
const KEY = 'tb.lang';
export const L = { ...EN };

export const chosenLang = () => { const c = localStorage.getItem(KEY); return LANGS.some(x => x[0] === c) ? c : ''; };
export function chooseLang(code) {
  if (code) localStorage.setItem(KEY, code); else localStorage.removeItem(KEY);
  location.reload();
}
const tags = () => (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en']).map(String);
const base = tag => tag.split('-')[0].toLowerCase();

function pick() {
  const own = chosenLang(); if (own) return own;
  const hit = tags().map(base).find(b => LANGS.some(x => x[0] === b));
  if (hit) return hit;
  const c = phoneCountry().code;
  return Object.keys(BY_COUNTRY).find(k => BY_COUNTRY[k].split(' ').includes(c)) || 'en';
}
// The number style follows the phone's own version of the language, e.g. es-MX or es-ES.
function numberLocale(code) {
  if (code === 'en') return 'en-GB';
  const own = tags().find(x => base(x) === code), here = phoneCountry().code;
  for (const tag of [own && own.includes('-') ? own : '', here ? code + '-' + here : '', code]) {
    try { if (tag && Intl.NumberFormat.supportedLocalesOf([tag]).length) return tag; } catch (e) { /* not a valid tag */ }
  }
  return 'en-GB';
}
export async function startLanguage() {
  const code = pick();
  if (code !== 'en') {
    try { Object.assign(L, (await import(`./lang/${code}.js`)).L); L._code = code; } catch (e) { L._code = 'en'; }
  } else L._code = 'en';
  L._locale = numberLocale(L._code);
  setLanguage(L);
}
