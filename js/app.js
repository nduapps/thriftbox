// ThriftBox: one app for many societies. Every record of a society sits under societies/<code>.
import { initializeApp } from './firebase/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut, onAuthStateChanged, deleteUser, reauthenticateWithPopup } from './firebase/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, onSnapshot, getDoc, getDocs, getDocFromServer, getDocsFromServer,
  query, where, orderBy, limit, startAfter, runTransaction, writeBatch, setDoc, deleteDoc, serverTimestamp, waitForPendingWrites, increment, arrayUnion,
  terminate, clearIndexedDbPersistence, Timestamp
} from './firebase/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';
import { L, LANGS, chosenLang, chooseLang } from './i18n.js';
import { COUNTRIES, phoneCountry, FALLBACK_CURRENCIES, DATE_FORMATS } from './countries.js';
import * as F from './format.js';

const APP_VERSION = '6.3.0';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- small helpers ----------
const t = (k, v = {}) => String(L[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => (v[n] ?? ''));
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const opt = (v, label, sel) => `<option value="${esc(v)}"${String(v) === String(sel ?? '') ? ' selected' : ''}>${esc(label)}</option>`;
const field = (label, input, hint = '') => `<label class="field"><span>${label}</span>${input}${hint ? `<small>${hint}</small>` : ''}</label>`;
// Drop-downs. "group" lets only one of a set be open; the choice is remembered while the app is open.
const FOLDS = {};
const fold = (key, title, body, o = {}) => {
  const id = S.route + '/' + key, open = FOLDS[id] ?? !!o.open;
  return `<details class="fold ${o.cls || ''}" data-fold="${esc(id)}"${o.group ? ` data-group="${o.group}"` : ''}${open ? ' open' : ''}><summary><span class="grow"><span>${title}</span>${o.sub !== undefined ? `<small id="sum-${key}">${o.sub}</small>` : ''}</span></summary><div class="foldbody">${body}</div></details>`;
};
const menu = (key, title, body) => body.trim() ? fold(key, title, body, { cls: 'menu noprint' }) : '';
const links = items => `<ul class="list">${items.map(([r, l]) => `<li><a href="#/${r}"><span>${t(l)}</span></a></li>`).join('')}</ul>`;
const closeOthers = d => { if (d.dataset.group) $$(`details[data-group="${d.dataset.group}"][open]`).forEach(x => { if (x !== d) { x.open = false; FOLDS[x.dataset.fold] = false; } }); };
document.addEventListener('click', e => {
  const sm = e.target.closest && e.target.closest('summary'), d = sm && sm.parentElement;
  if (!d || !d.dataset.fold) return;
  FOLDS[d.dataset.fold] = !d.open;
  if (d.open) return;
  const top = sm.getBoundingClientRect().top;
  closeOthers(d);
  window.scrollBy(0, sm.getBoundingClientRect().top - top); // keep the tapped heading under the finger
});
// A mistake inside a closed drop-down: open it, so the person can see the field.
function showField(id) {
  const el = document.getElementById(id), d = el && el.closest('details');
  if (d && !d.open) { closeOthers(d); d.open = true; FOLDS[d.dataset.fold] = true; }
}
let printed = [];
addEventListener('beforeprint', () => { printed = [...$$('#view details:not([open]):not(.noprint)')]; printed.forEach(d => { d.open = true; }); });
addEventListener('afterprint', () => { printed.forEach(d => { d.open = false; }); printed = []; });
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
  if (c.includes('resource-exhausted')) return t('errBusy');
  if (c.includes('failed-precondition')) return t('errNotOnPhone');
  return (e && e.message) || String(e);
}
// True once the person has moved to another screen, so a slow screen never covers a newer one.
const leftScreen = n => n !== S.nav;
const errBox = e => `<p class="pad warn">${esc(friendlyError(e))}</p>`;

document.documentElement.lang = L._code;
document.title = t('appName');
$('#title').textContent = t('appName');

// ---------- state ----------
const S = { user: null, email: '', sid: null, mine: null, mineSub: null, config: {}, settings: null, access: null, index: null, money: null, loanIndex: null, settingsSub: null, accessSub: null, gate: null, indexSub: null, moneySub: null, loanSub: null, syncing: false, pendingReq: null, lastReceipt: null, route: 'home', nav: 0 };
const role = () => S.access?.role;
const isAdmin = () => role() === 'admin';
const isStaff = () => ['admin', 'chairman', 'treasurer'].includes(role());
const canRecord = () => ['admin', 'treasurer'].includes(role());
const canReadAll = () => ['admin', 'chairman', 'treasurer', 'viewer'].includes(role());
const isApprover = () => ['admin', 'chairman'].includes(role());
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
// j (optional) describes the change, so a refused change can be listed under "Not saved"
// and, for member details, settings and notes, kept as a conflict for the Admin to settle.
function commit(batch, okMsg, j) {
  markSyncing();
  const id = j ? journalAdd(j) : null, sid = S.sid;
  batch.commit().then(() => { if (id) journalRemove(id); }).catch(e => {
    toast(t('notSaved', { reason: friendlyError(e) }));
    if (id) journalRemove(id);
    if (sid) writeFailed(j || { label: okMsg || t('aChange') }, e, sid);
  });
  if (okMsg) toast(okMsg);
}
// Adds an activity-log entry to a batch or transaction; returns its id.
function addLog(w, action, detail = '') {
  const ref = doc(C('log'));
  w.set(ref, { action, detail: String(detail).slice(0, 200), by: S.email, at: serverTimestamp() });
  return ref.id;
}

// ---------- where a society's records live ----------
const D = (...path) => doc(db, 'societies', S.sid, ...path);
const C = name => collection(db, 'societies', S.sid, name);
const CODE_RE = /^[A-HJ-NP-Z2-9]{10}$/;
const placeOf = (email, sid) => doc(db, 'people', email, 'in', sid);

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
{
  const j = readCode(location.search);
  if (j) { sessionStorage.setItem('tb.join', j); history.replaceState(null, '', location.pathname); }
}

if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) toast(t('updateReady')); });
}

function closeSociety() {
  if (S.accessSub) S.accessSub(); S.accessSub = null;
  stopIndex(); stopSettings();
  S.access = null; S.sid = null; S.plan = null; S.gate = null; S.pendingReq = null; S.lastReceipt = null; S.route = 'home'; S.nav++;
  $('#nav').hidden = true;
}
function stopAll() {
  closeSociety();
  if (S.mineSub) S.mineSub(); S.mineSub = null; S.mine = null;
}
function onUser(user) {
  stopAll();
  S.user = user;
  if (!user) return showSignIn();
  S.email = (user.email || '').toLowerCase();
  markSyncing();
  view(loadingHtml());
  getDoc(doc(db, 'config', 'app')).then(d => { S.config = d.exists() ? d.data() : {}; if (S.route === 'pick') pickSociety(); }).catch(() => {});
  watchMine();
}

// ---------- the societies this person is in ----------
const showCode = c => `${c.slice(0, 5)}-${c.slice(5)}`;
// Accepts a code typed by hand or a whole invitation link.
function readCode(text) {
  const m = String(text || '').match(/[?&]join=([^&#\s]+)/);
  const c = (m ? m[1] : String(text || '')).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return CODE_RE.test(c) ? c : null;
}
function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), x => A[x % A.length]).join('');
}
const lastKey = () => 'tb.sid.' + S.email;
function watchMine() {
  S.mineSub = onSnapshot(collection(db, 'people', S.email, 'in'), { includeMetadataChanges: true }, snap => {
    const first = S.mine == null;
    if (first && snap.empty && snap.metadata.fromCache) { if (!navigator.onLine) showNeedNet(); return; }
    S.mine = snap.docs.map(d => ({ sid: d.id, ...d.data() })).filter(x => x.active).sort((a, b) => a.name.localeCompare(b.name));
    if (first) startScreen();
    else if (S.route === 'pick' && !S.sid) pickSociety();
  }, showError);
}
function startScreen() {
  const invited = readCode(sessionStorage.getItem('tb.join'));
  if (invited) { sessionStorage.removeItem('tb.join'); return openSociety(invited); }
  const last = localStorage.getItem(lastKey());
  if (S.mine.some(x => x.sid === last)) return openSociety(last);
  if (S.mine.length === 1) return openSociety(S.mine[0].sid);
  pickSociety();
}
function openSociety(sid) {
  closeSociety();
  S.sid = sid;
  if (location.hash && location.hash !== '#/home') history.replaceState(null, '', location.pathname + '#/home');
  watchAccess();
}
// Choose, start or join a society.
function pickSociety() {
  closeSociety(); S.route = 'pick';
  const list = S.mine || [], canStart = S.config.newSocieties !== false;
  // Someone who already has a society rarely needs these two, so they start closed.
  const part = (k, title, body) => list.length ? fold(k, title, body, { group: 'pick' }) : `<section class="card"><h2>${title}</h2>${body}</section>`;
  view(`<section class="card"><h1>${list.length ? t('mySocieties') : t('welcomeTitle')}</h1><p>${list.length ? t('pickIntro') : t('welcomeIntro')}</p>
    ${list.length ? `<ul class="list">${list.map(x => `<li><a href="#" data-open="${esc(x.sid)}"><span>${esc(x.name)}</span></a></li>`).join('')}</ul>` : ''}</section>
    ${part('join', t('joinTitle'), `<p class="muted">${t('joinIntro')}</p>
    ${field(t('joinCode'), '<input id="j-code" autocomplete="off" autocapitalize="characters">')}
    <button class="btn block" id="j-go">${t('joinGo')}</button>`)}
    ${part('start', t('startTitle'), `<p class="muted">${canStart ? t('startIntro') : t('startPaused')}</p>
    ${canStart ? `<button class="btn primary block big" id="st-go">${t('startGo')}</button><p class="center"><a href="#" id="restore-link">${t('restoreInstead')}</a></p>` : ''}`)}
    ${fold('lang', '🌐 ' + t('langHelp'), `${langHtml()}<p class="muted small">${t('recordsOnly')}</p>${linksHtml()}`, { group: 'pick' })}
    ${fold('acct', t('myAccount'), `<p class="muted">${t('signedInAs', { email: esc(S.email) })}</p>${signOutBtn()}
    <button class="btn block" id="delme">${t('deleteMe')}</button>`, { group: 'pick' })}`);
  wireSignOut();
  $('#delme').onclick = deleteMe;
  $$('[data-open]').forEach(a => { a.onclick = ev => { ev.preventDefault(); openSociety(a.dataset.open); }; });
  $('#j-go').onclick = () => { const c = readCode($('#j-code').value); if (!c) return toast(t('errCode')); openSociety(c); };
  if (canStart) { $('#st-go').onclick = showSetup; $('#restore-link').onclick = ev => { ev.preventDefault(); restoreScreen(); }; }
}
// Language choice: "Same as phone" follows the phone's own setting.
const langHtml = () => field(t('language'), `<select id="lang">${opt('', t('langPhone'), chosenLang())}${LANGS.map(x => opt(x[0], x[1], chosenLang())).join('')}</select>`);
document.addEventListener('change', e => { if (e.target.id === 'lang') chooseLang(e.target.value); });
const linksHtml = () => `<p class="small"><a href="get.html">${t('aboutLink')}</a> · <a href="privacy.html">${t('privacyLink')}</a> · <a href="terms.html">${t('termsLink')}</a> · <a href="delete-data.html">${t('deleteLink')}</a></p>`;

// The access entry is read first. The settings are opened only for people the Admin has let in.
function watchAccess() {
  view(loadingHtml());
  S.gate = null;
  S.accessSub = onSnapshot(D('access', S.email), { includeMetadataChanges: true }, snap => {
    const d = snap.exists() ? snap.data() : null;
    if (S.restoring) return;
    if (!d || !d.active) {
      if (!d && snap.metadata.fromCache) { if (!navigator.onLine) showNeedNet(); return; }
      S.access = null; stopIndex(); stopSettings();
      const gate = d ? 'removed' : 'none';
      if (S.gate !== gate) { S.gate = gate; showWaiting(); }
      return;
    }
    S.gate = null;
    const roleChanged = S.access && (S.access.role !== d.role || S.access.memberId !== d.memberId);
    S.access = d;
    if (!S.settingsSub) return watchSettings();
    if (!S.settings) return;
    if (canReadAll()) { watchIndex(); watchMoney(); watchLoans(); } else stopIndex();
    if (roleChanged) route();
  }, showError);
}

function watchSettings() {
  S.settingsSub = onSnapshot(D('society', 'settings'), { includeMetadataChanges: true }, snap => {
    if (!snap.exists()) {
      if (snap.metadata.fromCache && !navigator.onLine) showNeedNet();
      return;
    }
    const first = !S.settings;
    S.settings = snap.data();
    F.configure(S.settings, L._locale);
    $('#title').textContent = S.settings.name || t('appName');
    if (!S.access) return;
    if (S.settings.deleting || S.settings.restoring) return unfinished();
    localStorage.setItem(lastKey(), S.sid);
    // Keep the name in this person's own list up to date.
    const mine = (S.mine || []).find(x => x.sid === S.sid);
    if (first && navigator.onLine && (!mine || mine.name !== S.settings.name)) setDoc(placeOf(S.email, S.sid), { name: S.settings.name, active: true }).catch(() => {});
    if (first) {
      getDoc(doc(db, 'societies', S.sid)).then(r => { S.plan = r.exists() ? r.data().plan : 'free'; }).catch(() => {});
      if (canReadAll()) { watchIndex(); watchMoney(); watchLoans(); }
      route();
      journalCheck();
    } else if (['home', 'more'].includes(S.route)) route();
  }, e => {
    stopSettings();
    // Access has just been removed: the access entry changes the screen.
    if (!(e && String(e.code).includes('permission-denied'))) showError(e);
  });
}
function stopSettings() {
  if (S.settingsSub) S.settingsSub();
  S.settingsSub = null; S.settings = null;
  $('#title').textContent = t('appName');
}

// The member index: one small document holding every member's name and status.
// It makes the member list and search instant and costs a single read.
function watchIndex() {
  if (S.indexSub) return;
  S.indexSub = onSnapshot(D('summary', 'memberIndex'), snap => {
    const first = S.index == null;
    S.index = snap.exists() ? (snap.data().m || {}) : {};
    if (S.route === 'home' || (first && ['contribution', 'payment', 'withdrawal', 'owing', 'user-edit', 'yearend'].includes(S.route))) route();
    else if (S.route === 'members') memberList();
  }, () => {});
}
function stopIndex() {
  if (S.indexSub) S.indexSub(); S.indexSub = null; S.index = null;
  if (S.moneySub) S.moneySub(); S.moneySub = null; S.money = null;
  if (S.loanSub) S.loanSub(); S.loanSub = null; S.loanIndex = null;
}
// Index values look like "Name|status|regularAmount|joinDate" (older ones only "Name|status").
function parseIdx(id, v) {
  const p = String(v).split('|');
  return { id, name: p[0], status: p[1] || 'active', regular: p[2] ? Number(p[2]) : null, joinDate: p[3] || '' };
}
const idxValue = (name, status, regular, joinDate) => [name, status, regular == null ? '' : regular, joinDate || ''].join('|');
function indexRows() {
  return Object.entries(S.index || {}).map(([id, v]) => parseIdx(id, v)).sort((a, b) => a.name.localeCompare(b.name));
}
// Just after a new society's very first entry, the totals can be reported as missing although they were saved.
// Keep the figures already on screen and ask the server directly, instead of showing zeros.
function vanished(snap, known, name, use) {
  if (snap.exists() || !known || !Object.values(known).some(v => v && Object.keys(v).length)) return false;
  const sid = S.sid, ref = D('summary', name);
  runTransaction(db, tx => tx.get(ref)).then(r => {
    if (S.sid !== sid) return;
    use(r.exists() ? r.data() : null);
    if (['home', 'owing', 'loans', 'reminders'].includes(S.route)) route();
  }).catch(() => {});
  return true;
}
// Running totals: one small document with society totals (t) and each member's balances (b).
function watchMoney() {
  if (S.moneySub) return;
  S.moneySub = onSnapshot(D('summary', 'money'), snap => {
    if (vanished(snap, S.money, 'money', d => { S.money = { t: {}, b: {}, ...d }; })) return;
    const first = S.money == null;
    S.money = { t: {}, b: {}, ...(snap.exists() ? snap.data() : {}) };
    if (['home', 'owing', 'loans', 'reminders'].includes(S.route) || (first && ['contribution', 'payment', 'withdrawal', 'repayment', 'monthcheck', 'cashbook', 'yearend'].includes(S.route))) route();
    else if (S.route === 'savings') savingsTotals();
  }, () => {});
}

