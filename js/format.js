// Money, date and phone helpers. All money is stored as whole numbers in the
// smallest unit (kobo, cents, pesewas). Nothing here uses floating-point maths on money.

let cfg = { currency: 'NGN', currencySymbol: '₦', decimals: 2, timeZone: 'Africa/Lagos', dateFormat: 'DD/MM/YYYY', locale: 'en-GB', dec: '.' };
let words = {};

export function configure(s, locale) {
  cfg = { ...cfg, ...pick(s, ['currency', 'currencySymbol', 'decimals', 'timeZone', 'dateFormat']) };
  if (locale) { cfg.locale = locale; cfg.dec = decimalOf(locale); }
}
// Called once at the start with the words of the chosen language.
export function setLanguage(L) { words = L; configure(null, L._locale); }
function decimalOf(locale) {
  try { return new Intl.NumberFormat(locale).formatToParts(1.5).find(p => p.type === 'decimal').value === ',' ? ',' : '.'; } catch (e) { return '.'; }
}
// In English the symbol always comes first. Other languages follow their own habit, e.g. "1 500 FCFA".
const shapes = {};
function shape(currency) {
  if (cfg.locale.startsWith('en')) return { after: false, gap: '' };
  const k = cfg.locale + currency;
  if (!shapes[k]) {
    try {
      const p = new Intl.NumberFormat(cfg.locale, { style: 'currency', currency }).formatToParts(1).map(x => x.type);
      const after = p.indexOf('currency') > p.indexOf('integer');
      shapes[k] = { after, gap: cfg.locale.startsWith('ha') ? '' : after || p[p.indexOf('currency') + 1] === 'literal' ? '\u00a0' : '' };
    } catch (e) { shapes[k] = { after: false, gap: '' }; }
  }
  return shapes[k];
}
function pick(o, keys) { const r = {}; keys.forEach(k => { if (o && o[k] != null) r[k] = o[k]; }); return r; }

const pow10 = d => 10 ** d;

// 150000 (kobo) -> "₦1,500.00"
export function money(minor, c = cfg) {
  if (minor == null || Number.isNaN(minor)) return '—';
  const d = c.decimals, neg = minor < 0, abs = Math.abs(minor);
  const whole = Math.floor(abs / pow10(d)), frac = abs % pow10(d);
  let s = new Intl.NumberFormat(cfg.locale, { maximumFractionDigits: 0 }).format(whole);
  if (d > 0) s += cfg.dec + String(frac).padStart(d, '0');
  const sh = shape(c.currency || cfg.currency);
  return (neg ? '-' : '') + (sh.after ? s + sh.gap + c.currencySymbol : c.currencySymbol + sh.gap + s);
}

