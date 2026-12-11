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
  // kind: exp – wydatek, inc – wpływ, sav – oszczędności (ręcznie), tr – pomijana w sumach
  const XFER = 'Przelew wewnętrzny', DRAW = 'Wypłata z firmy';
  const DEFAULT_CATS = [
    ['Jedzenie', 'exp'], ['Restauracje', 'exp'], ['Transport i auto', 'exp'], ['Mieszkanie i media', 'exp'],
    ['Kredyty', 'exp'], ['Karta kredytowa', 'exp'], ['Subskrypcje', 'exp'], ['Zakupy', 'exp'],
    ['Zdrowie i sport', 'exp'], ['Ubezpieczenia', 'exp'], ['Rozrywka', 'exp'], ['Podróże', 'exp'],
    ['Prezenty i okazje', 'exp'], ['Gotówka', 'exp'], ['Podatki i urzędy', 'exp'],
    ['Firma: ZUS i księgowość', 'exp', 'firma'], ['Firma: koszty', 'exp', 'firma'], ['Inne wydatki', 'exp'],
    ['Wynagrodzenie', 'inc'], ['Przychód firmy', 'inc', 'firma'], ['Zwroty', 'inc'], ['Inne wpływy', 'inc'],
    ['Rozliczenia wspólne', 'tr'], [XFER, 'tr']
  ].map(([name, kind, scope]) => ({ name, kind, scope: scope || '' }));
  const LOCKED = [XFER]; // kategoria techniczna – nie do edycji ani wyboru
  // Rodzaje (grupy) kategorii – drugi poziom drzewka: Wydatki/Wpływy → rodzaj → kategoria
  const KIND_NAMES = { exp: 'Wydatki', inc: 'Wpływy', sav: 'Oszczędności', tr: 'Pomijane w sumach' };
  const DEFAULT_GROUPS = [
    ['g-exp-dom', 'Dom i rachunki', 'exp', ['Mieszkanie i media', 'Kredyty', 'Ubezpieczenia', 'Podatki i urzędy', 'Karta kredytowa']],
    ['g-exp-cod', 'Codzienne', 'exp', ['Jedzenie', 'Zakupy', 'Zdrowie i sport', 'Gotówka']],
    ['g-exp-tra', 'Transport', 'exp', ['Transport i auto']],
    ['g-exp-prz', 'Przyjemności', 'exp', ['Restauracje', 'Rozrywka', 'Podróże', 'Prezenty i okazje', 'Subskrypcje']],
    ['g-exp-fir', 'Firma', 'exp', ['Firma: ZUS i księgowość', 'Firma: koszty']],
    ['g-inc-pra', 'Praca', 'inc', ['Wynagrodzenie', 'Przychód firmy']],
    ['g-exp-other', 'Pozostałe', 'exp', []], ['g-inc-other', 'Pozostałe', 'inc', []], ['g-sav-other', 'Pozostałe', 'sav', []], ['g-tr-other', 'Pozostałe', 'tr', []]
  ];
  const otherGroup = kind => 'g-' + kind + '-other';
  const groupList = (db, kind) => (db.groups || []).filter(g => !g.deleted && (!kind || g.kind === kind))
    .sort((a, b) => (a.id === otherGroup(a.kind)) - (b.id === otherGroup(b.kind)) || a.name.localeCompare(b.name, 'pl'));
  function groupOf(db, cat) {
    const c = typeof cat === 'string' ? catOf(db, cat) : cat; if (!c) return null;
    const g = (db.groups || []).find(x => x.id === c.group && !x.deleted && x.kind === c.kind);
    return g || (db.groups || []).find(x => x.id === otherGroup(c.kind));
  }
  function addGroup(db, name, kind) {
    name = String(name || '').trim(); if (!name) throw new Error('Podaj nazwę rodzaju.');
    if (groupList(db, kind).some(g => g.name.toLowerCase() === name.toLowerCase())) throw new Error('Taki rodzaj już istnieje.');
    const g = { id: 'g-' + Date.now().toString(36), name, kind, upd: Date.now() }; db.groups.push(g); return g;
  }
  function deleteGroup(db, id) {
    const g = db.groups.find(x => x.id === id); if (!g || id === otherGroup(g.kind)) throw new Error('Tego rodzaju nie można usunąć.');
    g.deleted = true; g.upd = Date.now();
    let n = 0; for (const c of db.categories) if (c.group === id) { c.group = otherGroup(g.kind); c.upd = Date.now(); n++; }
    return n;
  }
  const typeName = (db, k) => (((db && db.settings) || {}).typeNames || {})[k] || OWN_TYPES[k] || k;

  // [regex na znormalizowanym tekście, kategoria, znak kwoty: 1 = tylko wpływ, -1 = tylko wydatek]
  const R = (re, cat, sign) => ({ re: new RegExp(re), cat, sign: sign || 0 });
  const DEFAULT_RULES = [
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
  // Rozpoznanie przelewów między Twoimi kontami po opisie (gdy brak numeru rachunku w rejestrze)
  const RE_GOAL = /na cel\b|z celu\b|na cel-|wplata automatyczna na cel|wyplata z celu|wplata koncowek|wplata procent od wplywow/;
  const RE_REVOLUT = /revolut\*|\btopup\b|top-up|\bexchange\b|exchanged (to|from)|transfer to revolut|to pocket|from pocket/;
  const RE_SAVINGS = /erste zrownowazony|wplata do zlecenia|inwestycj|\bbm\b|biuro maklerskie|\bvfs\b|lokat|oszczednos/;
  const RE_OWN = /przelew wlasny|^wlasny\b|miedzy twoimi kontami|zamkniecie rachunku|przelew na rachunek bankowy|srodkow wlasnych/;

  const txText = t => norm([t.title, t.cp, t.type].filter(Boolean).join(' '));
  const resolve = (db, name) => { const a = db.catAlias || {}; let n = name, i = 0; while (a[n] && i++ < 20) n = a[n]; return n; };

  function ownerMatch(cp, owners) {
    const c = norm(cp);
    return (owners || []).some(o => { const toks = norm(o).split(' ').filter(w => w.length > 2); return toks.length >= 2 && toks.every(w => c.includes(w)); });
  }
  function partnerMatch(t, db) {
    const p = (db.settings || {}).partner || {};
    if (t.cpAcc && (p.ibans || []).includes(t.cpAcc)) return true;
    const toks = norm(p.name).split(' ').filter(w => w.length > 2);
    return toks.length >= 2 && !!t.cp && toks.every(w => norm(t.cp).includes(w));
  }

  // ---------- rejestr kont własnych ----------
  // type: personal – bieżące prywatne, business – firmowe, savings – oszczędnościowe, invest – inwestycyjne, goal – cele w banku
  const OWN_TYPES = { personal: 'bieżące prywatne', business: 'firmowe', savings: 'oszczędnościowe', invest: 'inwestycyjne', goal: 'cel w banku (neutralny)' };
  const ownList = db => Object.values(db.own || {}).filter(o => !o.deleted);
  const ownOfAcc = (db, accId) => ownList(db).find(o => o.accId === accId);
  const accType = (db, accId) => { const o = ownOfAcc(db, accId); return o ? o.type : 'personal'; };
  function ibanIndex(db) {
    const ix = {};
    for (const o of ownList(db)) for (const ib of o.ibans || []) ix[ib] = o;
    return ix;
  }
  function registerAccount(db, a) { // konto z wczytanego wyciągu trafia do rejestru
    const ix = ibanIndex(db);
    if (a.iban && ix[a.iban]) { const o = ix[a.iban]; if (!o.accId) { o.accId = a.id; o.upd = Date.now(); } a.scope = o.type === 'business' ? 'firma' : 'prywatne'; return o; }
    if (ownOfAcc(db, a.id)) return ownOfAcc(db, a.id);
    const o = { id: 'o-' + a.id, name: a.name, type: a.scope === 'firma' ? 'business' : 'personal', ibans: a.iban && a.iban !== 'nieznane' ? [a.iban] : [], accId: a.id, bank: a.bank, points: [], upd: Date.now() };
    db.own[o.id] = o; return o;
  }
  function revolutOwn(db) { return ownList(db).find(o => o.bank === 'Revolut' || /revolut/i.test(o.name)); }

  // Czy transakcja to przelew między Twoimi kontami? Zwraca {key, type, name, review}
  function detectXfer(t, db) {
    if (t.xferOff || t.deleted) return null;
    const text = txText(t), mine = ownOfAcc(db, t.acc);
    if (t.cpAcc) {
      const o = ibanIndex(db)[t.cpAcc];
      if (o && (!mine || o.id !== mine.id)) return { key: o.id, type: o.type, name: o.name };
      if ((db.notOwn || []).includes(t.cpAcc)) return null;
    }
    if (t.src === 'revolut' && /^(topup|exchange|transfer)$/i.test(t.type || '') && /topup|exchange|pocket|savings|vault/i.test((t.type || '') + ' ' + t.title))
      return { key: 'self', type: 'personal', name: 'Revolut (doładowanie / wymiana)' };
    if (RE_GOAL.test(text)) return { key: 'goal', type: 'goal', name: 'Cele w Erste' };
    if (t.src !== 'revolut' && RE_REVOLUT.test(text)) { const r = revolutOwn(db); return { key: r ? r.id : 'revolut', type: 'personal', name: r ? r.name : 'Revolut' }; }
    if (RE_SAVINGS.test(text)) return { key: t.cpAcc ? 'iban:' + t.cpAcc : 'sav:' + label(t), type: 'savings', name: label(t), review: true };
    if (RE_OWN.test(text)) return { key: t.cpAcc ? 'iban:' + t.cpAcc : 'own:' + label(t), type: 'unknown', name: label(t), review: true };
    if (t.cp && t.cpAcc && ownerMatch(t.cp, (db.settings || {}).owners) && !/wynagrodzenie|pensja/.test(text)) {
      const merchant = DEFAULT_RULES.some(r => r.sign !== 1 && r.re.test(text));
      if (!merchant) return { key: 'iban:' + t.cpAcc, type: 'unknown', name: label(t), review: true };
    }
    return null;
  }

  // ---------- uczenie na Twoich ręcznych decyzjach ----------
  const CITY = new Set('poznan warszawa krakow wroclaw gdansk gdynia sopot lodz szczecin lublin katowice bydgoszcz torun olsztyn rzeszow kielce opole bialystok zielona gora pl pol polska dublin london paris berlin amsterdam vilnius praha wien krakowie poznaniu warszawie sp zoo z o.o. o.o s.a sa ltd gmbh inc com www'.split(' '));
  function merchantKey(t) {
    const words = norm(label(t)).replace(/[*_/\\|,;:"'()]+/g, ' ').replace(/\.(com|pl|eu|net)\b/g, ' ').split(' ')
      .filter(w => w.length > 1 && !/\d/.test(w) && !CITY.has(w) && !/^(ul|al|nr|k|sklep|stacja|platnosc|karta|blik|zakup|payu|p24|sumup|zettle|sp|z)\.?$/.test(w));
    if (!words.length) return '';
    // płatności kartą / BLIK / Revolut: wystarczy pierwszy człon nazwy sklepu („netflix los gatos” = „netflix”)
    const shop = /KART[ĄA]|BLIK|moBILET/i.test(t.title || '') || t.src === 'revolut';
    const generic = /^(apteka|sklep|stacja|restauracja|bar|kawiarnia|piekarnia|hotel|phz|spo|jmp|fhu|phu|ppuh|firma|centrum|studio|salon|market|super)$/;
    if (shop && words[0].length >= 3 && !generic.test(words[0])) return words[0];
    return words.slice(0, 2).join(' ');
  }
  let learnCache = null;
  function buildLearn(db) {
    const by = { acc: {}, mer: {}, cp: {} };
    const add = (m, k, c) => { if (!k) return; const v = m[k] = m[k] || {}; v[c] = (v[c] || 0) + 1; };
    for (const t of Object.values(db.tx)) {
      if (t.deleted || !t.manual || t.by !== 'manual' || !t.cat || t.cat === XFER) continue;
      if (t.amount > 0 && kindOf(db, t.cat) === 'exp') continue; // zwrot za wydatek to decyzja jednorazowa – nie ucz się z niego
      const g = t.amount < 0 ? '-' : '+', cpk = norm(t.cp).split(' ').slice(0, 3).join(' ');
      if (t.cpAcc) add(by.acc, g + t.cpAcc, t.cat); const mk = merchantKey(t); if (mk) add(by.mer, g + mk, t.cat); if (cpk) add(by.cp, g + cpk, t.cat);
    }
    learnCache = by; return by;
  }
  function learned(t, db) {
    const L = learnCache || buildLearn(db);
    const pick = m => { if (!m) return null; const e = Object.entries(m).sort((a, b) => b[1] - a[1]); const tot = e.reduce((s, x) => s + x[1], 0); return e[0][1] / tot >= 0.6 ? { cat: e[0][0], n: e[0][1], conf: e[0][1] / tot } : null; };
    const g = t.amount < 0 ? '-' : '+';
    return (t.cpAcc && pick(L.acc[g + t.cpAcc])) || pick(L.mer[g + merchantKey(t)]) || (t.cp ? pick(L.cp[g + norm(t.cp).split(' ').slice(0, 3).join(' ')]) : null);
  }

  // Dodatkowe warunki reguły: słowo w opisie i zakres kwoty (wartość bezwzględna)
  function condOk(r, t, text) {
    const k = r.cond || {}, a = Math.abs(t.amount);
    if (k.text && !(text || txText(t)).includes(norm(k.text))) return false;
    if (k.min != null && k.min !== '' && a < +k.min) return false;
    if (k.max != null && k.max !== '' && a > +k.max) return false;
    return true;
  }
  function categorize(t, db) {
    const text = txText(t), acc = (db.accounts || {})[t.acc] || {}, C = n => resolve(db, n);
    // reguły z dodatkowymi warunkami są dokładniejsze – sprawdzane najpierw
    const rules = (db.rules || []).slice().sort((a, b) => !!(b.cond && (b.cond.text || b.cond.min || b.cond.max)) - !!(a.cond && (a.cond.text || a.cond.min || a.cond.max)));
    for (const r of rules) {
      if (r.deleted || (r.sign && Math.sign(t.amount) !== r.sign)) continue;
      if (((r.type === 'acc' && t.cpAcc && t.cpAcc === r.value) || (r.type === 'text' && r.value && text.includes(r.value)) || (r.type === 'mer' && r.value && merchantKey(t) === r.value)) && condOk(r, t, text))
        return { cat: C(r.cat), scope: r.scope || null, split: r.split ?? null, by: 'rule' };
    }
    if (partnerMatch(t, db)) return { cat: C('Rozliczenia wspólne'), by: 'partner' };
    const l = learned(t, db);
    if (l && catOf(db, C(l.cat))) return { cat: C(l.cat), by: 'learned', conf: l.conf };
    for (const r of DEFAULT_RULES) {
      if (r.sign === 1 && t.amount < 0) continue;
      if (r.sign === -1 && t.amount > 0) continue;
      if (r.re.test(text)) return { cat: C(r.cat), by: 'default' };
    }
    if (acc.scope === 'firma') return { cat: C(t.amount >= 0 ? 'Przychód firmy' : 'Firma: koszty'), by: 'fallback' };
    return { cat: C(t.amount >= 0 ? 'Inne wpływy' : 'Inne wydatki'), by: 'fallback' };
  }

  function applyCategory(t, db) {
    const x = detectXfer(t, db);
    t.xfer = x || undefined;
    if (x) { if (!t.manual || t.cat === XFER || !catOf(db, t.cat)) { t.cat = XFER; t.by = 'xfer'; } t.scope = accType(db, t.acc) === 'business' ? 'firma' : 'prywatne'; return t; }
    if (t.cat === XFER) { t.manual = false; t.ok = false; }
    if (t.manual || t.ok) return t;
    const r = categorize(t, db);
    const c = catOf(db, r.cat);
    t.cat = r.cat; t.by = r.by;
    if (r.split != null) t.split = r.split;
    t.scope = r.scope || (c && c.scope) || (accType(db, t.acc) === 'business' ? 'firma' : 'prywatne');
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
  // Klucz „podobnych”: rachunek odbiorcy, a gdy go brak – oczyszczona nazwa sklepu (karta, BLIK i przelew dają ten sam klucz)
  function ruleKey(t) {
    if (t.cpAcc) return { type: 'acc', value: t.cpAcc, text: 'odbiorca ' + label(t).slice(0, 40) + ' (rachunek …' + t.cpAcc.slice(-6) + ')' };
    const mk = merchantKey(t);
    if (mk) return { type: 'mer', value: mk, text: 'sklep „' + mk + '”' };
    const l = norm(label(t)).split(' ').slice(0, 2).join(' ');
    return { type: 'text', value: l, text: '„' + l + '”' };
  }
  const matchesKey = (t, rk) => rk.type === 'acc' ? t.cpAcc === rk.value : rk.type === 'mer' ? merchantKey(t) === rk.value : txText(t).includes(rk.value);

  // ---------- baza ----------
  function emptyDb() {
    return migrate({
      v: 4, accounts: {}, tx: {}, rules: [], own: {}, notOwn: [], categories: DEFAULT_CATS.map(c => ({ ...c })),
      settings: { owners: [], rates: { PLN: 1, EUR: 4.25, USD: 3.7, GBP: 4.95, CHF: 4.5 }, ratesAuto: true, ryczalt: 12 },
      importedFiles: {}, log: []
    });
  }
  function migrate(db) {
    const old = db.v || 1;
    db.catAlias = db.catAlias || {};
    db.settings.partner = db.settings.partner || { name: '', label: '', ibans: [], since: '', share: 50 };
    db.categories = db.categories || [];
    db.own = db.own || {}; db.notOwn = db.notOwn || [];
    db.groups = db.groups || [];
    for (const [id, name, kind] of DEFAULT_GROUPS) if (!db.groups.some(g => g.id === id)) db.groups.push({ id, name, kind, upd: 0 });
    if (old < 3) {
      for (const a of Object.values(db.accounts || {})) registerAccount(db, a);
      const legacy = { ...(db.ownAccounts || {}) }; for (const ib of db.ownIbans || []) legacy[ib] = legacy[ib] || { label: '', type: 'tr' };
      const ix = ibanIndex(db);
      for (const [ib, o] of Object.entries(legacy)) {
        if (o.deleted || ix[ib]) continue;
        const id = 'o-iban-' + ib.slice(-8);
        db.own[id] = { id, name: o.label || 'Rachunek …' + ib.slice(-4), type: o.type === 'sav' ? 'savings' : 'personal', ibans: [ib], points: [], upd: Date.now() };
      }
      // stare kategorie techniczne zastępuje rozpoznawanie przelewów
      for (const n of ['Oszczędności', 'Przelew własny']) if (db.categories.some(c => c.name === n) && !Object.values(db.tx).some(t => t.cat === n && t.manual && !(detectXfer(t, db)))) {
        db.categories = db.categories.filter(c => c.name !== n);
      }
      delete db.ownAccounts; delete db.ownIbans;
    }
    for (const c of DEFAULT_CATS) if (!db.catAlias[c.name] && !db.categories.some(x => x.name === c.name)) db.categories.push({ ...c });
    for (const c of db.categories) if (!c.group) { const d = DEFAULT_GROUPS.find(g => g[2] === c.kind && g[3].includes(c.name)); c.group = d ? d[0] : otherGroup(c.kind); }
    if (old < 4) for (const t of Object.values(db.tx)) if (t.by === 'rule' && !t.manual) t.ok = true; // dawniej „zastosuj do podobnych” = Twoja decyzja
    db.v = 4;
    if (old < 3) { for (const t of Object.values(db.tx)) if (t.cat === 'Oszczędności' || t.cat === 'Przelew własny') { if (!catOf(db, t.cat)) t.manual = false; } recategorize(db); }
    return db;
  }

  function importParsed(db, p, fileName) {
    let added = 0, dup = 0;
    for (const a of p.accounts) { if (!db.accounts[a.id]) db.accounts[a.id] = a; registerAccount(db, db.accounts[a.id]); }
    if (p.owner) {
      const o = p.owner.split(/\s+/).filter(w => /^[\p{L}-]+$/u.test(w) && w.length > 2).slice(0, 2).join(' ');
      if (o && !db.settings.owners.includes(o)) db.settings.owners.push(o);
    }
    if (p.rates && db.settings.ratesAuto) Object.assign(db.settings.rates, p.rates);
    const now = Date.now();
    buildLearn(db);
    for (const t of p.tx) {
      if (db.tx[t.id]) { dup++; continue; }
      t.upd = now; applyCategory(t, db); db.tx[t.id] = t; added++;
    }
    // nowe konto mogło zmienić ocenę starszych przelewów (np. wczytano wyciąg firmowy)
    for (const t of Object.values(db.tx)) if (!t.deleted) { const b = JSON.stringify(t.xfer || null); t.xfer = detectXfer(t, db) || undefined; if (b !== JSON.stringify(t.xfer || null)) { applyCategory(t, db); t.upd = now; } }
    propagate(db);
    const acc = p.accounts.map(a => a.name).join(', ');
    db.log.unshift({ at: new Date().toISOString(), file: fileName || '', bank: p.bank, acc, added, dup });
    db.log = db.log.slice(0, 50);
    return { added, dup, bank: p.bank, acc };
  }

  // Transakcje bez rozpoznanej kategorii dziedziczą ją po innych przelewach na ten sam rachunek
  function propagate(db) {
    const votes = {};
    for (const t of Object.values(db.tx)) if (!t.deleted && !t.xfer && t.cpAcc && (t.manual || (t.by && t.by !== 'fallback' && t.by !== 'similar'))) {
      const v = votes[t.cpAcc] = votes[t.cpAcc] || {}; v[t.cat] = (v[t.cat] || 0) + 1;
    }
    let n = 0;
    for (const t of Object.values(db.tx)) if (!t.manual && !t.xfer && t.by === 'fallback' && votes[t.cpAcc]) {
      const best = Object.entries(votes[t.cpAcc]).sort((a, b) => b[1] - a[1])[0][0];
      if (best !== t.cat) { t.cat = best; t.by = 'similar'; const c = catOf(db, best); if (c && c.scope) t.scope = c.scope; t.upd = Date.now(); n++; }
    }
    return n;
  }

  function recategorize(db) {
    const sig = t => t.cat + '|' + t.scope + '|' + t.split + '|' + JSON.stringify(t.xfer || null), before = {};
    for (const t of Object.values(db.tx)) before[t.id] = sig(t);
    buildLearn(db);
    for (const t of Object.values(db.tx)) if (!t.deleted) applyCategory(t, db);
    propagate(db);
    let n = 0;
    for (const t of Object.values(db.tx)) if (before[t.id] !== sig(t)) { t.upd = Date.now(); n++; }
    return n;
  }

  // ---------- kategorie: zmiana nazwy, usuwanie ----------
  function retarget(db, from, to) {
    const now = Date.now();
    for (const k in db.catAlias) if (db.catAlias[k] === from) db.catAlias[k] = to;
    db.catAlias[from] = to; delete db.catAlias[to];
    db.aliasUpd = now;
    let n = 0;
    for (const t of Object.values(db.tx)) if (t.cat === from) { t.cat = to; t.upd = now; n++; }
    for (const r of db.rules) if (r.cat === from) { r.cat = to; r.upd = now; }
    return n;
  }
  function renameCat(db, from, to) {
    to = String(to || '').trim();
    if (!to || to === from) return 0;
    if (LOCKED.includes(from)) throw new Error('Tej kategorii nie można zmieniać.');
    if (catOf(db, to)) throw new Error('Kategoria „' + to + '” już istnieje.');
    const c = catOf(db, from); if (!c) return 0;
    c.name = to; c.upd = Date.now();
    return retarget(db, from, to);
  }
  function deleteCat(db, name, target) {
    if (LOCKED.includes(name)) throw new Error('Tej kategorii nie można usunąć.');
    if (!catOf(db, target) || name === target) throw new Error('Wybierz inną kategorię docelową.');
    db.categories = db.categories.filter(c => c.name !== name);
    return retarget(db, name, target);
  }

  // ---------- ręczne wpisy (np. płaci partnerka, gotówka) ----------
  function addManual(db, o) {
    const partner = o.payer === 'partner';
    const id = partner ? 'manual-partner' : 'manual-cash';
    if (!db.accounts[id]) db.accounts[id] = { id, bank: 'Ręczne', name: partner ? 'Płaci: ' + ((db.settings.partner || {}).label || 'partnerka') : 'Gotówka / ręczne', cur: 'PLN', scope: 'prywatne' };
    const t = {
      id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), acc: id, date: o.date, book: o.date,
      title: o.title || '', cp: '', cpAcc: '', amount: -Math.abs(amt(o.amount)), cur: 'PLN', src: 'manual', manual: true, by: 'manual',
      cat: o.cat, scope: o.scope || 'prywatne', payer: partner ? 'partner' : 'me', split: o.split ?? (partner ? 0.5 : null), upd: Date.now()
    };
    db.tx[t.id] = t; return t;
  }

  // ---------- obliczenia ----------
  const pln = (db, t) => t.cur === 'PLN' ? t.amount : t.amount * (db.settings.rates[t.cur] || 0);
  const month = t => t.date.slice(0, 7);
  const factor = (t, mode) => t.deleted ? 0 : mode === 'share' ? (t.split != null ? t.split : (t.payer === 'partner' ? 0.5 : 1)) : (t.payer === 'partner' ? 0 : 1);

  // view: 'all' | 'prywatne' | 'firma' – przelewy wewnętrzne liczą się różnie w zależności od widoku
  function summary(db, txs, mode, view) {
    const s = { inc: 0, exp: 0, sav: 0, draw: 0, cats: {}, incCats: {} };
    view = view || 'all';
    for (const t of txs) {
      if (t.deleted) continue;
      const v = pln(db, t) * factor(t, mode || 'cash');
      if (!v) continue;
      if (t.xfer) {
        const own = accType(db, t.acc), other = t.xfer.type;
        if (own === 'savings' || own === 'invest' || own === 'goal') continue;       // liczone ze strony konta bieżącego
        if (other === 'savings' || other === 'invest') { if (view !== 'firma' || own === 'business') s.sav -= v; continue; }
        if (own === 'personal' && other === 'business' && (view === 'prywatne' || (view === 'all' && !((db.own || {})[t.xfer.key] || {}).accId))) { /* bez wyciągu firmowego w „Wszystko” to jedyny ślad przychodu */ s.inc += v; s.incCats[DRAW] = (s.incCats[DRAW] || 0) + v; continue; }
        if (own === 'business' && other === 'personal' && view === 'firma') { s.draw -= v; continue; }
        continue;                                                                   // pozostałe – neutralne
      }
      const k = kindOf(db, t.cat);
      if (k === 'tr') continue;
      if (k === 'inc') { s.inc += v; s.incCats[t.cat] = (s.incCats[t.cat] || 0) + v; }
      else if (k === 'sav') s.sav -= v;
      else { s.exp -= v; s.cats[t.cat] = (s.cats[t.cat] || 0) - v; }
    }
    s.left = s.inc - s.exp - s.sav;
    return s;
  }

  // Rozliczenie z partnerką: dodatnie saldo = partnerka oddaje Tobie
  function settlement(db, upTo) {
    const p = db.settings.partner || {}, since = p.since || '', settle = resolve(db, 'Rozliczenia wspólne');
    const r = { owedToMe: 0, iOwe: 0, paidIn: 0, paidOut: 0, sharedMine: 0, sharedHers: 0 };
    for (const t of Object.values(db.tx)) {
      if (t.deleted || t.xfer || (since && t.date < since) || (upTo && t.date > upTo)) continue;
      const v = pln(db, t);
      if (t.cat === settle) { if (v > 0) r.paidIn += v; else r.paidOut -= v; continue; }
      if (t.payer === 'partner') { r.iOwe += -v * (t.split ?? 0.5); r.sharedHers += -v; continue; }
      if (t.split != null && t.split < 1 && kindOf(db, t.cat) !== 'tr') { r.owedToMe += -v * (1 - t.split); r.sharedMine += -v; }
    }
    r.balance = r.owedToMe - r.iOwe - r.paidIn + r.paidOut;
    return r;
  }

  // Przelewy między Twoimi kontami – zgrupowane wg kierunku
  function flows(db, txs) {
    const g = {};
    for (const t of txs) {
      if (!t.xfer || t.deleted) continue;
      const from = (ownOfAcc(db, t.acc) || { name: (db.accounts[t.acc] || {}).name || '?' }).name;
      const out = t.amount < 0, key = (out ? from + '→' + t.xfer.name : t.xfer.name + '→' + from);
      const e = g[key] = g[key] || { from: out ? from : t.xfer.name, to: out ? t.xfer.name : from, type: t.xfer.type, own: accType(db, t.acc), sum: 0, n: 0 };
      e.sum += Math.abs(pln(db, t)); e.n++;
    }
    return Object.values(g).sort((a, b) => b.sum - a.sum);
  }

  // Do sprawdzenia: przelewy wyglądające na własne, ale na rachunek spoza rejestru
  function reviewList(db) {
    const g = {};
    for (const t of Object.values(db.tx)) {
      if (t.deleted || !t.xfer || !t.xfer.review) continue;
      const k = t.xfer.key, e = g[k] = g[k] || { key: k, iban: t.cpAcc || '', name: t.xfer.name, type: t.xfer.type, n: 0, sum: 0, last: '' };
      e.n++; e.sum += Math.abs(pln(db, t)); if (t.date > e.last) e.last = t.date;
    }
    return Object.values(g).sort((a, b) => b.n - a.n);
  }
  function assignOwn(db, iban, target) { // target: id istniejącego konta albo {name,type}
    let o = typeof target === 'string' ? db.own[target] : null;
    if (!o) { const id = 'o-' + Date.now().toString(36); o = db.own[id] = { id, name: target.name, type: target.type, ibans: [], points: [], upd: Date.now() }; }
    if (iban && !o.ibans.includes(iban)) o.ibans.push(iban);
    o.upd = Date.now(); db.notOwn = (db.notOwn || []).filter(x => x !== iban);
    return recategorize(db);
  }
  function rejectOwn(db, iban) { if (iban && !db.notOwn.includes(iban)) db.notOwn.push(iban); return recategorize(db); }

  // ---------- salda kont oszczędnościowych i inwestycyjnych ----------
  // Konto z wyciągiem: saldo z kolumny salda. Bez wyciągu: wpisane stany (points) + przelewy z kont bieżących.
  function ownFlows(db, o) {
    return Object.values(db.tx).filter(t => !t.deleted && t.xfer && t.xfer.key === o.id && !['savings', 'invest', 'goal'].includes(accType(db, t.acc)))
      .map(t => ({ date: t.date, d: -pln(db, t) })).sort((a, b) => a.date.localeCompare(b.date));
  }
  function balanceFn(db, o) {
    if (o.accId) {
      const txs = Object.values(db.tx).filter(t => t.acc === o.accId && !t.deleted && t.bal != null);
      if (txs.length) {
        const days = {};
        for (const t of txs) (days[t.date] = days[t.date] || []).push(t);
        const end = Object.keys(days).sort().map(d => {
          const arr = days[d], prev = new Set(arr.map(t => Math.round((t.bal - t.amount) * 100)));
          const last = arr.find(t => !prev.has(Math.round(t.bal * 100))) || arr[0];
          return { date: d, bal: last.bal };
        });
        const firstTx = txs.reduce((a, t) => (t.date < a.date ? t : a), txs[0]);
        const startBal = firstTx.bal - firstTx.amount;
        return d => { let b = null; for (const e of end) { if (e.date <= d) b = e.bal; else break; } return b == null ? (d < end[0].date ? startBal : null) : b; };
      }
    }
    const pts = (o.points || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    if (!pts.length) return null;
    const fl = ownFlows(db, o);
    const sumBetween = (a, b) => fl.filter(f => f.date > a && f.date <= b).reduce((s, f) => s + f.d, 0);
    return d => {
      let p = null; for (const x of pts) if (x.date <= d) p = x;
      if (p) return p.amount + sumBetween(p.date, d);
      return pts[0].amount - sumBetween(d, pts[0].date);
    };
  }
  function savingsOverview(db, from, to) {
    const list = ownList(db).filter(o => o.type === 'savings' || o.type === 'invest');
    const prevDay = d => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() - 1); return x.toISOString().slice(0, 10); };
    return list.map(o => {
      const f = balanceFn(db, o), fl = ownFlows(db, o).filter(x => x.date >= from && x.date <= to);
      const acc = o.accId ? Object.values(db.tx).filter(t => t.acc === o.accId && !t.deleted && t.date >= from && t.date <= to) : [];
      const inn = o.accId ? acc.filter(t => t.amount > 0).reduce((s, t) => s + pln(db, t), 0) : fl.filter(x => x.d > 0).reduce((s, x) => s + x.d, 0);
      const out = o.accId ? -acc.filter(t => t.amount < 0).reduce((s, t) => s + pln(db, t), 0) : -fl.filter(x => x.d < 0).reduce((s, x) => s + x.d, 0);
      const pts = (o.points || []).slice().sort((a, b) => a.date.localeCompare(b.date));
      let result = null;
      if (o.type === 'invest' && pts.length >= 2) { const a = pts[pts.length - 2], b = pts[pts.length - 1]; const flw = ownFlows(db, o).filter(x => x.date > a.date && x.date <= b.date).reduce((s, x) => s + x.d, 0); result = { from: a.date, to: b.date, value: b.amount - a.amount - flw }; }
      return { o, has: !!f, now: f ? f(to) : null, start: f ? f(prevDay(from)) : null, inn, out, fn: f, last: pts.length ? pts[pts.length - 1] : null, result };
    });
  }

  // ---------- scalanie (dwa urządzenia) ----------
  function merge(a, b) { // wynik: a uzupełnione o b; nowszy wpis wygrywa
    const out = migrate(JSON.parse(JSON.stringify(a))); b = migrate(JSON.parse(JSON.stringify(b)));
    for (const id in b.tx) if (!out.tx[id] || (b.tx[id].upd || 0) > (out.tx[id].upd || 0)) out.tx[id] = b.tx[id];
    for (const id in b.accounts) if (!out.accounts[id] || (b.accounts[id].upd || 0) > (out.accounts[id].upd || 0)) out.accounts[id] = b.accounts[id];
    const rules = {}; for (const r of [...(b.rules || []), ...(out.rules || [])]) if (!rules[r.id] || (r.upd || 0) > (rules[r.id].upd || 0)) rules[r.id] = r;
    out.rules = Object.values(rules).sort((x, y) => (y.upd || 0) - (x.upd || 0));
    for (const id in b.own) if (!out.own[id] || (b.own[id].upd || 0) > (out.own[id].upd || 0)) out.own[id] = b.own[id];
    out.notOwn = [...new Set([...(out.notOwn || []), ...(b.notOwn || [])])];
    const gs = {}; for (const g of [...(out.groups || []), ...(b.groups || [])]) if (!gs[g.id] || (g.upd || 0) > (gs[g.id].upd || 0)) gs[g.id] = g;
    out.groups = Object.values(gs);
    // mapa zmian nazw/usunięć zawsze w całości z nowszej strony – sumowanie przywracało usunięte wpisy
    if ((b.aliasUpd || 0) > (out.aliasUpd || 0)) { out.catAlias = { ...b.catAlias }; out.aliasUpd = b.aliasUpd; }
    for (const k in out.catAlias) if (out.catAlias[k] === k) delete out.catAlias[k];
    const cats = {}; for (const c of [...(b.categories || []), ...out.categories]) if (!cats[c.name] || (c.upd || 0) >= (cats[c.name].upd || 0)) cats[c.name] = c;
    out.categories = Object.values(cats).filter(c => !out.catAlias[c.name]);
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

  const DF = { norm, normIban, amt, hash, parseCSV, decode, detect, parseFile, DEFAULT_CATS, XFER, DRAW, LOCKED, OWN_TYPES, categorize, applyCategory, catOf, kindOf,
    label, ruleKey, matchesKey, merchantKey, emptyDb, migrate, propagate, importParsed, recategorize, pln, month, summary, merge, resolve, renameCat, deleteCat,
    addManual, settlement, flows, ownerMatch, ownList, ownOfAcc, accType, registerAccount, detectXfer, buildLearn, learned, reviewList, assignOwn, rejectOwn,
    balanceFn, savingsOverview, KIND_NAMES, groupList, groupOf, addGroup, deleteGroup, otherGroup, typeName, condOk, deriveKey, encrypt, decrypt };
  if (typeof module !== 'undefined') module.exports = DF; else root.DF = DF;
})(typeof window !== 'undefined' ? window : globalThis);