// ---------- routing ----------
const ROUTES = {
  home, members, member: memberView, 'member-new': () => memberForm(null), 'member-edit': memberForm,
  more, settings: settingsScreen, users, 'user-edit': userEdit, requests, log: logScreen,
  savings, contribution: id => id ? moneyForm('contribution', id) : picker('contribution'),
  payment: id => id ? moneyForm('payment', id) : picker('payment'),
  withdrawal: id => id ? moneyForm('withdrawal', id) : picker('withdrawal'),
  receipt: receiptView, approvals, owing, import: importScreen,
  loans, loan: loanView, apply: applyForm, repayment: id => id ? repayForm(id) : picker('repayment'),
  cashbook, cashentry: cashEntryForm, monthcheck: monthCheck, reports, reminders,
  invite: inviteScreen, leave: leaveScreen, deletesociety: deleteSocietyScreen,
  notes: notesScreen, yearend: yearEnd, backup: backupScreen, conflicts, notsaved: notSaved, year: yearView, checktotals: checkTotals
};
function route() {
  if (!S.access || !S.settings || S.restoring || S.settings.deleting || S.settings.restoring) return;
  const [r, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  const arg = rest.length ? decodeURIComponent(rest.join('/')) : undefined;
  S.nav++;
  S.route = ROUTES[r] ? r : 'home';
  showNav(S.route);
  (ROUTES[r] || home)(arg);
}
addEventListener('hashchange', route);

const ICON = {
  home: '<svg viewBox="0 0 24 24"><path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z"/></svg>',
  members: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="4"/><path d="M1 21c0-4 4-7 8-7s8 3 8 7z"/><circle cx="18" cy="9" r="3"/><path d="M17 14c3 0 6 2 6 6h-5"/></svg>',
  savings: '<svg viewBox="0 0 24 24"><path d="M3 8h18v12H3z" opacity=".35"/><path d="M3 6h14v2H3zM16 12h5v4h-5z"/><circle cx="12" cy="4" r="2.5"/></svg>',
  loans: '<svg viewBox="0 0 24 24"><path d="M12 2l9 5v2H3V7zM5 10h2v7H5zm4 0h2v7H9zm4 0h2v7h-2zm4 0h2v7h-2zM3 19h18v3H3z"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/></svg>'
};
function showNav(r) {
  const items = role() === 'member' ? [['home', 'navHome'], ['loans', 'navLoans'], ['more', 'navMore']]
    : [['home', 'navHome'], ['members', 'navMembers'], ['savings', 'navSavings'], ['loans', 'navLoans'], ['more', 'navMore']];
  const el = $('#nav'); el.hidden = false;
  const on = k => r === k || (k === 'members' && r.startsWith('member')) || (k === 'more' && ['settings', 'users', 'user-edit', 'requests', 'log', 'import'].includes(r))
    || (k === 'savings' && ['contribution', 'payment', 'withdrawal', 'receipt', 'approvals', 'owing'].includes(r))
    || (k === 'loans' && ['loan', 'apply', 'repayment'].includes(r))
    || (k === 'home' && ['cashbook', 'cashentry', 'monthcheck', 'reports', 'reminders', 'notes'].includes(r))
    || (k === 'more' && ['yearend', 'backup', 'checktotals', 'conflicts', 'notsaved', 'year', 'invite', 'leave', 'deletesociety'].includes(r));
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
    ${navigator.onLine ? '' : `<p class="warn">${t('signInNeedsNet')}</p>`}
    <p class="muted small">${t('signInPrivate')}</p>
    ${langHtml()}${linksHtml()}</section>`);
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
  S.nav++;
  const n0 = S.nav, sid = S.sid;
  $('#nav').hidden = true;
  view(loadingHtml());
  let name = null, sent = false;
  try {
    const root = await getDoc(doc(db, 'societies', sid));
    if (leftScreen(n0)) return;
    if (!root.exists() || root.data().gone) { toast(t('noSuchSociety')); return pickSociety(); }
    name = root.data().name;
  } catch (e) { /* offline */ }
  try { const r = await getDoc(D('requests', S.email)); sent = r.exists() && !r.data().handled; } catch (e) { /* offline */ }
  if (leftScreen(n0)) return;
  view(`<section class="card"><h1>${name ? t('joinNamed', { name: esc(name) }) : t('waitTitle')}</h1>
    <p>${t('waitText', { email: '<strong>' + esc(S.email) + '</strong>' })}</p>
    <div id="reqbox"></div><button class="btn block" id="mine">${t('otherSocieties')}</button>${signOutBtn()}</section>`);
  wireSignOut();
  $('#mine').onclick = pickSociety;
  const box = $('#reqbox');
  if (sent) { box.innerHTML = `<p class="ok">${t('requestSent')}</p>`; return; }
  box.innerHTML = `${field(t('yourName'), `<input id="rname" maxlength="80" value="${esc(S.user.displayName || '')}">`)}
    <button class="btn primary block" id="ask">${t('askAccess')}</button>`;
  $('#ask').onclick = () => {
    const nm = $('#rname').value.trim();
    if (!nm) return toast(t('enterName'));
    const b = writeBatch(db);
    b.set(D('requests', S.email), { name: nm, email: S.email, at: serverTimestamp(), handled: false });
    commit(b);
    box.innerHTML = `<p class="ok">${t('requestSent')}</p>`;
  };
}

// ---------- setup and settings ----------
function defaultSettings() {
  // Start from the country this phone is in.
  const here = phoneCountry(), c = COUNTRIES.find(x => x[0] === (here.code || 'NG'));
  return {
    name: '', country: c[0], currency: c[1], currencySymbol: c[5] || F.currencyInfo(c[1]).symbol, decimals: F.currencyInfo(c[1]).decimals,
    timeZone: here.zone || c[2], dateFormat: c[4], phoneCode: c[3], contributionAmount: 0, frequency: 'monthly', dueDay: 1,
    interestBp: 0, ratePeriod: 'month', termUnit: 'months', loanMultiple: 2, expenseLimit: 0, shareCapital: false, yearStartMonth: 1
  };
}
function duesStartDefault(s) {
  const c = s && s.createdAt && s.createdAt.toDate ? s.createdAt.toDate() : new Date();
  return F.ymdOf(c);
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
  Object.keys(FOLDS).forEach(k => { if (/^(settings|setup)\//.test(k)) delete FOLDS[k]; });
  const s = isNew ? defaultSettings() : S.settings;
  const locked = !isNew && s.currencyLocked;
  const dis = locked ? ' disabled' : '';
  const countries = COUNTRIES.map(c => [c[0], countryName(c[0])]).sort((a, b) => a[1].localeCompare(b[1]));
  const currencies = listOrFallback('currency', FALLBACK_CURRENCIES, s.currency);
  const zones = listOrFallback('timeZone', [...new Set(COUNTRIES.map(c => c[2]))], s.timeZone);
  const dec = s.decimals;

  view(`<section class="card"><h1>${isNew ? t('setupTitle') : t('settingsTitle')}</h1>
    ${isNew ? `<p>${t('setupIntro')}</p>` : ''}<div id="errs"></div>
    ${field(t('setName'), `<input id="s-name" maxlength="100" value="${esc(s.name)}">`)}
    ${isNew ? field(t('adminNameLabel'), `<input id="s-adminName" maxlength="80" value="${esc(S.user.displayName || '')}">`) : ''}
    ${isNew ? `<p class="muted">${t('setupTap')}</p>` : ''}
    ${fold('money', t('secMoney'), `
    ${field(t('setCountry'), `<select id="s-country"${dis}>${countries.map(([c, n]) => opt(c, n, s.country)).join('')}${opt('XX', t('countryOther'), s.country)}</select>`, locked ? '' : t('countryHint'))}
    ${field(t('setCurrency'), `<select id="s-currency"${dis}>${currencies.map(c => opt(c, c, s.currency)).join('')}</select>`)}
    ${field(t('setSymbol'), `<input id="s-currencySymbol" maxlength="6" value="${esc(s.currencySymbol)}"${dis}>`)}
    ${field(t('setDecimals'), `<select id="s-decimals"${dis}>${[0, 1, 2, 3].map(n => opt(n, n, dec)).join('')}</select>`, locked ? t('currencyLocked') : '')}
    ${field(t('setTimeZone'), `<select id="s-timeZone">${zones.map(z => opt(z, z.replace(/_/g, ' '), s.timeZone)).join('')}</select>`)}
    ${field(t('setDateFormat'), `<select id="s-dateFormat">${DATE_FORMATS.map(f => opt(f, f + '  (' + F.fmtYMD('2026-03-25', f) + ')', s.dateFormat)).join('')}</select>`)}
    ${field(t('setPhoneCode'), `<input id="s-phoneCode" inputmode="tel" maxlength="5" value="${esc(s.phoneCode)}">`)}`, { group: 'set', sub: '' })}
    ${fold('savings', t('secSavings'), `
    ${field(t('setContribution'), `<input id="s-contributionAmount" inputmode="decimal" value="${F.inputMoney(s.contributionAmount, dec)}">`)}
    ${field(t('setFrequency'), `<select id="s-frequency">${opt('weekly', t('weekly'), s.frequency)}${opt('monthly', t('monthly'), s.frequency)}</select>`)}
    ${field(t('setDueDay'), `<select id="s-dueDay">${dueDayOptions(s.frequency, s.dueDay)}</select>`, t('dueDayHint'))}
    ${field(t('setDuesStart'), `<input id="s-duesStart" type="date" value="${esc(s.duesStart || duesStartDefault(s))}">`, t('duesStartHint'))}
    ${field(t('setShareCapital'), `<span class="chk"><input type="checkbox" id="s-shareCapital"${s.shareCapital ? ' checked' : ''}> ${t('shareCapitalHint')}</span>`)}`, { group: 'set', sub: '' })}
    ${fold('loans', t('secLoans'), `
    ${field(t('setInterest'), `<input id="s-interestRate" inputmode="decimal" value="${F.percentInput(s.interestBp)}">`, t('interestHint'))}
    ${field(t('setRatePeriod'), `<select id="s-ratePeriod">${opt('month', t('perMonth'), s.ratePeriod)}${opt('year', t('perYear'), s.ratePeriod)}</select>`)}
    ${field(t('setTermUnit'), `<select id="s-termUnit">${opt('months', t('months'), s.termUnit)}${opt('weeks', t('weeks'), s.termUnit)}</select>`)}
    ${field(t('setMultiple'), `<input id="s-loanMultiple" inputmode="decimal" value="${esc(F.showRate(s.loanMultiple))}">`, t('multipleHint'))}`, { group: 'set', sub: '' })}
    ${fold('other', t('secOther'), `
    ${field(t('setExpenseLimit'), `<input id="s-expenseLimit" inputmode="decimal" value="${F.inputMoney(s.expenseLimit, dec)}">`, t('expenseLimitHint'))}
    ${field(t('setYearStart'), `<select id="s-yearStartMonth">${Array.from({ length: 12 }, (_, i) => opt(i + 1, F.monthName(i + 1), s.yearStartMonth)).join('')}</select>`)}`, { group: 'set' })}
    ${isNew ? '' : fold('cats', t('secCategories'), `<p class="muted">${t('categoriesIntro')}</p><ul id="catlist" class="list"></ul>
      <div class="toolbar"><input id="cat-new" maxlength="40" placeholder="${t('newCategory')}">
      <select id="cat-dir" style="width:auto">${opt('out', t('moneyOut'), 'out')}${opt('in', t('moneyIn'), '')}</select></div>
      <button class="btn block" id="cat-add">${t('addCategory')}</button>`, { group: 'set' })}
    <div class="btnrow"><button class="btn primary big" id="save">${isNew ? t('createSociety') : t('save')}</button>
    ${isNew ? '' : `<a class="btn" href="#/more">${t('cancel')}</a>`}</div>
    ${isNew ? `<button class="btn block" id="set-back">${t('back')}</button>` : ''}</section>`);

  // Closed headings show what is chosen inside.
  const val = id => $('#s-' + id).value, chosen = id => $('#s-' + id).selectedOptions[0]?.textContent || '';
  const sums = () => {
    $('#sum-money').textContent = `${chosen('country')} · ${val('currency')} (${val('currencySymbol')})`;
    $('#sum-savings').textContent = `${val('currencySymbol')} ${val('contributionAmount')} · ${chosen('frequency')}`;
    $('#sum-loans').textContent = `${val('interestRate')}% · ${chosen('ratePeriod')}`;
  };
  if (isNew) $('#set-back').onclick = pickSociety;
  if (!locked) {
    $('#s-country').onchange = e => {
      const c = COUNTRIES.find(x => x[0] === e.target.value); if (!c) return;
      $('#s-currency').value = c[1]; $('#s-currencySymbol').value = c[5] || F.currencyInfo(c[1]).symbol;
      $('#s-decimals').value = F.currencyInfo(c[1]).decimals;
      $('#s-timeZone').value = c[2]; $('#s-dateFormat').value = c[4]; $('#s-phoneCode').value = c[3];
    };
    $('#s-currency').onchange = e => {
      const ci = F.currencyInfo(e.target.value);
      $('#s-currencySymbol').value = ci.symbol; $('#s-decimals').value = ci.decimals;
    };
  }
  $('#s-frequency').onchange = e => { $('#s-dueDay').innerHTML = dueDayOptions(e.target.value, 1); };
  if (!isNew) {
    S.editCats = [...(s.cats || [])];
    const drawCats = () => {
      $('#catlist').innerHTML = ['in', 'out'].map(dir => cats(dir, S.editCats).map(c =>
        `<li class="item">${esc(c.label)} <small class="muted">· ${t(dir === 'in' ? 'moneyIn' : 'moneyOut')}${c.custom ? '' : ' · ' + t('builtIn')}</small></li>`).join('')).join('');
    };
    drawCats();
    $('#cat-add').onclick = () => {
      const label = $('#cat-new').value.trim();
      if (!label) return;
      if (S.editCats.length >= 40) return toast(t('tooManyCats'));
      S.editCats.push({ id: 'c' + Date.now().toString(36), label: label.slice(0, 40), dir: $('#cat-dir').value });
      $('#cat-new').value = ''; drawCats(); toast(t('catAddedSave'));
    };
  }
  sums(); $$('#view .fold').forEach(d => d.addEventListener('change', sums));
  $('#save').onclick = () => isNew ? createSociety() : saveSettings();
}

function readSettings() {
  const g = id => ($('#s-' + id)?.value ?? '').trim();
  const errs = [], d = {};
  let shown = false;
  const bad = (id, msg) => { errs.push(msg); if (!shown) { shown = true; showField('s-' + id); } };
  d.name = g('name'); if (!d.name) errs.push(t('errSocietyName'));
  d.country = g('country'); d.currency = g('currency');
  d.currencySymbol = g('currencySymbol') || d.currency;
  d.decimals = parseInt(g('decimals'), 10);
  d.timeZone = g('timeZone'); d.dateFormat = g('dateFormat');
  d.phoneCode = g('phoneCode').replace(/[^\d+]/g, '');
  if (!d.phoneCode.startsWith('+')) d.phoneCode = '+' + d.phoneCode;
  if (!/^\+\d{1,4}$/.test(d.phoneCode)) bad('phoneCode', t('errPhoneCode'));
  d.contributionAmount = F.parseMoney(g('contributionAmount') || '0', d.decimals);
  if (Number.isNaN(d.contributionAmount)) bad('contributionAmount', t('errAmount', { field: t('setContribution') }));
  d.frequency = g('frequency'); d.dueDay = parseInt(g('dueDay'), 10);
  d.shareCapital = $('#s-shareCapital').checked;
  d.duesStart = g('duesStart');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.duesStart)) bad('duesStart', t('errDuesStart'));
  d.interestBp = F.parsePercent(g('interestRate') || '0');
  if (Number.isNaN(d.interestBp)) bad('interestRate', t('errRate'));
  d.ratePeriod = g('ratePeriod'); d.termUnit = g('termUnit');
  d.loanMultiple = F.parseRate(g('loanMultiple'));
  if (!(d.loanMultiple > 0 && d.loanMultiple <= 100)) bad('loanMultiple', t('errMultiple'));
  d.expenseLimit = F.parseMoney(g('expenseLimit') || '0', d.decimals);
  if (Number.isNaN(d.expenseLimit)) bad('expenseLimit', t('errAmount', { field: t('setExpenseLimit') }));
  d.yearStartMonth = parseInt(g('yearStartMonth'), 10);
  if ($('#catlist')) d.cats = S.editCats || [];
  return { d, errs };
}

function showSetup() { S.nav++; $('#nav').hidden = true; S.route = 'setup'; settingsForm(true); }

async function createSociety() {
  const { d, errs } = readSettings();
  const adminName = $('#s-adminName').value.trim();
  if (!adminName) errs.push(t('enterName'));
  if (showErrs(errs)) return;
  if (!navigator.onLine) return toast(t('needsNet'));
  const btn = $('#save'); btn.disabled = true;
  d.currentYear = F.yearLabelFor(F.today(d.timeZone), d.yearStartMonth);
  const sid = newCode();
  try {
    const at = (...path) => doc(db, 'societies', sid, ...path);
    const b = startBatch(sid, d.name);
    const log = doc(collection(db, 'societies', sid, 'log'));
    b.set(log, { action: 'setup', detail: d.name, by: S.email, at: serverTimestamp() });
    b.set(at('society', 'settings'), { ...d, firstAdminEmail: S.email, adminEmails: [S.email], currencyLocked: false, version: 1, createdAt: serverTimestamp(), logId: log.id });
    b.set(at('access', S.email), { email: S.email, name: adminName, role: 'admin', memberId: null, active: true, logId: log.id, updatedAt: serverTimestamp() });
    b.set(at('summary', 'counters'), { memberSeq: 0, active: 0 });
    b.set(at('summary', 'memberIndex'), { m: {} });
    await b.commit();
    openSociety(sid);
  } catch (e) {
    btn.disabled = false;
    toast(startError(e));
  }
}
// The first writes of a new society: its name and plan, and this person's own list.
function startBatch(sid, name) {
  const b = writeBatch(db);
  b.set(doc(db, 'societies', sid), { name, plan: 'free', createdAt: serverTimestamp() });
  b.set(doc(db, 'people', S.email), { created: arrayUnion(sid) }, { merge: true });
  b.set(placeOf(S.email, sid), { name, active: true });
  return b;
}
const startError = e => String(e.code || '').includes('permission-denied') ? t('startRefused') : t('notSaved', { reason: friendlyError(e) });

function settingsScreen() { if (!isAdmin()) return go('home'); settingsForm(false); }

function saveSettings() {
  const { d, errs } = readSettings();
  if (showErrs(errs)) return;
  if (S.settings.currencyLocked) ['country', 'currency', 'currencySymbol', 'decimals'].forEach(k => delete d[k]);
  const b = writeBatch(db);
  const logId = addLog(b, 'settingsChanged');
  b.update(D('society', 'settings'), { ...d, version: (S.settings.version || 1) + 1, logId, updatedAt: serverTimestamp() });
  if (d.name !== S.settings.name) b.update(doc(db, 'societies', S.sid), { name: d.name });
  commit(b, t('saved'), { label: t('navSettings'), check: { path: 'society/settings', field: 'logId', value: logId },
    conflict: { kind: 'settings', path: 'society/settings', data: d, baseVersion: S.settings.version || 1 } });
  go('more');
}

// ---------- home ----------
function home() {
  if (role() === 'member') {
    if (S.access.memberId) return memberView(S.access.memberId);
    return view(`<section class="card"><p>${t('notLinkedYet')}</p></section>`);
  }
  const count = S.index ? indexRows().filter(r => r.status === 'active').length : null;
  const tt = S.money ? (S.money.t || {}) : null;
  const m = v => tt ? F.money(v || 0) : '…';
  const main = [['tileSavings', m(tt && tt.savings), '#/savings'], ['tileLoans', m(tt && tt.loansOut), '#/loans'],
    ['tileCash', m(tt && tt.cash), '#/savings', tt ? t('bankLine', { amount: F.money(tt.bank || 0) }) : ''],
    ['tileOverdue', S.loanIndex && S.money ? String(activeLoans().filter(r => r.st.overdue).length) : '…', '#/loans']];
  const extra = [['tileMembers', count == null ? '…' : String(count), '#/members'],
    ['tileRepaymentsMonth', m(tt && S.money.rm && S.money.rm[F.today().slice(0, 7)]), '#/loans']];
  const tile = ([k, v, href, sub]) => `<a class="tile" href="${href}"><span class="num${String(v).length > 12 ? ' xs' : String(v).length > 8 ? ' sm' : ''}">${v}</span><span class="lbl">${t(k)}</span>${sub ? `<small>${sub}</small>` : ''}</a>`;
  view(`<section class="tiles">${main.map(tile).join('')}</section>
    ${fold('figures', t('moreFigures'), `<div class="tiles">${extra.map(tile).join('')}</div>`)}
    ${links([['reminders', 'navReminders'], ['cashbook', 'navCashbook'], ['reports', 'navReports']])}`);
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
  const n0 = S.nav;
  if (!id) return go('members');
  const own = S.access.memberId === id;
  if (!(canReadAll() || own)) return go('home');
  view(loadingHtml());
  let m, c = null;
  try { m = await getDoc(D('members', id)); } catch (e) { return leftScreen(n0) ? undefined : view(errBox(e)); }
  if (leftScreen(n0)) return;
  if (!m.exists()) return view(`<p class="pad">${t('memberNotFound')}</p>`);
  if (isStaff() || own) {
    try { const cs = await getDoc(D('memberContacts', id)); if (cs.exists()) c = cs.data(); } catch (e) { /* not on phone */ }
  }
  if (leftScreen(n0)) return;
  const d = m.data();
  const rows = [[t('joinDate'), F.fmtYMD(d.joinDate)],
    [t('regularAmount'), d.regularAmount == null ? t('usesDefault', { amount: F.money(S.settings.contributionAmount) }) : F.money(d.regularAmount)]];
  if (c) rows.push([t('email'), c.email || '—'], [t('phone'), c.phone || '—'], [t('nokName'), c.nokName || '—'], [t('nokPhone'), c.nokPhone || '—']);
  view(`<section class="card"><div class="row-between"><div><h1 class="tight">${esc(d.name)}</h1><span class="muted">${F.memberNo(id)} · ${t(d.status)}</span></div>
    ${canRecord() ? `<a class="btn small" href="#/member-edit/${id}">${t('edit')}</a>` : ''}</div>
    ${fold('details', t('memberDetails'), `<dl class="dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`, { cls: 'inner' })}</section>
    <section class="card" id="pbcard"><div class="row-between"><h2>${t('passbook')}</h2>
      <button class="btn small" id="pbprint">${t('print')}</button></div><div id="passbook">${loadingHtml()}</div></section>`);
  $('#pbprint').onclick = () => window.print();
  $('#view').insertAdjacentHTML('beforeend', `<section class="card"><h2>${t('navLoans')}</h2><div id="mloans">${loadingHtml()}</div></section>`);
  loadPassbook(id);
  loadMemberLoans(id, $('#mloans'));
}

async function memberForm(id) {
  const n0 = S.nav;
  if (!canRecord()) return go('home');
  let d = { name: '', status: 'active', joinDate: F.today(), regularAmount: null, version: 0 };
  let c = { email: '', phone: '', nokName: '', nokPhone: '' };
  if (id) {
    view(loadingHtml());
    try {
      const m = await getDoc(D('members', id));
      if (!m.exists()) return view(`<p class="pad">${t('memberNotFound')}</p>`);
      d = m.data();
      const cs = await getDoc(D('memberContacts', id));
      if (cs.exists()) c = { ...c, ...cs.data() };
    } catch (e) { return leftScreen(n0) ? undefined : view(errBox(e)); }
  }
  if (leftScreen(n0)) return;
  const dec = S.settings.decimals, defAmt = F.money(S.settings.contributionAmount);
  view(`<section class="card"><h1>${id ? t('editMember') : t('addMember')}</h1>
    ${!id && !navigator.onLine ? `<p class="warn">${t('addNeedsNet')}</p>` : ''}<div id="errs"></div>
    ${field(t('name'), `<input id="m-name" maxlength="100" autocomplete="off" value="${esc(d.name)}">`)}
    ${field(t('googleEmail'), `<input id="m-email" type="email" inputmode="email" autocomplete="off" value="${esc(c.email)}">`, t('googleEmailHint'))}
    ${field(t('phone'), `<input id="m-phone" type="tel" value="${esc(c.phone)}">`, t('phoneHint', { code: esc(S.settings.phoneCode) }))}
    ${id ? field(t('status'), `<select id="m-status">${opt('active', t('active'), d.status)}${opt('inactive', t('inactive'), d.status)}</select>`) : ''}
    ${fold('details', t('moreDetails'), `
    ${field(t('nokName'), `<input id="m-nokName" maxlength="100" value="${esc(c.nokName)}">`)}
    ${field(t('nokPhone'), `<input id="m-nokPhone" type="tel" value="${esc(c.nokPhone)}">`)}
    ${field(t('joinDate'), `<input id="m-joinDate" type="date" value="${esc(d.joinDate)}">`)}
    ${field(t('regularAmount'), `<input id="m-regular" inputmode="decimal" placeholder="${F.inputMoney(S.settings.contributionAmount, dec)}" value="${d.regularAmount == null ? '' : F.inputMoney(d.regularAmount, dec)}">`, t('regularHint', { amount: esc(defAmt) }))}`, { cls: 'inner', sub: `${t('nokName')}, ${t('joinDate')}, ${t('regularAmount')}` })}
    ${id ? '' : `<label class="chk"><input type="checkbox" id="m-consent"> ${t('consentLine')}</label>`}
    ${!id && isAdmin() ? `<label class="chk"><input type="checkbox" id="m-signin" checked> ${t('allowSignIn')}</label>` : ''}
    <div class="btnrow"><button class="btn primary big" id="save">${t('save')}</button>
    <a class="btn" href="${id ? '#/member/' + id : '#/members'}">${t('cancel')}</a></div></section>`);
  $('#save').onclick = () => saveMember(id, d, c);
}

// Active members are counted, because the free plan can have a limit.
function countStatus(w, id, status) { w.update(D('summary', 'counters'), { active: increment(status === 'active' ? 1 : -1), last: id }); }
function overFreeLimit(extra) {
  if (S.config.premiumOn !== true || S.plan === 'premium') return false;
  return indexRows().filter(r => r.status === 'active').length + extra > (S.config.freeLimit ?? 20);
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
  const nokPhone = F.phone(g('nokPhone'), code); if (nokPhone === null) { errs.push(t('errPhone', { field: t('nokPhone') })); showField('m-nokPhone'); }
  const joinDate = g('joinDate'); if (!/^\d{4}-\d{2}-\d{2}$/.test(joinDate)) { errs.push(t('errJoinDate')); showField('m-joinDate'); }
  const rs = g('regular');
  const regularAmount = rs === '' ? null : F.parseMoney(rs, S.settings.decimals);
  if (Number.isNaN(regularAmount)) { errs.push(t('errAmount', { field: t('regularAmount') })); showField('m-regular'); }
  if (!id && !$('#m-consent').checked) errs.push(t('errConsent'));
  if ((!id || (d.status !== 'active' && $('#m-status').value === 'active')) && overFreeLimit(1)) errs.push(t('errFreeLimit', { n: S.config.freeLimit ?? 20 }));
  if (showErrs(errs)) return;
  const contact = { email, phone, nokName, nokPhone, consent: id ? (c.consent ?? true) : true, updatedAt: serverTimestamp() };

  if (id) { // edit: works offline
    const status = $('#m-status').value;
    const b = writeBatch(db);
    const logId = addLog(b, 'memberChanged', `${F.memberNo(id)} ${name}`);
    b.update(D('members', id), { name, status, joinDate, regularAmount, version: (d.version || 1) + 1, updatedAt: serverTimestamp(), updatedBy: S.email, logId });
    b.set(D('memberContacts', id), contact);
    if (status !== d.status) countStatus(b, id, status);
    b.update(D('summary', 'memberIndex'), { ['m.' + id]: idxValue(name, status, regularAmount, joinDate) });
    const { updatedAt, ...contactData } = contact;
    commit(b, t('saved'), { label: `${t('editMember')}: ${name}`, check: { path: 'members/' + id, field: 'logId', value: logId },
      conflict: { kind: 'member', path: 'members/' + id, data: { name, status, joinDate, regularAmount }, contact: contactData, baseVersion: d.version || 1 } });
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
      const cref = D('summary', 'counters');
      const cs = await tx.get(cref);
      const aref = allowSignIn ? D('access', email) : null;
      const acc = aref ? await tx.get(aref) : null;
      const no = (cs.data()?.memberSeq || 0) + 1, mid = 'M' + no;
      const logId = addLog(tx, 'memberAdded', `${F.memberNo(mid)} ${name}`);
      tx.set(D('members', mid), { no, name, status: 'active', joinDate, regularAmount, version: 1, createdAt: serverTimestamp(), createdBy: S.email, updatedAt: serverTimestamp(), logId });
      tx.set(D('memberContacts', mid), contact);
      tx.update(cref, { memberSeq: no, active: increment(1) });
      tx.update(D('summary', 'memberIndex'), { ['m.' + mid]: idxValue(name, 'active', regularAmount, joinDate) });
      if (aref) {
        if (!acc.exists()) tx.set(placeOf(email, S.sid), { name: S.settings.name, active: true });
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
  const admin = isAdmin(), failedN = failedList().length;
  const people = admin ? [['users', 'navUsers'], ['requests', 'navRequests'], ['invite', 'navInvite'], ['import', 'navImport']] : [];
  const money = [...(canReadAll() ? [['cashbook', 'navCashbook'], ['reports', 'navReports']] : []), ['reminders', 'navReminders'],
    ...(isApprover() ? [['approvals', 'navApprovals']] : []), ...(admin ? [['yearend', 'navYearEnd']] : [])];
  const society = [...(admin ? [['settings', 'navSettings']] : []), ['notes', 'navNotes'],
    ...(admin ? [['backup', 'navBackup'], ['checktotals', 'navCheckTotals'], ['conflicts', 'navConflicts']] : []), ...(canSeeLog() ? [['log', 'navLog']] : [])];
  const group = (k, title, items) => items.length ? fold(k, title, links(items), { group: 'more', cls: 'flush' }) : '';
  const one = { group: 'more' };
  view(`<section class="card"><div class="row-between"><div><strong>${esc(S.settings.name)}</strong><br><span class="muted">${t('yourRole', { role: t('role_' + role()) })}</span></div>
    <button class="btn small" id="switch">${t('switchSociety')}</button></div></section>
    ${failedN ? `<ul class="list"><li><a href="#/notsaved"><span>${t('navNotSaved')} (${failedN})</span></a></li></ul>` : ''}
    ${role() === 'member' ? links([['reminders', 'navReminders'], ['notes', 'navNotes']])
    : group('people', t('grpPeople'), people) + group('money', t('grpMoney'), money) + group('society', t('secSociety'), society)}
    ${fold('lang', '🌐 ' + t('langHelp'), `${langHtml()}${linksHtml()}<p class="muted small">${t('recordsOnly')}</p><p class="muted small">${t('aboutLine', { v: APP_VERSION })}</p>`, one)}
    ${fold('acct', t('myAccount'), `<p class="muted">${t('signedInAs', { email: esc(S.email) })}</p>
    ${S.config.premiumOn === true && S.plan ? `<p class="muted">${t('planLine', { plan: t('plan_' + S.plan) })}</p>` : ''}
    ${signOutBtn()}<a class="btn block" href="#/${admin ? 'deletesociety' : 'leave'}">${t(admin ? 'navDeleteSociety' : 'navLeave')}</a>`, one)}`);
  wireSignOut();
  $('#switch').onclick = () => { localStorage.removeItem(lastKey()); history.replaceState(null, '', location.pathname); pickSociety(); };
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
  const n0 = S.nav;
  const cons = [orderBy('name'), ...(usersCursor ? [startAfter(usersCursor)] : []), limit(50)];
  let s;
  try { s = await getDocs(query(C('access'), ...cons)); } catch (e) { return toast(friendlyError(e)); }
  const el = $('#ulist'); if (!el || leftScreen(n0)) return;
  el.insertAdjacentHTML('beforeend', s.docs.map(x => {
    const d = x.data();
    return `<li><a href="#/user-edit/${encodeURIComponent(x.id)}"><span>${esc(d.name)}</span>
      <small>${esc(x.id)} · ${t('role_' + d.role)}${d.active ? '' : ' · ' + t('noAccess')}</small></a></li>`;
  }).join(''));
  if (s.docs.length) usersCursor = s.docs[s.docs.length - 1];
  $('#umore').hidden = s.docs.length < 50;
}

async function userEdit(emailArg) {
  const n0 = S.nav;
  if (!isAdmin()) return go('home');
  let d = { email: '', name: '', role: 'viewer', memberId: null, active: true }, existing = false;
  if (emailArg) {
    view(loadingHtml());
    try { const s = await getDoc(D('access', emailArg)); if (s.exists()) { d = { ...d, ...s.data(), email: emailArg }; existing = true; } }
    catch (e) { return leftScreen(n0) ? undefined : view(errBox(e)); }
  } else if (S.pendingReq) { d.email = S.pendingReq.email; d.name = S.pendingReq.name; }
  if (leftScreen(n0)) return;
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
      const s = await getDoc(D('access', email));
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
  b.set(D('access', email), { email, name, role: newRole, memberId, active, logId, updatedAt: serverTimestamp() });
  b.set(placeOf(email, S.sid), { name: S.settings.name, active });
  if (admins.join() !== before.join()) {
    b.update(D('society', 'settings'), { adminEmails: admins, version: (S.settings.version || 1) + 1, logId, updatedAt: serverTimestamp() });
  }
  if (S.pendingReq && S.pendingReq.email === email) b.update(D('requests', email), { handled: true });
  S.pendingReq = null;
  commit(b, t('saved'));
  go('users');
}

async function requests() {
  const n0 = S.nav;
  if (!isAdmin()) return go('home');
  view(loadingHtml());
  let snap;
  try { snap = await getDocs(query(C('requests'), where('handled', '==', false), limit(50))); }
  catch (e) { return leftScreen(n0) ? undefined : view(errBox(e)); }
  if (leftScreen(n0)) return;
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
      w.update(D('requests', r.email), { handled: true });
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
  const n0 = S.nav;
  const cons = [orderBy('at', 'desc'), ...(logCursor ? [startAfter(logCursor)] : []), limit(30)];
  let s;
  try { s = await getDocs(query(C('log'), ...cons)); } catch (e) { return toast(friendlyError(e)); }
  const el = $('#loglist'); if (!el || leftScreen(n0)) return;
  if (!s.docs.length && !logCursor) el.innerHTML = `<li class="empty">${t('noLog')}</li>`;
  el.insertAdjacentHTML('beforeend', s.docs.map(x => {
    const d = x.data({ serverTimestamps: 'estimate' });
    return `<li class="item"><div><strong>${esc(t('act_' + d.action))}</strong> ${esc(d.detail || '')}<br>
      <small>${esc(d.by)} · ${d.at ? F.fmtDateTime(d.at.toDate()) : ''}</small></div></li>`;
  }).join(''));
  if (s.docs.length) logCursor = s.docs[s.docs.length - 1];
  $('#lmore').hidden = s.docs.length < 30;
}

// =====================================================================
// PHASE 2: savings, receipts, approvals, passbook, owing list, import
// =====================================================================
const PAY_CATS = ['entranceFee', 'fine', 'levy', 'other'];

// ---------- receipt numbers: TB-<device code>-<number>, safe offline ----------
function deviceCode() {
  let c = localStorage.getItem('tb.dev');
  if (!/^[A-Z0-9]{4}$/.test(c || '')) {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const r = crypto.getRandomValues(new Uint8Array(4));
    c = Array.from(r, x => A[x % A.length]).join('');
    localStorage.setItem('tb.dev', c);
    localStorage.setItem('tb.seq', '0');
  }
  return c;
}
function nextReceipt() {
  const c = deviceCode();
  const n = (parseInt(localStorage.getItem('tb.seq') || '0', 10) || 0) + 1;
  localStorage.setItem('tb.seq', String(n));
  return `TB-${c}-${String(n).padStart(5, '0')}`;
}

function baseEntry(type, f) {
  return {
    receiptNo: nextReceipt(), type, category: f.category || null, origType: f.origType || null,
    memberId: f.memberId || null, memberName: f.memberName || null, amount: f.amount,
    account: f.account || 'none', bankRef: f.bankRef || '', date: f.date, year: S.settings.currentYear,
    note: f.note || '', status: f.status, reverses: f.reverses || null, loanId: f.loanId || null, interest: f.interest ?? null,
    createdBy: S.email, createdByName: (S.access && S.access.name) || S.email, createdAt: serverTimestamp()
  };
}

// What an entry does to the totals (t) and to the member's balances (m).
function moneyDelta(e, sign) {
  const a = e.amount * sign, tt = {}, m = {};
  switch (e.type) {
    case 'contribution':
    case 'opening':
      if (e.category === 'shares') { tt.shares = a; m.sh = a; }
      else { tt.savings = a; m.s = a; if (e.type === 'contribution') m.c = a; }
      break;
    case 'payment': tt.fees = a; m.f = a; break;
    case 'withdrawal': tt.savings = -a; m.s = -a; tt.withdrawals = a; break;
    case 'disbursement': tt.loansOut = a; tt.interest = (e.interest || 0) * sign; m.lo = a; break;
    case 'repayment': tt.loansOut = -a; tt.repaid = a; m.lo = -a; break;
    case 'writeoff': tt.loansOut = -a; tt.writtenOff = a; m.lo = -a; break;
    case 'income': tt.income = a; break;
    case 'expense': tt.expense = a; break;
    case 'dividend': tt.savings = a; m.s = a; tt.dividends = a; break;
    default: break; // openingCash: cash/bank only
  }
  if (e.type === 'transfer') { tt[e.account] = -a; tt[e.account === 'cash' ? 'bank' : 'cash'] = a; }
  else if (e.account === 'cash' || e.account === 'bank') {
    tt[e.account] = ['withdrawal', 'expense'].includes(e.type) ? -a : e.type === 'disbursement' ? -(e.amount - (e.interest || 0)) * sign : a;
  }
  return { tt, m };
}
function addMoney(acc, e, sign) { // add an entry's effect into a plain {t,b} object
  const { tt, m } = moneyDelta(e, sign);
  if (e.type === 'repayment') { acc.rm = acc.rm || {}; const k = e.date.slice(0, 7); acc.rm[k] = (acc.rm[k] || 0) + e.amount * sign; }
  for (const k in tt) acc.t[k] = (acc.t[k] || 0) + tt[k];
  if (e.memberId && Object.keys(m).length) {
    const b = acc.b[e.memberId] = acc.b[e.memberId] || {};
    for (const k in m) b[k] = (b[k] || 0) + m[k];
  }
}
function writeMoney(w, acc, lastEntry, lastPaid) {
  const data = { lastEntry, t: {} };
  // An empty b must never be sent: Firestore would clear every member's balance.
  if (Object.keys(acc.b).length || lastPaid) data.b = {};
  for (const k in acc.t) data.t[k] = increment(acc.t[k]);
  for (const id in acc.b) {
    data.b[id] = {};
    for (const k in acc.b[id]) data.b[id][k] = increment(acc.b[id][k]);
  }
  if (lastPaid) (data.b[lastPaid.id] = data.b[lastPaid.id] || {}).l = lastPaid.value;
  if (acc.rm) { data.rm = {}; for (const k in acc.rm) data.rm[k] = increment(acc.rm[k]); }
  w.set(D('summary', 'money'), data, { merge: true });
}
function applyMoney(w, e, sign, lastEntry) {
  const acc = { t: {}, b: {} };
  addMoney(acc, e, sign);
  const lastPaid = e.type === 'contribution' && sign > 0 && e.memberId ? { id: e.memberId, value: `${e.date}|${e.amount}` } : null;
  writeMoney(w, acc, lastEntry || e.receiptNo, lastPaid);
}
function lockCurrency(w) {
  if (!S.settings.currencyLocked) w.update(D('society', 'settings'), { currencyLocked: true });
}

const typeLabel = e => e.type === 'contribution' ? t(e.category === 'shares' ? 'type_shares' : 'type_contribution')
  : e.type === 'payment' ? t('cat_' + e.category)
  : e.type === 'opening' ? t(e.category === 'shares' ? 'type_openingShares' : 'type_opening')
  : ['income', 'expense'].includes(e.type) ? catLabel(e.category)
  : e.type === 'transfer' ? t(e.account === 'cash' ? 'transferToBank' : 'transferToCash')
  : t('type_' + e.type);
const signOf = e => ['withdrawal', 'reversal', 'disbursement', 'writeoff', 'expense'].includes(e.type) ? -1 : 1;
const statusTag = e => e.status === 'pending' ? `<span class="tag pend">${t('st_pending')}</span>`
  : e.status === 'rejected' ? `<span class="tag rej">${t('st_rejected')}</span>`
  : e.reversedBy ? `<span class="tag rej">${t('st_reversed')}</span>` : '';

// ---------- segmented buttons (Cash / Bank etc.) ----------
const seg = (name, options, sel) => `<div class="seg">${options.map(([v, l]) =>
  `<label><input type="radio" name="${name}" value="${v}"${v === sel ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
const segVal = name => document.querySelector(`input[name="${name}"]:checked`)?.value;

// ---------- savings page ----------
let entriesCursor = null;
function savings() {
  if (!canReadAll()) return go('home');
  view(`<section class="tiles" id="totals"></section>${fold('figures', t('moreFigures'), '<div class="tiles" id="totals2"></div>')}
    ${canRecord() ? `<div class="stack"><a class="btn primary big block" href="#/contribution">${t('recordContribution')}</a>
      ${menu('other', t('otherEntry'), links([['payment', 'recordPayment'], ['withdrawal', 'recordWithdrawal']]))}</div>` : ''}
    <ul class="list"><li><a href="#/owing"><span>${t('owingList')}</span><small id="owingSum">…</small></a></li>
      <li><a href="#/approvals"><span>${t('pendingList')}</span><small id="pendSum">…</small></a></li></ul>
    <h2>${t('recentEntries')}</h2><ul id="elist" class="list"></ul>
    <button id="emore" class="btn block" hidden>${t('loadMore')}</button>`);
  savingsTotals();
  entriesCursor = null;
  $('#emore').onclick = loadEntries;
  loadEntries();
  getDocs(query(C('entries'), where('status', '==', 'pending'), limit(50)))
    .then(s => { const el = $('#pendSum'); if (el) el.textContent = t('pendingCount', { n: s.size }); })
    .catch(() => { const el = $('#pendSum'); if (el) el.textContent = ''; });
}
function savingsTotals() {
  const el = $('#totals'); if (!el) return;
  const tt = (S.money && S.money.t) || {};
  const draw = tiles => tiles.map(([k, v]) => `<div class="tile"><span class="num sm">${S.money ? F.money(v || 0) : '…'}</span><span class="lbl">${t(k)}</span></div>`).join('');
  el.innerHTML = draw([['tileSavings', tt.savings], ['tileCashOnly', tt.cash]]);
  $('#totals2').innerHTML = draw([['tileBank', tt.bank], ['tileFees', tt.fees], ...(S.settings.shareCapital ? [['tileShares', tt.shares]] : [])]);
  const rows = owingRows(), total = rows.reduce((a, r) => a + r.owe, 0);
  const os = $('#owingSum'); if (os) os.textContent = rows.length ? t('owingSummary', { n: rows.length, amount: F.money(total) }) : t('nobodyOwes');
}
async function loadEntries() {
  const n0 = S.nav;
  const cons = [orderBy('createdAt', 'desc'), ...(entriesCursor ? [startAfter(entriesCursor)] : []), limit(20)];
  let s;
  try { s = await getDocs(query(C('entries'), ...cons)); } catch (e) { return toast(friendlyError(e)); }
  const el = $('#elist'); if (!el || leftScreen(n0)) return;
  if (!s.docs.length && !entriesCursor) el.innerHTML = `<li class="empty">${t('noEntries')}</li>`;
  el.insertAdjacentHTML('beforeend', s.docs.map(d => entryRow(d.data({ serverTimestamps: 'estimate' }))).join(''));
  if (s.docs.length) entriesCursor = s.docs[s.docs.length - 1];
  $('#emore').hidden = s.docs.length < 20;
}
function entryRow(e, extra = '', showName = true) {
  return `<li><a href="#/receipt/${esc(e.receiptNo)}" class="erow"><span class="grow"><span>${esc(typeLabel(e))}${showName && e.memberName ? ' · ' + esc(e.memberName) : ''}</span>
    <small>${F.fmtYMD(e.date)} · ${esc(e.receiptNo)} ${statusTag(e)}</small>${extra}</span>
    <b class="amt ${signOf(e) < 0 ? 'out' : ''}">${signOf(e) < 0 ? '−' : ''}${F.money(e.amount)}</b></a></li>`;
}

// ---------- choose a member, then record ----------
function picker(kind) {
  if (!canRecord()) return go('home');
  view(`<h1>${t('pickTitle_' + kind)}</h1>
    <input id="q" type="search" placeholder="${t('searchMembers')}" autocomplete="off">
    <ul id="list" class="list mt"></ul>`);
  const draw = () => {
    const q = $('#q').value.toLowerCase().trim();
    const borrowers = new Set(activeLoans().map(l => l.memberId));
    const busy = new Set(loanRows().filter(l => OPEN.includes(l.status)).map(l => l.memberId));
    const rows = indexRows().filter(r => r.status === 'active' && (!q || r.name.toLowerCase().includes(q) || F.memberNo(r.id).toLowerCase().includes(q)))
      .filter(r => kind !== 'repayment' || borrowers.has(r.id)).slice(0, 80);
    $('#list').innerHTML = rows.length ? rows.map(r => `<li><a href="#/${kind}/${r.id}"><span>${esc(r.name)}</span><small>${F.memberNo(r.id)}${kind === 'apply' && busy.has(r.id) ? ' · ' + t('hasOpenLoan') : ''}</small></a></li>`).join('')
      : `<li class="empty">${t('noMembers')}</li>`;
  };
  $('#q').oninput = draw;
  draw();
}

function moneyForm(kind, id) {
  if (!canRecord()) return go('home');
  if (!S.index) return view(loadingHtml());
  const r = indexRows().find(x => x.id === id);
  if (!r) return view(`<p class="pad">${t('memberNotFound')}</p>`);
  const st = S.settings, dec = st.decimals, bal = (S.money && S.money.b && S.money.b[id]) || {};
  const pre = kind === 'contribution' ? (r.regular ?? st.contributionAmount) : null;
  const acct = localStorage.getItem('tb.acct') === 'bank' ? 'bank' : 'cash';
  view(`<section class="card"><h1>${t('title_' + kind)}</h1>
    <p class="lead">${esc(r.name)} <span class="muted">${F.memberNo(id)}</span></p>
    <p class="muted">${t('savingsBalance')}: ${F.money(bal.s || 0)}</p><div id="errs"></div>
    ${kind === 'contribution' && st.shareCapital ? field(t('putInto'), seg('cat', [['savings', t('catSavings')], ['shares', t('catShares')]], 'savings')) : ''}
    ${kind === 'payment' ? field(t('paymentType'), `<select id="e-cat">${PAY_CATS.map(c => opt(c, t('cat_' + c), '')).join('')}</select>`) : ''}
    ${field(t('amountIn', { cur: esc(st.currency) }), `<input id="e-amount" inputmode="decimal" autocomplete="off" value="${pre ? F.inputMoney(pre, dec) : ''}">`)}
    ${field(kind === 'withdrawal' ? t('paidFrom') : t('paidInto'), seg('acct', [['cash', t('cash')], ['bank', t('bank')]], acct))}
    <div id="bankref"${acct === 'bank' ? '' : ' hidden'}>${field(t('bankRef'), `<input id="e-ref" maxlength="60" autocomplete="off">`)}</div>
    ${field(t('date'), `<input id="e-date" type="date" value="${F.today()}" max="${F.today()}">`)}
    ${field(kind === 'withdrawal' ? t('reason') : t('noteOptional'), `<input id="e-note" maxlength="120">`)}
    ${kind === 'withdrawal' ? `<p class="muted">${t('needsApprovalNote')}</p>` : ''}
    <div class="btnrow"><button class="btn primary big" id="save">${t('save')}</button><a class="btn" href="#/savings">${t('cancel')}</a></div></section>`);
  $$('input[name="acct"]').forEach(x => { x.onchange = () => { $('#bankref').hidden = segVal('acct') !== 'bank'; }; });
  $('#save').onclick = () => saveEntry(kind, r);
}

function saveEntry(kind, r) {
  const st = S.settings, errs = [];
  const amount = F.parseMoney($('#e-amount').value, st.decimals);
  if (!(amount > 0)) errs.push(t('errAmountPositive'));
  const account = segVal('acct');
  const bankRef = account === 'bank' ? $('#e-ref').value.trim() : '';
  const date = $('#e-date').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errs.push(t('errDate'));
  else if (date > F.today()) errs.push(t('errFutureDate'));
  const note = $('#e-note').value.trim();
  if (kind === 'withdrawal' && !note) errs.push(t('errReason'));
  if (showErrs(errs)) return;
  const bal = (S.money && S.money.b && S.money.b[r.id]) || {};
  if (kind === 'withdrawal' && amount > (bal.s || 0) && !confirm(t('warnOverSavings', { bal: F.money(bal.s || 0) }))) return;
  if (kind === 'contribution' && bal.l === `${date}|${amount}` && !confirm(t('warnDuplicate'))) return;
  localStorage.setItem('tb.acct', account);

  const category = kind === 'contribution' ? (segVal('cat') || 'savings') : kind === 'payment' ? $('#e-cat').value : 'savings';
  const e = baseEntry(kind, { category, memberId: r.id, memberName: r.name, amount, account, bankRef, date, note, status: kind === 'withdrawal' ? 'pending' : 'approved' });
  const b = writeBatch(db);
  lockCurrency(b);
  b.set(D('entries', e.receiptNo), e);
  if (e.status === 'approved') applyMoney(b, e, 1);
  addLog(b, 'entry_' + kind, `${e.receiptNo} ${r.name} ${F.money(amount)}`);
  commit(b, e.status === 'pending' ? t('sentForApproval') : t('saved'), entryJournal(e));
  S.lastReceipt = { ...e, createdAt: null };
  go('receipt/' + e.receiptNo);
}

// ---------- receipt ----------
function receiptText(e) {
  const st = S.settings, lines = [st.name, t('receipt') + ': ' + e.receiptNo, t('date') + ': ' + F.fmtYMD(e.date)];
  if (e.memberName) lines.push(t('memberLine', { name: e.memberName, id: F.memberNo(e.memberId) }));
  lines.push(typeLabel(e) + ': ' + (signOf(e) < 0 ? '-' : '') + F.money(e.amount) + ' (' + st.currency + ')');
  if (e.type === 'disbursement') lines.push(t('interestDeducted') + ': ' + F.money(e.interest || 0), t('amountReceived') + ': ' + F.money(e.amount - (e.interest || 0)));
  if (e.account === 'cash' || e.account === 'bank') lines.push((['withdrawal', 'disbursement'].includes(e.type) ? t('paidFrom') : t('paidInto')) + ': ' + t(e.account) + (e.bankRef ? ' (' + t('refShort') + ' ' + e.bankRef + ')' : ''));
  if (e.reverses) lines.push(t('correctsReceipt', { no: e.reverses }));
  if (e.note) lines.push(t('noteLabel') + ': ' + e.note);
  if (e.status !== 'approved') lines.push(t('statusLabel') + ': ' + t('st_' + e.status));
  if (e.reversedBy) lines.push(t('reversedByLine', { no: e.reversedBy }));
  lines.push(t('recordedBy') + ': ' + e.createdByName);
  return lines.join('\n');
}
async function shareText(text) {
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  copyText(text);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta);
    ta.select(); try { document.execCommand('copy'); } catch (x) { /* ignore */ } ta.remove();
  }
  toast(t('copied'));
}
async function receiptView(no) {
  const n0 = S.nav;
  if (!no) return go('savings');
  view(loadingHtml());
  let e = null;
  try { const s = await getDoc(D('entries', no)); if (s.exists()) e = s.data({ serverTimestamps: 'estimate' }); } catch (err) { /* offline */ }
  if (!e && S.lastReceipt && S.lastReceipt.receiptNo === no) e = S.lastReceipt;
  if (leftScreen(n0)) return;
  if (!e) return view(`<p class="pad">${t('receiptNotFound')}</p>`);
  const own = S.access.memberId && e.memberId === S.access.memberId;
  if (!canReadAll() && !own) return go('home');
  let wa = '';
  if (isStaff() && e.memberId) {
    try {
      const c = await getDoc(D('memberContacts', e.memberId));
      const ph = c.exists() ? c.data().phone : '';
      if (ph) wa = 'https://wa.me/' + ph.replace(/\D/g, '') + '?text=' + encodeURIComponent(receiptText(e));
    } catch (err) { /* offline */ }
  }
  if (leftScreen(n0)) return;
  delete FOLDS['receipt/options'];
  const canReverse = canRecord() && e.status === 'approved' && !e.reversedBy && !['reversal', 'writeoff', 'dividend'].includes(e.type) && e.year === S.settings.currentYear;
  view(`<section class="card"><h1>${t('receipt')}</h1><pre class="rtext">${esc(receiptText(e))}</pre>
    <div class="btnrow"><button class="btn primary" id="share">${t('share')}</button></div>
    ${wa ? `<a class="btn block" href="${wa}" target="_blank" rel="noopener">${t('whatsappMember')}</a>` : ''}
    ${canRecord() && e.type === 'contribution' ? `<a class="btn block" href="#/contribution">${t('recordAnother')}</a>` : ''}
    ${menu('options', t('moreOptions'), `<button class="btn block" id="copy">${t('copy')}</button>
    ${e.loanId ? `<a class="btn block" href="#/loan/${esc(e.loanId)}">${t('openLoan')}</a>` : ''}
    ${e.reverses ? `<a class="btn block" href="#/receipt/${esc(e.reverses)}">${t('openOriginal')}</a>` : ''}
    ${e.reversedBy ? `<a class="btn block" href="#/receipt/${esc(e.reversedBy)}">${t('openCorrection')}</a>` : ''}
    ${canReverse ? `<div id="revbox"><button class="btn block" id="rev">${t('reverseEntry')}</button></div>` : ''}`)}</section>`);
  const text = receiptText(e);
  $('#share').onclick = () => shareText(text);
  $('#copy').onclick = () => copyText(text);
  if (canReverse) $('#rev').onclick = () => {
    $('#revbox').innerHTML = `<div class="warn">${t('reverseExplain')}</div>
      ${field(t('reverseReason'), `<input id="rv-reason" maxlength="120">`)}
      <button class="btn primary block" id="rvgo">${t('reverseConfirm')}</button>`;
    $('#rvgo').onclick = () => {
      const reason = $('#rv-reason').value.trim();
      if (!reason) return toast(t('errReason'));
      const r = baseEntry('reversal', { category: e.category, origType: e.type, memberId: e.memberId, memberName: e.memberName, amount: e.amount,
        account: e.account, date: F.today(), note: reason, status: 'pending', reverses: e.receiptNo, loanId: e.loanId, interest: e.interest });
      const b = writeBatch(db);
      b.set(D('entries', r.receiptNo), r);
      addLog(b, 'entry_reversal', `${r.receiptNo} → ${e.receiptNo} ${F.money(e.amount)}`);
      commit(b, t('sentForApproval'));
      S.lastReceipt = { ...r, createdAt: null };
      go('receipt/' + r.receiptNo);
    };
  };
}

// ---------- approvals (Chairman or Admin) ----------
async function approvals() {
  const n0 = S.nav;
  if (!canReadAll()) return go('home');
  view(loadingHtml());
  let s;
  try { s = await getDocs(query(C('entries'), where('status', '==', 'pending'), limit(50))); }
  catch (e) { return leftScreen(n0) ? undefined : view(errBox(e)); }
  if (leftScreen(n0)) return;
  const rows = s.docs.map(d => d.data({ serverTimestamps: 'estimate' })).sort((a, b) => a.date.localeCompare(b.date));
  const apps = loanRows().filter(r => r.status === 'applied');
  const appsHtml = apps.length ? `<h2>${t('loanApplications')}</h2><ul class="list">${apps.map(loanRow).join('')}</ul><h2>${t('pendingEntries')}</h2>` : '';
  if (!rows.length) return view(`<h1>${t('pendingList')}</h1>${appsHtml}<p class="muted">${t('nothingPending')}</p>`);
  view(`<h1>${t('pendingList')}</h1>${appsHtml}<ul class="list">${rows.map((e, i) => `<li class="item">
    <div class="row-between"><strong>${esc(typeLabel(e))}</strong><b class="amt ${signOf(e) < 0 ? 'out' : ''}">${F.money(e.amount)}</b></div>
    <div>${e.memberName ? esc(e.memberName) + ' · ' : ''}${F.fmtYMD(e.date)}</div>
    <small class="muted">${esc(e.receiptNo)}${e.reverses ? ' · ' + t('correctsReceipt', { no: esc(e.reverses) }) : ''} · ${t('recordedBy')}: ${esc(e.createdByName)}</small>
    ${e.note ? `<div class="muted">${esc(e.note)}</div>` : ''}
    ${!isApprover() ? '' : e.createdBy === S.email ? `<p class="muted">${t('cannotApproveOwn')}</p>`
      : `<div class="btnrow"><button class="btn primary" data-ok="${i}">${t('approve')}</button><button class="btn" data-no="${i}">${t('reject')}</button></div>`}
    </li>`).join('')}</ul>`);
  $$('[data-ok]').forEach(b => { b.onclick = () => decide(rows[+b.dataset.ok], true, b); });
  $$('[data-no]').forEach(b => { b.onclick = () => decide(rows[+b.dataset.no], false, b); });
}
async function decide(e, approve, btn) {
  if (!approve && !confirm(t('confirmReject'))) return;
  const b = writeBatch(db);
  b.update(D('entries', e.receiptNo), { status: approve ? 'approved' : 'rejected', approvedBy: S.email, approvedAt: serverTimestamp() });
  if (approve) {
    if (e.type === 'reversal') {
      let o = null;
      try { const os = await getDoc(D('entries', e.reverses)); if (os.exists()) o = os.data(); } catch (x) { /* offline */ }
      if (!o) return toast(t('errNotOnPhone'));
      if (o.reversedBy) return toast(t('alreadyReversed'));
      applyMoney(b, o, -1, e.receiptNo);
      b.update(D('entries', e.reverses), { reversedBy: e.receiptNo });
      if (o.type === 'repayment') {
        b.update(D('loans', o.loanId), { repaid: increment(-o.amount), lastEntry: e.receiptNo, status: 'active' });
        setLoanIdx(b, o.loanId, 'active');
      } else if (o.type === 'disbursement') {
        b.update(D('loans', o.loanId), { status: 'cancelled', lastEntry: e.receiptNo });
        setLoanIdx(b, o.loanId, 'cancelled');
      }
    } else if (e.type === 'writeoff') {
      applyMoney(b, e, 1);
      b.update(D('loans', e.loanId), { status: 'writtenOff', lastEntry: e.receiptNo });
      setLoanIdx(b, e.loanId, 'writtenOff');
    } else applyMoney(b, e, 1);
  }
  addLog(b, approve ? 'approved' : 'rejected', `${e.receiptNo} ${typeLabel(e)} ${F.money(e.amount)}`);
  commit(b, approve ? t('approvedMsg') : t('rejectedMsg'));
  btn.closest('li').remove();
}

// ---------- owing list ----------
function owingRows() {
  const st = S.settings, today = F.today(), ds = st.duesStart || duesStartDefault(st);
  return indexRows().filter(r => r.status === 'active').map(r => {
    const start = r.joinDate && r.joinDate > ds ? r.joinDate : ds;
    const n = F.periodsDue(start, today, st.frequency, st.dueDay);
    const amt = r.regular ?? st.contributionAmount;
    const paid = (S.money && S.money.b && S.money.b[r.id] && S.money.b[r.id].c) || 0;
    return { ...r, n, owe: n * amt - paid };
  }).filter(x => x.owe > 0).sort((a, b) => b.owe - a.owe);
}
function owing() {
  if (!canReadAll()) return go('home');
  const rows = owingRows(), total = rows.reduce((a, r) => a + r.owe, 0);
  view(`<h1>${t('owingList')}</h1><p class="muted">${t('owingExplain', { date: F.fmtYMD(S.settings.duesStart || duesStartDefault(S.settings)) })}</p>
    ${rows.length ? `<p><strong>${t('owingSummary', { n: rows.length, amount: F.money(total) })}</strong></p>
    <ul class="list">${rows.map(r => `<li class="item row-between"><div><a class="plain" href="#/member/${r.id}"><strong>${esc(r.name)}</strong></a><br>
      <small class="muted">${F.memberNo(r.id)} · ${t('periodsDue', { n: r.n })}</small></div>
      <div class="right"><b class="amt out">${F.money(r.owe)}</b>${canRecord() ? `<br><a class="btn small" href="#/contribution/${r.id}">${t('record')}</a>` : ''}</div></li>`).join('')}</ul>`
    : `<p class="ok">${t('nobodyOwes')}</p>`}`);
}

// ---------- passbook ----------
async function loadPassbook(id) {
  const el = $('#passbook'); if (!el) return;
  let s;
  try { s = await getDocs(query(C('entries'), where('memberId', '==', id), limit(500))); }
  catch (e) { el.innerHTML = errBox(e); return; }
  const ms = x => (x && x.toMillis ? x.toMillis() : 0);
  const rows = s.docs.map(d => d.data({ serverTimestamps: 'estimate' }))
    .sort((a, b) => a.date.localeCompare(b.date) || ms(a.createdAt) - ms(b.createdAt));
  if (!rows.length) { el.innerHTML = `<p class="muted">${t('noEntries')}</p>`; return; }
  const tot = { s: 0, sh: 0, f: 0 };
  const html = rows.map(e => {
    let touchesSavings = false;
    if (e.status === 'approved') {
      const base = e.type === 'reversal' ? { type: e.origType, category: e.category, amount: e.amount, account: 'none', memberId: id } : { ...e, account: 'none' };
      const { m } = moneyDelta(base, e.type === 'reversal' ? -1 : 1);
      tot.s += m.s || 0; tot.sh += m.sh || 0; tot.f += m.f || 0;
      touchesSavings = !!m.s;
    }
    return entryRow(e, touchesSavings ? `<small class="muted">${t('savingsAfter', { amount: F.money(tot.s) })}</small>` : '', false);
  }).join('');
  el.innerHTML = `<div class="pbtot"><div><span>${t('tileSavings')}</span><b>${F.money(tot.s)}</b></div>
    ${S.settings.shareCapital ? `<div><span>${t('tileShares')}</span><b>${F.money(tot.sh)}</b></div>` : ''}
    <div><span>${t('feesPaid')}</span><b>${F.money(tot.f)}</b></div></div>
    <p class="muted small">${t('passbookNote', { cur: esc(S.settings.currency) })}</p><ul class="list">${html}</ul>`;
}

// ---------- import members and opening balances (Admin) ----------
let importRows = null;
function importScreen() {
  if (!isAdmin()) return go('home');
  importRows = null;
  view(`<section class="card"><h1>${t('importTitle')}</h1>
    ${fold('how', t('howTo'), `<p>${t('importIntro')}</p>`, { cls: 'inner' })}
    <button class="btn block" id="tpl">${t('downloadTemplate')}</button>
    ${field(t('chooseCsv'), `<input type="file" id="csv" accept=".csv,text/csv,text/plain">`)}
    <div id="preview"></div></section>
    ${fold('cash', t('openingCashTitle'), `<p class="muted">${t('openingCashIntro')}</p><div id="errs"></div>
    ${field(t('openingCash'), `<input id="oc-cash" inputmode="decimal" placeholder="0.00">`)}
    ${field(t('openingBank'), `<input id="oc-bank" inputmode="decimal" placeholder="0.00">`)}
    <button class="btn primary block" id="ocsave">${t('saveOpeningCash')}</button>`)}`);
  $('#tpl').onclick = downloadTemplate;
  $('#csv').onchange = ev => { const f = ev.target.files[0]; if (f) f.text().then(previewImport); };
  $('#ocsave').onclick = saveOpeningCash;
}
function templateHeader() {
  return ['member_id', 'name', 'google_email', 'phone', 'next_of_kin', 'next_of_kin_phone', 'date_joined', 'opening_savings', ...(S.settings.shareCapital ? ['opening_shares'] : [])];
}
function downloadTemplate() {
  const h = templateHeader(), rows = [h];
  const existing = indexRows();
  if (existing.length) existing.forEach(r => rows.push([F.memberNo(r.id), r.name, '', '', '', '', r.joinDate, '', ...(S.settings.shareCapital ? [''] : [])]));
  else rows.push(['', 'Example Name (delete this row)', 'name@gmail.com', '08031234567', 'Next Of Kin', '08030000000', F.today(), F.inputMoney(25000 * 10 ** S.settings.decimals, S.settings.decimals), ...(S.settings.shareCapital ? ['0'] : [])]);
  const blob = new Blob(['\uFEFF' + F.toCSV(rows)], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'thriftbox-members-template.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function previewImport(text) {
  const st = S.settings, rows = F.parseCSV(text), dec = F.csvMark(text) === ';' ? ',' : '.', el = $('#preview');
  if (rows.length < 2) { el.innerHTML = `<p class="warn">${t('csvEmpty')}</p>`; return; }
  const head = rows[0].map(h => h.trim().toLowerCase());
  const col = n => head.indexOf(n);
  if (col('name') < 0 && col('member_id') < 0) { el.innerHTML = `<p class="warn">${t('csvBadHeader')}</p>`; return; }
  const get = (r, n) => (col(n) >= 0 ? (r[col(n)] || '').trim() : '');
  const known = new Map(indexRows().map(r => [r.id, r]));
  const names = new Set(indexRows().map(r => r.name.toLowerCase()));
  const errs = [], warns = [], out = [];
  rows.slice(1).forEach((r, i) => {
    const line = i + 2, idRaw = get(r, 'member_id').toUpperCase();
    const sav = F.parseMoney(get(r, 'opening_savings') || '0', st.decimals, dec);
    const shr = F.parseMoney(get(r, 'opening_shares') || '0', st.decimals, dec);
    if (Number.isNaN(sav) || Number.isNaN(shr)) { errs.push(t('csvRowAmount', { line })); return; }
    if (idRaw) {
      const id = 'M' + parseInt(idRaw.replace(/\D/g, ''), 10);
      const k = known.get(id);
      if (!k) { errs.push(t('csvRowNoMember', { line, id: idRaw })); return; }
      const bal = S.money && S.money.b && S.money.b[id];
      if ((sav || shr) && bal && (bal.s || bal.sh)) warns.push(t('csvRowHasBalance', { line, name: k.name }));
      if (sav || shr) out.push({ memberId: id, name: k.name, sav, shr });
      return;
    }
    const name = get(r, 'name').replace(/\|/g, ' ').replace(/\s+/g, ' ');
    if (!name) { errs.push(t('csvRowNoName', { line })); return; }
    const email = get(r, 'google_email').toLowerCase();
    if (email && !EMAIL_RE.test(email)) { errs.push(t('csvRowEmail', { line })); return; }
    const phone = F.phone(get(r, 'phone'), st.phoneCode), nokPhone = F.phone(get(r, 'next_of_kin_phone'), st.phoneCode);
    if (phone === null || nokPhone === null) { errs.push(t('csvRowPhone', { line })); return; }
    let joinDate = get(r, 'date_joined');
    if (joinDate && !/^\d{4}-\d{2}-\d{2}$/.test(joinDate)) { errs.push(t('csvRowDate', { line })); return; }
    if (!joinDate) joinDate = F.today();
    if (names.has(name.toLowerCase())) warns.push(t('csvRowSameName', { line, name }));
    out.push({ memberId: null, name, email, phone, nokName: get(r, 'next_of_kin'), nokPhone, joinDate, sav, shr });
  });
  if (errs.length) { el.innerHTML = `<div class="warn">${errs.slice(0, 15).map(esc).join('<br>')}${errs.length > 15 ? '<br>…' : ''}</div><p>${t('csvFixAndRetry')}</p>`; return; }
  importRows = out;
  const newCount = out.filter(x => !x.memberId).length;
  const totSav = out.reduce((a, x) => a + x.sav, 0), totShr = out.reduce((a, x) => a + x.shr, 0);
  el.innerHTML = `<div class="ok">${t('csvSummary', { n: newCount, b: out.filter(x => x.sav || x.shr).length, amount: F.money(totSav) })}
    ${totShr ? '<br>' + t('csvShares', { amount: F.money(totShr) }) : ''}</div>
    ${warns.length ? `<div class="warn">${warns.slice(0, 10).map(esc).join('<br>')}</div>` : ''}
    <label class="chk"><input type="checkbox" id="imp-consent"> ${t('importConsent')}</label>
    <button class="btn primary big block" id="impgo">${t('importNow')}</button>`;
  $('#impgo').onclick = runImport;
}
async function runImport() {
  if (!importRows || !importRows.length) return;
  if (!$('#imp-consent').checked) return toast(t('errConsent'));
  if (!navigator.onLine) return toast(t('needsNet'));
  if (overFreeLimit(importRows.filter(x => !x.memberId).length)) return toast(t('errFreeLimit', { n: S.config.freeLimit ?? 20 }));
  const btn = $('#impgo'); btn.disabled = true;
  const today = F.today(), CHUNK = 40;
  let done = 0;
  try {
    markSyncing();
    for (let i = 0; i < importRows.length; i += CHUNK) {
      const chunk = importRows.slice(i, i + CHUNK);
      await runTransaction(db, async tx => {
        const cref = D('summary', 'counters');
        const cs = await tx.get(cref);
        const startSeq = (cs.data() && cs.data().memberSeq) || 0;
        let seq = startSeq, lastEntry = null;
        const acc = { t: {}, b: {} }, idx = {};
        const logId = addLog(tx, 'import', t('importLog', { n: chunk.length }));
        for (const row of chunk) {
          let mid = row.memberId;
          if (!mid) {
            seq++; mid = 'M' + seq;
            tx.set(D('members', mid), { no: seq, name: row.name, status: 'active', joinDate: row.joinDate, regularAmount: null, version: 1, createdAt: serverTimestamp(), createdBy: S.email, updatedAt: serverTimestamp(), logId });
            tx.set(D('memberContacts', mid), { email: row.email, phone: row.phone, nokName: row.nokName, nokPhone: row.nokPhone, consent: true, updatedAt: serverTimestamp() });
            idx['m.' + mid] = idxValue(row.name, 'active', null, row.joinDate);
          }
          for (const [cat, amt] of [['savings', row.sav], ['shares', row.shr]]) {
            if (!(amt > 0)) continue;
            const e = baseEntry('opening', { category: cat, memberId: mid, memberName: row.name, amount: amt, account: 'none', date: today, note: t('importNote'), status: 'approved' });
            tx.set(D('entries', e.receiptNo), e);
            addMoney(acc, e, 1);
            lastEntry = e.receiptNo;
          }
        }
        if (seq !== startSeq) tx.update(cref, { memberSeq: seq, active: increment(seq - startSeq) });
        if (Object.keys(idx).length) tx.update(D('summary', 'memberIndex'), idx);
        if (lastEntry) {
          if (!S.settings.currencyLocked) tx.update(D('society', 'settings'), { currencyLocked: true });
          writeMoney(tx, acc, lastEntry, null);
        }
      });
      done += chunk.length;
      btn.textContent = t('importProgress', { done, total: importRows.length });
    }
    toast(t('importDone', { n: done }));
    importRows = null;
    go('members');
  } catch (e) {
    btn.disabled = false;
    toast(t('importStopped', { done, reason: friendlyError(e) }));
  }
}
function saveOpeningCash() {
  const st = S.settings, errs = [];
  const cash = F.parseMoney($('#oc-cash').value || '0', st.decimals), bank = F.parseMoney($('#oc-bank').value || '0', st.decimals);
  if (Number.isNaN(cash) || Number.isNaN(bank)) errs.push(t('errAmount', { field: t('openingCashTitle') }));
  if (!errs.length && !cash && !bank) errs.push(t('errAmountPositive'));
  if (showErrs(errs)) return;
  if (!confirm(t('confirmOpeningCash', { cash: F.money(cash), bank: F.money(bank) }))) return;
  const b = writeBatch(db), acc = { t: {}, b: {} };
  lockCurrency(b);
  let last = null;
  for (const [account, amt] of [['cash', cash], ['bank', bank]]) {
    if (!amt) continue;
    const e = baseEntry('openingCash', { amount: amt, account, date: F.today(), note: t('openingCashTitle'), status: 'approved' });
    b.set(D('entries', e.receiptNo), e);
    addMoney(acc, e, 1);
    last = e.receiptNo;
  }
  writeMoney(b, acc, last, null);
  addLog(b, 'openingCash', `${t('cash')} ${F.money(cash)}, ${t('bank')} ${F.money(bank)}`);
  commit(b, t('saved'));
  go('savings');
}

// =====================================================================
// PHASE 3: loans
// =====================================================================
const OPEN = ['applied', 'approved', 'active'];
const MAX_GUARANTEES = 3;

function newLoanId() {
  const c = deviceCode();
  const n = (parseInt(localStorage.getItem('tb.lseq') || '0', 10) || 0) + 1;
  localStorage.setItem('tb.lseq', String(n));
  return `L${c}${String(n).padStart(5, '0')}`;
}
// Flat interest: principal × rate × term, converted when the rate period and term unit differ.
function loanTerms(principal, term, st) {
  const num = st.ratePeriod === 'month' && st.termUnit === 'weeks' ? 12 : 1;
  const den = st.ratePeriod === 'year' ? (st.termUnit === 'weeks' ? 52 : 12) : (st.termUnit === 'weeks' ? 52 : 1);
  const interest = Math.round(principal * st.interestBp * term * num / (10000 * den));
  const instalment = Math.floor(principal / term);
  return { interest, instalment, last: principal - instalment * (term - 1), received: principal - interest };
}

// Loan index: one small document listing every loan, so lists cost one read.
const LI_KEYS = ['memberId', 'memberName', 'principal', 'interest', 'term', 'termUnit', 'start', 'status', 'guarantorId', 'guarantorName', 'instalment', 'approvedBy'];
const liValue = L => LI_KEYS.map(k => String(L[k] ?? '').replace(/\|/g, ' ')).join('|');
function liParse(id, v) {
  const p = String(v).split('|'), o = { loanId: id };
  LI_KEYS.forEach((k, i) => { o[k] = p[i] || ''; });
  ['principal', 'interest', 'term', 'instalment'].forEach(k => { o[k] = Number(o[k]) || 0; });
  return o;
}
const loanRows = () => Object.entries(S.loanIndex || {}).map(([id, v]) => liParse(id, v));
function setLoanIdx(w, loanId, status, extra = {}) {
  const L = loanRows().find(r => r.loanId === loanId);
  if (!L) return;
  w.set(D('summary', 'loanIndex'), { l: { [loanId]: liValue({ ...L, ...extra, status }) } }, { merge: true });
}
function watchLoans() {
  if (S.loanSub) return;
  S.loanSub = onSnapshot(D('summary', 'loanIndex'), snap => {
    if (vanished(snap, S.loanIndex && { l: S.loanIndex }, 'loanIndex', d => { S.loanIndex = (d && d.l) || {}; })) return;
    const first = S.loanIndex == null;
    S.loanIndex = snap.exists() ? (snap.data().l || {}) : {};
    if (['home', 'loans', 'reminders'].includes(S.route) || (first && ['repayment', 'apply', 'yearend'].includes(S.route))) route();
  }, () => {});
}

// Repayment schedule and where a loan stands today.
function schedule(L) {
  const out = [];
  for (let k = 0; k < L.term; k++) {
    out.push({ date: F.addPeriods(L.start, k + 1, L.termUnit), amount: k === L.term - 1 ? L.principal - L.instalment * (L.term - 1) : L.instalment });
  }
  return out;
}
function loanState(L, repaid) {
  const today = F.today(), grace = F.addDays(today, -7);
  let cum = 0, cumToday = 0, cumGrace = 0, next = null;
  for (const s of schedule(L)) {
    cum += s.amount;
    if (s.date <= today) cumToday = cum;
    if (s.date <= grace) cumGrace = cum;
    if (!next && cum > repaid) next = { ...s, remaining: cum - repaid };
  }
  return { repaid, outstanding: L.principal - repaid, dueNow: Math.max(0, cumToday - repaid), overdue: cumGrace > repaid, next };
}
function repaidOf(L) {
  const lo = S.money && S.money.b && S.money.b[L.memberId] && S.money.b[L.memberId].lo;
  return Math.max(0, L.principal - (lo || 0));
}
const activeLoans = () => loanRows().filter(r => r.status === 'active' && r.start).map(r => ({ ...r, st: loanState(r, repaidOf(r)) }));
const guarantees = gid => loanRows().filter(r => r.guarantorId === gid && OPEN.includes(r.status)).length;

function loanRow(r, amountHtml, sub) {
  return `<li><a href="#/loan/${esc(r.loanId)}" class="erow"><span class="grow"><span>${esc(r.memberName)}</span>
    <small>${sub || (t('guarantorShort') + ': ' + esc(r.guarantorName))}</small></span>
    <b class="amt">${amountHtml || F.money(r.principal)}</b></a></li>`;
}

// ---------- loans page ----------
function loans() {
  if (role() === 'member') return myLoans();
  if (!canReadAll()) return go('home');
  if (!S.loanIndex || !S.money) return view(loadingHtml());
  const rows = loanRows(), tt = S.money.t || {}, month = F.today().slice(0, 7);
  const applied = rows.filter(r => r.status === 'applied'), approved = rows.filter(r => r.status === 'approved');
  const active = activeLoans().sort((a, b) => a.memberName.localeCompare(b.memberName));
  const overdue = active.filter(r => r.st.overdue);
  const week = F.addDays(F.today(), 7);
  const soon = active.filter(r => !r.st.overdue && r.st.next && r.st.next.date <= week);
  const sec = (title, list, fn) => list.length ? `<h2>${title} (${list.length})</h2><ul class="list">${list.map(fn).join('')}</ul>` : '';
  view(`<section class="tiles">
      <div class="tile"><span class="num sm">${F.money(tt.loansOut || 0)}</span><span class="lbl">${t('tileLoans')}</span></div>
      <div class="tile"><span class="num sm">${overdue.length}</span><span class="lbl">${t('tileOverdue')}</span></div></section>
    ${fold('figures', t('moreFigures'), `<div class="tiles"><div class="tile"><span class="num sm">${F.money(tt.interest || 0)}</span><span class="lbl">${t('tileInterest')}</span></div>
      <div class="tile"><span class="num sm">${F.money((S.money.rm || {})[month] || 0)}</span><span class="lbl">${t('tileRepaymentsMonth')}</span></div></div>`)}
    ${canRecord() ? `<div class="stack"><a class="btn primary big block" href="#/repayment">${t('recordRepayment')}</a>
      <a class="btn block" href="#/apply">${t('newApplication')}</a></div>` : ''}
    ${sec(t('loanApplications'), applied, r => loanRow(r))}
    ${sec(t('readyToPay'), approved, r => loanRow(r))}
    ${sec(t('overdueList'), overdue, r => loanRow(r, `<span class="out">${F.money(r.st.dueNow)}</span>`, t('overdueSince', { date: F.fmtYMD(r.st.next ? r.st.next.date : '') })))}
    ${sec(t('dueSoon'), soon, r => loanRow(r, F.money(r.st.next.remaining), t('dueOn', { date: F.fmtYMD(r.st.next.date) })))}
    ${sec(t('activeLoans'), active, r => loanRow(r, F.money(r.st.outstanding), t('outstandingOf', { amount: F.money(r.principal) })))}
    ${!applied.length && !approved.length && !active.length ? `<p class="muted">${t('noLoans')}</p>` : ''}`);
}

async function myLoans() {
  const mid = S.access.memberId;
  if (!mid) return view(`<section class="card"><p>${t('notLinkedYet')}</p></section>`);
  view(`<h1>${t('myLoans')}</h1><div id="mloans">${loadingHtml()}</div>`);
  const list = await loadMemberLoans(mid, $('#mloans'));
  if (list && !list.some(l => OPEN.includes(l.status))) $('#mloans').insertAdjacentHTML('afterbegin', `<a class="btn primary big block" href="#/apply">${t('applyForLoan')}</a>`);
}
async function loadMemberLoans(mid, el) {
  let s;
  try { s = await getDocs(query(C('loans'), where('memberId', '==', mid), limit(50))); }
  catch (e) { if (el) el.innerHTML = errBox(e); return null; }
  const list = s.docs.map(d => d.data({ serverTimestamps: 'estimate' })).sort((a, b) => ((b.appliedAt && b.appliedAt.toMillis()) || 0) - ((a.appliedAt && a.appliedAt.toMillis()) || 0));
  if (el) el.innerHTML = list.length ? `<ul class="list mt">${list.map(L => `<li><a href="#/loan/${esc(L.loanId)}" class="erow"><span class="grow">
      <span>${F.money(L.principal)} · ${t('ls_' + L.status)}</span><small>${t('termText', { n: L.term, unit: t(L.termUnit) })}</small></span>
      <b class="amt">${L.status === 'active' ? F.money(L.principal - (L.repaid || 0)) : ''}</b></a></li>`).join('')}</ul>`
    : `<p class="muted">${t('noLoans')}</p>`;
  return list;
}

// ---------- apply for a loan ----------
async function applyForm(arg) {
  const n0 = S.nav;
  const isMember = role() === 'member';
  const mid = isMember ? S.access.memberId : arg;
  if (!isMember && !canRecord()) return go('home');
  if (!mid) return isMember ? go('loans') : picker('apply');
  view(loadingHtml());
  const st = S.settings;
  let idx = S.index, openLoan = null, savingsBal = 0;
  try {
    if (!idx) { const s = await getDoc(D('summary', 'memberIndex')); idx = s.exists() ? (s.data().m || {}) : {}; }
    if (isMember) {
      const [ls, es] = await Promise.all([
        getDocs(query(C('loans'), where('memberId', '==', mid), limit(50))),
        getDocs(query(C('entries'), where('memberId', '==', mid), limit(500)))]);
      openLoan = ls.docs.map(d => d.data()).find(l => OPEN.includes(l.status)) || null;
      es.docs.map(d => d.data()).filter(e => e.status === 'approved').forEach(e => {
        const base = e.type === 'reversal' ? { type: e.origType, category: e.category, amount: e.amount, account: 'none' } : { ...e, account: 'none' };
        savingsBal += moneyDelta(base, e.type === 'reversal' ? -1 : 1).m.s || 0;
      });
    } else {
      openLoan = loanRows().find(r => r.memberId === mid && OPEN.includes(r.status)) || null;
      savingsBal = (S.money && S.money.b && S.money.b[mid] && S.money.b[mid].s) || 0;
    }
  } catch (e) { return leftScreen(n0) ? undefined : view(errBox(e)); }
  if (leftScreen(n0)) return;
  const rows = Object.entries(idx).map(([id, v]) => parseIdx(id, v)).sort((a, b) => a.name.localeCompare(b.name));
  const me = rows.find(r => r.id === mid);
  if (!me) return view(`<p class="pad">${t('memberNotFound')}</p>`);
  if (openLoan) return view(`<section class="card"><h1>${t('newApplication')}</h1><p class="warn">${t('alreadyHasLoan', { name: esc(me.name) })}</p>
    <a class="btn primary block" href="#/loan/${esc(openLoan.loanId)}">${t('openLoan')}</a></section>`);
  const limitAmt = Math.floor(savingsBal * st.loanMultiple);
  const gOpts = rows.filter(r => r.status === 'active' && r.id !== mid).map(r => {
    const n = isMember ? 0 : guarantees(r.id);
    return `<option value="${r.id}"${n >= MAX_GUARANTEES ? ' disabled' : ''}>${esc(r.name)} (${F.memberNo(r.id)})${n ? ' · ' + t('guaranteesCount', { n }) : ''}</option>`;
  }).join('');
  view(`<section class="card"><h1>${t('newApplication')}</h1>
    <p class="lead">${esc(me.name)} <span class="muted">${F.memberNo(mid)}</span></p>
    <p class="muted">${t('limitLine', { savings: F.money(savingsBal), n: st.loanMultiple, limit: F.money(limitAmt) })}</p><div id="errs"></div>
    ${field(t('loanAmount', { cur: esc(st.currency) }), `<input id="l-amount" inputmode="decimal" autocomplete="off">`)}
    ${field(t('loanTerm', { unit: t(st.termUnit).toLowerCase() }), `<input id="l-term" inputmode="numeric" autocomplete="off">`)}
    ${field(t('loanPurpose'), `<input id="l-purpose" maxlength="120">`)}
    ${field(t('guarantor'), `<select id="l-g"><option value="">${t('chooseGuarantor')}</option>${gOpts}</select>`, t('guarantorHint', { n: MAX_GUARANTEES }))}
    <label class="chk"><input type="checkbox" id="l-consent"> ${t('guarantorConsent')}</label>
    <div id="lp" class="calc"></div>
    <div class="btnrow"><button class="btn primary big" id="save">${t('sendApplication')}</button><a class="btn" href="#/loans">${t('cancel')}</a></div></section>`);
  const calc = () => {
    const p = F.parseMoney($('#l-amount').value, st.decimals), n = parseInt($('#l-term').value, 10);
    if (!(p > 0) || !(n > 0)) { $('#lp').innerHTML = `<p class="muted">${t('calcHint')}</p>`; return null; }
    const x = loanTerms(p, n, st);
    $('#lp').innerHTML = `<dl class="dl">
      <dt>${t('rateLine')}</dt><dd>${F.percentInput(st.interestBp)}% ${t(st.ratePeriod === 'month' ? 'perMonth' : 'perYear').toLowerCase()}</dd>
      <dt>${t('interestDeducted')}</dt><dd>${F.money(x.interest)}</dd>
      <dt>${t('amountReceived')}</dt><dd>${F.money(x.received)}</dd>
      <dt>${t('instalmentLine')}</dt><dd>${x.last === x.instalment ? t('instalmentEach', { n, amount: F.money(x.instalment), unit: t(st.termUnit).toLowerCase() })
        : t('instalmentEachLast', { n: n - 1, amount: F.money(x.instalment), last: F.money(x.last) })}</dd>
      <dt>${t('totalToRepay')}</dt><dd>${F.money(p)}</dd></dl>
      ${p > limitAmt ? `<p class="warn">${t('overLimit', { limit: F.money(limitAmt) })}</p>` : ''}`;
    return { p, n, x };
  };
  $('#l-amount').oninput = calc; $('#l-term').oninput = calc; calc();
  $('#save').onclick = () => {
    const c = calc(), errs = [];
    if (!c) errs.push(t('errLoanAmountTerm'));
    else if (c.n > 260) errs.push(t('errLoanAmountTerm'));
    else if (c.x.interest >= c.p) errs.push(t('errInterestTooHigh'));
    const gid = $('#l-g').value, g = rows.find(r => r.id === gid);
    if (!g) errs.push(t('errGuarantor'));
    else if (!isMember && guarantees(gid) >= MAX_GUARANTEES) errs.push(t('errGuarantorFull', { n: MAX_GUARANTEES }));
    if (!$('#l-consent').checked) errs.push(t('errGuarantorConsent'));
    if (showErrs(errs)) return;
    if (c.p > limitAmt && !confirm(t('overLimitConfirm', { limit: F.money(limitAmt) }))) return;
    const L = {
      loanId: newLoanId(), memberId: mid, memberName: me.name, principal: c.p, rateBp: st.interestBp, ratePeriod: st.ratePeriod, termUnit: st.termUnit,
      term: c.n, interest: c.x.interest, instalment: c.x.instalment, guarantorId: g.id, guarantorName: g.name, guarantorConsent: true,
      purpose: $('#l-purpose').value.trim(), status: 'applied', repaid: 0, appliedBy: S.email, appliedByName: S.access.name || S.email,
      appliedAt: serverTimestamp(), version: 1
    };
    const b = writeBatch(db);
    b.set(D('loans', L.loanId), L);
    b.set(D('loanLocks', mid), { loanId: L.loanId });
    b.set(D('summary', 'loanIndex'), { l: { [L.loanId]: liValue({ ...L, start: '' }) } }, { merge: true });
    addLog(b, 'loanApplied', `${me.name} ${F.money(c.p)}`);
    commit(b, t('applicationSent'), { label: `${t('newApplication')}: ${me.name} ${F.money(c.p)}`, check: { path: 'loans/' + L.loanId } });
    go('loan/' + L.loanId);
  };
}

// ---------- one loan ----------
async function loanView(id) {
  const n0 = S.nav;
  if (!id) return go('loans');
  view(loadingHtml());
  let L = null;
  try { const s = await getDoc(D('loans', id)); if (s.exists()) L = s.data({ serverTimestamps: 'estimate' }); } catch (e) { /* offline */ }
  if (leftScreen(n0)) return;
  if (!L) return view(`<p class="pad">${t('loanNotFound')}</p>`);
  const own = S.access.memberId === L.memberId;
  if (!canReadAll() && !own) return go('home');
  const st = S.settings, received = L.principal - L.interest;
  const hasSchedule = !!L.disburseDate;
  const state = hasSchedule ? loanState({ ...L, start: L.disburseDate }, L.repaid || 0) : null;
  const deciding = ['applied', 'approved'].includes(L.status), dl = rows => `<dl class="dl">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`, kt = ['memberLabel', 'statusLabel', 'loanAmountShort', 'outstanding', 'nextDue'].map(k => t(k));
  const info = [[t('memberLabel'), `${L.memberName} (${F.memberNo(L.memberId)})`], [t('statusLabel'), t('ls_' + L.status)],
    [t('loanAmountShort'), F.money(L.principal)], [t('interestDeducted'), F.money(L.interest)], [t('amountReceived'), F.money(received)],
    [t('termLabel'), t('termText', { n: L.term, unit: t(L.termUnit) })], [t('guarantor'), L.guarantorName], [t('loanPurpose'), L.purpose || '—'],
    [t('appliedLine'), `${L.appliedByName}${L.appliedAt ? ', ' + F.fmtDateTime(L.appliedAt.toDate()) : ''}`]];
  if (L.approvedBy) info.push([L.status === 'rejected' ? t('rejectedBy') : t('approvedBy'), L.approvedBy]);
  if (L.rejectReason) info.push([t('reason'), L.rejectReason]);
  if (L.disburseDate) info.push([t('paidOutOn'), F.fmtYMD(L.disburseDate)]);
  if (state) info.push([t('repaidSoFar'), F.money(state.repaid)], [t('outstanding'), F.money(state.outstanding)]);
  if (state && L.status === 'active' && state.next) info.push([t('nextDue'), `${F.money(state.next.remaining)} · ${F.fmtYMD(state.next.date)}`]);

  let actions = '';
  if (L.status === 'applied' && isApprover()) {
    if (L.appliedBy === S.email) actions = `<p class="muted">${t('cannotApproveOwnLoan')}</p>`;
    else {
      const sav = (S.money && S.money.b && S.money.b[L.memberId] && S.money.b[L.memberId].s) || 0, lim = Math.floor(sav * st.loanMultiple);
      const gCount = guarantees(L.guarantorId);
      actions = `${L.principal > lim ? `<p class="warn">${t('overLimitApprover', { limit: F.money(lim), savings: F.money(sav) })}</p>` : ''}
        ${gCount > MAX_GUARANTEES ? `<p class="warn">${t('guarantorOverLimit', { name: esc(L.guarantorName), n: gCount - 1 })}</p>` : ''}
        <div class="btnrow"><button class="btn primary" id="l-ok">${t('approveLoan')}</button><button class="btn" id="l-no">${t('reject')}</button></div>`;
    }
  }
  if (L.status === 'approved' && canRecord()) {
    actions = L.approvedBy === S.email ? `<p class="muted">${t('cannotPayOwnApproval')}</p>`
      : `<h2>${t('payOutTitle')}</h2><div id="errs"></div><p>${t('payOutLine', { amount: F.money(received), name: esc(L.memberName) })}</p>
        ${field(t('paidFrom'), seg('acct', [['cash', t('cash')], ['bank', t('bank')]], 'cash'))}
        <div id="bankref" hidden>${field(t('bankRef'), `<input id="e-ref" maxlength="60">`)}</div>
        ${field(t('date'), `<input id="e-date" type="date" value="${F.today()}" max="${F.today()}">`)}
        <button class="btn primary big block" id="l-pay">${t('payOutNow')}</button>`;
  }
  if (L.status === 'active') {
    actions = `${canRecord() ? `<a class="btn primary big block" href="#/repayment/${L.memberId}">${t('recordRepayment')}</a>` : ''}
      ${isAdmin() ? menu('options', t('moreOptions'), `<div id="wobox"><button class="btn block" id="l-wo">${t('writeOff')}</button></div>`) : ''}`;
  }

  const sched = hasSchedule ? (() => {
    let cum = 0;
    return `<table class="sched"><thead><tr><th>${t('date')}</th><th>${t('amountShort')}</th><th>${t('statusLabel')}</th></tr></thead><tbody>
      ${schedule({ ...L, start: L.disburseDate }).map(s => {
        cum += s.amount;
        const paid = state.repaid >= cum, part = !paid && state.repaid > cum - s.amount;
        const late = !paid && s.date <= F.addDays(F.today(), -7);
        const label = paid ? t('sc_paid') : part ? t('sc_part') : late ? t('sc_overdue') : s.date <= F.today() ? t('sc_due') : '';
        return `<tr class="${late ? 'late' : paid ? 'paid' : ''}"><td>${F.fmtYMD(s.date)}</td><td>${F.money(s.amount)}</td><td>${label}</td></tr>`;
      }).join('')}</tbody></table>`;
  })() : '';

  view(`<section class="card"><h1>${t('loanTitle')}</h1>${dl(info.filter(x => kt.includes(x[0])))}
    ${fold('details', t('loanDetails'), dl(info.filter(x => !kt.includes(x[0]))), { cls: 'inner', open: deciding })}
    ${actions}</section>
    ${sched ? fold('sched', t('scheduleTitle'), sched) : ''}
    ${fold('entries', t('loanEntries'), `<ul class="list" id="lentries"><li class="empty">${t('loading')}</li></ul>`)}`);

  if ($('#l-ok')) $('#l-ok').onclick = () => decideLoan(L, true);
  if ($('#l-no')) $('#l-no').onclick = () => {
    const reason = prompt(t('rejectReasonPrompt'));
    if (reason === null) return;
    decideLoan(L, false, reason.trim().slice(0, 120));
  };
  if ($('#l-pay')) {
    $$('input[name="acct"]').forEach(x => { x.onchange = () => { $('#bankref').hidden = segVal('acct') !== 'bank'; }; });
    $('#l-pay').onclick = () => payOut(L);
  }
  if ($('#l-wo')) $('#l-wo').onclick = () => {
    $('#wobox').innerHTML = `<div class="warn">${t('writeOffExplain', { amount: F.money(state.outstanding) })}</div>
      ${field(t('reason'), `<input id="wo-reason" maxlength="120">`)}<button class="btn primary block" id="wo-go">${t('writeOffSend')}</button>`;
    $('#wo-go').onclick = () => {
      const reason = $('#wo-reason').value.trim();
      if (!reason) return toast(t('errReason'));
      const e = baseEntry('writeoff', { memberId: L.memberId, memberName: L.memberName, amount: state.outstanding, loanId: L.loanId, account: 'none', date: F.today(), note: reason, status: 'pending' });
      const b = writeBatch(db);
      b.set(D('entries', e.receiptNo), e);
      addLog(b, 'entry_writeoff', `${L.memberName} ${F.money(e.amount)}`);
      commit(b, t('sentForApproval'));
      S.lastReceipt = { ...e, createdAt: null };
      go('receipt/' + e.receiptNo);
    };
  };
  // entries for this loan
  try {
    const s = await getDocs(query(C('entries'), where('memberId', '==', L.memberId), limit(500)));
    const list = s.docs.map(d => d.data({ serverTimestamps: 'estimate' })).filter(e => e.loanId === id).sort((a, b) => a.date.localeCompare(b.date));
    const el = $('#lentries');
    if (el) el.innerHTML = list.length ? list.map(e => entryRow(e, '', false)).join('') : `<li class="empty">${t('noEntries')}</li>`;
  } catch (e) { const el = $('#lentries'); if (el) el.innerHTML = `<li class="empty">${esc(friendlyError(e))}</li>`; }
}

function decideLoan(L, approve, reason) {
  const b = writeBatch(db), status = approve ? 'approved' : 'rejected';
  const upd = { status, approvedBy: S.email, approvedAt: serverTimestamp() };
  if (!approve) upd.rejectReason = reason || '';
  b.update(D('loans', L.loanId), upd);
  b.set(D('summary', 'loanIndex'), { l: { [L.loanId]: liValue({ ...L, start: '', status, approvedBy: S.email }) } }, { merge: true });
  addLog(b, approve ? 'loanApproved' : 'loanRejected', `${L.memberName} ${F.money(L.principal)}`);
  commit(b, approve ? t('approvedMsg') : t('rejectedMsg'));
  go('loans');
}

function payOut(L) {
  const account = segVal('acct'), bankRef = account === 'bank' ? $('#e-ref').value.trim() : '';
  const date = $('#e-date').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > F.today()) return showErrs([t('errDate')]);
  if (!confirm(t('payOutConfirm', { amount: F.money(L.principal - L.interest), name: L.memberName }))) return;
  const e = baseEntry('disbursement', { memberId: L.memberId, memberName: L.memberName, amount: L.principal, interest: L.interest, loanId: L.loanId, account, bankRef, date, status: 'approved' });
  const b = writeBatch(db);
  lockCurrency(b);
  b.set(D('entries', e.receiptNo), e);
  applyMoney(b, e, 1);
  b.update(D('loans', L.loanId), { status: 'active', disbursedBy: S.email, disbursedAt: serverTimestamp(), disburseDate: date, lastEntry: e.receiptNo });
  b.set(D('summary', 'loanIndex'), { l: { [L.loanId]: liValue({ ...L, start: date, status: 'active' }) } }, { merge: true });
  addLog(b, 'entry_disbursement', `${e.receiptNo} ${L.memberName} ${F.money(L.principal)}`);
  commit(b, t('saved'), entryJournal(e));
  S.lastReceipt = { ...e, createdAt: null };
  go('receipt/' + e.receiptNo);
}

// ---------- record a repayment ----------
function repayForm(mid) {
  if (!canRecord()) return go('home');
  if (!S.loanIndex || !S.money) return view(loadingHtml());
  const L = activeLoans().find(r => r.memberId === mid);
  if (!L) return view(`<section class="card"><p>${t('noActiveLoan')}</p><a class="btn block" href="#/loans">${t('navLoans')}</a></section>`);
  const st = L.st, dec = S.settings.decimals;
  const pre = Math.min(st.outstanding, st.dueNow > 0 ? st.dueNow : (st.next ? st.next.remaining : st.outstanding));
  const acct = localStorage.getItem('tb.acct') === 'bank' ? 'bank' : 'cash';
  view(`<section class="card"><h1>${t('recordRepayment')}</h1>
    <p class="lead">${esc(L.memberName)} <span class="muted">${F.memberNo(mid)}</span></p>
    <p class="muted">${t('outstanding')}: ${F.money(st.outstanding)}${st.next ? ' · ' + t('nextDue') + ': ' + F.fmtYMD(st.next.date) : ''}</p>
    ${st.dueNow > 0 ? `<p class="warn">${t('dueNowLine', { amount: F.money(st.dueNow) })}</p>` : ''}<div id="errs"></div>
    ${field(t('amountIn', { cur: esc(S.settings.currency) }), `<input id="e-amount" inputmode="decimal" autocomplete="off" value="${F.inputMoney(pre, dec)}">`, t('payAheadHint'))}
    ${field(t('paidInto'), seg('acct', [['cash', t('cash')], ['bank', t('bank')]], acct))}
    <div id="bankref"${acct === 'bank' ? '' : ' hidden'}>${field(t('bankRef'), `<input id="e-ref" maxlength="60">`)}</div>
    ${field(t('date'), `<input id="e-date" type="date" value="${F.today()}" max="${F.today()}">`)}
    ${field(t('noteOptional'), `<input id="e-note" maxlength="120">`)}
    <div class="btnrow"><button class="btn primary big" id="save">${t('save')}</button><a class="btn" href="#/loans">${t('cancel')}</a></div></section>`);
  $$('input[name="acct"]').forEach(x => { x.onchange = () => { $('#bankref').hidden = segVal('acct') !== 'bank'; }; });
  $('#save').onclick = () => {
    const amount = F.parseMoney($('#e-amount').value, dec), errs = [];
    if (!(amount > 0)) errs.push(t('errAmountPositive'));
    else if (amount > st.outstanding) errs.push(t('errOverOutstanding', { amount: F.money(st.outstanding) }));
    const date = $('#e-date').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > F.today()) errs.push(t('errDate'));
    if (showErrs(errs)) return;
    const account = segVal('acct');
    localStorage.setItem('tb.acct', account);
    const e = baseEntry('repayment', { memberId: mid, memberName: L.memberName, amount, loanId: L.loanId, account,
      bankRef: account === 'bank' ? $('#e-ref').value.trim() : '', date, note: $('#e-note').value.trim(), status: 'approved' });
    const status = st.outstanding - amount <= 0 ? 'repaid' : 'active';
    const b = writeBatch(db);
    lockCurrency(b);
    b.set(D('entries', e.receiptNo), e);
    applyMoney(b, e, 1);
    b.update(D('loans', L.loanId), { repaid: increment(amount), lastEntry: e.receiptNo, status });
    if (status === 'repaid') setLoanIdx(b, L.loanId, 'repaid');
    addLog(b, 'entry_repayment', `${e.receiptNo} ${L.memberName} ${F.money(amount)}`);
    commit(b, status === 'repaid' ? t('loanCleared') : t('saved'), entryJournal(e));
    S.lastReceipt = { ...e, createdAt: null };
    go('receipt/' + e.receiptNo);
  };
}

// =====================================================================
// PHASE 4: cashbook, month-end check, reports, reminders
// =====================================================================
const BUILTIN_CATS = { in: ['otherIncome', 'bankInterest', 'donation'], out: ['generalExpense', 'dividend', 'bankCharges', 'meetings', 'stationery', 'transport'] };
function cats(dir, custom) {
  const extra = (custom || S.settings.cats || []).filter(c => c.dir === dir).map(c => ({ id: c.id, label: c.label, custom: true }));
  return [...BUILTIN_CATS[dir].map(id => ({ id, label: t('cat_' + id) })), ...extra];
}
function catLabel(id) {
  if (!id) return '';
  if (L['cat_' + id]) return t('cat_' + id);
  const c = (S.settings.cats || []).find(x => x.id === id);
  return c ? c.label : id;
}
// How an entry changes cash and bank (approved entries only).
function cashEffect(e) {
  if (e.status !== 'approved') return { cash: 0, bank: 0 };
  const rev = e.type === 'reversal';
  const { tt } = moneyDelta(rev ? { ...e, type: e.origType } : e, rev ? -1 : 1);
  return { cash: tt.cash || 0, bank: tt.bank || 0 };
}
const monthLabel = ym => { const [y, m] = ym.split('-').map(Number); return F.monthName(m) + ' ' + y; };
function downloadCSV(name, rows) {
  const blob = new Blob(['\uFEFF' + F.toCSV(rows)], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const major = v => F.inputMoney(v || 0, S.settings.decimals);

// ---------- cashbook ----------
async function cashbook(month) {
  if (!canReadAll()) return go('home');
  if (!S.money) return view(loadingHtml());
  month = /^\d{4}-\d{2}$/.test(month || '') ? month : F.today().slice(0, 7);
  const start = month + '-01', next = F.addPeriods(start, 1, 'months'), prev = F.addPeriods(start, -1, 'months').slice(0, 7);
  const isCurrent = month === F.today().slice(0, 7);
  view(`<div class="monthnav"><a class="btn small" href="#/cashbook/${prev}">‹ ${esc(monthLabel(prev))}</a>
    <strong>${esc(monthLabel(month))}</strong>${isCurrent ? '<span></span>' : `<a class="btn small" href="#/cashbook/${next.slice(0, 7)}">${esc(monthLabel(next.slice(0, 7)))} ›</a>`}</div>
    <div id="cb">${loadingHtml()}</div>`);
  let s;
  try { s = await getDocs(query(C('entries'), where('date', '>=', start), orderBy('date'), limit(5000))); }
  catch (e) { const el = $('#cb'); if (el) el.innerHTML = errBox(e); return; }
  const el = $('#cb'); if (!el) return;
  const ms = x => (x && x.toMillis ? x.toMillis() : 0);
  const all = s.docs.map(d => d.data({ serverTimestamps: 'estimate' }));
  const after = { cash: 0, bank: 0 }, mon = { cashIn: 0, cashOut: 0, bankIn: 0, bankOut: 0 };
  all.forEach(e => { const c = cashEffect(e); after.cash += c.cash; after.bank += c.bank; });
  const inMonth = all.filter(e => e.date < next).sort((a, b) => a.date.localeCompare(b.date) || ms(a.createdAt) - ms(b.createdAt));
  inMonth.forEach(e => {
    const c = cashEffect(e);
    if (c.cash > 0) mon.cashIn += c.cash; else mon.cashOut -= c.cash;
    if (c.bank > 0) mon.bankIn += c.bank; else mon.bankOut -= c.bank;
  });
  const tt = (S.money && S.money.t) || {};
  const open = { cash: (tt.cash || 0) - after.cash, bank: (tt.bank || 0) - after.bank };
  const close = { cash: open.cash + mon.cashIn - mon.cashOut, bank: open.bank + mon.bankIn - mon.bankOut };
  const rows = inMonth.filter(e => e.account === 'cash' || e.account === 'bank');
  const placeText = e => e.type === 'transfer' ? (e.account === 'cash' ? t('cashToBank') : t('bankToCash')) : t(e.account);
  el.innerHTML = `<table class="sched cbsum"><thead><tr><th></th><th>${t('cash')}</th><th>${t('bank')}</th></tr></thead><tbody>
      <tr><td>${t('openingLine')}</td><td>${F.money(open.cash)}</td><td>${F.money(open.bank)}</td></tr>
      <tr><td>${t('moneyIn')}</td><td>${F.money(mon.cashIn)}</td><td>${F.money(mon.bankIn)}</td></tr>
      <tr><td>${t('moneyOut')}</td><td>${F.money(mon.cashOut)}</td><td>${F.money(mon.bankOut)}</td></tr>
      <tr class="tot"><td>${t('closingLine')}</td><td>${F.money(close.cash)}</td><td>${F.money(close.bank)}</td></tr></tbody></table>
    <p class="muted small">${t('cashbookCurrency', { cur: esc(S.settings.currency) })}</p>
    ${canRecord() ? `<div class="btnrow"><a class="btn primary" href="#/cashentry/income">${t('moneyIn')}</a><a class="btn primary" href="#/cashentry/expense">${t('moneyOut')}</a></div>
` : ''}
    ${menu('options', t('moreOptions'), canRecord() || isStaff() ? links([...(canRecord() ? [['cashentry/transfer', 'moveMoney']] : []), ...(isStaff() ? [['monthcheck', 'monthCheckTitle']] : [])]) : '')}
    <h2>${t('entriesThisMonth', { n: rows.length })}</h2>
    <ul class="list">${rows.length ? rows.map(e => entryRow(e, `<small class="muted">${esc(placeText(e))}${e.bankRef ? ' · ' + t('refShort') + ' ' + esc(e.bankRef) : ''}</small>`)).join('') : `<li class="empty">${t('noEntries')}</li>`}</ul>`;
}

function cashEntryForm(kind) {
  if (!canRecord()) return go('home');
  if (!['income', 'expense', 'transfer'].includes(kind)) return go('cashbook');
  const st = S.settings, acct = localStorage.getItem('tb.acct') === 'bank' ? 'bank' : 'cash';
  const limitNote = kind !== 'expense' ? '' : st.expenseLimit > 0 ? t('expenseLimitNote', { amount: F.money(st.expenseLimit) }) : t('expenseAllApproval');
  view(`<section class="card"><h1>${t('title_' + kind)}</h1><div id="errs"></div>
    ${kind === 'transfer' ? field(t('direction'), seg('acct', [['cash', t('cashToBank')], ['bank', t('bankToCash')]], 'cash'))
      : field(t('categoryLabel'), `<select id="e-cat">${cats(kind === 'income' ? 'in' : 'out').map(c => opt(c.id, c.label, '')).join('')}</select>`)}
    ${field(t('amountIn', { cur: esc(st.currency) }), `<input id="e-amount" inputmode="decimal" autocomplete="off">`)}
    ${kind === 'transfer' ? '' : field(kind === 'expense' ? t('paidFrom') : t('paidInto'), seg('acct', [['cash', t('cash')], ['bank', t('bank')]], acct))}
    <div id="bankref"${kind === 'transfer' || acct === 'bank' ? '' : ' hidden'}>${field(t('bankRef'), `<input id="e-ref" maxlength="60">`)}</div>
    ${field(t('date'), `<input id="e-date" type="date" value="${F.today()}" max="${F.today()}">`)}
    ${field(kind === 'expense' ? t('whatFor') : t('noteOptional'), `<input id="e-note" maxlength="120">`)}
    ${limitNote ? `<p class="muted">${limitNote}</p>` : ''}
    <div class="btnrow"><button class="btn primary big" id="save">${t('save')}</button><a class="btn" href="#/cashbook">${t('cancel')}</a></div></section>`);
  if (kind !== 'transfer') $$('input[name="acct"]').forEach(x => { x.onchange = () => { $('#bankref').hidden = segVal('acct') !== 'bank'; }; });
  $('#save').onclick = () => {
    const errs = [], amount = F.parseMoney($('#e-amount').value, st.decimals);
    if (!(amount > 0)) errs.push(t('errAmountPositive'));
    const date = $('#e-date').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > F.today()) errs.push(t('errDate'));
    const note = $('#e-note').value.trim();
    if (kind === 'expense' && !note) errs.push(t('errWhatFor'));
    if (showErrs(errs)) return;
    const account = segVal('acct');
    const bal = ((S.money && S.money.t) || {})[account] || 0;
    if (kind !== 'income' && amount > bal && !confirm(t('warnOverBalance', { where: t(account), bal: F.money(bal) }))) return;
    if (kind !== 'transfer') localStorage.setItem('tb.acct', account);
    const status = kind === 'expense' && !(st.expenseLimit > 0 && amount <= st.expenseLimit) ? 'pending' : 'approved';
    const e = baseEntry(kind, { category: kind === 'transfer' ? null : $('#e-cat').value, amount, account,
      bankRef: (kind === 'transfer' || account === 'bank') ? $('#e-ref').value.trim() : '', date, note, status });
    const b = writeBatch(db);
    lockCurrency(b);
    b.set(D('entries', e.receiptNo), e);
    if (status === 'approved') applyMoney(b, e, 1);
    addLog(b, 'entry_' + kind, `${e.receiptNo} ${typeLabel(e)} ${F.money(amount)}`);
    commit(b, status === 'pending' ? t('sentForApproval') : t('saved'), entryJournal(e));
    S.lastReceipt = { ...e, createdAt: null };
    go('receipt/' + e.receiptNo);
  };
}

// ---------- month-end check ----------
async function monthCheck() {
  if (!isStaff()) return go('home');
  if (!S.money) return view(loadingHtml());
  const st = S.settings, tt = S.money.t || {};
  view(`<section class="card"><h1>${t('monthCheckTitle')}</h1><p>${t('monthCheckIntro')}</p><div id="errs"></div>
    <dl class="dl"><dt>${t('appCash')}</dt><dd>${F.money(tt.cash || 0)}</dd><dt>${t('appBank')}</dt><dd>${F.money(tt.bank || 0)}</dd></dl>
    ${field(t('actualCash', { cur: esc(st.currency) }), `<input id="mc-cash" inputmode="decimal" autocomplete="off">`)}
    ${field(t('actualBank', { cur: esc(st.currency) }), `<input id="mc-bank" inputmode="decimal" autocomplete="off">`)}
    <div id="mc-diff"></div>
    ${field(t('noteOptional'), `<input id="mc-note" maxlength="200">`)}
    <button class="btn primary big block" id="mc-save">${t('saveCheck')}</button></section>
    ${fold('past', t('pastChecks'), `<ul class="list" id="mc-list"><li class="empty">${t('loading')}</li></ul>`)}`);
  const read = () => ({ c: F.parseMoney($('#mc-cash').value, st.decimals), b: F.parseMoney($('#mc-bank').value, st.decimals) });
  const diffText = (d, where) => d === 0 ? `<p class="ok">${t('diffNone', { where })}</p>`
    : `<p class="warn">${t(d > 0 ? 'diffMore' : 'diffLess', { where, amount: F.money(Math.abs(d)) })}</p>`;
  const show = () => {
    const v = read();
    $('#mc-diff').innerHTML = (Number.isNaN(v.c) ? '' : diffText(v.c - (tt.cash || 0), t('cash'))) + (Number.isNaN(v.b) ? '' : diffText(v.b - (tt.bank || 0), t('bank')));
  };
  $('#mc-cash').oninput = show; $('#mc-bank').oninput = show;
  $('#mc-save').onclick = () => {
    const v = read();
    if (Number.isNaN(v.c) || Number.isNaN(v.b)) return showErrs([t('errBothAmounts')]);
    const ref = doc(C('checks'));
    const b = writeBatch(db);
    const rec = { month: F.today().slice(0, 7), date: F.today(), appCash: tt.cash || 0, appBank: tt.bank || 0, actualCash: v.c, actualBank: v.b,
      diffCash: v.c - (tt.cash || 0), diffBank: v.b - (tt.bank || 0), note: $('#mc-note').value.trim(), by: S.email, byName: S.access.name || S.email, at: serverTimestamp() };
    b.set(ref, rec);
    addLog(b, 'monthCheck', `${t('cash')} ${F.money(rec.diffCash)}, ${t('bank')} ${F.money(rec.diffBank)}`);
    commit(b, t('saved'));
    go('cashbook');
  };
  try {
    const s = await getDocs(query(C('checks'), orderBy('at', 'desc'), limit(12)));
    const el = $('#mc-list'); if (!el) return;
    el.innerHTML = s.docs.length ? s.docs.map(d => {
      const c = d.data({ serverTimestamps: 'estimate' });
      const ok = c.diffCash === 0 && c.diffBank === 0;
      return `<li class="item"><div class="row-between"><strong>${F.fmtYMD(c.date)}</strong><span class="tag ${ok ? 'okt' : 'rej'}">${ok ? t('balanced') : t('notBalanced')}</span></div>
        <small class="muted">${t('cash')}: ${F.money(c.actualCash)} (${F.money(c.diffCash)}) · ${t('bank')}: ${F.money(c.actualBank)} (${F.money(c.diffBank)}) · ${esc(c.byName)}</small>
        ${c.note ? `<div class="muted">${esc(c.note)}</div>` : ''}</li>`;
    }).join('') : `<li class="empty">${t('noChecks')}</li>`;
  } catch (e) { const el = $('#mc-list'); if (el) el.innerHTML = `<li class="empty">${esc(friendlyError(e))}</li>`; }
}

// ---------- reports ----------
function yearRange(y) {
  const st = S.settings, start = `${y}-${String(st.yearStartMonth).padStart(2, '0')}-01`;
  return [start, F.addDays(F.addPeriods(start, 12, 'months'), -1)];
}
function reports() {
  if (!canReadAll()) return go('home');
  const today = F.today(), y = F.yearLabelFor(today, S.settings.yearStartMonth);
  const lastMonthStart = F.addPeriods(today.slice(0, 7) + '-01', -1, 'months');
  const presets = {
    thisMonth: [today.slice(0, 7) + '-01', today],
    lastMonth: [lastMonthStart, F.addDays(today.slice(0, 7) + '-01', -1)],
    thisYear: [yearRange(y)[0], today],
    lastYear: yearRange(y - 1)
  };
  const members = indexRows();
  view(`<section class="card noprint"><h1>${t('navReports')}</h1>
    ${field(t('periodLabel'), `<select id="r-p">${Object.keys(presets).map(k => opt(k, t('period_' + k), 'thisMonth')).join('')}${opt('custom', t('period_custom'), '')}</select>`)}
    <div id="r-custom" hidden><div class="btnrow">${field(t('fromDate'), `<input id="r-from" type="date" value="${presets.thisMonth[0]}">`)}${field(t('toDate'), `<input id="r-to" type="date" value="${today}">`)}</div></div>
    <button class="btn primary big block" id="r-go">${t('showReport')}</button></section>
    <div id="rep"></div>
    ${fold('statement', t('memberStatement'), `
      ${field(t('memberLabel'), `<select id="r-m">${members.map(r => opt(r.id, `${r.name} (${F.memberNo(r.id)})`, '')).join('')}</select>`)}
      <div class="btnrow"><button class="btn" id="r-mview">${t('openPassbook')}</button><button class="btn" id="r-mcsv">${t('downloadCsv')}</button></div>`, { cls: 'noprint' })}`);
  $('#r-p').onchange = () => { $('#r-custom').hidden = $('#r-p').value !== 'custom'; };
  $('#r-go').onclick = () => {
    const k = $('#r-p').value;
    const [from, to] = k === 'custom' ? [$('#r-from').value, $('#r-to').value] : presets[k];
    if (!from || !to || from > to) return toast(t('errPeriod'));
    buildReport(from, to);
  };
  $('#r-mview').onclick = () => { const id = $('#r-m').value; if (id) go('member/' + id); };
  $('#r-mcsv').onclick = () => { const id = $('#r-m').value; if (id) memberStatementCSV(id); };
}

async function buildReport(from, to) {
  const el = $('#rep'); el.innerHTML = loadingHtml();
  let s;
  try { s = await getDocs(query(C('entries'), where('date', '>=', from), where('date', '<=', to), orderBy('date'), limit(5000))); }
  catch (e) { el.innerHTML = errBox(e); return; }
  const st = S.settings, list = s.docs.map(d => d.data({ serverTimestamps: 'estimate' }));
  const R = { contrib: 0, shares: 0, fees: {}, interest: 0, income: {}, expense: {}, withdrawals: 0, disbursed: 0, repayments: 0, opening: 0, openingCash: 0, writtenOff: 0, months: {} };
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  let netCash = 0, netBank = 0;
  for (const e of list) {
    if (e.status !== 'approved') continue;
    const rev = e.type === 'reversal', sign = rev ? -1 : 1, type = rev ? e.origType : e.type, a = e.amount * sign;
    const M = R.months[e.date.slice(0, 7)] = R.months[e.date.slice(0, 7)] || { contrib: 0, repay: 0, lent: 0, income: 0, expense: 0, net: 0 };
    switch (type) {
      case 'contribution': if (e.category === 'shares') R.shares += a; else { R.contrib += a; } M.contrib += a; break;
      case 'payment': add(R.fees, e.category, a); M.income += a; break;
      case 'income': add(R.income, e.category, a); M.income += a; break;
      case 'expense': add(R.expense, e.category, a); M.expense += a; break;
      case 'withdrawal': R.withdrawals += a; break;
      case 'disbursement': { R.disbursed += a; const i = (e.interest || 0) * sign; R.interest += i; M.income += i; M.lent += a; break; }
      case 'repayment': R.repayments += a; M.repay += a; break;
      case 'writeoff': R.writtenOff += a; break;
      case 'opening': R.opening += a; break;
      case 'openingCash': R.openingCash += a; break;
      default: break;
    }
    const c = cashEffect(e); netCash += c.cash; netBank += c.bank; M.net += c.cash + c.bank;
  }
  const sum = o => Object.values(o).reduce((x, y) => x + y, 0);
  const feesTot = sum(R.fees), otherTot = sum(R.income), expTot = sum(R.expense);
  const incomeTot = R.interest + feesTot + otherTot, surplus = incomeTot - expTot;
  const row = (label, v, cls = '') => `<tr class="${cls}"><td>${esc(label)}</td><td>${F.money(v)}</td></tr>`;
  const catRows = (o, labelFn) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => row(labelFn(k), v)).join('');
  const tt = (S.money && S.money.t) || {};
  const months = Object.keys(R.months).sort();
  const bal = indexRows().map(r => ({ ...r, b: (S.money && S.money.b && S.money.b[r.id]) || {} }));
  const periodText = `${F.fmtYMD(from)} – ${F.fmtYMD(to)}`;
  el.innerHTML = `<section class="card report">
    <div class="rhead"><h1>${esc(st.name)}</h1><p><strong>${t('reportTitle')}</strong> · ${periodText}</p>
    <p class="muted">${t('allAmountsIn', { cur: esc(st.currency), sym: esc(st.currencySymbol) })} · ${t('printedOn', { date: F.fmtDateTime(new Date()) })}</p></div>
    <div class="btnrow noprint"><button class="btn" id="r-print">${t('print')}</button></div>
    ${menu('files', t('downloadCsv'), `<button class="btn block" id="r-csv1">${t('csvEntries')}</button>
      <button class="btn block" id="r-csv2">${t('csvBalances')}</button><button class="btn block" id="r-csv3">${t('csvMonthly')}</button>`)}

    <h2>${t('repIncomeExp')}</h2><table class="rtable"><tbody>
      <tr class="sub"><td colspan="2">${t('repIncome')}</td></tr>
      ${row(t('repLoanInterest'), R.interest)}${catRows(R.fees, catLabel)}${catRows(R.income, catLabel)}
      ${row(t('repTotalIncome'), incomeTot, 'tot')}
      <tr class="sub"><td colspan="2">${t('repExpenditure')}</td></tr>
      ${catRows(R.expense, catLabel) || row(t('repNone'), 0)}
      ${row(t('repTotalExpenditure'), expTot, 'tot')}
      ${row(surplus >= 0 ? t('repSurplus') : t('repDeficit'), Math.abs(surplus), 'grand')}</tbody></table>

    <h2>${t('repCashFlow')}</h2><table class="rtable"><tbody>
      <tr class="sub"><td colspan="2">${t('repReceived')}</td></tr>
      ${row(t('repContributions'), R.contrib)}${st.shareCapital ? row(t('tileShares'), R.shares) : ''}
      ${row(t('repRepayments'), R.repayments)}${row(t('repFeesFines'), feesTot)}${row(t('repOtherIncome'), otherTot)}
      ${R.openingCash ? row(t('type_openingCash'), R.openingCash) : ''}
      <tr class="sub"><td colspan="2">${t('repPaidOut')}</td></tr>
      ${row(t('repWithdrawals'), R.withdrawals)}${row(t('repLoansPaidOut'), R.disbursed - R.interest)}${row(t('repExpenses'), expTot)}
      ${row(t('repNetCash'), netCash, 'tot')}${row(t('repNetBank'), netBank, 'tot')}</tbody></table>
    <p class="muted small">${t('repCashFlowNote')}</p>

    <h2>${t('repPosition', { date: F.fmtYMD(F.today()) })}</h2><table class="rtable"><tbody>
      ${row(t('tileSavings'), tt.savings || 0)}${st.shareCapital ? row(t('tileShares'), tt.shares || 0) : ''}
      ${row(t('tileLoans'), tt.loansOut || 0)}${row(t('tileCashOnly'), tt.cash || 0)}${row(t('tileBank'), tt.bank || 0)}
      ${tt.writtenOff ? row(t('repWrittenOffTotal'), tt.writtenOff) : ''}</tbody></table>

    <h2>${t('repMonthly')}</h2>
    ${months.length ? `<div class="scrollx"><table class="rtable wide"><thead><tr><th>${t('monthCol')}</th><th>${t('colContrib')}</th><th>${t('colRepay')}</th><th>${t('colLent')}</th><th>${t('colIncome')}</th><th>${t('colExpense')}</th><th>${t('colNet')}</th></tr></thead><tbody>
      ${months.map(k => { const M = R.months[k]; return `<tr><td>${esc(monthLabel(k))}</td><td>${F.money(M.contrib)}</td><td>${F.money(M.repay)}</td><td>${F.money(M.lent)}</td><td>${F.money(M.income)}</td><td>${F.money(M.expense)}</td><td>${F.money(M.net)}</td></tr>`; }).join('')}
      </tbody></table></div>` : `<p class="muted">${t('noEntries')}</p>`}

    <h2>${t('repBalances')}</h2>
    <div class="scrollx"><table class="rtable wide"><thead><tr><th>${t('memberLabel')}</th><th>${t('tileSavings')}</th>${st.shareCapital ? `<th>${t('tileShares')}</th>` : ''}<th>${t('feesPaid')}</th><th>${t('outstanding')}</th></tr></thead><tbody>
      ${bal.map(r => `<tr><td>${esc(r.name)} <small class="muted">${F.memberNo(r.id)}</small></td><td>${F.money(r.b.s || 0)}</td>${st.shareCapital ? `<td>${F.money(r.b.sh || 0)}</td>` : ''}<td>${F.money(r.b.f || 0)}</td><td>${F.money(r.b.lo || 0)}</td></tr>`).join('')}
      </tbody></table></div></section>`;

  $('#r-print').onclick = () => window.print();
  const cur = st.currency;
  $('#r-csv1').onclick = () => downloadCSV(`thriftbox-entries-${from}-to-${to}.csv`, [
    ['currency', 'date', 'receipt_no', 'type', 'category', 'member_id', 'member_name', 'status', 'amount', 'cash_in', 'cash_out', 'bank_in', 'bank_out', 'reference', 'note', 'recorded_by'],
    ...list.map(e => {
      const c = cashEffect(e);
      return [cur, e.date, e.receiptNo, typeLabel(e), e.category ? catLabel(e.category) : '', e.memberId ? F.memberNo(e.memberId) : '', e.memberName || '', t('st_' + e.status),
        major(e.amount), major(Math.max(c.cash, 0)), major(Math.max(-c.cash, 0)), major(Math.max(c.bank, 0)), major(Math.max(-c.bank, 0)), e.bankRef || '', e.note || '', e.createdByName || ''];
    })]);
  $('#r-csv2').onclick = () => downloadCSV(`thriftbox-member-balances-${F.today()}.csv`, [
    ['currency', 'member_id', 'name', 'status', 'savings', ...(st.shareCapital ? ['share_capital'] : []), 'fees_paid', 'loan_outstanding'],
    ...bal.map(r => [cur, F.memberNo(r.id), r.name, r.status, major(r.b.s), ...(st.shareCapital ? [major(r.b.sh)] : []), major(r.b.f), major(r.b.lo)])]);
  $('#r-csv3').onclick = () => downloadCSV(`thriftbox-monthly-${from}-to-${to}.csv`, [
    ['currency', 'month', 'contributions', 'loan_repayments', 'loans_paid_out', 'income', 'expenses', 'net_cash_and_bank'],
    ...months.map(k => { const M = R.months[k]; return [cur, k, major(M.contrib), major(M.repay), major(M.lent), major(M.income), major(M.expense), major(M.net)]; })]);
  el.scrollIntoView({ behavior: 'smooth' });
}

async function memberStatementCSV(id) {
  let s;
  try { s = await getDocs(query(C('entries'), where('memberId', '==', id), limit(1000))); } catch (e) { return toast(friendlyError(e)); }
  const ms = x => (x && x.toMillis ? x.toMillis() : 0);
  const list = s.docs.map(d => d.data({ serverTimestamps: 'estimate' })).sort((a, b) => a.date.localeCompare(b.date) || ms(a.createdAt) - ms(b.createdAt));
  let sav = 0;
  const rows = list.map(e => {
    if (e.status === 'approved') {
      const rev = e.type === 'reversal';
      sav += moneyDelta(rev ? { ...e, type: e.origType, account: 'none' } : { ...e, account: 'none' }, rev ? -1 : 1).m.s || 0;
    }
    return [S.settings.currency, e.date, e.receiptNo, typeLabel(e), t('st_' + e.status), (signOf(e) < 0 ? '-' : '') + major(e.amount), major(sav), e.note || ''];
  });
  const r = indexRows().find(x => x.id === id);
  downloadCSV(`thriftbox-statement-${F.memberNo(id)}.csv`, [['currency', 'date', 'receipt_no', 'details', 'status', 'amount', 'savings_balance', 'note'], ...rows]);
  toast(t('statementDownloaded', { name: r ? r.name : id }));
}

// ---------- reminders (in-app only) ----------
function nextDueDate(st, from) {
  if (st.frequency === 'weekly') {
    for (let i = 0; i < 7; i++) { const d = F.addDays(from, i); if (F.periodsDue(d, d, 'weekly', st.dueDay)) return d; }
    return from;
  }
  let d = `${from.slice(0, 7)}-${String(st.dueDay).padStart(2, '0')}`;
  return d < from ? F.addPeriods(d, 1, 'months') : d;
}
function reminders() {
  if (role() === 'member') return myReminders();
  if (!canReadAll()) return go('home');
  if (!S.index || !S.money || !S.loanIndex) return view(loadingHtml());
  const st = S.settings, today = F.today(), week = F.addDays(today, 7);
  const owing = owingRows(), act = activeLoans();
  const overdue = act.filter(r => r.st.overdue), soon = act.filter(r => !r.st.overdue && r.st.next && r.st.next.date <= week);
  const nd = nextDueDate(st, today);
  view(`<h1>${t('navReminders')}</h1>
    <section class="card"><p><strong>${t('nextContribution', { date: F.fmtYMD(nd), amount: F.money(st.contributionAmount) })}</strong></p></section>
    ${fold('overdue', `${t('overdueList')} (${overdue.length})`, `<ul class="list">${overdue.length ? overdue.map(r => loanRow(r, `<span class="out">${F.money(r.st.dueNow)}</span>`, t('overdueSince', { date: F.fmtYMD(r.st.next ? r.st.next.date : '') }))).join('') : `<li class="empty">${t('noneNow')}</li>`}</ul>`, { cls: 'flush', open: overdue.length > 0 })}
    ${fold('soon', `${t('dueSoon')} (${soon.length})`, `<ul class="list">${soon.length ? soon.map(r => loanRow(r, F.money(r.st.next.remaining), t('dueOn', { date: F.fmtYMD(r.st.next.date) }))).join('') : `<li class="empty">${t('noneNow')}</li>`}</ul>`, { cls: 'flush', open: soon.length > 0 })}
    ${fold('owing', `${t('owingList')} (${owing.length})`, `<ul class="list">${owing.length ? owing.slice(0, 30).map(r => `<li><a href="#/member/${r.id}" class="erow"><span class="grow"><span>${esc(r.name)}</span><small>${t('periodsDue', { n: r.n })}</small></span><b class="amt out">${F.money(r.owe)}</b></a></li>`).join('')
      + (owing.length > 30 ? `<li><a href="#/owing"><span>${t('seeAll')}</span></a></li>` : '') : `<li class="empty">${t('nobodyOwes')}</li>`}</ul>`, { cls: 'flush', open: owing.length > 0 && !overdue.length && !soon.length })}`);
}
async function myReminders() {
  const n0 = S.nav;
  const mid = S.access.memberId, st = S.settings, today = F.today();
  if (!mid) return view(`<section class="card"><p>${t('notLinkedYet')}</p></section>`);
  view(loadingHtml());
  let idx, es, ls;
  try {
    [idx, es, ls] = await Promise.all([getDoc(D('summary', 'memberIndex')),
      getDocs(query(C('entries'), where('memberId', '==', mid), limit(1000))),
      getDocs(query(C('loans'), where('memberId', '==', mid), limit(50)))]);
  } catch (e) { return leftScreen(n0) ? undefined : view(errBox(e)); }
  if (leftScreen(n0)) return;
  const me = parseIdx(mid, (idx.exists() && idx.data().m && idx.data().m[mid]) || '');
  let paid = 0;
  es.docs.map(d => d.data()).filter(e => e.status === 'approved').forEach(e => {
    const rev = e.type === 'reversal';
    paid += moneyDelta(rev ? { ...e, type: e.origType, account: 'none' } : { ...e, account: 'none' }, rev ? -1 : 1).m.c || 0;
  });
  const ds = st.duesStart || duesStartDefault(st), start = me.joinDate && me.joinDate > ds ? me.joinDate : ds;
  const amt = me.regular ?? st.contributionAmount, owe = F.periodsDue(start, today, st.frequency, st.dueDay) * amt - paid;
  const L = ls.docs.map(d => d.data()).find(l => l.status === 'active' && l.disburseDate);
  const lst = L ? loanState({ ...L, start: L.disburseDate }, L.repaid || 0) : null;
  view(`<h1>${t('navReminders')}</h1>
    <section class="card"><p>${t('nextContribution', { date: F.fmtYMD(nextDueDate(st, today)), amount: F.money(amt) })}</p>
    ${owe > 0 ? `<p class="warn">${t('youOwe', { amount: F.money(owe) })}</p>` : `<p class="ok">${t('youAreUpToDate')}</p>`}</section>
    ${lst ? `<section class="card"><h2>${t('navLoans')}</h2>
      ${lst.dueNow > 0 ? `<p class="${lst.overdue ? 'warn' : ''}">${t(lst.overdue ? 'loanOverdueYou' : 'dueNowLine', { amount: F.money(lst.dueNow) })}</p>` : ''}
      ${lst.next ? `<p>${t('nextDue')}: ${F.money(lst.next.remaining)} · ${F.fmtYMD(lst.next.date)}</p>` : ''}
      <a class="btn block" href="#/loan/${esc(L.loanId)}">${t('openLoan')}</a></section>` : ''}`);
}

// =====================================================================
// PHASE 5: not-saved list, conflicts, notes, year-end, backup, restore
// =====================================================================
const JKEY = 'tb.journal', FKEY = 'tb.failed';
const SESSION = Math.random().toString(36).slice(2);
const lsGet = k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full */ } };
const failedList = () => lsGet(FKEY).filter(f => f.user === S.email && f.sid === S.sid);

function entryJournal(e) {
  return { label: `${typeLabel(e)}${e.memberName ? ' · ' + e.memberName : ''} · ${F.money(e.amount)} (${e.receiptNo})`, check: { path: 'entries/' + e.receiptNo } };
}
function journalAdd(j) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const list = lsGet(JKEY);
  list.push({ id, j, user: S.email, sid: S.sid, at: Date.now(), session: SESSION });
  lsSet(JKEY, list.slice(-200));
  return id;
}
function journalRemove(id) { lsSet(JKEY, lsGet(JKEY).filter(x => x.id !== id)); }
function writeFailed(j, e, sid = S.sid) {
  const list = lsGet(FKEY);
  list.push({ label: j.label, reason: friendlyError(e), at: Date.now(), user: S.email, sid });
  lsSet(FKEY, list.slice(-100));
  // A refused edit of member details, settings or notes: keep both versions for the Admin.
  if (j.conflict && db) {
    const b = writeBatch(db);
    b.set(doc(collection(db, 'societies', sid, 'conflicts')), { ...j.conflict, contact: j.conflict.contact || null, label: j.label,
      by: S.email, byName: (S.access && S.access.name) || S.email, at: serverTimestamp(), resolved: false });
    b.commit().catch(() => {});
  }
}
// Changes queued in an earlier session: once the queue has synced, check each one arrived.
async function journalCheck() {
  const old = lsGet(JKEY).filter(x => x.session !== SESSION && x.user === S.email && x.sid === S.sid);
  const sid = S.sid;
  if (!old.length) return;
  try { await waitForPendingWrites(db); } catch (e) { return; }
  for (const x of old) {
    if (S.sid !== sid) return;
    let ok = true;
    if (x.j.check) {
      try {
        const s = await getDoc(D(...x.j.check.path.split('/')));
        ok = s.exists() && (!x.j.check.field || s.data()[x.j.check.field] === x.j.check.value);
      } catch (e) { continue; } // cannot tell yet; try next time
    }
    journalRemove(x.id);
    if (!ok) { writeFailed(x.j, { code: 'permission-denied' }); toast(t('someNotSaved')); }
  }
}

function notSaved() {
  const list = failedList().sort((a, b) => b.at - a.at);
  view(`<h1>${t('navNotSaved')}</h1><p class="muted">${t('notSavedIntro')}</p>
    ${list.length ? `<ul class="list">${list.map((f, i) => `<li class="item"><strong>${esc(f.label)}</strong><br>
      <small class="muted">${F.fmtDateTime(new Date(f.at))} · ${esc(f.reason)}</small></li>`).join('')}</ul>
      <button class="btn block" id="ns-clear">${t('clearList')}</button>` : `<p class="ok">${t('allSaved')}</p>`}`);
  if ($('#ns-clear')) $('#ns-clear').onclick = () => { lsSet(FKEY, lsGet(FKEY).filter(f => f.user !== S.email || f.sid !== S.sid)); go('more'); };
}

// ---------- conflicts (Admin) ----------
const fieldLabel = k => L['f_' + k] ? t('f_' + k) : k;
function fieldValue(k, v) {
  if (v == null || v === '') return '—';
  if (['regularAmount', 'contributionAmount', 'expenseLimit'].includes(k)) return F.money(v);
  if (k === 'interestBp') return F.percentInput(v) + '%';
  if (k === 'status') return t(v);
  if (k === 'cats') return (v || []).map(c => c.label).join(', ') || '—';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
async function conflicts() {
  const n0 = S.nav;
  if (!isAdmin()) return go('home');
  view(loadingHtml());
  let s;
  try { s = await getDocs(query(C('conflicts'), where('resolved', '==', false), limit(30))); } catch (e) { return leftScreen(n0) ? undefined : view(errBox(e)); }
  const list = s.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));
  if (!list.length) return view(`<h1>${t('navConflicts')}</h1><p class="muted">${t('conflictsIntro')}</p><p class="ok">${t('noConflicts')}</p>`);
  const cur = {};
  for (const c of list) {
    try { const d = await getDoc(D(...c.path.split('/'))); cur[c.id] = d.exists() ? d.data() : {}; } catch (e) { cur[c.id] = {}; }
    if (c.kind === 'member') {
      try { const d = await getDoc(D('memberContacts', c.path.split('/')[1])); cur[c.id].__contact = d.exists() ? d.data() : {}; } catch (e) { /* offline */ }
    }
  }
  if (leftScreen(n0)) return;
  view(`<h1>${t('navConflicts')}</h1><p class="muted">${t('conflictsIntro')}</p>
    ${list.map((c, i) => {
      const now = cur[c.id] || {}, rows = [];
      Object.keys(c.data || {}).forEach(k => { if (JSON.stringify(now[k] ?? null) !== JSON.stringify(c.data[k] ?? null)) rows.push([k, now[k], c.data[k]]); });
      if (c.contact) Object.keys(c.contact).forEach(k => { const nv = (now.__contact || {})[k]; if (JSON.stringify(nv ?? null) !== JSON.stringify(c.contact[k] ?? null)) rows.push([k, nv, c.contact[k]]); });
      return `<section class="card"><h2>${esc(c.label)}</h2>
        <p class="muted small">${t('conflictBy', { name: esc(c.byName), date: c.at ? F.fmtDateTime(c.at.toDate()) : '' })}</p>
        ${rows.length ? `<div class="scrollx"><table class="rtable"><thead><tr><th>${t('fieldCol')}</th><th>${t('savedNow')}</th><th>${t('otherVersion')}</th></tr></thead><tbody>
          ${rows.map(([k, a, b]) => `<tr><td>${esc(fieldLabel(k))}</td><td>${esc(fieldValue(k, a))}</td><td>${esc(fieldValue(k, b))}</td></tr>`).join('')}</tbody></table></div>`
          : `<p class="muted">${t('noDifference')}</p>`}
        <div class="btnrow"><button class="btn" data-keep="${i}">${t('keepSaved')}</button>${rows.length ? `<button class="btn primary" data-use="${i}">${t('useOther')}</button>` : ''}</div></section>`;
    }).join('')}`);
  const resolve = (b, c, how) => b.update(D('conflicts', c.id), { resolved: true, resolution: how, resolvedBy: S.email, resolvedAt: serverTimestamp() });
  $$('[data-keep]').forEach(btn => { btn.onclick = () => { const c = list[+btn.dataset.keep], b = writeBatch(db); resolve(b, c, 'kept'); commit(b, t('saved')); btn.closest('section').remove(); }; });
  $$('[data-use]').forEach(btn => {
    btn.onclick = () => {
      const c = list[+btn.dataset.use], now = cur[c.id] || {}, b = writeBatch(db);
      const logId = addLog(b, 'conflictSettled', c.label);
      const ref = D(...c.path.split('/'));
      if (c.kind === 'member') {
        const id = c.path.split('/')[1];
        b.update(ref, { ...c.data, version: (now.version || 1) + 1, updatedAt: serverTimestamp(), updatedBy: S.email, logId });
        if (now.status && c.data.status !== now.status) countStatus(b, id, c.data.status);
        if (c.contact) b.set(D('memberContacts', id), { ...c.contact, consent: c.contact.consent ?? true, updatedAt: serverTimestamp() });
        b.update(D('summary', 'memberIndex'), { ['m.' + id]: idxValue(c.data.name, c.data.status, c.data.regularAmount, c.data.joinDate) });
      } else if (c.kind === 'settings') {
        const d = { ...c.data };
        if (S.settings.currencyLocked) ['country', 'currency', 'currencySymbol', 'decimals'].forEach(k => delete d[k]);
        delete d.adminEmails; delete d.currentYear; delete d.currencyLocked;
        b.update(ref, { ...d, version: (now.version || 1) + 1, logId, updatedAt: serverTimestamp() });
      } else if (c.kind === 'notes') {
        b.update(ref, { text: c.data.text, version: (now.version || 1) + 1, updatedBy: S.email, updatedByName: S.access.name || S.email, updatedAt: serverTimestamp(), logId });
      }
      resolve(b, c, 'other');
      commit(b, t('saved'));
      btn.closest('section').remove();
    };
  });
}

// ---------- notes page ----------
async function notesScreen() {
  const n0 = S.nav;
  view(loadingHtml());
  let n = null;
  try { const s = await getDoc(D('society', 'notes')); if (s.exists()) n = s.data({ serverTimestamps: 'estimate' }); } catch (e) { /* offline, nothing cached */ }
  if (leftScreen(n0)) return;
  const text = (n && n.text) || '';
  const meta = n && n.updatedByName ? `<p class="muted small">${t('notesUpdated', { name: esc(n.updatedByName), date: n.updatedAt ? F.fmtDateTime(n.updatedAt.toDate()) : t('justNow') })}</p>` : '';
  if (!isStaff()) return view(`<section class="card"><h1>${t('navNotes')}</h1>${meta}${text ? `<div class="notes">${esc(text)}</div>` : `<p class="muted">${t('notesEmpty')}</p>`}</section>`);
  view(`<section class="card"><h1>${t('navNotes')}</h1><p class="muted">${t('notesIntro')}</p>${meta}
    <textarea id="n-text" rows="18" maxlength="50000">${esc(text)}</textarea>
    <div class="btnrow"><button class="btn primary big" id="n-save">${t('save')}</button><button class="btn" id="n-print">${t('print')}</button></div></section>`);
  $('#n-print').onclick = () => window.print();
  $('#n-save').onclick = () => {
    const newText = $('#n-text').value;
    const b = writeBatch(db), logId = addLog(b, 'notesChanged');
    const base = (n && n.version) || 0;
    const data = { text: newText, version: base + 1, updatedBy: S.email, updatedByName: S.access.name || S.email, updatedAt: serverTimestamp(), logId };
    if (n) b.update(D('society', 'notes'), data); else b.set(D('society', 'notes'), data);
    commit(b, t('saved'), { label: t('navNotes'), check: { path: 'society/notes', field: 'logId', value: logId },
      conflict: { kind: 'notes', path: 'society/notes', data: { text: newText }, baseVersion: base } });
    n = { ...data, updatedAt: null };
  };
}

// ---------- year-end ----------
const yearLabel = y => S.settings.yearStartMonth === 1 ? String(y) : `${y}/${String((y + 1) % 100).padStart(2, '0')}`;
function summarise(list) {
  const r = { interest: 0, fees: 0, other: 0, expense: 0, dividends: 0 };
  for (const e of list) {
    if (e.status !== 'approved') continue;
    const rev = e.type === 'reversal', sign = rev ? -1 : 1, type = rev ? e.origType : e.type, a = e.amount * sign;
    if (type === 'disbursement') r.interest += (e.interest || 0) * sign;
    else if (type === 'payment') r.fees += a;
    else if (type === 'income') r.other += a;
    else if (type === 'expense') r.expense += a;
    else if (type === 'dividend') r.dividends += a;
  }
  r.income = r.interest + r.fees + r.other;
  r.surplus = r.income - r.expense;
  return r;
}
async function yearEnd() {
  const n0 = S.nav;
  if (!isAdmin()) return go('home');
  if (!S.money || !S.loanIndex || !S.index) return view(loadingHtml());
  const st = S.settings, Y = st.currentYear, [from, to] = yearRange(Y), label = yearLabel(Y), nextLabel = yearLabel(Y + 1);
  view(loadingHtml());
  let pend, ys, past;
  try {
    [pend, ys, past] = await Promise.all([
      getDocs(query(C('entries'), where('status', '==', 'pending'), limit(50))),
      getDocs(query(C('entries'), where('year', '==', Y), limit(10000))),
      getDocs(C('years'))]);
  } catch (e) { return leftScreen(n0) ? undefined : view(errBox(e)); }
  if (leftScreen(n0)) return;
  const sum = summarise(ys.docs.map(d => d.data()));
  const apps = loanRows().filter(r => ['applied', 'approved'].includes(r.status)).length;
  const loansBusy = ((S.money.t || {}).loansOut || 0) > 0 || apps > 0;
  const holders = indexRows().filter(r => r.status === 'active' && ((S.money.b[r.id] || {}).s || 0) > 0);
  const totalSav = holders.reduce((a, r) => a + S.money.b[r.id].s, 0);
  const currencies = listOrFallback('currency', FALLBACK_CURRENCIES, st.currency);
  view(`<section class="card"><h1>${t('yearEndTitle', { label })}</h1>
      <p>${t('yearRange', { from: F.fmtYMD(from), to: F.fmtYMD(to) })}</p>
      ${F.today() < to ? `<p class="muted">${t('closeEarlyNote', { to: F.fmtYMD(to) })}</p>` : ''}
      ${pend.size ? `<p class="warn">${t('pendingBlock', { n: pend.size })} <a href="#/approvals">${t('navApprovals')}</a></p>` : `<p class="ok">${t('noPending')}</p>`}
      ${apps ? `<p class="warn">${t('appsWaitingNote', { n: apps })}</p>` : ''}
      <table class="rtable"><tbody>
        <tr><td>${t('repTotalIncome')}</td><td>${F.money(sum.income)}</td></tr>
        <tr><td>${t('repTotalExpenditure')}</td><td>${F.money(sum.expense)}</td></tr>
        <tr class="tot"><td>${sum.surplus >= 0 ? t('repSurplus') : t('repDeficit')}</td><td>${F.money(Math.abs(sum.surplus))}</td></tr>
        <tr><td>${t('dividendsShared')}</td><td>${F.money(sum.dividends)}</td></tr></tbody></table></section>

    ${fold('div', t('dividendsTitle'), `<p class="muted">${t('dividendsIntro')}</p>
      ${sum.dividends ? `<p class="ok">${t('dividendsDone', { amount: F.money(sum.dividends) })}</p>` : holders.length ? `
      ${field(t('dividendPool', { cur: esc(st.currency) }), `<input id="dv-pool" inputmode="decimal" value="${sum.surplus > 0 ? F.inputMoney(sum.surplus, st.decimals) : ''}">`, t('dividendPoolHint'))}
      <button class="btn block" id="dv-prev">${t('previewDividends')}</button><div id="dv-out"></div>` : `<p class="muted">${t('noSavers')}</p>`}`, { group: 'ye' })}

    ${fold('close', t('closeYearTitle', { label }), `<p>${t('closeYearIntro', { next: nextLabel })}</p>
      <label class="chk"><input type="checkbox" id="cy-cur"${loansBusy ? ' disabled' : ''}> ${t('changeCurrency')}</label>
      ${loansBusy ? `<p class="muted small">${t('currencyNeedsNoLoans')}</p>` : ''}
      <div id="cy-curbox" hidden>
        ${field(t('setCurrency'), `<select id="cy-code">${currencies.map(c => opt(c, c, st.currency)).join('')}</select>`)}
        ${field(t('setSymbol'), `<input id="cy-sym" maxlength="6" value="${esc(st.currencySymbol)}">`)}
        ${field(t('setDecimals'), `<select id="cy-dec">${[0, 1, 2, 3].map(n => opt(n, n, st.decimals)).join('')}</select>`)}
        ${field(t('conversionRate', { old: esc(st.currency) }), `<input id="cy-rate" inputmode="decimal">`, t('conversionHint'))}
      </div>
      ${field(t('typeToConfirm', { label }), `<input id="cy-confirm" autocomplete="off">`)}
      <button class="btn primary big block" id="cy-go"${pend.size ? ' disabled' : ''}>${t('closeYearBtn', { label, next: nextLabel })}</button>`, { group: 'ye' })}

    ${fold('past', t('closedYears'), `${past.size ? `<ul class="list">${past.docs.map(d => d.data()).sort((a, b) => b.year - a.year).map(y => `<li><a href="#/year/${y.year}"><span>${esc(y.label)}</span><small>${t('closedByOn', { name: esc(y.closedByName || ''), date: y.closedAt ? F.fmtDateTime(y.closedAt.toDate()) : '' })}</small></a></li>`).join('')}</ul>`
        : `<p class="muted">${t('noClosedYears')}</p>`}`, { group: 'ye' })}`);

  if ($('#dv-prev')) $('#dv-prev').onclick = () => {
    const pool = F.parseMoney($('#dv-pool').value, st.decimals);
    if (!(pool > 0)) return toast(t('errAmountPositive'));
    // Share in proportion to savings; leftover kobo go to the largest remainders.
    const shares = holders.map(r => { const exact = pool * S.money.b[r.id].s / totalSav; return { r, amt: Math.floor(exact), rem: exact - Math.floor(exact) }; });
    let left = pool - shares.reduce((a, x) => a + x.amt, 0);
    shares.slice().sort((a, b) => b.rem - a.rem).forEach(x => { if (left > 0) { x.amt++; left--; } });
    const list = shares.filter(x => x.amt > 0);
    $('#dv-out').innerHTML = `<div class="scrollx"><table class="rtable"><thead><tr><th>${t('memberLabel')}</th><th>${t('tileSavings')}</th><th>${t('dividendCol')}</th></tr></thead><tbody>
      ${list.map(x => `<tr><td>${esc(x.r.name)}</td><td>${F.money(S.money.b[x.r.id].s)}</td><td>${F.money(x.amt)}</td></tr>`).join('')}
      <tr class="tot"><td>${t('totalLine')}</td><td>${F.money(totalSav)}</td><td>${F.money(pool)}</td></tr></tbody></table></div>
      <p class="muted">${t('dividendExplain')}</p><button class="btn primary big block" id="dv-go">${t('postDividends')}</button>`;
    $('#dv-go').onclick = () => postDividends(list, pool, Y, to);
  };
  $('#cy-cur').onchange = () => { $('#cy-curbox').hidden = !$('#cy-cur').checked; };
  $('#cy-code').onchange = e => { const ci = F.currencyInfo(e.target.value); $('#cy-sym').value = ci.symbol; $('#cy-dec').value = ci.decimals; };
  $('#cy-go').onclick = () => closeYear(Y, from, to, sum);
}

async function postDividends(list, pool, Y, to) {
  if (!navigator.onLine) return toast(t('needsNet'));
  if (!confirm(t('confirmDividends', { amount: F.money(pool), n: list.length }))) return;
  const btn = $('#dv-go'); btn.disabled = true;
  const date = F.today() < to ? F.today() : to;
  try {
    markSyncing();
    for (let i = 0; i < list.length; i += 200) {
      const b = writeBatch(db), acc = { t: {}, b: {} };
      let last = null;
      for (const x of list.slice(i, i + 200)) {
        const e = baseEntry('dividend', { category: 'savings', memberId: x.r.id, memberName: x.r.name, amount: x.amt, account: 'none', date, note: t('dividendNote', { label: yearLabel(Y) }), status: 'approved' });
        b.set(D('entries', e.receiptNo), e);
        addMoney(acc, e, 1);
        last = e.receiptNo;
      }
      writeMoney(b, acc, last, null);
      addLog(b, 'dividends', `${yearLabel(Y)}: ${F.money(pool)}`);
      await b.commit();
      btn.textContent = t('importProgress', { done: Math.min(i + 200, list.length), total: list.length });
    }
    toast(t('dividendsPosted'));
    route();
  } catch (e) { btn.disabled = false; toast(t('notSaved', { reason: friendlyError(e) })); }
}

async function closeYear(Y, from, to, sum) {
  const st = S.settings, label = yearLabel(Y);
  if ($('#cy-confirm').value.trim() !== label) return toast(t('errTypeLabel', { label }));
  if (!navigator.onLine) return toast(t('needsNet'));
  let newCur = null;
  if ($('#cy-cur').checked) {
    const rate = F.parseRate($('#cy-rate').value);
    if (!(rate > 0)) return toast(t('errRate'));
    newCur = { currency: $('#cy-code').value, currencySymbol: $('#cy-sym').value.trim() || $('#cy-code').value, decimals: parseInt($('#cy-dec').value, 10), rate };
  }
  if (!confirm(t('confirmCloseYear', { label, next: yearLabel(Y + 1) }))) return;
  const m = S.money || { t: {}, b: {} }, b = writeBatch(db), conv = v => Math.round((v || 0) / 10 ** st.decimals * newCur.rate * 10 ** newCur.decimals);
  const nt = {}, nb = {};
  if (newCur) {
    for (const k in (m.t || {})) nt[k] = conv(m.t[k]);
    for (const id in (m.b || {})) { nb[id] = {}; for (const k in m.b[id]) nb[id][k] = k === 'l' ? '' : conv(m.b[id][k]); }
  }
  const logId = addLog(b, 'yearClosed', label + (newCur ? ` (${st.currency} → ${newCur.currency} @ ${newCur.rate})` : ''));
  b.set(D('years', String(Y)), { year: Y, label, from, to, currency: st.currency, currencySymbol: st.currencySymbol, decimals: st.decimals,
    totals: m.t || {}, balances: m.b || {}, summary: { income: sum.income, expense: sum.expense, surplus: sum.surplus, dividends: sum.dividends },
    closedBy: S.email, closedByName: S.access.name || S.email, closedAt: serverTimestamp(), logId, ...(newCur ? { opening: { t: nt, b: nb } } : {}) });
  const upd = { currentYear: Y + 1, currencyLocked: false, version: (st.version || 1) + 1, logId, updatedAt: serverTimestamp() };
  if (newCur) {
    Object.assign(upd, { currency: newCur.currency, currencySymbol: newCur.currencySymbol, decimals: newCur.decimals,
      contributionAmount: conv(st.contributionAmount), expenseLimit: conv(st.expenseLimit) });
    b.set(D('summary', 'money'), { t: nt, b: nb, rm: {}, lastEntry: 'year-' + (Y + 1) });
    // Member-specific amounts were in the old currency: they go back to the society amount.
    const custom = indexRows().filter(r => r.regular != null);
    if (custom.length > 300) return toast(t('tooManyCustom'));
    const idx = {};
    for (const r of custom) {
      let md = null;
      try { const ms = await getDoc(D('members', r.id)); md = ms.exists() ? ms.data() : null; } catch (e) { /* skip */ }
      if (!md) continue;
      b.update(D('members', r.id), { regularAmount: null, version: (md.version || 1) + 1, updatedAt: serverTimestamp(), updatedBy: S.email, logId });
      idx['m.' + r.id] = idxValue(r.name, r.status, null, r.joinDate);
    }
    if (Object.keys(idx).length) b.update(D('summary', 'memberIndex'), idx);
  }
  b.update(D('society', 'settings'), upd);
  commit(b, t('yearClosedMsg', { label, next: yearLabel(Y + 1) }));
  go('home');
}

async function yearView(y) {
  const n0 = S.nav;
  if (!canReadAll()) return go('home');
  view(loadingHtml());
  let d = null;
  try { const s = await getDoc(D('years', String(y))); if (s.exists()) d = s.data({ serverTimestamps: 'estimate' }); } catch (e) { /* offline */ }
  if (leftScreen(n0)) return;
  if (!d) return view(`<p class="pad">${t('yearNotFound')}</p>`);
  const cfg = { currencySymbol: d.currencySymbol, decimals: d.decimals };
  const mm = v => F.money(v || 0, cfg), tt = d.totals || {};
  const names = Object.fromEntries(indexRows().map(r => [r.id, r.name]));
  const rows = Object.entries(d.balances || {}).map(([id, b]) => ({ id, name: names[id] || F.memberNo(id), b })).sort((a, b) => a.name.localeCompare(b.name));
  view(`<section class="card report"><div class="rhead"><h1>${esc(S.settings.name)}</h1>
    <p><strong>${t('closedYearReport', { label: esc(d.label) })}</strong> · ${F.fmtYMD(d.from)} – ${F.fmtYMD(d.to)}</p>
    <p class="muted">${t('allAmountsIn', { cur: esc(d.currency), sym: esc(d.currencySymbol) })} · ${t('closedByOn', { name: esc(d.closedByName || ''), date: d.closedAt ? F.fmtDateTime(d.closedAt.toDate()) : '' })}</p></div>
    <p class="muted small">${t('readOnlyYear')}</p>
    <button class="btn noprint" id="yv-print">${t('print')}</button>
    <h2>${t('repIncomeExp')}</h2><table class="rtable"><tbody>
      <tr><td>${t('repTotalIncome')}</td><td>${mm(d.summary && d.summary.income)}</td></tr>
      <tr><td>${t('repTotalExpenditure')}</td><td>${mm(d.summary && d.summary.expense)}</td></tr>
      <tr class="tot"><td>${t('repSurplus')}</td><td>${mm(d.summary && d.summary.surplus)}</td></tr>
      <tr><td>${t('dividendsShared')}</td><td>${mm(d.summary && d.summary.dividends)}</td></tr></tbody></table>
    <h2>${t('positionAtClose')}</h2><table class="rtable"><tbody>
      <tr><td>${t('tileSavings')}</td><td>${mm(tt.savings)}</td></tr><tr><td>${t('tileShares')}</td><td>${mm(tt.shares)}</td></tr>
      <tr><td>${t('tileLoans')}</td><td>${mm(tt.loansOut)}</td></tr><tr><td>${t('tileCashOnly')}</td><td>${mm(tt.cash)}</td></tr>
      <tr><td>${t('tileBank')}</td><td>${mm(tt.bank)}</td></tr></tbody></table>
    <h2>${t('balancesAtClose')}</h2><div class="scrollx"><table class="rtable wide"><thead><tr><th>${t('memberLabel')}</th><th>${t('tileSavings')}</th><th>${t('tileShares')}</th><th>${t('feesPaid')}</th><th>${t('outstanding')}</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${esc(r.name)}</td><td>${mm(r.b.s)}</td><td>${mm(r.b.sh)}</td><td>${mm(r.b.f)}</td><td>${mm(r.b.lo)}</td></tr>`).join('')}</tbody></table></div></section>`);
  $('#yv-print').onclick = () => window.print();
}

// ---------- Check totals (Admin): adds up every receipt and compares ----------
const TOTAL_NAMES = { savings: 'tileSavings', shares: 'tileShares', fees: 'tileFees', loansOut: 'tileLoans', interest: 'tileInterest', cash: 'tileCashOnly', bank: 'tileBank',
  withdrawals: 'repWithdrawals', repaid: 'repRepayments', writtenOff: 'repWrittenOffTotal', income: 'repOtherIncome', expense: 'repExpenses', dividends: 'dividendsShared' };
const BALANCE_NAMES = { s: 'tileSavings', sh: 'tileShares', c: 'repContributions', f: 'feesPaid', lo: 'outstanding' };
// Everything is read from the server, so entries from other phones are included.
async function readForCheck() {
  for (let i = 0; i < 3; i++) {
    const before = await getDocFromServer(D('summary', 'money'));
    const [es, ys, ms, ls, mi, li] = await Promise.all([getDocsFromServer(C('entries')), getDocsFromServer(C('years')), getDocsFromServer(C('members')),
      getDocsFromServer(C('loans')), getDocFromServer(D('summary', 'memberIndex')), getDocFromServer(D('summary', 'loanIndex'))]);
    const after = await getDocFromServer(D('summary', 'money'));
    const le = d => (d.exists() ? d.data().lastEntry : '') || '';
    if (le(before) !== le(after)) continue; // an entry arrived meanwhile: read again
    return { entries: es.docs.map(d => d.data()), years: ys.docs.map(d => d.data()), members: ms.docs, loans: ls.docs,
      names: mi.exists() ? mi.data().m || {} : {}, loanList: li.exists() ? li.data().l || {} : {}, money: after.exists() ? after.data() : {}, lastEntry: le(after) };
  }
  throw new Error(t('ckChanged'));
}
function totalsFromReceipts(R) {
  const st = S.settings, acc = { t: {}, b: {}, rm: {} };
  // After a change of currency the sum starts from the converted figures of that year.
  const turn = R.years.sort((a, b) => b.year - a.year).find(y => y.opening || y.currency !== st.currency || y.decimals !== st.decimals);
  if (turn && !turn.opening) throw new Error(t('ckNoBase'));
  if (turn) { acc.t = { ...turn.opening.t }; for (const id in turn.opening.b) acc.b[id] = { ...turn.opening.b[id] }; }
  const list = R.entries.filter(e => e.status === 'approved' && (!turn || e.year > turn.year)), byNo = {}, last = {};
  R.entries.forEach(e => { byNo[e.receiptNo] = e; });
  const ms = e => (e.createdAt && e.createdAt.toMillis ? e.createdAt.toMillis() : 0);
  list.sort((a, b) => ms(a) - ms(b)).forEach(e => {
    if (e.type !== 'reversal') addMoney(acc, e, 1);
    else if (byNo[e.reverses]) addMoney(acc, byNo[e.reverses], -1);
    if (e.type === 'contribution' && e.memberId) last[e.memberId] = `${e.date}|${e.amount}`;
  });
  const now = R.money.b || {};
  for (const id in acc.b) { const l = (now[id] && now[id].l) || last[id]; if (l) acc.b[id].l = l; else delete acc.b[id].l; }
  acc.count = list.length;
  return acc;
}
async function compareTotals() {
  const R = await readForCheck(), good = totalsFromReceipts(R), rows = [], money = R.money;
  const names = {}, loanList = {};
  R.members.forEach(d => { const m = d.data(); names[d.id] = idxValue(m.name, m.status, m.regularAmount, m.joinDate); });
  R.loans.forEach(d => { const l = d.data(); loanList[d.id] = liValue({ ...l, start: l.disburseDate || '' }); });
  const diff = (label, a, b) => { if ((a || 0) !== (b || 0)) rows.push([label, a || 0, b || 0]); };
  const keys = (a, b) => [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])];
  for (const k of keys(money.t, good.t)) diff(TOTAL_NAMES[k] ? t(TOTAL_NAMES[k]) : k, (money.t || {})[k], good.t[k]);
  for (const k of keys(money.rm, good.rm).sort()) diff(`${t('repRepayments')}, ${/^\d{4}-\d{2}$/.test(k) ? monthLabel(k) : k}`, (money.rm || {})[k], good.rm[k]);
  for (const id of keys(money.b, good.b)) {
    const a = (money.b || {})[id] || {}, g = good.b[id] || {}, name = names[id] ? parseIdx(id, names[id]).name : F.memberNo(id);
    for (const k of keys(a, g)) if (k !== 'l') diff(`${name}: ${BALANCE_NAMES[k] ? t(BALANCE_NAMES[k]) : k}`, a[k], g[k]);
  }
  const wrong = (now, want) => Object.keys(want).filter(k => now[k] !== want[k]);
  return { R, good, rows, names, loanList, badNames: wrong(R.names, names), badLoans: wrong(R.loanList, loanList) };
}
function checkTotals() {
  if (!isAdmin()) return go('home');
  view(`<section class="card"><h1>${t('navCheckTotals')}</h1><p>${t('ckIntro')}</p>
    <button class="btn primary big block" id="ck-go">${t('ckGo')}</button><div id="ck-out" aria-live="polite"></div></section>`);
  $('#ck-go').onclick = async () => {
    const n0 = S.nav, btn = $('#ck-go'), out = $('#ck-out');
    if (!navigator.onLine) return toast(t('needsNet'));
    if (S.syncing) return toast(t('ckWait'));
    btn.disabled = true; btn.textContent = t('ckBusy'); out.innerHTML = '';
    let c = null, err = '';
    try { c = await compareTotals(); } catch (e) { err = friendlyError(e); }
    if (leftScreen(n0)) return;
    btn.disabled = false; btn.textContent = t('ckGo');
    if (!c) { out.innerHTML = `<p class="warn">${esc(err)}</p>`; return; }
    const lists = c.badNames.length || c.badLoans.length;
    if (!c.rows.length && !lists) { out.innerHTML = `<p class="ok">${t('ckOk', { n: c.good.count })}</p>`; return; }
    out.innerHTML = `${c.rows.length ? `<p class="warn">${t('ckBad')}</p><div class="scrollx"><table class="rtable"><thead><tr><th></th><th>${t('ckSaved')}</th><th>${t('ckReceipts')}</th></tr></thead><tbody>
      ${c.rows.slice(0, 200).map(([l, a, b]) => `<tr><td>${esc(l)}</td><td>${F.money(a)}</td><td>${F.money(b)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${lists ? `<p class="warn">${t('ckLists')}</p>` : ''}<button class="btn primary block" id="ck-fix">${t('ckFix')}</button>`;
    $('#ck-fix').onclick = () => correctTotals(c);
  };
}
async function correctTotals(c) {
  if (!confirm(t('ckConfirm'))) return;
  if (!navigator.onLine) return toast(t('needsNet'));
  const btn = $('#ck-fix'); btn.disabled = true;
  try {
    await runTransaction(db, async tx => {
      const mref = D('summary', 'money'), snap = await tx.get(mref);
      // An entry saved since the check would be lost, so the check is done again instead.
      if (((snap.exists() && snap.data().lastEntry) || '') !== c.R.lastEntry) throw new Error(t('ckChanged'));
      const few = c.rows.slice(0, 3).map(([l, a, b]) => `${l} ${F.money(a)} → ${F.money(b)}`).join('; ');
      const fixId = addLog(tx, 'totalsFixed', `${c.rows.length + c.badNames.length + c.badLoans.length}: ${few}`);
      if (c.rows.length) tx.set(mref, { t: c.good.t, b: c.good.b, rm: c.good.rm, lastEntry: c.R.lastEntry, fixId });
      if (c.badNames.length) tx.set(D('summary', 'memberIndex'), { m: Object.fromEntries(c.badNames.map(k => [k, c.names[k]])) }, { merge: true });
      if (c.badLoans.length) tx.set(D('summary', 'loanIndex'), { l: Object.fromEntries(c.badLoans.map(k => [k, c.loanList[k]])) }, { merge: true });
    });
    toast(t('ckFixed'));
    if ($('#ck-go')) $('#ck-go').click();
  } catch (e) { btn.disabled = false; toast(friendlyError(e)); }
}

// ---------- backup and restore (encrypted with a passphrase, AES-GCM) ----------
const FIXED_DOCS = { society: ['settings', 'notes'], summary: ['counters', 'memberIndex', 'money', 'loanIndex'] };
const BACKUP_COLLS = ['society', 'access', 'members', 'memberContacts', 'summary', 'entries', 'loans', 'loanLocks', 'checks', 'years', 'conflicts', 'requests', 'log'];
function toPlain(v) {
  if (v instanceof Timestamp) return { __ts: v.toMillis() };
  if (Array.isArray(v)) return v.map(toPlain);
  if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = toPlain(v[k]); return o; }
  return v;
}
function fromPlain(v) {
  if (Array.isArray(v)) return v.map(fromPlain);
  if (v && typeof v === 'object') {
    if (Object.keys(v).length === 1 && typeof v.__ts === 'number') return Timestamp.fromMillis(v.__ts);
    const o = {}; for (const k in v) o[k] = fromPlain(v[k]); return o;
  }
  return v;
}
async function deriveKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function streamBytes(bytes, Stream, kind) {
  const out = new Blob([bytes]).stream().pipeThrough(new Stream(kind));
  return new Uint8Array(await new Response(out).arrayBuffer());
}
async function encryptBackup(obj, pass) {
  let data = new TextEncoder().encode(JSON.stringify(obj)), z = 0;
  if (window.CompressionStream) { data = await streamBytes(data, CompressionStream, 'gzip'); z = 1; }
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deriveKey(pass, salt), data));
  const out = new Uint8Array(33 + ct.length);
  out.set(new TextEncoder().encode('TBX1'), 0); out[4] = z; out.set(salt, 5); out.set(iv, 21); out.set(ct, 33);
  return out;
}
async function decryptBackup(buf, pass) {
  const u = new Uint8Array(buf);
  if (u.length < 34 || new TextDecoder().decode(u.slice(0, 4)) !== 'TBX1') throw new Error(t('errNotBackup'));
  let pt;
  try { pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(21, 33) }, await deriveKey(pass, u.slice(5, 21)), u.slice(33))); }
  catch (e) { throw new Error(t('errBadPassphrase')); }
  if (u[4]) {
    if (!window.DecompressionStream) throw new Error(t('errOldBrowser'));
    pt = await streamBytes(pt, DecompressionStream, 'gzip');
  }
  return JSON.parse(new TextDecoder().decode(pt));
}