// Turns typed digits into a plain "1500.50", or null when it is not clear what was meant.
// dec is the decimal mark of the language: "1,500.50" in English, "1.500,50" in Spanish.
function plainNumber(str, dec = cfg.dec) {
  const s = String(str ?? '').replace(/[\s'’]/g, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const marks = s.replace(/\d/g, '');
  if (!marks) return s;
  let point = '';
  if (marks.includes('.') && marks.includes(',')) point = marks[marks.length - 1];
  else if (marks.length === 1) {
    const after = s.length - s.indexOf(marks) - 1;
    if (marks === dec || (dec === ',' && after !== 3)) point = marks;
  }
  let whole = s, frac = '';
  if (point) {
    const i = s.lastIndexOf(point); whole = s.slice(0, i); frac = s.slice(i + 1);
    if (whole.includes(point)) return null;
  }
  if (/[.,]/.test(whole)) {
    if (!/^\d{1,3}([.,]\d{2,3})*[.,]\d{3}$/.test(whole)) return null;
    whole = whole.replace(/[.,]/g, '');
  }
  return frac ? whole + '.' + frac : whole;
}
// "1,500.5" -> 150050 (with 2 decimals). Returns NaN if not valid.
export function parseMoney(str, d = cfg.decimals, dec = cfg.dec) {
  const s = plainNumber(str, dec);
  if (s === null) return NaN;
  const [i, f = ''] = s.split('.');
  if (f.length > d) return NaN;
  const n = parseInt(i, 10) * pow10(d) + (d ? parseInt((f + '0'.repeat(d)).slice(0, d), 10) : 0);
  return Number.isSafeInteger(n) ? n : NaN;
}
// A rate or a multiple, such as "2.5" or "2,5". Thousands marks are refused, because 1.655 and 1,655 could be mixed up.
export function parseRate(str) {
  const s = String(str ?? '').trim();
  if (!/^\d+([.,]\d+)?$/.test(s)) return NaN;
  const m = s.match(/[.,]/);
  if (m && m[0] !== cfg.dec && /^[1-9]\d{0,2}[.,]\d{3}$/.test(s)) return NaN;
  return Number(s.replace(',', '.'));
}
export const showRate = n => String(n).replace('.', cfg.dec);

// 150050 -> "1500.50" (always with a point)
export function toInput(minor, d = cfg.decimals) {
  if (minor == null) return '';
  const whole = Math.floor(Math.abs(minor) / pow10(d)), frac = Math.abs(minor) % pow10(d);
  return (minor < 0 ? '-' : '') + whole + (d ? '.' + String(frac).padStart(d, '0') : '');
}

// The same, with the decimal mark of the language: for input boxes and CSV files.
export const inputMoney = (minor, d = cfg.decimals) => toInput(minor, d).replace('.', cfg.dec);

// Percentages stored in hundredths: "2.5" -> 250
export function parsePercent(str) {
  const s = String(str ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return NaN;
  const [i, f = ''] = s.split('.');
  return parseInt(i, 10) * 100 + parseInt((f + '00').slice(0, 2), 10);
}
export function percentInput(bp) {
  const f = bp % 100;
  return Math.floor(bp / 100) + (f ? cfg.dec + String(f).padStart(2, '0').replace(/0$/, '') : '');
}

export function currencyInfo(code) {
  for (const display of ['narrowSymbol', 'symbol']) {
    try {
      const nf = new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: display });
      const sym = nf.formatToParts(1).find(p => p.type === 'currency')?.value || code;
      return { symbol: sym, decimals: nf.resolvedOptions().maximumFractionDigits };
    } catch (e) { /* try next */ }
  }
  return { symbol: code, decimals: 2 };
}

// ----- Dates (always in the society's time zone) -----
function parts(date, tz = cfg.timeZone) {
  const o = {};
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(date).forEach(p => { o[p.type] = p.value; });
  if (o.hour === '24') o.hour = '00';
  return o;
}
export function today(tz) { const o = parts(new Date(), tz); return `${o.year}-${o.month}-${o.day}`; }

function monthShort(m) {
  if (words._monthsShort) return words._monthsShort[m - 1];
  return new Intl.DateTimeFormat(cfg.locale, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, m - 1, 15)));
}
function applyFmt(y, m, d, f = cfg.dateFormat) {
  switch (f) {
    case 'MM/DD/YYYY': return `${m}/${d}/${y}`;
    case 'YYYY-MM-DD': return `${y}-${m}-${d}`;
    case 'D MMM YYYY': return `${+d} ${monthShort(+m)} ${y}`;
    default: return `${d}/${m}/${y}`;
  }
}
// "2026-12-11" -> "11/12/2026"
export function fmtYMD(ymd, f) {
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-');
  return applyFmt(y, m, d, f);
}
export function fmtDateTime(date) {
  if (!date) return '';
  const o = parts(date);
  return applyFmt(o.year, o.month, o.day) + ' ' + o.hour + ':' + o.minute;
}
export function weekdayName(i) { // 1 = Monday ... 7 = Sunday
  if (words._weekdays) return words._weekdays[i - 1];
  return new Intl.DateTimeFormat(cfg.locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, i)));
}
export function monthName(m) {
  if (words._months) return words._months[m - 1];
  return new Intl.DateTimeFormat(cfg.locale, { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, m - 1, 15)));
}
// The society year is named after the calendar year in which it starts.
export function yearLabelFor(ymd, startMonth) {
  const [y, m] = ymd.split('-').map(Number);
  return m >= startMonth ? y : y - 1;
}

