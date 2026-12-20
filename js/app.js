// ThriftBox — Phase 1: setup, sign-in, roles and members.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, onSnapshot, getDoc, getDocs,
  query, where, orderBy, limit, startAfter, runTransaction, writeBatch, serverTimestamp, waitForPendingWrites,
  terminate, clearIndexedDbPersistence
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';
import { L } from './lang-en-GB.js';
import { COUNTRIES, FALLBACK_CURRENCIES, DATE_FORMATS } from './countries.js';
import * as F from './format.js';

const APP_VERSION = '1.0 (Phase 1)';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- small helpers ----------
const t = (k, v = {}) => String(L[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => (v[n] ?? ''));
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const opt = (v, label, sel) => `<option value="${esc(v)}"${String(v) === String(sel ?? '') ? ' selected' : ''}>${esc(label)}</option>`;
const field = (label, input, hint = '') => `<label class="field"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}</label>`;
const loadingHtml = () => `<p class="muted center pad">${t('loading')}</p>`;
const go = r => { if (location.hash === '#/' + r) route(); else location.hash = '#/' + r; };

function view(html) { const v = $('#view'); v.innerHTML = html; window.scrollTo(0, 0); return v; }
let toastTimer;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 4000);
}
function showErrs(errs) {
  const box = $('#errs');
  if (!errs.length) { if (box) box.innerHTML = ''; return false; }
  if (box) box.innerHTML = `<div class="warn">${errs.map(esc).join('<br>')}</div>`;
  window.scrollTo(0, 0); toast(errs[0]); return true;
}
function friendlyError(e) {
  const c = e && e.code || '';
  if (c.includes('permission-denied')) return t('errPermission');
  if (c.includes('unavailable')) return t('errOffline');
  if (c.includes('failed-precondition')) return t('errNotOnPhone');
  return (e && e.message) || String(e);
}
const errBox = e => `<p class="pad warn">${esc(friendlyError(e))}</p>`;

document.documentElement.lang = L._locale;
document.title = t('appName');
$('#title').textContent = t('appName');

// ---------- state ----------
const S = { user: null, email: '', settings: null, access: null, index: null, subs: [], accessSub: null, indexSub: null, syncing: false, pendingReq: null, route: 'home' };
const role = () => S.access?.role;
const isAdmin = () => role() === 'admin';
const isStaff = () => ['admin', 'chairman', 'treasurer'].includes(role());
const canRecord = () => ['admin', 'treasurer'].includes(role());
const canReadAll = () => ['admin', 'chairman', 'treasurer', 'viewer'].includes(role());
const canSeeLog = () => ['admin', 'chairman', 'viewer'].includes(role());

// ---------- sync badge ----------
function badge() {
  const st = !navigator.onLine ? 'offline' : (S.syncing ? 'syncing' : 'synced');
  const el = $('#sync'); el.textContent = t('sync_' + st); el.className = 'badge ' + st;
}
function markSyncing() {
  if (!db) return;
  S.syncing = true; badge();
  waitForPendingWrites(db).then(() => { S.syncing = false; badge(); }).catch(() => {});
}
addEventListener('online', badge);
addEventListener('offline', badge);

// Every write goes through here: it saves on the phone at once and syncs when online.
function commit(batch, okMsg) {
  markSyncing();
  batch.commit().catch(e => toast(t('notSaved', { reason: friendlyError(e) })));
  if (okMsg) toast(okMsg);
}
// Adds an activity-log entry to a batch or transaction; returns its id.
function addLog(w, action, detail = '') {
  const ref = doc(collection(db, 'log'));
  w.set(ref, { action, detail: String(detail).slice(0, 200), by: S.email, at: serverTimestamp() });
  return ref.id;
}

// ---------- start-up ----------
let auth = null, db = null;
const configured = !Object.values(firebaseConfig).some(v => String(v).includes('PASTE'));
if (!configured) {
  view(`<section class="card"><h1>${t('appName')}</h1><p>${t('notConfigured')}</p></section>`);
} else {
  const fbApp = initializeApp(firebaseConfig);
  auth = getAuth(fbApp);
  db = initializeFirestore(fbApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  onAuthStateChanged(auth, onUser);
}
badge();

if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) toast(t('updateReady')); });
}

function stopAll() {
  S.subs.forEach(u => u()); S.subs = [];
  if (S.accessSub) S.accessSub(); S.accessSub = null;
  stopIndex();
  S.settings = S.access = null;
}
function onUser(user) {
  stopAll();
  S.user = user; $('#nav').hidden = true;
  if (!user) return showSignIn();
  S.email = (user.email || '').toLowerCase();
  markSyncing();
  watchSettings();
}

function watchSettings() {
  view(loadingHtml());
  S.subs.push(onSnapshot(doc(db, 'society', 'settings'), { includeMetadataChanges: true }, snap => {
    if (!snap.exists()) {
      S.settings = null;
      if (!snap.metadata.fromCache) showSetup();
      else if (!navigator.onLine) showNeedNet();
      return;
    }
    S.settings = snap.data();
    F.configure(S.settings, L._locale);
    $('#title').textContent = S.settings.name || t('appName');
    if (!S.accessSub) watchAccess();
    else if (S.access && ['home', 'more'].includes(S.route)) route();
  }, showError));
}

