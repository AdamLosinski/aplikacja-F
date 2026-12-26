/* Domowe Finanse / Budżet domowy – główny skrypt: hasło, zapis i synchronizacja, wczytywanie wyciągów, okna i strony szczegółowe. */
{
'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// wszędzie ten sam znak minusa (−), a zaokrąglone zero bez minusa
const kwotaF = o => { const f = new Intl.NumberFormat('pl-PL', { style: 'currency', ...o }); return { format: v => f.format(v).replace(/^-(?=0(,00)?\s)/, '').replace(/^-/, '−') }; };
const zl0 = kwotaF({ currency: 'PLN', maximumFractionDigits: 0 }), zl2 = kwotaF({ currency: 'PLN' });
const money = (v, cur) => kwotaF({ currency: cur || 'PLN' }).format(v);
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const MIESIACE = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'], mPelny = m => MIESIACE[+m.slice(5) - 1] + ' ' + m.slice(0, 4);
const mLabel = m => MONTHS[+m.slice(5) - 1] + ' ' + m.slice(2, 4);
// własny dzień miesiąca (np. wypłata): settings.cycle = { day, mode: 'until' – nadchodzące do tego dnia | 'period' – także miesiąc rozliczeniowy }
const cyc = () => (db && db.settings && db.settings.cycle) || {};
const cycDay = () => { const c = cyc(); return c.mode === 'period' && c.day > 1 ? +c.day : 1; };
const pad2i = n => String(n).padStart(2, '0');
function mRange(m) {
  const d = cycDay(); if (d <= 1) return { from: m + '-01', to: monthEnd(m) };
  const n = prevM(m, -1), x = new Date(+n.slice(0, 4), +n.slice(5) - 1, d - 1);
  return { from: m + '-' + pad2i(d), to: isoD(x) };
}
function applyCycle() { DF.setCycle(cycDay()); }
function curMonth() { applyCycle(); return DF.cycM(todayIso()); }
// do kiedy pokazywać „najbliższe dni”: do najbliższego ustawionego dnia miesiąca (włącznie) albo 7 dni
function upHorizon() {
  const c = cyc(), t = new Date(todayIso() + 'T12:00');
  if (!(c.day >= 1)) return { n: 7, label: 'Najbliższe 7 dni' };
  let x = new Date(t.getFullYear(), t.getMonth(), +c.day, 12); if (x <= t) x = new Date(t.getFullYear(), t.getMonth() + 1, +c.day, 12);
  const n = Math.round((x - t) / 864e5); return { n, label: `Do ${pad2i(x.getDate())}.${pad2i(x.getMonth() + 1)} (${n} ${n === 1 ? 'dzień' : 'dni'})` };
}
const prevM = (m, k = 1) => { const d = new Date(+m.slice(0, 4), +m.slice(5) - 1 - k, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };

// ---------- konfiguracja (niezaszyfrowana, tylko na tym urządzeniu) ----------
// LITE: uproszczona wersja „Budżet domowy” (folder budzet/) – bez firmy, Splitwise i trybu pary; własne miejsce w przeglądarce
const LITE = document.documentElement.dataset.wersja === 'budzet';
const NS = LITE ? 'bd-' : '';
if (LITE) document.body.classList.add('lite');
const store = { get(k) { try { return localStorage.getItem(NS + k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(NS + k, v); return true; } catch (e) { return false; } }, del(k) { try { localStorage.removeItem(NS + k); } catch (e) {} } };
// Zaszyfrowana kopia bazy na tym urządzeniu: IndexedDB (duży limit miejsca). Starsze wersje trzymały ją w localStorage (ok. 5 MB) –
// przenoszę ją przy pierwszym zapisie. localStorage zostaje jako zapas, gdy przeglądarka nie udostępnia IndexedDB.
const Local = {
  async run(mode, fn) {
    const d = await new Promise((res, rej) => { const r = indexedDB.open(NS + 'df-data', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked')); });
    try { return await new Promise((res, rej) => { const t = d.transaction('kv', mode, { durability: 'strict' }), q = fn(t.objectStore('kv')); t.oncomplete = () => res(q.result); t.onerror = t.onabort = () => rej(t.error); }); } finally { d.close(); }
  },
  read() { return this.run('readonly', s => s.get('cache')); },
  // blob – najnowsza kopia, more – druga, jeśli są dwie (kopia w localStorage jest wtedy nowsza: każdy udany zapis do IndexedDB ją usuwa)
  async get() {
    const old = store.get('df-cache'); let r = null; try { r = await this.read(); } catch (e) {}
    const all = [old, r && r.blob].filter(Boolean); return { blob: all[0] || null, more: all[1] || null, pend: (r && r.pend) || 0 };
  },
  async put(blob, pend) {
    try {
      await this.run('readwrite', s => s.put({ blob, pend, at: Date.now() }, 'cache'));
      if (store.get('df-cache')) { const b = await this.read(); if (b && b.blob === blob) store.del('df-cache'); }
      return true;
    } catch (e) { return store.set('df-cache', blob); }
  }
};
let conf = { clientId: '', folder: LITE ? 'Budzet' : 'Finanse', after: 'trash', scope: 'file' };
const DATA_FILE = LITE ? 'budzet.json' : 'dane.json';
// Budżet domowy: identyfikator klienta Google wpisany na stałe (nie jest tajny) – użytkownik nic nie konfiguruje
const BUILT_CID = '591360156462-cp17it1hi1307p2cs2s5ac7qm7240lla.apps.googleusercontent.com';
// link z ?cid=… ustawia identyfikator klienta Google (nie jest tajny) – wygodne przy udostępnianiu aplikacji innej osobie
try { const q = new URLSearchParams(location.search), cid = q.get('cid'), kt = q.get('kontakt'); const upd = {}; if (cid && /^[\w.-]+\.apps\.googleusercontent\.com$/.test(cid)) { conf.clientId = cid; upd.clientId = cid; } if (kt && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(kt)) { conf.contact = kt; upd.contact = kt; } if (Object.keys(upd).length) { localStorage.setItem(NS + 'df-conf', JSON.stringify({ ...JSON.parse(localStorage.getItem(NS + 'df-conf') || '{}'), ...upd })); history.replaceState(null, '', location.pathname); } } catch (e) {}
try { Object.assign(conf, JSON.parse(store.get('df-conf') || '{}')); } catch (e) {}
const saveConf = () => store.set('df-conf', JSON.stringify(conf));

// ---------- stan ----------
// db – widok aktywnej osoby (Ja / druga osoba / Razem); ROOT – pełna baza, która jest szyfrowana i zapisywana
let ROOT = null, who = 'me';
function adopt(root) { if (LITE && root && root.settings && !root.settings.taxDates) root.settings.taxDates = { on: false, vat: false };
  if (LITE && root && root.settings && !root.settings.liteCats) DF.liteCats(root);
  ROOT = root; if (!DF.pairOn(ROOT)) who = 'me'; db = DF.personView(ROOT, who); clearTimeout(repT); repN = 0; repT = setTimeout(repairCats, 800); const m0 = ui.month; ui.month = m0 === today() ? curMonth() : (applyCycle(), m0); return db; }
// Po nowym podziale kategorii stare nazwy mogą wrócić z innego urządzenia – porządkuję je po każdym wczytaniu/scaleniu
let repT = null, repN = 0;
function repairCats() {
  if (!key) { if (repN++ < 20) repT = setTimeout(repairCats, 1000); return; }
  const R = syncRoot(); if (!R) return;
  const r = DF.catsRepair(R); if (!r) return;
  if (db !== R) db = DF.personView(R, who);
  persist(); render();
  const s = Object.entries(r).filter(([, n]) => n).map(([k, n]) => `„${k}” (${n})`).join(', ');
  toast('Uporządkowano kategorie po nowym podziale' + (s ? ' – przeniesiono: ' + s : ''), 9000);
}
function syncRoot() { if (ROOT && db && db !== ROOT) DF.syncView(ROOT, db); return ROOT || db; }
function setWho(w) { syncRoot(); who = w; db = DF.personView(ROOT, who); render(); renderWho(); }
const pLabel = () => ((ROOT && ROOT.people && ROOT.people.p) || {}).name || 'Druga osoba';
function renderWho() {
  const on = ROOT && DF.pairOn(ROOT), el = $('#whoSeg');
  el.classList.toggle('hidden', !on); if (!on) return;
  el.innerHTML = [['me', 'Ja'], ['p', pLabel()], ['all', 'Razem']].map(([k, l]) => `<button data-w="${k}" aria-pressed="${k === who}">${esc(l)}</button>`).join('');
  $$('#whoSeg button').forEach(b => b.onclick = () => setWho(b.dataset.w));
}
let db = null, key = null, salt = null, keyIt = 310000, pw = '', mode = 'local', keyCache = null;
const b64 = u8 => btoa(String.fromCharCode(...u8));
const setKey = (k, s, it) => { key = k; salt = s; keyIt = it || DF.KDF_OLD; keyCache = { key: k, salt: b64(s) }; };

// ---------- zaufane urządzenie: klucz (nieeksportowalny) w IndexedDB tej przeglądarki ----------
const Trust = {
  open() { return new Promise((res, rej) => { const r = indexedDB.open(NS + 'df-trust', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  async get() { try { const d = await this.open(); return await new Promise(res => { const q = d.transaction('kv').objectStore('kv').get('trust'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (e) { return null; } },
  async put(v) { try { const d = await this.open(); await new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, 'trust'); t.oncomplete = res; t.onerror = () => rej(t.error); }); return true; } catch (e) { return false; } },
  async clear() { try { Drive.keepOn(false); } catch (e) {} try { const d = await this.open(); await new Promise(res => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').delete('trust'); t.oncomplete = res; t.onerror = res; }); } catch (e) {} },
  async save(days) { try { Drive.keepOn(true); } catch (e) {} return this.put({ key, saltBytes: salt, salt: b64(salt), it: keyIt, days, exp: Date.now() + days * 864e5, mode }); }
};
const NAZWA_APL = document.title;
const ui = { view: 'start', month: today(), per: 'month', from: '', to: '', limit: 150, cats: new Set(), todo: false, picked: new Set(), openGrp: new Set() };

// undo – funkcja cofająca; dodaje przycisk „Cofnij”
function toast(msg, ms = 3500, undo, dod) { const t = $('#toast'); toast.ost = msg; t.textContent = msg; if (undo) { const b = document.createElement('button'); b.textContent = 'Cofnij'; b.onclick = () => { t.classList.add('hidden'); undo(); if (bezFokusu() || t.contains(document.activeElement)) fokusNa(ui.view === 'start' && $('#sprawa') ? '#sprawa' : '#ekrT'); }; t.append(b); } if (dod) { const b = document.createElement('button'); b.textContent = dod.t; b.onclick = () => { t.classList.add('hidden'); dod.fn(); }; t.append(b); } t.classList.remove('hidden'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
// po usunięciu zawsze można się rozmyślić
const usunieto = (msg, cofnij) => toast(msg, 9000, () => { cofnij(); persist(); render(); toast('Przywrócono'); });
function syncState(txt, bad) { const s = $('#sync'); s.textContent = txt; s.classList.toggle('bad', !!bad); }

// ================= DYSK GOOGLE =================
const Drive = (() => {
  const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
  let token = null, client = null, ids = {}, fileId = null, version = null, ready = false; // ready: wiadomo, który plik na Dysku jest bazą
  let gis = null, chce = false; // chce: Dysk wybrany, więc po powrocie internetu spróbuję jeszcze raz
  function loadGis() {
    return gis = gis || new Promise((res, rej) => {
      if (window.google && google.accounts && google.accounts.oauth2) return res();
      const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => res(); s.onerror = () => { gis = null; s.remove(); rej(new Error('Nie udało się wczytać logowania Google (brak internetu?)')); };
      document.head.appendChild(s);
    });
  }
  async function init() {
    if (!conf.clientId) return false;
    chce = true; await loadGis();
    // domyślnie tylko pliki utworzone przez aplikację (drive.file); pełny Dysk tylko po świadomym wyborze w Ustawieniach
    client = google.accounts.oauth2.initTokenClient({ client_id: conf.clientId, scope: conf.scope === 'wide' ? 'https://www.googleapis.com/auth/drive' : 'https://www.googleapis.com/auth/drive.file', include_granted_scopes: false, callback: () => {} });
    return true;
  }
  // Dostęp od Google ważny ok. godziny – zapamiętuję go na tym urządzeniu do wygaśnięcia, żeby odświeżenie strony nie wymagało ponownego łączenia.
  // Nie daje dostępu do danych (te są zaszyfrowane hasłem), tylko do plików aplikacji na Dysku. Czyszczony przy „Zablokuj” i po wygaśnięciu.
  const TK = NS + 'df-gtok', scopeNow = () => conf.scope === 'wide' ? 'wide' : 'file';
  let canKeep = false, tokExp = 0; // tylko na zaufanym urządzeniu
  function keepOn(on) { canKeep = on; if (on && token) keep(); else if (!on) { try { localStorage.removeItem(TK); localStorage.removeItem(NS + 'df-ghint'); } catch (e) {} } }
  function keep(sec) { if (sec) tokExp = Date.now() + Math.max(0, +sec - 120) * 1000; if (!canKeep || !token) return; try { localStorage.setItem(TK, JSON.stringify({ t: token, exp: tokExp || Date.now() + 3e6, s: scopeNow() })); } catch (e) {} }
  function forget() { token = null; try { localStorage.removeItem(TK); } catch (e) {} }
  // adres konta Google (tylko na zaufanym urządzeniu): Google nie pyta wtedy o wybór konta
  const HK = NS + 'df-ghint', hintGet = () => { try { return localStorage.getItem(HK) || ''; } catch (e) { return ''; } };
  async function learnHint() {
    if (!canKeep || hintGet()) return;
    try { const r = await g('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)'); if (r.user && r.user.emailAddress) localStorage.setItem(HK, r.user.emailAddress); } catch (e) {}
  }
  function restore() {
    try { const r = JSON.parse(localStorage.getItem(TK) || 'null'); if (r && r.t && r.exp > Date.now() && r.s === scopeNow()) { token = r.t; tokExp = r.exp; return true; } } catch (e) {}
    forget(); return false;
  }
  // co się stało i co zrobić; „Odmowa dostępu” pojawia się w oknie Google, a aplikacja dostaje wtedy tylko informację o zamknięciu okna
  const doKogo = () => LITE ? 'napisz do osoby, od której masz aplikację' + (conf.contact ? ' (' + conf.contact + ')' : '') : 'dodaj to konto do użytkowników testowych w Google Cloud';
  const bladG = k => k === 'popup_closed' ? 'Okno Google zostało zamknięte przed końcem. Spróbuj jeszcze raz. Jeśli Google pokazało „Odmowa dostępu”, ' + doKogo() + '.'
    : k === 'popup_failed_to_open' ? 'Przeglądarka zablokowała okno Google. Pozwól tej stronie na wyskakujące okna i spróbuj jeszcze raz.'
    : k === 'access_denied' ? 'Bez zgody Google nie zapiszę danych na Dysku. Spróbuj jeszcze raz i kliknij „Zezwól”. Jeśli Google na to nie pozwala, ' + doKogo() + '.'
    : 'Logowanie Google nie powiodło się. Spróbuj ponownie za chwilę. (kod: ' + k + ')';
  async function getToken(prompt) { // wywołać bezpośrednio z kliknięcia
    if (!client) { // pierwszy wybór Dysku: skrypt Google pobieram dopiero teraz
      if (!conf.clientId) throw new Error('Najpierw wpisz Client ID w „Połączenie z Google”.');
      try { await init(); } catch (e) { throw noNet(); }
    }
    return new Promise((res, rej) => {
      client.callback = r => { if (r.error) rej(new Error(bladG(r.error))); else { token = r.access_token; keep(r.expires_in); res(); } };
      client.error_callback = e => rej(new Error(bladG(e.type)));
      const h = hintGet(); client.requestAccessToken(h ? { prompt: prompt ?? '', hint: h } : { prompt: prompt ?? '' });
    });
  }
  // retry: błąd przejściowy (brak sieci, chwilowa awaria Google) – aplikacja sama ponowi próbę
  const noNet = () => Object.assign(new Error('brak połączenia z internetem'), { retry: true });
  async function g(url, opt = {}, as = 'json') {
    let r; try { r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + token } }); } catch (e) { throw noNet(); }
    if (r.status === 429 || r.status >= 500) throw Object.assign(new Error('Dysk Google chwilowo nie odpowiada (błąd ' + r.status + ')'), { retry: true });
    if (r.status === 401) { forget(); $('#reauth').classList.remove('hidden'); if (window.armAutoSync) armAutoSync(); throw new Error('Sesja Google wygasła. Połącz się z Dyskiem jeszcze raz.'); }
    if (!r.ok) {
      const t = await r.text(); console.warn('Dysk Google', r.status, t.slice(0, 300));
      throw new Error(/storageQuotaExceeded/.test(t) ? 'Na Dysku Google brakuje miejsca. Zwolnij trochę i spróbuj ponownie, dane są bezpieczne na tym urządzeniu.'
        : r.status === 403 ? 'Google nie pozwala zapisać pliku na Dysku. Połącz się jeszcze raz i zaznacz zgodę na dostęp do plików aplikacji.'
        : r.status === 404 ? 'Nie widzę już pliku z danymi na Dysku. Sprawdź kosz Dysku Google i przywróć plik.' : 'Dysk Google nie przyjął danych. Spróbuj ponownie za chwilę. (kod: ' + r.status + ')');
    }
    return as === 'json' ? r.json() : as === 'buf' ? r.arrayBuffer() : r.text();
  }
  const qs = s => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  async function find(q, fields = 'files(id,name,mimeType,version,size)') {
    return (await g(API + '/files?pageSize=200&spaces=drive&fields=' + encodeURIComponent(fields) + '&q=' + encodeURIComponent(q))).files || [];
  }
  async function folder(name, parent) {
    const f = await find(`name='${qs(name)}' and '${parent}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    if (f[0]) return f[0].id;
    return (await g(API + '/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parent] }) })).id;
  }
  async function open() { ready = false; const t = await open0(); ready = true; return t; }
  async function open0() {
    if (conf.scope !== 'wide') {
      // przy dostępie „tylko pliki aplikacji” widać wyłącznie pliki utworzone przez aplikację – szukamy jej pliku z danymi
      const fs = (await find(`name='${DATA_FILE}' and trashed=false`, 'files(id,name,version,parents,modifiedTime)')).sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''));
      if (fs[0]) { fileId = fs[0].id; version = fs[0].version; ids.root = (fs[0].parents || [])[0] || await folder(conf.folder || 'Finanse', 'root'); return g(API + '/files/' + fs[0].id + '?alt=media', {}, 'text'); }
      ids.root = await folder(conf.folder || 'Finanse', 'root'); fileId = null; return null;
    }
    ids.root = await folder(conf.folder || 'Finanse', 'root');
    ids.inbox = await folder('Wyciagi', ids.root);
    ids.done = await folder('Zaimportowane', ids.inbox);
    const f = (await find(`name='${DATA_FILE}' and '${ids.root}' in parents and trashed=false`))[0];
    if (!f) { fileId = null; return null; }
    fileId = f.id; version = f.version;
    return g(API + '/files/' + f.id + '?alt=media', {}, 'text');
  }
  async function save(content, onConflict) {
    if (!token) throw new Error('Brak połączenia z Dyskiem');
    if (!fileId) {
      const b = 'df' + Math.random().toString(36).slice(2);
      const body = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: DATA_FILE, parents: [ids.root], mimeType: 'application/json' })}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${b}--`;
      ready = false; // gdy odpowiedź zginie po drodze, plik mógł już powstać – następna próba najpierw go poszuka, zamiast tworzyć drugi
      const r = await g(UP + '/files?uploadType=multipart&fields=id,version', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
      fileId = r.id; version = r.version; ready = true; return;
    }
    const meta = await g(API + '/files/' + fileId + '?fields=version');
    if (version && meta.version !== version) { // ktoś zapisał z innego urządzenia
      const remote = await g(API + '/files/' + fileId + '?alt=media', {}, 'text');
      content = await onConflict(remote);
    }
    const r = await g(UP + '/files/' + fileId + '?uploadType=media&fields=id,version', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: content });
    version = r.version;
  }
  async function inbox() {
    return find(`'${ids.inbox}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`);
  }
  async function readFile(f) {
    if (f.mimeType === 'application/vnd.google-apps.spreadsheet') return g(API + '/files/' + f.id + '/export?mimeType=text%2Fcsv', {}, 'buf');
    return g(API + '/files/' + f.id + '?alt=media', {}, 'buf');
  }
  async function done(f) {
    if (conf.after === 'trash') return g(API + '/files/' + f.id + '?fields=id', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' });
    return g(API + '/files/' + f.id + '?fields=id&addParents=' + ids.done + '&removeParents=' + ids.inbox, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  }
  // folder „Mieszkanie” (dokumenty czynszu, rozliczeń, rachunków) i jego „Archiwum”
  async function house() {
    if (!ids.root) ids.root = await folder(conf.folder || 'Finanse', 'root');
    ids.house = ids.house || await folder('Mieszkanie', ids.root); ids.houseDone = ids.houseDone || await folder('Archiwum', ids.house);
    return find(`'${ids.house}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`, 'files(id,name,mimeType,size,webViewLink)');
  }
  async function houseDone(f) { return g(API + '/files/' + f.id + '?fields=id&addParents=' + ids.houseDone + '&removeParents=' + ids.house, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' }); }
  return { init, chce: () => chce, getToken, restore, forget, keepOn, learnHint, open, save, inbox, readFile, done, house, houseDone, connected: () => !!token, ready: () => ready, hasClient: () => !!client };
})();

// ================= ZAPIS =================
let saveTimer = null, saving = false, again = false;
let unsaved = false; // ostatnich zmian nie ma ani na tym urządzeniu, ani na Dysku
function setUnsaved(on) {
  if (on && !unsaved) toast('Nie udało się zapisać zmian. Nie zamykaj aplikacji – pobierz kopię: Ustawienia → Kopia i hasło.', 12000);
  unsaved = on;
}
addEventListener('beforeunload', e => { if (unsaved) e.preventDefault(); });
// spójność między urządzeniami: stan z ostatniego zapisu/pobrania; przed zapisem i scaleniem oznaczam czasem zmiany z tego urządzenia
let syncBase = null;
const markLocal = () => { const R = syncRoot(); if (R && syncBase) { addPend(); DF.stamp(R, syncBase); } };
// zmiany, których Dysk jeszcze nie potwierdził: pendN – z poprzednich uruchomień (sama liczba), pend – z tego
let pend = new Set(), pendN = 0, notSent = false, retryT = null, retryN = 0;
const addPend = () => { for (const k of DF.changedKeys(ROOT || db, syncBase)) pend.add(k); };
const pendCount = () => pendN + pend.size;
const plZm = (n, one, few, many) => n + ' ' + (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? few : many);
const plTx = n => plZm(n, 'transakcja', 'transakcje', 'transakcji'), plTxB = n => plZm(n, 'transakcję', 'transakcje', 'transakcji'), plPoz = n => plZm(n, 'pozycja', 'pozycje', 'pozycji');
const waitTxt = () => { const n = pendCount(); return n ? plZm(n, 'zmiana czeka', 'zmiany czekają', 'zmian czeka') + ' na wysłanie na Dysk' : ''; };
function syncWait(e) { // stan, gdy zapis na Dysku się nie udał albo nie ma dostępu do Google
  if (!Drive.connected()) { const n = pendCount(); syncState(n ? plZm(n, 'zmiana nie jest', 'zmiany nie są', 'zmian nie jest') + ' jeszcze na Dysku' : 'Brak połączenia z Dyskiem'); $('#reauth').textContent = n ? 'Wyślij' : 'Połącz'; $('#reauth').classList.remove('hidden'); armAutoSync(); return; }
  $('#reauth').textContent = 'Ponów'; syncState((waitTxt() || 'Nie połączono z Dyskiem') + (e ? ' – ' + e.message : ''), true);
  if (e && e.retry) { clearTimeout(retryT); retryT = setTimeout(sendNow, [5, 15, 60, 300][Math.min(retryN++, 3)] * 1000); }
}
// wysyła zaległe zmiany bez udziału użytkownika – o ile dostęp do Google jest jeszcze ważny
async function sendNow() {
  clearTimeout(retryT); if (!key || !db || mode !== 'drive') return;
  if (!Drive.connected()) return syncWait();
  if (!Drive.ready()) return connectDrive(true);
  if (notSent) return flush();
}
addEventListener('online', () => {
  retryN = 0; if (Drive.chce() && !Drive.hasClient()) Drive.init().catch(() => {});
  clearTimeout(retryT); retryT = setTimeout(sendNow, 1500);
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && notSent) { retryN = 0; sendNow(); } });
const rebase = () => { const R = syncRoot(); syncBase = R ? DF.snapshot(R) : null; };
function persist() { if (db) DF.loanCapsReset(db); clearTimeout(saveTimer); syncState('Zapisywanie…'); saveTimer = setTimeout(flush, 1000); }
async function flush() {
  saveTimer = null;
  if (saving) { again = true; return; }
  saving = true; let onDev = false, onDrive = false, sent = null, sentN = 0;
  try {
    markLocal(); rebase();
    let blob = await DF.encrypt(syncRoot(), key, salt, keyIt);
    onDev = await Local.put(blob, pendCount());
    if (mode === 'drive') notSent = true;
    if (mode === 'drive' && !Drive.connected()) { syncWait(); if (!onDev) syncState('Nie zapisano – brak miejsca w przeglądarce. Połącz z Dyskiem', true); }
    else if (mode === 'drive' && !Drive.ready()) syncWait(Object.assign(new Error('łączę ponownie'), { retry: true }));
    else if (mode === 'drive') {
      sent = pend; sentN = pendN; pend = new Set(); pendN = 0; // zmiany zrobione w trakcie wysyłania liczą się już do następnego zapisu
      await Drive.save(blob, async remote => {
        const r = await DF.decrypt(remote, pw, keyCache);
        markLocal(); for (const k of pend) sent.add(k); pend = new Set(); adopt(DF.keepIds(ROOT, DF.merge(syncRoot(), r.db))); rebase(); render();
        return blob = await DF.encrypt(ROOT, key, salt, keyIt);
      });
      onDrive = true; sent = null; notSent = false; retryN = 0; clearTimeout(retryT); $('#reauth').classList.add('hidden');
      onDev = await Local.put(blob, pendCount());
      syncState('Zapisano na Dysku ' + new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }) + (onDev ? '' : ' · bez kopii na tym urządzeniu (brak miejsca)'));
    } else if (onDev) syncState('Zapisano na tym urządzeniu');
    else syncState('Nie zapisano – brak miejsca w przeglądarce', true);
  } catch (e) {
    if (sent) { for (const k of sent) pend.add(k); pendN += sentN; }
    if (mode === 'drive' && onDev) syncWait(e); else { if (mode === 'drive') syncWait(e); syncState('Nie zapisano – ' + e.message, true); }
  }
  saving = false; setUnsaved(!onDev && !onDrive);
  if (again) { again = false; flush(); }
}

// ================= ODBLOKOWANIE =================
$('#originTxt').textContent = $('#originTxt2').textContent = location.origin;
if (LITE) { if (BUILT_CID && !conf.clientId) conf.clientId = BUILT_CID; conf.scope = 'file'; }
$('#cfgClient').value = conf.clientId;
if (!conf.clientId) $('#cfgBox').open = true;
if (LITE && conf.clientId) $('#cfgBox').classList.add('hidden');
// skrypt logowania Google pobieram tylko wtedy, gdy ktoś zapisuje dane na Dysku
const initGoogle = () => Drive.init().catch(e => { $('#lockErr').textContent = e.message; });
if (!LITE) initGoogle();
$('#cfgSave').onclick = async () => {
  conf.clientId = $('#cfgClient').value.trim(); saveConf();
  try { await Drive.init(); $('#lockErr').textContent = ''; toast('Zapisano. Teraz wpisz hasło i otwórz z Dysku.'); } catch (e) { $('#lockErr').textContent = e.message; }
};

// Budżet domowy: gdy w tej przeglądarce nie ma jeszcze danych, najpierw pytam, czy ktoś zaczyna, czy ma już dane na Dysku
const MIN_HASLO = 12; let wejscie = '', ostTryb = 'drive'; // wejscie: '' – dane są na urządzeniu, 'witaj', 'nowe', 'mam'
function ustawWejscie(k) {
  wejscie = k; const h = (id, v) => $(id).classList.toggle('hidden', v), nowe = k === 'nowe', wit = k === 'witaj', lok = !k && ostTryb === 'local';
  h('#witaj', !wit); h('#lockInfo', wit || nowe); h('#lockForm', wit); h('#lockWroc', !nowe && k !== 'mam'); h('#pw2Wrap', !nowe); h('#pwUwaga', !nowe); h('#wTel', !nowe); h('#btnDriveO', !nowe); h('#btnLocalO', !nowe); h('#btnLocal', k === 'mam');
  $('#pwL').textContent = nowe ? `Wymyśl hasło (co najmniej ${MIN_HASLO} znaków)` : 'Hasło do danych'; $('#pw2L').textContent = 'Powtórz hasło'; $('#pw').autocomplete = nowe ? 'new-password' : 'current-password';
  $('#btnDrive').textContent = nowe ? 'Zapisuj na moim Dysku Google' : 'Otwórz z Dysku Google'; $('#btnLocal').textContent = nowe ? 'Zapisuj tylko na tym urządzeniu' : 'Otwórz z tego urządzenia';
  $('#btnDrive').classList.toggle('primary', !lok); $('#btnLocal').classList.toggle('primary', lok); $('#lockBtns').classList.toggle('nowe', nowe);
  krok(nowe ? 1 : 0); $('#lockErr').textContent = ''; $('#pw').value = $('#pw2').value = ''; $('#pokazPw1').checked = false; $('#pw').type = $('#pw2').type = 'password'; if (nowe || k === 'mam') $('#pw').focus();
}
// pierwszy raz: najpierw hasło, potem miejsce zapisu, żeby nie pytać o wszystko naraz
function krok(n) {
  const f = $('#lockForm'); f.dataset.krok = n || ''; $('#lockDalej').classList.toggle('hidden', n !== 1); $('#krokT').classList.toggle('hidden', n !== 2);
  if (n === 2) { $('#lockErr').textContent = ''; $('#krokT').focus(); }
}
$('#lockDalej').onclick = () => { $('#lockErr').textContent = ''; pw = $('#pw').value; if (needConfirm()) krok(2); };
if (LITE) {
  $('#wNowe').onclick = () => ustawWejscie('nowe'); $('#wMam').onclick = () => { ustawWejscie('mam'); initGoogle(); }; $('#lockWroc').onclick = () => { if ($('#lockForm').dataset.krok === '2' && !$('#lockErr').textContent) { krok(1); return $('#pw').focus(); } ustawWejscie('witaj'); $('#wNowe').focus(); };
  ostTryb = store.get('df-tryb') || 'drive';
  Local.get().then(l => { ustawWejscie(l.blob ? '' : 'witaj'); if (l.blob && ostTryb === 'drive') initGoogle(); }, () => ustawWejscie('witaj'));
}

async function startWith(text, newDb) {
  if (text) {
    const r = await DF.decrypt(text, pw); adopt(r.db); setKey(r.key, r.salt, r.it);
    if (r.it < DF.KDF_IT) { const s = crypto.getRandomValues(new Uint8Array(16)); setKey(await DF.deriveKey(pw, s, DF.KDF_IT), s, DF.KDF_IT); } // mocniejszy klucz przy najbliższym zapisie
  } else if (newDb) {
    const s = crypto.getRandomValues(new Uint8Array(16)); setKey(await DF.deriveKey(pw, s, DF.KDF_IT), s, DF.KDF_IT); adopt(DF.emptyDb());
  }
  // ewentualne zmiany zrobione offline na tym urządzeniu
  const L = await Local.get(); pend = new Set(); pendN = L.pend;
  if (text) for (const c0 of [L.blob, L.more]) if (c0 && c0 !== text) { try { const c = await DF.decrypt(c0, pw, keyCache); adopt(DF.keepIds(ROOT, DF.merge(syncRoot(), c.db))); } catch (e) {} }
  DF.migrate(db); rebase();
}

$('#lockForm').onsubmit = async e => { e.preventDefault(); if ($('#lockForm').dataset.krok === '1') return $('#lockDalej').click(); await unlock(LITE && !wejscie && ostTryb === 'local' ? 'local' : 'drive'); };
$('#btnLocal').onclick = () => unlock('local');
$('#pokazPw1').onchange = e => { $('#pw').type = $('#pw2').type = e.target.checked ? 'text' : 'password'; };

async function unlock(m) {
  const err = $('#lockErr'); err.textContent = '';
  pw = $('#pw').value; if (!pw) { err.textContent = 'Wpisz hasło.'; return; }
  if (wejscie === 'nowe' && !needConfirm()) return; // zanim otworzy się okno Google
  const tokenP = m === 'drive' ? Drive.getToken() : null; // musi być w tym samym kliknięciu
  const btn = m === 'drive' ? $('#btnDrive') : $('#btnLocal'), napis = btn.textContent; btn.disabled = true; btn.textContent = 'Otwieram…';
  try {
    if (m === 'drive') {
      await tokenP;
      const remote = await Drive.open();
      if (remote) try { await startWith(remote); } catch (e) { throw wejscie === 'nowe' ? new Error('Na tym Dysku są już dane Budżetu domowego z innym hasłem. Kliknij „Wróć”, wybierz „Mam już dane na Dysku Google” i wpisz tamto hasło.') : e; }
      else {
        const cached = (await Local.get()).blob;
        if (cached) await startWith(cached);
        else if (wejscie === 'mam') throw new Error('Na tym koncie Google nie ma danych Budżetu domowego. Spróbuj z innym kontem albo kliknij „Wróć” i zacznij pierwszy raz.');
        else { if (!needConfirm()) return; await startWith(null, true); }
      }
    } else {
      const cached = (await Local.get()).blob;
      if (cached) await startWith(cached);
      else { if (!needConfirm()) return; await startWith(null, true); }
    }
    mode = m; if (LITE) store.set('df-tryb', m);
    if ($('#trustChk').checked) { if (!(await Trust.save(+$('#trustDays').value))) toast('Ta przeglądarka nie pozwala zapamiętać urządzenia'); }
    openApp();
    persist();
    if (mode === 'drive') scanDrive(true);
  } catch (e2) { err.textContent = e2.message; }
  finally { btn.disabled = false; btn.textContent = napis; }
}
// automatyczna blokada: po bezczynności dane znikają z pamięci i ekranu (zaszyfrowany plik zostaje)
const IDLE_MS = 10 * 60e3; let lastAct = Date.now(), idleT = null;
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(ev => addEventListener(ev, () => { lastAct = Date.now(); }, { passive: true, capture: true }));
async function idleLock() {
  if (!db || Date.now() - lastAct < IDLE_MS) return;
  clearInterval(idleT); try { clearTimeout(saveTimer); await flush(); } catch (e) {}
  if (unsaved) { idleT = setInterval(idleLock, 30e3); return; } // blokada skasowałaby niezapisane zmiany – próbuję zapisać ponownie
  db = null; ROOT = null; who = 'me'; key = null; keyCache = null; pw = ''; $('#app').classList.add('hidden');
  location.reload();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') idleLock(); else if (saveTimer && key) { clearTimeout(saveTimer); saveTimer = null; flush(); } });
// zamknięcie karty/aplikacji: nie czekam sekundy na zapis
addEventListener('pagehide', () => { if (saveTimer && key) { clearTimeout(saveTimer); saveTimer = null; flush(); } });
function openApp() {
  clearInterval(idleT); lastAct = Date.now(); idleT = setInterval(idleLock, 30e3);
  $('#lock').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#drivePanel').classList.toggle('hidden', mode !== 'drive' || conf.scope !== 'wide');
  $('#inboxName').textContent = (conf.folder || 'Finanse') + '/Wyciagi';
  const months = Object.values(db.tx).map(DF.month).sort();
  if (months.length && !months.includes(ui.month)) ui.month = months[months.length - 1];
  $('#month').value = ui.month;
  swRecompute(); ui.month = curMonth(); wydReset(); show('start');
  takeShared();
  setTimeout(maybeIfkSync, 1500); setTimeout(maybeSwSync, 2200);
  if (LITE && !Object.keys(db.tx).length && !db.settings.wizard) setTimeout(startWizard, 400);
}
// Budżet domowy: kreator pierwszego uruchomienia – imię, dzień wypłaty, pierwszy wyciąg
function startWizard() {
  const done = () => { db.settings.wizard = 1; db.settings.upd = Date.now(); persist(); };
  dialog('Witaj w Budżecie domowym', `<p>Dwa krótkie pytania, potem wczytasz pierwszy wyciąg.</p>
    <label for="wzN">Twoje imię i nazwisko (tak jak w przelewach)</label><input id="wzN" placeholder="np. Anna Kowalska" value="${esc((db.settings.owners || []).join(', '))}">
    <p class="small mute opis">Dzięki temu przelewy między Twoimi kontami nie liczą się jako wydatki.</p>
    <label for="wzD">Dzień wypłaty, od 1 do 28 (opcjonalnie)</label><input id="wzD" type="number" min="1" max="28" inputmode="numeric" placeholder="np. 10">
    <p class="small mute opis">Ekran Plan pokaże rachunki do tego dnia. Możesz to zmienić w Ustawieniach.</p>`,
    [{ label: 'Dalej', primary: true, onClick: () => {
      const n = $('#wzN').value.split(',').map(x => x.trim()).filter(Boolean), d = parseInt($('#wzD').value);
      if ($('#wzD').value && !(d >= 1 && d <= 28)) { toast('Wpisz dzień od 1 do 28. Jeśli wypłata przychodzi później, wpisz 28.'); return false; }
      if (n.length) db.settings.owners = n;
      if (d >= 1 && d <= 28) db.settings.cycle = { day: d, mode: 'until' };
      done(); setTimeout(wizardImport, 200);
    } }, { label: 'Pomiń', onClick: () => { done(); } }]);
}
function wizardImport() {
  // Erste i mBank dają plik CSV na stronie, najwygodniej na komputerze: na telefonie od razu mówię, jak połączyć jedno z drugim
  const naTel = b => b === 'revolut' || !matchMedia('(pointer:coarse),(max-width:699px)').matches ? '' : mode === 'drive'
    ? '<p class="uwaga">Najłatwiej tak: otwórz tę aplikację na komputerze, wybierz „Mam już dane na Dysku Google” i tam wczytaj plik. Na telefonie zobaczysz wynik.</p>'
    : '<p class="uwaga">Twoje dane są tylko na tym telefonie. Plik z komputera trzeba tu przesłać, np. mailem do siebie. Wygodniej zapisywać na Dysku Google: wtedy wczytasz plik na komputerze, a wynik zobaczysz też tutaj.</p><button type="button" id="wzDysk" class="g12">Zapisuj na Dysku Google</button>';
  dialog('W jakim banku masz konto?', `<div class="splits" id="wzB">${Object.entries(BANKI).map(([k, [n]]) => `<button type="button" data-b="${k}" aria-pressed="false">${n}</button>`).join('')}<button type="button" data-b="" aria-pressed="false">Inny</button></div>
    <div id="wzI" aria-live="polite"><p class="small mute">Pokażę, jak pobrać z niego wyciąg.</p></div>`,
    [{ label: 'Mam już plik', primary: true, onClick: () => { show('imp'); setTimeout(() => $('#file').click(), 50); } }, { label: 'Później' }],
    r => r.querySelectorAll('[data-b]').forEach(b => b.onclick = () => {
      r.querySelectorAll('[data-b]').forEach(x => x.setAttribute('aria-pressed', x === b)); const x = BANKI[b.dataset.b];
      r.querySelector('#wzI').innerHTML = x ? `<ol class="small">${x[1]}</ol><p class="small mute">Najlepiej od razu kilka miesięcy wstecz. Potem wróć tutaj i wczytaj plik.</p>${naTel(b.dataset.b)}`
        : '<p>Wyciągów z innych banków jeszcze nie czytam. <b>Poproś osobę, od której masz tę aplikację, o dodanie Twojego banku.</b> Potrzebny będzie przykładowy wyciąg. Do tego czasu możesz dopisywać wydatki ręcznie albo wczytać wyciąg z drugiego konta, jeśli masz je w Erste, mBanku lub Revolucie.</p><button type="button" id="wzR">Dodaj wydatek ręcznie</button>';
      if (r.querySelector('#wzDysk')) r.querySelector('#wzDysk').onclick = () => { closeDlg(); setTimeout(() => show('set:dysk'), 0); };
      if (!x) r.querySelector('#wzR').onclick = () => { closeDlg(); setTimeout(() => manualDialog('me'), 0); };
    }));
}
// Zaufane urządzenie: otwórz od razu z zaszyfrowanej kopii na tym urządzeniu
async function autoUnlock() {
  const rec = await Trust.get(), L = await Local.get(), cached = L.blob;
  if (!rec) return;
  if (rec.exp < Date.now() || !cached) { await Trust.clear(); return; }
  try {
    const r = await DF.decrypt(cached, '', { key: rec.key, salt: rec.salt });
    if (L.more) { try { r.db = DF.merge(r.db, (await DF.decrypt(L.more, '', { key: rec.key, salt: rec.salt })).db); } catch (e) {} }
    DF.migrate(r.db); adopt(r.db); rebase(); pend = new Set(); pendN = L.pend; notSent = pendN > 0; setKey(rec.key, rec.saltBytes, rec.it); mode = rec.mode || 'drive';
    rec.exp = Date.now() + (rec.days || 30) * 864e5; Trust.put(rec); // termin liczony od ostatniego użycia
    openApp();
    Drive.keepOn(true);
    if (mode === 'drive') { if (Drive.restore()) connectDrive(true); else { syncWait(); if (!pendCount()) syncState('Połączę z Dyskiem po kliknięciu'); } }
  } catch (e) { await Trust.clear(); $('#lockErr').textContent = 'Zapamiętanie wygasło – wpisz hasło.'; }
}
// Jedno kliknięcie: logowanie Google (zwykle tylko mignie okienko), pobranie zmian, import wyciągów
let connecting = false;
async function connectDrive(silent) {
  if (connecting) return; connecting = true;
  const tp = silent === true ? Promise.resolve() : Drive.getToken('');
  try {
    await tp; syncState('Łączę z Dyskiem…');
    const remote = await Drive.open();
    if (remote) {
      let r;
      try { r = await DF.decrypt(remote, pw, keyCache); }
      catch (e) { await Trust.clear(); toast('Hasło zostało zmienione na innym urządzeniu – zaloguj się ponownie'); setTimeout(() => location.reload(), 2500); return; }
      markLocal(); adopt(DF.keepIds(ROOT, DF.merge(syncRoot(), r.db))); rebase();
    }
    $('#reauth').classList.add('hidden'); Drive.learnHint(); render(); await flush(); await scanDrive(true); if (window.scanHouse) scanHouse(true);
  } catch (e) { if (Drive.connected()) syncWait(e); else { syncWait(); if (!pendCount()) syncState(e.message, true); } $('#reauth').classList.remove('hidden'); }
  finally { connecting = false; }
}
function needConfirm() {
  if (pw.length < MIN_HASLO) { $('#lockErr').textContent = `Hasło jest za krótkie: ma ${pw.length} z ${MIN_HASLO} znaków. Dobre są trzy lub cztery przypadkowe słowa.`; $('#pw').focus(); return false; }
  const w = $('#pw2Wrap');
  if (w.classList.contains('hidden')) { w.classList.remove('hidden'); $('#lockErr').textContent = 'Nie znaleziono danych – tworzysz nową bazę. Powtórz hasło i kliknij jeszcze raz.'; $('#pw2').focus(); return false; }
  if ($('#pw2').value !== pw) { $('#lockErr').textContent = $('#pw2').value ? 'Hasła się różnią. Wpisz drugie jeszcze raz.' : 'Powtórz hasło w drugim polu.'; $('#pw2').focus(); return false; }
  return true;
}
$('#reauth').onclick = () => { autoArmed = false; connectDrive(); };
// Google wydaje dostęp tylko po kliknięciu – gdy go brak, pierwsze kliknięcie w aplikacji (dowolne) łączy z Dyskiem; okienko Google tylko mignie
let autoArmed = false;
function armAutoSync() { autoArmed = true; }
window.armAutoSync = armAutoSync;
addEventListener('click', e => {
  if (!autoArmed || !navigator.onLine || !key || mode !== 'drive' || Drive.connected() || e.target.closest('#reauth,#lock,dialog')) return;
  autoArmed = false; connectDrive();
}, true);
$('#lockBtn').onclick = async () => {
  try { clearTimeout(saveTimer); if (key) await flush(); } catch (e) {}
  const out = async () => { unsaved = false; Drive.forget(); await Trust.clear(); location.reload(); };
  if (!unsaved) return out();
  dialog('Zmiany nie są zapisane', '<p>Po wylogowaniu stracisz ostatnie zmiany. Najpierw pobierz kopię – wczytasz ją później w Ustawieniach.</p>',
    [{ label: 'Pobierz kopię', primary: true, onClick: () => $('#backup').click() }, { label: 'Wyloguj mimo to', onClick: out }, { label: 'Anuluj' }]);
};

// ================= IMPORT =================
// czyj to wyciąg? znane konto → jego właściciel; imię z wyciągu → osoba; inaczej pytam
function askPerson(name, p) {
  return new Promise(res => dialog('Czyj to wyciąg?', `<p><b>${esc(name)}</b><br><span class="small mute">${esc(p.bank === 'mbank' ? 'mBank' : p.bank === 'erste' ? 'Erste' : 'Revolut')}${p.owner ? ' · ' + esc(p.owner) : ''}</span></p>`,
    [{ label: 'Mój', primary: true, onClick: () => res('me') }, { label: pLabel(), onClick: () => res('p') }, { label: 'Pomiń plik', onClick: () => res(null) }]));
}
async function importBuffer(buf, name) {
  const text = DF.decode(buf);
  try {
    const p = DF.parseFile(text, name);
    if (!DF.pairOn(ROOT)) return DF.importParsed(db, p, name);
    syncRoot();
    const nm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
    const known = p.accounts.map(a => ROOT.accounts[a.id] || ROOT.accounts[a.id + '~p']).find(Boolean);
    const P = ROOT.people.p, pTok = nm(P.name + ' ' + ((ROOT.settings.partner || {}).name || '')).split(/\s+/).filter(w => w.length > 2), oTok = nm(p.owner);
    let target = known ? (ROOT.accounts[p.accounts[0].id + '~p'] ? 'p' : known.person === 'p' ? 'p' : 'me')
      : (oTok && (ROOT.settings.owners || []).some(o => nm(o).split(/\s+/).filter(w => w.length > 2).every(w => oTok.includes(w)))) ? 'me'
      : (oTok && pTok.length && pTok.filter(w => oTok.includes(w)).length >= 1) ? 'p' : await askPerson(name, p);
    if (!target) throw new Error('Pominięto plik ' + name);
    if (target === 'p') DF.tagParsedForP(p, ROOT);
    const v = target === who ? db : DF.personView(ROOT, target);
    const r = DF.importParsed(v, p, name);
    if (v !== db) { DF.syncView(ROOT, v); db = DF.personView(ROOT, who); }
    return { ...r, person: target };
  }
  catch (e) {
    if (!e.splitwise) throw e;
    if (DF.pairOn(ROOT) && who !== 'me') { syncRoot(); who = 'me'; db = DF.personView(ROOT, 'me'); renderWho(); toast('Splitwise rozliczam w widoku „Ja” – przełączyłem widok'); }
    const P = db.settings.partner || {}, s = db.settings.sw || {};
    const p = DF.parseSplitwise(text, { name, partner: ((P.name || '') + ' ' + (P.label || '')).split(/\s+/), swap: !!s.swap });
    return { sw: true, ...DF.swImportCsv(db, p, name), me: p.me, friend: p.friend };
  }
}
// Plik albo ZIP z wieloma wyciągami: każdy plik z archiwum importuję osobno
async function importAny(buf, name) {
  if (!DF.isZip(buf)) return [{ file: name, ...(await importBuffer(buf, name)) }];
  const out = [];
  for (const f of await DF.unzip(buf)) {
    try { out.push({ file: name + ' › ' + f.name, ...(await importBuffer(f.buf, f.name)) }); }
    catch (e) { out.push({ file: name + ' › ' + f.name, error: name + ' › ' + f.name + ': ' + e.message }); }
  }
  return out;
}
// Splitwise działa przez klucz API albo przez wczytany eksport CSV
const swOn = () => { const s = db.settings.sw || {}; return !!((s.key && s.friendId) || s.mode === 'csv'); };
// co dalej, gdy pliku nie da się odczytać
function zlyPlik(e) {
  if (!/Nie rozpoznano formatu/.test(e)) return '';
  if (/\.pdf\b/i.test(e)) return '<p style="margin:8px 0 0">To plik PDF. Pobierz ten sam wyciąg w formacie <b>CSV</b>. Niżej jest instrukcja dla każdego banku.</p>';
  return '<p style="margin:8px 0 0">Jeśli to wyciąg z jednego z tych banków, pobierz go jeszcze raz jako CSV i nie zmieniaj pliku w Excelu. Wyciągów z innych banków jeszcze nie czytam. O dodanie swojego poproś osobę, od której masz tę aplikację, a do tego czasu dopisuj wydatki ręcznie.</p><button type="button" data-reczny class="g10">Dodaj wydatek ręcznie</button>';
}
const BANK = b => b === 'erste' ? 'Erste' : b === 'mbank' ? 'mBank' : 'Revolut';
function showResults(res) {
  try { swRecompute(); } catch (e) {}
  const ok = res.filter(r => !r.error && !r.sw), nowe = ok.reduce((a, r) => a + r.added, 0), li = lastImport();
  $('#impResult').innerHTML = res.map(r => `<div class="panel small" style="margin-bottom:8px">${r.error ? '<b style="color:var(--accent)">Nie udało się wczytać pliku.</b> ' + esc(r.error) + zlyPlik(r.error) :
    r.sw ? `<b>${esc(r.file)}</b> – eksport ze Splitwise (${esc(r.me)} ↔ ${esc(r.friend)}): <b>${plPoz(r.n)}</b> z okresu ${fmtD(r.from)} – ${fmtD(r.to)}. Łączę z wyciągami od ${fmtD((db.settings.sw || {}).since)}.` :
    `<b>${esc(r.file)}</b> – ${esc(r.acc)}${r.person ? ' · ' + esc(r.person === 'p' ? pLabel() : 'Twój') : ''}: <b>${plZm(r.added, 'nowa transakcja', 'nowe transakcje', 'nowych transakcji')}</b>${r.dup ? `, ${plZm(r.dup, 'powtórkę', 'powtórki', 'powtórek')} pominięto` : ''}`}</div>`).join('')
    + (ok.length ? `<div class="wynik"><p><b>${nowe ? 'Gotowe.' : 'Nic nowego.'}</b> ${nowe ? `Mam dane do ${fmtD(li)}. Na Starcie sprawdź kategorie i rachunki.` : 'Te transakcje są już w aplikacji.'}</p><button type="button" class="primary" id="impStart">Przejdź do Startu</button></div>` : '');
  if ($('#impStart')) $('#impStart').onclick = () => show('start');
  $$('#impResult [data-reczny]').forEach(b => b.onclick = () => manualDialog('me'));
}
async function scanDrive(silent) {
  if (mode !== 'drive' || !Drive.connected()) return;
  if (conf.scope !== 'wide') { if (!silent) toast('Nie mam dostępu do folderu na Dysku. Wczytaj wyciąg przyciskiem „Wybierz plik” albo przez „Udostępnij” na telefonie.', 6000); return; }
  try {
    syncState('Sprawdzam folder Wyciagi…');
    const files = await Drive.inbox(); const res = [];
    for (const f of files) {
      try {
        const rs = await importAny(await Drive.readFile(f), f.name);
        db.importedFiles[f.id] = f.name; res.push(...rs);
        if (rs.every(r => !r.error)) await Drive.done(f); // ZIP z błędem zostaje w folderze – poprawione pliki można dograć
      } catch (e) { res.push({ file: f.name, error: f.name + ': ' + e.message }); }
    }
    if (res.length) { showResults(res); const n = res.reduce((a, r) => a + (r.added || 0), 0); toast(`Wczytano ${plZm(n, 'nową transakcję', 'nowe transakcje', 'nowych transakcji')} z ${plZm(res.length, 'pliku', 'plików', 'plików')}`); render(); persist(); }
    else { if (!silent) toast('Brak nowych plików w folderze Wyciagi'); syncState('Folder sprawdzony'); }
  } catch (e) { syncState(e.message, true); }
}
$('#scan').onclick = () => scanDrive(false);
async function importFiles(list) {
  const res = [];
  for (const f of list) { try { res.push(...(await importAny(await f.arrayBuffer(), f.name))); } catch (e) { res.push({ error: f.name + ': ' + e.message }); } }
  showResults(res); render(); persist();
}
$('#file').onchange = e => importFiles([...e.target.files]);
// pliki udostępnione z innej aplikacji (Android: „Udostępnij” → Finanse)
async function takeShared() {
  if (!('caches' in window)) return;
  let c, keys;
  try { c = await caches.open(NS + 'df-share'); keys = await c.keys(); } catch (e) { return; }
  if (location.search.includes('share=')) history.replaceState(null, '', location.pathname);
  if (!keys.length) return;
  const files = [], info = [];
  for (const k of keys) {
    try {
      const u = new URL(k.url), ts = +(u.pathname.split('/').pop().split('-')[0]) || 0, r = await c.match(k), b = await r.blob(), nm = decodeURIComponent(u.searchParams.get('name') || 'wyciag.csv');
      if (Date.now() - ts > 864e5 || b.size > 5e6 || files.length >= 5) continue; // stare, za duże albo za dużo – odrzucamy
      const f = new File([b], nm); let d = '';
      try { const ab = await b.arrayBuffer(); if (DF.isZip(ab)) { const zl = await DF.unzip(ab); throw Object.assign(new Error(), { zip: zl.length }); } const tx = DF.decode(ab); if (DF.isSplitwise(DF.parseCSV(tx))) throw Object.assign(new Error(), { sw: true }); const p = DF.parseFile(tx, nm), ds = p.tx.map(t => t.date).sort(); d = `${BANK(p.bank)} · ${plTx(p.tx.length)}${ds.length ? ' · ' + fmtD(ds[0]) + ' – ' + fmtD(ds[ds.length - 1]) : ''}`; }
      catch (e) { d = e.zip ? `ZIP · ${e.zip} ${e.zip === 1 ? 'plik' : e.zip < 5 ? 'pliki' : 'plików'}` : e.sw ? 'eksport ze Splitwise' : 'nierozpoznany format'; }
      files.push(f); info.push(`<li><b>${esc(nm)}</b> <span class="small mute">(${Math.round(b.size / 1024)} kB) · ${esc(d)}</span></li>`);
    } catch (e) {}
  }
  for (const k of keys) { try { await c.delete(k); } catch (e) {} }
  if (!files.length) return;
  // nic nie importuje się samo: plik mógł też przysłać obcy formularz z innej strony
  dialog('Udostępniony plik', `<p>Do aplikacji trafił plik do wczytania:</p><ul>${info.join('')}</ul><p class="note">Wczytaj go tylko wtedy, gdy przed chwilą trafił tu z Twojej aplikacji banku przez „Udostępnij”. Jeśli nie wiesz, skąd jest, odrzuć go.</p>`,
    [{ label: 'Wczytaj', primary: true, onClick: async () => { show('imp'); await importFiles(files); } }, { label: 'Odrzuć', onClick: () => toast('Odrzucono plik') }]);
}
const drop = $('#drop');
drop.ondragover = e => { e.preventDefault(); drop.classList.add('on'); };
drop.ondragleave = () => drop.classList.remove('on');
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('on'); importFiles([...e.dataTransfer.files]); };

// ================= WIDOKI =================
// Nawigacja: pięć ekranów głównych i Ustawienia; szczegóły są na stronach z przyciskiem „Wróć”. Treść ekranów głównych: ekrany.js
const GLOWNE = { start: 'Start', wyd: 'Wydatki', plan: 'Plan', maj: 'Majątek', ...(LITE ? {} : { mies: 'Dom' }), firma: 'Firma', ust: 'Ustawienia' };
// strona: [tytuł, ekran nadrzędny]
const STRONY = {
  tx: ['Transakcje', 'wyd'], rev: ['Do potwierdzenia', 'start'], sh: ['Wspólne wydatki', 'wyd'], imp: ['Wczytaj wyciąg', 'wyd'],
  fix: ['Stałe płatności', 'plan'], ...(LITE ? { mies: ['Liczniki', 'plan'] } : {}), loan: ['Kredyt', 'maj'], fak: ['Faktury i podatki', 'firma'],
  'set:kat': ['Kategorie', 'ust'], 'set:reg': ['Zasady przypisywania', 'ust'], 'set:konta': ['Moje konta', 'ust'], 'set:ty': ['Ty i Twój miesiąc', 'ust'], 'set:para': ['Wspólne wydatki', 'ust'],
  'set:dysk': ['Dysk Google', 'ust'], 'set:ifk': ['inFakt', 'ust'], 'set:sw': ['Splitwise', 'ust'], 'set:has': ['Kopia i hasło', 'ust'], 'set:pomoc': ['Pomoc', 'ust']
};
const SECS = [...Object.keys(GLOWNE), 'tx', 'sh', 'fix', 'mies', 'loan', 'fak', 'imp', 'set'].filter((s, i, a) => a.indexOf(s) === i);
ui.setPage = 'kat'; ui.page = 'start';
// części, które można wyłączyć w Ustawieniach (dane zostają). W Budżecie domowym nie ma firmy ani wspólnych wydatków
const mod = { get w() { return (db && db.settings.mod) || {}; }, get firma() { return !LITE && this.w.firma !== false; }, get wspolne() { return !LITE && this.w.wspolne !== false; },
  get kredyt() { return this.w.kredyt ?? (!LITE || Object.values(db.loans || {}).some(l => !l.deleted)); } };
function ustawMod(k, on) { db.settings.mod = { ...(db.settings.mod || {}), [k]: on }; db.settings.upd = Date.now(); persist(); render(); }
const podtytul = t => { $('#ekrS').textContent = t; };
let wydReset = () => {};
const widoki = { tx: renderTx, sh: renderShared, fix: renderFix, loan: renderLoan, imp: renderImp, fak: renderFirmTab,
  mies: () => { if (!LITE) podtytul('czynsz, media i liczniki'); renderMeters(todayIso()); if (window.renderHouse) renderHouse(); }, set: () => { renderSet(); if (ui.setPage === 'ifk') renderFirmTab(); } };
const rodzic = v => v === 'fix' && ui.fixScope === 'firma' ? 'firma' : GLOWNE[v] ? v : (STRONY[v] || [0, 'start'])[1];
function show(v, fromHistory) {
  if (!GLOWNE[v] && !STRONY[v]) v = 'start';
  if (rodzic(v) === 'firma' && !mod.firma) v = 'start';
  let sec = v;
  if (v === 'rev') { sec = 'tx'; ui.todo = true; ui.cats = new Set(); ui.limit = 150; $('#fScope').value = $('#fType').value = $('#fAcc').value = $('#fQ').value = ''; $('#fAll').checked = true; }
  if (v.startsWith('set:')) { sec = 'set'; ui.setPage = v.slice(4); }
  if (!fromHistory) navPush(v);
  ui.view = sec; ui.page = v;
  for (const s of SECS) $('#v-' + s).classList.toggle('hidden', s !== sec);
  render(); window.scrollTo(0, fromHistory && navScroll[navKl(history.state || { v })] || 0);
}
$$('nav.tabs button[data-v]').forEach(b => b.onclick = () => { if (b.dataset.v === 'wyd') { wydReset(); if (ui.view !== 'wyd') ui.month = curMonth(); } show(b.dataset.v); });
$('#gearBtn').onclick = () => show('ust');
$('#backBtn').onclick = () => { if ((history.state || {}).n > 0) history.back(); else show(rodzic(ui.page)); };
// lista z filtrami i zaznaczaniem wielu – zawsze zaczyna od czystych filtrów
function doFiltrow(scope, q) {
  for (const id of ['#fType', '#fAcc', '#fD1', '#fD2', '#fA1', '#fA2', '#fIb']) $(id).value = '';
  for (const id of ['#fAll', '#fOther', '#fShared']) $(id).checked = false;
  $('#fScope').value = scope || ''; $('#fQ').value = q || ''; $('#fAll').checked = !!q; ui.todo = false; ui.per = 'month'; ui.limit = 150; ui.picked = new Set();
  const g = ui.wGrp, inG = c => { const x = DF.groupOf(db, c); return x && x.name === g; };
  ui.cats = new Set(q || scope === 'firma' ? [] : ui.wCat ? [ui.wCat] : g ? db.categories.filter(c => !c.deleted && inG(c)).map(c => c.name) : []);
  show('tx');
}
// ---------- przycisk „wstecz” telefonu / przeglądarki ----------
// każdy widok i otwarte okno dialogowe to wpis w historii; „wstecz” zamyka okno albo wraca do poprzedniego widoku
const navScroll = {};
// otwarta kategoria, lista albo wyszukiwanie w Wydatkach też są krokiem „wstecz”; nazwy trzymam tylko w pamięci, w historii przeglądarki jest sam numer
const wPam = {}, wSeans = Math.random().toString(36).slice(2, 8); let wNr = 0;
const wStan = () => { if (!(ui.wGrp || ui.wList || (ui.wQ || '').trim())) return ''; const id = wSeans + ++wNr; wPam[id] = { wGrp: ui.wGrp, wCat: ui.wCat, wList: ui.wList, wQ: ui.wQ }; return id; };
const navKl = st => st.v + (st.w ? '#' : '');
function navWyd() { // wywołać po zmianie wyboru, przed przerysowaniem
  const st = history.state || {}; if (!st.df || st.v !== 'wyd' || st.dlg) return;
  const w = wStan();
  if (w && !st.w && !st.pod) { navScroll.wyd = window.scrollY; history.pushState({ df: 1, v: 'wyd', n: (st.n || 0) + 1, w, pod: 1 }, ''); }
  else if (w || st.w) history.replaceState({ ...st, w }, '');
}
function wydWstecz() { if ((history.state || {}).pod) history.back(); else { wydReset(); navWyd(); render(); } }
let dlgHist = false, skipPop = 0, pushAfterPop = false;
function navPush(v) {
  const st = history.state || {};
  const w = v === 'wyd' ? wStan() : '';
  if (st.df && st.v === v && !st.dlg) { if (w || st.w) history.replaceState({ ...st, w }, ''); return; }
  if (st.df && st.v) navScroll[navKl(st)] = window.scrollY;
  if (!st.df) history.replaceState({ df: 1, v, n: 0, w }, '');
  else history.pushState({ df: 1, v, n: (st.n || 0) + 1, w }, '');
}
function dlgPush() {
  if (dlgHist) return;
  dlgHist = true;
  if (skipPop) { pushAfterPop = true; return; }
  history.pushState({ ...(history.state || {}), df: 1, dlg: 1 }, '');
}
window.addEventListener('popstate', e => {
  if (skipPop) { skipPop--; if (pushAfterPop) { pushAfterPop = false; history.pushState({ ...(history.state || {}), df: 1, dlg: 1 }, ''); } return; }
  if (dlgHist && niezapisane()) { history.pushState({ ...(history.state || {}), df: 1, dlg: 1 }, ''); return; }
  if (dlgHist) { dlgHist = false; $('#dlg').classList.add('hidden'); dlgFokus(); return; }
  const st = e.state;
  if (st && st.df && st.v && !$('#app').classList.contains('hidden')) {
    const g = ui.wGrp; if (st.v === 'wyd') { wydReset(); Object.assign(ui, wPam[st.w] || {}); }
    show(st.v, true);
    if (st.v === 'wyd' && g && !ui.wGrp && bezFokusu()) { const b = $(`#v-wyd [data-g="${CSS.escape(g)}"]`); if (b) b.focus({ preventScroll: true }); }
  }
});
$('#addBtn').onclick = () => dialog('Dodaj', `<div class="wybor">
    <button data-a="imp"><b>Wyciąg z banku</b><small>plik CSV z Erste, mBanku lub Revoluta${mod.wspolne ? ' albo eksport ze Splitwise' : ''}</small></button>
    <button data-a="cash"><b>Wydatek albo wpływ</b><small>gotówka lub konto, którego nie wczytujesz</small></button>
    <button data-a="ra"><b>Rachunek do zapłaty</b><small>jednorazowy albo stały, z terminem</small></button>
    ${mod.wspolne ? `<button data-a="sh"><b>Wspólny wydatek</b><small>zapłacony przez ${esc(partnerLabel())} albo gotówką przez Ciebie</small></button>` : ''}
    <button data-a="mt"><b>Odczyt licznika</b><small>prąd, woda, gaz</small></button></div>`, [{ label: 'Zamknij' }], root => {
  root.querySelector('[data-a=imp]').onclick = () => { closeDlg(); show('imp'); };
  root.querySelector('[data-a=cash]').onclick = () => { closeDlg(); manualDialog('me'); };
  root.querySelector('[data-a=ra]').onclick = () => { closeDlg(); rachunekDialog(); };
  if (mod.wspolne) root.querySelector('[data-a=sh]').onclick = () => { closeDlg(); sharedDialog(); };
  root.querySelector('[data-a=mt]').onclick = () => { closeDlg(); const ms = Object.values(db.meters || {}).filter(x => !x.deleted);
    if (!ms.length) return meterDialog(null); if (ms.length === 1) return readingDialog(ms[0]);
    dialog('Który licznik?', ms.map(x => `<button style="width:100%;margin-bottom:8px" data-m="${esc(x.id)}">${esc(x.name)}</button>`).join(''), [{ label: 'Anuluj' }], r2 => r2.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { closeDlg(); readingDialog(db.meters[b.dataset.m]); })); };
});

// ---------- okres: miesiąc ze strzałkami albo własny zakres dat ----------
const isoD = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const monthEnd = m => isoD(new Date(+m.slice(0, 4), +m.slice(5), 0));
const fmtD = d => d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4);
function per() {
  if (ui.per === 'custom' && ui.from && ui.to && ui.from <= ui.to) return { from: ui.from, to: ui.to, label: fmtD(ui.from) + ' – ' + fmtD(ui.to), month: false };
  const r = mRange(ui.month);
  return { ...r, label: mPelny(ui.month) + (cycDay() > 1 ? ` (${fmtD(r.from).slice(0, 5)}–${fmtD(r.to).slice(0, 5)})` : ''), month: true };
}
const inP = p => t => t.date >= p.from && t.date <= p.to;
function syncPer() {
  const cala = $('#fAll').checked, custom = !cala && ui.per === 'custom';
  $('#perSel').value = cala ? 'all' : custom ? 'custom' : 'month'; $('#perSel').parentElement.dataset.per = $('#perSel').value;
  for (const id of ['#mPrev', '#month', '#mNext']) $(id).classList.toggle('hidden', custom || cala);
  $('#perCustom').classList.toggle('hidden', !custom);
  $('#month').value = ui.month;
  if (custom) { $('#pFrom').value = ui.from || ''; $('#pTo').value = ui.to || ''; }
}
const shiftMonth = k => { ui.month = prevM(ui.month, -k); ui.limit = 150; syncPer(); render(); };
$('#mPrev').onclick = () => shiftMonth(-1);
$('#mNext').onclick = () => shiftMonth(1);
$('#month').onchange = e => { ui.month = e.target.value || today(); ui.limit = 150; render(); };
$('#perSel').onchange = e => {
  const w = e.target.value; $('#fAll').checked = w === 'all'; ui.limit = 150; ui.per = w === 'custom' ? 'custom' : 'month';
  if (ui.per === 'custom' && !ui.from) { ui.from = ui.month + '-01'; ui.to = monthEnd(ui.month); }
  syncPer(); render();
};
$('#pFrom').onchange = e => { ui.from = e.target.value; render(); };
$('#pTo').onchange = e => { ui.to = e.target.value; render(); };

const allTx = () => Object.values(db.tx).filter(t => !t.deleted);
// do obliczeń: w widoku prywatnym także koszty firmy zapłacone z konta prywatnego (pomniejszają wypłaty z firmy, nie są wydatkiem)
const partnerLabel = () => (db.settings.partner || {}).label || (db.settings.partner || {}).name || 'druga osoba';
const pct = s => Math.round(s * 100) + '%';
const XF_TYPES = new Proxy({ unknown: 'do sprawdzenia' }, { get: (o, k) => k === 'unknown' ? o.unknown : k === 'exchange' ? 'wymiana walut' : DF.typeName(db, k) });
function render() {
  if (!db) return;
  DF.loanCapsReset(db); // podział wpłat na kredyt liczę od nowa po każdej zmianie danych
  document.body.classList.toggle('bez-firmy', !mod.firma); document.body.classList.toggle('bez-wspolnych', !mod.wspolne);
  const v = ui.page, g = rodzic(v), ae = document.activeElement, sek = $('#v-' + ui.view), fid = ae && sek.contains(ae) ? slad(ae) : '';
  $('#ekrT').textContent = GLOWNE[v] || STRONY[v][0]; document.title = $('#ekrT').textContent + ' – ' + NAZWA_APL; podtytul(v === 'fix' && ui.fixScope === 'firma' ? 'firma' : '');
  for (const b of $$('nav.tabs button[data-v]')) b.setAttribute('aria-current', b.dataset.v === g ? 'page' : 'false');
  $('#gearBtn').setAttribute('aria-current', g === 'ust' ? 'page' : 'false');
  $('#backBtn').classList.toggle('hidden', !!GLOWNE[v] && v !== 'ust'); $('#addBtn').classList.toggle('hidden', v !== 'wyd' && v !== 'start' && v !== 'plan'); $('#addBtn').classList.toggle('primary', v === 'wyd');
  syncPer(); renderWho(); widoki[ui.view](); paski();
  // synchronizacja w tle odświeża ekran – nie zabieram kursora z pola, w którym ktoś pisze
  if (fid && !ae.isConnected && bezFokusu()) fokusNa(fid);
}

// przyklejone paski nie mogą zasłaniać wybranego elementu ani otwieranej treści
function paski() {
  const tel = innerWidth < 900, pas = $(tel ? 'header.top' : 'nav.tabs'), g = getComputedStyle(pas).position === 'static' ? 0 : pas.offsetHeight, /* telefon poziomo: nagłówek się przewija */ dol = tel ? $('nav.tabs').offsetHeight : 0, gora = g + $('#bulk').offsetHeight, st = document.documentElement.style;
  st.setProperty('--hg', g + 'px'); st.setProperty('--sg', gora + 'px'); st.setProperty('--sd', dol + 'px'); return { gora, dol };
}
{ const o = new ResizeObserver(paski); for (const s of ['header.top', 'nav.tabs', '#bulk']) o.observe($(s)); addEventListener('resize', paski); }

// ---------- okno dialogowe ----------
function dialog(title, body, buttons, onMount) {
  if ($('#dlg').classList.contains('hidden')) { dlgOd = document.activeElement; dlgSl = slad(dlgOd); }
  $('#dlgT').textContent = title; dlgZm = dlgOstrz = false;
  $('#dlgB').innerHTML = body; $('#dlgErr').textContent = '';
  const box = $('#dlgBtns'); box.innerHTML = '';
  for (const b of buttons) {
    const el = document.createElement('button'); el.textContent = b.label; if (b.primary) el.className = 'primary'; else if (b.usun) el.className = 'usun';
    el.onclick = async () => {
      $('#dlgErr').textContent = ''; toast.ost = '';
      try { if (b.onClick && (await b.onClick()) === false) { if (toast.ost) dlgBlad(toast.ost); return; } closeDlg(); } catch (e) { dlgBlad(e.message); }
    };
    box.appendChild(el);
  }
  $('#dlg').classList.remove('hidden'); dlgPush();
  if (onMount) onMount($('#dlgB'));
  const f = $('#dlgB').querySelectorAll('input:not([type=checkbox]),select'), f1 = [...f].find(x => x.getClientRects().length); if (f1) f1.focus(); else $('#dlg .panel').focus({ preventScroll: true });
}
// wpisane dane nie giną od przypadkowego kliknięcia obok, Escape ani „wstecz”: za pierwszym razem pytam, za drugim zamykam
let dlgZm = false, dlgOstrz = false;
function niezapisane() {
  if (!dlgZm || dlgOstrz || $('#dlg').classList.contains('hidden')) return false;
  dlgOstrz = true; $('#dlgErr').textContent = 'Masz tu niezapisane zmiany. Zapisz je albo zamknij okno jeszcze raz, żeby je porzucić.'; return true;
}
$('#dlgB').addEventListener('input', () => { dlgZm = true; dlgOstrz = false; $('#dlgErr').textContent = ''; }); // komunikat znika, gdy ktoś poprawia dane
$('#dlgB').addEventListener('click', e => { if (e.target.closest('[aria-pressed]')) dlgZm = true; });
let dlgOd = null, dlgSl = ''; // element, z którego otwarto okno – po zamknięciu fokus tam wraca
// opis elementu, po którym znajdę jego odpowiednik po przerysowaniu ekranu
function slad(e) {
  if (!e || !e.closest) return ''; if (e.id) return '#' + CSS.escape(e.id);
  const s = e.closest('section[id^="v-"]'); if (!s) return '';
  const at = x => [...x.attributes].filter(y => y.name.startsWith('data-')).map(y => `[${y.name}="${CSS.escape(y.value)}"]`).join('');
  const w = at(e), r = e.parentElement.closest('[data-id],[data-k],[data-n],[data-gid]');
  return w || r ? `#${s.id} ${r ? at(r) + ' ' : ''}${e.localName}${e.classList[0] ? '.' + CSS.escape(e.classList[0]) : ''}${w}` : '';
}
const bezFokusu = () => { const x = document.activeElement; return !x || x === document.body || !!x.closest('#dlg'); };
const fokusNa = s => { const x = s && document.querySelector(s); if (x) x.focus({ preventScroll: true }); };
function dlgFokus() { const e = dlgOd, s = dlgSl; dlgOd = null; dlgSl = ''; if (e && e.isConnected) e.focus({ preventScroll: true }); else if (bezFokusu()) fokusNa(s); }
// komunikat na dole ekranu zasłaniałby przyciski okna, więc błąd pokazuję w oknie
function dlgBlad(m) {
  if ($('#dlg').classList.contains('hidden')) return toast(m);
  $('#toast').classList.add('hidden'); $('#dlgErr').textContent = m;
  const p = [...$('#dlgB').querySelectorAll('input:not([type=checkbox],[type=radio])')].filter(x => x.getClientRects().length); if (p.length === 1) p[0].focus();
}
$('#dlg').addEventListener('keydown', e => { // Enter w polu działa jak główny przycisk; w polu filtrującym podobne transakcje nie, bo zmieniłby wiele naraz
  if (e.key !== 'Enter' || e.isComposing || !e.target.matches('input:not([type=checkbox],[type=radio],[type=file],#simTxt)')) return;
  const b = $('#dlgBtns .primary'); if (b && !b.disabled && b.textContent !== 'Zamknij') { e.preventDefault(); b.click(); }
});
function closeDlg() { const bylo = !$('#dlg').classList.contains('hidden'); $('#dlg').classList.add('hidden'); if (bylo) dlgFokus(); if (dlgHist) { dlgHist = false; if (pushAfterPop) pushAfterPop = false; else { skipPop++; history.back(); } } }
$('#dlg').addEventListener('click', e => { if (e.target.id === 'dlg' && !niezapisane()) closeDlg(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (!niezapisane()) closeDlg(); return; }
  if (e.key !== 'Tab' || $('#dlg').classList.contains('hidden')) return;
  const p = $('#dlg .panel'), L = [...p.querySelectorAll('button,input,select,textarea,a[href],summary')].filter(x => !x.disabled && x.getClientRects().length); if (!L.length) return;
  const x = document.activeElement, i = L.indexOf(x);
  if (!p.contains(x) || (e.shiftKey ? i === 0 || x === p : i === L.length - 1)) { e.preventDefault(); (e.shiftKey ? L[L.length - 1] : L[0]).focus(); }
});

// skróty z Alt, więc nie przeszkadzają w pisaniu ani czytnikom ekranu; prawy Alt (polskie litery) wysyła też Ctrl i jest pomijany
document.addEventListener('keydown', e => {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.getModifierState('AltGraph') || !db || $('#app').classList.contains('hidden') || !$('#dlg').classList.contains('hidden')) return;
  const n = /^Digit([1-9])$/.exec(e.code), ek = n && $$('nav.tabs button[data-v]').filter(b => b.getClientRects().length)[n[1] - 1];
  if (ek) { e.preventDefault(); ek.click(); $('#ekrT').focus({ preventScroll: true }); }
  else if (e.code === 'KeyN') { e.preventDefault(); if ($('#addBtn').classList.contains('hidden')) show('wyd'); $('#addBtn').click(); }
  else if (e.code === 'KeyS') { e.preventDefault(); if (ui.page !== 'tx') show('wyd'); const p = $(ui.page === 'tx' ? '#fQ' : '#wSz'); if (p) p.focus(); }
});
$$('[data-idz]').forEach(b => b.onclick = () => { if (b.dataset.idz === 'tx') doFiltrow('', ''); else show(b.dataset.idz); });

// ---------- TRANSAKCJE ----------
const KORDER = ['exp', 'inc', 'sav', 'tr'];
const catsSorted = kind => db.categories.filter(c => c.kind === kind && !DF.LOCKED.includes(c.name)).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
function catOptions(sel, withEmpty, rodzaje = KORDER) {
  let s = withEmpty ? `<option value="">${esc(withEmpty)}</option>` : '';
  for (const k of rodzaje) for (const g of DF.groupList(db, k)) {
    const cs = catsSorted(k).filter(c => DF.groupOf(db, c).id === g.id); if (!cs.length) continue;
    s += `<optgroup label="${esc(DF.KIND_NAMES[k] + ' · ' + g.name)}">${cs.map(c => `<option${c.name === sel ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>`;
  }
  return s;
}
const xfDesc = t => (t.amount < 0 ? '→ ' : '← ') + t.xfer.name;
// propozycja = kategoria nadana automatycznie, jeszcze niezatwierdzona przez Ciebie
// 'fallback' = nie rozpoznałem, trafiło do „Inne…”: o to trzeba zapytać. W firmie to celowe „Przychód firmy” / „Firma: koszty”, więc nie pytam
const isTodo = t => !t.xfer && !t.manual && !t.ok && (['default', 'learned', 'similar', 'rule', 'fx'].includes(t.by) || (t.by === 'fallback' && t.scope !== 'firma'));
// jednorazowy nowy podział kategorii: podgląd na kopii, potem zastosowanie na pełnej bazie (z kopią zapasową)
function cats2026Dialog() {
  const prev = DF.cats2026(JSON.parse(JSON.stringify(syncRoot())));
  const rows = Object.entries(prev.moved).map(([to, from]) => [to, Object.values(from).reduce((a, b) => a + b, 0), from]).sort((a, b) => b[1] - a[1])
    .map(([to, n, from]) => `<tr><td><b>${esc(to)}</b><div class="small mute">${Object.entries(from).map(([f, k]) => esc(f) + ' ' + k).join(' · ')}${prev.samples[to] && prev.samples[to].length ? `<br>np. ${prev.samples[to].map(esc).join(', ')}` : ''}</div></td><td style="vertical-align:top;text-align:right">${n}</td></tr>`).join('');
  dialog('Nowy podział kategorii', `<p class="small">Grupy: <b>Mieszkanie</b> (Czynsz i media, Utrzymanie i remonty, Zakupy do domu), <b>Samochód i dojazdy</b> (Paliwo, Utrzymanie samochodu, Parking, Taksówki, Komunikacja i inne przejazdy), <b>Codzienne</b> (Zakupy spożywcze, Zakupy osobiste, Usługi osobiste, Zdrowie i sport, Zwierzęta, Subskrypcje), <b>Zobowiązania</b> (Kredyty, Podatki i urzędy, Ubezpieczenia). Przyjemności, Firma i Pozostałe zostają.</p>
    <p class="small">Zmieni kategorię <b>${prev.n}</b> transakcji. Przy kolejnych wyciągach: wydatki w obcej walucie → Podróże (poza subskrypcjami i firmą), Virgin 30–31 zł → Czynsz i media.</p>
    <div class="scroll" style="max-height:45vh"><table><thead><tr><th>Nowa kategoria · skąd</th><th class="dop">Liczba</th></tr></thead><tbody>${rows || '<tr><td colspan="2">Brak zmian</td></tr>'}</tbody></table></div>`,
    [{ label: 'Pobierz kopię i zastosuj', primary: true, onClick: () => applyCats2026(true) }, { label: 'Zastosuj bez kopii', onClick: () => applyCats2026(false) }, { label: 'Anuluj' }]);
}
async function applyCats2026(bk) {
  if (bk) await $('#backup').onclick();
  const R = syncRoot(), res = DF.cats2026(R);
  adopt(R); persist(); render(); renderSet(); toast(`Gotowe – nowy podział kategorii, zmieniono ${res.n} transakcji`, 4000);
}
// zatwierdzenie kategorii (jednej albo wielu) zawsze można cofnąć
function zatwierdz(ts, msg) {
  const zm = ts.filter(t => t && !t.xfer).map(t => [t, t.ok]); let n = 0; for (const [t] of zm) if (confirmTx(t)) n++;
  persist(); render();
  toast(msg || `Zatwierdzono: ${plTx(n)}`, 7000, () => { for (const [t0, ok] of zm) { const t = db.tx[t0.id] || t0; t.ok = ok; t.upd = Date.now(); } persist(); render(); });
}
const confirmTx = t => { if (t.xfer) return false; t.ok = true; t.upd = Date.now(); return true; };

function txBase() { // wszystkie filtry poza kategoriami
  const p = per(), fa = $('#fAcc');
  const keepA = fa.value;
  fa.innerHTML = '<option value="">Wszystkie konta</option>' + Object.values(db.accounts).map(a => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join(''); fa.value = keepA;
  const pq = DF.parseQuery($('#fQ').value, +ui.month.slice(0, 4)), sc = $('#fScope').value, ty = $('#fType').value, all = $('#fAll').checked, other = $('#fOther').checked, shared = $('#fShared').checked;
  const typeOk = t => !ty || (ty === 'xfer' ? !!t.xfer : !t.xfer && DF.kindOf(db, t.cat) === ty);
  const d1 = $('#fD1').value, d2 = $('#fD2').value, a1 = parseFloat($('#fA1').value), a2 = parseFloat($('#fA2').value), ib = $('#fIb').value.replace(/[^0-9]/g, '');
  const ownDates = !!(d1 || d2 || pq.date);
  txBase.info = { pq, ownDates, adv: [d1 || d2, !isNaN(a1) || !isNaN(a2), ib].filter(Boolean).length };
  const advOk = t => (!d1 || t.date >= d1) && (!d2 || t.date <= d2) && (isNaN(a1) || Math.abs(t.amount) >= a1 - 0.004) && (isNaN(a2) || Math.abs(t.amount) <= a2 + 0.004)
    && (!ib || ((t.cpAcc || '') + ' ' + ((db.accounts[t.acc] || {}).iban || '')).includes(ib));
  const anyQ = pq.text.length || pq.num.length || pq.acc.length || pq.amt || pq.date;
  return allTx().filter(t => (all || ownDates || inP(p)(t)) && advOk(t) && (!sc || t.scope === sc) && (!keepA || t.acc === keepA) && typeOk(t)
    && (!other || (/^Inne /.test(t.cat) && !t.xfer)) && (!shared || t.split != null || t.payer === 'partner')
    && (!anyQ || DF.matchQuery(db, t, pq, DF.norm(t.title + ' ' + t.cp + ' ' + DF.label(t) + ' ' + (t.note || '') + ' ' + t.cat))));
}
function renderTree(base) {
  const cnt = {}, todoN = base.filter(isTodo).length;
  for (const t of base) if (!t.xfer) cnt[t.cat] = (cnt[t.cat] || 0) + 1;
  const sel = ui.cats, box = (attr, on, mixed) => `<input type="checkbox" ${attr}${on ? ' checked' : ''}${mixed ? ' data-mixed="1"' : ''}>`;
  let s = `<label class="ti sp">${box('data-s="todo"', ui.todo)} Do potwierdzenia<span class="n">${todoN}</span></label>`;
  for (const k of KORDER) {
    const kc = catsSorted(k); if (!kc.length) continue;
    const kOn = kc.filter(c => sel.has(c.name)).length, kN = kc.reduce((a, c) => a + (cnt[c.name] || 0), 0);
    const kClosed = treeClosed.has('k:' + k);
    s += `<div class="tr k"><button class="tw" data-tw="k:${k}" aria-expanded="${!kClosed}" aria-label="${kClosed ? 'Rozwiń' : 'Zwiń'} ${esc(DF.KIND_NAMES[k])}">${kClosed ? '▸' : '▾'}</button><label class="ti k${kN ? '' : ' z'}">${box(`data-k="${k}"`, kOn === kc.length, kOn && kOn < kc.length)} ${esc(DF.KIND_NAMES[k])}<span class="n">${kN}</span></label></div>`;
    if (kClosed) continue;
    for (const g of DF.groupList(db, k)) {
      const gc = kc.filter(c => DF.groupOf(db, c).id === g.id); if (!gc.length) continue;
      const gOn = gc.filter(c => sel.has(c.name)).length, gN = gc.reduce((a, c) => a + (cnt[c.name] || 0), 0), gClosed = treeClosed.has('g:' + g.id);
      s += `<div class="tr g"><button class="tw" data-tw="g:${esc(g.id)}" aria-expanded="${!gClosed}" aria-label="${gClosed ? 'Rozwiń' : 'Zwiń'} ${esc(g.name)}">${gClosed ? '▸' : '▾'}</button><label class="ti g${gN ? '' : ' z'}">${box(`data-g="${esc(g.id)}"`, gOn === gc.length, gOn && gOn < gc.length)} ${esc(g.name)}<span class="n">${gN}</span></label></div>`;
      if (gClosed) continue;
      for (const c of gc) s += `<label class="ti c${cnt[c.name] ? '' : ' z'}">${box(`data-c="${esc(c.name)}"`, sel.has(c.name))} ${esc(c.name)}<span class="n">${cnt[c.name] || 0}</span></label>`;
    }
  }
  s += (sel.size || ui.todo) ? `<p class="tclr"><button class="link" id="treeClr">Wyczyść filtr kategorii</button></p>` : '';
  { const f = $('#treeFold'), t = treeClosed.size ? 'Rozwiń wszystkie kategorie' : 'Zwiń wszystkie kategorie'; f.textContent = treeClosed.size ? '⊞' : '⊟'; f.title = t; f.setAttribute('aria-label', t); }
  $('#catTree').innerHTML = s;
  $('#treeSum').textContent = sel.size ? `Kategorie (${sel.size} zaznaczonych)` : 'Kategorie';
  $$('#catTree input[data-mixed]').forEach(i => i.indeterminate = true);
  const toggle = (names, on) => { for (const n of names) on ? sel.add(n) : sel.delete(n); ui.limit = 150; renderTx(); };
  $$('#catTree input').forEach(i => i.onchange = () => {
    if (i.dataset.s) { ui.todo = i.checked; ui.limit = 150; return renderTx(); }
    if (i.dataset.c) return toggle([i.dataset.c], i.checked);
    const names = i.dataset.k ? catsSorted(i.dataset.k).map(c => c.name) : db.categories.filter(c => !DF.LOCKED.includes(c.name) && DF.groupOf(db, c).id === i.dataset.g).map(c => c.name);
    toggle(names, i.checked);
  });
  const clr = $('#treeClr'); if (clr) clr.onclick = () => { ui.cats = new Set(); ui.todo = false; renderTx(); };
  $$('#catTree [data-tw]').forEach(b => b.onclick = () => { const k = b.dataset.tw; treeClosed.has(k) ? treeClosed.delete(k) : treeClosed.add(k); saveTree(); renderTree(base); });
  $('#treeFold').onclick = () => { if (treeClosed.size) treeClosed.clear(); else for (const k of KORDER) for (const g of DF.groupList(db, k)) treeClosed.add('g:' + g.id); saveTree(); renderTree(base); };
}
// zwinięte rodzaje i typy w drzewie kategorii – zapamiętane na tym urządzeniu
const treeClosed = new Set((() => { try { return JSON.parse(store.get('df-tree') || '[]'); } catch (e) { return []; } })());
function saveTree() { store.set('df-tree', JSON.stringify([...treeClosed])); }
// opis z banku bez tego, co już widać w wierszu: nazwy odbiorcy, daty i formułek o karcie. Pełny tekst jest w szczegółach
function krotkiOpis(t) {
  const s = (t.title || '').replace(/zakup przy użyciu karty( w kraju| za granicą)?|płatność kartą( nr)?( [\dx*]{4,})?|data transakcji:?\s*[\d.-]+|transakcja nierozliczona/gi, ' ').replace(/\s+/g, ' ').trim(), n = x => DF.norm(x).replace(/[^a-z0-9]+/g, ' ').trim(), a = n(s), b = n(DF.label(t));
  return !a || b.includes(a) ? '' : a.startsWith(b + ' ') && s.toLowerCase().startsWith(DF.label(t).toLowerCase()) ? s.slice(DF.label(t).length).replace(/^[\s,.·-]+/, '') : s;
}
let lastList = [];
function renderTx() {
  syncPer();
  const p = per(), base = txBase(), all = $('#fAll').checked, other = $('#fOther').checked, ty = $('#fType').value, sc = $('#fScope').value;
  renderTree(base);
  let list = base.filter(t => (!ui.cats.size || (!t.xfer && ui.cats.has(t.cat))) && (!ui.todo || isTodo(t)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  if (other || ui.todo) { // najpierw odbiorcy z największą liczbą transakcji – jedna decyzja porządkuje najwięcej
    const k = t => t.cpAcc || DF.merchantKey(t) || DF.label(t), cnt = {};
    for (const t of list) cnt[k(t)] = (cnt[k(t)] || 0) + 1;
    list.sort((a, b) => cnt[k(b)] - cnt[k(a)] || k(a).localeCompare(k(b)) || b.date.localeCompare(a.date));
  }
  lastList = list;
  const s = DF.summary(db, list, 'cash', sc || 'all');
  const moved = list.reduce((a, t) => a + (t.amount < 0 ? -DF.pln(db, t) : 0), 0);
  const inf = txBase.info || {}, pq = inf.pq || {};
  const rng = pq.date ? fmtD(pq.date[0]) + (pq.date[1] !== pq.date[0] ? ' – ' + fmtD(pq.date[1]) : '') : ($('#fD1').value || $('#fD2').value) ? ($('#fD1').value ? fmtD($('#fD1').value) : '…') + ' – ' + ($('#fD2').value ? fmtD($('#fD2').value) : '…') : all ? 'cała historia' : p.label;
  $('#txSum').innerHTML = `<span>${plTx(list.length)} · ${esc(rng)}</span>`;
  $('#txTot').innerHTML = txTotals(list, sc, ty); $('#txTot').classList.toggle('pelne', !!ui.txSumy);
  { const b = $('#txTot .wsu'); if (b) b.onclick = () => { ui.txSumy = !ui.txSumy; $('#txTot').classList.toggle('pelne', ui.txSumy); b.setAttribute('aria-expanded', ui.txSumy); b.textContent = ui.txSumy ? 'Mniej' : 'Więcej'; }; }
  const hint = [];
  if (pq.amt) hint.push('kwota ' + (pq.amt[1] === Infinity ? 'od ' + zl2.format(pq.amt[0]) : pq.amt[0] === 0 ? 'do ' + zl2.format(pq.amt[1]) : Math.abs(pq.amt[1] - pq.amt[0]) < 0.02 ? zl2.format(pq.amt[0]) : zl2.format(pq.amt[0]) + ' – ' + zl2.format(pq.amt[1])));
  if (pq.date) hint.push('data ' + rng);
  if (pq.acc && pq.acc.length) hint.push('rachunek zawiera ' + pq.acc.join(', '));
  if (pq.num && pq.num.length) hint.push(pq.num.map(n => n + ' = kwota' + (String(n).length >= 4 ? ', końcówka rachunku' : '') + ' lub tekst').join('; '));
  if (pq.text && pq.text.length) hint.push('tekst: ' + pq.text.join(' '));
  $('#qHint').textContent = $('#fQ').value.trim() ? 'Szukam: ' + hint.join(' · ') : '';
  $('#advN').textContent = inf.adv ? ' (' + inf.adv + ' aktywne)' : '';
  ui.invMap = db.infakt && db.infakt.inv ? DF.matchInvoices(db).byTx : null;
  $('#txList').innerHTML = list.length ? list.slice(0, ui.limit).map(t => {
    const acc = db.accounts[t.acc] || {}, k = DF.kindOf(db, t.cat), todo = isTodo(t), on = ui.picked.has(t.id);
    const fv = (ui.invMap || {})[t.id];
    const chips = (fv ? fv.map(f => `<span class="chip fv" title="Faktura z inFaktu (dopasowana: ${esc(f.how)})">FV ${esc(f.number)}</span>`).join('') : '') + (t.payer === 'partner' ? `<span class="chip sh">płaci ${esc(partnerLabel())}</span>` : '') + (t.split != null ? `<span class="chip sh">wspólne · Twoje ${pct(t.split)}</span>` : '') + (t.sw ? '<span class="chip swc" title="Połączone ze Splitwise">Splitwise</span>' : '') + (t.amount > 0 && k === 'exp' && !t.xfer ? '<span class="chip sh" title="Wpływ w kategorii wydatku – zmniejsza wydatki tej kategorii">zwrot · obniża wydatki</span>' : '');
    const mine = t.split != null || t.payer === 'partner' ? `<small>Twoje: ${money(t.amount * (t.split ?? 0.5), t.cur)}</small>` : '';
    const what = (todo ? `<button class="chip ok" data-ok title="Kategoria nadana automatycznie${t.by === 'learned' ? ' (nauczona z Twoich decyzji)' : t.by === 'rule' ? ' (z zapamiętanej zasady)' : ''} – kliknij, aby zatwierdzić">propozycja ✓</button><span class="chip pr">propozycja</span> ` : '') + esc([t.note, krotkiOpis(t)].filter(Boolean).join(' · '));
    const mid = t.xfer ? `<span class="xf${t.xfer.review ? ' rv' : ''}" title="Przelew między Twoimi kontami">${esc(xfDesc(t))}${t.xfer.review ? ' · sprawdź' : ''}</span>${LITE ? '' : '<span></span>'}` :
      `<select aria-label="Kategoria"${todo ? ' class="todo" title="Propozycja – zmień albo zatwierdź"' : ''}><option selected>${esc(t.cat)}</option></select>${todo ? `<button class="okm" data-ok aria-label="Zatwierdź kategorię ${esc(t.cat)}">OK</button>` : ''}
      ${LITE ? '' : `<button class="sc${t.scope === 'firma' ? ' f' : ''}" title="Prywatne / firma" aria-label="Zakres: ${t.scope}">${t.scope === 'firma' ? 'F' : 'P'}</button>`}`;
    return `<div class="tx${t.xfer || k === 'tr' ? ' tr' : ''}${on ? ' on' : ''}" data-id="${esc(t.id)}">
      <label class="pkl"><input type="checkbox" class="pk" aria-label="Zaznacz: ${esc(DF.label(t))}"${on ? ' checked' : ''}></label>
      <span class="dt small mute">${esc(fmtD(t.date))}</span>
      <div class="wh"><button class="whb" title="Szczegóły, podział, notatka"><div class="who">${esc(DF.label(t))}<span class="chip">${esc(acc.name || '')}</span>${chips}</div></button>${what ? `<div class="what">${what}</div>` : ''}</div>
      ${mid}
      <span class="a num ${t.amount > 0 ? 'pos' : 'neg'}">${money(t.amount, t.cur)}${mine}</span></div>`;
  }).join('') : `<p class="mute" style="padding:14px 0">${allTx().length ? 'Brak transakcji dla tych filtrów.' : 'Nie ma jeszcze transakcji. Pojawią się po wczytaniu wyciągu.'}</p>`;
  $('#more').classList.toggle('hidden', list.length <= ui.limit);
  $$('#txList .tx').forEach(row => {
    const t = db.tx[row.dataset.id];
    const sel = row.querySelector('select'); if (sel) sel.onchange = e => { const v = e.target.value; e.target.value = t.cat; changeCat(t, v); }; // do zatwierdzenia na liście zostaje poprzednia kategoria
    const scb = row.querySelector('.sc'); if (scb) scb.onclick = () => { t.scope = t.scope === 'firma' ? 'prywatne' : 'firma'; t.manual = true; t.upd = Date.now(); persist(); renderTx(); };
    row.querySelector('.wh').onclick = e => { if (!e.target.closest('[data-ok]')) txDialog(t); };
    for (const okb of row.querySelectorAll('[data-ok]')) okb.onclick = () => zatwierdz([t], 'Zatwierdzono: ' + t.cat);
    row.querySelector('.pk').onchange = e => { e.target.checked ? ui.picked.add(t.id) : ui.picked.delete(t.id); row.classList.toggle('on', e.target.checked); renderBulk(); };
    if (isTodo(t)) bindSwipe(row, () => zatwierdz([t], 'Zatwierdzono: ' + t.cat), () => txDialog(t));
  });
  renderBulk();
}
function txTotals(list, sc, ty) {
  if (!list.length) return '';
  if (ty === 'xfer') { const out = list.reduce((a, t) => a + (t.amount < 0 ? -DF.pln(db, t) : 0), 0), inn = list.reduce((a, t) => a + (t.amount > 0 ? DF.pln(db, t) : 0), 0); return `<span>wysłane <b>${zl0.format(out)}</b></span><span>otrzymane <b>${zl0.format(inn)}</b></span>`; }
  const s = DF.summary(db, list, 'cash', sc || 'all'), net = s.inc - s.exp - s.over;
  const exps = list.filter(t => !t.xfer && DF.overpay(db, t) < 1 && t.amount < 0 && DF.kindOf(db, t.cat) === 'exp');
  const wyd = t => -DF.pln(db, t) * (1 - DF.overpay(db, t)), avg = exps.length ? exps.reduce((a, t) => a + wyd(t), 0) / exps.length : 0, mx = exps.length ? Math.max(...exps.map(wyd)) : 0;
  const raw = list.reduce((a, t) => a + DF.pln(db, t), 0);
  return `<span>wpływy <b class="num">${zl2.format(s.inc)}</b></span><span>wydatki <b class="num">${zl2.format(s.exp)}</b></span>${s.over >= 0.005 ? `<span>nadpłaty kredytu <b class="num">${zl2.format(s.over)}</b></span>` : ''}<span title="Wpływy minus wydatki${s.over >= 0.005 ? ' i nadpłaty kredytu' : ''}. To nie stan konta.">różnica <b class="num ${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : '−'}${zl2.format(Math.abs(net))}</b></span>` +
    (exps.length || Math.abs(raw - net) > 0.5 ? `<button type="button" class="link wsu" aria-expanded="${!!ui.txSumy}">${ui.txSumy ? 'Mniej' : 'Więcej'}</button>` : '') +
    (exps.length ? `<span class="dod">średni wydatek <b class="num">${zl2.format(avg)}</b></span><span class="dod">największy <b class="num">${zl2.format(mx)}</b></span>` : '') +
    (Math.abs(raw - net) > 0.5 ? `<span class="dod" title="Suma wszystkich kwot z listy, także przelewów między Twoimi kontami i pozycji pomijanych">suma kwot z listy <b class="num">${zl2.format(raw)}</b></span>` : '');
}
function renderBulk() {
  const ids = new Set(lastList.map(t => t.id));
  for (const id of [...ui.picked]) if (!ids.has(id)) ui.picked.delete(id); // zaznaczenie dotyczy tylko widocznej listy
  const n = ui.picked.size;
  $('#bulk').classList.toggle('hidden', !n);
  $('#bulkN').textContent = n;
  if (n) { let inn = 0, out = 0; for (const id of ui.picked) { const t = db.tx[id]; if (!t) continue; const v = DF.pln(db, t); if (v > 0) inn += v; else out -= v; }
    $('#bulkSum').innerHTML = `Suma zaznaczonych: wpływy <b>${zl2.format(inn)}</b> · wydatki <b>${zl2.format(out)}</b> · różnica <b>${inn - out >= 0 ? '+' : '−'}${zl2.format(Math.abs(inn - out))}</b>`; }
  const sa = $('#selAll'); sa.checked = n > 0 && n === lastList.length; sa.indeterminate = n > 0 && n < lastList.length;
  if (n && !$('#bulkCat').options.length) $('#bulkCat').innerHTML = catOptions('', 'Wybierz kategorię…');
  paski();
}
$('#selAll').onchange = e => { ui.picked = e.target.checked ? new Set(lastList.map(t => t.id)) : new Set(); renderTx(); };
$('#bulkClr').onclick = () => { ui.picked = new Set(); renderTx(); };
function bulkApply() {
  try {
    const cat = $('#bulkCat').value; if (!cat) { toast('Wybierz kategorię z listy'); return; }
    const c = DF.catOf(db, cat); let n = 0, skip = 0; const before = [];
    for (const id of ui.picked) {
      const t = db.tx[id]; if (!t) continue;
      if (t.xfer) { skip++; continue; }
      before.push([t, { cat: t.cat, manual: t.manual, by: t.by, ok: t.ok, scope: t.scope }]);
      t.cat = cat; t.manual = true; t.by = 'manual'; t.ok = true; if (c && c.scope) t.scope = c.scope; t.upd = Date.now(); n++;
    }
    ui.picked = new Set(); $('#bulkCat').innerHTML = ''; persist(); render();
    const msg = `Zmieniono kategorię ${n} transakcji na „${cat}”` + (skip ? ` · pominięto przelewy między kontami: ${skip}` : '');
    toast(msg, 15000, () => { for (const [t0, o] of before) { const t = db.tx[t0.id] || t0; Object.assign(t, o); t.upd = Date.now(); } persist(); render(); toast('Cofnięto zmianę kategorii'); });
    if (bezFokusu()) $('#selAll').focus({ preventScroll: true });
  } catch (e) { console.error(e); toast('Nie udało się zmienić kategorii. Spróbuj jeszcze raz. (' + e.message + ')'); }
}
$('#bulkSet').onclick = bulkApply;
$('#bulkOk').onclick = () => {
  const ts = [...ui.picked].map(id => db.tx[id]); ui.picked = new Set(); zatwierdz(ts);
};
$('#advClr').onclick = () => { for (const id of ['#fD1', '#fD2', '#fA1', '#fA2', '#fIb']) $(id).value = ''; ui.limit = 150; renderTx(); };
['#fQ', '#fScope', '#fType', '#fAll', '#fOther', '#fShared', '#fAcc', '#fD1', '#fD2', '#fA1', '#fA2', '#fIb'].forEach(s => $(s).addEventListener('input', () => { ui.limit = 150; renderTx(); }));
// na szerokim ekranie drzewo jest zawsze otwarte (nie ma czym go otworzyć), na wąskim zwinięte
{ const w = matchMedia('(max-width:899px)'), f = () => { $('#treeBox').open = !w.matches; }; f(); w.addEventListener('change', f); }
$('#more').onclick = () => { ui.limit += 300; renderTx(); };
// pełną listę kategorii wstawiam dopiero, gdy ktoś sięga po pole – przy setkach wierszy to najwięcej elementów strony
for (const ev of ['pointerdown', 'focusin']) $('#txList').addEventListener(ev, e => { const s = e.target.closest('select'); if (s && s.options.length < 2) s.innerHTML = catOptions(s.value); });

// Zmiana kategorii: podgląd podobnych z polami wyboru i opcjonalnym warunkiem
function similarList(t, rk, cat) { return allTx().filter(x => x !== t && !x.xfer && (x.amount < 0) === (t.amount < 0) && DF.matchesKey(x, rk) && x.cat !== cat && !(x.manual && x.by === 'manual')); }
const txNorm = x => DF.norm([x.title, x.cp, x.type].filter(Boolean).join(' '));
function simHtml(similar, off) {
  return `<label for="simTxt" class="simtxt">Tylko gdy opis zawiera (opcjonalnie)</label><input id="simTxt" placeholder="np. prezent, paliwo, faktura">
    <p class="small mute opis">Sklep albo numer rachunku nie zawsze wystarcza – wpisz słowo z tytułu, a zasada zadziała tylko dla takich transakcji.</p>` +
    (!similar.length ? '<p class="small mute">Brak innych podobnych transakcji.</p>' :
    `<p class="small" id="simHead">Podobne transakcje (${similar.length}) – odznacz te, które nie pasują:</p><div class="simlist">${similar.slice(0, 150).map(x =>
    `<label class="sim" data-t="${esc(txNorm(x))}"><input type="checkbox" data-id="${esc(x.id)}"${off ? '' : ' checked'}><span class="small mute">${esc(fmtD(x.date))}</span><span class="nm">${esc(DF.label(x))}<small>${esc(x.cat)} · ${esc(x.title.slice(0, 60))}</small></span><b class="num">${esc(money(x.amount, x.cur))}</b></label>`).join('')}</div>` +
    (similar.length > 150 ? `<p class="small mute">Pokazuję pierwsze 150. Zmienię też pozostałe (${similar.length - 150}).</p>` : ''));
}
function bindSim(similar) {
  const inp = $('#simTxt'); if (!inp) return;
  inp.oninput = () => {
    const q = DF.norm(inp.value); let n = 0;
    $$('#dlgB .sim').forEach(l => { const on = !q || l.dataset.t.includes(q); l.classList.toggle('hidden', !on); if (on) n++; });
    const hd = $('#simHead'); if (hd) hd.textContent = q ? `Pasujące do „${inp.value.trim()}” (${n} z ${similar.length}):` : `Podobne transakcje (${similar.length}) – odznacz te, które nie pasują:`;
  };
}
let refundMode = false;
function applySimilar(similar, set) {
  const q = DF.norm(($('#simTxt') || {}).value || '');
  const boxes = new Map([...$$('#dlgB .sim input')].map(i => [i.dataset.id, i]));
  let n = 0;
  for (const x0 of similar) {
    const x = (db.tx && db.tx[x0.id]) || x0; // zawsze aktualny obiekt (dane mogły się w międzyczasie zsynchronizować)
    if (q && !txNorm(x).includes(q)) continue;                       // nie spełnia warunku – bez zmian
    const b = boxes.get(x.id);
    if (b ? !b.checked : refundMode) { if (b && !refundMode && !q) { x.manual = true; x.by = 'manual'; x.ok = true; x.upd = Date.now(); } continue; } // świadomie inne
    set(x); x.by = 'rule'; x.ok = true; x.upd = Date.now(); n++;
  }
  return n;
}
const condFrom = () => { const v = (($('#simTxt') || {}).value || '').trim(); return v ? { text: v } : null; };
function changeCat(t0, cat) {
  const c = DF.catOf(db, cat), t = t0; // nic nie zmieniam, dopóki okno nie zostanie zatwierdzone
  const zapisz = () => { const x = db.tx[t0.id] || t0; x.cat = cat; x.manual = true; x.by = 'manual'; x.ok = true; x.upd = Date.now(); if (c && c.scope) x.scope = c.scope; };
  const rk = DF.ruleKey(t), similar = similarList(t, rk, cat);
  refundMode = t.amount > 0 && c && c.kind === 'exp';
  dialog('Kategoria „' + cat + '”', (refundMode ? `<p class="small"><b>Zwrot w kategorii wydatku:</b> ${esc(money(t.amount, t.cur))} zmniejszy wydatki „${esc(cat)}” w tym miesiącu i nie będzie liczony jako wpływ. Inne wpływy od tej osoby zaznacz tylko, jeśli też są zwrotami za „${esc(cat)}”.</p>` : '') +
    `<p class="small">Dotyczy: ${esc(rk.text)}.</p>${simHtml(similar, refundMode)}
    <label class="chkl"><input type="checkbox" id="simRule"${refundMode ? '' : ' checked'}> zapamiętaj na przyszłość</label>`, [
    { label: similar.length ? 'Zastosuj do zaznaczonych' : 'Zapisz', primary: true, onClick: () => {
      const rule = $('#simRule').checked, cond = condFrom(); zapisz();
      const n = applySimilar(similar, x => { x.cat = cat; if (c && c.scope) x.scope = c.scope; });
      if (rule) saveRule(rk, { sign: t.amount < 0 ? -1 : 1, cat, scope: c && c.scope || '', cond });
      persist(); render(); toast((n ? `Zmieniono ${plTxB(n)}` : 'Zapisano') + (rule ? ' · zasada zapamiętana' + (cond ? ` (gdy opis zawiera „${cond.text}”)` : '') : ''));
    } },
    { label: 'Tylko ta transakcja', onClick: () => { zapisz(); persist(); render(); toast('Zapisano: ' + cat); } }, { label: 'Anuluj' }], () => bindSim(similar));
}
function saveRule(rk, o) {
  const ct = r => DF.norm((r.cond || {}).text || '');
  const old = db.rules.find(r => !r.deleted && r.type === rk.type && r.value === rk.value && (r.sign || 0) === (o.sign || 0) && ct(r) === ct(o));
  if (old) { Object.assign(old, o, { upd: Date.now() }); return; }
  db.rules.unshift({ id: 'u' + Date.now().toString(36), type: rk.type, value: rk.value, label: rk.text, cat: o.cat, sign: o.sign || 0, scope: o.scope || '', split: o.split ?? null, cond: o.cond || null, upd: Date.now() });
}

function splitPicker(cur, def) {
  const opts = [['', 'Nie dzielę'], ['0.5', 'Pół na pół'], [String(def), 'Mój udział ' + Math.round(def * 100) + '%'], ['0', 'Całość: ' + esc(partnerLabel())], ['custom', 'Inny %']]
    .filter((o, i, a) => a.findIndex(x => x[0] === o[0]) === i);
  const curS = cur == null ? '' : String(cur), known = opts.some(o => o[0] === curS);
  return `<div class="splits" id="spl">${opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${(known ? curS === v : v === 'custom')}">${l}</button>`).join('')}</div>
    <div id="splC" class="${known ? 'hidden' : ''}" style="margin-top:8px"><label for="splP" class="g0">Twój udział (%)</label><input id="splP" type="number" min="0" max="100" step="5" value="${cur != null ? Math.round(cur * 100) : 50}"></div>`;
}
function bindSplit(root) {
  root.querySelectorAll('#spl button').forEach(b => b.onclick = () => { root.querySelectorAll('#spl button').forEach(x => x.setAttribute('aria-pressed', x === b)); root.querySelector('#splC').classList.toggle('hidden', b.dataset.v !== 'custom'); });
}
function readSplit(root) {
  const b = root.querySelector('#spl button[aria-pressed=true]'); if (!b) return null;
  if (b.dataset.v === '') return null;
  if (b.dataset.v === 'custom') return Math.min(100, Math.max(0, +root.querySelector('#splP').value || 0)) / 100;
  return +b.dataset.v;
}
const defShare = () => ((db.settings.partner || {}).share ?? 50) / 100;

// Przypisanie rachunku do Twoich kont
const TYPY = sel => Object.keys(DF.OWN_TYPES).filter(k => !LITE || k !== 'business' || k === sel); // w Budżecie domowym nie ma firmy
const TYPE_OPTS = sel => TYPY(sel).map(k => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(DF.typeName(db, k))}</option>`).join('');
function assignDialog(iban, name, guess, after) {
  const opts = DF.ownList(db).map(o => `<option value="${esc(o.id)}">${esc(o.name)} (${esc(DF.typeName(db, o.type))})</option>`).join('');
  dialog('Czyj to rachunek?', `<p class="small">${esc(name)}${iban ? '<br><span class="mute">' + esc(iban) + '</span>' : ''}</p>
    <label for="aTo">To moje konto</label><select id="aTo"><option value="">+ nowe konto…</option>${opts}</select>
    <div id="aNew"><label for="aNm">Nazwa</label><input id="aNm" value="${esc(name.split(',')[0].slice(0, 40))}">
    <label for="aTp">Typ</label><select id="aTp">${TYPE_OPTS(guess === 'savings' ? 'savings' : 'personal')}</select></div>`, [
    { label: 'Przypisz', primary: true, onClick: () => {
      const to = $('#aTo').value;
      const n = DF.assignOwn(db, iban, to || { name: $('#aNm').value.trim() || name, type: $('#aTp').value });
      persist(); render(); toast(`Zapisano${n ? ', przeliczono ' + plTxB(n) : ''}`); if (after) after();
    } },
    { label: 'To nie moje konto', onClick: () => { const n = DF.rejectOwn(db, iban); persist(); render(); toast(`Oznaczono jako obce${n ? ', przeliczono ' + plTxB(n) : ''}`); } },
    { label: 'Anuluj' }], root => { root.querySelector('#aTo').onchange = e => root.querySelector('#aNew').classList.toggle('hidden', !!e.target.value); });
}

// ręczny wpis: wydatek albo wpływ, od tego zależą znak kwoty i lista kategorii
const rodzajHtml = (id, inc) => `<div class="seg" id="${id}" role="group" aria-label="Rodzaj wpisu"><button type="button" data-r="exp" aria-pressed="${!inc}">Wydatek</button><button type="button" data-r="inc" aria-pressed="${!!inc}">Wpływ</button></div>`;
const RODZAJE = inc => inc ? ['inc'] : ['exp', 'sav', 'tr'];
const czyWplyw = id => { const b = $(`#${id} [data-r=inc]`); return !!b && b.getAttribute('aria-pressed') === 'true'; };
function bindRodzaj(id, katSel, po) {
  $$(`#${id} button`).forEach(b => b.onclick = () => { $$(`#${id} button`).forEach(x => x.setAttribute('aria-pressed', x === b)); const inc = czyWplyw(id); $(katSel).innerHTML = catOptions(DF.resolve(db, inc ? 'Inne wpływy' : 'Jedzenie'), '', RODZAJE(inc)); if (po) po(inc); });
}
const poleKwotaData = (id, kwota, data) => `<div class="row"><div class="pp"><label for="${id}Amt">Kwota (zł)</label><input id="${id}Amt" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(kwota)}"></div>
    <div class="pp"><label for="${id}Date">Data</label><input id="${id}Date" type="date" value="${esc(data)}"></div></div>`;
// poprawiony ręczny wpis; false, gdy czegoś brakuje
function zapiszReczny(t) {
  if (!$('#dAmt')) return true;
  const a = parseFloat($('#dAmt').value), d = $('#dDate').value;
  if (!(a > 0)) { toast('Wpisz kwotę większą od zera'); return false; } if (!d) { toast('Wpisz datę'); return false; }
  t.amount = (czyWplyw('dRodz') ? 1 : -1) * Math.round(a * 100) / 100; t.date = t.book = d; t.title = $('#dTitle').value.trim(); return true;
}
function txDialog(t) {
  const acc = db.accounts[t.acc] || {};
  const head = `<p class="small mute">${esc(fmtD(t.date))} · ${esc(acc.name || '')} · <b>${esc(money(t.amount, t.cur))}</b><br>${esc(t.title)}${t.cp ? '<br>' + esc(t.cp) : ''}${t.cpAcc ? '<br>Rachunek: ' + esc(t.cpAcc) : ''}</p>`;
  if (t.xfer) {
    const body = head + `<p><b>Przelew między Twoimi kontami</b> ${esc(xfDesc(t))} <span class="chip">${esc(XF_TYPES[t.xfer.type] || '')}</span></p>
      <p class="small mute">Nie jest wydatkiem ani wpływem. ${t.xfer.type === 'savings' || t.xfer.type === 'invest' ? 'Liczy się do „Odłożone”.' : t.xfer.type === 'business' ? 'W widoku „Prywatne” liczy się jako „Wypłata z firmy”.' : 'Nie zmienia żadnej sumy.'}</p>
      <label for="dNote">Notatka</label><input id="dNote" value="${esc(t.note || '')}">`;
    const btns = [{ label: 'Zapisz', primary: true, onClick: () => { t.note = $('#dNote').value.trim(); t.upd = Date.now(); persist(); render(); } }];
    if (t.xfer.review && t.cpAcc) btns.push({ label: 'Wskaż, które to konto', onClick: () => { setTimeout(() => assignDialog(t.cpAcc, t.xfer.name, t.xfer.type), 0); } });
    btns.push({ label: 'To nie przelew między moimi kontami', onClick: () => { t.xferOff = true; t.xfer = undefined; t.manual = false; t.cat = ''; DF.applyCategory(t, db); t.upd = Date.now(); persist(); render(); toast('Zmieniono na zwykłą transakcję: ' + t.cat); } });
    btns.push({ label: 'Anuluj' });
    return dialog(DF.label(t), body, btns);
  }
  if (t.by === 'sw') return swTxDialog(t, head);
  const ln = DF.loanOfTx(db, t), np = DF.overpay(db, t), mozeNp = t.amount < 0 && (ln ? ln.purpose !== 'purchase' : t.cat === DF.resolve(db, 'Kredyty'));
  const sk = DF.fixedKey(t), stala = DF.fixedList(db, todayIso()).find(f => f.auto && f.key === sk);
  const recz = t.src === 'manual' && !t.sw, zMoich = recz && t.payer !== 'partner', rodz = RODZAJE(t.amount > 0), kk = DF.kindOf(db, t.cat);
  const body = (recz ? `${zMoich ? rodzajHtml('dRodz', t.amount > 0) : ''}<label for="dTitle">Nazwa</label><input id="dTitle" value="${esc(t.title)}">${poleKwotaData('d', Math.abs(t.amount), t.date)}` : head) + `<label for="dCat">Kategoria</label><select id="dCat">${catOptions(t.cat, '', recz ? [...new Set([...rodz, kk])] : KORDER)}</select>
    ${t.amount > 0 && !recz ? '<p class="small mute" id="dRef" style="margin-top:6px"></p>' : ''}
    <div id="dDziel"${t.split == null ? ' class="dzielenie' + (recz && t.amount > 0 ? ' hidden' : '') + '"' : ''}><label>Wspólny wydatek z: ${esc(partnerLabel())}</label>${splitPicker(t.split, defShare())}</div>
    ${t.sw ? '<p class="note" style="margin:6px 0 0">Połączone ze Splitwise – podział pochodzi stamtąd. Zmień go w Splitwise, a tu odśwież dane.</p>' : ''}
    ${mozeNp ? `<label class="chkl"><input type="checkbox" id="dNadp"${np === 1 ? ' checked' : ''}> to nadpłata kredytu, nie licz jej w wydatkach</label>${np > 0 && np < 1 ? `<p class="small mute opis">To rata razem z nadpłatą. Jako nadpłatę liczę ${zl2.format(-DF.pln(db, t) * np)}, reszta to wydatek.</p>` : ''}` : ''}
    <label for="dNote">Notatka</label><input id="dNote" value="${esc(t.note || '')}" placeholder="np. prezent dla mamy">
    ${t.src === 'manual' ? '' : '<label class="chkl"><input type="checkbox" id="dSim"> zastosuj kategorię i podział do podobnych (pokażę listę)</label>'}
    ${t.cpAcc ? '<div class="row g12"><button type="button" id="dOwn">To przelew na moje konto…</button></div>' : ''}
    ${stala ? `<p class="small mute" style="margin:12px 0 0">Rozpoznana jako ${stala.kind === 'inc' ? 'stały wpływ' : 'stała płatność'}. <button type="button" class="link" id="dNst">${nieStalaTxt(stala)}</button></p>` : ''}`;
  const btns = [{ label: 'Zapisz', primary: true, onClick: () => {
    if (!zapiszReczny(t)) return false;
    const root = $('#dlgB'), cat = $('#dCat').value, split = recz && t.amount > 0 ? null : readSplit(root), c = DF.catOf(db, cat), sim = $('#dSim') && $('#dSim').checked;
    if ($('#dNadp') && $('#dNadp').checked !== (np === 1)) t.nadp = $('#dNadp').checked;
    t.cat = cat; t.split = split; t.note = $('#dNote').value.trim(); t.manual = true; t.by = 'manual'; t.ok = true; if (c && c.scope) t.scope = c.scope; t.upd = Date.now();
    persist(); render();
    if (sim) {
      const rk = DF.ruleKey(t), similar = allTx().filter(x => x !== t && !x.xfer && (x.amount < 0) === (t.amount < 0) && DF.matchesKey(x, rk) && !(x.manual && x.by === 'manual'));
      refundMode = t.amount > 0 && c && c.kind === 'exp';
      setTimeout(() => dialog('Podobne do: ' + DF.label(t), `<p class="small">Ustawię: <b>${esc(cat)}</b>${split != null ? ', wspólne – Twoje ' + pct(split) : ''}.</p>${simHtml(similar, refundMode)}
        <label class="chkl"><input type="checkbox" id="simRule"${refundMode ? '' : ' checked'}> zapamiętaj na przyszłość</label>`, [
        { label: 'Zastosuj do zaznaczonych', primary: true, onClick: () => {
          const rule = $('#simRule').checked, cond = condFrom();
          const n = applySimilar(similar, x => { x.cat = cat; x.split = split; if (c && c.scope) x.scope = c.scope; });
          if (rule) saveRule(rk, { sign: t.amount < 0 ? -1 : 1, cat, scope: c && c.scope || '', split, cond });
          persist(); render(); toast(`Zmieniono ${plTxB(n)}`);
        } }, { label: 'Anuluj' }], () => bindSim(similar)), 0);
    }
  } }];
  const swS = db.settings.sw || {};
  if (swS.key && swS.friendId && !t.sw && t.amount < 0) btns.push({ label: 'Zapisz i wyślij do Splitwise', onClick: async () => {
    const root = $('#dlgB'), split = readSplit(root);
    if (split == null && t.payer !== 'partner') { toast('Najpierw wybierz podział'); return false; }
    if (czyWplyw('dRodz')) { toast('Do Splitwise wysyłam tylko wydatki'); return false; } if (!zapiszReczny(t)) return false;
    t.cat = $('#dCat').value; t.split = split; t.note = $('#dNote').value.trim(); t.manual = true; t.by = 'manual'; t.ok = true; t.upd = Date.now();
    try { await swSend(t); persist(); swRecompute(); render(); toast('Wysłano do Splitwise'); } catch (e) { persist(); render(); toast(e.cors || e.status ? swErr(e) : e.message, 7000); }
  } });
  if (t.src === 'manual') btns.push({ label: 'Usuń wpis', usun: true, onClick: () => { t.deleted = true; t.upd = Date.now(); persist(); render(); usunieto('Usunięto wpis', () => { const y = db.tx[t.id] || (db.tx[t.id] = t); y.deleted = false; y.upd = Date.now(); }); } });
  btns.push({ label: 'Anuluj' });
  dialog(DF.label(t), body, btns, root => {
    bindSplit(root);
    const ref = () => { const el = $('#dRef'); if (!el) return; const c = DF.catOf(db, $('#dCat').value); el.textContent = c && c.kind === 'exp' ? 'Ten wpływ to zwrot: zmniejszy wydatki „' + c.name + '” i nie liczy się do wpływów.' : 'Wpływy w kategorii wydatku (np. zwrot od znajomego za kolację) zmniejszają wydatki tej kategorii.'; };
    ref(); $('#dCat').onchange = ref; bindRodzaj('dRodz', '#dCat', inc => $('#dDziel').classList.toggle('hidden', inc));
    if ($('#dNst')) $('#dNst').onclick = () => { closeDlg(); nieStala(stala); };
    if ($('#dOwn')) $('#dOwn').onclick = () => { closeDlg(); assignDialog(t.cpAcc, DF.label(t), 'personal'); };
  });
}

function manualDialog(payer) {
  const L = partnerLabel(), iso = isoD(new Date());
  const body = `${payer === 'partner' ? '' : rodzajHtml('mRodz', false)}<div class="dzielenie" id="mKto"><label for="mPay">Kto zapłacił</label><select id="mPay"><option value="partner"${payer === 'partner' ? ' selected' : ''}>${esc(L)}</option><option value="me"${payer !== 'partner' ? ' selected' : ''}>Ja (gotówka albo konto bez wyciągu)</option></select></div>
    <label for="mTitle" id="mTitleL">Na co</label><input id="mTitle" placeholder="np. zakupy na weekend">
    ${poleKwotaData('m', '', iso)}
    <label for="mCat">Kategoria</label><select id="mCat">${catOptions(DF.resolve(db, 'Jedzenie'), '', RODZAJE(false))}</select>
    <div class="dzielenie" id="mDziel"><label>Podział</label>${splitPicker(payer === 'partner' ? defShare() : null, defShare())}</div>`;
  dialog('Dodaj wydatek albo wpływ', body, [{ label: 'Dodaj', primary: true, onClick: () => {
    const root = $('#dlgB'), amtV = parseFloat($('#mAmt').value);
    if (!(amtV > 0)) { toast('Wpisz kwotę większą od zera'); return false; }
    const inc = czyWplyw('mRodz'), pay = inc ? 'me' : $('#mPay').value, split = inc ? null : readSplit(root);
    if (pay === 'partner' && split == null) { toast('Wybierz podział. Bez niego nie wiem, ile z tego wydatku jest Twoje.'); return false; }
    const c = DF.catOf(db, $('#mCat').value);
    const nowy = DF.addManual(db, { date: $('#mDate').value || iso, title: $('#mTitle').value.trim(), amount: amtV, inc, cat: $('#mCat').value, payer: pay, split, scope: c && c.scope || 'prywatne' });
    persist(); render(); toast(inc ? 'Dodano wpływ' : 'Dodano wydatek', 7000, () => { const y = db.tx[nowy.id] || nowy; y.deleted = true; y.upd = Date.now(); persist(); render(); });
  } }, { label: 'Anuluj' }], root => {
    bindSplit(root); bindRodzaj('mRodz', '#mCat', inc => { $('#mKto').classList.toggle('hidden', inc); $('#mDziel').classList.toggle('hidden', inc); $('#mTitleL').textContent = inc ? 'Skąd' : 'Na co'; $('#mTitle').placeholder = inc ? 'np. premia, prezent' : 'np. zakupy na weekend'; });
    $('#mPay').onchange = e => { if (e.target.value === 'me') root.querySelector('#spl button[data-v=""]').click(); };
  });
}

function ownTxDialog(o) {
  const fmtIb = i => i.replace(/(.{2})(.{4})(.{4})(.{4})(.{4})(.{4})(.{4})/, '$1 $2 $3 $4 $5 $6 $7');
  const acc = o.accId ? db.accounts[o.accId] : null;
  const list = allTx().filter(t => (t.xfer && t.xfer.key === o.id) || (o.accId && t.acc === o.accId)).sort((a, b) => b.date.localeCompare(a.date));
  const xf = list.filter(t => t.xfer && t.xfer.key === o.id), own = o.accId ? list.filter(t => t.acc === o.accId) : [];
  const into = xf.reduce((a, t) => a + (t.amount < 0 ? -DF.pln(db, t) : 0), 0), outof = xf.reduce((a, t) => a + (t.amount > 0 ? DF.pln(db, t) : 0), 0);
  const row = t => { const from = (db.accounts[t.acc] || {}).name || '?', inThis = o.accId && t.acc === o.accId;
    return `<div><span class="dd">${esc(t.date.slice(8, 10) + '.' + t.date.slice(5, 7))}<small>${esc(t.date.slice(0, 4))}</small></span>
      <span class="nm">${esc(inThis ? (t.xfer ? (t.amount < 0 ? '→ ' : '← ') + t.xfer.name : DF.label(t)) : (t.amount < 0 ? from + ' → to konto' : 'to konto → ' + from))}<small>${esc(t.title)}</small></span>
      <span class="am" style="color:${t.amount < 0 ? 'inherit' : 'var(--ok)'}">${t.amount < 0 ? '−' : '+'}${zl2.format(Math.abs(DF.pln(db, t)))}</span></div>`; };
  const body = `<div class="kv small" style="display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin-bottom:10px">
      <span class="mute">Typ</span><span>${esc(DF.typeName(db, o.type))}</span>
      ${acc ? `<span class="mute">Wyciąg</span><span>${esc(acc.bank || '')} · ${esc(acc.cur || 'PLN')}${acc.iban && acc.iban !== 'nieznane' ? ' · ' + esc(fmtIb(acc.iban)) : ''}</span>` : ''}
      ${(o.ibans || []).length ? `<span class="mute">Numery</span><span style="font-variant-numeric:tabular-nums">${o.ibans.map(i => esc(fmtIb(i))).join('<br>')}</span>` : ''}
      ${list.length ? `<span class="mute">Okres</span><span>${esc(fmtD(list[list.length - 1].date))} – ${esc(fmtD(list[0].date))}</span>` : ''}
      ${xf.length ? `<span class="mute">Przelewy własne</span><span>${xf.length} · wpłacono na to konto ${zl0.format(into)} · wypłacono ${zl0.format(outof)}</span>` : ''}</div>
    ${list.length ? `<div class="list2">${list.slice(0, 150).map(row).join('')}</div>${list.length > 150 ? `<p class="small mute">Pokazuję 150 najnowszych z ${list.length}.</p>` : ''}` : '<p class="mute">Brak transakcji.</p>'}`;
  const btns = [];
  if (o.accId) btns.push({ label: 'Otwórz z filtrami', primary: true, onClick: () => { doFiltrow('', ''); $('#fAll').checked = true; setTimeout(() => { $('#fAcc').value = o.accId; renderTx(); }, 0); } });
  else if ((o.ibans || []).length) btns.push({ label: 'Otwórz z filtrami', primary: true, onClick: () => { doFiltrow('', ''); $('#fIb').value = o.ibans[0]; $('#advBox').open = true; $('#fAll').checked = true; renderTx(); } });
  btns.push({ label: 'Zamknij' });
  dialog(o.name, body, btns);
}
// ---------- PROGNOZA ----------
const todayIso = () => isoD(new Date());
const DOW = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb'];
// transakcje kategorii w miesiącu (Prognoza i budżety) – kliknięcie wiersza otwiera szczegóły transakcji
function catTxDialog(cat, m, view) {
  const ts = allTx().filter(t => !t.deleted && DF.cycM(t.date) === m && t.cat === cat && DF.inView(db, t, view)).sort((a, b) => a.date < b.date ? 1 : -1);
  const tot = ts.reduce((s, t) => s + DF.pln(db, t) * DF.factor(t, 'cash'), 0), accN = id => ((db.accounts || {})[id] || {}).name || '';
  dialog(`${cat} – ${mPelny(m)}`, ts.length ? `<p class="small g0">${ts.length} ${ts.length === 1 ? 'transakcja' : ts.length < 5 ? 'transakcje' : 'transakcji'} · razem <b>${zl2.format(tot)}</b></p>
    <div class="scroll" style="max-height:60vh"><table class="small"><tbody>${ts.map(t => `<tr data-id="${esc(t.id)}" class="klik"><td style="white-space:nowrap">${fmtD(t.date)}</td><td><button type="button" class="wb">${esc((t.cp || t.title || '').slice(0, 70))}<span class="mute">${esc(accN(t.acc))}${t.title && t.cp ? ' · ' + esc(t.title.slice(0, 60)) : ''}</span></button></td><td class="num" style="white-space:nowrap">${zl2.format(DF.pln(db, t))}${DF.factor(t, 'cash') !== 1 ? `<div class="mute">liczone ${zl2.format(DF.pln(db, t) * DF.factor(t, 'cash'))}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>
    <p class="small mute">Kliknij transakcję, żeby zmienić kategorię.</p>` : '<p class="mute">Brak transakcji w tej kategorii w tym miesiącu.</p>',
    [{ label: 'Zamknij', primary: true }],
    b => b.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => { const t = ts.find(x => x.id === tr.dataset.id); if (t) { closeDlg(); txDialog(t); } }));
}
function budgetDialog(cat, r, view) {
  const b = (db.budgets || {})[cat], cur = b && !b.deleted ? b.amt : '';
  dialog('Budżet: ' + cat, `<p class="small mute">Ile najwięcej chcesz wydawać w miesiącu.${r && r.est >= 1 ? ' Zwykle wydajesz około ' + zl0.format(r.est) + '.' : ''}</p>
    <label for="bAmt">Kwota miesięcznie (zł)</label><input id="bAmt" type="number" min="0" step="10" inputmode="decimal" value="${esc(cur)}" placeholder="${r ? Math.round(r.est) : ''}">`,
    [{ label: 'Zapisz', primary: true, onClick: () => { const v = parseFloat($('#bAmt').value); if (!(v > 0)) { toast('Wpisz kwotę większą od zera'); return false; } db.budgets[cat] = { amt: v, upd: Date.now() }; persist(); render(); toast('Zapisano budżet'); } },
     ...(cur !== '' ? [{ label: 'Usuń budżet', usun: true, onClick: () => { db.budgets[cat] = { amt: 0, deleted: true, upd: Date.now() }; persist(); render(); usunieto('Usunięto budżet: ' + cat, () => { db.budgets[cat] = { amt: cur, upd: Date.now() }; }); } }] : []),
     ...(view ? [{ label: 'Pokaż transakcje', onClick: () => { setTimeout(() => catTxDialog(cat, curMonth(), view), 0); } }] : []), { label: 'Anuluj' }]);
}

// ---------- WSPÓLNE (rozliczenia w parze) ----------
ui.shLimit = 60;
$('#shFilter').onchange = () => { ui.shLimit = 60; renderShared(); };
$('#shMore').onclick = () => { ui.shLimit += 120; renderShared(); };
const settleCat = () => DF.resolve(db, 'Rozliczenia wspólne');
function shEffect(t) { // + = druga osoba oddaje Tobie, − = Ty oddajesz
  const v = DF.pln(db, t);
  if (t.cat === settleCat()) return -v;
  if (t.swCorr) return v;
  if (t.payer === 'partner') return v * (t.split ?? 0.5);
  if (t.split != null && t.split < 1) return -v * (1 - t.split);
  return 0;
}
function splitText(t) {
  const L = partnerLabel(), sp = t.split ?? 0.5;
  if (sp === 0.5) return 'po równo';
  if (sp === 1) return 'całość Twoja';
  if (sp === 0) return 'całość: ' + L;
  return 'Twoje ' + pct(sp) + ' · ' + L + ' ' + pct(1 - sp);
}
$('#udzial').onchange = e => { db.settings.udzial = e.target.checked; db.settings.upd = Date.now(); persist(); };
function renderShared() {
  $('#udzial').checked = !!db.settings.udzial; $('#shUdz').classList.toggle('hidden', who === 'all');
  for (const id of ['#shHist', '#shLicz']) $(id).classList.toggle('hidden', who !== 'me');
  if (who !== 'me') { $('#shBal').innerHTML = `<div class="karta"><div class="kn">Rozliczenia w parze</div><p>Kto komu ile oddaje (Splitwise i przelewy) liczę w widoku <b>Ja</b>. W widoku „Razem” przelewy między wami się znoszą.</p><button id="shToMe" class="primary">Przełącz na „Ja”</button></div>`; $('#shToMe').onclick = () => setWho('me'); return; }
  const p = db.settings.partner || {}, L = partnerLabel();
  if (!p.name && !(p.ibans || []).length) {
    $('#shBal').innerHTML = `<div class="karta"><div class="kn">Rozliczenia w parze</div><p>Najpierw podaj dane drugiej osoby: imię i nazwisko oraz numer rachunku. Dzięki temu przelewy między Wami rozpoznam jako rozliczenia.</p><button class="primary" id="shSetup">Przejdź do ustawień</button></div>`; for (const id of ['#shHist', '#shLicz']) $(id).classList.add('hidden');
    $('#shSetup').onclick = () => { show('set:para'); const el = $('#pName'); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); } };
    $('#shList').innerHTML = ''; $('#shMore').classList.add('hidden'); return;
  }
  const r = DF.settlement(db), swb = swBalance(), fromSw = swb && swb.src === 'sw', b = fromSw ? swb.v : r.balance;
  const msg = Math.abs(b) < 1 ? 'Rozliczenie na zero.' : b > 0 ? `tyle ma Ci oddać ${L}` : `tyle masz oddać: ${L}`;
  const swNote = fromSw ? `<p class="mu">Saldo ze Splitwise (cała historia, eksport z ${esc(new Date((db.sw || {}).fetched).toLocaleDateString('pl-PL'))}). Kafelki i historia niżej to wyliczenie z wyciągów i Splitwise od ${esc(p.since ? fmtD(p.since) : 'początku danych')} – wyszłoby ${zl2.format(Math.abs(r.balance))} (${r.balance >= 0 ? 'do oddania Tobie' : 'do oddania przez Ciebie'}); różnica to rozliczenia sprzed tej daty i przelewy, których nie ma w Splitwise.</p>` : '';
  $('#shBal').innerHTML = `<div class="karta"><div class="kn">Rozliczenie z: ${esc(L)}</div>
    <div class="wielka">${zl2.format(Math.abs(b))}</div><span>${esc(msg)}</span>
    <div class="kp"><button class="primary" id="shAdd">+ Dodaj wspólny wydatek</button><button id="shSettle"${Math.abs(b) < 1 ? ' disabled' : ''}>Rozlicz się</button><button id="shTx" class="link">Oznacz wydatek z wyciągu</button></div>${swNote}</div>
    <div class="kpis">
      <div class="kpi"><div class="l">Twoje płatności za wspólne</div><div class="v" style="font-size:24px">${zl0.format(r.sharedMine)}</div><div class="d">z tego do zwrotu Tobie ${zl0.format(r.owedToMe)}</div></div>
      <div class="kpi"><div class="l">Za wspólne płaci ${esc(L)}</div><div class="v" style="font-size:24px">${zl0.format(r.sharedHers)}</div><div class="d">Twoja część ${zl0.format(r.iOwe)}</div></div>
      <div class="kpi"><div class="l">Zwroty do Ciebie</div><div class="v" style="font-size:24px">${zl0.format(r.paidIn)}</div><div class="d">przelewy i gotówka</div></div>
      <div class="kpi"><div class="l">Twoje zwroty</div><div class="v" style="font-size:24px">${zl0.format(r.paidOut)}</div><div class="d">przelewy i gotówka</div></div>
    </div>`;
  $('#shNote').textContent = `Liczone od ${p.since ? fmtD(p.since) : 'początku danych'}. Wydatek zapłacony Twoją kartą jest już na wyciągu – nie dodawaj go drugi raz, tylko otwórz transakcję w Wydatkach i ustaw podział. Przelewy między Wami z wczytanych wyciągów liczą się same.`;
  $('#shAdd').onclick = () => sharedDialog();
  $('#shSettle').onclick = () => settleDialog(b);
  $('#shTx').onclick = () => { wydReset(); ui.wList = 'wsz'; show('wyd'); toast('Wybierz transakcję i ustaw podział z: ' + L); };
  const since = p.since || '', fl = $('#shFilter').value, sc = settleCat();
  const list = allTx().filter(t => !t.xfer && (t.split != null || t.payer === 'partner' || t.cat === sc || t.swCorr) && (!since || t.date >= since))
    .filter(t => !fl || (fl === 'set' ? t.cat === sc : fl === 'her' ? t.payer === 'partner' : (t.cat !== sc && t.payer !== 'partner')))
    .sort((a, c) => c.date.localeCompare(a.date) || c.id.localeCompare(a.id));
  $('#shList').innerHTML = list.length ? list.slice(0, ui.shLimit).map(t => {
    const e = shEffect(t), isSet = t.cat === sc, it = t.swCorr ? ((db.sw || {}).items || {})[t.sw] : null;
    if (it) return `<div data-id="${esc(t.id)}" class="klik"><span class="dd">${esc(t.date.slice(8, 10) + '.' + t.date.slice(5, 7))}<small>${esc(t.date.slice(0, 4))}</small></span>
      <span class="nm"><button type="button" class="wb">${esc(it.desc || 'Splitwise')}<small>płacisz Ty · rozliczone zbiorczo (bez pary w wyciągu) · ${esc(t.cat)}</small></button></span>
      <span class="am">${zl2.format(it.cost)}<small style="color:var(--ok)">do zwrotu Tobie +${zl2.format(e)}</small></span></div>`;
    const who = isSet ? (t.amount > 0 ? `zwrot do Ciebie, od: ${L}` : `Twój zwrot, dla: ${L}`) : t.payer === 'partner' ? 'płaci ' + L : 'płacisz Ty';
    return `<div data-id="${esc(t.id)}" class="klik"><span class="dd">${esc(t.date.slice(8, 10) + '.' + t.date.slice(5, 7))}<small>${esc(t.date.slice(0, 4))}</small></span>
      <span class="nm"><button type="button" class="wb">${esc(isSet ? 'Rozliczenie' + (t.title ? ' · ' + t.title : '') : (t.title && t.src === 'manual' ? t.title : DF.label(t)))}<small>${esc(who)}${isSet ? '' : ' · ' + esc(splitText(t)) + ' · ' + esc(t.cat)}</small></button></span>
      <span class="am">${zl2.format(Math.abs(DF.pln(db, t)))}<small style="color:${e > 0 ? 'var(--ok)' : e < 0 ? 'var(--ink)' : 'var(--mute)'}">${Math.abs(e) < 0.01 ? '—' : isSet ? (t.amount > 0 ? 'do zwrotu Tobie −' : 'Twój dług −') + zl2.format(Math.abs(e)) : e > 0 ? 'do zwrotu Tobie +' + zl2.format(e) : 'Twój dług +' + zl2.format(-e)}</small></span></div>`;
  }).join('') : '<p class="mute" style="padding:8px 0">Brak wspólnych wydatków. Dodaj pierwszy albo oznacz transakcję z wyciągu.</p>';
  $('#shMore').classList.toggle('hidden', list.length <= ui.shLimit);
  $$('#shList [data-id]').forEach(el => el.onclick = () => txDialog(db.tx[el.dataset.id]));
}
function sharedDialog() {
  const L = partnerLabel(), iso = todayIso(), def = defShare();
  const opts = [['0.5', 'Po równo'], ...(Math.abs(def - 0.5) > 0.001 ? [[String(def), 'Wg udziału (Ty ' + pct(def) + ')']] : []), ['1', 'Całość: Ty'], ['0', 'Całość: ' + L], ['custom', 'Inny podział']];
  const body = `<label>Kto zapłacił</label><div class="seg" id="shPay" role="group" aria-label="Kto zapłacił"><button type="button" data-p="partner" aria-pressed="true">${esc(L)}</button><button type="button" data-p="me" aria-pressed="false">Ja (gotówka albo konto bez wyciągu)</button></div>
    <p class="note hidden" id="shMeNote" style="margin:8px 0 0">Płatność kartą lub przelewem jest już na wyciągu. Otwórz ją w Wydatkach i ustaw podział, żeby nie liczyć jej podwójnie.</p>
    <label for="mTitle">Na co</label><input id="mTitle" placeholder="np. zakupy na weekend">
    <div class="row"><div class="pp"><label for="mAmt">Kwota (zł)</label><input id="mAmt" type="number" min="0" step="0.01" inputmode="decimal"></div>
    <div class="pp"><label for="mDate">Data</label><input id="mDate" type="date" value="${iso}"></div></div>
    <label for="mCat">Kategoria</label><select id="mCat">${catOptions(DF.resolve(db, 'Jedzenie'), '', ['exp'])}</select>
    <label>Jak dzielicie</label><div class="shopt" id="shSpl">${opts.map(([v, l], i) => `<button type="button" data-v="${v}" aria-pressed="${i === 0}">${esc(l)}</button>`).join('')}</div>
    <div id="shC" class="hidden g8"><label for="shP" class="g0">Twój udział (%)</label><input id="shP" type="number" min="0" max="100" step="5" value="${Math.round(def * 100)}"></div>
    <p class="note g10" id="shPrev"></p>`;
  dialog('Wspólny wydatek', body, [{ label: 'Dodaj', primary: true, onClick: () => {
    const a = parseFloat($('#mAmt').value); if (!(a > 0)) { toast('Wpisz kwotę większą od zera'); return false; }
    const pay = $('#shPay button[aria-pressed=true]').dataset.p, sp = shSplitVal();
    if (pay === 'me' && sp === 1) { toast('Płacisz Ty i całość jest Twoja, więc to nie jest wspólny wydatek. Zmień podział.'); return false; }
    if (pay === 'partner' && sp === 0) { toast(`Płaci ${L} i pokrywa całość, więc rozliczenie się nie zmienia. Zmień podział.`); return false; }
    const c = DF.catOf(db, $('#mCat').value);
    DF.addManual(db, { date: $('#mDate').value || iso, title: $('#mTitle').value.trim(), amount: a, cat: $('#mCat').value, payer: pay, split: sp, scope: c && c.scope || 'prywatne' });
    persist(); render(); toast('Dodano wspólny wydatek');
  } }, { label: 'Anuluj' }], root => {
    const prev = () => { const a = parseFloat($('#mAmt').value) || 0, pay = $('#shPay button[aria-pressed=true]').dataset.p, sp = shSplitVal();
      $('#shMeNote').classList.toggle('hidden', pay !== 'me');
      $('#shPrev').textContent = a ? (pay === 'partner' ? `Twoja część: ${zl2.format(a * sp)} – o tyle wzrośnie Twój dług.` : `Do zwrotu Tobie: ${zl2.format(a * (1 - sp))}.`) : ''; };
    root.querySelectorAll('#shPay button').forEach(b => b.onclick = () => { root.querySelectorAll('#shPay button').forEach(x => x.setAttribute('aria-pressed', x === b)); prev(); });
    root.querySelectorAll('#shSpl button').forEach(b => b.onclick = () => { root.querySelectorAll('#shSpl button').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#shC').classList.toggle('hidden', b.dataset.v !== 'custom'); prev(); });
    ['#mAmt', '#shP'].forEach(id => $(id).oninput = prev);
  });
}
function shSplitVal() { const b = $('#shSpl button[aria-pressed=true]'); return b.dataset.v === 'custom' ? Math.min(100, Math.max(0, +$('#shP').value || 0)) / 100 : +b.dataset.v; }
function settleDialog(bal) {
  const L = partnerLabel(), iso = todayIso();
  dialog('Rozliczenie', `<p class="small">Jeśli oddajecie sobie przelewem z konta, którego wyciągi wczytujesz, <b>nie zapisuj go tutaj</b>. Po wczytaniu wyciągu policzy się sam. Tutaj zapisz gotówkę albo przelew z innego konta.</p>
    <label for="sDir">Kto komu oddaje</label><select id="sDir"><option value="in"${bal > 0 ? ' selected' : ''}>${esc(L)} oddaje mnie</option><option value="out"${bal <= 0 ? ' selected' : ''}>Ja oddaję: ${esc(L)}</option></select>
    <div class="row"><div class="pp"><label for="sAmt">Kwota (zł)</label><input id="sAmt" type="number" min="0" step="0.01" inputmode="decimal" value="${Math.abs(bal).toFixed(2)}"></div>
    <div class="pp"><label for="sDate">Data</label><input id="sDate" type="date" value="${iso}"></div></div>
    <label for="sNote">Notatka</label><input id="sNote" placeholder="np. gotówka">`, [{ label: 'Zapisz rozliczenie', primary: true, onClick: () => {
      const a = parseFloat($('#sAmt').value); if (!(a > 0)) { toast('Wpisz kwotę większą od zera'); return false; }
      const id = 'manual-settle'; if (!db.accounts[id]) db.accounts[id] = { id, bank: 'Ręczne', name: 'Rozliczenia ręczne', cur: 'PLN', scope: 'prywatne', upd: Date.now() };
      const t = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), acc: id, date: $('#sDate').value || iso, book: $('#sDate').value || iso, title: $('#sNote').value.trim(), cp: '', cpAcc: '', amount: $('#sDir').value === 'in' ? a : -a, cur: 'PLN', src: 'manual', manual: true, by: 'manual', ok: true, cat: settleCat(), scope: 'prywatne', upd: Date.now() };
      db.tx[t.id] = t; persist(); render(); toast('Zapisano rozliczenie');
    } }, { label: 'Anuluj' }]);
}

// ---------- STAŁE KOSZTY I MEDIA ----------
const EVERY = { 1: 'co miesiąc', 2: 'co 2 mies.', 3: 'co kwartał', 6: 'co pół roku', 12: 'co rok' };
const MKINDS = { power: ['Prąd', 'kWh'], water: ['Woda', 'm³'], gas: ['Gaz', 'm³'], heat: ['Ciepło', 'GJ'], other: ['Inne', ''] };
$('#taxOn').onchange = $('#vatOn').onchange = () => { db.settings.taxDates = { on: $('#taxOn').checked, vat: $('#vatOn').checked }; db.settings.upd = Date.now(); persist(); render(); };
$('#fixAdd').onclick = () => fixDialog(null);
$('#mtAdd').onclick = () => meterDialog(null);
function renderFix() {
  const sc = LITE ? 'prywatne' : ui.fixScope || 'prywatne', inS = x => sc === 'all' || (x.scope || 'prywatne') === sc;
  const asOf = todayIso(), m0 = asOf.slice(0, 7), fx = DF.fixedList(db, asOf).filter(inS), on = fx.filter(f => !f.off);
  const est = (name, amount, kind, day, note) => ({ key: 'est:' + name, name, amount, kind, day, every: 1, scope: kind === 'inc' ? 'prywatne' : 'firma', est: true, cat: note });
  // firma: ZUS, PIT i VAT mają zmienne kwoty – średnia z 6 mies.; prywatne: z firmy liczy się tylko to, co wypłacasz na konto prywatne
  const ta = DF.taxAverages(db, asOf, 6), taxRows = sc === 'prywatne' || LITE ? [] : [['ZUS', ta.zus, 20], ['PIT (ryczałt / zaliczka)', ta.pit, 20], ['VAT', ta.vat, 25]].filter(x => x[1] > 0.5).map(([n, v, d]) => est(n + ' – średnio', v, 'exp', d, `średnia z ${ta.months} mies.`));
  const dA = sc === 'prywatne' && !LITE ? DF.drawAverage(db, asOf, 6) : 0, drawRows = dA > 0.5 ? [est('Wypłaty z firmy – średnio', dA, 'inc', '–', 'przelewy z konta firmowego na prywatne, średnia z 6 mies.')] : [];
  const czest = f => f.raz ? 'jednorazowo' : EVERY[f.every || 1] || 'co ' + f.every + ' mies.', expRows = on.filter(f => f.kind === 'exp' && !f.raz).concat(taxRows), incRows = on.filter(f => f.kind === 'inc' && (sc !== 'prywatne' || f.scope !== 'firma')).concat(drawRows);
  const perM = rows => rows.reduce((a, f) => a + f.amount / Math.max(1, f.every || 1), 0);
  // do końca miesiąca: stałe płatności + terminy podatków w tym miesiącu (kwota z inFaktu/faktur albo średnia), jeśli przelewu jeszcze nie ma
  // firma: ta sama lista zobowiązań, którą odejmuję od kwoty „Możesz wypłacić”
  const OPIS = { infakt: 'kwota z inFaktu', est: 'szacunek z faktur', avg: 'średnia z 6 mies.', none: 'kwoty jeszcze nie znam' }, zFirmy = sc !== 'firma' ? null : DF.firmWithdraw(db, asOf, { accrued: !!(db.settings.fw || {}).accrued }).items;
  const taxLeft = (zFirmy || []).filter(i => i.src !== 'fixed');
  const late = new Set(DF.lateFixed(db, asOf).filter(x => x.date.slice(0, 7) === m0).map(x => x.f.key));
  // oznaczone jako opłacone (Start, Plan) nie są już „do zapłaty”, choć przelewu nie ma jeszcze na wyciągu
  const opl = db.settings.oplacone || {}, dzien = f => { const d = new Date(+m0.slice(0, 4), +m0.slice(5, 7), 0).getDate(); return m0 + '-' + String(Math.min(d, f.day || 1)).padStart(2, '0'); }, ozn = f => !!opl[f.key + '|' + dzien(f)];
  const leftRows = zFirmy ? zFirmy.filter(i => !opl[(i.key || i.name) + '|' + i.date]).map(i => ({ ...(fx.find(f => f.key === i.key) || { key: 'est:' + i.name, name: i.name, every: 1, scope: 'firma', est: true, cat: OPIS[i.src] }), amount: i.amount, day: +i.date.slice(8, 10) }))
    : on.filter(f => !ozn(f) && f.kind === 'exp' && DF.dueIn(f, m0) && !f.paidThis && (late.has(f.key) || String(f.day).padStart(2, '0') >= asOf.slice(8, 10))).sort((a, b) => a.day - b.day);
  const leftNow = leftRows.reduce((a, f) => a + f.amount, 0);
  const ms = Object.values(db.meters || {}).filter(x => !x.deleted), mCost = ms.reduce((a, x) => a + (DF.meterStats(x, asOf).monthCost || 0), 0);
  $('#fixScopeNote').textContent = { all: 'Firma i prywatne razem. Przychody firmy liczone w całości, a wypłaty z firmy pominięte – to przelew między Twoimi kontami.', prywatne: 'Tylko konta prywatne. Z firmy liczy się to, co realnie wpływa na konto prywatne (wypłaty z firmy).', firma: 'Tylko firma: stałe koszty, ZUS, PIT i VAT oraz przychody firmy.' }[sc];
  $('#fixKpis').innerHTML = [['Stałe koszty / mies.', perM(expRows), plPoz(expRows.length) + ' (roczne i kwartalne w przeliczeniu na miesiąc' + (taxRows.length ? ', podatki i ZUS – średnio' : '') + ')'], ['Stałe wpływy / mies.', perM(incRows), plPoz(incRows.length)], ['Do zapłaty do końca miesiąca', leftNow, 'stałe płatności' + (taxLeft.length ? ' i podatki' : '') + ', które jeszcze nie wyszły', 'hero']]
    .map(([l, v, d, c], i) => `<div class="kpi ${c || ''}"${i < 3 ? ` data-kp="${i}" role="button" tabindex="0" class="klik" title="Pokaż, z czego to wynika"` : ''}><div class="l">${esc(l)}${i < 3 ? ' <span class="mute">›</span>' : ''}</div><div class="v">${zl0.format(v)}</div><div class="d">${esc(d)}${i < 3 ? ' · <u>pokaż listę</u>' : ''}</div></div>`).join('');
  // rozbicie kart: które pozycje składają się na kwotę
  const kpList = i => {
    const rows = i === 2 ? leftRows : (i === 1 ? incRows : expRows).slice().sort((a, b) => b.amount / (b.every || 1) - a.amount / (a.every || 1));
    const val = f => i === 2 ? f.amount : f.amount / Math.max(1, f.every || 1), tot = rows.reduce((a, f) => a + val(f), 0);
    dialog(['Stałe koszty – w przeliczeniu na miesiąc', 'Stałe wpływy – w przeliczeniu na miesiąc', 'Do zapłaty do końca miesiąca'][i] + ` · ${{ all: 'wszystko', prywatne: 'prywatne', firma: 'firma' }[sc]}`,
      (i === 2 ? `<p class="small mute">Stałe płatności${taxLeft.length ? ' i terminy podatków' : ''} z tego miesiąca, których przelewu jeszcze nie widać na wyciągach (także po terminie). Oznaczonych jako opłacone już tu nie liczę.</p>` : `<p class="small mute">Płatności wykryte jako cykliczne (lub dodane ręcznie). Roczne i kwartalne są podzielone na miesiące.${taxRows.length || drawRows.length ? ' Pozycje „średnio” to średnia z ostatnich miesięcy – ich kwoty się zmieniają.' : ''}</p>`) +
      (rows.length ? `<table><thead><tr><th>Dzień</th><th>Pozycja</th><th class="dop">Kwota</th></tr></thead><tbody>${rows.map(f => `<tr${f.est ? '' : ` data-k="${esc(f.key)}" class="klik"`}><td>${f.day}${f.day === '–' ? '' : '.'}</td><td>${f.est ? '' : '<button type="button" class="wb">'}${esc(f.name)}${f.est ? '' : '</button>'}<div class="small mute">${esc(f.cat || '')}${f.scope === 'firma' ? ' · firma' : ''}${f.est ? '' : ' · ' + esc(czest(f))}${i !== 2 && (f.every || 1) > 1 ? ' · ' + zl2.format(f.amount) + ' za raz' : ''}</div></td><td style="text-align:right;white-space:nowrap">${zl2.format(val(f))}</td></tr>`).join('')}</tbody><tfoot><tr><td></td><td><b>Razem</b></td><td class="dop"><b>${zl2.format(tot)}</b></td></tr></tfoot></table>
      <p class="small mute">Kliknij pozycję, aby poprawić kwotę, dzień lub ją wyłączyć.</p>` : '<p class="mute">Brak pozycji.</p>'),
      [{ label: 'Zamknij', primary: true }], () => $$('#dlgB tr[data-k]').forEach(tr => tr.onclick = () => { const f = fx.find(x => x.key === tr.dataset.k); closeDlg(); if (f) fixDialog(f); }));
  };
  $$('#fixKpis [data-kp]').forEach(el => { el.onclick = () => kpList(+el.dataset.kp); el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); kpList(+el.dataset.kp); } }; });
  const mByFix = {}; for (const x of Object.values(db.meters || {})) if (!x.deleted && x.fixKey) mByFix[x.fixKey] = x;
  const mInfo = f => { const x = mByFix[f.key]; if (!x) return ''; const st = DF.meterStats(x, asOf); return ` · licznik ${esc(x.name)}${st.perDay != null ? ': ~' + (st.perDay * 30.4).toLocaleString('pl-PL', { maximumFractionDigits: 1 }) + ' ' + esc(x.unit || '') + '/mies.' : ''}`; };
  const item = f => `<div data-k="${esc(f.key)}" class="${f.off ? 'off' : ''}" style="cursor:pointer"><span class="dd">${f.day}.<small>${esc(czest(f))}</small></span>
    <span class="nm"><button type="button" class="wb">${esc(f.name)}<small>${esc(f.cat || '')}${f.scope === 'firma' ? ' · firma' : ''}${f.off ? ' · wyłączone' : f.paidThis && DF.dueIn(f, m0) ? (f.kind === 'inc' ? ' · wpłynęło w tym mies. ✓' : ' · zapłacone w tym mies. ✓') : ozn(f) && f.kind === 'exp' ? ' · oznaczone jako opłacone ✓' : ''}${f.auto ? '' : ' · dodane ręcznie'}${mInfo(f)}${f.extraAvg ? ' · poza tym dodatkowe wpłaty, śr. ' + zl0.format(f.extraAvg) + '/mies. (np. nadpłaty)' : ''}</small></button></span>
    <span class="am">${f.kind === 'inc' ? '+' : ''}${zl2.format(f.amount)}</span>${f.auto ? `<button type="button" class="link nst" data-nst="${esc(f.key)}">${nieStalaTxt(f)}</button>` : ''}</div>`;
  const ex = fx.filter(f => f.kind === 'exp'), inc = fx.filter(f => f.kind === 'inc' && (sc !== 'prywatne' || f.scope !== 'firma'));
  $('#fixList').innerHTML = (ex.length ? ex.map(item).join('') : '<p class="mute">Nie wykryto stałych kosztów – potrzeba co najmniej 3 miesięcy wyciągów. Możesz dodać je ręcznie.</p>') +
    (inc.length ? '<h3>Stałe wpływy</h3>' + inc.map(item).join('') : '');
  $$('#fixList [data-k]').forEach(el => el.onclick = () => fixDialog(fx.find(f => f.key === el.dataset.k)));
  $$('#fixList [data-nst]').forEach(b => b.onclick = e => { e.stopPropagation(); nieStala(fx.find(f => f.key === b.dataset.nst)); });
  // zwykłe zakupy, które wyglądają na powtarzalne: pytam, zamiast od razu liczyć je jako rachunek
  const pyt = DF.fixedAsk(db, asOf).filter(inS);
  $('#fixPyt').innerHTML = pyt.length ? `<h2>Czy to stałe płatności?</h2><p class="note">Wracają co miesiąc, ale kwota się zmienia, więc wyglądają na zwykłe zakupy. Bez Twojej zgody nie liczę ich jako rachunków.</p>${pyt.map(f => `<div class="ra"><span class="wi"><span class="wn"><b>${esc(f.name)}</b><small>${esc(f.cat || '')}, około ${zl0.format(f.amount)} miesięcznie</small></span></span><button type="button" data-tak="${esc(f.key)}" aria-label="Tak, ${esc(f.name)} to stała płatność">Tak</button><button type="button" data-nie="${esc(f.key)}" aria-label="Nie, ${esc(f.name)} to nie stała płatność">Nie</button></div>`).join('')}${pyt.length > 1 ? '<button type="button" id="pytZadna" style="margin-top:14px">Żadna z nich</button>' : ''}` : '';
  if ($('#pytZadna')) $('#pytZadna').onclick = () => {
    for (const f of pyt) db.fixed[f.key] = { ...db.fixed[f.key], key: f.key, bezOdp: false, deleted: true, niestala: { name: f.name, amount: f.amount, every: f.every || 1, kind: f.kind, scope: f.scope }, upd: Date.now() };
    persist(); render(); toast('Nie pytam już o te zakupy', 9000, () => { for (const f of pyt) db.fixed[f.key] = { key: f.key, bezOdp: true, upd: Date.now() }; persist(); render(); });
  };
  $('#fixPyt').classList.toggle('hidden', !pyt.length);
  $$('#fixPyt [data-tak]').forEach(b => b.onclick = () => { const f = pyt.find(x => x.key === b.dataset.tak); db.fixed[f.key] = { key: f.key, upd: Date.now() }; persist(); render(); toast(f.name + ': stała płatność', 7000, () => { db.fixed[f.key] = { key: f.key, bezOdp: true, upd: Date.now() }; persist(); render(); }); });
  $$('#fixPyt [data-nie]').forEach(b => b.onclick = () => nieStala(pyt.find(x => x.key === b.dataset.nie), true));
  const nie = nieStale().filter(inS);
  $('#fixNie').innerHTML = nie.length ? `<h2>To nie są stałe płatności</h2><p class="note">Nie liczę ich w rachunkach, prognozie ani wolnych środkach.</p>${nie.map(f => `<div class="ra"><span class="wi"><span class="wn"><b>${esc(f.name)}</b><small>${zl2.format(f.amount)} ${esc(EVERY[f.every] || 'co ' + f.every + ' mies.')}${f.scope === 'firma' ? ' · firma' : ''}</small></span></span><button type="button" data-prz="${esc(f.key)}">Przywróć</button></div>`).join('')}` : '';
  $('#fixNie').classList.toggle('hidden', !nie.length);
  $$('#fixNie [data-prz]').forEach(b => b.onclick = () => { stalaZnowu(b.dataset.prz); toast('Przywrócono'); });
}
// „To nie jest stała płatność”: znika z rachunków, prognozy i wolnych środków, zostaje na liście do przywrócenia (Plan → Wszystkie stałe płatności)
const nieStalaTxt = f => f.kind === 'inc' ? 'To nie jest stały wpływ' : 'To nie jest stała płatność';
function nieStala(f, pytanie) { // pytanie: odpowiedź „Nie” na propozycję, więc „Cofnij” wraca do pytania
  const l = Object.values(db.loans || {}).find(l => !l.deleted && !l.paidOff && l.key === f.key);
  if (l) return toast(`To rata kredytu „${l.name}”. Najpierw zmień ratę w Majątek → Kredyt.`, 6000);
  db.fixed[f.key] = { ...db.fixed[f.key], key: f.key, bezOdp: false, deleted: true, niestala: { name: f.name, amount: f.amount, every: f.every || 1, kind: f.kind, scope: f.scope }, upd: Date.now() };
  persist(); render(); toast(f.name + (f.kind === 'inc' ? ': to nie stały wpływ' : ': to nie stała płatność'), 7000, () => { if (!pytanie) return stalaZnowu(f.key); db.fixed[f.key] = { key: f.key, bezOdp: true, upd: Date.now() }; persist(); render(); });
}
function stalaZnowu(key) { const { deleted, niestala, bezOdp, ...o } = db.fixed[key] || {}; db.fixed[key] = { ...o, key, upd: Date.now() }; persist(); render(); }
// oznaczone; starsze wpisy nie mają nazwy, więc biorę ją z wykrytych płatności
function nieStale() {
  const l = Object.values(db.fixed || {}).filter(o => o.deleted && (o.niestala || !o.manual)); if (!l.length) return [];
  const w = DF.detectFixed(db, todayIso());
  return l.map(o => { const f = o.niestala || w.find(x => x.key === o.key); return f && { key: o.key, name: f.name, amount: f.amount, every: f.every || 1, kind: f.kind, scope: f.scope }; }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
}
// rachunek z terminem: jednorazowy (raz) albo pierwszy z powtarzających się
function rachunekDialog(f) {
  const dz = todayIso(), min = (d => { d.setDate(d.getDate() - 31); return isoD(d); })(new Date(dz + 'T12:00')), dniM = m => +monthEnd(m).slice(8);
  const bylo = f ? f.start + '-' + String(Math.min(dniM(f.start), f.day)).padStart(2, '0') : '';
  const btns = [{ label: 'Zapisz', primary: true, onClick: () => {
    const n = $('#raN').value.trim(), a = parseFloat($('#raA').value), d = $('#raD').value, ev = f ? 0 : +$('#raE').value;
    if (!n) { toast('Wpisz nazwę'); return false; } if (!(a > 0)) { toast('Wpisz kwotę większą od zera'); return false; }
    if (!d) { toast('Podaj termin'); return false; } if (d < min && d !== bylo) { toast('Termin minął ponad miesiąc temu. Dodaj to jako wydatek.'); return false; }
    const key = f ? f.key : 'fx' + Date.now().toString(36), m = d.slice(0, 7), stary = db.fixed[key];
    db.fixed[key] = { key, manual: true, name: n, amount: a, day: +d.slice(8), start: m, kind: 'exp', scope: $('#raP').value, cat: $('#raC').value, off: false, ...(ev ? { every: ev, ...(d < dz ? { niezapl: m } : {}) } : { raz: true, every: 1 }), upd: Date.now() };
    persist(); render(); if (f) return toast('Zapisano');
    toast('Dodano rachunek: ' + n, 7000, () => { db.fixed[key] = { ...(stary || db.fixed[key]), deleted: true, upd: Date.now() }; persist(); render(); });
  } }];
  if (f) btns.push({ label: 'Usuń', usun: true, onClick: () => { db.fixed[f.key] = { ...db.fixed[f.key], deleted: true, upd: Date.now() }; persist(); render(); usunieto('Usunięto: ' + f.name, () => { db.fixed[f.key] = { ...db.fixed[f.key], deleted: false, upd: Date.now() }; }); } });
  btns.push({ label: 'Anuluj' });
  dialog(f ? f.name : 'Rachunek do zapłaty', `<label for="raN">Nazwa</label><input id="raN" value="${esc(f ? f.name : '')}" placeholder="np. Ubezpieczenie auta">
    <div class="row"><div class="pp"><label for="raA">Kwota (zł)</label><input id="raA" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(f ? f.amount : '')}"></div>
    <div class="pp"><label for="raD">Termin</label><input id="raD" type="date" min="${min}" value="${bylo || dz}"></div></div>
    ${f ? '' : `<label for="raE">Jak często</label><select id="raE"><option value="0">jednorazowo</option>${Object.entries(EVERY).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>`}
    <div class="nolite"><label for="raP">Zakres</label><select id="raP"><option value="prywatne">prywatne</option><option value="firma"${f && f.scope === 'firma' ? ' selected' : ''}>firma</option></select></div>
    <label for="raC">Kategoria</label><select id="raC">${catOptions(f ? f.cat : DF.resolve(db, 'Inne wydatki'), '', ['exp'])}</select>
    <p class="small mute">Aplikacja niczego nie płaci. Przypomnę o terminie i odejmę kwotę od wolnych środków.</p>`, btns);
}
function fixDialog(f) {
  if (f && f.raz) return rachunekDialog(f);
  const isNew = !f; f = f || { name: '', amount: '', day: +todayIso().slice(8, 10), every: 1, start: todayIso().slice(0, 7), cat: DF.resolve(db, 'Mieszkanie i media'), scope: 'prywatne', kind: 'exp', manual: true };
  const body = `${f.auto ? `<p class="small mute">Wykryte z wyciągów: ${f.months} mies., ostatnio ${esc(fmtD(f.last))}. Twoje zmiany nadpisują wykryte wartości.</p>` : ''}
    <label for="fxN">Nazwa</label><input id="fxN" value="${esc(f.name)}" placeholder="np. Czynsz">
    <div class="row"><div class="pp poz"><label for="fxA">Kwota (zł)</label><input id="fxA" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(f.amount)}"></div>
    <div style="flex:1;min-width:100px"><label for="fxD">Dzień miesiąca</label><input id="fxD" type="number" min="1" max="31" value="${esc(f.day)}"></div></div>
    <div class="row"><div class="pp poz"><label for="fxE">Jak często</label><select id="fxE">${Object.entries(EVERY).map(([k, l]) => `<option value="${k}"${+k === (f.every || 1) ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="pp poz"><label for="fxS">Pierwsza płatność (miesiąc)</label><input id="fxS" type="month" value="${esc(f.start || todayIso().slice(0, 7))}"></div></div>
    <div class="row"><div class="pp poz"><label for="fxK">Rodzaj</label><select id="fxK"><option value="exp"${f.kind !== 'inc' ? ' selected' : ''}>koszt</option><option value="inc"${f.kind === 'inc' ? ' selected' : ''}>wpływ</option></select></div>
    <div class="nolite pp poz"><label for="fxP">Zakres</label><select id="fxP"><option value="prywatne">prywatne</option><option value="firma"${f.scope === 'firma' ? ' selected' : ''}>firma</option></select></div></div>
    ${f.auto ? '' : `<div id="fxZw" class="hidden"><label for="fxZ"></label><select id="fxZ"><option value="tak"${f.niezapl === todayIso().slice(0, 7) ? '' : ' selected'}>Tak, już zapłacony</option><option value="nie"${f.niezapl === todayIso().slice(0, 7) ? ' selected' : ''}>Nie, jeszcze do zapłaty</option></select></div>`}
    <label for="fxC">Kategoria</label><select id="fxC">${catOptions(f.cat)}</select>
    ${isNew ? '' : `<label style="display:flex;gap:8px;align-items:center;color:var(--ink);margin-top:14px"><input type="checkbox" id="fxO" class="auto"${f.off ? ' checked' : ''}> Wyłącz na jakiś czas: zostaje na liście, ale nie liczę jej w rachunkach i prognozie</label>`}`;
  // rachunek dodany ręcznie, którego dzień w tym miesiącu już minął: tylko Ty wiesz, czy jest zapłacony
  const minal = () => { const d = +$('#fxD').value, dz = todayIso(), m = dz.slice(0, 7); return !f.auto && $('#fxK').value !== 'inc' && d >= 1 && Math.min(d, +monthEnd(m).slice(8)) < +dz.slice(8) && DF.dueIn({ every: +$('#fxE').value, start: $('#fxS').value || m }, m); };
  const save = () => {
    const a = parseFloat($('#fxA').value), d = +$('#fxD').value, n = $('#fxN').value.trim();
    if (!n) { toast('Wpisz nazwę'); return false; } if (!(a > 0)) { toast('Wpisz kwotę większą od zera'); return false; }
    if (!(Number.isInteger(d) && d >= 1 && d <= 31)) { toast('Dzień miesiąca to liczba od 1 do 31'); return false; }
    const o = { name: n, amount: a, day: d, every: +$('#fxE').value, start: $('#fxS').value || todayIso().slice(0, 7), kind: $('#fxK').value, scope: $('#fxP').value, cat: $('#fxC').value, off: !!($('#fxO') && $('#fxO').checked), upd: Date.now() };
    if (minal()) o[$('#fxZ').value === 'nie' ? 'niezapl' : 'zaplM'] = todayIso().slice(0, 7);
    if (f.auto) db.fixed[f.key] = { ...o, key: f.key };
    else { const key = f.key || 'fx' + Date.now().toString(36); db.fixed[key] = { ...o, key, manual: true }; }
    persist(); render(); toast('Zapisano');
  };
  const btns = [{ label: 'Zapisz', primary: true, onClick: save }];
  if (f.auto) btns.push({ label: nieStalaTxt(f), onClick: () => nieStala(f) });
  if (!isNew && !f.auto) btns.push({ label: 'Usuń', usun: true, onClick: () => { db.fixed[f.key] = { ...db.fixed[f.key], deleted: true, upd: Date.now() }; persist(); render(); usunieto('Usunięto: ' + f.name, () => { db.fixed[f.key] = { ...db.fixed[f.key], deleted: false, upd: Date.now() }; }); } });
  btns.push({ label: 'Anuluj' });
  dialog(isNew ? 'Nowy stały koszt' : f.name, body, btns, r => { if (f.auto) return; const pyt = () => { r.querySelector('#fxZw').classList.toggle('hidden', !minal()); r.querySelector('[for=fxZ]').textContent = `Czy rachunek za ${MIESIACE[+todayIso().slice(5, 7) - 1]} jest już zapłacony?`; }; pyt(); for (const i of ['#fxD', '#fxE', '#fxS', '#fxK']) r.querySelector(i).addEventListener('input', pyt); });
}
function renderMeters(asOf) {
  const ms = Object.values(db.meters || {}).filter(x => !x.deleted).sort((a, b) => a.name.localeCompare(b.name));
  const nf = (v, d = 1) => v == null ? '—' : v.toLocaleString('pl-PL', { maximumFractionDigits: d });
  $('#mtList').innerHTML = ms.length ? ms.map(x => {
    const s = DF.meterStats(x, asOf), u = x.unit || '', m0 = asOf.slice(0, 7), months = []; for (let k = 11; k >= 0; k--) months.push(DF.addM(m0, -k));
    const vals = months.map(m => s.monthly[m] || 0), mx = Math.max(...vals, 0.0001);
    return `<div class="panel meter" data-id="${esc(x.id)}"><div class="row boki"><h3>${esc(x.name)}</h3><span class="tag">${esc((MKINDS[x.kind] || MKINDS.other)[0])}</span></div>
      <div class="kv"><span>Ostatni odczyt</span><span>${s.last ? nf(s.last.value, 3) + ' ' + esc(u) + ' · ' + esc(fmtD(s.last.date)) : 'brak'}</span>
      <span>Średnio dziennie</span><span>${s.perDay != null ? nf(s.perDay, 2) + ' ' + esc(u) : 'potrzebne 2 odczyty'}</span>
      <span>Zużycie 12 mies.</span><span>${s.year ? nf(s.year) + ' ' + esc(u) : '—'}</span>
      <span>Koszt ~ miesięcznie</span><span>${s.monthCost != null ? zl0.format(s.monthCost) : x.price ? '—' : 'podaj cenę'}</span>
      ${s.yearCost ? `<span>Koszt 12 mies.</span><span>${zl0.format(s.yearCost)}</span>` : ''}
      ${(() => { const f = x.fixKey && DF.fixedList(db, asOf).find(f => f.key === x.fixKey); return f ? `<span>Płacisz</span><span>${zl2.format(f.amount)} ${esc(EVERY[f.every || 1] || '')} · ${esc(f.name)}</span>` : ''; })()}</div>
      ${s.year ? `<div class="mbars" role="img" aria-label="Zużycie w ostatnich 12 miesiącach">${vals.map((v, i) => `<i class="${i === 11 ? 'cur' : ''}" style="height:${(v / mx * 100).toFixed(1)}%" title="${mLabel(months[i])}: ${nf(v)} ${esc(u)}"></i>`).join('')}</div><div class="mlab">${months.map(m => `<span>${MONTHS[+m.slice(5) - 1].slice(0, 1)}</span>`).join('')}</div>` : ''}
      <div class="row g12"><button class="primary" data-a="read">+ Odczyt</button><button data-a="hist">Historia</button><button data-a="edit" class="link">Edytuj</button></div></div>`;
  }).join('') : '<p class="mute">Nie masz jeszcze liczników. Dodaj np. prąd, wodę i gaz.</p>';
  $$('#mtList .meter').forEach(el => { const x = db.meters[el.dataset.id];
    el.querySelector('[data-a=read]').onclick = () => readingDialog(x);
    el.querySelector('[data-a=hist]').onclick = () => historyDialog(x);
    el.querySelector('[data-a=edit]').onclick = () => meterDialog(x); });
}
function meterDialog(x) {
  const isNew = !x; x = x || { name: '', kind: 'power', unit: 'kWh', price: '' };
  dialog(isNew ? 'Nowy licznik' : 'Licznik: ' + x.name, `<label for="mtK">Rodzaj</label><select id="mtK">${Object.entries(MKINDS).map(([k, [l]]) => `<option value="${k}"${x.kind === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
    <label for="mtN">Nazwa</label><input id="mtN" value="${esc(x.name)}" placeholder="np. Prąd – mieszkanie">
    <div class="row"><div style="flex:1;min-width:110px"><label for="mtU">Jednostka</label><input id="mtU" value="${esc(x.unit)}"></div>
    <div style="flex:1;min-width:150px"><label for="mtP">Cena za jednostkę (zł, z opłatami)</label><input id="mtP" type="number" min="0" step="0.0001" inputmode="decimal" value="${esc(x.price ?? '')}" placeholder="np. 1,10"></div></div>
    <p class="note">Cenę znajdziesz na rachunku: kwota brutto ÷ zużycie z rachunku. Wtedy szacunek obejmie też opłaty stałe.</p>
    <label for="mtF">Płatność za to medium (z płatności stałych)</label><select id="mtF"><option value="">— brak —</option>${DF.fixedList(db).filter(f => f.kind === 'exp').map(f => `<option value="${esc(f.key)}"${f.key === x.fixKey ? ' selected' : ''}>${esc(f.name)} · ${zl2.format(f.amount)}</option>`).join('')}</select>
    <p class="note">Połączenie pokaże przy płatności zużycie, a przy liczniku – ile faktycznie płacisz.</p>`,
    [{ label: 'Zapisz', primary: true, onClick: () => {
      const n = $('#mtN').value.trim() || MKINDS[$('#mtK').value][0], pr = parseFloat($('#mtP').value);
      const id = x.id || 'mt' + Date.now().toString(36);
      db.meters[id] = { ...(db.meters[id] || { readings: [] }), id, name: n, kind: $('#mtK').value, unit: $('#mtU').value.trim(), price: pr > 0 ? pr : null, fixKey: $('#mtF').value || null, upd: Date.now() };
      persist(); render(); toast('Zapisano licznik');
      if (isNew) setTimeout(() => readingDialog(db.meters[id]), 50);
    } }, ...(isNew ? [] : [{ label: 'Anuluj' }, { label: 'Usuń licznik', usun: true, onClick: () => { db.meters[x.id] = { ...x, deleted: true, upd: Date.now() }; persist(); render(); usunieto('Usunięto licznik: ' + x.name, () => { db.meters[x.id] = { ...db.meters[x.id], deleted: false, upd: Date.now() }; }); } }]), ...(isNew ? [{ label: 'Anuluj' }] : [])],
    root => { $('#mtK').onchange = e => { const [l, u] = MKINDS[e.target.value]; $('#mtU').value = u; if (!$('#mtN').value) $('#mtN').placeholder = l; }; });
}
function readingDialog(x) {
  const rd = [...(x.readings || [])].sort((a, b) => a.date.localeCompare(b.date)), last = rd[rd.length - 1];
  dialog('Odczyt: ' + x.name, `${last ? `<p class="small mute">Poprzedni: ${last.value.toLocaleString('pl-PL')} ${esc(x.unit || '')} (${esc(fmtD(last.date))})</p>` : '<p class="small mute">Pierwszy odczyt to punkt startowy – zużycie policzę od drugiego.</p>'}
    <div class="row"><div class="pp"><label for="rdD">Data</label><input id="rdD" type="date" value="${todayIso()}"></div>
    <div class="pp"><label for="rdV">Stan licznika (${esc(x.unit || '')})</label><input id="rdV" type="number" min="0" step="0.001" inputmode="decimal"></div></div>`,
    [{ label: 'Zapisz odczyt', primary: true, onClick: () => {
      const d = $('#rdD').value, v = parseFloat($('#rdV').value);
      if (!d || !(v >= 0)) { toast('Podaj datę i stan licznika'); return false; }
      const before = rd.filter(r => r.date < d).pop(), after = rd.find(r => r.date > d);
      if ((before && v < before.value) || (after && v > after.value)) { toast('Stan nie pasuje do odczytów obok – licznik liczy tylko w górę. Jeśli wymieniono licznik, dodaj nowy licznik.', 6000); return false; }
      x.readings = rd.filter(r => r.date !== d).concat({ date: d, value: v }).sort((a, b) => a.date.localeCompare(b.date)); x.upd = Date.now();
      persist(); render(); toast('Zapisano odczyt');
    } }, { label: 'Anuluj' }]);
}
function historyDialog(x) {
  const rd = [...(x.readings || [])].sort((a, b) => b.date.localeCompare(a.date));
  const rows = rd.map((r, i) => { const p = rd[i + 1], used = p ? r.value - p.value : null, days = p ? Math.round((new Date(r.date + 'T12:00') - new Date(p.date + 'T12:00')) / 864e5) : null;
    return `<tr><td>${esc(fmtD(r.date))}</td><td class="num">${r.value.toLocaleString('pl-PL')}</td><td class="num">${used != null ? used.toLocaleString('pl-PL', { maximumFractionDigits: 2 }) + ' / ' + days + ' dni' : '—'}</td><td><button class="link" data-d="${esc(r.date)}">usuń</button></td></tr>`; }).join('');
  dialog('Odczyty: ' + x.name, rd.length ? `<div class="scroll"><table class="mini"><thead><tr><th>Data</th><th class="num">Stan</th><th class="num">Zużycie</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="mute">Brak odczytów.</p>', [{ label: 'Zamknij' }], root => {
    root.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const r0 = x.readings || []; x.readings = r0.filter(r => r.date !== b.dataset.d); x.upd = Date.now(); persist(); render(); historyDialog(x);
      usunieto('Usunięto odczyt', () => { const y = db.meters[x.id] || x; y.readings = r0; y.upd = Date.now(); if ($('#dlgT').textContent === 'Odczyty: ' + x.name) closeDlg(); }); });
  });
}

// ---------- FIRMA: inFakt ----------
const IFK_BASE = 'https://api.infakt.pl/v3';
// tajny kod pośrednika – tylko gdy zapytania idą przez pośrednika
const pxHdr = () => { const t = (db.settings.proxyToken || ''), p = (db.settings.infakt || {}).proxy; return t && p ? { 'X-DF-Token': t } : {}; };
const IFK_PROXY = `// Pośrednik dla aplikacji Domowe Finanse: inFakt (tylko odczyt) i Splitwise
// Wersja 2: tajny kod DF_TOKEN (Settings → Variables and Secrets) – bez niego obcy nie użyją pośrednika
export default {
  async fetch(req, env) {
    const ORIGIN = 'https://adamlosinski.github.io';
    const cors = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'X-inFakt-ApiKey, Authorization, Content-Type, Accept, X-DF-Token', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Max-Age': '86400', 'Cache-Control': 'no-store' };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.headers.get('Origin') !== ORIGIN) return new Response('Forbidden', { status: 403 });
    if (env && env.DF_TOKEN && req.headers.get('X-DF-Token') !== env.DF_TOKEN) return new Response('Unauthorized', { status: 401, headers: cors });
    const u = new URL(req.url);
    let r;
    const sw = /^\\/sw\\/(get_current_user|get_friends|get_expenses|get_categories|create_expense)$/.exec(u.pathname);
    if (sw) {
      const post = sw[1] === 'create_expense';
      if (req.method !== (post ? 'POST' : 'GET')) return new Response('Method not allowed', { status: 405 });
      r = await fetch('https://secure.splitwise.com/api/v3.0/' + sw[1] + u.search, { method: req.method, body: post ? await req.text() : undefined,
        headers: { Authorization: req.headers.get('Authorization') || '', 'Content-Type': 'application/json', Accept: 'application/json' } });
    } else {
      if (req.method !== 'GET') return new Response('Method not allowed', { status: 405 });
      if (!/^\\/(invoices|corrective_invoices|documents\\/costs|insurance_fees|income_taxes|vat_taxes|unified_vat_taxes|saf_v7_files)\\.json$/.test(u.pathname)) return new Response('Not found', { status: 404 });
      r = await fetch('https://api.infakt.pl/v3' + u.pathname + u.search, { headers: { 'X-inFakt-ApiKey': req.headers.get('X-inFakt-ApiKey') || '', Accept: 'application/json' } });
    }
    return new Response(r.body, { status: r.status, headers: { ...cors, 'Content-Type': 'application/json' } });
  }
};`;
ui.missLimit = 30; ui.ifkBusy = false;
$('#ifkInvF').onchange = () => renderFirmTab();
$('#ifkMissMore').onclick = () => { ui.missLimit += 60; renderFirmTab(); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function ifkGet(path, params, tries = 0) {
  const s = db.settings.infakt || {}, base = (s.proxy || IFK_BASE).replace(/\/+$/, '');
  const url = base + path + (params ? '?' + new URLSearchParams(params) : '');
  let res;
  try { res = await fetch(url, { headers: { 'X-inFakt-ApiKey': s.key, Accept: 'application/json', ...pxHdr() } }); }
  catch (e) { const err = new Error('Przeglądarka nie dostała odpowiedzi od inFaktu'); err.cors = true; throw err; }
  if (res.status === 429 && tries < 3) { await sleep(2500 * (tries + 1)); return ifkGet(path, params, tries + 1); }
  if (!res.ok) { const err = new Error('HTTP ' + res.status); err.status = res.status; throw err; }
  return res.json();
}
async function ifkList(path, q, max) {
  const out = [];
  for (let off = 0; off < max; off += 100) {
    const r = await ifkGet(path, { ...q, offset: off, limit: 100, pagination_without_total: true });
    const e = r.entities || []; out.push(...e);
    if (e.length < 100) break; await sleep(300);
  }
  return out;
}
const ifkErr = e => e.cors ? 'Przeglądarka zablokowała połączenie z inFaktem (zabezpieczenie CORS). Potrzebny jest pośrednik – instrukcja poniżej.'
  : e.status === 401 ? 'inFakt odrzucił klucz: jest nieprawidłowy, unieważniony albo nie ma potrzebnych uprawnień.'
  : e.status === 402 ? 'API nie jest dostępne w Twoim planie inFaktu albo wyczerpano limit.'
  : e.status === 423 ? 'inFakt wymaga potwierdzenia e-maila lub weryfikacji tożsamości na koncie.'
  : e.status === 429 ? 'Za dużo zapytań do inFaktu – spróbuj za kilka minut.' : 'Nie udało się pobrać danych z inFaktu. Spróbuj za kilka minut. (' + (e.message || e) + ')';
async function ifkSync(manual) {
  const s = db.settings.infakt || {};
  if (!s.key || ui.ifkBusy) return;
  ui.ifkBusy = true; if (ui.view === 'firm') renderFirmTab();
  const from = DF.addM(todayIso().slice(0, 7), -12) + '-01', warn = [];
  try {
    const invoices = await ifkList('/invoices.json', { 'q[invoice_date_gteq]': from, order: 'invoice_date desc' }, 1000);
    let costs = [];
    try { costs = await ifkList('/documents/costs.json', { 'q[issue_date_gteq]': from, order: 'issue_date desc' }, 2000); } catch (e) { if (e.status === 401 || e.status === 403) warn.push('koszty (brak uprawnienia „Koszty – odczyt”)'); else throw e; }
    const acc = {};
    for (const [k, path] of [['zus', '/insurance_fees.json'], ['pit', '/income_taxes.json'], ['vat', '/unified_vat_taxes.json']]) {
      try { acc[k] = (await ifkGet(path, { offset: 0, limit: 15, order: 'payment_date desc' })).entities || []; await sleep(250); }
      catch (e) { if (k === 'vat' && e.status === 404) { try { acc[k] = (await ifkGet('/vat_taxes.json', { offset: 0, limit: 15 })).entities || []; } catch { acc[k] = []; warn.push('VAT (pośrednik nie przepuszcza nowej ścieżki – zaktualizuj jego kod)'); } } else if (e.status === 401 || e.status === 403) { acc[k] = []; warn.push({ zus: 'ZUS', pit: 'podatek dochodowy', vat: 'VAT' }[k] + ' (brak dostępu do księgowości)'); } else throw e; }
    }
    db.infakt = { ...DF.normInfakt({ invoices, costs, ...acc }), fetched: Date.now(), costFrom: from, warn, err: '' };
    persist(); if (manual) toast('Pobrano dane z inFaktu');
  } catch (e) {
    db.infakt = { ...(db.infakt || {}), err: ifkErr(e), cors: !!e.cors, errAt: Date.now() };
    if (manual) toast(ifkErr(e), 7000);
  } finally { ui.ifkBusy = false; render(); }
}
function maybeIfkSync() { const s = db.settings.infakt || {}, f = (db.infakt || {}).fetched || 0; if (s.key && navigator.onLine && Date.now() - f > 6 * 3600e3) ifkSync(false); }
function renderFw() {
  const fs = db.settings.fw || {}, r = DF.firmWithdraw(db, todayIso(), { accrued: !!fs.accrued }), el = $('#fwPanel');
  if (!r.has) { el.innerHTML = `<h2>Ile możesz wypłacić z firmy</h2><p class="mute">Oznacz konto firmowe w Ustawieniach → Moje konta (typ „firmowe”) i wczytaj jego wyciąg – wtedy policzę, ile możesz bezpiecznie przelać na konto prywatne.</p>`; return; }
  const SRC = { infakt: 'z inFaktu', est: 'szacunek z faktur w inFakcie', none: 'kwota jeszcze nieznana', avg: 'średnio z ostatnich 6 miesięcy', fixed: 'stały koszt z wyciągów' };
  const w = (a, b, v, c = '') => `<div${c ? ` class="${c}"` : ''}><span>${a}${b ? `<small>${b}</small>` : ''}</span><span class="num">${v}</span></div>`;
  const line = i => w(esc(i.name), `${i.overdue ? '<b class="hot">po terminie</b> ' : ''}${fmtD(i.date)}, ${SRC[i.src] || ''}${(db.settings.oplacone || {})[(i.key || i.name) + '|' + i.date] ? ', opłacone, czekam na wyciąg' : ''}${i.est ? ` (należny ${zl2.format(i.est.out)} − naliczony ${zl2.format(i.est.inn)})` : ''}`, i.src === 'none' ? '—' : '−' + zl2.format(i.amount));
  el.innerHTML = `<div class="skad">${w('Na koncie firmowym', lastImport(true) ? 'z wyciągów do ' + fmtD(lastImport(true)) : '', zl2.format(r.bank))}${r.reczne.map(x => w(esc(x.name), `${fmtD(x.date)}, dopisane ręcznie – nie ma go jeszcze na wyciągu`, (x.amount < 0 ? '−' : '+') + zl2.format(Math.abs(x.amount)))).join('')}${r.items.map(line).join('')}
    ${r.vat && r.vatBal ? w('VAT zapłacony z rachunku VAT', `jest na nim ${zl2.format(r.vatBal)}, więc z konta głównego schodzi ${zl2.format(r.vatFromMain)}`, '+' + zl2.format(r.vat - r.vatFromMain)) : ''}
    ${w('Możesz wypłacić', r.can < 0 ? 'na podatki i koszty brakuje ' + zl2.format(-r.can) : '', zl2.format(Math.max(0, r.can)), 'raz')}</div>
    ${r.nast.items.length ? `<h3 style="margin:20px 0 4px">W następnym miesiącu</h3><div class="skad" id="fwNx">${r.nast.items.map(line).join('')}
      ${r.nast.vatCov > 0.005 ? w('VAT zapłacony z rachunku VAT', '', '+' + zl2.format(r.nast.vatCov)) : ''}
      ${r.nast.sum >= 1 ? w(r.can >= r.nast.sum ? 'Zostanie, jeśli to odłożysz' : 'Tyle trzeba jeszcze zebrać', r.nast.unknown ? 'bez pozycji o nieznanej kwocie' : '', zl2.format(Math.abs(r.can - r.nast.sum)), 'raz') : ''}</div>` : ''}
    ${r.accrued ? `<label class="small" style="display:flex;gap:8px;align-items:flex-start;margin-top:10px"><input type="checkbox" id="fwAcc"${fs.accrued ? ' checked' : ''} style="flex:none;width:auto;min-height:0;margin-top:3px"><span>Odłóż też ${esc(r.accrued.name.replace(' – naliczony do dziś', ''))}: ${zl2.format(r.accrued.amount)} (szacunek z dotychczasowych faktur, płatny ${fmtD(r.accrued.date)})</span></label>` : ''}
    ${r.unknown ? `<p class="note">${r.unknown} ${r.unknown === 1 ? 'pozycja nie ma' : 'pozycje nie mają'} jeszcze kwoty – zostaw zapas${(db.settings.infakt || {}).key ? '' : ' albo połącz inFakt, żeby znać kwoty'}.</p>` : ''}
    <p class="small mute">Stały koszt, który nie jest kosztem firmy, zmienisz albo wyłączysz w „Stałe koszty”.</p>`;
  const cb = $('#fwAcc'); if (cb) cb.onchange = () => { db.settings.fw = { ...(db.settings.fw || {}), accrued: cb.checked }; db.settings.upd = Date.now(); persist(); render(); };
}
function renderFirmTab() {
  const s = db.settings.infakt || {}, d = db.infakt || {}, has = !!s.key, fetched = d.fetched ? new Date(d.fetched).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : 'jeszcze nie';
  const proxyHelp = `<details class="g12"${d.cors ? ' open' : ''}><summary class="small klik">Pośrednik (gdy przeglądarka blokuje połączenie)</summary>
    <p class="small">Jeśli inFakt nie pozwala łączyć się prosto ze strony, potrzebny jest mały pośrednik na darmowym koncie Cloudflare: Workers &amp; Pages → Create → Worker → wklej poniższy kod → Deploy, a adres Workera (np. https://infakt.twoja-nazwa.workers.dev) wpisz poniżej. Pośrednik przepuszcza tylko odczyt faktur, kosztów i zobowiązań, tylko z Twojej aplikacji i niczego nie zapisuje.</p>
    <pre class="small" style="white-space:pre-wrap;background:var(--soft);padding:10px;border-radius:8px;max-height:220px;overflow:auto">${esc(IFK_PROXY)}</pre>
    <button id="ifkCopy">Kopiuj kod</button>
    <label for="ifkProxy">Adres pośrednika (opcjonalnie)</label><input id="ifkProxy" placeholder="https://….workers.dev" value="${esc(s.proxy || '')}" spellcheck="false" autocomplete="off"></details>`;
  $('#ifkConn').innerHTML = has ? `<div class="row boki"><h2 class="m0">inFakt</h2><span class="tag ${d.err ? 'tax' : 'ok'}">${d.err ? 'błąd połączenia' : 'połączono'}</span></div>
      <p class="small mute" style="margin:6px 0 0">Ostatnio pobrano: ${esc(fetched)}${d.inv ? ` · faktur: ${Object.keys(d.inv).length} · kosztów: ${Object.keys(d.cost || {}).length} · zobowiązań: ${Object.keys(d.tax || {}).length}` : ''}. Odświeżam sam co 6 godzin przy otwarciu aplikacji.</p>
      ${d.err ? `<p class="verdict g10">${esc(d.err)}</p>` : ''}${(d.warn || []).length ? `<p class="note">Bez dostępu: ${esc(d.warn.join(', '))}. Możesz dodać uprawnienia do klucza w inFakcie.</p>` : ''}
      <div class="row g12"><button class="primary" id="ifkRef"${ui.ifkBusy ? ' disabled' : ''}>${ui.ifkBusy ? 'Pobieram…' : 'Odśwież teraz'}</button><button id="ifkKeyB">Zmień klucz</button><button class="link" id="ifkOff">Odłącz inFakt</button></div>${proxyHelp}`
    : `<h2>Połącz z inFaktem</h2>
      <ol class="small" style="padding-left:18px;margin:6px 0 10px"><li>W inFakcie wejdź w Ustawienia → Konto inFakt → Klucze API i utwórz nowy klucz.</li><li>Zaznacz tylko <b>odczyt</b>: faktury, koszty, księgowość. Zapisu nie potrzebuję – aplikacja nic w inFakcie nie zmienia.</li><li>Skopiuj klucz i wklej go poniżej. Nikomu go nie wysyłaj, także mnie w czacie.</li></ol>
      <label for="ifkKey">Klucz API inFakt</label><input id="ifkKey" type="password" autocomplete="off" spellcheck="false" placeholder="wklej klucz">
      <p class="note">Klucz zapisuję zaszyfrowany razem z Twoimi danymi (to samo hasło), więc zadziała też na telefonie po synchronizacji. W każdej chwili możesz go unieważnić w inFakcie.</p>
      <button class="primary" id="ifkSave">Połącz i pobierz dane</button>${proxyHelp}`;
  const saveProxy = () => { const el = $('#ifkProxy'); if (el) s.proxy = el.value.trim(); };
  if ($('#ifkCopy')) $('#ifkCopy').onclick = async () => { try { await navigator.clipboard.writeText(IFK_PROXY); toast('Skopiowano kod pośrednika'); } catch { toast('Nie udało się skopiować – zaznacz kod ręcznie'); } };
  if ($('#ifkProxy')) $('#ifkProxy').onchange = () => { db.settings.infakt = { ...(db.settings.infakt || {}), proxy: $('#ifkProxy').value.trim(), upd: Date.now() }; db.settings.upd = Date.now(); persist(); };
  if ($('#ifkSave')) $('#ifkSave').onclick = () => { const k = $('#ifkKey').value.trim(); if (k.length < 10) { toast('Wklej cały klucz API'); return; } saveProxy(); db.settings.infakt = { ...s, key: k, upd: Date.now() }; db.settings.upd = Date.now(); persist(); ifkSync(true); };
  if ($('#ifkRef')) $('#ifkRef').onclick = () => ifkSync(true);
  if ($('#ifkKeyB')) $('#ifkKeyB').onclick = () => dialog('Nowy klucz API inFakt', '<label for="ifkK2">Klucz API</label><input id="ifkK2" type="password" autocomplete="off" spellcheck="false">', [{ label: 'Zapisz i pobierz', primary: true, onClick: () => { const k = $('#ifkK2').value.trim(); if (k.length < 10) { toast('Wklej cały klucz'); return false; } db.settings.infakt = { ...s, key: k, upd: Date.now() }; db.settings.upd = Date.now(); persist(); ifkSync(true); } }, { label: 'Anuluj' }]);
  if ($('#ifkOff')) $('#ifkOff').onclick = () => dialog('Odłączyć inFakt?', '<p>Usunę klucz i pobrane z inFaktu dane z aplikacji (na wszystkich urządzeniach po synchronizacji). Twoje konto w inFakcie się nie zmieni – klucz unieważnij też tam.</p>', [{ label: 'Odłącz', primary: true, onClick: () => { db.settings.infakt = { upd: Date.now() }; db.infakt = { fetched: Date.now() }; db.settings.upd = Date.now(); persist(); render(); toast('Odłączono inFakt'); } }, { label: 'Anuluj' }]);
  const ready = has && d.inv;
  for (const id of ['#ifkKpis', '#ifkTaxP']) $(id).classList.toggle('hidden', !ready);
  $$('.ifkR').forEach(p => p.classList.toggle('hidden', !ready));
  if (!ready) return;
  const asOf = todayIso(), mt = Object.values(DF.matchTaxes(db)).sort((a, b) => b.due.localeCompare(a.due)), mi = DF.matchInvoices(db);
  const open = mi.list.filter(i => !i.paidBank && !i.paidInfakt), over = open.filter(i => i.due && i.due < asOf);
  const toPay = mt.filter(x => !['paid', 'paidInfakt', 'zero', 'open'].includes(x.state) && !(x.state === 'diff' && x.paid));
  const miss = DF.missingCosts(db), y = asOf.slice(0, 4), yInv = mi.list.filter(i => i.date.startsWith(y));
  $('#ifkKpis').innerHTML = [['Należności', open.reduce((a, i) => a + (i.left != null ? i.left : i.gross) - i.got, 0), plZm(open.length, 'nieopłacona faktura', 'nieopłacone faktury', 'nieopłaconych faktur')], ['Po terminie', over.reduce((a, i) => a + (i.left != null ? i.left : i.gross) - i.got, 0), over.length ? plZm(over.length, 'faktura', 'faktury', 'faktur') + ', najstarsza ' + plZm(Math.round((new Date(asOf) - new Date(over.map(i => i.due).sort()[0])) / 864e5), 'dzień', 'dni', 'dni') + ' po terminie' : 'nic nie zalega', over.length ? 'hero' : ''],
    ['Podatki i ZUS do zapłaty', toPay.reduce((a, x) => a + x.amount, 0), toPay.length ? 'najbliższy termin ' + fmtD(toPay.map(x => x.due).sort()[0]) : 'wszystko zapłacone'], ['Faktury bez kosztu', miss.reduce((a, t) => a - DF.pln(db, t), 0), plZm(miss.length, 'wydatek firmowy', 'wydatki firmowe', 'wydatków firmowych') + ' bez dokumentu']]
    .map(([l, v, dd, c]) => `<div class="kpi ${c || ''}"><div class="l">${esc(l)}</div><div class="v">${zl0.format(v)}</div><div class="d">${esc(dd)}</div></div>`).join('');
  const days = iso => Math.round((new Date(iso + 'T12:00') - new Date(asOf + 'T12:00')) / 864e5);
  const tst = x => x.state === 'paid' ? `<span class="tag ok">zapłacone ${esc(fmtD(x.txDate))}</span>` : x.state === 'paidInfakt' ? '<span class="tag ok">zapłacone wg inFaktu</span>' : x.state === 'zero' ? '<span class="tag">nic do zapłaty</span>' : x.state === 'open' ? '<span class="tag">inFakt jeszcze tego nie policzył – miesiąc trwa</span>'
    : x.state === 'diff' ? `<span class="tag tax">przelew ${esc(fmtD(x.txDate))}: ${zl2.format(x.txAmount)} – inna kwota</span>` : days(x.due) < 0 ? `<span class="tag tax">po terminie – nie widzę przelewu</span>` : `<span class="tag">do zapłaty${days(x.due) === 0 ? ' dziś' : ' za ' + plZm(days(x.due), 'dzień', 'dni', 'dni')}</span>`;
  $('#ifkTax').innerHTML = mt.length ? mt.slice(0, 15).map(x => `<div><span class="dd">${esc(x.due.slice(8, 10) + '.' + x.due.slice(5, 7))}<small>${esc(x.due.slice(0, 4))}</small></span>
    <span class="nm">${esc(x.name)}<small>${tst(x)}${x.state === 'paidInfakt' ? ' – przelewu nie ma na wyciągach, może z konta, z którego nie wczytujesz wyciągów' : ''}</small></span><span class="am">${zl2.format(x.amount)}</span></div>`).join('') : '<p class="mute">Brak zobowiązań w inFakcie (albo brak dostępu do księgowości).</p>';
  const fl = $('#ifkInvF').value, ago = DF.addM(asOf.slice(0, 7), -12);
  const invs = mi.list.filter(i => fl === 'open' ? !i.paidBank && !i.paidInfakt : fl === 'diff' ? i.paidBank && !i.paidInfakt : i.date >= ago);
  $('#ifkInv').innerHTML = invs.length ? invs.map(i => {
    const leftV = (i.left != null ? i.left : i.gross) - (i.paidInfakt ? 0 : i.got), st = i.paidBank ? `<span class="tag ok">opłacona – wyciąg ${esc(fmtD(i.pays[i.pays.length - 1].date))}</span>${i.paidInfakt ? '' : ' <span class="tag tax">w inFakcie nieoznaczona</span>'}`
      : i.paidInfakt ? '<span class="tag ok">opłacona wg inFaktu</span>' : i.due && days(i.due) < 0 ? `<span class="tag tax">po terminie ${plZm(-days(i.due), 'dzień', 'dni', 'dni')}</span>` : `<span class="tag">termin ${esc(fmtD(i.due))}</span>`;
    return `<div><span class="dd">${esc(i.date.slice(8, 10) + '.' + i.date.slice(5, 7))}<small>${esc(i.date.slice(0, 4))}</small></span>
      <span class="nm">${esc(i.number)} · ${esc(i.client)}<small>${st}${i.got > 0 && !i.paidBank ? ' · wpłynęło ' + zl2.format(i.got) : ''}</small></span>
      <span class="am">${zl2.format(i.gross)}${!i.paidBank && !i.paidInfakt && leftV > 0.01 && Math.abs(leftV - i.gross) > 0.01 ? `<small>zostało ${zl2.format(leftV)}</small>` : ''}</span></div>`;
  }).join('') : `<p class="mute">${fl === 'open' ? 'Wszystkie faktury opłacone.' : 'Brak faktur.'}</p>`;
  $('#ifkMiss').innerHTML = miss.length ? miss.slice(0, ui.missLimit).map(t => `<div data-id="${esc(t.id)}"><span class="dd">${esc(t.date.slice(8, 10) + '.' + t.date.slice(5, 7))}<small>${esc(t.date.slice(0, 4))}</small></span>
    <span class="nm"><button type="button" class="wb" data-open>${esc(DF.label(t))}<small>${esc(t.cat)} · ${esc(t.title)}</small></button></span>
    <span class="am">${zl2.format(-DF.pln(db, t))}<small><button class="link" data-no>Nie potrzeba</button></small></span></div>`).join('') : '<p class="mute">Do wszystkich wydatków firmowych są dokumenty kosztowe.</p>';
  $('#ifkMissMore').classList.toggle('hidden', miss.length <= ui.missLimit);
  $$('#ifkMiss [data-id]').forEach(el => { const t = db.tx[el.dataset.id];
    el.querySelector('[data-open]').onclick = () => txDialog(t);
    el.querySelector('[data-no]').onclick = () => { t.noInv = true; t.upd = Date.now(); persist(); renderFirmTab(); toast(DF.label(t) + ': faktura niepotrzebna', 7000, () => { const y = db.tx[t.id] || t; y.noInv = false; y.upd = Date.now(); persist(); render(); }); }; });
  // oznaczone „nie wymaga faktury” – podgląd i cofnięcie
  const noInv = allTx().filter(t => !t.deleted && t.noInv && t.scope === 'firma').sort((a, b) => b.date.localeCompare(a.date));
  $('#ifkNoInv').innerHTML = noInv.length ? `<button class="link" id="ifkNoInvBtn">Oznaczone jako „nie potrzeba”: ${noInv.length}</button>` : '';
  if (noInv.length) $('#ifkNoInvBtn').onclick = () => dialog('Faktura niepotrzebna', `<p class="small mute">Te wydatki nie pojawiają się na liście braków. Cofnij, jeśli faktura jednak jest potrzebna.</p>` +
    noInv.map(t => `<div class="row" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--rule)"><span>${esc(fmtD(t.date))} · ${esc(DF.label(t))}<br><small class="mute">${zl2.format(-DF.pln(db, t))}</small></span><button class="link" data-u="${esc(t.id)}">cofnij</button></div>`).join(''),
    [{ label: 'Zamknij', primary: true }], () => $$('#dlgB [data-u]').forEach(b => b.onclick = () => { const t = db.tx[b.dataset.u] || (ROOT || db).tx[b.dataset.u]; if (t) { t.noInv = false; t.upd = Date.now(); persist(); } closeDlg(); renderFirmTab(); toast('Przywrócono na listę braków'); }));
}

// ---------- OSZCZĘDNOŚCI ----------
function spark(fn, endM) {
  const ms = []; for (let k = 11; k >= 0; k--) ms.push(prevM(endM, k));
  const vals = ms.map(m => { const v = fn(monthEnd(m)); return v == null ? null : v; });
  const ok = vals.filter(v => v != null); if (ok.length < 2) return '';
  const mn = Math.min(...ok), mx = Math.max(...ok), rng = mx - mn || 1;
  const pts = vals.map((v, i) => v == null ? null : [(i / 11 * 100).toFixed(1), (36 - (v - mn) / rng * 32).toFixed(1)]).filter(Boolean);
  return `<svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="Saldo w ostatnich 12 miesiącach"><polyline fill="none" stroke="var(--inc)" stroke-width="2" vector-effect="non-scaling-stroke" points="${pts.map(x => x.join(',')).join(' ')}"/></svg>`;
}
function pointDialog(o) {
  const inv = o.type === 'invest', pts = (o.points || []).slice().sort((a, b) => b.date.localeCompare(a.date));
  dialog((inv ? 'Wycena: ' : 'Stan konta: ') + o.name, `<p class="small mute">${inv ? 'Wpisz aktualną wartość portfela. Aplikacja doliczy kolejne wpłaty i wypłaty, a przy następnej wycenie pokaże wynik inwestycji.' : 'Wpisz saldo z banku na wybrany dzień. Aplikacja doliczy przelewy z Twoich kont bieżących.'}</p>
    <div class="row"><div class="pp"><label for="ptD">Dzień</label><input id="ptD" type="date" value="${isoD(new Date())}"></div>
    <div class="pp"><label for="ptA">Kwota (zł)</label><input id="ptA" type="number" step="0.01" inputmode="decimal"></div></div>
    ${pts.length ? `<h3 style="margin-top:14px">Wpisane wcześniej</h3><table class="mini"><tbody>${pts.map(x => `<tr><td>${esc(fmtD(x.date))}</td><td class="num">${zl0.format(x.amount)}</td><td><button class="link" data-d="${esc(x.date)}">usuń</button></td></tr>`).join('')}</tbody></table>` : ''}`, [
    { label: 'Zapisz', primary: true, onClick: () => {
      const d = $('#ptD').value, a = parseFloat($('#ptA').value);
      if (!d || isNaN(a)) { toast('Podaj dzień i kwotę'); return false; }
      o.points = (o.points || []).filter(x => x.date !== d); o.points.push({ date: d, amount: a }); o.upd = Date.now(); persist(); render(); toast('Zapisano');
    } }, { label: 'Anuluj' }], root => {
    root.querySelectorAll('button[data-d]').forEach(b => b.onclick = () => {
      const p = o.points.find(x => x.date === b.dataset.d), akt = () => db.own[o.id] || o; o.points = o.points.filter(x => x !== p); o.upd = Date.now(); persist(); render(); closeDlg(); pointDialog(o);
      toast(`Usunięto stan z ${fmtD(p.date)}`, 9000, () => { const y = akt(); y.points = (y.points || []).filter(x => x.date !== p.date).concat(p); y.upd = Date.now(); persist(); render(); if (!$('#dlg').classList.contains('hidden') && $('#ptD')) { closeDlg(); pointDialog(y); } });
    });
  });
}

// ---------- IMPORT ----------
function renderImp() {
  $('#impLog').innerHTML = db.log.length ? `<table><thead><tr><th>Kiedy</th><th>Plik</th><th>Konto</th><th class="num">Nowe</th><th class="num">Powtórki</th></tr></thead><tbody>${db.log.map(l => `<tr><td class="num" style="text-align:left">${esc(new Date(l.at).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }))}</td><td>${esc(l.file)}</td><td>${esc(l.acc)}</td><td class="num">${l.added}</td><td class="num">${l.dup}</td></tr>`).join('')}</tbody></table>` : '<p class="mute">Nie ma tu jeszcze żadnego wyciągu.</p>'; cardify('#impLog');
}

// ---------- USTAWIENIA ----------
const KINDS = { exp: 'wydatek', inc: 'wpływ', sav: 'oszczędności', tr: 'pomijana (przelew)' };
function cardify(sel) {
  const el = typeof sel === 'string' ? $(sel) : sel; if (!el) return;
  const hs = [...el.querySelectorAll('thead th')].map(th => th.textContent.trim());
  el.querySelectorAll('tbody tr').forEach(tr => { if (tr.classList.contains('gh')) return; [...tr.children].forEach((td, i) => { if (hs[i]) td.dataset.l = hs[i]; }); });
}
function renderSet() {
  $$('#v-set [data-sp]').forEach(el => el.classList.toggle('hidden', ui.setPage !== 'all' && el.dataset.sp !== ui.setPage));
  renderSw(); renderProxyPanel();
  { const tax = db.settings.taxDates || {}; $('#taxOn').checked = tax.on !== false; $('#vatOn').checked = tax.vat !== false; $('#vatOn').disabled = tax.on === false; }
  { const R = ROOT || db, on = !LITE && !R.settings.cats2026 && ['Jedzenie i zakupy', 'Transport'].some(n => DF.catOf(R, n));
    $('#nc26').innerHTML = on ? `<div class="note" style="margin:10px 0;padding:12px;border:1px solid var(--rule);border-radius:6px"><b>Nowy podział kategorii</b><p class="small mute" style="margin:4px 0 8px">Mieszkanie, Samochód i dojazdy, Codzienne, Zobowiązania – z rozdzieleniem zakupów, transportu i wydatków w walutach. Najpierw zobaczysz podgląd.</p><button id="nc26Btn">Pokaż podgląd</button></div>` : '';
    if (on) $('#nc26Btn').onclick = cats2026Dialog; }
  const all = allTx(), catCount = {}, xfCount = {};
  const accCount = {};
  for (const t of all) { catCount[t.cat] = (catCount[t.cat] || 0) + 1; accCount[t.acc] = (accCount[t.acc] || 0) + 1; if (t.xfer) xfCount[t.xfer.key] = (xfCount[t.xfer.key] || 0) + 1; }
  // kategorie: Wydatki/Wpływy → rodzaj → kategoria, alfabetycznie
  // w Budżecie domowym nie ma firmy, więc pustej grupy „Firma” nie pokazuję
  const pustaFirma = g => LITE && g.name === 'Firma' && !db.categories.some(c => !c.deleted && c.group === g.id);
  const grpOpts = (kind, sel) => DF.groupList(db, kind).filter(g => g.id === sel || !pustaFirma(g)).map(g => `<option value="${esc(g.id)}"${g.id === sel ? ' selected' : ''}>${esc(g.name)}</option>`).join('');
  let rows = ''; const mob = matchMedia('(max-width:699px)').matches; // na telefonie grupy są zwijane
  for (const k of KORDER) for (const g of DF.groupList(db, k)) {
    const cs = catsSorted(k).filter(c => DF.groupOf(db, c).id === g.id); if (!cs.length) continue;
    rows += `<tr class="gh" data-gid="${esc(g.id)}"><td colspan="6">${mob ? `<button type="button" class="wb" aria-expanded="${ui.openGrp.has(g.id)}">` : ''}<b>${esc(DF.KIND_NAMES[k])} · ${esc(g.name)}</b> <span class="gn small mute">(${cs.length})</span>${mob ? '</button>' : ''}</td></tr>` + cs.map(c => `<tr data-n="${esc(c.name)}" data-pg="${esc(g.id)}">
    <td><input value="${esc(c.name)}" aria-label="Nazwa kategorii"></td>
    <td><select data-f="kind" aria-label="Typ">${Object.entries(KINDS).map(([kk, l]) => `<option value="${kk}"${c.kind === kk ? ' selected' : ''}>${l}</option>`).join('')}</select></td>
    <td><select data-f="grp" aria-label="Grupa">${grpOpts(k, g.id)}</select></td>
    <td class="c"><input type="checkbox" aria-label="Firmowa" ${c.scope === 'firma' ? 'checked' : ''} class="auto"></td>
    <td class="num">${catCount[c.name] || 0}</td><td><button class="link" data-del>usuń</button></td></tr>`).join('');
  }
  $('#catTbl').innerHTML = `<table><thead><tr><th>Nazwa</th><th>Typ</th><th>Grupa</th><th class="c">Firmowa</th><th class="num">Transakcje</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
  const setOpen = () => $$('#catTbl tr[data-pg]').forEach(tr => tr.classList.toggle('shut', mob && !ui.openGrp.has(tr.dataset.pg)));
  $$('#catTbl tr.gh').forEach(tr => { tr.classList.toggle('open', ui.openGrp.has(tr.dataset.gid)); tr.onclick = () => { const id = tr.dataset.gid; if (ui.openGrp.has(id)) ui.openGrp.delete(id); else ui.openGrp.add(id); tr.classList.toggle('open', ui.openGrp.has(id)); const b = tr.querySelector('.wb'); if (b) b.setAttribute('aria-expanded', ui.openGrp.has(id)); setOpen(); }; });
  setOpen();
  $$('#catTbl tr[data-n]').forEach(tr => {
    const name = tr.dataset.n, c = DF.catOf(db, name);
    tr.querySelector('input').onchange = e => { try { const n = DF.renameCat(db, name, e.target.value); persist(); toast(`Zmieniono nazwę (${plTx(n)})`); renderSet(); } catch (err) { toast(err.message); e.target.value = name; } };
    tr.querySelector('[data-f=kind]').onchange = e => { c.kind = e.target.value; c.group = DF.otherGroup(c.kind); c.upd = Date.now(); persist(); renderSet(); toast('Zmieniono typ kategorii – jest teraz w grupie „Pozostałe”'); };
    tr.querySelector('[data-f=grp]').onchange = e => { c.group = e.target.value; c.upd = Date.now(); persist(); renderSet(); toast('Przeniesiono do grupy „' + DF.groupOf(db, c).name + '”'); };
    tr.querySelector('input[type=checkbox]').onchange = e => { c.scope = e.target.checked ? 'firma' : ''; c.upd = Date.now(); for (const t of allTx()) if (t.cat === name && c.scope) { t.scope = 'firma'; t.upd = Date.now(); } persist(); };
    tr.querySelector('[data-del]').onclick = () => {
      const others = db.categories.filter(x => x.name !== name && !DF.LOCKED.includes(x.name));
      const def = others.find(x => x.kind === c.kind && /^Inne/.test(x.name)) || others.find(x => x.kind === c.kind) || others[0];
      dialog('Usunąć kategorię „' + name + '”?', `<p class="small">W tej kategorii: ${plTx(catCount[name] || 0)}. Przeniosę je razem z zapamiętanymi zasadami.</p><label for="delTo">Przenieś do kategorii</label><select id="delTo">${catOptions(def && def.name)}</select>`, [
        { label: 'Usuń i przenieś', primary: true, onClick: () => { const n = DF.deleteCat(db, name, $('#delTo').value); persist(); renderSet(); toast(`Usunięto. Przeniesiono ${plTxB(n)}.`); } },
        { label: 'Anuluj' }], root => { const o = [...root.querySelectorAll('#delTo option')].find(x => x.textContent === name); if (o) o.remove(); });
    };
  });
  $('#newGrp').innerHTML = grpOpts($('#newKind').value, DF.otherGroup($('#newKind').value));
  // grupy
  $('#grpTbl').innerHTML = `<table><thead><tr><th>Grupa</th><th>Dla</th><th class="num">Kategorie</th><th></th></tr></thead><tbody>${KORDER.flatMap(k => DF.groupList(db, k).filter(g => !pustaFirma(g)).map(g => {
    const n = db.categories.filter(c => !DF.LOCKED.includes(c.name) && DF.groupOf(db, c).id === g.id).length, fixed = g.id === DF.otherGroup(k);
    return `<tr data-g="${esc(g.id)}"><td><input value="${esc(g.name)}" aria-label="Nazwa grupy"></td><td class="small mute">${esc(DF.KIND_NAMES[k])}</td><td class="num">${n}</td><td>${fixed ? '' : '<button class="link" data-del>usuń</button>'}</td></tr>`;
  })).join('')}</tbody></table>`;
  $$('#grpTbl tr[data-g]').forEach(tr => {
    const g = db.groups.find(x => x.id === tr.dataset.g);
    tr.querySelector('input').onchange = e => { const v = e.target.value.trim(); if (!v) { e.target.value = g.name; return; } g.name = v; g.upd = Date.now(); persist(); renderSet(); };
    const d = tr.querySelector('[data-del]'); if (d) d.onclick = () => { try { const byly = db.categories.filter(c => c.group === g.id).map(c => c.name), n = DF.deleteGroup(db, g.id); persist(); renderSet(); usunieto(`Usunięto grupę${n ? ', ' + plZm(n, 'kategoria jest', 'kategorie są', 'kategorii jest') + ' teraz w „Pozostałe”' : ''}`, () => { const y = db.groups.find(z => z.id === g.id) || g; y.deleted = false; y.upd = Date.now(); for (const c of db.categories) if (byly.includes(c.name)) { c.group = g.id; c.upd = Date.now(); } }); } catch (e) { toast(e.message); } };
  });
  // moje konta
  const own = DF.ownList(db).sort((a, b) => Object.keys(DF.OWN_TYPES).indexOf(a.type) - Object.keys(DF.OWN_TYPES).indexOf(b.type));
  $('#ownTbl').innerHTML = `<table><thead><tr><th>Nazwa</th><th>Typ</th><th>Źródło</th><th class="num">Historia</th><th></th></tr></thead><tbody>${own.map(o => `<tr data-id="${esc(o.id)}">
    <td><input value="${esc(o.name)}" aria-label="Nazwa konta"></td>
    <td><select aria-label="Typ konta">${TYPE_OPTS(o.type)}</select></td>
    <td class="small mute">${o.accId ? 'wyciąg' : 'numer rachunku'}${(o.ibans || []).length ? ' · ' + o.ibans.map(i => '…' + esc(i.slice(-4))).join(', ') : ''}</td>
    <td class="num"><button class="link" data-show title="Pokaż przelewy i transakcje tego konta">${o.accId ? plZm(accCount[o.accId] || 0, 'transakcja', 'transakcje', 'transakcji') : plZm(xfCount[o.id] || 0, 'przelew', 'przelewy', 'przelewów')}</button></td><td style="white-space:nowrap">${o.closed ? `<span class="small mute">nieaktualne od ${esc(fmtD(o.closed))}</span> <button class="link" data-open>przywróć</button>` : '<button class="link" data-close title="Saldo od wybranego dnia zawsze 0 zł">nieaktualne…</button>'}${o.accId ? '' : ' <button class="link" data-del>usuń</button>'}</td></tr>`).join('')}</tbody></table>`;
  $$('#ownTbl tr[data-id]').forEach(tr => {
    const o = db.own[tr.dataset.id];
    tr.querySelector('input').onchange = e => { o.name = e.target.value.trim() || o.name; o.upd = Date.now(); if (o.accId && db.accounts[o.accId]) { db.accounts[o.accId].name = o.name; db.accounts[o.accId].upd = Date.now(); } DF.recategorize(db); persist(); };
    tr.querySelector('select').onchange = e => {
      o.type = e.target.value; o.upd = Date.now();
      if (o.accId && db.accounts[o.accId]) { db.accounts[o.accId].scope = o.type === 'business' ? 'firma' : 'prywatne'; db.accounts[o.accId].upd = Date.now(); }
      const n = DF.recategorize(db); persist(); renderSet(); toast(`Zmieniono typ${n ? ', przeliczono ' + plTxB(n) : ''}`);
    };
    tr.querySelector('[data-show]').onclick = () => ownTxDialog(o);
    const cl = tr.querySelector('[data-close]'); if (cl) cl.onclick = () => closeOwnDialog(o);
    const op = tr.querySelector('[data-open]'); if (op) op.onclick = () => { delete o.closed; o.upd = Date.now(); persist(); renderSet(); toast('Konto znów aktualne'); };
    const del = tr.querySelector('[data-del]');
    if (del) del.onclick = () => { const przed = JSON.stringify(allTx()); o.deleted = true; o.upd = Date.now(); const n = DF.recategorize(db); persist(); renderSet(); usunieto(`Usunięto konto ${o.name}${n ? ', przeliczono ' + plTxB(n) : ''}`, () => { const y = db.own[o.id] || o; y.deleted = false; y.upd = Date.now(); for (const t of JSON.parse(przed)) { const z = db.tx[t.id]; if (z && JSON.stringify(z) !== JSON.stringify(t)) db.tx[t.id] = { ...t, upd: Date.now() }; } }); };
  });
  $('#typeNames').innerHTML = TYPY().map(k => [k, DF.OWN_TYPES[k]]).map(([k, l]) => `<label style="margin:0;flex:1;min-width:170px">${esc(l)}<input data-t="${k}" value="${esc(((db.settings.typeNames || {})[k]) || '')}" placeholder="${esc(l)}"></label>`).join('');
  $$('#typeNames input').forEach(i => i.onchange = () => { db.settings.typeNames = db.settings.typeNames || {}; const v = i.value.trim(); if (v) db.settings.typeNames[i.dataset.t] = v; else delete db.settings.typeNames[i.dataset.t]; db.settings.upd = Date.now(); $('#ownNewTp').innerHTML = TYPE_OPTS('savings'); persist(); renderSet(); toast('Zapisano nazwę typu'); });
  const rev = DF.reviewList(db);
  $('#revTitle').textContent = rev.length ? `Do sprawdzenia (${rev.length})` : 'Do sprawdzenia';
  $('#revList').innerHTML = rev.length ? rev.map(r => `<div class="cand" data-k="${esc(r.key)}"><span><b>${esc(r.name)}</b> <span class="small mute">${r.iban ? '…' + esc(r.iban.slice(-8)) + ' · ' : ''}${plZm(r.n, 'przelew', 'przelewy', 'przelewów')} · ${zl0.format(r.sum)} · ostatni ${esc(fmtD(r.last))}</span></span>
    <span class="row" style="gap:6px">${r.iban ? '<button data-a="own">To moje…</button>' : ''}<button data-a="no">Nie jest przelewem własnym</button></span></div>`).join('') :
    '<p class="small mute">Wszystkie przelewy między kontami są przypisane.</p>';
  $$('#revList .cand').forEach(el => {
    const r = rev.find(x => x.key === el.dataset.k);
    const a = el.querySelector('[data-a=own]'); if (a) a.onclick = () => assignDialog(r.iban, r.name, r.type);
    el.querySelector('[data-a=no]').onclick = () => {
      let n = 0;
      if (r.iban) n = DF.rejectOwn(db, r.iban);
      for (const t of allTx()) if (t.xfer && t.xfer.key === r.key) { t.xferOff = true; t.xfer = undefined; t.manual = false; DF.applyCategory(t, db); t.upd = Date.now(); n++; }
      persist(); renderSet(); toast(`Zmieniono na zwykłe transakcje (${n})`);
    };
  });
  // druga osoba
  // ustawienia partnerki zawsze z pełnej bazy – w widoku partnerki jej „partnerem” jesteś Ty, ale tu pokazuję i edytuję Twoje ustawienia
  const p = (ROOT || db).settings.partner;
  { const c = cyc(); $('#cycDay').value = c.day || ''; $('#cycPer').checked = c.mode === 'period'; }
  { const h = Object.keys(db.settings.todoHide || {}).length + Object.keys(db.settings.hint || {}).filter(k => db.settings.hint[k]).length;
    $('#todoHidden').innerHTML = h ? `Ukryte sprawy na Starcie: ${h} · <button class="link" id="todoShow">pokaż znowu wszystkie</button>` : '';
    if (h) $('#todoShow').onclick = () => { db.settings.todoHide = {}; db.settings.hint = {}; db.settings.upd = Date.now(); persist(); renderSet(); toast('Wszystkie sprawy znów widoczne'); }; }
  $('#pairOn').checked = DF.pairOn(ROOT);
  $('#pairOn').onchange = e => { syncRoot(); ROOT.people = ROOT.people || {}; ROOT.people.p = ROOT.people.p || { name: (ROOT.settings.partner || {}).label || ((ROOT.settings.partner || {}).name || '').split(' ')[0] || 'Druga osoba', owners: [] };
    ROOT.people.p.on = e.target.checked; ROOT.people.upd = Date.now(); if (!e.target.checked && who !== 'me') { who = 'me'; } adopt(ROOT); persist(); renderWho(); renderSet();
    toast(e.target.checked ? 'Włączono. Wyciągi drugiej osoby wczytuj tak jak swoje' : 'Wyłączono. Dane drugiej osoby zostają zapisane'); };
  $('#pairBox').innerHTML = DF.pairOn(ROOT) ? `<label for="pairNm">Imię drugiej osoby w przełączniku</label><input id="pairNm" value="${esc(pLabel())}">` + (who !== 'me' ? '<p class="small mute">Ustawienia drugiej osoby i Splitwise zmieniasz w widoku „Ja”.</p>' : '') : '';
  if ($('#pairNm')) $('#pairNm').onchange = e => { ROOT.people.p.name = e.target.value.trim() || 'Druga osoba'; ROOT.people.upd = Date.now(); persist(); renderWho(); };
  for (const id of ['#pName', '#pLabel', '#pIb', '#pShare', '#pSince', '#savePartner']) $(id).disabled = who !== 'me';
  $('#pName').value = p.name || ''; $('#pLabel').value = p.label || ''; $('#pIb').value = (p.ibans || []).join('\n'); $('#pShare').value = p.share ?? 50; $('#pSince').value = p.since || '';
  // reguły
  const rules = db.rules.filter(r => !r.deleted);
  $('#ruleTbl').innerHTML = rules.length ? `<table><thead><tr><th>Gdy</th><th>Opis zawiera</th><th>Kwota od</th><th>do</th><th>Kategoria</th><th>Podział</th><th></th></tr></thead><tbody>${rules.map(r => { const k = r.cond || {}; return `<tr data-id="${esc(r.id)}"><td class="small">${esc(r.label || r.value)}${r.sign ? `<br><span class="mute">${r.sign < 0 ? 'tylko wydatki' : 'tylko wpływy'}</span>` : ''}</td>
    <td><input data-f="text" value="${esc(k.text || '')}" placeholder="dowolny" style="min-width:110px"></td>
    <td><input data-f="min" type="number" min="0" step="0.01" value="${esc(k.min ?? '')}" style="width:90px"></td>
    <td><input data-f="max" type="number" min="0" step="0.01" value="${esc(k.max ?? '')}" style="width:90px"></td>
    <td><select data-f="cat">${catOptions(r.cat)}</select></td><td class="small">${r.split != null ? 'Twoje ' + pct(r.split) : '–'}</td><td><button class="link" data-del>usuń</button></td></tr>`; }).join('')}</tbody></table>` : '<p class="mute">Nie ma jeszcze zapamiętanych zasad.</p>';
  $$('#ruleTbl tr[data-id]').forEach(tr => {
    const r = db.rules.find(x => x.id === tr.dataset.id);
    const save = () => {
      const v = f => tr.querySelector(`[data-f=${f}]`).value.trim();
      r.cond = { text: v('text'), min: v('min') === '' ? null : +v('min'), max: v('max') === '' ? null : +v('max') }; r.cat = v('cat'); r.upd = Date.now();
      const n = DF.recategorize(db); persist(); toast('Zapisano zasadę' + (n ? `, zmieniono kategorię ${n} niezatwierdzonych transakcji` : ''));
    };
    tr.querySelectorAll('[data-f]').forEach(i => i.onchange = save);
    tr.querySelector('[data-del]').onclick = () => { r.deleted = true; r.upd = Date.now(); persist(); renderSet(); usunieto('Usunięto zasadę', () => { const y = db.rules.find(z => z.id === r.id) || r; y.deleted = false; y.upd = Date.now(); }); };
  });
  // pozostałe
  ['#catTbl', '#grpTbl', '#ownTbl', '#ruleTbl'].forEach(cardify);
  $('#ryc').value = db.settings.ryczalt; $('#owners').value = (db.settings.owners || []).join(', ');
  $('#rates').innerHTML = Object.keys(db.settings.rates).filter(c => c !== 'PLN').map(c => `<label style="margin:0;flex:1;min-width:110px">${c}<input data-c="${c}" type="number" step="0.0001" value="${db.settings.rates[c]}"></label>`).join('');
  $$('#rates input').forEach(i => i.onchange = () => { db.settings.rates[i.dataset.c] = parseFloat(i.value) || 0; db.settings.ratesAuto = false; db.settings.upd = Date.now(); persist(); });
  $('#setClient').value = conf.clientId; $('#setFolder').value = conf.folder; $('#setAfter').value = conf.after; $('#setScope').value = conf.scope || 'file';
  if (LITE) renderDysk();
  renderTrust();
}
// Budżet domowy: tylko stan i jeden przycisk; identyfikator i folder są ustawione na stałe
function renderDysk() {
  const lok = mode !== 'drive', pol = !lok && Drive.connected();
  $('#dyskStan').innerHTML = lok ? `<h2>Dane są tylko na tym urządzeniu</h2><p>Znikną, jeśli wyczyścisz dane przeglądarki albo stracisz urządzenie. Możesz zapisywać je też na swoim Dysku Google i otwierać na telefonie i komputerze.</p><p class="small mute">Na Dysk trafia tylko plik zaszyfrowany Twoim hasłem. Widzę wyłącznie pliki, które sam utworzę.</p><button class="primary" id="dyskBtn">Zapisuj też na Dysku Google</button>`
    : `<h2>${pol ? 'Połączono z Dyskiem Google' : 'Dysk Google czeka na połączenie'}</h2><p>${pol ? 'Zmiany zapisują się na Dysku same.' : 'Zmiany są bezpieczne na tym urządzeniu. Wyślę je, gdy połączysz się z Dyskiem.'}</p><p class="small mute">Zaszyfrowany plik jest w folderze <b>${esc(conf.folder)}</b> na Twoim Dysku. Nie usuwaj go.</p>${pol ? '' : '<button class="primary" id="dyskBtn">Połącz z Dyskiem</button>'}`;
  if ($('#dyskBtn')) $('#dyskBtn').onclick = async e => {
    const b = e.currentTarget; b.disabled = true;
    try { if (lok) await naDysk(); else { autoArmed = false; await connectDrive(); } } catch (x) { toast(x.message, 7000); }
    b.disabled = false; renderDysk();
  };
}
// przejście z „tylko na tym urządzeniu” na Dysk; danych, które już tam są, nie nadpisuję
async function naDysk() {
  await Drive.getToken(); const zdalne = await Drive.open();
  if (zdalne) {
    let r; try { r = await DF.decrypt(zdalne, pw, keyCache); } catch (e) { throw new Error(pw ? 'Na tym Dysku są już dane Budżetu domowego z innym hasłem. Nic nie zmieniłem.' : 'Na tym Dysku są już dane Budżetu domowego. Żeby je połączyć, wyloguj się (Ustawienia → Kopia i hasło), otwórz aplikację hasłem i spróbuj jeszcze raz.'); }
    markLocal(); adopt(DF.keepIds(ROOT, DF.merge(syncRoot(), r.db))); rebase();
  }
  mode = 'drive'; store.set('df-tryb', mode); const tr = await Trust.get(); if (tr) await Trust.save(tr.days || 30);
  Drive.learnHint(); render(); await flush();
  toast(notSent ? 'Połączono. Zmiany wyślę za chwilę.' : 'Gotowe. Dane są też na Twoim Dysku Google.', 5000);
}
// ================= START =================
const ddmm = d => d.slice(8, 10) + '.' + d.slice(5, 7);
// t.manual to także ręcznie zmieniona kategoria, więc wpisy dodane ręcznie rozpoznaję po źródle
function lastImport(firma) { let m = ''; for (const t of Object.values(db.tx)) if (!t.deleted && t.src !== 'manual' && t.date > m && (firma !== true || DF.accType(db, t.acc) === 'business')) m = t.date; return m; }
// sprawy inne niż kategorie i rachunki – te Start (ekrany.js) pokazuje osobno, z gotową decyzją na karcie
function homeTodo() {
  const asOf = todayIso(), out = [], L = partnerLabel();
  const hp = window.housePending ? housePending() : 0;
  if (hp) out.push({ p: 2, dot: 'hi', t: `Dokumenty mieszkania do sprawdzenia: ${hp}`, s: 'Odczytane ze skanów lub PDF – zatwierdź liczby, zanim trafią do statystyk', b: 'Sprawdź', go: () => show('mies') });
  const sr = mod.wspolne ? ui.swRes : null;
  if (sr && sr.unmatched.length) { const n = sr.unmatched.length; out.push({ p: 2, dot: 'hi', t: `${n} ${n === 1 ? 'wydatek' : 'wydatków'} ze Splitwise bez pary w banku`, s: 'Wskaż transakcję z wyciągu albo zapisz jako gotówkę', b: 'Połącz', go: () => swUnmatchedDialog() }); }
  const cq = mod.wspolne ? swReviewList().length : 0;
  if (cq) out.push({ p: 3, dot: 'in', t: `${cq} ${cq === 1 ? 'wpis' : 'wpisów'} ze Splitwise do sprawdzenia kategorii`, s: 'Wydatki opłacone przez ' + ((db.settings.sw || {}).friendName || L) + ' i rozliczenia zbiorcze – mam podpowiedzi, wystarczy zatwierdzić', b: 'Sprawdź', go: swCorrDialog });
  if (sr && sr.unsent.length) { const n = sr.unsent.length; out.push({ p: 3, dot: 'in', t: `${n} ${n === 1 ? 'wspólny wydatek nie jest' : 'wspólnych wydatków nie ma'} w Splitwise`, s: 'Oznaczone w aplikacji jako wspólne – wyślij je, żeby ' + L + ' je widziała', b: 'Wyślij', go: () => swUnsentDialog() }); }
  const rl = DF.reviewList(db).length;
  if (rl) out.push({ p: 3, dot: 'in', t: `${rl} ${rl === 1 ? 'rachunek wygląda' : 'rachunki wyglądają'} na Twoje konto`, s: 'Przypisz, żeby przelewy nie liczyły się jako wydatki', b: 'Sprawdź', go: () => show('set:konta') });
  if (mod.firma && db.infakt && db.infakt.inv) {
    const mi = DF.matchInvoices(db), over = mi.list.filter(i => !i.paidBank && !i.paidInfakt && i.due && i.due < asOf);
    if (over.length) out.push({ p: 2, dot: 'hi', t: plZm(over.length, 'faktura sprzedaży nieopłacona', 'faktury sprzedaży nieopłacone', 'faktur sprzedaży nieopłaconych') + ' po terminie', s: over.slice(0, 2).map(i => i.number).join(', ') + ' · ' + zl0.format(over.reduce((a, i) => a + (i.gross || 0), 0)), b: 'Zobacz', go: () => show('firma') });
    const mc = DF.missingCosts(db).length;
    if (mc) out.push({ p: 4, dot: '', t: plZm(mc, 'firmowy wydatek', 'firmowe wydatki', 'firmowych wydatków') + ' bez faktury w inFakcie', s: 'Dodaj fakturę albo oznacz, że jej nie potrzeba', b: 'Zobacz', go: () => show('firma') });
  }
  try {
    const f = DF.forecastMonth(db, curMonth(), asOf, LITE ? 'all' : 'prywatne');
    const over = f.rows.filter(r => r.kind === 'exp' && r.budget != null && r.actual >= r.budget), risk = f.rows.filter(r => r.kind === 'exp' && r.budget != null && r.actual < r.budget && r.proj > r.budget * 1.05);
    if (over.length) out.push({ p: 3, dot: 'hi', t: 'Budżet przekroczony: ' + over.map(r => r.cat).join(', '), s: over.map(r => r.cat + ' +' + zl0.format(r.actual - r.budget)).join(' · '), b: 'Zobacz budżety', go: () => show('plan') });
    if (risk.length) out.push({ p: 4, dot: 'in', t: 'Zagrożone budżety: ' + risk.map(r => r.cat).join(', '), s: 'przy obecnym tempie przekroczysz plan do końca miesiąca', b: 'Zobacz budżety', go: () => show('plan') });
  } catch (e) {}
  const li = lastImport();
  if (li && dayDiffUi(asOf, li) > 7) out.push({ p: 3, dot: 'in', t: 'Dawno nie było nowych wyciągów', s: `ostatnia transakcja z banku: ${fmtD(li)}`, b: 'Wczytaj wyciąg', go: () => show('imp') });
  // starsze ręczne wpisy z kategorią wpływu miały zawsze minus, więc zaniżały wpływy
  const zly = Object.values(db.tx).find(t => !t.deleted && t.src === 'manual' && !t.sw && !t.xfer && t.amount < 0 && t.payer !== 'partner' && t.split == null && DF.kindOf(db, t.cat) === 'inc');
  if (zly) out.push({ p: 2, dot: 'hi', t: 'Czy to był wpływ?', s: `${DF.label(zly)}, ${zl2.format(-DF.pln(db, zly))}: kategoria to „${zly.cat}”, ale kwota jest zapisana jako wydatek. Wybierz „Wpływ” i zapisz.`, b: 'Popraw', go: () => txDialog(zly) });
  if (!li) out.push({ p: 1, dot: 'hi', t: 'Wczytaj pierwszy wyciąg', s: 'Plik CSV z Erste, mBanku albo Revoluta.', b: 'Wczytaj wyciąg', go: () => show('imp'), wazna: true });
  if (LITE && li && mode !== 'drive') out.push({ p: 4, dot: 'in', t: 'Dane są tylko na tym urządzeniu', s: 'Znikną, jeśli wyczyścisz dane przeglądarki albo stracisz urządzenie.', b: 'Zabezpiecz dane', go: () => show('set:dysk') });
  const P = db.settings.partner || {};
  if (mod.wspolne && (P.name || (P.ibans || []).length) && !swOn() && !(db.settings.hint || {}).sw) out.push({ p: 5, dot: '', t: 'Połącz Splitwise', s: 'wspólne wydatki i saldo z ' + L + ' pobiorą się same', b: 'Połącz', go: () => show('set:sw'), x: 'sw' });
  const loanFx = mod.kredyt && !LITE ? loanGuess() : null;
  if (loanFx && !Object.values(db.loans || {}).some(l => !l.deleted) && !(db.settings.hint || {}).loan) out.push({ p: 5, dot: '', t: 'Policzyć Twój kredyt?', s: `wykryta rata ${zl2.format(loanFx.amount)} – policzę saldo i oszczędność z nadpłat`, b: 'Ustaw', go: () => show('loan'), x: 'loan' });
  // ukryte sprawy: klucz = rodzaj sprawy (tytuł bez liczb); „na 7 dni” wraca po terminie, „na zawsze” – do przywrócenia w Ustawieniach
  const hide = db.settings.todoHide || {}, hint = db.settings.hint || {};
  for (const x of out) x.k = x.x || todoKey(x.t);
  return out.filter(x => !hint[x.k] && !(hide[x.k] && (hide[x.k] === 'always' || hide[x.k] > asOf))).sort((a, b) => a.p - b.p);
}
const todoKey = t => 'td:' + String(t).replace(/[\d\s.,]+(zł)?/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 60);
function todoHideDialog(x) {
  const until = d => { const t = new Date(todayIso() + 'T12:00'); t.setDate(t.getDate() + d); return isoD(t); };
  const set = v => { db.settings.todoHide = { ...(db.settings.todoHide || {}), [x.k]: v }; db.settings.upd = Date.now(); persist(); render(); toast('Ukryto' + (v === 'always' ? ' – przywrócisz w Ustawieniach → Ty i Twój miesiąc' : ' do ' + fmtD(v))); };
  dialog('Ukryj sprawę', `<p><b>${esc(x.t)}</b></p><p class="small mute">Ukrywam ten rodzaj sprawy – gdy np. zmieni się liczba transakcji, nadal nie będzie się pokazywać.</p>`,
    [{ label: 'Na 7 dni', primary: true, onClick: () => set(until(7)) }, { label: 'Na 30 dni', onClick: () => set(until(30)) }, { label: 'Na zawsze', onClick: () => set('always') }, { label: 'Anuluj' }]);
}
const dayDiffUi = (a, b) => Math.round((new Date(a + 'T12:00') - new Date(b + 'T12:00')) / 864e5);
function swBalance() {
  const sw = db.sw || {}, s = db.settings.sw || {};
  if (swOn() && sw.fetched && sw.balance) { const b = (sw.balance || []).find(x => x.currency_code === 'PLN') || sw.balance[0]; return { v: b ? +b.amount : 0, src: 'sw', cur: b ? b.currency_code : 'PLN' }; }
  const P = db.settings.partner || {}; if (!P.name && !(P.ibans || []).length) return null;
  return { v: DF.settlement(db).balance, src: 'app', cur: 'PLN' };
}

// ================= SPLITWISE =================
const swBaseUrl = () => { const p = ((db.settings.infakt || {}).proxy || '').replace(/\/+$/, ''); return p ? p + '/sw/' : 'https://secure.splitwise.com/api/v3.0/'; };
async function swCall(path, params, body, key) {
  const k = key || (db.settings.sw || {}).key;
  const url = swBaseUrl() + path + (params ? '?' + new URLSearchParams(params) : '');
  let res;
  try { res = await fetch(url, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + k, Accept: 'application/json', ...pxHdr(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); }
  catch (e) { const err = new Error('cors'); err.cors = true; throw err; }
  if (res.status === 429) { const err = new Error('429'); err.status = 429; throw err; }
  if (!res.ok) { const err = new Error('HTTP ' + res.status); err.status = res.status; throw err; }
  return res.json();
}
const swErr = e => e.cors ? 'Przeglądarka zablokowała połączenie ze Splitwise. Potrzebny jest pośrednik w Cloudflare – ten sam co dla inFaktu, z nowym kodem (niżej).'
  : e.status === 401 ? 'Splitwise odrzucił klucz API – sprawdź, czy jest wklejony w całości.'
  : e.status === 404 && (db.settings.infakt || {}).proxy ? 'Pośrednik nie zna adresów Splitwise – wklej w Cloudflare nowy kod pośrednika (niżej) i kliknij Deploy.'
  : e.status === 429 ? 'Za dużo zapytań do Splitwise – spróbuj za kilka minut.' : 'Nie udało się połączyć ze Splitwise. Spróbuj za kilka minut. (' + (e.message || e) + ')';
ui.swBusy = false;
async function swSync(manual) {
  const s = db.settings.sw || {};
  if (!s.key || !s.friendId || ui.swBusy) return;
  ui.swBusy = true; if (ui.view === 'set') renderSw();
  try {
    const all = [];
    for (let off = 0; off < 5000; off += 100) {
      const r = await swCall('get_expenses', { friend_id: s.friendId, dated_after: (s.since || '2000-01-01') + 'T00:00:00Z', limit: 100, offset: off });
      const e = r.expenses || []; all.push(...e); if (e.length < 100) break;
    }
    let bal = null;
    try { const fr = await swCall('get_friends'); const f = (fr.friends || []).find(x => +x.id === +s.friendId); bal = f ? (f.balance || []) : []; } catch (e) {}
    const prev = db.sw || {};
    db.sw = { items: DF.normSw(all, s.me.id, s.friendId), fetched: Date.now(), balance: bal ?? prev.balance ?? [], sent: prev.sent || [], err: '' };
    ui.swRes = DF.swApply(db);
    persist();
    if (manual) toast(`Splitwise: ${plZm(all.length, 'wydatek', 'wydatki', 'wydatków')} · połączono ${ui.swRes.linked}, dodano ${ui.swRes.created}`);
  } catch (e) {
    db.sw = { ...(db.sw || {}), err: swErr(e), cors: !!e.cors };
    if (manual) toast(swErr(e), 7000);
  } finally { ui.swBusy = false; render(); }
}
function swRecompute() { if (who === 'me' && swOn() && db.sw && db.sw.items) ui.swRes = DF.swApply(db); }
function maybeSwSync() { const s = db.settings.sw || {}, f = (db.sw || {}).fetched || 0; swRecompute(); if (s.key && s.friendId && navigator.onLine && Date.now() - f > 3600e3) swSync(false); }
function renderSw() {
  const el = $('#swPanel'); if (!el) return;
  const s = db.settings.sw || {}, d = db.sw || {}, L = partnerLabel();
  if (s.key && s.friendId) {
    const n = Object.values(d.items || {}).filter(x => !x.del).length, r = ui.swRes || { unmatched: [], unsent: [] }, b = swBalance();
    el.innerHTML = `<h2>Splitwise</h2>
      <p>Połączone: <b>${esc(s.me && s.me.name || 'Ty')}</b> ↔ <b>${esc(s.friendName || L)}</b>. ${d.fetched ? 'Pobrano ' + new Date(d.fetched).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) + ` · ${plZm(n, 'wydatek', 'wydatki', 'wydatków')} od ${fmtD(s.since)}` : 'Jeszcze nie pobrano danych.'}</p>
      ${b && b.src === 'sw' ? `<p>Saldo w Splitwise: <b>${zl2.format(Math.abs(b.v))}</b> – ${Math.abs(b.v) < 1 ? 'rozliczenie na zero' : b.v > 0 ? 'tyle ma Ci oddać ' + esc(L) : 'tyle masz oddać'}.</p>` : ''}
      ${d.err ? `<p class="err">${esc(d.err)}</p>` : ''}
      ${r.unmatched.length || r.unsent.length ? `<p class="small">Do decyzji: ${r.unmatched.length} bez pary w banku, ${r.unsent.length} niewysłanych. <button class="link" id="swGoHome">Przejdź na Start</button></p>` : ''}
      <label for="swSince">Pobieraj wydatki od dnia</label><input id="swSince" type="date" value="${esc(s.since || '')}">
      <div class="row g12"><button class="primary" id="swRef"${ui.swBusy ? ' disabled' : ''}>${ui.swBusy ? 'Pobieram…' : 'Pobierz teraz'}</button><button class="link" id="swOff">Odłącz Splitwise</button></div>
      <p class="note">Wydatki opłacone przez Ciebie łączę z transakcjami z wyciągu (kwota, data ±5 dni, nazwa) i ustawiam podział ze Splitwise – do Twoich wydatków liczy się tylko Twoja część. Wydatki, które płaci ${esc(L)}, dopisuję jako płatności tej osoby. Do Splitwise nic nie wysyłam bez Twojego potwierdzenia.</p>`;
    $('#swRef').onclick = () => swSync(true);
    $('#swSince').onchange = e => { db.settings.sw = { ...s, since: e.target.value || s.since, upd: Date.now() }; db.settings.upd = Date.now(); persist(); swSync(true); };
    $('#swOff').onclick = () => dialog('Odłączyć Splitwise?', `<p>Usunę klucz z aplikacji. Wydatki już połączone zostaną z podziałem, ale przestaną się aktualizować.</p>`, [{ label: 'Odłącz', primary: true, onClick: () => { db.settings.sw = { since: s.since, upd: Date.now() }; db.settings.upd = Date.now(); ui.swRes = null; persist(); render(); } }, { label: 'Anuluj' }]);
    if ($('#swGoHome')) $('#swGoHome').onclick = () => show('start');
    return;
  }
  if (s.mode === 'csv') {
    const n = Object.values(d.items || {}).filter(x => !x.del && !x.zero).length, r = ui.swRes || { unmatched: [], unsent: [] }, b = swBalance();
    el.innerHTML = `<h2>Splitwise (z eksportu)</h2>
      <p>Ostatni eksport: <b>${esc(s.file || 'plik CSV')}</b>${d.fetched ? ', wczytany ' + new Date(d.fetched).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : ''} · ${plPoz(n)}.</p>
      <p class="small">Ty: <b>${esc(s.meName || '?')}</b> · druga osoba: <b>${esc(s.friendName || '?')}</b> <button class="link" id="swSwap">zamień</button></p>
      ${b && b.src === 'sw' ? `<p>Saldo w Splitwise: <b>${zl2.format(Math.abs(b.v))}</b> – ${Math.abs(b.v) < 1 ? 'rozliczenie na zero' : b.v > 0 ? 'tyle ma Ci oddać ' + esc(s.friendName || L) : 'tyle masz oddać'}.</p>` : ''}
      ${r.unmatched.length || r.unsent.length ? `<p class="small">Do decyzji: ${r.unmatched.length} bez pary w banku, ${r.unsent.length} brakujących w Splitwise. <button class="link" id="swGoHome">Przejdź na Start</button></p>` : ''}
      <label class="small" style="display:flex;gap:8px;align-items:flex-start;margin:10px 0"><input type="checkbox" id="swAuto"${s.auto === false ? '' : ' checked'} style="width:auto;margin-top:3px"><span>Wydatki opłacone przez Ciebie, które po 7 dniach nadal nie mają pary w wyciągach (np. zbiorcze „Zakupy”), rozliczaj automatycznie zbiorczo – odejmę część ${esc(s.friendName || L)} od Twoich kosztów.</span></label>
      <label for="swSince">Łącz z wyciągami wydatki od dnia</label><input id="swSince" type="date" value="${esc(s.since || '')}">
      <p class="note">Jak zaktualizować: w Splitwise otwórz znajomego → <b>Eksportuj jako arkusz</b> (CSV) i wczytaj plik tak jak wyciąg (Wydatki → Dodaj, „Udostępnij” albo folder Wyciagi). Każdy eksport zastępuje poprzedni. Wydatki opłacone przez Ciebie łączę z transakcjami z wyciągu i ustawiam Twoją część; wydatki opłacone przez drugą osobę dopisuję jako płatności tej osoby.</p>
      <div class="row g12"><button class="primary" id="swImp">Wczytaj nowy eksport</button><button class="link" id="swOff">Wyłącz Splitwise</button></div>`;
    $('#swImp').onclick = () => show('imp');
    $('#swAuto').onchange = e => { db.settings.sw = { ...s, auto: e.target.checked, upd: Date.now() }; db.settings.upd = Date.now(); swRecompute(); persist(); render(); };
    $('#swSwap').onclick = () => { DF.swCsvSwap(db); swRecompute(); persist(); render(); };
    $('#swSince').onchange = e => { db.settings.sw = { ...s, since: e.target.value || s.since, upd: Date.now() }; db.settings.upd = Date.now(); swRecompute(); persist(); render(); };
    $('#swOff').onclick = () => dialog('Wyłączyć Splitwise?', `<p>Usunę wczytany eksport. Wydatki dopisane ze Splitwise znikną, a połączone transakcje wrócą do zwykłego podziału.</p>`, [{ label: 'Wyłącz', primary: true, onClick: () => { for (const x of Object.values((db.sw || {}).items || {})) x.del = true; DF.swApply(db); db.sw = null; db.settings.sw = { since: s.since, upd: Date.now() }; db.settings.upd = Date.now(); ui.swRes = null; persist(); render(); } }, { label: 'Anuluj' }]);
    if ($('#swGoHome')) $('#swGoHome').onclick = () => show('start');
    return;
  }
  el.innerHTML = `<h2>Splitwise</h2>
    <p class="note g0"><b>Bez Splitwise Pro:</b> w Splitwise otwórz znajomego → <b>Eksportuj jako arkusz</b> i wczytaj plik CSV tak jak wyciąg – aplikacja sama go rozpozna. Klucz API (niżej) działa tylko z subskrypcją Pro.</p>
    <p class="small">Połącz, a wspólne wydatki i saldo pobiorą się same. Klucz wklejasz tylko tutaj – zapisuje się zaszyfrowany razem z Twoimi danymi.</p>
    <details class="small" style="margin:6px 0 10px"><summary class="klik">Skąd wziąć klucz API</summary><ol>
      <li>Zaloguj się na <b>secure.splitwise.com/apps</b> (w przeglądarce, nie w aplikacji na telefon).</li>
      <li>„Register your application”: nazwa np. <i>Domowe Finanse</i>, opis dowolny, adres strony: <i>https://adamlosinski.github.io/aplikacja-F/</i>. Zapisz.</li>
      <li>Na stronie aplikacji kliknij <b>„Create API key”</b> i skopiuj klucz.</li>
      <li>Wklej go poniżej. Nie wysyłaj go nikomu (także w czacie).</li></ol></details>
    <label for="swKey">Klucz API Splitwise</label><input id="swKey" type="password" autocomplete="off" spellcheck="false">
    <div class="row g10"><button class="primary" id="swConn"${ui.swBusy ? ' disabled' : ''}>Połącz</button></div>
    <div id="swPick"></div><p class="err" id="swE"></p>`;
  $('#swConn').onclick = async () => {
    const key = $('#swKey').value.trim(); if (!key) { toast('Wklej klucz API'); return; }
    $('#swE').textContent = ''; $('#swConn').disabled = true; $('#swConn').textContent = 'Łączę…';
    try {
      const me = (await swCall('get_current_user', null, null, key)).user, fr = (await swCall('get_friends', null, null, key)).friends || [];
      const P = db.settings.partner || {}, toks = (P.name + ' ' + (P.label || '')).toLowerCase().split(/\s+/).filter(w => w.length > 2);
      const nm = f => ((f.first_name || '') + ' ' + (f.last_name || '')).trim();
      const guess = fr.find(f => toks.some(w => nm(f).toLowerCase().includes(w)));
      $('#swPick').innerHTML = `<label for="swFr">Z kim się rozliczasz</label><select id="swFr">${fr.map(f => `<option value="${f.id}"${guess && guess.id === f.id ? ' selected' : ''}>${esc(nm(f))}${f.email ? ' · ' + esc(f.email) : ''}</option>`).join('')}</select>
        <label for="swS">Pobieraj wydatki od dnia</label><input id="swS" type="date" value="${esc(P.since || DF.addM(todayIso().slice(0, 7), -6) + '-01')}">
        <p class="note">Starsze wydatki nie zmienią Twoich danych. Domyślnie: data, od której liczysz wspólne rozliczenie.</p>
        <button class="primary g8" id="swSave">Zapisz i pobierz</button>`;
      $('#swConn').classList.add('hidden');
      $('#swSave').onclick = () => {
        const f = fr.find(x => String(x.id) === $('#swFr').value); if (!f) return;
        db.settings.sw = { key, me: { id: me.id, name: ((me.first_name || '') + ' ' + (me.last_name || '')).trim() }, friendId: f.id, friendName: nm(f), since: $('#swS').value || todayIso(), upd: Date.now() };
        db.settings.upd = Date.now(); persist(); swSync(true);
      };
    } catch (e) { $('#swE').textContent = swErr(e); $('#swConn').disabled = false; $('#swConn').textContent = 'Połącz'; }
  };
}
function renderProxyPanel() {
  const el = $('#proxyPanel'); if (!el) return;
  const s = db.settings.infakt || {};
  el.innerHTML = `<h2>Pośrednik w Cloudflare (inFakt i Splitwise)</h2>
    <p class="small">Przeglądarka nie może łączyć się z inFaktem ani Splitwise bezpośrednio, dlatego zapytania idą przez Twój mały pośrednik. Przepuszcza tylko odczyt z inFaktu i wybrane adresy Splitwise, tylko dla tej aplikacji.</p>
    <details class="small"><summary class="klik">Jak zaktualizować kod pośrednika</summary><ol><li>Cloudflare → Workers &amp; Pages → Twój Worker → <b>Edit code</b>.</li><li>Zaznacz cały stary kod i wklej nowy (przycisk niżej).</li><li>Kliknij <b>Deploy</b>.</li></ol></details>
    <details class="small"><summary class="klik">Pokaż kod pośrednika</summary><pre class="small" style="white-space:pre-wrap;background:var(--soft);padding:10px;border-radius:6px">${esc(IFK_PROXY)}</pre></details>
    <div class="row"><button id="pxCopy">Kopiuj kod pośrednika</button></div>
    <label for="pxUrl">Adres pośrednika</label><input id="pxUrl" placeholder="https://….workers.dev" value="${esc(s.proxy || '')}" spellcheck="false" autocomplete="off">
    <h3 style="margin-top:18px">Tajny kod pośrednika</h3>
    ${db.settings.proxyToken ? `<p class="small">Kod jest ustawiony w aplikacji (zapisany zaszyfrowany). <button class="link" id="pxShow">pokaż i skopiuj</button> · <button class="link" id="pxGen">wygeneruj nowy</button> · <button class="link" id="pxDel">usuń</button></p><div id="pxTok"></div>` : `<p class="small">Bez kodu każdy, kto pozna adres pośrednika, może z niego korzystać (Twoich danych nie zobaczy, ale zużywa Twój limit). <button class="primary" id="pxGen" style="margin-left:6px">Wygeneruj kod</button></p>`}
    <details class="small"><summary class="klik">Jak ustawić kod w Cloudflare</summary><ol><li>Najpierw wklej w Cloudflare nowy kod pośrednika (wyżej) i kliknij Deploy.</li><li>Worker → <b>Settings</b> → <b>Variables and Secrets</b> → <b>Add</b>.</li><li>Type: <b>Secret</b>, Variable name: <b>DF_TOKEN</b>, Value: wklej kod z aplikacji → <b>Deploy</b>.</li><li>Kliknij w aplikacji „Odśwież teraz” w sekcji Firma – jeśli działa, kod jest ustawiony poprawnie.</li></ol></details>`;
  const showTok = () => { $('#pxTok').innerHTML = `<div class="row"><code style="user-select:all;word-break:break-all">${esc(db.settings.proxyToken)}</code><button id="pxCopy2">Kopiuj</button></div>`; $('#pxCopy2').onclick = async () => { try { await navigator.clipboard.writeText(db.settings.proxyToken); toast('Skopiowano kod'); } catch { toast('Zaznacz kod ręcznie'); } }; };
  $('#pxGen').onclick = () => { const a = crypto.getRandomValues(new Uint8Array(24)); db.settings.proxyToken = Array.from(a, x => x.toString(16).padStart(2, '0')).join(''); db.settings.upd = Date.now(); persist(); renderProxyPanel(); showTok(); toast('Wygenerowano kod – wklej go w Cloudflare jako DF_TOKEN'); };
  if ($('#pxShow')) $('#pxShow').onclick = showTok;
  if ($('#pxDel')) $('#pxDel').onclick = () => { delete db.settings.proxyToken; db.settings.upd = Date.now(); persist(); renderProxyPanel(); };
  $('#pxCopy').onclick = async () => { try { await navigator.clipboard.writeText(IFK_PROXY); toast('Skopiowano kod pośrednika'); } catch { toast('Nie udało się skopiować – zaznacz kod ręcznie'); } };
  $('#pxUrl').onchange = e => { db.settings.infakt = { ...(db.settings.infakt || {}), proxy: e.target.value.trim(), upd: Date.now() }; db.settings.upd = Date.now(); persist(); toast('Zapisano adres pośrednika'); };
}
// wpis utworzony ze Splitwise: korekta zbiorcza, wydatek opłacony przez drugą osobę albo spłata – podział pochodzi ze Splitwise
function swTxDialog(t, head) {
  const it = ((db.sw || {}).items || {})[t.sw] || {}, L = (db.settings.sw || {}).friendName || partnerLabel(), sc = t.cat === settleCat();
  const pctS = v => Math.round(v * 100) + '%';
  const info = t.swCorr
    ? `<p class="small">To <b>nie jest osobny wydatek</b>, tylko część ${esc(L)} (${zl2.format(it.herOwed ?? t.amount)}) z wydatku „${esc(it.desc || '')}” na ${zl2.format(it.cost || 0)} z ${esc(fmtD(t.date))}, opłaconego przez Ciebie. Nie znalazłem go w wyciągach, więc rozliczyłem go zbiorczo: zmniejsza Twoje koszty w wybranej kategorii (widok „Mój udział”) i dopisuje ${esc(L)} dług wobec Ciebie. Nie dziel go drugi raz.</p>`
    : sc ? `<p class="small">Spłata zapisana w Splitwise („${esc(it.desc || '')}”), której nie znalazłem w wyciągach – np. gotówka. Nie zmienia Twoich wydatków.</p>`
    : `<p class="small">Wydatek opłacony przez ${esc(L)}, przepisany ze Splitwise. Twoja część: <b>${zl2.format(it.myOwed ?? 0)}</b> (${pctS(t.split ?? 0.5)}) – tyle liczy się do Twoich kosztów w widoku „Mój udział”. Podział zmieniasz w Splitwise.</p>`;
  const body = head + info + (sc ? '' : `<label for="dCat">Kategoria</label><select id="dCat">${catOptions(t.cat)}</select><p class="small mute" style="margin-top:4px">Zapamiętam ją dla opisu „${esc(it.desc || t.title)}” – kolejne wpisy ze Splitwise dostaną ją same.</p>`)
    + `<label for="dNote">Notatka</label><input id="dNote" value="${esc(t.note || '')}">`;
  const s = db.settings.sw = db.settings.sw || {};
  const btns = [{ label: 'Zapisz', primary: true, onClick: () => {
    t.note = $('#dNote').value.trim(); t.upd = Date.now();
    if (!sc) { const cat = DF.resolve(db, $('#dCat').value); DF.swSetCat(db, it.desc || t.title, cat); t.cat = cat; t.ok = true; t.swAuto = false; }
    persist(); render(); } }];
  if (t.swCorr) {
    btns.push({ label: 'Połącz z transakcjami z wyciągu', onClick: () => {
      s.noAuto = [...new Set([...(s.noAuto || []), t.sw])]; s.upd = Date.now(); db.settings.upd = Date.now(); t.deleted = true; t.upd = Date.now();
      swRecompute(); persist(); render(); setTimeout(() => swUnmatchedDialog(t.sw), 50); } });
  }
  btns.push({ label: 'Pomiń ten wpis ze Splitwise', onClick: () => { s.ignore = [...new Set([...(s.ignore || []), t.sw])]; s.upd = Date.now(); db.settings.upd = Date.now(); swRecompute(); persist(); render(); toast('Pominięto – nie wpłynie na koszty ani saldo z wyciągów'); } });
  btns.push({ label: 'Anuluj' });
  dialog(t.swCorr ? `Część ${L} – ${it.desc || ''}` : t.title || 'Splitwise', body, btns);
}
// okres zakupów z opisu, np. „Zakupy 25.02-10.03”; inaczej 14 dni przed wpisem
function swRange(x) {
  const m = /(\d{1,2})\.(\d{1,2})\s*[-–]\s*(\d{1,2})\.(\d{1,2})/.exec(x.desc || ''), y = +x.date.slice(0, 4), p2 = n => String(n).padStart(2, '0');
  if (m) { const tm = +m[4], fm = +m[2], ty = tm > +x.date.slice(5, 7) ? y - 1 : y, fy = fm > tm ? ty - 1 : ty; return [`${fy}-${p2(fm)}-${p2(+m[1])}`, `${ty}-${p2(tm)}-${p2(+m[3])}`]; }
  const d = new Date(x.date + 'T12:00'); d.setDate(d.getDate() - 14); return [d.toISOString().slice(0, 10), x.date];
}
function swUnmatchedDialog(only) {
  let list = (ui.swRes || {}).unmatched || []; if (only) list = list.filter(u => u.item.id === only).concat(list.filter(u => u.item.id !== only));
  const L = (db.settings.sw || {}).friendName || partnerLabel();
  if (!list.length) return toast('Nic do połączenia');
  const x = list[0].item, mixed = list[0].why === 'mixed', [from, to] = swRange(x);
  const lo = new Date(from + 'T12:00'); lo.setDate(lo.getDate() - 1); const hi = new Date(to + 'T12:00'); hi.setDate(hi.getDate() + 3);
  const pool = mixed ? [] : allTx().filter(t => !t.sw && !t.manual && t.amount < 0 && !t.xfer && t.scope !== 'firma' && DF.kindOf(db, t.cat) === 'exp' && t.date >= lo.toISOString().slice(0, 10) && t.date <= hi.toISOString().slice(0, 10))
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 60);
  const exact = pool.filter(t => Math.abs(Math.abs(DF.pln(db, t)) - x.cost) <= Math.max(2, x.cost * 0.03));
  let pick = exact.length ? [exact[0]] : DF.swSubset(pool.map(t => ({ t, v: DF.pln(db, t) })), x.cost).map(o => o.t);
  if (Math.abs(pick.reduce((a, t) => a + Math.abs(DF.pln(db, t)), 0) - x.cost) > x.cost * 0.15) pick = [];   // nic sensownego – nie zaznaczam
  const pre = new Set(pick.map(t => t.id));
  const g = DF.swGuessCat(db, x), catName = (DF.catOf(db, g.cat) || {}).name || 'Inne wydatki';
  const body = `<p class="small mute">${list.length > 1 ? `1 z ${list.length} · ` : ''}Splitwise, ${esc(fmtD(x.date))}</p>
    <p><b>${esc(x.desc || 'Wydatek')}</b> · ${zl2.format(x.cost)} · Twoja część ${zl2.format(x.myOwed)} · część ${esc(L)} ${zl2.format(x.herOwed)}</p>
    ${mixed ? `<p class="small">Za ten wydatek płaciliście oboje. Takich nie łączę automatycznie – saldo ze Splitwise i tak go uwzględnia.</p>` : `
    <h3 style="margin:14px 0 4px">Połącz z transakcjami z wyciągu</h3>
    <p class="small">Zaznacz jedną albo kilka płatności (np. wszystkie zakupy z tego okresu). Część ${esc(L)} rozłożę na nie proporcjonalnie.</p>
    ${pool.length ? `<div class="simlist" style="max-height:260px;overflow:auto">${pool.map(t => `<label class="sim"><input type="checkbox" name="swc" value="${esc(t.id)}" data-v="${Math.abs(DF.pln(db, t))}"${pre.has(t.id) ? ' checked' : ''}><span class="num">${zl2.format(-DF.pln(db, t))}</span><span class="nm">${esc(DF.label(t))}<small>${esc(fmtD(t.date))} · ${esc((DF.catOf(db, t.cat) || {}).name || '')}</small></span></label>`).join('')}</div>
    <p class="small" id="swSum"></p>` : `<p class="small mute">Brak transakcji z okresu ${fmtD(from)} – ${fmtD(to)}.</p>`}
    <h3 style="margin:14px 0 4px">…albo rozlicz zbiorczo</h3>
    <p class="small">Bez wskazywania transakcji: dopiszę „część ${esc(L)}” ${zl2.format(x.herOwed)} w kategorii, o tyle zmniejszą się Twoje koszty (widok „Mój udział”).</p>
    <label for="swCorrCat">Kategoria</label><select id="swCorrCat">${catOptions(catName)}</select>`}`;
  const next = () => { swRecompute(); render(); if (((ui.swRes || {}).unmatched || []).length) setTimeout(swUnmatchedDialog, 50); };
  const ign = () => { const s = db.settings.sw; s.ignore = [...new Set([...(s.ignore || []), x.id])]; s.upd = Date.now(); db.settings.upd = Date.now(); persist(); next(); };
  const btns = [];
  if (pool.length) btns.push({ label: 'Połącz zaznaczone', primary: pre.size > 0, onClick: () => {
    const ids = $$('#dlgB input[name=swc]:checked').map(i => i.value).filter(id => db.tx[id]); if (!ids.length) { toast('Zaznacz co najmniej jedną transakcję'); return false; }
    for (const id of ids) { const t = db.tx[id]; t.sw = x.id; t.swMulti = ids.length > 1 || Math.abs(Math.abs(DF.pln(db, t)) - x.cost) > Math.max(2, x.cost * 0.03); t.payer = 'me'; t.upd = Date.now(); }
    persist(); next(); toast(ids.length > 1 ? `Połączono ${plTxB(ids.length)}` : 'Połączono'); } });
  if (!mixed) btns.push({ label: 'Rozlicz zbiorczo', primary: !pre.size, onClick: () => {
    const cat = DF.resolve(db, $('#swCorrCat').value); DF.swSetCat(db, x.desc, cat);
    DF.swCorrection(db, x, cat, false); persist(); next(); toast('Rozliczono zbiorczo'); } });
  if (!mixed) btns.push({ label: 'Zapłaciłem gotówką / z innego konta', onClick: () => { const t = DF.addManual(db, { date: x.date, title: x.desc, amount: x.cost, cat: DF.resolve(db, $('#swCorrCat') ? $('#swCorrCat').value : 'Inne wydatki'), payer: 'me', split: Math.round(x.myOwed / x.cost * 1e4) / 1e4 }); t.sw = x.id; persist(); next(); toast('Dodano jako wydatek gotówką'); } });
  btns.push({ label: 'Pomiń ten wydatek', onClick: ign }, { label: 'Zamknij' });
  dialog('Wydatek ze Splitwise', body, btns);
  const upd = () => { const el = $('#swSum'); if (!el) return; const v = $$('#dlgB input[name=swc]:checked').reduce((a, i) => a + +i.dataset.v, 0), d = v - x.cost;
    el.innerHTML = `Zaznaczone: <b>${zl2.format(v)}</b> z ${zl2.format(x.cost)}${Math.abs(d) < 0.5 ? ' ✓' : ` (${d > 0 ? '+' : '−'}${zl2.format(Math.abs(d))})`}. Od Twoich kosztów odejmę dokładnie ${zl2.format(x.herOwed)}.`; };
  $$('#dlgB input[name=swc]').forEach(i => i.onchange = upd); upd();
}
// wpisy ze Splitwise bez pewnej kategorii: wydatki opłacone przez drugą osobę i korekty zbiorcze – pogrupowane po opisie
const swReviewList = () => allTx().filter(t => t.by === 'sw' && !t.ok && (t.swCorr || t.payer === 'partner'));
function swCorrDialog() {
  const list = swReviewList();
  if (!list.length) return toast('Nic do sprawdzenia');
  const items = (db.sw || {}).items || {}, L = (db.settings.sw || {}).friendName || partnerLabel(), groups = {};
  for (const t of list) { const d = (items[t.sw] || {}).desc || t.title, k = DF.swDescKey(d) || d; (groups[k] = groups[k] || { d, ts: [], sum: 0 }).ts.push(t); groups[k].sum += Math.abs(t.amount); }
  const gs = Object.entries(groups).sort((a, b) => b[1].ts.length - a[1].ts.length || b[1].sum - a[1].sum);
  const body = `<p class="small">Wpisy ze Splitwise, dla których nie mam pewnej kategorii – opłacone przez ${esc(L)} albo rozliczone zbiorczo. Podpowiedziałem kategorię; popraw, co trzeba. Wybór zapamiętam dla każdego opisu, więc kolejne eksporty skategoryzują się same.</p>
    ${gs.map(([k, g]) => { const t0 = g.ts[0], who = g.ts.every(t => t.swCorr) ? 'część ' + L : g.ts.every(t => !t.swCorr) ? 'płaci ' + L : 'różne';
      return `<div style="margin:10px 0"><div class="small"><b>${esc(g.d)}</b>${g.ts.length > 1 ? ` · ${g.ts.length}×` : ' · ' + esc(fmtD(t0.date))} · ${zl2.format(g.sum)} <span class="mute">(${esc(who)})</span></div><select data-k="${esc(k)}">${catOptions((DF.catOf(db, t0.cat) || {}).name)}</select></div>`; }).join('')}`;
  dialog('Kategorie wpisów ze Splitwise', body, [{ label: 'Zapisz wszystkie', primary: true, onClick: () => {
    let n = 0; for (const el of $$('#dlgB select[data-k]')) { const g = groups[el.dataset.k]; if (g) n += DF.swSetCat(db, g.d, DF.resolve(db, el.value)); }
    swRecompute(); persist(); render(); toast(`Zapisano kategorie dla ${plZm(n, 'wpisu', 'wpisów', 'wpisów')}`); } }, { label: 'Później' }]);
}
function swUnsentDialog() {
  const list = ((ui.swRes || {}).unsent || []).slice().sort((a, b) => b.date.localeCompare(a.date)), L = partnerLabel(), s = db.settings.sw || {};
  if (!list.length) return toast('Wszystko jest w Splitwise');
  if (!s.key) {
    const body = `<p class="small">Te wydatki są oznaczone w aplikacji jako wspólne, ale nie ma ich w ostatnim eksporcie ze Splitwise. Dodaj je w aplikacji Splitwise – po wczytaniu nowego eksportu połączą się same.</p>
      <div class="simlist">${list.map(t => `<label class="sim"><input type="checkbox" value="${esc(t.id)}"><span class="num">${zl2.format(Math.abs(DF.pln(db, t)))}</span><span class="nm">${esc(t.manual && t.title ? t.title : DF.label(t))}<small>${esc(fmtD(t.date))}</small></span></label>`).join('')}</div>`;
    return dialog('Brakuje w Splitwise', body, [{ label: 'Nie pokazuj zaznaczonych', onClick: () => { const ids = $$('#dlgB input[type=checkbox]:checked').map(i => i.value); if (!ids.length) return false; s.skip = [...new Set([...(s.skip || []), ...ids])]; s.upd = Date.now(); db.settings.upd = Date.now(); persist(); swRecompute(); render(); } }, { label: 'Zamknij' }]);
  }
  const body = `<p class="small">Te wydatki są oznaczone w aplikacji jako wspólne, ale nie ma ich w Splitwise. Zaznacz, które wysłać – ${esc(L)} zobaczy je u siebie.</p>
    <div class="simlist">${list.map(t => `<label class="sim"><input type="checkbox" value="${esc(t.id)}" checked><span class="num">${zl2.format(Math.abs(DF.pln(db, t)))}</span><span class="nm">${esc(t.manual && t.title ? t.title : DF.label(t))}<small>${esc(fmtD(t.date))} · ${t.payer === 'partner' ? 'płaci ' + esc(L) : 'płacisz Ty'} · ${esc(splitText(t))}</small></span><span></span></label>`).join('')}</div>`;
  dialog('Wyślij do Splitwise', body, [{ label: 'Wyślij zaznaczone', primary: true, onClick: async () => {
    const ids = $$('#dlgB input[type=checkbox]:checked').map(i => i.value); if (!ids.length) return false;
    let ok = 0, err = '';
    for (const id of ids) { try { await swSend(db.tx[id]); ok++; } catch (e) { err = e.message || swErr(e); break; } }
    persist(); swRecompute(); render(); toast(err ? `Wysłano ${ok}. Błąd: ${err}` : `Wysłano do Splitwise: ${ok}`, err ? 7000 : 3500);
  } }, { label: 'Nie wysyłaj zaznaczonych', onClick: () => { const ids = $$('#dlgB input[type=checkbox]:checked').map(i => i.value); s.skip = [...new Set([...(s.skip || []), ...ids])]; s.upd = Date.now(); db.settings.upd = Date.now(); persist(); swRecompute(); render(); } }, { label: 'Anuluj' }]);
}
async function swSend(t) {
  const s = db.settings.sw || {}; if (!s.key) throw new Error('Splitwise nie jest połączony');
  const r = await swCall('create_expense', null, DF.swExpenseBody(t, s.me.id, s.friendId, db));
  const errs = r.errors && (Array.isArray(r.errors) ? r.errors : Object.values(r.errors).flat()); if (errs && errs.length) throw new Error(String(errs[0]));
  const e = (r.expenses || [])[0]; if (!e) throw new Error('Splitwise nie zwrócił wydatku');
  t.sw = String(e.id); t.upd = Date.now();
  db.sw = db.sw || { items: {} }; db.sw.items = { ...(db.sw.items || {}), ...DF.normSw([e], s.me.id, s.friendId) }; db.sw.sent = [...(db.sw.sent || []), t.id].slice(-500);
  return e;
}

// ================= MAJĄTEK: salda kont i kredyt =================
function closeOwnDialog(o) {
  const last = o.accId ? allTx().filter(t => !t.deleted && t.acc === o.accId).map(t => t.date).sort().pop() : null;
  const next = d => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + 1); return isoD(x); };
  const def = last && last < todayIso() ? next(last) : todayIso();
  dialog('Konto nieaktualne – ' + o.name, `<p>Od wybranego dnia stan konta będzie zawsze <b>0 zł</b>: nie wliczy się do sald, majątku ani „Możesz bezpiecznie wypłacić”. Historia i transakcje sprzed tej daty zostają bez zmian.</p>
    <label for="clD">Nieaktualne od</label><input id="clD" type="date" value="${esc(def)}">${last ? `<p class="small mute">Ostatnia transakcja: ${esc(fmtD(last))}.</p>` : ''}`,
    [{ label: 'Oznacz jako nieaktualne', primary: true, onClick: () => { const d = $('#clD').value; if (!d) { toast('Podaj datę'); return false; } o.closed = d; o.upd = Date.now(); persist(); render(); toast('Oznaczono jako nieaktualne'); } }, { label: 'Anuluj' }]);
}
function loanGuess() {
  const sc = f => (/kredyt/i.test(f.name) ? 4 : 0) + (/kredyt/i.test(f.cat || '') ? 2 : 0) + (/\brata\b|hipote/i.test(f.name) ? 1 : 0) - (/ubezp/i.test(f.name) ? 3 : 0);
  return DF.fixedList(db).filter(f => f.kind === 'exp' && sc(f) > 0).sort((a, b) => sc(b) - sc(a) || b.amount - a.amount)[0] || null;
}
function renderLoan() {
  const box = $('#loanBox'), loans = Object.values(db.loans || {}).filter(l => !l.deleted).sort((a, b) => (a.paidOff ? 1 : 0) - (b.paidOff ? 1 : 0));
  if (!loans.length) {
    const fx = DF.fixedList(db).filter(f => f.kind === 'exp');
    const g = loanGuess();
    box.innerHTML = `<div class="dol"><div class="panel"><h2>Kredyt</h2><p>Policzę, ile zostało do spłaty, kiedy skończysz i ile odsetek oszczędzasz dzięki nadpłatom. Potrzebuję trzech liczb z harmonogramu lub aplikacji banku.</p>
      <button class="primary" id="loanNew">${g ? 'Ustaw dla: ' + esc(g.name) : 'Dodaj kredyt'}</button></div></div>`;
    $('#loanNew').onclick = () => loanDialog(null, g); return;
  }
  const asOf = todayIso(), ml = m => m ? MONTHS[+m.slice(5) - 1] + ' ' + m.slice(0, 4) : '—';
  box.innerHTML = loans.map(l => { const r = DF.loanSim(db, l, asOf), pctPaid = r.principal ? r.paid / r.principal : 0;
    const yrs = n => n === Infinity || n == null ? '—' : (n >= 12 ? Math.floor(n / 12) + ' l. ' : '') + (n % 12 ? n % 12 + ' mies.' : '');
    if (r.paidOff) { const cost = r.paidTotal - r.principal;
      return `<div class="loan" data-id="${esc(l.id)}"><div class="gora"><div class="karta"><div class="kn">${esc(l.name || 'Kredyt')}, spłacony</div><div class="wielka">${cost < 0 ? '—' : zl0.format(cost)}</div><span>${cost < 0 ? 'kosztu nie znam, bo na wyciągach brakuje wpłat' : 'koszt kredytu: odsetki i opłaty'}</span><div class="kp"><button data-a="edit">Edytuj</button></div></div>
        <div class="bigs"><div><div class="l">Pożyczone</div><div class="v">${zl0.format(r.principal)}</div></div>
          <div><div class="l">Wpłacono łącznie</div><div class="v">${zl0.format(r.paidTotal)}</div></div>
          <div><div class="l">Spłacony</div><div class="v">${ml(r.paidOff)}</div></div>
          <div><div class="l">Krócej niż w umowie o</div><div class="v">${r.monthsSaved != null ? yrs(r.monthsSaved) || '0 mies.' : '—'}</div></div>
          <div><div class="l">Odsetki zaoszczędzone</div><div class="v" style="color:var(--ok)">${r.baseInt > cost ? zl0.format(r.baseInt - Math.max(0, cost)) : '—'}</div></div></div></div><div class="dol"><div class="panel">
        <p class="verdict">Od ${esc(ml(r.start))} do ${esc(ml(r.paidOff))} na kredyt poszło ${zl0.format(r.paidTotal)} (w tym nadpłaty ok. ${zl0.format(r.paidExtra)}), ${cost < 0 ? 'mniej niż pożyczone. Na wyciągach brakuje więc części wpłat i kosztu nie policzę. Wczytaj starsze wyciągi' : `czyli <b>${zl0.format(cost)}</b> więcej niż pożyczone – to faktyczny koszt: odsetki i opłaty`}. Według umowy (${esc(String(l.total))} rat) spłata trwałaby do ${esc(ml(r.baseEnd))} i kosztowała ok. ${zl0.format(r.baseInt)} odsetek.</p>
        <p class="note">Koszt liczony z wyciągów (wpłaty na rachunek kredytu minus kwota kredytu). ${l.purpose === 'purchase' ? `Kredyt na zakup: zakup jest w wydatkach, a w „Kredyty” liczy się tylko koszt${cost < 0 ? '' : ' ' + zl0.format(cost)} – pieniądze z kredytu i spłata kapitału są neutralne.` : 'Raty liczą się w wydatkach jako „Kredyty”, nadpłaty osobno, a wypłata kredytu nie jest przychodem. Jeśli to kredyt na zakup (np. samochód), który już jest w wydatkach, w „Edytuj” wybierz „Kredyt na zakup” – wtedy koszt nie liczy się podwójnie.'}</p></div></div></div>`; }
    const from = r.full ? 'uruchomienia (' + ml(r.start) + ')' : fmtD(l.balDate);
    const rateTxt = (l.rates && l.rates.length > 1) ? `oprocentowanie ${l.rates.map(x => String(x.rate).replace('.', ',') + '% od ' + ml(x.from)).join(', ')}` : `stałe oprocentowanie ${String(r.rateNow).replace('.', ',')}%`;
    return `<div class="loan" data-id="${esc(l.id)}"><div class="gora"><div class="karta pelna"><div class="kn">${esc(l.name || 'Kredyt')}</div><div class="wielka">${zl0.format(r.bal)}</div><span>zostało do spłaty${r.calib ? '' : ' (szacunek)'}</span>
      <div class="prog" role="img" aria-label="Spłacono ${Math.round(pctPaid * 100)}%"><i style="width:${(pctPaid * 100).toFixed(1)}%"></i></div><div class="kp"><button data-a="edit">Edytuj</button></div></div>
      <div class="bigs"><div><div class="l">Rata</div><div class="v">${zl2.format(r.inst)}</div></div>
        <div><div class="l">Koniec spłaty</div><div class="v">${r.endM ? ml(r.endM) : '—'}</div></div>
        <div><div class="l">Nadpłaty ${r.full ? '(z wyciągów)' : 'od ' + esc(fmtD(l.balDate))}</div><div class="v">${zl0.format(r.paidExtra)}</div></div>
        ${r.paidExtra >= 1 ? `<div><div class="l">Oszczędzone odsetki</div><div class="v" style="color:var(--ok)">${r.saved != null ? zl0.format(r.saved) : '—'}</div></div>
        <div><div class="l">Krócej o</div><div class="v">${r.monthsSaved != null ? yrs(r.monthsSaved) || '0 mies.' : '—'}</div></div>` : ''}</div></div><div class="dol"><div class="panel">
      <p>Od ${esc(from)} spłacono ${zl0.format(r.paid)} kapitału (${Math.round(pctPaid * 100)}%) i ${zl0.format(r.interest)} odsetek. Bez kolejnych nadpłat zostało ${yrs(r.left)} i ok. ${r.futInt === Infinity ? '—' : zl0.format(r.futInt)} odsetek${r.full ? `; wg umowy koniec ${ml(r.baseEnd)}, odsetki razem ok. ${zl0.format(r.baseInt)}` : ''}.</p>
      ${r.passed === 0 && !r.full ? `<p class="verdict">Saldo jest podane na dzień ${esc(fmtD(l.balDate))}, więc nie mam jeszcze historii. Kliknij „Edytuj” i uzupełnij <b>dane początkowe</b> (kwota, data uruchomienia, liczba rat, zmiany oprocentowania) – policzę wszystko od początku, także oszczędność z dotychczasowych nadpłat.</p>`
        : `<p class="verdict">${r.paidExtra >= 1 && r.saved != null && r.saved > 0 ? `Dzięki nadpłatom (${zl0.format(r.paidExtra)}) zapłacisz ok. <b>${zl0.format(r.saved)}</b> mniej odsetek${r.monthsSaved ? ' i skończysz o ' + yrs(r.monthsSaved) + ' wcześniej' : ''}.` : 'Jeszcze brak nadpłat – po pierwszej pokażę oszczędność.'}</p>`}
      ${r.calib && Math.abs(r.calib.diff) >= 1 ? `<p class="small">Saldo z banku na ${esc(fmtD(r.calib.date))} różni się od wyliczenia o ${zl0.format(Math.abs(r.calib.diff))} (${r.calib.diff < 0 ? 'jest niższe – pewnie nadpłaty sprzed pierwszego wyciągu' : 'jest wyższe'}). Dalej liczę od salda z banku.</p>` : ''}
      ${r.hist.length ? `<details class="g10"><summary class="small mute klik">Miesiąc po miesiącu</summary><div class="scroll"><table><thead><tr><th>Miesiąc</th><th class="num">%</th><th class="num">Rata</th><th class="num">Nadpłata</th><th class="num">Odsetki</th><th class="num">Saldo</th></tr></thead><tbody>${r.hist.slice().reverse().map(h => `<tr><td>${mLabel(h.m)}${h.est ? ' <span class="mute" title="bez wyciągu – wg harmonogramu">*</span>' : ''}</td><td class="num">${String(Math.round(h.rate * 100) / 100).replace('.', ',')}</td><td class="num">${zl2.format(h.inst)}</td><td class="num">${h.extra ? zl2.format(h.extra) : '—'}</td><td class="num">${zl2.format(h.int)}</td><td class="num">${zl0.format(h.bal)}</td></tr>`).join('')}</tbody></table></div>${r.assumed ? `<p class="small mute">* ${r.assumed} mies. przed pierwszym wyciągiem (${ml(r.dataFrom)}) liczę wg harmonogramu, bez nadpłat.</p>` : ''}</details>` : ''}
      <p class="note">Szacunek przy racie annuitetowej, ${esc(rateTxt)}. Saldo w banku może się różnić o kilkadziesiąt złotych (dni w miesiącu, data księgowania). Gdy bank zmieni oprocentowanie – dopisz zmianę w „Edytuj”.</p></div></div></div>`; }).join('') + `<div class="dol"><button id="loanAdd">+ Dodaj kolejny kredyt</button></div>`;
  $$('#loanBox .loan').forEach(el => el.querySelector('[data-a=edit]').onclick = () => loanDialog(db.loans[el.dataset.id]));
  $('#loanAdd').onclick = () => loanDialog(null);
}
function loanDialog(l, guess) {
  const fx = DF.fixedList(db).filter(f => f.kind === 'exp'), isNew = !l;
  const cands = DF.loanCandidates(db).filter(c => !fx.some(f => f.key === c.key));
  l = l || { name: guess ? guess.name : 'Kredyt hipoteczny', key: guess ? guess.key : '', bal: '', balDate: todayIso(), rate: '', months: '' };
  const rates = (l.rates && l.rates.length ? l.rates : (l.rate !== '' && l.rate != null ? [{ from: (l.start || '').slice(0, 7), rate: l.rate }] : [{ from: '', rate: '' }]));
  let rNr = 0; const rRow = (x, i) => `<div class="row lnRate" style="align-items:flex-end"><div class="pp"><label for="lnR${++rNr}">${i === 0 ? 'Oprocentowanie na start (%)' : 'Nowe oprocentowanie (%)'}</label><input id="lnR${rNr}" type="number" min="0" step="0.01" inputmode="decimal" data-r value="${esc(x.rate)}" placeholder="np. 7,45"></div>
    <div class="pp"><label for="lnM${rNr}">${i === 0 ? 'od miesiąca (opcjonalnie)' : 'od miesiąca'}</label><input id="lnM${rNr}" type="month" data-f value="${esc(x.from || '')}"></div>${i ? '<button type="button" class="link" data-del>usuń</button>' : ''}</div>`;
  dialog(isNew ? 'Nowy kredyt' : l.name, `<label for="lnN">Nazwa</label><input id="lnN" value="${esc(l.name)}">
    <label for="lnK">Płatność z wyciągów (rata i nadpłaty)</label><select id="lnK"><option value="">— wybierz —</option><optgroup label="Stałe płatności teraz">${fx.map(f => `<option value="${esc(f.key)}"${f.key === l.key ? ' selected' : ''}>${esc(f.name)} · ${zl2.format(f.amount)}${f.extraAvg ? ' + nadpłaty' : ''}</option>`).join('')}</optgroup>${cands.length ? `<optgroup label="Inne, także zakończone (np. spłacony kredyt)">${cands.map(c => `<option value="${esc(c.key)}"${c.key === l.key ? ' selected' : ''}>${esc((c.name || '').slice(0, 40))} · ${c.n}× · razem ${zl0.format(c.sum)} · ${fmtD(c.first)}–${fmtD(c.last)}</option>`).join('')}</optgroup>` : ''}</select>
    ${DF.pairOn(ROOT) ? `<label for="lnP">Czyj kredyt</label><select id="lnP"><option value="me"${(l.person || (who === 'p' ? 'p' : 'me')) === 'me' ? ' selected' : ''}>Mój</option><option value="p"${(l.person || (who === 'p' ? 'p' : '')) === 'p' ? ' selected' : ''}>${esc(pLabel())}</option><option value="both"${l.person === 'both' ? ' selected' : ''}>Wspólny (pokazuj u obojga)</option></select>` : ''}
    <label for="lnU">Jak liczyć w wydatkach</label><select id="lnU">
      <option value=""${l.purpose !== 'purchase' ? ' selected' : ''}>Raty to wydatek, nadpłaty osobno</option>
      <option value="purchase"${l.purpose === 'purchase' ? ' selected' : ''}>Kredyt na zakup: tylko odsetki i opłaty</option></select>
    <p class="small mute opis">Nadpłata zmniejsza dług, więc nie liczę jej w wydatkach. Przy kredycie na zakup (np. samochód) zakup jest już w wydatkach, więc pieniądze z kredytu i spłata kapitału są neutralne – inaczej koszt liczyłby się dwa razy. Potrzebna kwota kredytu z umowy.</p>
    <h3 style="margin:16px 0 4px">Dane z umowy</h3>
    <p class="small mute m0">Z umowy albo pierwszego harmonogramu – wtedy policzę wszystko od początku.</p>
    <div class="row"><div style="flex:1;min-width:150px"><label for="lnA">Kwota kredytu (zł)</label><input id="lnA" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(l.amount || '')}"></div>
    <div class="pp"><label for="lnS">Data uruchomienia</label><input id="lnS" type="date" value="${esc(l.start || '')}"></div>
    <div style="flex:1;min-width:120px"><label for="lnT">Liczba rat wg umowy</label><input id="lnT" type="number" min="1" step="1" value="${esc(l.total || '')}" placeholder="np. 360"></div></div>
    <h3 style="margin:16px 0 4px">Oprocentowanie</h3>
    <div id="lnRates">${rates.map(rRow).join('')}</div>
    <button type="button" class="link" id="lnAddR">+ dodaj zmianę oprocentowania</button>
    <h3 style="margin:16px 0 4px">Stan obecny (opcjonalnie)</h3>
    <p class="small mute m0">Saldo z aplikacji banku poprawia dokładność – wyliczenie zostanie do niego dopasowane. Bez danych z umowy jest wymagane.</p>
    <div class="row"><div style="flex:1;min-width:150px"><label for="lnB">Saldo kapitału (zł)</label><input id="lnB" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(l.bal || '')}"></div>
    <div class="pp"><label for="lnD">na dzień</label><input id="lnD" type="date" value="${esc(l.balDate || '')}"></div>
    <div style="flex:1;min-width:120px"><label for="lnI">Rata (zł, opcjonalnie)</label><input id="lnI" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(l.inst || '')}" placeholder="z wyciągów"></div></div>
    <label style="display:flex;gap:8px;align-items:center;margin-top:16px"><input type="checkbox" id="lnPOc" class="auto"${l.paidOff ? ' checked' : ''}> Kredyt jest już spłacony</label>
    <div id="lnPOw" class="${l.paidOff ? '' : 'hidden'}"><label for="lnPO">Miesiąc spłaty</label><input id="lnPO" type="month" value="${esc(l.paidOff || '')}" style="max-width:200px"><p class="small mute opis">Podsumuję koszt kredytu i oszczędność z nadpłat. Potrzebne dane z umowy (kwota, data uruchomienia, liczba rat).</p></div>`,
    [{ label: 'Zapisz', primary: true, onClick: () => {
      const num = id => parseFloat(String($(id).value).replace(',', '.')), k = $('#lnK').value, A = num('#lnA'), T = parseInt($('#lnT').value), S = $('#lnS').value, B = num('#lnB'), D = $('#lnD').value;
      const rs = $$('#lnRates .lnRate').map(el => ({ rate: parseFloat(String(el.querySelector('[data-r]').value).replace(',', '.')), from: el.querySelector('[data-f]').value })).filter(x => x.rate >= 0);
      if (!k) { toast('Wybierz płatność z wyciągów'); return false; }
      if (!rs.length) { toast('Podaj oprocentowanie'); return false; }
      const full = A > 0 && S && T > 0;
      if (!full && !(B > 0 && D)) { toast('Podaj dane z umowy (kwota, data, liczba rat) albo obecne saldo z datą'); return false; }
      if (rs.slice(1).some(x => !x.from)) { toast('Przy zmianie oprocentowania podaj miesiąc'); return false; }
      const po = $('#lnPOc').checked ? $('#lnPO').value : '';
      if ($('#lnPOc').checked && !po) { toast('Podaj miesiąc spłaty'); return false; }
      if (po && !full) { toast('Dla spłaconego kredytu podaj dane z umowy: kwotę, datę uruchomienia i liczbę rat'); return false; }
      const pu = $('#lnU').value; if (pu === 'purchase' && !(A > 0)) { toast('Przy kredycie na zakup podaj kwotę kredytu z umowy'); return false; }
      if (full && !rs[0].from) rs[0].from = S.slice(0, 7);
      rs.sort((a, b) => (a.from || '').localeCompare(b.from || ''));
      const id = l.id || 'ln' + Date.now().toString(36);
      db.loans[id] = { id, name: $('#lnN').value.trim() || 'Kredyt', key: k, amount: full ? A : 0, start: full ? S : '', total: full ? T : 0, rates: rs, rate: rs[rs.length - 1].rate,
        bal: B > 0 ? B : 0, balDate: B > 0 ? (D || todayIso()) : '', inst: num('#lnI') > 0 ? num('#lnI') : 0, months: l.months || 0, paidOff: po || undefined, purpose: pu || undefined, upd: Date.now() };
      if ($('#lnP')) { const pp = $('#lnP').value; db.loans[id].person = pp === 'me' ? undefined : pp; syncRoot(); if (ROOT.loans[id]) ROOT.loans[id].person = db.loans[id].person; db = DF.personView(ROOT, who); }
      DF.loanCapsReset(db); DF.recategorize(db); // spłaty → „Kredyty” (albo kapitał neutralny przy kredycie na zakup), wypłata kredytu → przelew neutralny
      persist(); render(); toast('Zapisano kredyt');
    } }, ...(isNew ? [] : [{ label: 'Anuluj' }, { label: 'Usuń kredyt', usun: true, onClick: () => { db.loans[l.id] = { ...l, deleted: true, upd: Date.now() }; persist(); render(); usunieto('Usunięto kredyt: ' + l.name, () => { db.loans[l.id] = { ...db.loans[l.id], deleted: false, upd: Date.now() }; }); } }]), ...(isNew ? [{ label: 'Anuluj' }] : [])]);
  const bindDel = () => $$('#lnRates [data-del]').forEach(b => b.onclick = () => { b.closest('.lnRate').remove(); });
  $('#lnAddR').onclick = () => { $('#lnRates').insertAdjacentHTML('beforeend', rRow({ from: '', rate: '' }, $$('#lnRates .lnRate').length)); bindDel(); };
  bindDel();
  $('#lnPOc').onchange = () => $('#lnPOw').classList.toggle('hidden', !$('#lnPOc').checked);
}

// ================= przesuwanie wierszy w „Do przejrzenia” =================
function bindSwipe(row, onRight, onLeft) {
  let x0 = null, y0 = 0, dx = 0, lock = null;
  row.classList.add('swipe');
  row.addEventListener('touchstart', e => { if (e.target.closest('select,button,input')) return; const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; dx = 0; lock = null; }, { passive: true });
  row.addEventListener('touchmove', e => { if (x0 == null) return; const t = e.touches[0]; dx = t.clientX - x0; const dy = t.clientY - y0;
    if (lock == null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (lock !== 'x') return; row.style.transform = `translateX(${dx}px)`; row.classList.toggle('r', dx > 60); row.classList.toggle('l', dx < -60); }, { passive: true });
  row.addEventListener('touchcancel', () => { x0 = null; dx = 0; row.style.transform = ''; row.classList.remove('r', 'l'); }); // np. telefon przerwał gest
  row.addEventListener('touchend', () => { if (x0 == null) return; const d = dx; x0 = null; row.style.transform = ''; row.classList.remove('r', 'l'); if (lock !== 'x') return; if (d > 80) onRight(); else if (d < -80) onLeft(); });
}

async function renderTrust() {
  const rec = await Trust.get();
  $('#trustInfo').textContent = rec ? `To urządzenie jest zaufane do ${new Date(rec.exp).toLocaleDateString('pl-PL')} (termin przedłuża się przy każdym otwarciu). Aplikacja otwiera się tu bez hasła.` : 'To urządzenie nie jest zapamiętane – przy każdym otwarciu wpisujesz hasło.';
  $('#trustBtn').textContent = rec ? 'Zapomnij to urządzenie' : 'Zaufaj temu urządzeniu (14 dni)';
  $('#trustBtn').onclick = async () => { if (rec) { await Trust.clear(); toast('Następnym razem poproszę o hasło'); } else if (await Trust.save(14)) toast('Zapamiętano urządzenie na 14 dni'); else toast('Ta przeglądarka nie pozwala zapamiętać urządzenia'); renderTrust(); };
}
$('#addCat').onclick = () => {
  const n = $('#newCat').value.trim(); if (!n) return;
  if (DF.catOf(db, n)) { toast('Taka kategoria już istnieje'); return; }
  delete db.catAlias[n]; db.aliasUpd = Date.now();
  db.categories.push({ name: n, kind: $('#newKind').value, group: $('#newGrp').value || DF.otherGroup($('#newKind').value), scope: '', upd: Date.now() }); $('#newCat').value = ''; persist(); renderSet(); toast('Dodano kategorię „' + n + '”');
};
$('#newKind').onchange = () => { $('#newGrp').innerHTML = DF.groupList(db, $('#newKind').value).map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join(''); $('#newGrp').value = DF.otherGroup($('#newKind').value); };
$('#addGrp').onclick = () => { try { const g = DF.addGroup(db, $('#newGrpName').value, $('#newGrpKind').value); $('#newGrpName').value = ''; persist(); renderSet(); toast('Dodano grupę „' + g.name + '”'); } catch (e) { toast(e.message); } };
$('#ownNewTp').innerHTML = TYPE_OPTS('savings');
$('#ownAdd').onclick = () => {
  const nm = $('#ownNewNm').value.trim(), ib = DF.normIban($('#ownNewIb').value);
  if (!nm) { toast('Podaj nazwę konta'); return; }
  const id = 'o-' + Date.now().toString(36);
  db.own[id] = { id, name: nm, type: $('#ownNewTp').value, ibans: ib ? [ib] : [], points: [], upd: Date.now() };
  $('#ownNewNm').value = $('#ownNewIb').value = '';
  const n = DF.recategorize(db); persist(); renderSet(); toast('Dodano konto' + (n ? `, przeliczono ${plTxB(n)}` : ''));
};
$('#saveCyc').onclick = () => {
  const d = parseInt($('#cycDay').value);
  if ($('#cycDay').value && !(d >= 1 && d <= 28)) { toast('Wpisz dzień od 1 do 28. Jeśli wypłata przychodzi później, wpisz 28.'); return; }
  db.settings.cycle = d ? { day: d, mode: $('#cycPer').checked && d > 1 ? 'period' : 'until' } : {}; db.settings.upd = Date.now();
  ui.per = 'month'; ui.month = curMonth(); persist(); render(); toast(d ? 'Zapisano dzień ' + d : 'Wyłączono własny dzień');
};
$('#savePartner').onclick = () => {
  const d = new Date(), iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
  db.settings.partner = { name: $('#pName').value.trim(), label: $('#pLabel').value.trim(), ibans: $('#pIb').value.split('\n').map(DF.normIban).filter(Boolean),
    share: Math.min(100, Math.max(0, parseFloat($('#pShare').value) || 50)), since: $('#pSince').value || iso };
  db.settings.upd = Date.now();
  if (db.accounts['manual-partner']) db.accounts['manual-partner'].name = 'Płaci: ' + partnerLabel();
  const n = DF.recategorize(db); persist(); renderSet(); toast('Zapisano' + (n ? `, przeliczono ${plTxB(n)}` : ''));
};
$('#saveMisc').onclick = () => {
  db.settings.ryczalt = parseFloat($('#ryc').value) || 0;
  db.settings.owners = $('#owners').value.split(',').map(s => s.trim()).filter(Boolean);
  db.settings.upd = Date.now(); const n = DF.recategorize(db); persist(); toast('Zapisano' + (n ? `, przeliczono ${plTxB(n)}` : ''));
};
$('#recat').onclick = () => { const n = DF.recategorize(db); persist(); render(); toast(n ? `Przeliczono ${plTxB(n)}` : 'Wszystko aktualne'); };
$('#saveDrive').onclick = async () => {
  const scopeCh = (conf.scope || 'file') !== $('#setScope').value;
  conf.clientId = $('#setClient').value.trim(); conf.folder = $('#setFolder').value.trim() || 'Finanse'; conf.after = $('#setAfter').value; conf.scope = $('#setScope').value; saveConf();
  if (scopeCh) { toast('Zmieniono dostęp do Dysku – za chwilę aplikacja się przeładuje, zaloguj się ponownie.', 4000); setTimeout(() => location.reload(), 2500); return; }
  try { await Drive.init(); toast('Zapisano. Zmiana folderu zadziała po ponownym otwarciu.'); } catch (e) { toast(e.message); }
};
$('#backup').onclick = async () => {
  const blob = new Blob([await DF.encrypt(syncRoot(), key, salt, keyIt)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'finanse-kopia-' + new Date().toISOString().slice(0, 10) + '.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('#restore').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const text = await f.text(); e.target.value = '';
  try { const x = JSON.parse(text); if (!x.salt || !x.iv || !x.data) throw 0; } catch (err) { toast('To nie jest plik kopii tej aplikacji'); return; }
  const use = r => { try { markLocal(); rebase(); adopt(DF.keepIds(ROOT, DF.merge(syncRoot(), r.db))); addPend(); rebase(); persist(); render(); toast('Wczytano i scalono kopię'); } catch (err) { toast('Nie udało się wczytać kopii: ' + err.message); } };
  // na zaufanym urządzeniu aplikacja nie zna hasła (tylko klucz), a kopia może mieć inne, starsze hasło – wtedy pytam
  let r = null; try { r = await DF.decrypt(text, pw, keyCache); } catch (err) {}
  if (r) return use(r);
  dialog('Hasło do kopii', `<p class="small">Podaj hasło, które obowiązywało, gdy pobierano tę kopię.</p><label for="rsPw">Hasło</label><input id="rsPw" type="password" autocomplete="off"><div class="err" id="rsErr" role="alert"></div>`,
    [{ label: 'Wczytaj', primary: true, onClick: async () => { let x; try { x = await DF.decrypt(text, $('#rsPw').value); } catch (err) { $('#rsErr').textContent = err.message; return false; } use(x); } }, { label: 'Anuluj' }]);
};
$('#pokazPw').onchange = e => { $('#newPw').type = $('#newPw2').type = e.target.checked ? 'text' : 'password'; };
// obecnego hasła nie wymagam: na zaufanym urządzeniu to jedyny ratunek dla kogoś, kto je zapomniał
$('#pwForm').onsubmit = async ev => {
  ev.preventDefault();
  const n = $('#newPw').value, n2 = $('#newPw2').value, zle = (txt, el) => { $('#pwErr').textContent = txt; el.focus(); };
  if (n.length < MIN_HASLO) return zle(`Hasło jest za krótkie: ma ${n.length} z ${MIN_HASLO} znaków.`, $('#newPw'));
  if (n !== n2) return zle(n2 ? 'Hasła się różnią. Wpisz drugie jeszcze raz.' : 'Powtórz hasło w drugim polu.', $('#newPw2'));
  $('#pwErr').textContent = ''; pw = n; const s = crypto.getRandomValues(new Uint8Array(16)); setKey(await DF.deriveKey(pw, s, DF.KDF_IT), s, DF.KDF_IT); $('#newPw').value = $('#newPw2').value = ''; $('#pokazPw').checked = false; $('#pokazPw').onchange({ target: $('#pokazPw') });
  const tr = await Trust.get(); if (tr) await Trust.save(tr.days || 30);
  await flush(); toast('Hasło zmienione. Na innych urządzeniach otwórz aplikację nowym hasłem.');
};

const doEkranow = { LITE, $, $$, esc, zl0, zl2, money, fmtD, todayIso, isoD, MONTHS, DOW, dialog, closeDlg, toast, persist, render, show, prevM, mLabel, mRange, monthEnd, curMonth, upHorizon,
  allTx, isTodo, catsSorted, catOptions, saveRule, txDialog, ownTxDialog, fixDialog, nieStala, nieStalaTxt, budgetDialog, pointDialog, loanDialog, loanGuess, spark, renderFw, homeTodo, todoHideDialog, lastImport, swBalance, swOn, partnerLabel, doFiltrow, rachunekDialog, podtytul, ustawMod, mod, widoki, navWyd, wydWstecz, paski,
  get db() { return db; }, get ui() { return ui; }, get who() { return who; }, get mode() { return mode; } };
Ekrany(doEkranow); wydReset = doEkranow.wydReset;
autoUnlock();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
if (LITE) { if (conf.contact) $('#helpContact').textContent = ' (' + conf.contact + ')'; }

// ekrany główne (ekrany.js) i moduł „Mieszkanie” (home-ui.js) dostaje tylko te funkcje i odczyt bieżących danych – reszta zostaje zamknięta w tym bloku
if (window.HomeUI) HomeUI({ LITE, $, $$, esc, zl0, zl2, fmtD, todayIso, MONTHS, dialog, closeDlg, toast, persist, render, syncState, Drive,
  get db() { return db; }, get ui() { return ui; }, get conf() { return conf; }, get mode() { return mode; } });
}