// ----- Phone numbers: saved with the country code, e.g. +2348031234567 -----
// Returns '' for empty, null for invalid.
export function phone(input, code) {
  let s = String(input || '').replace(/[\s\-().]/g, '');
  if (!s) return '';
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (!s.startsWith('+')) {
    // In these countries the first 0 is part of the international number: Italy, San Marino, Benin, Ivory Coast, Congo.
    const cc = String(code).replace(/\D/g, '');
    if (!['39', '378', '229', '225', '242'].includes(cc)) s = s.replace(/^0+/, '');
    s = '+' + cc + s;
  }
  return /^\+\d{7,15}$/.test(s) ? s : null;
}

// Member IDs are stored as M1, M2 ... and shown as M0001, M0002 ...
export function memberNo(id) { return 'M' + String(id).slice(1).padStart(4, '0'); }

// A Date -> "YYYY-MM-DD" in the society's time zone
export function ymdOf(date) { const o = parts(date); return `${o.year}-${o.month}-${o.day}`; }

// How many contribution due dates fall between start and end (inclusive).
// freq 'weekly': dueDay 1-7 (Monday-Sunday). freq 'monthly': dueDay 1-28.
export function periodsDue(start, end, freq, dueDay) {
  if (!start || !end || start > end) return 0;
  const toUTC = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const s = toUTC(start), e = toUTC(end), DAY = 864e5;
  if (freq === 'weekly') {
    const dow = ((new Date(s).getUTCDay() + 6) % 7) + 1; // 1 = Monday
    const first = s + ((dueDay - dow + 7) % 7) * DAY;
    return first > e ? 0 : Math.floor((e - first) / (7 * DAY)) + 1;
  }
  const sd = new Date(s), ed = new Date(e);
  let n = 0;
  for (let y = sd.getUTCFullYear(), m = sd.getUTCMonth(); y < ed.getUTCFullYear() || (y === ed.getUTCFullYear() && m <= ed.getUTCMonth()); m === 11 ? (y++, m = 0) : m++) {
    const due = Date.UTC(y, m, dueDay);
    if (due >= s && due <= e) n++;
  }
  return n;
}

// Excel in countries that write 1500,50 saves CSV files with semicolons. The first line shows which kind a file is.
export function csvMark(text) {
  const head = String(text).split(/[\r\n]/)[0];
  return head.split(';').length > head.split(',').length ? ';' : ',';
}
// Simple CSV reader (handles quotes, commas inside quotes, Windows line endings)
export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = String(text).replace(/^\uFEFF/, '');
  const sep = csvMark(text);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(c => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(c => c.trim() !== '')) rows.push(row);
  return rows;
}
export function toCSV(rows) {
  const sep = cfg.dec === ',' ? ';' : ',';
  return rows.map(r => r.map(c => {
    const s = String(c ?? '');
    return /[",;\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(sep)).join('\r\n');
}

// Add k months (day kept, or the month's last day) or k weeks to "YYYY-MM-DD".
export function addPeriods(ymd, k, unit) {
  const [y, m, d] = ymd.split('-').map(Number);
  if (unit === 'weeks') return new Date(Date.UTC(y, m - 1, d) + k * 7 * 864e5).toISOString().slice(0, 10);
  const total = (m - 1) + k, yy = y + Math.floor(total / 12), mm = ((total % 12) + 12) % 12;
  const dim = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return `${yy}-${String(mm + 1).padStart(2, '0')}-${String(Math.min(d, dim)).padStart(2, '0')}`;
}
export function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * 864e5).toISOString().slice(0, 10);
}