function watchAccess() {
  S.accessSub = onSnapshot(doc(db, 'access', S.email), { includeMetadataChanges: true }, snap => {
    const d = snap.exists() ? snap.data() : null;
    if (!d || !d.active) {
      if (!d && snap.metadata.fromCache) { if (!navigator.onLine) showNeedNet(); return; }
      S.access = null; stopIndex();
      return showWaiting();
    }
    const first = !S.access, roleChanged = S.access && (S.access.role !== d.role || S.access.memberId !== d.memberId);
    S.access = d;
    if (canReadAll()) watchIndex(); else stopIndex();
    if (first || roleChanged) route();
  }, showError);
}

// The member index: one small document holding every member's name and status.
// It makes the member list and search instant and costs a single read.
function watchIndex() {
  if (S.indexSub) return;
  S.indexSub = onSnapshot(doc(db, 'summary', 'memberIndex'), snap => {
    S.index = snap.exists() ? (snap.data().m || {}) : {};
    if (S.route === 'home') route();
    else if (S.route === 'members') memberList();
  }, () => {});
}
function stopIndex() { if (S.indexSub) S.indexSub(); S.indexSub = null; S.index = null; }
function indexRows() {
  return Object.entries(S.index || {}).map(([id, v]) => {
    const i = v.lastIndexOf('|');
    return { id, name: v.slice(0, i), status: v.slice(i + 1) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- routing ----------
const ROUTES = {
  home, members, member: memberView, 'member-new': () => memberForm(null), 'member-edit': memberForm,
  more, settings: settingsScreen, users, 'user-edit': userEdit, requests, log: logScreen
};
function route() {
  if (!S.access) return;
  const [r, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  const arg = rest.length ? decodeURIComponent(rest.join('/')) : undefined;
  S.route = ROUTES[r] ? r : 'home';
  showNav(S.route);
  (ROUTES[r] || home)(arg);
}
addEventListener('hashchange', route);

const ICON = {
  home: '<svg viewBox="0 0 24 24"><path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z"/></svg>',
  members: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="4"/><path d="M1 21c0-4 4-7 8-7s8 3 8 7z"/><circle cx="18" cy="9" r="3"/><path d="M17 14c3 0 6 2 6 6h-5"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/></svg>'
};
function showNav(r) {
  const items = role() === 'member' ? [['home', 'navHome'], ['more', 'navMore']] : [['home', 'navHome'], ['members', 'navMembers'], ['more', 'navMore']];
  const el = $('#nav'); el.hidden = false;
  const on = k => r === k || (k === 'members' && r.startsWith('member')) || (k === 'more' && ['settings', 'users', 'user-edit', 'requests', 'log'].includes(r));
  el.innerHTML = items.map(([k, l]) => `<a href="#/${k}" class="${on(k) ? 'on' : ''}">${ICON[k]}<span>${t(l)}</span></a>`).join('');
}

// ---------- screens before access ----------
const signOutBtn = () => `<button class="btn block" id="signout">${t('signOut')}</button>`;
const wireSignOut = () => { const b = $('#signout'); if (b) b.onclick = doSignOut; };

async function doSignOut() {
  if (S.syncing && !confirm(t('signOutPending'))) return;
  await signOut(auth);
  // Clear this phone's copy of the data, so the next person on a shared phone cannot see it.
  try { await terminate(db); await clearIndexedDbPersistence(db); } catch (e) { /* ignore */ }
  location.hash = '';
  location.reload();
}

function showSignIn() {
  $('#title').textContent = t('appName');
  view(`<section class="card center"><h1>${t('appName')}</h1><p>${t('signInIntro')}</p>
    <button class="btn primary block big" id="go">${t('signInGoogle')}</button>
    ${navigator.onLine ? '' : `<p class="warn">${t('signInNeedsNet')}</p>`}</section>`);
  $('#go').onclick = async () => {
    const p = new GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    try { await signInWithPopup(auth, p); } catch (e) {
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(e.code)) return signInWithRedirect(auth, p);
      if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) toast(t('signInFailed', { reason: e.code || e.message }));
    }
  };
}
function showNeedNet() {
  $('#nav').hidden = true;
  view(`<section class="card"><h1>${t('needNetTitle')}</h1><p>${t('needNetText')}</p>${signOutBtn()}</section>`);
  wireSignOut();
}
function showError(e) {
  $('#nav').hidden = true;
  view(`<section class="card"><p class="warn">${esc(t('somethingWrong', { reason: friendlyError(e) }))}</p>${signOutBtn()}</section>`);
  wireSignOut();
}
async function showWaiting() {
  $('#nav').hidden = true;
  view(`<section class="card"><h1>${t('waitTitle')}</h1><p>${t('waitText', { email: '<strong>' + esc(S.email) + '</strong>' })}</p>
    <div id="reqbox"></div>${signOutBtn()}</section>`);
  wireSignOut();
  let sent = false;
  try { const r = await getDoc(doc(db, 'requests', S.email)); sent = r.exists() && !r.data().handled; } catch (e) { /* offline */ }
  const box = $('#reqbox'); if (!box) return;
  if (sent) { box.innerHTML = `<p class="ok">${t('requestSent')}</p>`; return; }
  box.innerHTML = `${field(t('yourName'), `<input id="rname" maxlength="80" value="${esc(S.user.displayName || '')}">`)}
    <button class="btn primary block" id="ask">${t('askAccess')}</button>`;
  $('#ask').onclick = () => {
    const name = $('#rname').value.trim();
    if (!name) return toast(t('enterName'));
    const b = writeBatch(db);
    b.set(doc(db, 'requests', S.email), { name, email: S.email, at: serverTimestamp(), handled: false });
    commit(b);
    box.innerHTML = `<p class="ok">${t('requestSent')}</p>`;
  };
}

// ---------- setup and settings ----------
function defaultSettings() {
  const c = COUNTRIES[0];
  return {
    name: '', country: c[0], currency: c[1], currencySymbol: c[5], decimals: F.currencyInfo(c[1]).decimals,
    timeZone: c[2], dateFormat: c[4], phoneCode: c[3], contributionAmount: 0, frequency: 'monthly', dueDay: 1,
    interestBp: 0, ratePeriod: 'month', termUnit: 'months', loanMultiple: 2, expenseLimit: 0, shareCapital: false, yearStartMonth: 1
  };
}
function countryName(code) {
  try { return new Intl.DisplayNames([L._locale], { type: 'region' }).of(code); } catch (e) { return code; }
}
function listOrFallback(kind, fallback, current) {
  let list = fallback;
  try { if (Intl.supportedValuesOf) list = Intl.supportedValuesOf(kind); } catch (e) { /* old phone */ }
  if (current && !list.includes(current)) list = [current, ...list];
  return list;
}
function dueDayOptions(freq, sel) {
  if (freq === 'weekly') return [1, 2, 3, 4, 5, 6, 7].map(i => opt(i, F.weekdayName(i), sel)).join('');
  return Array.from({ length: 28 }, (_, i) => opt(i + 1, t('dayOfMonth', { n: L._ordinal(i + 1) }), sel)).join('');
}

function settingsForm(isNew) {
  const s = isNew ? defaultSettings() : S.settings;
  const locked = !isNew && s.currencyLocked;
  const dis = locked ? ' disabled' : '';
  const countries = COUNTRIES.map(c => [c[0], countryName(c[0])]).sort((a, b) => a[1].localeCompare(b[1]));
  const currencies = listOrFallback('currency', FALLBACK_CURRENCIES, s.currency);
  const zones = listOrFallback('timeZone', [...new Set(COUNTRIES.map(c => c[2]))], s.timeZone);
  const dec = s.decimals;

  view(`<section class="card"><h1>${isNew ? t('setupTitle') : t('settingsTitle')}</h1>
    ${isNew ? `<p>${t('setupIntro')}</p>` : ''}<div id="errs"></div>
    <h2>${t('secSociety')}</h2>
    ${field(t('setName'), `<input id="s-name" maxlength="100" value="${esc(s.name)}">`)}
    ${isNew ? field(t('adminNameLabel'), `<input id="s-adminName" maxlength="80" value="${esc(S.user.displayName || '')}">`) : ''}
    <h2>${t('secMoney')}</h2>
    ${field(t('setCountry'), `<select id="s-country"${dis}>${countries.map(([c, n]) => opt(c, n, s.country)).join('')}${opt('XX', t('countryOther'), s.country)}</select>`, locked ? '' : t('countryHint'))}
    ${field(t('setCurrency'), `<select id="s-currency"${dis}>${currencies.map(c => opt(c, c, s.currency)).join('')}</select>`)}
    ${field(t('setSymbol'), `<input id="s-currencySymbol" maxlength="6" value="${esc(s.currencySymbol)}"${dis}>`)}
    ${field(t('setDecimals'), `<select id="s-decimals"${dis}>${[0, 1, 2, 3].map(n => opt(n, n, dec)).join('')}</select>`, locked ? t('currencyLocked') : '')}
    ${field(t('setTimeZone'), `<select id="s-timeZone">${zones.map(z => opt(z, z.replace(/_/g, ' '), s.timeZone)).join('')}</select>`)}
    ${field(t('setDateFormat'), `<select id="s-dateFormat">${DATE_FORMATS.map(f => opt(f, f + '  (' + F.fmtYMD('2026-03-25', f) + ')', s.dateFormat)).join('')}</select>`)}
    ${field(t('setPhoneCode'), `<input id="s-phoneCode" inputmode="tel" maxlength="5" value="${esc(s.phoneCode)}">`)}
    <h2>${t('secSavings')}</h2>
    ${field(t('setContribution'), `<input id="s-contributionAmount" inputmode="decimal" value="${F.toInput(s.contributionAmount, dec)}">`)}
    ${field(t('setFrequency'), `<select id="s-frequency">${opt('weekly', t('weekly'), s.frequency)}${opt('monthly', t('monthly'), s.frequency)}</select>`)}
    ${field(t('setDueDay'), `<select id="s-dueDay">${dueDayOptions(s.frequency, s.dueDay)}</select>`, t('dueDayHint'))}
    ${field(t('setShareCapital'), `<span class="chk"><input type="checkbox" id="s-shareCapital"${s.shareCapital ? ' checked' : ''}> ${t('shareCapitalHint')}</span>`)}
    <h2>${t('secLoans')}</h2>
    ${field(t('setInterest'), `<input id="s-interestRate" inputmode="decimal" value="${F.percentInput(s.interestBp)}">`, t('interestHint'))}
    ${field(t('setRatePeriod'), `<select id="s-ratePeriod">${opt('month', t('perMonth'), s.ratePeriod)}${opt('year', t('perYear'), s.ratePeriod)}</select>`)}
    ${field(t('setTermUnit'), `<select id="s-termUnit">${opt('months', t('months'), s.termUnit)}${opt('weeks', t('weeks'), s.termUnit)}</select>`)}
    ${field(t('setMultiple'), `<input id="s-loanMultiple" inputmode="decimal" value="${esc(s.loanMultiple)}">`, t('multipleHint'))}
    <h2>${t('secOther')}</h2>
    ${field(t('setExpenseLimit'), `<input id="s-expenseLimit" inputmode="decimal" value="${F.toInput(s.expenseLimit, dec)}">`, t('expenseLimitHint'))}
    ${field(t('setYearStart'), `<select id="s-yearStartMonth">${Array.from({ length: 12 }, (_, i) => opt(i + 1, F.monthName(i + 1), s.yearStartMonth)).join('')}</select>`)}
    <div class="btnrow"><button class="btn primary big" id="save">${isNew ? t('createSociety') : t('save')}</button>
    ${isNew ? '' : `<a class="btn" href="#/more">${t('cancel')}</a>`}</div>
    ${isNew ? signOutBtn() : ''}</section>`);

  if (isNew) wireSignOut();
  if (!locked) {
    $('#s-country').onchange = e => {
      const c = COUNTRIES.find(x => x[0] === e.target.value); if (!c) return;
      $('#s-currency').value = c[1]; $('#s-currencySymbol').value = c[5];
      $('#s-decimals').value = F.currencyInfo(c[1]).decimals;
      $('#s-timeZone').value = c[2]; $('#s-dateFormat').value = c[4]; $('#s-phoneCode').value = c[3];
    };
    $('#s-currency').onchange = e => {
      const ci = F.currencyInfo(e.target.value);
      $('#s-currencySymbol').value = ci.symbol; $('#s-decimals').value = ci.decimals;
    };
  }
  $('#s-frequency').onchange = e => { $('#s-dueDay').innerHTML = dueDayOptions(e.target.value, 1); };
  $('#save').onclick = () => isNew ? createSociety() : saveSettings();
}

function readSettings() {
  const g = id => ($('#s-' + id)?.value ?? '').trim();
  const errs = [], d = {};
  d.name = g('name'); if (!d.name) errs.push(t('errSocietyName'));
  d.country = g('country'); d.currency = g('currency');
  d.currencySymbol = g('currencySymbol') || d.currency;
  d.decimals = parseInt(g('decimals'), 10);
  d.timeZone = g('timeZone'); d.dateFormat = g('dateFormat');
  d.phoneCode = g('phoneCode').replace(/[^\d+]/g, '');
  if (!d.phoneCode.startsWith('+')) d.phoneCode = '+' + d.phoneCode;
  if (!/^\+\d{1,4}$/.test(d.phoneCode)) errs.push(t('errPhoneCode'));
  d.contributionAmount = F.parseMoney(g('contributionAmount') || '0', d.decimals);
  if (Number.isNaN(d.contributionAmount)) errs.push(t('errAmount', { field: t('setContribution') }));
  d.frequency = g('frequency'); d.dueDay = parseInt(g('dueDay'), 10);
  d.shareCapital = $('#s-shareCapital').checked;
  d.interestBp = F.parsePercent(g('interestRate') || '0');
  if (Number.isNaN(d.interestBp)) errs.push(t('errRate'));
  d.ratePeriod = g('ratePeriod'); d.termUnit = g('termUnit');
  d.loanMultiple = Number(g('loanMultiple'));
  if (!(d.loanMultiple > 0 && d.loanMultiple <= 100)) errs.push(t('errMultiple'));
  d.expenseLimit = F.parseMoney(g('expenseLimit') || '0', d.decimals);
  if (Number.isNaN(d.expenseLimit)) errs.push(t('errAmount', { field: t('setExpenseLimit') }));
  d.yearStartMonth = parseInt(g('yearStartMonth'), 10);
  return { d, errs };
}

function showSetup() { $('#nav').hidden = true; S.route = 'setup'; settingsForm(true); }

async function createSociety() {
  const { d, errs } = readSettings();
  const adminName = $('#s-adminName').value.trim();
  if (!adminName) errs.push(t('enterName'));
  if (showErrs(errs)) return;
  if (!navigator.onLine) return toast(t('needsNet'));
  const btn = $('#save'); btn.disabled = true;
  d.currentYear = F.yearLabelFor(F.today(d.timeZone), d.yearStartMonth);
  try {
    // A transaction makes sure only one person can ever become the first Admin.
    await runTransaction(db, async tx => {
      const sref = doc(db, 'society', 'settings');
      if ((await tx.get(sref)).exists()) throw new Error('taken');
      const logId = addLog(tx, 'setup', d.name);
      tx.set(sref, { ...d, firstAdminEmail: S.email, adminEmails: [S.email], currencyLocked: false, version: 1, createdAt: serverTimestamp(), logId });
      tx.set(doc(db, 'access', S.email), { email: S.email, name: adminName, role: 'admin', memberId: null, active: true, logId, updatedAt: serverTimestamp() });
      tx.set(doc(db, 'summary', 'counters'), { memberSeq: 0 });
      tx.set(doc(db, 'summary', 'memberIndex'), { m: {} });
    });
    location.hash = '#/home';
  } catch (e) {
    btn.disabled = false;
    toast(e.message === 'taken' ? t('alreadySetUp') : t('notSaved', { reason: friendlyError(e) }));
  }
}

function settingsScreen() { if (!isAdmin()) return go('home'); settingsForm(false); }

function saveSettings() {
  const { d, errs } = readSettings();
  if (showErrs(errs)) return;
  if (S.settings.currencyLocked) ['country', 'currency', 'currencySymbol', 'decimals'].forEach(k => delete d[k]);
  const b = writeBatch(db);
  const logId = addLog(b, 'settingsChanged');
  b.update(doc(db, 'society', 'settings'), { ...d, version: (S.settings.version || 1) + 1, logId, updatedAt: serverTimestamp() });
  commit(b, t('saved'));
  go('more');
}

// ---------- home ----------
function home() {
  if (role() === 'member') {
    if (S.access.memberId) return memberView(S.access.memberId);
    return view(`<section class="card"><p>${t('notLinkedYet')}</p></section>`);
  }
  const count = S.index ? Object.values(S.index).filter(v => v.endsWith('|active')).length : null;
  const tiles = [['tileMembers', count == null ? '…' : String(count), '#/members'],
    ['tileSavings'], ['tileLoans'], ['tileRepayments'], ['tileCash'], ['tileOverdue']];
  view(`<section class="tiles">${tiles.map(([k, v, href]) => href
    ? `<a class="tile" href="${href}"><span class="num">${v}</span><span class="lbl">${t(k)}</span></a>`
    : `<div class="tile off"><span class="num">—</span><span class="lbl">${t(k)}</span><small>${t('comingSoon')}</small></div>`).join('')}</section>`);
}

// ---------- members ----------
function members() {
  if (!canReadAll()) return go('home');
  view(`<div class="toolbar"><input id="q" type="search" placeholder="${t('searchMembers')}" autocomplete="off">
    ${canRecord() ? `<a class="btn primary" href="#/member-new">${t('addMember')}</a>` : ''}</div>
    <label class="chk pad-x"><input type="checkbox" id="showInactive"> ${t('showInactive')}</label>
    <ul id="list" class="list"></ul>`);
  $('#q').oninput = memberList;
  $('#showInactive').onchange = memberList;
  memberList();
}
function memberList() {
  const el = $('#list'); if (!el) return;
  if (!S.index) { el.innerHTML = `<li class="empty">${t('loading')}</li>`; return; }
  const q = ($('#q')?.value || '').toLowerCase().trim();
  const showIn = $('#showInactive')?.checked;
  const rows = indexRows().filter(r => (showIn || r.status === 'active') &&
    (!q || r.name.toLowerCase().includes(q) || F.memberNo(r.id).toLowerCase().includes(q)));
  const shown = rows.slice(0, 100);
  el.innerHTML = shown.length ? shown.map(r => `<li><a href="#/member/${r.id}"><span>${esc(r.name)}</span>
    <small>${F.memberNo(r.id)}${r.status === 'inactive' ? ' · ' + t('inactive') : ''}</small></a></li>`).join('')
    : `<li class="empty">${t('noMembers')}</li>`;
  if (rows.length > 100) el.insertAdjacentHTML('beforeend', `<li class="empty">${t('moreTypeToSearch', { n: rows.length - 100 })}</li>`);
}

async function memberView(id) {
  if (!id) return go('members');
  const own = S.access.memberId === id;
  if (!(canReadAll() || own)) return go('home');
  view(loadingHtml());
  let m, c = null;
  try { m = await getDoc(doc(db, 'members', id)); } catch (e) { return view(errBox(e)); }
  if (!m.exists()) return view(`<p class="pad">${t('memberNotFound')}</p>`);
  if (isStaff() || own) {
    try { const cs = await getDoc(doc(db, 'memberContacts', id)); if (cs.exists()) c = cs.data(); } catch (e) { /* not on phone */ }
  }
  const d = m.data();
  const rows = [[t('memberId'), F.memberNo(id)], [t('status'), t(d.status)], [t('joinDate'), F.fmtYMD(d.joinDate)],
    [t('regularAmount'), d.regularAmount == null ? t('usesDefault', { amount: F.money(S.settings.contributionAmount) }) : F.money(d.regularAmount)]];
  if (c) rows.push([t('email'), c.email || '—'], [t('phone'), c.phone || '—'], [t('nokName'), c.nokName || '—'], [t('nokPhone'), c.nokPhone || '—']);
  view(`<section class="card"><h1>${esc(d.name)}</h1>
    <dl class="dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${canRecord() ? `<a class="btn primary block" href="#/member-edit/${id}">${t('edit')}</a>` : ''}</section>
    <section class="card"><h2>${t('passbook')}</h2><p class="muted">${t('passbookLater')}</p></section>`);
}

async function memberForm(id) {
  if (!canRecord()) return go('home');
  let d = { name: '', status: 'active', joinDate: F.today(), regularAmount: null, version: 0 };
  let c = { email: '', phone: '', nokName: '', nokPhone: '' };
  if (id) {
    view(loadingHtml());
    try {
      const m = await getDoc(doc(db, 'members', id));
      if (!m.exists()) return view(`<p class="pad">${t('memberNotFound')}</p>`);
      d = m.data();
      const cs = await getDoc(doc(db, 'memberContacts', id));
      if (cs.exists()) c = { ...c, ...cs.data() };
    } catch (e) { return view(errBox(e)); }
  }
  const dec = S.settings.decimals, defAmt = F.money(S.settings.contributionAmount);
  view(`<section class="card"><h1>${id ? t('editMember') : t('addMember')}</h1>
    ${!id && !navigator.onLine ? `<p class="warn">${t('addNeedsNet')}</p>` : ''}<div id="errs"></div>
    ${field(t('name'), `<input id="m-name" maxlength="100" autocomplete="off" value="${esc(d.name)}">`)}
    ${field(t('googleEmail'), `<input id="m-email" type="email" inputmode="email" autocomplete="off" value="${esc(c.email)}">`, t('googleEmailHint'))}
    ${field(t('phone'), `<input id="m-phone" type="tel" value="${esc(c.phone)}">`, t('phoneHint', { code: esc(S.settings.phoneCode) }))}
    ${field(t('nokName'), `<input id="m-nokName" maxlength="100" value="${esc(c.nokName)}">`)}
    ${field(t('nokPhone'), `<input id="m-nokPhone" type="tel" value="${esc(c.nokPhone)}">`)}
    ${field(t('joinDate'), `<input id="m-joinDate" type="date" value="${esc(d.joinDate)}">`)}
    ${field(t('regularAmount'), `<input id="m-regular" inputmode="decimal" placeholder="${F.toInput(S.settings.contributionAmount, dec)}" value="${d.regularAmount == null ? '' : F.toInput(d.regularAmount, dec)}">`, t('regularHint', { amount: esc(defAmt) }))}
    ${id ? field(t('status'), `<select id="m-status">${opt('active', t('active'), d.status)}${opt('inactive', t('inactive'), d.status)}</select>`) : ''}
    ${id ? '' : `<label class="chk"><input type="checkbox" id="m-consent"> ${t('consentLine')}</label>`}
    ${!id && isAdmin() ? `<label class="chk"><input type="checkbox" id="m-signin" checked> ${t('allowSignIn')}</label>` : ''}
    <div class="btnrow"><button class="btn primary big" id="save">${t('save')}</button>
    <a class="btn" href="${id ? '#/member/' + id : '#/members'}">${t('cancel')}</a></div></section>`);
  $('#save').onclick = () => saveMember(id, d, c);
}

async function saveMember(id, d, c) {
  const g = k => $('#m-' + k).value.trim();
  const code = S.settings.phoneCode, errs = [];
  const name = g('name').replace(/\|/g, ' ').replace(/\s+/g, ' ');
  if (!name) errs.push(t('errName'));
  const email = g('email').toLowerCase();
  if (email && !EMAIL_RE.test(email)) errs.push(t('errEmail'));
  const phone = F.phone(g('phone'), code); if (phone === null) errs.push(t('errPhone', { field: t('phone') }));
  const nokName = g('nokName');
  const nokPhone = F.phone(g('nokPhone'), code); if (nokPhone === null) errs.push(t('errPhone', { field: t('nokPhone') }));
  const joinDate = g('joinDate'); if (!/^\d{4}-\d{2}-\d{2}$/.test(joinDate)) errs.push(t('errJoinDate'));
  const rs = g('regular');
  const regularAmount = rs === '' ? null : F.parseMoney(rs, S.settings.decimals);
  if (Number.isNaN(regularAmount)) errs.push(t('errAmount', { field: t('regularAmount') }));
  if (!id && !$('#m-consent').checked) errs.push(t('errConsent'));
  if (showErrs(errs)) return;
  const contact = { email, phone, nokName, nokPhone, consent: id ? (c.consent ?? true) : true, updatedAt: serverTimestamp() };

  if (id) { // edit: works offline
    const status = $('#m-status').value;
    const b = writeBatch(db);
    const logId = addLog(b, 'memberChanged', `${F.memberNo(id)} ${name}`);
    b.update(doc(db, 'members', id), { name, status, joinDate, regularAmount, version: (d.version || 1) + 1, updatedAt: serverTimestamp(), updatedBy: S.email, logId });
    b.set(doc(db, 'memberContacts', id), contact);
    b.update(doc(db, 'summary', 'memberIndex'), { ['m.' + id]: name + '|' + status });
    commit(b, t('saved'));
    return go('member/' + id);
  }

  // new member: needs internet so member IDs never clash
  if (!navigator.onLine) return toast(t('addNeedsNet'));
  const allowSignIn = isAdmin() && $('#m-signin')?.checked && email;
  const btn = $('#save'); btn.disabled = true;
  let newId;
  try {
    markSyncing();
    await runTransaction(db, async tx => {
      const cref = doc(db, 'summary', 'counters');
      const cs = await tx.get(cref);
      const aref = allowSignIn ? doc(db, 'access', email) : null;
      const acc = aref ? await tx.get(aref) : null;
      const no = (cs.data()?.memberSeq || 0) + 1, mid = 'M' + no;
      const logId = addLog(tx, 'memberAdded', `${F.memberNo(mid)} ${name}`);
      tx.set(doc(db, 'members', mid), { no, name, status: 'active', joinDate, regularAmount, version: 1, createdAt: serverTimestamp(), createdBy: S.email, updatedAt: serverTimestamp(), logId });
      tx.set(doc(db, 'memberContacts', mid), contact);
      tx.update(cref, { memberSeq: no });
      tx.update(doc(db, 'summary', 'memberIndex'), { ['m.' + mid]: name + '|active' });
      if (aref) {
        if (!acc.exists()) tx.set(aref, { email, name, role: 'member', memberId: mid, active: true, logId, updatedAt: serverTimestamp() });
        else if (!acc.data().memberId) tx.update(aref, { memberId: mid, logId, updatedAt: serverTimestamp() });
      }
      newId = mid;
    });
    toast(t('memberAddedAs', { id: F.memberNo(newId) }));
    go('member/' + newId);
  } catch (e) {
    btn.disabled = false;
    toast(t('notSaved', { reason: friendlyError(e) }));
  }
}

// ---------- more ----------
function more() {
  const items = [];
  if (isAdmin()) items.push(['settings', 'navSettings'], ['users', 'navUsers'], ['requests', 'navRequests']);
  if (canSeeLog()) items.push(['log', 'navLog']);
  view(`<section class="card"><p>${t('signedInAs', { email: esc(S.email) })}</p><p class="muted">${t('yourRole', { role: t('role_' + role()) })}</p></section>
    ${items.length ? `<ul class="list">${items.map(([r, l]) => `<li><a href="#/${r}"><span>${t(l)}</span></a></li>`).join('')}</ul>` : ''}
    <section class="card"><p class="muted">${t('aboutLine', { v: APP_VERSION })}</p>${signOutBtn()}</section>`);
  wireSignOut();
}

// ---------- people and access (Admin only) ----------
let usersCursor = null;
function users() {
  if (!isAdmin()) return go('home');
  view(`<div class="pad-x"><a class="btn primary block" href="#/user-edit">${t('giveSomeoneAccess')}</a></div>
    <ul id="ulist" class="list"></ul><div class="pad-x"><button id="umore" class="btn block" hidden>${t('loadMore')}</button></div>`);
  usersCursor = null;
  $('#umore').onclick = loadUsers;
  loadUsers();
}
async function loadUsers() {
  const cons = [orderBy('name'), ...(usersCursor ? [startAfter(usersCursor)] : []), limit(50)];
  let s;
  try { s = await getDocs(query(collection(db, 'access'), ...cons)); } catch (e) { return toast(friendlyError(e)); }
  const el = $('#ulist'); if (!el) return;
  el.insertAdjacentHTML('beforeend', s.docs.map(x => {
    const d = x.data();
    return `<li><a href="#/user-edit/${encodeURIComponent(x.id)}"><span>${esc(d.name)}</span>
      <small>${esc(x.id)} · ${t('role_' + d.role)}${d.active ? '' : ' · ' + t('noAccess')}</small></a></li>`;
  }).join(''));
  if (s.docs.length) usersCursor = s.docs[s.docs.length - 1];
  $('#umore').hidden = s.docs.length < 50;
}

async function userEdit(emailArg) {
  if (!isAdmin()) return go('home');
  let d = { email: '', name: '', role: 'viewer', memberId: null, active: true }, existing = false;
  if (emailArg) {
    view(loadingHtml());
    try { const s = await getDoc(doc(db, 'access', emailArg)); if (s.exists()) { d = { ...d, ...s.data(), email: emailArg }; existing = true; } }
    catch (e) { return view(errBox(e)); }
  } else if (S.pendingReq) { d.email = S.pendingReq.email; d.name = S.pendingReq.name; }
  const roles = ['admin', 'chairman', 'treasurer', 'viewer', 'member'];
  const memberOpts = opt('', t('notLinked'), d.memberId || '') + indexRows().map(r => opt(r.id, `${r.name} (${F.memberNo(r.id)})`, d.memberId || '')).join('');
  view(`<section class="card"><h1>${existing ? esc(d.name) : t('giveSomeoneAccess')}</h1><div id="errs"></div>
    ${field(t('accessEmail'), `<input id="u-email" type="email" inputmode="email" autocomplete="off" value="${esc(d.email)}"${existing ? ' readonly' : ''}>`)}
    ${field(t('accessName'), `<input id="u-name" maxlength="80" value="${esc(d.name)}">`)}
    ${field(t('accessRole'), `<select id="u-role">${roles.map(r => opt(r, t('role_' + r), d.role)).join('')}</select>`, `<span id="rolehelp">${t('roleHelp_' + d.role)}</span>`)}
    ${field(t('accessMember'), `<select id="u-member">${memberOpts}</select>`)}
    ${existing ? `<label class="chk"><input type="checkbox" id="u-active"${d.active ? ' checked' : ''}> ${t('accessActive')}</label>` : ''}
    <div class="btnrow"><button class="btn primary big" id="save">${t('save')}</button><a class="btn" href="#/users">${t('cancel')}</a></div></section>`);
  $('#u-role').onchange = e => { $('#rolehelp').textContent = t('roleHelp_' + e.target.value); };
  $('#save').onclick = () => saveAccess(existing, d);
}

async function saveAccess(existing, old) {
  const email = (existing ? old.email : $('#u-email').value).trim().toLowerCase();
  const name = $('#u-name').value.trim();
  const newRole = $('#u-role').value;
  const memberId = $('#u-member').value || null;
  const active = existing ? $('#u-active').checked : true;
  const errs = [];
  if (!EMAIL_RE.test(email)) errs.push(t('errEmailAccess'));
  if (!name) errs.push(t('enterName'));
  if (newRole === 'member' && !memberId) errs.push(t('errMemberLink'));
  if (showErrs(errs)) return;

  if (!existing) { // never overwrite someone who already has an entry
    try {
      const s = await getDoc(doc(db, 'access', email));
      if (s.exists()) { toast(t('accessExists')); return go('user-edit/' + encodeURIComponent(email)); }
    } catch (e) { /* offline: carry on */ }
  }
  const before = S.settings.adminEmails || [];
  let admins = [...before];
  const willBeAdmin = newRole === 'admin' && active, wasAdmin = admins.includes(email);
  if (willBeAdmin && !wasAdmin) { if (admins.length >= 2) return toast(t('errMaxAdmins')); admins.push(email); }
  if (!willBeAdmin && wasAdmin) {
    admins = admins.filter(e => e !== email);
    if (!admins.length) return toast(t('errNeedAdmin'));
    if (email === S.email && !confirm(t('confirmSelfDemote'))) return;
  }
  const b = writeBatch(db);
  const logId = addLog(b, existing ? 'accessChanged' : 'accessGiven', `${email}: ${t('role_' + newRole)}${active ? '' : ' (' + t('noAccess') + ')'}`);
  b.set(doc(db, 'access', email), { email, name, role: newRole, memberId, active, logId, updatedAt: serverTimestamp() });
  if (admins.join() !== before.join()) {
    b.update(doc(db, 'society', 'settings'), { adminEmails: admins, version: (S.settings.version || 1) + 1, logId, updatedAt: serverTimestamp() });
  }
  if (S.pendingReq && S.pendingReq.email === email) b.update(doc(db, 'requests', email), { handled: true });
  S.pendingReq = null;
  commit(b, t('saved'));
  go('users');
}

async function requests() {
  if (!isAdmin()) return go('home');
  view(loadingHtml());
  let snap;
  try { snap = await getDocs(query(collection(db, 'requests'), where('handled', '==', false), limit(50))); }
  catch (e) { return view(errBox(e)); }
  const rows = snap.docs.map(x => x.data({ serverTimestamps: 'estimate' }));
  if (!rows.length) return view(`<p class="muted pad">${t('noRequests')}</p>`);
  view(`<ul class="list">${rows.map((r, i) => `<li class="item"><div><strong>${esc(r.name)}</strong><br>
    <small>${esc(r.email)}${r.at ? ' · ' + F.fmtDateTime(r.at.toDate()) : ''}</small></div>
    <div class="btnrow"><button class="btn primary" data-give="${i}">${t('giveAccess')}</button>
    <button class="btn" data-dismiss="${i}">${t('dismiss')}</button></div></li>`).join('')}</ul>`);
  $$('[data-give]').forEach(b => { b.onclick = () => { const r = rows[+b.dataset.give]; S.pendingReq = { email: r.email, name: r.name }; go('user-edit'); }; });
  $$('[data-dismiss]').forEach(b => {
    b.onclick = () => {
      const r = rows[+b.dataset.dismiss], w = writeBatch(db);
      w.update(doc(db, 'requests', r.email), { handled: true });
      commit(w); b.closest('li').remove();
    };
  });
}

// ---------- activity log ----------
let logCursor = null;
function logScreen() {
  if (!canSeeLog()) return go('home');
  view(`<ul id="loglist" class="list"></ul><div class="pad-x"><button id="lmore" class="btn block" hidden>${t('loadMore')}</button></div>`);
  logCursor = null;
  $('#lmore').onclick = loadLog;
  loadLog();
}
async function loadLog() {
  const cons = [orderBy('at', 'desc'), ...(logCursor ? [startAfter(logCursor)] : []), limit(30)];
  let s;
  try { s = await getDocs(query(collection(db, 'log'), ...cons)); } catch (e) { return toast(friendlyError(e)); }
  const el = $('#loglist'); if (!el) return;
  if (!s.docs.length && !logCursor) el.innerHTML = `<li class="empty">${t('noLog')}</li>`;
  el.insertAdjacentHTML('beforeend', s.docs.map(x => {
    const d = x.data({ serverTimestamps: 'estimate' });
    return `<li class="item"><div><strong>${esc(t('act_' + d.action))}</strong> ${esc(d.detail || '')}<br>
      <small>${esc(d.by)} · ${d.at ? F.fmtDateTime(d.at.toDate()) : ''}</small></div></li>`;
  }).join(''));
  if (s.docs.length) logCursor = s.docs[s.docs.length - 1];
  $('#lmore').hidden = s.docs.length < 30;
}
