/* Domowe Finanse – rdzeń: parsowanie wyciągów, kategorie, obliczenia, szyfrowanie.
   Bez dostępu do DOM, więc da się go testować poza przeglądarką. */
(function (root) {
  'use strict';

  // ---------- narzędzia ----------
  const norm = s => String(s || '').toLowerCase().replace(/ł/g, 'l')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  const normIban = s => { const d = String(s || '').replace(/[^0-9]/g, ''); return d.length >= 20 ? d : ''; };
  const amt = s => {
    if (typeof s === 'number') return s;
    const t = String(s || '').replace(/[\s ']/g, '').replace(/−/g, '-').replace(',', '.');
    const n = parseFloat(t); return isNaN(n) ? 0 : n;
  };
  const round2 = n => Math.round(n * 100) / 100;
  function hash(str) { // cyrb53
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  const dmy = s => { const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(s).trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };

  // ---------- CSV ----------
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const first = text.split(/\r?\n/, 1)[0];
    const delim = (first.split(';').length > first.split(',').length) ? ';' : ',';
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(f); f = ''; if (row.some(x => x !== '')) rows.push(row); row = [];
      } else f += c;
    }
    row.push(f); if (row.some(x => x !== '')) rows.push(row);
    return rows;
  }
  function decode(buf) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder('windows-1250').decode(buf); }
  }

  // ---------- rozpoznanie banku ----------
  function detect(rows) {
    const h = (rows[0] || []).map(x => x.trim());
    if (h.includes('Started Date') && h.includes('Amount') && h.includes('State')) return 'revolut';
    if (rows[0] && /^'?\d[\d ]{20,}$/.test((rows[0][2] || '').trim()) && rows.slice(1, 6).some(r => dmy(r[0]))) return 'erste';
    if (rows.slice(0, 6).filter(r => dmy(r[0]) && dmy(r[1])).length >= 2) return 'erste';
    return '';
  }

  function parseErste(rows) {
    const head = rows[0] || [];
    const iban = normIban(head[2]) || 'nieznane';
    const cur = (head[4] || 'PLN').trim() || 'PLN';
    const owner = (head[3] || '').trim();
    const account = { id: 'erste-' + iban, bank: 'Erste', name: 'Erste …' + iban.slice(-4), iban, cur, owner, scope: 'prywatne' };
    const tx = [];
    for (const r of rows) {
      const book = dmy(r[0]), date = dmy(r[1]) || book;
      if (!book || r.length < 7) continue;
      const amount = amt(r[5]);
      tx.push({
        id: 'e' + hash([iban, r[0], r[1], r[2], r[3], r[4], r[5], r[6]].join('|')),
        acc: account.id, date, book, title: (r[2] || '').trim(), cp: (r[3] || '').trim(),
        cpAcc: normIban(r[4]), amount, cur, bal: amt(r[6]), src: 'erste'
      });
    }
    return { accounts: [account], tx, owner };
  }

  function parseRevolut(rows) {
    const h = rows[0].map(x => x.trim()); const ix = k => h.indexOf(k);
    const iT = ix('Type'), iP = ix('Product'), iS = ix('Started Date'), iC = ix('Completed Date'), iD = ix('Description'),
      iA = ix('Amount'), iF = ix('Fee'), iCur = ix('Currency'), iSt = ix('State'), iB = ix('Balance');
    const accounts = {}, tx = [], rates = {};
    const exch = {};
    for (const r of rows.slice(1)) {
      const state = (r[iSt] || '').trim().toUpperCase();
      if (state && state !== 'COMPLETED') continue;
      const cur = (r[iCur] || 'EUR').trim(), prod = (r[iP] || 'Current').trim();
      const id = 'revolut-' + norm(prod).replace(/\W+/g, '') + '-' + cur;
      if (!accounts[id]) accounts[id] = { id, bank: 'Revolut', name: 'Revolut ' + cur + (prod !== 'Current' ? ' (' + prod + ')' : ''), cur, scope: 'prywatne' };
      const amount = round2(amt(r[iA]) - (iF >= 0 ? amt(r[iF]) : 0));
      const started = (r[iS] || '').trim(), type = (r[iT] || '').trim();
      const t = {
        id: 'r' + hash([started, r[iD], r[iA], r[iF], cur, prod, type].join('|')),
        acc: id, date: started.slice(0, 10), book: (r[iC] || started).slice(0, 10), title: (r[iD] || '').trim(), cp: '',
        cpAcc: '', amount, cur, bal: iB >= 0 ? amt(r[iB]) : null, type, src: 'revolut'
      };
      tx.push(t);
      if (/exchange/i.test(type)) (exch[started] = exch[started] || []).push(t);
    }
    // kurs z par wymian (np. -1000 PLN / +224,63 EUR)
    for (const k in exch) {
      const p = exch[k].find(x => x.cur === 'PLN' && x.amount < 0), o = exch[k].find(x => x.cur !== 'PLN' && x.amount > 0);
      if (p && o) rates[o.cur] = round2(-p.amount / o.amount * 10000) / 10000;
    }
    return { accounts: Object.values(accounts), tx, rates };
  }

  function parseFile(text, name) {
    const rows = parseCSV(text);
    const bank = detect(rows);
    if (bank === 'erste') return { bank, ...parseErste(rows) };
    if (bank === 'revolut') return { bank, ...parseRevolut(rows) };
    throw new Error('Nie rozpoznano formatu pliku „' + (name || '') + '”. Obsługiwane: CSV z Erste i z Revoluta.');
  }

  // ---------- kategorie ----------
  // kind: exp – wydatek, inc – wpływ, sav – oszczędności/inwestycje, tr – przelew własny (pomijany)
  const DEFAULT_CATS = [
    ['Jedzenie', 'exp'], ['Restauracje', 'exp'], ['Transport i auto', 'exp'], ['Mieszkanie i media', 'exp'],
    ['Kredyty', 'exp'], ['Karta kredytowa', 'exp'], ['Subskrypcje', 'exp'], ['Zakupy', 'exp'],
    ['Zdrowie i sport', 'exp'], ['Ubezpieczenia', 'exp'], ['Rozrywka', 'exp'], ['Podróże', 'exp'],
    ['Prezenty i okazje', 'exp'], ['Gotówka', 'exp'], ['Podatki i urzędy', 'exp'],
    ['Firma: ZUS i księgowość', 'exp', 'firma'], ['Firma: koszty', 'exp', 'firma'], ['Inne wydatki', 'exp'],
    ['Wynagrodzenie', 'inc'], ['Przychód firmy', 'inc', 'firma'], ['Zwroty', 'inc'], ['Inne wpływy', 'inc'],
    ['Oszczędności', 'sav'], ['Przelew własny', 'tr']
  ].map(([name, kind, scope]) => ({ name, kind, scope: scope || '' }));

  // [regex na znormalizowanym tekście, kategoria, znak kwoty: 1 = tylko wpływ, -1 = tylko wydatek]
  const R = (re, cat, sign) => ({ re: new RegExp(re), cat, sign: sign || 0 });
  const DEFAULT_RULES = [
    R('erste zrownowazony|wplata do zlecenia|inwestycj|\\bbm\\b|biuro maklerskie|\\bvfs\\b|na cel\\b|z celu\\b|na cel-|wplata koncowek|wplata procent od wplywow|lokat|oszczednos', 'Oszczędności'),
    R('przelew wlasny|^wlasny\\b|miedzy twoimi kontami|revolut\\*|\\btopup\\b|top-up|\\bexchange\\b|exchanged (to|from)|zamkniecie rachunku|przelew na rachunek bankowy', 'Przelew własny'),
    R('wynagrodzenie|pensja', 'Wynagrodzenie', 1),
    R('zwrot z podatku|zwrot przelewu|zwrot blednego|refund', 'Zwroty', 1),
    R('infakt|\\bzus\\b|ksiegow', 'Firma: ZUS i księgowość', -1),
    R('splata kredytu|wczesn czesc spl|czesc mobile|pakiet ubezp|ubezp.*hipote|alior bank|\\bblp\\d', 'Kredyty', -1),
    R('splata (zadluzenia )?karty|centrum kart', 'Karta kredytowa', -1),
    R('netflix|spotify|xbox|disney|hbo|^max\\b|youtube|anthropic|openai|chatgpt|apple\\.com|icloud|google \\*|microsoft', 'Subskrypcje', -1),
    R('uber \\*eats|pyszne|wolt|glovo|restaurac|sushi|mcdonald|kebap|kebab|doner|burger|pizz|pastrami|\\bbar\\b|bistro|dziki bill|maremma|old man|delikatnie|kfc|starbucks|cafe|kawiarn', 'Restauracje', -1),
    R('\\buber\\b|\\bubr\\*|bolt|\\blime\\b|mobilet|autostrad|orlen|\\bbp\\b|bp-|shell|circle k|lotos|moya|\\bamic\\b|city-nav|apcoa|parking|\\bztm\\b|jet wash|myjni|autoserwis|sncf|wycieraczk|paliw|benzyn', 'Transport i auto', -1),
    R('biedronka|lidl|stokrotka|carrefour|zabka|auchan|kaufland|netto|\\bdino\\b|lewiatan|transgourmet|piekarni|cukierni|olejni|chata polska|spolem|frisco', 'Jedzenie', -1),
    R('czynsz|\\benea\\b|ebok\\.enea|\\binea\\b|virgin mobile|\\bplay\\b|orange|t-mobile|pgnig|aquanet|energa|tauron|utrzymanie domu|hydraulik', 'Mieszkanie i media', -1),
    R('apteka|fizjo|fixjo|multisport|medicover|luxmed|weteryn|lekarz|dentyst', 'Zdrowie i sport', -1),
    R('ubezpiecz|allianz|\\bpzu\\b|warta|hestia|polisa|locum|\\boc\\b', 'Ubezpieczenia', -1),
    R('totalizator|\\bkino\\b|cinema|teatr|art events|gry bez pradu|steam|tanca|dance|pubquiz|koncert', 'Rozrywka', -1),
    R('booking|airbnb|ryanair|wizz|gotogate|hotel|baltona|avolta|lotnisk|travel', 'Podróże', -1),
    R('prezent|fundacja|kwiaty|kwiaciarni|wesel|kawalerski|slub', 'Prezenty i okazje', -1),
    R('bankomat|wyplata blik', 'Gotówka', -1),
    R('urzad skarbowy|mandat|urzad miasta|inspektorat|\\bgitd\\b|oplata skarbowa', 'Podatki i urzędy', -1),
    R('allegro|amazon|inpost|jysk|ikea|castorama|leroy|\\bobi\\b|mrowka|\\bpsb\\b|empik|zalando|alipay|temu|aliexpress|bizuteri|kubota|rossmann|hebe|decathlon|media ?markt|x-kom|payu|paypro|tpay|przelewy24|\\bp24\\b', 'Zakupy')
  ];

  const txText = t => norm([t.title, t.cp, t.type].filter(Boolean).join(' '));

  function ownerMatch(cp, owners) {
    const c = norm(cp);
    return (owners || []).some(o => { const toks = norm(o).split(' ').filter(w => w.length > 2); return toks.length >= 2 && toks.every(w => c.includes(w)); });
  }

  function categorize(t, db) {
    const text = txText(t), acc = (db.accounts || {})[t.acc] || {};
    for (const r of db.rules || []) {
      if ((r.type === 'acc' && t.cpAcc && t.cpAcc === r.value) || (r.type === 'text' && r.value && text.includes(r.value)))
        return { cat: r.cat, scope: r.scope || null, by: 'rule' };
    }
    if (t.cpAcc && (db.ownIbans || []).includes(t.cpAcc)) return { cat: 'Przelew własny', by: 'own' };
    for (const r of DEFAULT_RULES) {
      if (r.sign === 1 && t.amount < 0) continue;
      if (r.sign === -1 && t.amount > 0) continue;
      if (r.re.test(text)) return { cat: r.cat, by: 'default' };
    }
    if (t.cp && ownerMatch(t.cp, db.settings && db.settings.owners)) return { cat: 'Przelew własny', by: 'owner' };
    if (acc.scope === 'firma') return { cat: t.amount >= 0 ? 'Przychód firmy' : 'Firma: koszty', by: 'fallback' };
    return { cat: t.amount >= 0 ? 'Inne wpływy' : 'Inne wydatki', by: 'fallback' };
  }

  function applyCategory(t, db) {
    if (t.manual) return t;
    const r = categorize(t, db);
    const c = catOf(db, r.cat);
    t.cat = r.cat; t.by = r.by;
    t.scope = r.scope || (c && c.scope) || ((db.accounts || {})[t.acc] || {}).scope || 'prywatne';
    return t;
  }

  const catOf = (db, name) => (db.categories || DEFAULT_CATS).find(c => c.name === name);
  const kindOf = (db, name) => (catOf(db, name) || { kind: 'exp' }).kind;

  // ---------- czytelny opis i klucz reguły ----------
  function label(t) {
    let m = /P[ŁL]ATNO[ŚS][ĆC] KART[ĄA]\s+[\d.,]+\s+[A-Z]{3}\s+(.+)$/i.exec(t.title) ||
      /(?:PRZELEW|WYP[ŁL]ATA Z BANKOMATU) KART[ĄA]\s+[\d.,]+\s+[A-Z]{3}\s+(.+)$/i.exec(t.title);
    if (m) return m[1].trim();
    m = /^(?:Zakup|Zwrot|Wyp[łl]ata) BLIK\s+(.+?)(?:\s+ref:.*)?$/i.exec(t.title);
    if (m) return m[1].trim();
    if (/Zakupy mobilne moBILET/i.test(t.title)) return 'moBILET';
    if (t.cp) return t.cp.replace(/\s+(UL\.|ul\.|ELIXIR).*$/, '').trim();
    return t.title || '—';
  }
  function ruleKey(t) {
    const l = norm(label(t)).replace(/[^a-z0-9 .\-*]/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.cpAcc) return { type: 'acc', value: t.cpAcc, text: 'rachunek odbiorcy …' + t.cpAcc.slice(-6) };
    const words = l.split(' ').filter(w => !/^\d/.test(w)).slice(0, 2).join(' ');
    return { type: 'text', value: words || l, text: '„' + (words || l) + '”' };
  }

  // ---------- import do bazy ----------
  function emptyDb() {
    return {
      v: 1, accounts: {}, tx: {}, rules: [], ownIbans: [], categories: DEFAULT_CATS.map(c => ({ ...c })),
      settings: { owners: [], rates: { PLN: 1, EUR: 4.25, USD: 3.7, GBP: 4.95, CHF: 4.5 }, ratesAuto: true, ryczalt: 12 },
      importedFiles: {}, log: []
    };
  }

  function importParsed(db, p, fileName) {
    let added = 0, dup = 0;
    for (const a of p.accounts) if (!db.accounts[a.id]) db.accounts[a.id] = a;
    if (p.owner) {
      const o = p.owner.split(/\s+/).filter(w => /^[\p{L}-]+$/u.test(w) && w.length > 2).slice(0, 2).join(' ');
      if (o && !db.settings.owners.includes(o)) db.settings.owners.push(o);
    }
    if (p.rates && db.settings.ratesAuto) Object.assign(db.settings.rates, p.rates);
    const now = Date.now();
    for (const t of p.tx) {
      if (db.tx[t.id]) { dup++; continue; }
      t.upd = now; applyCategory(t, db); db.tx[t.id] = t; added++;
    }
    propagate(db);
    const acc = p.accounts.map(a => a.name).join(', ');
    db.log.unshift({ at: new Date().toISOString(), file: fileName || '', bank: p.bank, acc, added, dup });
    db.log = db.log.slice(0, 50);
    return { added, dup, bank: p.bank, acc };
  }

  // Transakcje bez rozpoznanej kategorii dziedziczą ją po innych przelewach na ten sam rachunek
  function propagate(db) {
    const votes = {};
    for (const t of Object.values(db.tx)) if (t.cpAcc && (t.manual || (t.by && t.by !== 'fallback' && t.by !== 'similar'))) {
      const v = votes[t.cpAcc] = votes[t.cpAcc] || {}; v[t.cat] = (v[t.cat] || 0) + 1;
    }
    let n = 0;
    for (const t of Object.values(db.tx)) if (!t.manual && t.by === 'fallback' && votes[t.cpAcc]) {
      const best = Object.entries(votes[t.cpAcc]).sort((a, b) => b[1] - a[1])[0][0];
      if (best !== t.cat) { t.cat = best; t.by = 'similar'; const c = catOf(db, best); if (c && c.scope) t.scope = c.scope; t.upd = Date.now(); n++; }
    }
    return n;
  }

  function recategorize(db) {
    let n = 0;
    for (const t of Object.values(db.tx)) if (!t.manual) { const b = t.cat + t.scope; applyCategory(t, db); if (b !== t.cat + t.scope) { t.upd = Date.now(); n++; } }
    return n + propagate(db);
  }

  // ---------- obliczenia ----------
  const pln = (db, t) => t.cur === 'PLN' ? t.amount : t.amount * (db.settings.rates[t.cur] || 0);
  const month = t => t.date.slice(0, 7);

  function summary(db, txs) {
    const s = { inc: 0, exp: 0, sav: 0, cats: {} };
    for (const t of txs) {
      const k = kindOf(db, t.cat), v = pln(db, t);
      if (k === 'tr') continue;
      if (k === 'inc') s.inc += v; else if (k === 'sav') s.sav -= v; else s.exp -= v;
      if (k === 'exp') s.cats[t.cat] = (s.cats[t.cat] || 0) - v;
    }
    s.left = s.inc - s.exp - s.sav;
    return s;
  }

  // ---------- scalanie (dwa urządzenia) ----------
  function merge(a, b) { // wynik: a uzupełnione o b; nowszy wpis wygrywa
    const out = JSON.parse(JSON.stringify(a));
    for (const id in b.tx) if (!out.tx[id] || (b.tx[id].upd || 0) > (out.tx[id].upd || 0)) out.tx[id] = b.tx[id];
    for (const id in b.accounts) if (!out.accounts[id] || (b.accounts[id].upd || 0) > (out.accounts[id].upd || 0)) out.accounts[id] = b.accounts[id];
    const rules = {}; for (const r of [...(b.rules || []), ...(out.rules || [])]) if (!rules[r.id] || (r.upd || 0) > (rules[r.id].upd || 0)) rules[r.id] = r;
    out.rules = Object.values(rules).sort((x, y) => (y.upd || 0) - (x.upd || 0));
    out.ownIbans = [...new Set([...(out.ownIbans || []), ...(b.ownIbans || [])])];
    for (const c of b.categories || []) if (!out.categories.find(x => x.name === c.name)) out.categories.push(c);
    out.importedFiles = { ...(b.importedFiles || {}), ...(out.importedFiles || {}) };
    if ((b.settings && b.settings.upd || 0) > (out.settings.upd || 0)) out.settings = b.settings;
    return out;
  }

  // ---------- szyfrowanie (AES-GCM, klucz z hasła przez PBKDF2) ----------
  const b64 = u8 => { let s = ''; for (const x of u8) s += String.fromCharCode(x); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function deriveKey(password, salt) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(obj, key, salt) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
    return JSON.stringify({ app: 'domowe-finanse', v: 1, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) });
  }
  async function decrypt(text, password, keyCache) {
    const e = JSON.parse(text); const salt = unb64(e.salt);
    const key = keyCache && keyCache.salt === e.salt ? keyCache.key : await deriveKey(password, salt);
    let plain;
    try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(e.iv) }, key, unb64(e.data)); }
    catch (err) { throw new Error('Nieprawidłowe hasło'); }
    return { db: JSON.parse(new TextDecoder().decode(plain)), key, salt };
  }

  const DF = { norm, normIban, amt, hash, parseCSV, decode, detect, parseFile, DEFAULT_CATS, categorize, applyCategory, catOf, kindOf,
    label, ruleKey, emptyDb, propagate, importParsed, recategorize, pln, month, summary, merge, deriveKey, encrypt, decrypt };
  if (typeof module !== 'undefined') module.exports = DF; else root.DF = DF;
})(typeof window !== 'undefined' ? window : globalThis);