function backupScreen() {
  if (!isAdmin()) return go('home');
  const last = localStorage.getItem('tb.lastBackup.' + S.sid);
  view(`<section class="card"><h1>${t('navBackup')}</h1><p>${t('backupIntro')}</p>
    ${last ? `<p class="muted">${t('lastBackup', { date: F.fmtDateTime(new Date(+last)) })}</p>` : ''}<div id="errs"></div>
    ${field(t('passphrase'), `<input id="bk-p1" type="password" autocomplete="new-password">`, t('passphraseHint'))}
    ${field(t('passphraseAgain'), `<input id="bk-p2" type="password" autocomplete="new-password">`)}
    <button class="btn primary big block" id="bk-go">${t('makeBackup')}</button><div id="bk-out"></div></section>
    ${fold('restore', t('restoreTitle'), `<p>${t('restoreWhere')}</p>`)}`);
  $('#bk-go').onclick = async () => {
    const p1 = $('#bk-p1').value, p2 = $('#bk-p2').value;
    if (p1.length < 8) return showErrs([t('errPassShort')]);
    if (p1 !== p2) return showErrs([t('errPassMatch')]);
    if (!navigator.onLine) return showErrs([t('needsNet')]);
    showErrs([]);
    const btn = $('#bk-go'); btn.disabled = true;
    try {
      const data = { app: 'ThriftBox', format: 1, appVersion: APP_VERSION, createdAt: Date.now(), by: S.email, society: S.settings.name, collections: {} };
      let n = 0;
      for (const c of BACKUP_COLLS) {
        btn.textContent = t('backupReading', { what: c });
        // These two hold a few fixed records, which the rules let us open only by name.
        const docs = FIXED_DOCS[c] ? (await Promise.all(FIXED_DOCS[c].map(id => getDoc(D(c, id))))).filter(d => d.exists())
          : (await getDocs(C(c))).docs;
        data.collections[c] = docs.map(d => [d.id, toPlain(d.data())]);
        n += docs.length;
      }
      btn.textContent = t('backupLocking');
      const bytes = await encryptBackup(data, p1);
      const name = `thriftbox-backup-${F.today()}.tbx`;
      const file = new File([bytes], name, { type: 'application/octet-stream' });
      localStorage.setItem('tb.lastBackup.' + S.sid, String(Date.now()));
      const b = writeBatch(db); addLog(b, 'backupMade', t('backupCount', { n })); commit(b);
      btn.textContent = t('makeBackup'); btn.disabled = false;
      $('#bk-out').innerHTML = `<p class="ok">${t('backupReady', { n, size: Math.ceil(bytes.length / 1024) })}</p>
        <button class="btn primary block" id="bk-share">${t('shareBackup')}</button><button class="btn block" id="bk-dl">${t('saveBackup')}</button>
        <p class="warn">${t('passphraseWarning')}</p>`;
      $('#bk-share').onclick = async () => {
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: name }); } catch (e) { if (e.name !== 'AbortError') toast(e.message); }
        } else toast(t('shareNotSupported'));
      };
      $('#bk-dl').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove(); };
    } catch (e) { btn.disabled = false; btn.textContent = t('makeBackup'); showErrs([friendlyError(e)]); }
  };
}

// Restore: only into a new, empty Firebase project, by someone who was an Admin in the backup.
function restoreScreen() {
  view(`<section class="card"><h1>${t('restoreTitle')}</h1><p>${t('restoreIntro')}</p><div id="errs"></div>
    ${field(t('chooseBackup'), `<input type="file" id="rs-file" accept=".tbx,application/octet-stream">`)}
    ${field(t('passphrase'), `<input id="rs-pass" type="password" autocomplete="off">`)}
    <button class="btn primary big block" id="rs-open">${t('openBackup')}</button><div id="rs-out"></div>
    <a class="btn block" href="#" id="rs-back">${t('back')}</a></section>`);
  $('#rs-back').onclick = ev => { ev.preventDefault(); pickSociety(); };
  $('#rs-open').onclick = async () => {
    const f = $('#rs-file').files[0], pass = $('#rs-pass').value;
    if (!f || !pass) return showErrs([t('errChooseFile')]);
    let data;
    try { data = await decryptBackup(await f.arrayBuffer(), pass); } catch (e) { return showErrs([e.message]); }
    const sdoc = (data.collections.society || []).find(([id]) => id === 'settings');
    if (!sdoc) return showErrs([t('errNotBackup')]);
    const settings = fromPlain(sdoc[1]);
    if (!(settings.adminEmails || []).includes(S.email)) return showErrs([t('restoreNotAdmin', { email: S.email })]);
    showErrs([]);
    const count = Object.values(data.collections).reduce((a, l) => a + l.length, 0);
    $('#rs-out').innerHTML = `<div class="ok">${t('restoreSummary', { name: esc(data.society), date: F.fmtDateTime(new Date(data.createdAt)), n: count })}</div>
      <button class="btn primary big block" id="rs-go">${t('restoreNow')}</button>`;
    $('#rs-go').onclick = () => runRestore(data, settings, count);
  };
}
async function runRestore(data, settings, count) {
  if (!navigator.onLine) return toast(t('needsNet'));
  if (!confirm(t('confirmRestore'))) return;
  const btn = $('#rs-go'); btn.disabled = true;
  closeSociety();
  const sid = newCode();
  S.sid = sid;
  const sref = D('society', 'settings');
  S.restoring = true;
  try {
    const mine = (data.collections.access || []).find(([id]) => id === S.email);
    const first = startBatch(sid, String(settings.name || '').slice(0, 100) || 'ThriftBox');
    first.set(sref, { ...settings, restoring: true, restoreBy: S.email });
    first.set(D('access', S.email), { ...(mine ? fromPlain(mine[1]) : { email: S.email, name: S.email, memberId: null, logId: null, updatedAt: serverTimestamp() }), role: 'admin', active: true });
    await first.commit();
    let b = writeBatch(db), inBatch = 0, done = 0;
    for (const [coll, list] of Object.entries(data.collections)) {
      if (!BACKUP_COLLS.includes(coll)) continue;
      for (const [id, d] of list) {
        if (coll === 'society' && id === 'settings') continue;
        const x = fromPlain(d);
        if (coll === 'access') { if (id === S.email) continue; b.set(placeOf(id, sid), { name: settings.name, active: x.active === true }); inBatch++; }
        if (coll === 'summary' && id === 'counters') x.active = (data.collections.members || []).filter(([, m]) => m.status === 'active').length;
        b.set(D(coll, id), x);
        inBatch++; done++;
        if (inBatch >= 400) { await b.commit(); b = writeBatch(db); inBatch = 0; btn.textContent = t('importProgress', { done, total: count }); }
      }
    }
    if (inBatch) await b.commit();
    // Finally put the settings back exactly as they were, which ends restore mode.
    const fin = writeBatch(db);
    fin.set(sref, settings);
    await fin.commit();
    S.restoring = false;
    toast(t('restoreDone'));
    openSociety(sid);
  } catch (e) {
    S.restoring = false;
    pickSociety();
    toast(String(e.code || '').includes('permission-denied') && !S.mine?.some(x => x.sid === sid) ? t('startRefused') : t('restoreFailed', { reason: friendlyError(e) }));
  }
}

// =====================================================================
// Inviting, leaving, deleting a society, deleting a sign-in
// =====================================================================
const inviteLink = () => location.origin + location.pathname + '?join=' + S.sid;
function inviteScreen() {
  if (!isAdmin()) return go('home');
  const text = t('inviteText', { name: S.settings.name, link: inviteLink(), code: showCode(S.sid) });
  view(`<section class="card"><h1>${t('navInvite')}</h1><p>${t('inviteIntro')}</p>
    ${field(t('inviteLinkLabel'), `<input readonly value="${esc(inviteLink())}">`)}
    ${field(t('joinCode'), `<input readonly value="${esc(showCode(S.sid))}">`)}
    <div class="btnrow"><button class="btn primary" id="i-share">${t('share')}</button><button class="btn" id="i-copy">${t('copy')}</button></div>
    <p class="muted">${t('inviteNote')}</p></section>`);
  $('#i-share').onclick = () => shareText(text);
  $('#i-copy').onclick = () => copyText(text);
}

function leaveScreen() {
  if (isAdmin()) return go('home');
  view(`<section class="card"><h1>${t('navLeave')}</h1><p>${t('leaveIntro', { name: esc(S.settings.name) })}</p>
    <button class="btn primary big block" id="lv-go">${t('leaveGo')}</button><a class="btn block" href="#/more">${t('cancel')}</a></section>`);
  $('#lv-go').onclick = async () => {
    if (!navigator.onLine) return toast(t('needsNet'));
    $('#lv-go').disabled = true;
    try { await leaveNow(); } catch (e) { toast(t('notSaved', { reason: friendlyError(e) })); if ($('#lv-go')) $('#lv-go').disabled = false; return; }
    history.replaceState(null, '', location.pathname);
    pickSociety(); toast(t('leaveDone'));
  };
}
function leaveNow() {
  const b = writeBatch(db), logId = addLog(b, 'left', S.access.name || S.email);
  b.update(D('access', S.email), { active: false, logId, updatedAt: serverTimestamp() });
  b.delete(placeOf(S.email, S.sid));
  localStorage.removeItem(lastKey());
  return b.commit();
}

function deleteSocietyScreen() {
  if (!isAdmin()) return go('home');
  const name = S.settings.name;
  view(`<section class="card"><h1>${t('navDeleteSociety')}</h1><p class="warn">${t('deleteSocietyIntro', { name: esc(name) })}</p>
    <p>${t('deleteSocietyBackup')} <a href="#/backup">${t('navBackup')}</a></p>
    ${field(t('typeNameToDelete', { name: esc(name) }), '<input id="ds-name" autocomplete="off">')}
    <button class="btn big block" id="ds-go">${t('deleteSocietyGo')}</button><a class="btn primary block" href="#/more">${t('cancel')}</a></section>`);
  $('#ds-go').onclick = () => {
    if ($('#ds-name').value.trim() !== name.trim()) return toast(t('errTypeName'));
    if (!navigator.onLine) return toast(t('needsNet'));
    if (confirm(t('confirmDeleteSociety', { name }))) removeSociety();
  };
}
// A restore or a deletion that stopped half-way.
function unfinished() {
  S.nav++; $('#nav').hidden = true;
  if (S.removing) return;
  view(`<section class="card"><h1>${esc(S.settings.name)}</h1><p class="warn">${t(S.settings.deleting ? 'deletingNow' : 'restoreHalf')}</p>
    ${isAdmin() ? `<button class="btn primary big block" id="un-go">${t('finishDeleting')}</button>` : ''}
    <button class="btn block" id="mine">${t('otherSocieties')}</button></section>`);
  $('#mine').onclick = pickSociety;
  if ($('#un-go')) $('#un-go').onclick = () => { if (!navigator.onLine) return toast(t('needsNet')); if (confirm(t('confirmDeleteSociety', { name: S.settings.name }))) removeSociety(); };
}
async function removeSociety() {
  const sid = S.sid, me = S.email, at = (...p) => doc(db, 'societies', sid, ...p), coll = c => collection(db, 'societies', sid, c);
  S.removing = true; S.nav++; $('#nav').hidden = true;
  view(`<section class="card"><h1>${t('navDeleteSociety')}</h1><p id="ds-prog">${t('deletingWait')}</p></section>`);
  try {
    // 1. Close the society to everyone else and mark it for deletion.
    const people = (await getDocs(coll('access'))).docs;
    if (!S.settings.deleting) {
      const others = people.filter(x => x.id !== me);
      let b = writeBatch(db), n = 0;
      const logId = () => { const r = doc(coll('log')); b.set(r, { action: 'societyDeleting', detail: '', by: me, at: serverTimestamp() }); return r.id; };
      let id = logId();
      b.update(at('society', 'settings'), { adminEmails: [me], deleting: true, version: (S.settings.version || 1) + 1, logId: id, updatedAt: serverTimestamp() });
      for (const x of others.sort((a, c) => (c.data().role === 'admin') - (a.data().role === 'admin'))) {
        const d = x.data();
        b.set(x.ref, { email: x.id, name: d.name, role: d.role, memberId: d.memberId ?? null, active: false, logId: id, updatedAt: serverTimestamp() });
        if (++n >= 300) { await b.commit(); b = writeBatch(db); n = 0; id = logId(); }
      }
      await b.commit();
    }
    // 2. Delete the records, then other people's list entries.
    let done = 0;
    const sweep = async (name, keep) => {
      for (;;) {
        const s = await getDocs(query(coll(name), limit(300)));
        const docs = s.docs.filter(x => !keep.includes(x.id));
        if (!docs.length) return;
        const b = writeBatch(db);
        docs.forEach(x => b.delete(x.ref));
        await b.commit(); done += docs.length;
        const el = $('#ds-prog'); if (el) el.textContent = t('deletingCount', { n: done });
      }
    };
    for (const c of ['entries', 'loans', 'loanLocks', 'memberContacts', 'members', 'checks', 'years', 'conflicts', 'requests', 'log', 'summary']) await sweep(c, []);
    // Small groups: the rules look up each person separately.
    const others = people.filter(x => x.id !== me);
    for (let i = 0; i < others.length; i += 8) {
      const b = writeBatch(db);
      others.slice(i, i + 8).forEach(x => { b.delete(placeOf(x.id, sid)); b.delete(x.ref); });
      await b.commit();
    }
    // 3. Last of all: notes, settings, this Admin's access and the society itself, together.
    const b = writeBatch(db);
    b.delete(at('society', 'notes')); b.delete(at('society', 'settings')); b.delete(at('access', me));
    b.delete(placeOf(me, sid)); b.set(doc(db, 'societies', sid), { gone: true }); // the code can never be used again
    localStorage.removeItem(lastKey());
    if (S.accessSub) S.accessSub(); S.accessSub = null; stopSettings();
    await b.commit();
    S.removing = false;
    history.replaceState(null, '', location.pathname);
    pickSociety(); toast(t('societyDeleted'));
  } catch (e) {
    S.removing = false;
    pickSociety(); toast(t('deleteStopped', { reason: friendlyError(e) }));
  }
}

// Deletes the Google sign-in entry in ThriftBox. Records a society keeps about a member stay with that society.
async function deleteMe() {
  if (!navigator.onLine) return toast(t('needsNet'));
  if (!confirm(t('confirmDeleteMe'))) return;
  try {
    for (const x of S.mine || []) {
      const a = await getDoc(doc(db, 'societies', x.sid, 'access', S.email));
      if (a.exists() && a.data().active && a.data().role === 'admin') return toast(t('deleteMeAdmin', { name: x.name }));
    }
    await reauthenticateWithPopup(auth.currentUser, new GoogleAuthProvider());
    for (const x of S.mine || []) {
      const a = await getDoc(doc(db, 'societies', x.sid, 'access', S.email));
      if (a.exists() && a.data().active) { S.sid = x.sid; S.access = a.data(); await leaveNow(); S.sid = null; S.access = null; }
    }
    if (S.mineSub) S.mineSub(); S.mineSub = null;
    await deleteDoc(doc(db, 'people', S.email));
    await deleteUser(auth.currentUser);
    try { await terminate(db); await clearIndexedDbPersistence(db); } catch (e) { /* ignore */ }
    location.reload();
  } catch (e) { S.sid = null; toast(t('notSaved', { reason: friendlyError(e) })); }
}
