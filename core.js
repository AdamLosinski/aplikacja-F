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
  // ZIP (np. kilka wyciągów naraz z banku): rozpakowanie bez bibliotek – katalog centralny + deflate z przeglądarki.
  // Limity chronią przed „bombą zip”: maks. 50 plików i 60 MB po rozpakowaniu.
  const isZip = buf => { const u = new Uint8Array(buf, 0, Math.min(4, buf.byteLength)); return u.length === 4 && u[0] === 0x50 && u[1] === 0x4b && u[2] === 3 && u[3] === 4; };
  async function unzip(buf, opt = {}) {
    const v = new DataView(buf), u8 = new Uint8Array(buf), maxN = opt.maxFiles || 50, maxB = opt.maxBytes || 60e6;
    let e = -1; for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Plik ZIP jest uszkodzony. Pobierz go jeszcze raz.');
    const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true), total = 0; const out = [];
    for (let k = 0; k < n; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Plik ZIP jest uszkodzony. Pobierz go jeszcze raz.');
      const flag = v.getUint16(p + 8, true), meth = v.getUint16(p + 10, true), csz = v.getUint32(p + 20, true), usz = v.getUint32(p + 24, true);
      const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      const raw = u8.subarray(p + 46, p + 46 + nl), name = (flag & 0x800) ? new TextDecoder().decode(raw) : Array.from(raw, c => String.fromCharCode(c)).join('');
      p += 46 + nl + xl + cl;
      const base = name.split('/').pop();
      if (!base || name.startsWith('__MACOSX/') || base.startsWith('.')) continue; // foldery i pliki systemowe
      if (flag & 1) throw new Error('ZIP jest zabezpieczony hasłem – rozpakuj go i wczytaj pliki CSV.');
      if (out.length >= maxN) throw new Error('ZIP ma za dużo plików (maks. ' + maxN + ').');
      if ((total += usz) > maxB) throw new Error('Pliki w ZIP są za duże. Rozpakuj go i wczytaj wyciągi pojedynczo.');
      const d = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), data = u8.slice(d, d + csz);
      let res;
      if (meth === 0) res = data.buffer;
      else if (meth === 8) res = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      else throw new Error('Nie umiem rozpakować pliku ' + base + '. Rozpakuj ZIP na komputerze i wczytaj sam plik CSV.');
      if (res.byteLength > usz + 16) throw new Error('Pliki w ZIP są za duże. Rozpakuj go i wczytaj wyciągi pojedynczo.');
      out.push({ name: base, buf: res });
    }
    if (!out.length) throw new Error('W tym pliku ZIP nic nie ma. Pobierz go jeszcze raz.');
    return out;
  }
  function decode(buf) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder('windows-1250').decode(buf); }
  }

  // ---------- rozpoznanie banku ----------
  const mbHead = rows => rows.findIndex(r => r.some(c => /^#?\s*Data (operacji|księgowania)/i.test((c || '').trim())) && r.some(c => /Kwota/i.test(c || '')));
  function detect(rows) {
    const h = (rows[0] || []).map(x => x.trim());
    if (mbHead(rows.slice(0, 80)) >= 0 && rows.slice(0, 80).some(r => r.some(c => /^#/.test((c || '').trim())))) return 'mbank';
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

  // mBank: CSV „Historia/Lista operacji” – nagłówek z metadanymi (#Klient, #Numer rachunku, #Waluta), potem tabela z kolumnami #Data…;#Kwota
  const ymdAny = s => { s = String(s || '').trim(); let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${m[1]}-${m[2]}-${m[3]}`; m = /^(\d{2})[.\-/](\d{2})[.\-/](\d{4})/.exec(s); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  function parseMbank(rows) {
    const clean = c => String(c || '').replace(/^#/, '').trim();
    const after = re => { for (let i = 0; i < rows.length - 1; i++) if (rows[i].some(c => re.test(clean(c)))) { const v = rows[i + 1].map(clean).filter(Boolean); if (v.length) return v; } return []; };
    const hi = mbHead(rows), H = rows[hi].map(c => norm(clean(c)));
    const col = (...names) => H.findIndex(h => names.some(n => h === n || h.startsWith(n)));
    const iB = col('data ksiegowania'), iD = col('data operacji'), iO = col('opis operacji'), iT = col('tytul'), iC = col('nadawca/odbiorca', 'nadawca', 'odbiorca'),
      iN = col('numer konta', 'rachunek nadawcy', 'rachunek odbiorcy'), iK = col('kwota'), iS = col('saldo po operacji', 'saldo'), iR = col('rachunek'), iCat = col('kategoria');
    const owner = (after(/^Klient$/i)[0] || '').trim();
    let iban = normIban((after(/^Numer rachunku$/i)[0] || '')) || normIban((after(/^dla rachunk/i)[0] || '').replace(/^.*?-/, '')) || '';
    const cur0 = (after(/^Waluta$/i)[0] || '').trim().toUpperCase();
    const accounts = {}, tx = [];
    // id z 4 ostatnich cyfr rachunku – ten sam rachunek w starym i nowym formacie eksportu trafia do jednego konta
    const accFor = (ib, label, cur) => { const l4 = ib ? ib.slice(-4) : ((String(label || '').match(/\d{4}(?=\D*$)/) || [])[0] || ''), kind = (String(label || '').match(/^[^\d.]+/) || [''])[0].replace(/[\s-]+$/, '').trim();
      const id = 'mbank-' + (l4 || norm(label || 'konto').replace(/\W+/g, '')) + '-' + cur;
      if (!accounts[id]) accounts[id] = { id, bank: 'mBank', name: 'mBank ' + (kind && kind !== '-' ? kind + ' ' : '') + (l4 ? '…' + l4 : cur), cur, owner, scope: 'prywatne' };
      if (ib && !accounts[id].iban) accounts[id].iban = ib;
      return accounts[id]; };
    for (const r of rows.slice(hi + 1)) {
      const date = ymdAny(r[iD >= 0 ? iD : iB]), book = ymdAny(r[iB >= 0 ? iB : iD]) || date;
      if (!date || iK < 0 || !String(r[iK] || '').trim()) continue;
      const rawK = String(r[iK]), cur = (/([A-Z]{3})\s*$/.exec(rawK.trim()) || [])[1] || cur0 || 'PLN';
      const amount = round2(amt(rawK.replace(/[A-Z]{3}\s*$/, '')));
      const rowAcc = iR >= 0 && iR !== iN ? String(r[iR] || '').trim() : '';
      const a = accFor(iban, rowAcc || (after(/^dla rachunk/i)[0] || ''), cur);
      const desc = String(r[iO] || '').replace(/\s+/g, ' ').trim(), title = iT >= 0 ? String(r[iT] || '').replace(/\s+/g, ' ').trim() : '';
      const cp = iC >= 0 ? String(r[iC] || '').replace(/\s+/g, ' ').trim() : '';
      const t = { id: 'm' + hash([a.id, r.join('|')].join('|')), acc: a.id, date, book, title: [desc, title].filter(Boolean).join(' · '), cp, cpAcc: iN >= 0 ? normIban(String(r[iN] || '').replace(/'/g, '')) : '',
        amount, cur, bal: iS >= 0 && String(r[iS] || '').trim() ? amt(String(r[iS]).replace(/[A-Z]{3}\s*$/, '')) : null, src: 'mbank' };
      if (iCat >= 0 && r[iCat]) t.bankCat = String(r[iCat]).trim();
      tx.push(t);
    }
    if (!tx.length) throw new Error('W tym pliku z mBanku nie ma żadnych operacji. Sprawdź wybrany okres i pobierz go jeszcze raz.');
    return { accounts: Object.values(accounts), tx, owner };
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

  // ---------- eksport ze Splitwise („Eksportuj jako arkusz”) ----------
  const SW_HEAD = /^(data|date)$/i;
  function isSplitwise(rows) {
    return rows.slice(0, 6).some(r => r.length >= 7 && SW_HEAD.test((r[0] || '').trim()) && /^(opis|description)$/i.test((r[1] || '').trim()) && /^(koszt|cost)$/i.test((r[3] || '').trim()));
  }
  const hashStr = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  // opt: { name: nazwa pliku, partner: [słowa z imienia partnerki], swap: true – zamień kolumny }
  function parseSplitwise(text, opt) {
    opt = opt || {};
    const rows = parseCSV(text), hi = rows.findIndex(r => r.length >= 7 && SW_HEAD.test((r[0] || '').trim()));
    if (hi < 0) throw new Error('To nie jest eksport ze Splitwise');
    const head = rows[hi].map(x => (x || '').trim()), people = head.slice(5);
    if (people.length < 2) throw new Error('W eksporcie ze Splitwise brakuje kolumn z osobami');
    const nm = s => norm(s || '');
    const m = /dla[_ ]+([^_.\s]+)/i.exec(opt.name || ''), hints = [...(m ? [m[1]] : []), ...(opt.partner || [])].map(nm).filter(w => w.length > 2);
    let fi = people.findIndex(p => hints.some(w => nm(p).includes(w)));
    if (fi < 0) fi = people.length - 1;
    let mi = fi === 0 ? 1 : 0;
    if (opt.swap && people.length === 2) [mi, fi] = [fi, mi];
    const num = v => { const x = parseFloat(String(v || '').replace(/\s/g, '').replace(',', '.')); return isFinite(x) ? x : 0; };
    const items = {}, seen = {}, balance = [];
    for (const r of rows.slice(hi + 1)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test((r[0] || '').trim())) continue;
      const date = r[0].trim(), desc = (r[1] || '').trim(), cat = (r[2] || '').trim(), cost = Math.round(num(r[3]) * 100) / 100, cur = (r[4] || 'PLN').trim().toUpperCase();
      const net = Math.round(num(r[5 + mi]) * 100) / 100;
      if (/^(całkowite saldo|total balance)$/i.test(desc)) { balance.push({ currency_code: cur, amount: String(net) }); continue; }
      const base = [date, desc, cost.toFixed(2), cur, net.toFixed(2)].join('|'); seen[base] = (seen[base] || 0) + 1;
      const id = 'csv-' + hashStr(base + '#' + seen[base]);
      items[id] = swCsvItem({ id, date, desc, cat, cost, cur, others: people.length > 2 }, net);
    }
    return { items, balance, me: people[mi], friend: people[fi], people };
  }
  // z salda pozycji (+ = druga osoba jest mi winna) odtwarza, kto zapłacił i jaka jest moja część
  function swCsvItem(b, net) {
    const cost = b.rawCost ?? b.cost, pay = /^(płatność|payment)$/i.test(b.cat) || /zapłacił|\bpaid\b|settle all balances/i.test(b.desc);
    const x = { id: b.id, date: b.date, desc: b.desc, cat: b.cat, cur: b.cur, cost, rawCost: cost, net, pay, del: !!b.del, myPaid: 0, myOwed: 0, herPaid: 0, herOwed: 0, others: !!b.others, upd: '', csv: true };
    const r2 = v => Math.round(v * 100) / 100;
    if (pay) { if (net < 0) x.herPaid = -net; else x.myPaid = net; x.cost = Math.abs(net); }
    else if (net > 0.004) { x.myPaid = cost; x.myOwed = r2(cost - net); x.herOwed = net; }
    else if (net < -0.004) { x.herPaid = cost; x.myOwed = -net; x.herOwed = r2(cost + net); }
    else x.zero = true;                                           // nikt nikomu nic nie winien – pomijam
    return x;
  }
  // gdy aplikacja źle odgadła, która kolumna to Ty
  function swCsvSwap(db) {
    const sw = db.sw || {}, s = db.settings.sw || {};
    for (const [id, x] of Object.entries(sw.items || {})) if (x.csv && x.net != null) sw.items[id] = swCsvItem(x, -x.net);
    sw.balance = (sw.balance || []).map(b => ({ ...b, amount: String(-(+b.amount)) }));
    db.settings.sw = { ...s, meName: s.friendName, friendName: s.meName, swap: !s.swap, upd: Date.now() }; db.settings.upd = Date.now();
  }
  // zastępuje dane ze Splitwise nowym eksportem (eksport to zawsze cała historia)
  function swImportCsv(db, parsed, name) {
    const prev = db.sw || {}, old = prev.items || {}, items = { ...parsed.items };
    for (const [id, x] of Object.entries(old)) if (!items[id] && x.csv) items[id] = { ...x, del: true };
    const first = Object.values(db.tx).filter(t => !t.deleted && !t.manual).map(t => t.date).sort()[0];
    const s = db.settings.sw || {};
    db.settings.sw = { ...s, mode: s.key ? s.mode : 'csv', meName: parsed.me, friendName: s.friendName && s.key ? s.friendName : parsed.friend, since: s.since || first || '', file: name || '', upd: Date.now() };
    db.settings.upd = Date.now();
    db.sw = { items, fetched: Date.now(), balance: parsed.balance, sent: prev.sent || [], err: '', src: 'csv' };
    const all = Object.values(parsed.items), range = all.map(x => x.date).sort();
    return { n: all.length, from: range[0], to: range[range.length - 1], removed: Object.keys(items).length - all.length };
  }
  // Kilka identycznych operacji jednego dnia (np. 7 zwrotów po 199,90 zł) to osobne wiersze wyciągu – bez tego import uznałby je za duplikaty.
  // Pierwsza zachowuje dotychczasowy identyfikator (nic się nie dubluje), kolejne dostają ~2, ~3…; ten sam plik daje zawsze te same identyfikatory.
  function uniqIds(tx) {
    const n = {};
    for (const t of tx || []) { const k = t.id; n[k] = (n[k] || 0) + 1; if (n[k] > 1) t.id = k + '~' + n[k]; }
    return tx;
  }
  function parseFile(text, name) {
    const rows = parseCSV(text);
    if (isSplitwise(rows)) { const e = new Error('splitwise'); e.splitwise = true; throw e; }
    const bank = detect(rows);
    const P = bank === 'erste' ? parseErste(rows) : bank === 'revolut' ? parseRevolut(rows) : bank === 'mbank' ? parseMbank(rows) : null;
    if (P) return { bank, ...P, tx: uniqIds(P.tx) };
    if (!rows.some(r => r.some(x => String(x).trim()))) throw new Error('Plik jest pusty. Pobierz wyciąg z banku jeszcze raz.');
    throw new Error('Nie rozpoznano formatu pliku. Czytam wyciągi CSV z Erste, mBanku i Revoluta.');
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
  // Uproszczone kategorie dla aplikacji „Budżet domowy” (bez firmy); stare nazwy z reguł wbudowanych przechodzą aliasem
  const LITE_CATS = [
    ['Jedzenie', 'exp', 'g-exp-cod'], ['Restauracje i kawiarnie', 'exp', 'g-exp-prz'], ['Zakupy', 'exp', 'g-exp-cod'], ['Mieszkanie i rachunki', 'exp', 'g-exp-dom'],
    ['Kredyty i raty', 'exp', 'g-exp-dom'], ['Transport', 'exp', 'g-exp-tra'], ['Zdrowie', 'exp', 'g-exp-cod'], ['Sport i hobby', 'exp', 'g-exp-prz'],
    ['Dzieci', 'exp', 'g-exp-cod'], ['Zwierzęta', 'exp', 'g-exp-cod'], ['Ubezpieczenia', 'exp', 'g-exp-dom'], ['Subskrypcje', 'exp', 'g-exp-prz'],
    ['Rozrywka', 'exp', 'g-exp-prz'], ['Podróże', 'exp', 'g-exp-prz'], ['Prezenty i okazje', 'exp', 'g-exp-prz'], ['Edukacja', 'exp', 'g-exp-roz'],
    ['Gotówka', 'exp', 'g-exp-cod'], ['Podatki i opłaty', 'exp', 'g-exp-dom'], ['Inne wydatki', 'exp', 'g-exp-other'],
    ['Wynagrodzenie', 'inc', 'g-inc-pra'], ['Zwroty', 'inc', 'g-inc-other'], ['Inne wpływy', 'inc', 'g-inc-other'], [XFER, 'tr', 'g-tr-other']
  ];
  const LITE_ALIAS = { 'Restauracje': 'Restauracje i kawiarnie', 'Transport i auto': 'Transport', 'Mieszkanie i media': 'Mieszkanie i rachunki', 'Kredyty': 'Kredyty i raty',
    'Karta kredytowa': 'Kredyty i raty', 'Zdrowie i sport': 'Zdrowie', 'Podatki i urzędy': 'Podatki i opłaty', 'Firma: ZUS i księgowość': 'Podatki i opłaty',
    'Firma: koszty': 'Inne wydatki', 'Przychód firmy': 'Inne wpływy', 'Rozliczenia wspólne': 'Inne wpływy' };
  const LITE_GROUPS = [['g-exp-dom', 'Dom i rachunki', 'exp'], ['g-exp-cod', 'Codzienne', 'exp'], ['g-exp-tra', 'Transport', 'exp'], ['g-exp-prz', 'Przyjemności', 'exp'],
    ['g-exp-roz', 'Rozwój', 'exp'], ['g-inc-pra', 'Praca', 'inc'], ['g-exp-other', 'Pozostałe', 'exp'], ['g-inc-other', 'Pozostałe', 'inc'], ['g-sav-other', 'Pozostałe', 'sav'], ['g-tr-other', 'Pozostałe', 'tr']];
  function liteCats(db) {
    const now = Date.now();
    db.catAlias = Object.assign({}, db.catAlias || {}, LITE_ALIAS);
    const keep = (db.categories || []).filter(c => !c.deleted && !LITE_ALIAS[c.name] && !LITE_CATS.some(x => x[0] === c.name) && !DEFAULT_CATS.some(x => x.name === c.name));
    db.categories = LITE_CATS.map(([name, kind, group]) => ({ name, kind, scope: '', group, upd: now })).concat(keep);
    db.groups = LITE_GROUPS.map(([id, name, kind]) => ({ id, name, kind, upd: now })).concat((db.groups || []).filter(g => !LITE_GROUPS.some(x => x[0] === g.id) && g.id !== 'g-exp-fir'));
    for (const t of Object.values(db.tx || {})) if (LITE_ALIAS[t.cat]) { t.cat = LITE_ALIAS[t.cat]; if (t.scope === 'firma') t.scope = 'prywatne'; t.upd = now; }
    for (const r of db.rules || []) if (LITE_ALIAS[r.cat]) { r.cat = LITE_ALIAS[r.cat]; r.scope = ''; r.upd = now; }
    db.settings.liteCats = 1; db.settings.upd = now;
    return db;
  }
  const otherGroup = kind => 'g-' + kind + '-other';
  const groupList = (db, kind) => (db.groups || []).filter(g => !g.deleted && (!kind || g.kind === kind))
    .sort((a, b) => (a.id === otherGroup(a.kind)) - (b.id === otherGroup(b.kind)) || a.name.localeCompare(b.name, 'pl'));
  function groupOf(db, cat) {
    const c = typeof cat === 'string' ? catOf(db, cat) : cat; if (!c) return null;
    const g = (db.groups || []).find(x => x.id === c.group && !x.deleted && x.kind === c.kind);
    return g || (db.groups || []).find(x => x.id === otherGroup(c.kind));
  }
  function addGroup(db, name, kind) {
    name = String(name || '').trim(); if (!name) throw new Error('Podaj nazwę grupy.');
    if (groupList(db, kind).some(g => g.name.toLowerCase() === name.toLowerCase())) throw new Error('Taka grupa już istnieje.');
    const g = { id: 'g-' + Date.now().toString(36), name, kind, upd: Date.now() }; db.groups.push(g); return g;
  }
  function deleteGroup(db, id) {
    const g = db.groups.find(x => x.id === id); if (!g || id === otherGroup(g.kind)) throw new Error('Tej grupy nie można usunąć.');
    g.deleted = true; g.upd = Date.now();
    let n = 0; for (const c of db.categories) if (c.group === id) { c.group = otherGroup(g.kind); c.upd = Date.now(); n++; }
    return n;
  }
  const typeName = (db, k) => (((db && db.settings) || {}).typeNames || {})[k] || OWN_TYPES[k] || k;

  // [regex na znormalizowanym tekście, kategoria, znak kwoty: 1 = tylko wpływ, -1 = tylko wydatek]
  const R = (re, cat, sign) => ({ re: new RegExp(re), cat, sign: sign || 0 });
  const NC_RE = {
    park: /parking|parkow|parkomat|apcoa|epark|e-park|strefa platnego|citypark|parkuj|easypark/,
    taxi: /\buber\b(?!\s*\*?\s*eats)|\bubr\*|\bbolt\b(?!\s*\.?\s*(food|eu\/o))|free ?now|itaxi|\btaxi|taksow/,
    fuel: /orlen|\bbp\b|bp-|shell|circle k|lotos|moya|\bamic\b|paliw|benzyn|\bmol\b|\bavia\b/,
    car: /jet wash|myjni|autoserwis|wycieraczk|wulkaniz|opon[ay]|mechanik|warsztat|przeglad|inter ?cars|motoryzac|stacja kontroli|car wash/,
    remont: /ikea|castorama|leroy|\bobi\b|mrowka|\bpsb\b|bricomarche|bricoman|hydraulik|elektryk|budowl|\bjula\b/,
    osob: /zalando|reserved|\bh ?& ?m\b|hm\.com|\bccc\b|\bzara\b|deichmann|sinsay|mohito|cropp|bershka|pull ?& ?bear|stradivarius|massimo dutti|tk ?maxx|answear|modivo|eobuwie|half price|\b4f\b|\bnike\b|adidas|decathlon|sportisimo|vistula|wolczanka|bizuteri|\bapart\b|kubota|douglas|sephora|notino|vinted/,
    dom: /rossmann|hebe|drogeri|pepco|\baction\b|dealz|\btedi\b|jysk|super-pharm|allegro|amazon|temu|aliexpress|alipay|empik|media ?markt|x-kom|rtv ?euro|euro ?rtv|chemi/
  };
  const DEFAULT_RULES = [
    R('wynagrodzenie|pensja', 'Wynagrodzenie', 1),
    R('zwrot z podatku|zwrot przelewu|zwrot blednego|refund', 'Zwroty', 1),
    R('infakt|\\bzus\\b|ksiegow', 'Firma: ZUS i księgowość', -1),
    R('splata (raty )?kredytu|rat[ay] kredyt|kredyt (hipotecz|mieszkan)|rat[ay] (kapital|pozyczk|hipote)|splata pozyczk|wczesn czesc spl|czesc mobile|pakiet ubezp|ubezp.*hipote|alior bank|\\bblp\\d', 'Kredyty', -1),
    R('splata (zadluzenia )?karty|centrum kart', 'Karta kredytowa', -1),
    R('netflix|spotify|xbox|disney|hbo|^max\\b|youtube|anthropic|openai|chatgpt|apple\\.com|icloud|google \\*|microsoft', 'Subskrypcje', -1),
    R('uber \\*eats|bolt ?\\.?food|bolt\\.eu\\/o|pyszne|wolt|glovo|restaurac|sushi|mcdonald|kebap|kebab|doner|burger|pizz|pastrami|\\bbar\\b|bistro|dziki bill|maremma|old man|delikatnie|kfc|starbucks|cafe|kawiarn', 'Restauracje', -1),
    // nowy podział (grudzień 2026) – działa tylko, gdy taka kategoria istnieje; inaczej reguła jest pomijana
    R(NC_RE.park.source, 'Parking', -1), R(NC_RE.taxi.source, 'Taksówki', -1), R(NC_RE.fuel.source, 'Paliwo', -1), R(NC_RE.car.source, 'Utrzymanie samochodu', -1),
    R(NC_RE.remont.source, 'Utrzymanie i remonty', -1), R(NC_RE.osob.source, 'Zakupy osobiste', -1), R(NC_RE.dom.source, 'Zakupy do domu', -1),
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
  const RE_CARDPAY = /splata naleznosci|splata karty kredytowej|splata karty\b/; // wpływ na rachunku karty kredytowej = przelew z Twojego konta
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
  // wpis dodany ręcznie jako firmowy (np. wpływ, którego nie ma jeszcze na wyciągu): liczę go jak operację na koncie firmowym
  const recznyFirm = t => t.src === 'manual' && t.scope === 'firma' && !t.sw && !t.swCorr && t.payer !== 'partner' && /^manual-(cash|firma)$/.test(t.acc || '');
  const txAcc = (db, t) => recznyFirm(t) ? 'business' : accType(db, t.acc);
  // ręczny wpis firmowy, który pojawił się już na wyciągu z konta firmowego (ta sama kwota, od 3 dni przed do 14 dni po): nie liczę go drugi raz
  const ZAST = new WeakMap();
  function zastapione(db) {
    const all = Object.values(db.tx || {}), r = all.filter(t => !t.deleted && recznyFirm(t));
    if (!r.length) return new Set();
    const bank = all.filter(t => !t.deleted && t.src !== 'manual' && !t.xfer && accType(db, t.acc) === 'business');
    const sig = all.length + '|' + bank.length + '|' + r.map(t => t.id + ':' + t.amount + ':' + t.date).join(',');
    const c = ZAST.get(db); if (c && c.sig === sig) return c.set;
    const set = new Set(), used = new Set(), dzien = d => Date.parse(d) / 864e5;
    for (const t of r.sort((a, b) => a.date.localeCompare(b.date))) {
      const m = bank.filter(b => !used.has(b.id) && Math.abs(b.amount - t.amount) < 0.01 && dzien(b.date) - dzien(t.date) >= -3 && dzien(b.date) - dzien(t.date) <= 14)
        .sort((a, b) => Math.abs(dzien(a.date) - dzien(t.date)) - Math.abs(dzien(b.date) - dzien(t.date)))[0];
      if (m) { used.add(m.id); set.add(t.id); }
    }
    ZAST.set(db, { sig, set }); return set;
  }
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
    if (a.person) o.person = a.person;
    db.own[o.id] = o; return o;
  }
  function revolutOwn(db) { return ownList(db).find(o => o.bank === 'Revolut' || /revolut/i.test(o.name)); }

  // Czy transakcja to przelew między Twoimi kontami? Zwraca {key, type, name, review}
  // kredyt z zakładki Kredyt, do którego należy transakcja (po kluczu płatności; dla rachunku kredytu także wpływ z niego)
  function loanOfTx(db, t) {
    const L = Object.values(db.loans || {}).filter(l => !l.deleted); if (!L.length) return null;
    const k = fixedKey(t), b = k.slice(0, -1);
    for (const l of L) for (const key of [l.key, ...(l.extraKeys || [])]) if (key && (key === k || (key.startsWith('acc:') && key.slice(0, -1) === b))) return l;
    return null;
  }
  // stałe odbiorcy przelewów wychodzących z całej historii (także przelewy na rachunki na Twoje nazwisko) – do wyboru spłat kredytu, również spłaconego
  function loanCandidates(db) {
    const g = {};
    for (const t of Object.values(db.tx)) { if (t.deleted || t.amount >= 0) continue; const k = fixedKey(t); const x = g[k] = g[k] || { key: k, n: 0, sum: 0, last: '', first: '9', names: {}, amts: {} }; x.n++; x.sum -= t.amount; if (t.date > x.last) x.last = t.date; const nm = (t.cp || t.title || '').trim(); if (nm) x.names[nm] = (x.names[nm] || 0) + 1; if (t.date < x.first) x.first = t.date; const a = Math.round(-t.amount * 100) / 100; x.amts[a] = (x.amts[a] || 0) + 1; }
    return Object.values(g).filter(x => x.n >= 3 && x.sum >= 3000).map(x => ({ key: x.key, name: (Object.entries(x.names).sort((a, b) => b[1] - a[1])[0] || [x.key.startsWith('acc:') ? 'Rachunek …' + x.key.slice(-7, -1) : x.key.slice(4, -1)])[0] + (x.key.startsWith('acc:') ? ' (…' + x.key.slice(-5, -1) + ')' : ''), n: x.n, sum: x.sum, first: x.first, last: x.last, amount: +Object.entries(x.amts).sort((a, b) => b[1] - a[1])[0][0] })).sort((a, b) => b.sum - a.sum).slice(0, 40);
  }
  // Kredyt na zakup (purpose 'purchase'): zakup liczony jako wydatek, więc spłaty kapitału są neutralne; wydatkiem jest tylko
  // nadwyżka wpłat ponad pożyczoną kwotę (odsetki i opłaty). Wpłaty po kolei: najpierw spłacają kapitał, reszta to koszt.
  const LC = new WeakMap();
  function loanCaps(db) {
    let m = LC.get(db); if (m) return m; m = {};
    for (const l of Object.values(db.loans || {})) {
      if (l.deleted || l.purpose !== 'purchase' || !(+l.amount > 0)) continue;
      const pays = Object.values(db.tx).filter(t => !t.deleted && t.amount < 0 && loanOfTx(db, t) === l).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.id < b.id ? -1 : 1));
      let cum = 0; const P = +l.amount;
      for (const t of pays) { const v = -t.amount, cap = Math.max(0, Math.min(v, P - cum)); cum += v; m[t.id] = { loan: l, lc: Math.round((v - cap) / v * 1e6) / 1e6 }; }
    }
    LC.set(db, m); return m;
  }
  const loanCapsReset = db => { LC.delete(db); NP.delete(db); };
  // Nadpłaty kredytu: zmniejszają dług, więc nie są wydatkiem (liczone osobno). Zwraca { id transakcji: jaka część kwoty to nadpłata, 0–1 }.
  // Kolejno: Twoje oznaczenie (t.nadp), tytuł przelewu, a potem porównanie z ratą – tą z ustawień kredytu albo powtarzającą się w sąsiednich miesiącach.
  const NP = new WeakMap(), RE_NADP = /nadp[łl]at|przedterminow|wcze[śs]niejsz\w*\s+sp[łl]at/i, RE_RATA = /\brat[aęy]\b/i;
  function overpays(db) {
    let m = NP.get(db); if (m) return m; m = {}; const wK = {}, all = Object.values(db.tx).filter(t => !t.deleted && t.amount < 0);
    const ost = all.reduce((a, t) => t.src !== 'manual' && t.date > a ? t.date : a, '').slice(0, 7), kred = resolve(db, 'Kredyty'), txt = t => (t.title || '') + ' ' + (t.cp || '');
    const zTytulu = t => t.nadp != null ? (t.nadp ? 1 : 0) : RE_NADP.test(t.title || '') && !RE_RATA.test(t.title || '') ? 1 : null;
    for (const t of all) {
      const l = loanOfTx(db, t); if (l) { (wK[l.id] = wK[l.id] || { l, ts: [] }).ts.push(t); continue; }
      const z = t.xfer ? null : zTytulu(t); if (z && t.cat === kred && (t.nadp || /kredyt|hipote|po[żz]ycz/i.test(txt(t)))) m[t.id] = z; // kredyt jeszcze nie ustawiony w aplikacji
    }
    const near = (a, b) => Math.abs(a - b) <= Math.max(5, Math.max(a, b) * 0.05);
    for (const { l, ts } of Object.values(wK)) {
      const byM = {}; for (const t of ts) (byM[t.date.slice(0, 7)] = byM[t.date.slice(0, 7)] || []).push(t);
      const wolne = x => (byM[x] || []).filter(t => zTytulu(t) == null).sort((a, b) => a.date.localeCompare(b.date) || (a.id < b.id ? -1 : 1)), v = t => -pln(db, t); let prev = 0;
      for (const mm of Object.keys(byM).sort()) {
        for (const t of byM[mm]) { const z = zTytulu(t); if (z) m[t.id] = z; }
        const w = wolne(mm); if (!w.length) continue;
        // rata w tym czasie: kwota powtarzająca się w największej liczbie sąsiednich miesięcy (3 przed i 3 po)
        const okno = [-3, -2, -1, 0, 1, 2, 3].map(k => wolne(addM(mm, k)).map(v)).filter(a => a.length); let best = null;
        for (const x of okno.flat()) { const h = okno.filter(a => a.some(y => near(x, y))).length; if (!best || h > best.h || (h === best.h && x < best.x)) best = { x, h }; }
        const refs = [best && best.h >= 2 ? best.x : 0, prev, +l.inst || 0].filter(x => x > 0); if (!refs.length) continue;
        let rata = null;
        for (const r of refs) { const c = w.filter(t => near(v(t), r) || Math.abs(v(t) - r) <= r * 0.15).sort((a, b) => Math.abs(v(a) - r) - Math.abs(v(b) - r))[0]; if (c) { rata = c; break; } }
        if (rata) { prev = v(rata); for (const t of w) if (t !== rata) m[t.id] = 1; continue; }
        if (byM[mm].some(t => t.nadp === false)) { for (const t of w) m[t.id] = 1; continue; }
        // raty jeszcze nie było: w ostatnim miesiącu z wyciągów dopiero przyjdzie; w zamkniętym mieści się w większej wpłacie
        if (mm === ost) { for (const t of w) m[t.id] = 1; continue; }
        const big = w.reduce((a, t) => v(t) > v(a) ? t : a, w[0]), r = refs[0];
        if (v(big) > r) for (const t of w) m[t.id] = t === big ? Math.round((v(t) - r) / v(t) * 1e6) / 1e6 : 1;
      }
    }
    NP.set(db, m); return m;
  }
  // jaka część transakcji jest nadpłatą poza wydatkami; przy kredycie na zakup spłata kapitału i tak jest neutralna
  const overpay = (db, t) => { const x = t.amount < 0 && !t.xfer && !t.deleted ? overpays(db)[t.id] || 0 : 0; return x && (loanOfTx(db, t) || {}).purpose === 'purchase' ? 0 : x; };
  function detectXfer(t, db) {
    if (t.xferOff || t.deleted) return null;
    const ln = loanOfTx(db, t);
    if (ln && t.amount < 0 && ln.purpose === 'purchase') { const c = loanCaps(db)[t.id]; if (c && c.lc === 0) return { key: 'loan:' + ln.id, type: 'loan', name: (ln.name || 'Kredyt') + ' – spłata kapitału' }; } // spłata kredytu to wydatek, a wypłata kredytu nie jest przychodem – nawet gdy rachunek kredytu jest na Twoje nazwisko
    if (ln) return t.amount > 0 ? { key: 'loan:' + ln.id, type: 'loan', name: (ln.name || 'Kredyt') + ' – wypłata kredytu' } : null;
    const text = txText(t), mine = ownOfAcc(db, t.acc);
    if (t.cpAcc) {
      const o = ibanIndex(db)[t.cpAcc];
      if (o && (!mine || o.id !== mine.id) && (o.person || 'me') === personOf(db, t)) return { key: o.id, type: o.type, name: o.name };
      if ((db.notOwn || []).includes(t.cpAcc)) return null;
    }
    if (t.src === 'revolut' && /^(topup|exchange|transfer)$/i.test(t.type || '') && /topup|exchange|pocket|savings|vault/i.test((t.type || '') + ' ' + t.title))
      return { key: 'self', type: 'personal', name: 'Revolut (doładowanie / wymiana)' };
    if (RE_GOAL.test(text)) return { key: 'goal', type: 'goal', name: 'Cele w Erste' };
    if (t.src !== 'revolut' && RE_REVOLUT.test(text)) { const r = revolutOwn(db); return { key: r ? r.id : 'revolut', type: 'personal', name: r ? r.name : 'Revolut' }; }
    if (RE_SAVINGS.test(text)) return { key: t.cpAcc ? 'iban:' + t.cpAcc : 'sav:' + label(t), type: 'savings', name: label(t), review: true };
    if (t.amount > 0 && RE_CARDPAY.test(text)) return { key: 'cardpay', type: 'personal', name: 'Spłata karty z Twojego konta' };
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
    const shop = /KART[ĄA]|BLIK|moBILET/i.test(t.title || '') || t.src === 'revolut' || (t.src === 'mbank' && /KARTY/i.test(t.title || ''));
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
      if (r.re.test(text) && catOf(db, C(r.cat))) return { cat: C(r.cat), by: 'default' };
    }
    if (acc.scope === 'firma') return { cat: C(t.amount >= 0 ? 'Przychód firmy' : 'Firma: koszty'), by: 'fallback' };
    return { cat: C(t.amount >= 0 ? 'Inne wpływy' : 'Inne wydatki'), by: 'fallback' };
  }

  function applyCategory(t, db) {
    { const c = t.amount < 0 ? loanCaps(db)[t.id] : null; if (c && c.lc > 0 && c.lc < 1) t.lc = c.lc; else if (t.lc != null) delete t.lc; }
    const x = detectXfer(t, db);
    t.xfer = x || undefined;
    if (x) { if (!t.manual || t.cat === XFER || !catOf(db, t.cat)) { t.cat = XFER; t.by = 'xfer'; } t.scope = accType(db, t.acc) === 'business' ? 'firma' : 'prywatne'; return t; }
    if (t.cat === XFER) { t.manual = false; t.ok = false; }
    if (t.manual || t.ok) return t;
    const r = categorize(t, db);
    // wydatki w obcej walucie → wybrana kategoria (np. Podróże); bez subskrypcji i kosztów firmowych
    const fx = (db.settings || {}).fxCat;
    if (fx && t.amount < 0 && isForeign(t) && catOf(db, fx) && kindOf(db, r.cat) === 'exp' && r.cat !== resolve(db, 'Subskrypcje') && !((catOf(db, r.cat) || {}).scope === 'firma') && accType(db, t.acc) !== 'business') { r.cat = fx; r.by = 'fx'; }
    if (t.amount < 0 && catOf(db, resolve(db, 'Kredyty')) && loanOfTx(db, t)) { r.cat = resolve(db, 'Kredyty'); r.by = 'loan'; }
    const c = catOf(db, r.cat);
    t.cat = r.cat; t.by = r.by;
    if (r.split != null) t.split = r.split;
    t.scope = r.scope || (c && c.scope) || (accType(db, t.acc) === 'business' ? 'firma' : 'prywatne');
    return t;
  }

  const isForeign = t => (t.cur && t.cur !== 'PLN') || (() => { const m = /KART[ĄA]\s+[\d.,]+\s+([A-Z]{3})\b/i.exec(t.title || ''); return !!m && m[1].toUpperCase() !== 'PLN'; })();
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
    if (t.src === 'mbank') { const s = mbShop(t.title); if (s) return s; }
    return t.title || (t.src === 'manual' && t.cat) || '—';
  }
  // mBank: „ZAKUP PRZY UŻYCIU KARTY · BIEDRONKA … DATA TRANSAKCJI: …” albo „BIEDRONKA  ZAKUP PRZY UŻYCIU KARTY W KRAJU …” → sama nazwa sklepu
  function mbShop(title) {
    return String(title || '').replace(/ZAKUP PRZY U[ŻZ]YCIU KARTY(?:\s+(?:W KRAJU|ZA GRANIC[ĄA]))?/i, ' ').replace(/BLIK ZAKUP E-COMMERCE/i, ' ')
      .replace(/transakcja nierozliczona/i, ' ').replace(/DATA TRANSAKCJI:.*$/i, ' ').replace(/\s+/g, ' ').replace(/^[\s·]+|[\s·]+$/g, '');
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
    for (const c of DEFAULT_CATS) if (!db.catAlias[c.name] && !db.categories.some(x => x.name === c.name) && !(db.settings.cats2026 && !LOCKED.includes(c.name) && c.kind !== 'tr' && C26_DEFAULTS.some(d => d[0] === c.name))) db.categories.push({ ...c });
    for (const c of db.categories) if (!c.group) { const d = DEFAULT_GROUPS.find(g => g[2] === c.kind && g[3].includes(c.name)); c.group = d ? d[0] : otherGroup(c.kind); }
    if (old < 4) for (const t of Object.values(db.tx)) if (t.by === 'rule' && !t.manual) t.ok = true; // dawniej „zastosuj do podobnych” = Twoja decyzja
    db.fixed = db.fixed || {}; db.budgets = db.budgets || {}; db.meters = db.meters || {}; db.loans = db.loans || {};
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
    loanCapsReset(db); // nowe wpłaty na kredyt zmieniają podział kapitał/koszt
    for (const t of Object.values(db.tx)) if (!t.deleted) { const b = JSON.stringify(t.xfer || null); t.xfer = detectXfer(t, db) || undefined; if (b !== JSON.stringify(t.xfer || null)) { applyCategory(t, db); t.upd = now; } }
    for (const id in loanCaps(db)) { const t = db.tx[id]; if (!t) continue; const b = t.lc + t.cat; applyCategory(t, db); if (b !== t.lc + t.cat) t.upd = now; }
    propagate(db); pairXfers(db);
    const acc = p.accounts.map(a => a.name).join(', ');
    db.log.unshift({ at: new Date().toISOString(), file: fileName || '', bank: p.bank, acc, added, dup });
    db.log = db.log.slice(0, 50);
    return { added, dup, bank: p.bank, acc };
  }

  // Transakcje bez rozpoznanej kategorii dziedziczą ją po innych przelewach na ten sam rachunek
  // Para przelewu między Twoimi importowanymi kontami: wypływ rozpoznany po numerze rachunku po jednej stronie,
  // a po drugiej wpływ bez numeru (np. spłata karty kredytowej) – ta sama kwota, do 4 dni różnicy. Bez pary wpływ liczył się jak przychód.
  function pairXfers(db) {
    const own = ownList(db).filter(o => o.accId); if (own.length < 2) return 0;
    const byAcc = {}; for (const o of own) byAcc[o.accId] = o;
    const live = Object.values(db.tx).filter(t => !t.deleted), idx = {}, day = d => Date.parse(d) / 864e5;
    for (const u of live) if (u.xfer && u.xfer.key && byAcc[u.acc] && !u.xfer.pair) { const k = u.xfer.key + '|' + Math.round(-u.amount * 100); (idx[k] = idx[k] || []).push(u); }
    let n = 0;
    for (const t of live.sort((a, b) => a.date < b.date ? -1 : 1)) {
      if (t.xferOff || !byAcc[t.acc] || (t.xfer && t.xfer.key !== 'cardpay')) continue;
      const c = idx[byAcc[t.acc].id + '|' + Math.round(t.amount * 100)]; if (!c) continue;
      const i = c.findIndex(u => u.acc !== t.acc && Math.abs(day(u.date) - day(t.date)) <= 4); if (i < 0) continue;
      const u = c.splice(i, 1)[0], src = byAcc[u.acc];
      t.xfer = { key: src.id, type: src.type, name: src.name, pair: u.id };
      if (!t.manual || !catOf(db, t.cat)) { t.cat = XFER; t.by = 'xfer'; }
      t.scope = accType(db, t.acc) === 'business' ? 'firma' : 'prywatne';
      n++;
    }
    return n;
  }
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
    loanCapsReset(db);
    const sig = t => t.cat + '|' + t.scope + '|' + t.split + '|' + t.lc + '|' + JSON.stringify(t.xfer || null), before = {};
    for (const t of Object.values(db.tx)) before[t.id] = sig(t);
    buildLearn(db);
    for (const t of Object.values(db.tx)) if (!t.deleted) applyCategory(t, db);
    propagate(db); pairXfers(db);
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
    const B = db.budgets || {}, bf = B[from];
    if (bf && !bf.deleted && bf.amt) { const bt = B[to]; B[to] = { amt: (bt && !bt.deleted ? bt.amt || 0 : 0) + bf.amt, upd: now }; B[from] = { amt: 0, deleted: true, upd: now }; }
    for (const f of Object.values(db.fixed || {})) if (f.cat === from) { f.cat = to; f.upd = now; }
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

  const C26_MOVES = [['Czynsz mieszkaniowy', 'Czynsz i media'], ['Media', 'Czynsz i media'], ['Internet', 'Czynsz i media'], ['Utrzymanie domu', 'Utrzymanie i remonty'],
    ['Jedzenie i zakupy', 'Zakupy spożywcze'], ['Odzież', 'Zakupy osobiste'], ['Zdrowie', 'Zdrowie i sport'], ['Sport', 'Zdrowie i sport'], ['Pies', 'Zwierzęta'],
    ['Transport', 'Komunikacja i inne przejazdy'], ['Firma księgowość', 'Firma: księgowość'], ['Firma podatek PIT', 'Firma: PIT'], ['Firma podatek VAT', 'Firma: VAT']];
  // domyślne nazwy, które po nowym podziale mają swoje odpowiedniki (dokładane przy starcie / z reguł domyślnych i Splitwise)
  const C26_DEFAULTS = [['Jedzenie', 'Zakupy spożywcze']];
  // Naprawa po nowym podziale: stare kategorie wróciły (synchronizacja z urządzeniem sprzed zmiany albo domyślne kategorie dokładane przy starcie).
  // Przenosi ich transakcje i reguły jak migracja i oznacza zmiany czasem, żeby wygrały przy kolejnym scaleniu. Zwraca { 'stara': liczba } albo null.
  function catsRepair(db) {
    if (!db || !db.settings || !db.settings.cats2026) return null;
    const now = Date.now(), has = n => !!catOf(db, n), out = {}, live = Object.values(db.tx || {}).filter(t => !t.deleted);
    db.catAlias = db.catAlias || {}; const at = db.aliasAt = db.aliasAt || {};
    const targets = new Set([...C26_MOVES, ...C26_DEFAULTS].map(x => x[1]));
    // nowe nazwy nie mogą przekierowywać gdzie indziej (pętle w mapie zmian nazw)
    for (const n of targets) if (db.catAlias[n] && has(n)) { delete db.catAlias[n]; at[n] = now; db.aliasUpd = now; out['przekierowanie: ' + n] = 0; }
    const food = new Set(), trans = new Set();
    for (const [a, b] of [...C26_MOVES, ...C26_DEFAULTS]) {
      const ids = live.filter(t => t.cat === a);
      if (!has(b) || a === b || (!has(a) && !ids.length)) continue;
      if (a === 'Jedzenie i zakupy' || a === 'Jedzenie') ids.forEach(t => food.add(t.id));
      if (a === 'Transport' || a === 'Transport i auto') ids.forEach(t => trans.add(t.id));
      if (has(a)) deleteCat(db, a, b); else retarget(db, a, b); // kategoria wróciła albo zostały same transakcje ze starą nazwą
      at[a] = now;
      for (const t of ids) t.fu = { ...(t.fu || {}), cat: now };
      out[a] = ids.length;
    }
    if (!Object.keys(out).length) return null;
    const set = (t, cat) => { if (t.cat !== cat && has(cat)) { t.cat = cat; t.upd = now; t.fu = { ...(t.fu || {}), cat: now }; } };
    for (const t of live) {
      if (t.xfer || t.amount >= 0 || !(food.has(t.id) || trans.has(t.id))) continue;
      const x = txText(t);
      if (food.has(t.id)) { if (NC_RE.remont.test(x)) set(t, 'Utrzymanie i remonty'); else if (NC_RE.osob.test(x)) set(t, 'Zakupy osobiste'); else if (NC_RE.dom.test(x)) set(t, 'Zakupy do domu'); }
      else if (NC_RE.park.test(x)) set(t, 'Parking'); else if (NC_RE.taxi.test(x)) set(t, 'Taksówki'); else if (NC_RE.fuel.test(x)) set(t, 'Paliwo'); else if (NC_RE.car.test(x)) set(t, 'Utrzymanie samochodu');
    }
    for (const c of db.categories) if (targets.has(c.name)) c.upd = now;
    db.aliasUpd = now;
    return out;
  }
  // ---------- nowy podział kategorii (jednorazowo, Domowe Finanse, grudzień 2026) ----------
  // Działa na kopii do podglądu albo na pełnej bazie. Zwraca podsumowanie przeniesień i przykłady.
  function cats2026(db) {
    const now = Date.now(), orig = {}, live = Object.values(db.tx || {}).filter(t => !t.deleted);
    for (const t of live) orig[t.id] = t.cat;
    const has = n => !!catOf(db, n);
    const move = (from, to) => { if (!has(from) || from === to) return; if (has(to)) deleteCat(db, from, to); else renameCat(db, from, to); };
    const food = has('Jedzenie i zakupy') ? 'Jedzenie i zakupy' : null, trans = has('Transport') ? 'Transport' : null;
    const foodIds = new Set(live.filter(t => food && t.cat === food).map(t => t.id)), transIds = new Set(live.filter(t => trans && t.cat === trans).map(t => t.id));
    C26_MOVES.forEach(([a, b]) => move(a, b));
    const grp = (id, name) => { let g = db.groups.find(x => x.id === id); if (!g) db.groups.push(g = { id, name, kind: 'exp', upd: now }); else Object.assign(g, { name, deleted: false, upd: now }); return id; };
    const plan = [[grp('g-exp-dom', 'Mieszkanie'), ['Czynsz i media', 'Utrzymanie i remonty', 'Zakupy do domu']],
      [grp('g-exp-tra', 'Samochód i dojazdy'), ['Paliwo', 'Utrzymanie samochodu', 'Parking', 'Taksówki', 'Komunikacja i inne przejazdy']],
      [grp('g-exp-cod', 'Codzienne'), ['Zakupy spożywcze', 'Zakupy osobiste', 'Usługi osobiste', 'Zdrowie i sport', 'Zwierzęta', 'Subskrypcje']],
      [grp('g-exp-zob', 'Zobowiązania'), ['Kredyty', 'Podatki i urzędy', 'Ubezpieczenia']]];
    for (const [g, names] of plan) for (const name of names) {
      let c = catOf(db, name); if (!c) db.categories.push(c = { name, kind: 'exp', scope: '', upd: now });
      Object.assign(c, { group: g, upd: now }); if (db.catAlias[name]) { delete db.catAlias[name]; db.aliasUpd = now; }
    }
    const firm = n => (catOf(db, n) || {}).scope === 'firma' || /^Firma/.test(n || '');
    const set = (t, cat) => { if (t.cat !== cat && has(cat)) { t.cat = cat; t.upd = now; } };
    for (const t of live) if (t.cat !== orig[t.id]) t.fu = { ...(t.fu || {}), cat: now };
    for (const t of live) {
      if (t.xfer || t.amount >= 0) continue;
      const x = txText(t);
      if (foodIds.has(t.id)) { if (NC_RE.remont.test(x)) set(t, 'Utrzymanie i remonty'); else if (NC_RE.osob.test(x)) set(t, 'Zakupy osobiste'); else if (NC_RE.dom.test(x)) set(t, 'Zakupy do domu'); }
      if (transIds.has(t.id)) { if (NC_RE.park.test(x)) set(t, 'Parking'); else if (NC_RE.taxi.test(x)) set(t, 'Taksówki'); else if (NC_RE.fuel.test(x)) set(t, 'Paliwo'); else if (NC_RE.car.test(x)) set(t, 'Utrzymanie samochodu'); }
      if (/ikea/.test(x) && !firm(t.cat)) set(t, 'Utrzymanie i remonty');
      if (/virgin/.test(x) && Math.abs(t.amount) >= 29.5 && Math.abs(t.amount) <= 31.5) set(t, 'Czynsz i media');
      else if (has('Podróże') && isForeign(t) && kindOf(db, t.cat) === 'exp' && !firm(t.cat) && t.cat !== 'Subskrypcje' && accType(db, t.acc) !== 'business') set(t, 'Podróże');
    }
    // Twoje reguły ze „starych” worków kierują teraz do nowych kategorii
    for (const r of db.rules || []) if (!r.deleted && ['Zakupy spożywcze', 'Komunikacja i inne przejazdy'].includes(r.cat)) {
      const v = norm(r.value + ' ' + (r.label || '')), to = r.cat === 'Zakupy spożywcze'
        ? (NC_RE.remont.test(v) ? 'Utrzymanie i remonty' : NC_RE.osob.test(v) ? 'Zakupy osobiste' : NC_RE.dom.test(v) ? 'Zakupy do domu' : null)
        : (NC_RE.park.test(v) ? 'Parking' : NC_RE.taxi.test(v) ? 'Taksówki' : NC_RE.fuel.test(v) ? 'Paliwo' : NC_RE.car.test(v) ? 'Utrzymanie samochodu' : null);
      if (to) { r.cat = to; r.upd = now; }
    }
    if (!(db.rules || []).some(r => r.id === 'u-virgin')) db.rules.unshift({ id: 'u-virgin', type: 'text', value: 'virgin', label: '„virgin” 29,50–31,50 zł', cat: 'Czynsz i media', sign: -1, scope: '', split: null, cond: { min: 29.5, max: 31.5 }, upd: now });
    if (resolve(db, 'Zakupy') === 'Zakupy spożywcze') { db.catAlias['Zakupy'] = 'Zakupy do domu'; db.aliasUpd = now; }
    // puste rodzaje wydatków znikają
    for (const g of db.groups) if (g.kind === 'exp' && !g.deleted && g.id !== otherGroup('exp') && !db.categories.some(c => c.group === g.id)) { g.deleted = true; g.upd = now; }
    if (has('Podróże')) db.settings.fxCat = 'Podróże';
    for (const t of live) if (t.cat !== orig[t.id]) t.fu = { ...(t.fu || {}), cat: now }; // zmiany z migracji wygrywają przy scalaniu
    for (const k in db.catAlias) db.aliasAt = Object.assign(db.aliasAt || {}, { [k]: now });
    db.settings.cats2026 = now; db.settings.upd = now;
    // podsumowanie: dokąd i skąd trafiły transakcje
    const moved = {}, samples = {};
    for (const t of live) {
      const a = orig[t.id], b = t.cat; if (a === b) continue;
      const m = moved[b] = moved[b] || {}; m[a] = (m[a] || 0) + 1;
      const s = samples[b] = samples[b] || {}, l = label(t).slice(0, 30); s[l] = (s[l] || 0) + 1;
    }
    for (const k in samples) samples[k] = Object.entries(samples[k]).sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]);
    return { moved, samples, n: Object.values(moved).reduce((a, m) => a + Object.values(m).reduce((x, y) => x + y, 0), 0) };
  }

  // ---------- ręczne wpisy (np. płaci partnerka, gotówka) ----------
  function addManual(db, o) {
    const partner = o.payer === 'partner';
    const firma = !partner && o.scope === 'firma', id = partner ? 'manual-partner' : firma ? 'manual-firma' : 'manual-cash';
    if (!db.accounts[id]) db.accounts[id] = { id, bank: 'Ręczne', name: partner ? 'Płaci: ' + ((db.settings.partner || {}).label || 'druga osoba') : firma ? 'Firma – dopisane ręcznie' : 'Gotówka / ręczne', cur: 'PLN', scope: firma ? 'firma' : 'prywatne' };
    const t = {
      id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), acc: id, date: o.date, book: o.date,
      title: o.title || '', cp: '', cpAcc: '', amount: (o.inc ? 1 : -1) * Math.abs(amt(o.amount)), cur: 'PLN', src: 'manual', manual: true, by: 'manual',
      cat: o.cat, scope: o.scope || 'prywatne', payer: partner ? 'partner' : 'me', split: o.split ?? (partner ? 0.5 : null), upd: Date.now()
    };
    db.tx[t.id] = t; return t;
  }

  // ---------- obliczenia ----------
  const pln = (db, t) => t.cur === 'PLN' ? t.amount : t.amount * (db.settings.rates[t.cur] || 0);
  // Miesiąc rozliczeniowy: przy dniu startu np. 10 „grudzień” to 10.12–9.01 (ustawienie settings.cycle, tryb 'period')
  let CYC = 1;
  const setCycle = d => { CYC = d > 1 && d <= 28 ? d | 0 : 1; };
  const cycM = date => { if (CYC <= 1 || +date.slice(8, 10) >= CYC) return date.slice(0, 7); const y = +date.slice(0, 4), m = +date.slice(5, 7); return m === 1 ? (y - 1) + '-12' : y + '-' + String(m - 1).padStart(2, '0'); };
  const month = t => cycM(t.date);
  // pierwszy i ostatni dzień miesiąca rozliczeniowego
  const cycRange = m => CYC <= 1 ? [m + '-01', monthEndIso(m + '-01')] : [m + '-' + pad2(CYC), addM(m, 1) + '-' + pad2(CYC - 1)];
  // korekta ze Splitwise nie jest ruchem pieniędzy – liczy się tylko w „Mój udział”
  const factor = (t, mode) => t.deleted ? 0 : (t.lc != null ? t.lc : 1) * factorP(t, mode);
  const factorP = (t, mode) => t.swCorr ? (mode === 'share' ? 1 : 0) : mode === 'share' ? (t.split != null ? t.split : (t.payer === 'partner' ? 0.5 : 1)) : (t.payer === 'partner' ? 0 : 1);

  // view: 'all' | 'prywatne' | 'firma' – przelewy wewnętrzne liczą się różnie w zależności od widoku
  function summary(db, txs, mode, view) {
    const s = { inc: 0, exp: 0, sav: 0, draw: 0, over: 0, cats: {}, incCats: {} };
    view = view || 'all';
    for (const t of txs) {
      if (t.deleted) continue;
      let v = pln(db, t) * factor(t, mode || 'cash');
      if (!v || (recznyFirm(t) && zastapione(db).has(t.id))) continue;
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
      const own = txAcc(db, t);
      // koszt firmy zapłacony z konta prywatnego: w widoku prywatnym to nie wydatek, tylko mniej wypłacone z firmy (liczy się w statystykach firmy)
      if (view === 'prywatne' && t.scope === 'firma' && own !== 'business') { s.inc += v; s.incCats[DRAW] = (s.incCats[DRAW] || 0) + v; s.firmPaid = (s.firmPaid || 0) - v; continue; }
      if (k === 'inc') { s.inc += v; s.incCats[t.cat] = (s.incCats[t.cat] || 0) + v; }
      else if (k === 'sav') s.sav -= v;
      else {
        const np = view === 'firma' ? 0 : overpay(db, t); if (np) { s.over -= v * np; v *= 1 - np; } // nadpłata kredytu spłaca dług – osobno, poza wydatkami
        if (np < 1) { s.exp -= v; s.cats[t.cat] = (s.cats[t.cat] || 0) - v; }
      }
      // odsetki i podatek na koncie oszczędnościowym zostają na tym koncie – zwiększają/zmniejszają odłożone, nie „zostało”
      if (own === 'savings' || own === 'invest' || own === 'goal') s.sav += v;
    }
    s.left = s.inc - s.exp - s.sav - s.over;
    return s;
  }

  // Wkład jednej transakcji do „zostało” (dokładnie jak summary: wpływy − wydatki − odłożone − nadpłaty kredytu)
  function contrib(db, t, mode, view) {
    if (t.deleted) return 0;
    const v = pln(db, t) * factor(t, mode || 'cash'); if (!v || (recznyFirm(t) && zastapione(db).has(t.id))) return 0;
    view = view || 'all';
    if (t.xfer) {
      const own = accType(db, t.acc), other = t.xfer.type;
      if (own === 'savings' || own === 'invest' || own === 'goal') return 0;
      if (other === 'savings' || other === 'invest') return view !== 'firma' || own === 'business' ? v : 0;
      if (own === 'personal' && other === 'business' && (view === 'prywatne' || (view === 'all' && !((db.own || {})[t.xfer.key] || {}).accId))) return v;
      return 0;
    }
    if (kindOf(db, t.cat) === 'tr') return 0;
    const own = txAcc(db, t);
    if (own === 'savings' || own === 'invest' || own === 'goal') return 0; // odsetki/podatek – w odłożonych
    return v;
  }
  // transakcje liczone w danym widoku: w prywatnym także koszty firmy zapłacone z konta prywatnego (pomniejszają wypłaty z firmy)
  const inView = (db, t, view) => !view || view === 'all' || t.scope === view || !!t.xfer || (view === 'prywatne' && t.scope === 'firma' && txAcc(db, t) !== 'business');
  // Uzgodnienie „zostało” ze zmianą sald kont bieżących: każda złotówka różnicy ma przyczynę (grupy z listą transakcji).
  // inView – transakcje z bieżącego widoku (zakres), all – wszystkie (do wykrycia pominiętych w widoku)
  function reconcile(db, inView, all, from, to, mode, view) {
    view = view || 'all';
    const types = view === 'firma' ? ['business'] : view === 'all' ? ['personal', 'business'] : ['personal'];
    const accs = ownList(db).filter(o => o.accId && types.includes(o.type)), accIds = new Set(accs.map(o => o.accId));
    const d0 = new Date(Date.parse(from) - 864e5).toISOString().slice(0, 10);
    const b0 = {}, b1 = {}; for (const x of accBalances(db, d0)) b0[x.o.id] = x.pl; for (const x of accBalances(db, to)) b1[x.o.id] = x.pl;
    // saldo otwarcia: konto z pierwszą transakcją w okresie – saldo sprzed pierwszej operacji pierwszego dnia (nie po niej)
    const opening = o => {
      const ts = Object.values(db.tx).filter(t => t.acc === o.accId && !t.deleted && t.bal != null); if (!ts.length) return null;
      const d = ts.reduce((m, t) => t.date < m ? t.date : m, ts[0].date); if (d <= d0) return undefined;
      const day = ts.filter(t => t.date === d), bals = new Set(day.map(t => Math.round(t.bal * 100)));
      const f = day.find(t => !bals.has(Math.round((t.bal - t.amount) * 100))) || day[day.length - 1];
      return Math.round((f.bal - f.amount) * 100) / 100;
    };
    const rows = accs.map(o => { const op = opening(o); return { id: o.id, name: o.name, start: op != null ? op : b0[o.id] ?? (o.opened && o.opened > d0 ? 0 : null), end: b1[o.id] ?? null }; });
    const known = rows.every(r => r.start != null && r.end != null), dBal = rows.reduce((s, r) => s + ((r.end || 0) - (r.start || 0)), 0);
    const inR = t => !t.deleted && t.date >= from && t.date <= to, G = {};
    const add = (key, label, hint, v, t) => { const g = G[key] = G[key] || { key, label, hint, sum: 0, ids: [] }; g.sum += v; g.ids.push(t.id); };
    const tracked = id => { const o = (db.own || {})[id]; return !!(o && o.accId && accIds.has(o.accId)); };
    let left = 0; const seen = new Set(), pool = [];
    for (const t of inView) {
      if (!inR(t)) continue; seen.add(t.id);
      const c = contrib(db, t, mode, view); left += c;
      if (!accIds.has(t.acc)) { if (Math.abs(c) > 0.004) add('other', 'Policzone z innych kont', 'wpływy/wydatki z kont oszczędnościowych, firmowych albo bez wyciągu – nie zmieniają sald kont bieżących', -c, t); continue; }
      const r = pln(db, t) - c; if (Math.abs(r) < 0.005) continue;
      if (t.xfer) {
        if (['personal', 'unknown', 'cardpay', 'exchange'].includes(t.xfer.type) || (t.xfer.type === 'business' && view === 'all')) { pool.push({ t, r }); continue; }
        if (t.xfer.type === 'loan') add('loan', 'Kredyt na zakup: wypłata i spłaty kapitału', 'zakup liczy się jako wydatek, więc pieniądze z kredytu i spłata kapitału nie są ani wpływem, ani wydatkiem – kosztem są tylko odsetki i opłaty', r, t);
        else if (tracked(t.xfer.key)) add('int', 'Przelewy między kontami bez pary', 'przelew widoczny tylko na jednym z Twoich kont – druga strona liczy się jako wpływ lub wydatek albo brakuje jej w wyciągu', r, t);
        else if (t.xfer.type === 'goal') add('goal', 'Wpłaty na cele i wypłaty z celów', 'cele liczą się jak pieniądze bieżące, więc wpłata na cel nie jest oszczędnością – suma pokazuje, ile netto przybyło na celach', r, t);
        else if (['savings', 'invest'].includes(t.xfer.type)) add('sav', 'Oszczędności poza tym widokiem', '', r, t);
        else add('x:' + (t.xfer.name || t.xfer.key), 'Przelewy na Twój rachunek: ' + (t.xfer.name || t.xfer.key), (t.xfer.type === 'unknown' ? 'typ rachunku nieustawiony – ' : '') + 'pieniądze wyszły z kont bieżących, ale nie są ani wydatkiem, ani oszczędnością. Jeśli to oszczędności albo inwestycje – ustaw typ rachunku; jeśli konto bez wyciągu, wydatki z niego nie są liczone', r, t);
      } else if (t.lc != null) add('loan', 'Kredyt na zakup: wypłata i spłaty kapitału', 'zakup liczy się jako wydatek, więc pieniądze z kredytu i spłata kapitału nie są ani wpływem, ani wydatkiem – kosztem są tylko odsetki i opłaty', r, t);
      else if (kindOf(db, t.cat) === 'tr') add('tr', 'Kategorie neutralne', 'transakcje w kategoriach typu „przelew” – nie liczą się nigdzie', r, t);
      else add('share', 'Część partnera / udział', 'w trybie „Mój udział” albo gdy płaci partner liczona jest tylko część kwoty', r, t);
    }
    // przelewy między Twoimi kontami (też wymiana walut, doładowanie Revoluta, spłata karty): para = przeciwna kwota (do 2% różnicy kursu), do 4 dni
    const day = d => Date.parse(d) / 864e5, used = new Set();
    pool.sort((a, b) => a.t.date < b.t.date ? -1 : 1);
    let fxDiff = 0; const fxIds = [];
    for (const a of pool) {
      if (used.has(a) || a.r >= 0) continue;
      let best = null, bd = Infinity;
      for (const b of pool) { if (used.has(b) || b === a || b.r <= 0 || b.t.acc === a.t.acc) continue; const dd = Math.abs(day(b.t.date) - day(a.t.date)); if (dd > 4) continue; const diff = Math.abs(a.r + b.r); if (diff <= Math.max(1, Math.abs(a.r) * 0.02) && diff + dd < bd) { bd = diff + dd; best = b; } }
      if (best) { used.add(a); used.add(best); fxDiff += a.r + best.r; fxIds.push(a.t.id, best.t.id); }
    }
    if (Math.abs(fxDiff) >= 0.5) { G.fx = { key: 'fx', label: 'Różnice kursowe przy wymianie walut i przelewach własnych', hint: 'para przelewów między Twoimi kontami różni się o kurs wymiany', sum: fxDiff, ids: fxIds }; }
    for (const x of pool) {
      if (used.has(x)) continue; const t = x.t;
      if (tracked(t.xfer.key)) add('int', 'Przelewy między kontami bez pary', 'przelew widoczny tylko na jednym z Twoich kont – brakuje drugiej strony w wyciągu albo kwoty/daty różnią się za bardzo', x.r, t);
      else add('x:' + (t.xfer.name || t.xfer.key), 'Przelewy na Twój rachunek: ' + (t.xfer.name || t.xfer.key), (t.xfer.type === 'unknown' ? 'typ rachunku nieustawiony – ' : '') + 'pieniądze wyszły z kont bieżących, ale nie są ani wydatkiem, ani oszczędnością. Jeśli to oszczędności albo inwestycje – ustaw typ rachunku; jeśli konto bez wyciągu, wydatki z niego nie są liczone', x.r, t);
    }
    for (const t of all) if (inR(t) && !seen.has(t.id) && accIds.has(t.acc)) add('scope', view === 'prywatne' ? 'Transakcje firmowe z konta prywatnego' : 'Pominięte w tym widoku', 'nie liczą się w tym widoku, a zmieniają saldo', pln(db, t), t);
    const groups = Object.values(G).filter(g => Math.abs(g.sum) >= 0.5).sort((a, b) => Math.abs(b.sum) - Math.abs(a.sum));
    const rest = dBal - left - groups.reduce((s, g) => s + g.sum, 0);
    return { left, dBal, known, accs: rows, groups, rest };
  }
  // Porównanie dwóch okresów: sumy i kategorie (zmiana w zł i %), posortowane od największej zmiany
  function comparePeriods(db, txs, mode, view, A, B) {
    const inR = r => t => t.date >= r.from && t.date <= r.to;
    const a = summary(db, txs.filter(inR(A)), mode, view), b = summary(db, txs.filter(inR(B)), mode, view);
    const row = (k, x, y) => ({ cat: k, a: x || 0, b: y || 0, d: (x || 0) - (y || 0), dp: y > 0.5 ? ((x || 0) - y) / y : null });
    const list = (ca, cb) => [...new Set([...Object.keys(ca), ...Object.keys(cb)])].map(k => row(k, ca[k], cb[k]))
      .filter(r => Math.abs(r.a) > 0.5 || Math.abs(r.b) > 0.5).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
    return { a, b, cats: list(a.cats, b.cats), incCats: list(a.incCats, b.incCats) };
  }
  // Ile miesięcy okresu ma dane (do średniej miesięcznej, gdy wyciągi zaczynają się w połowie roku)
  function monthsCovered(from, to, dataFrom, dataTo) {
    const f = from > dataFrom ? from : dataFrom, t = to < dataTo ? to : dataTo;
    if (!f || !t || f > t) return 0;
    return (+t.slice(0, 4) - +f.slice(0, 4)) * 12 + (+t.slice(5, 7) - +f.slice(5, 7)) + 1;
  }

  // Rozliczenie z partnerką: dodatnie saldo = partnerka oddaje Tobie
  function settlement(db, upTo) {
    const p = db.settings.partner || {}, since = p.since || '', settle = resolve(db, 'Rozliczenia wspólne');
    const r = { owedToMe: 0, iOwe: 0, paidIn: 0, paidOut: 0, sharedMine: 0, sharedHers: 0 };
    for (const t of Object.values(db.tx)) {
      if (t.deleted || t.xfer || (since && t.date < since) || (upTo && t.date > upTo)) continue;
      const v = pln(db, t);
      if (t.cat === settle) { if (v > 0) r.paidIn += v; else r.paidOut -= v; continue; }
      if (t.swCorr) { const it = ((db.sw || {}).items || {})[t.sw]; r.owedToMe += v; r.sharedMine += it ? it.cost : 2 * v; continue; }   // korekta zbiorcza ze Splitwise = jej część
      if (t.payer === 'partner') { r.iOwe += -v * (t.split ?? 0.5); r.sharedHers += -v; continue; }
      if (t.split != null && t.split < 1 && kindOf(db, t.cat) !== 'tr') { r.owedToMe += -v * (1 - t.split); r.sharedMine += -v; }
    }
    r.balance = r.owedToMe - r.iOwe - r.paidIn + r.paidOut;
    return r;
  }

  // Przelewy między Twoimi kontami – zgrupowane wg kierunku
  function flows(db, txs) {
    // Ten sam przelew widać dwa razy, gdy oba konta są importowane (wypływ z A i wpływ na B) –
    // łączę takie pary w jedną pozycję. Tak samo wymiana walut w Revolut (PLN − / EUR +).
    const g = {}, legs = txs.filter(t => t.xfer && !t.deleted);
    const nameOf = t => (ownOfAcc(db, t.acc) || { name: (db.accounts[t.acc] || {}).name || '?' }).name;
    const idOf = t => (ownOfAcc(db, t.acc) || {}).id;
    const days = (a, b) => Math.abs(new Date(a) - new Date(b)) / 864e5;
    const outs = legs.filter(t => t.amount < 0), ins = legs.filter(t => t.amount > 0), paired = new Set(), pairOf = {};
    for (const o of outs.sort((a, b) => a.date.localeCompare(b.date))) {
      const v = -pln(db, o), self = o.xfer.key === 'self';
      const m = ins.find(t => !paired.has(t.id) && t.acc !== o.acc && days(t.date, o.date) <= (self ? 1 : 4)
        && (self ? t.xfer.key === 'self' : (o.xfer.key === idOf(t) || t.xfer.key === idOf(o)))
        && (t.cur === o.cur ? Math.abs(pln(db, t) - v) < 0.015 : Math.abs(pln(db, t) - v) <= Math.max(1, v * 0.05)));
      if (m) { paired.add(m.id); pairOf[o.id] = m; }
    }
    const add = (from, to, type, own, v) => { const key = from + '→' + to, e = g[key] = g[key] || { from, to, type, own, sum: 0, n: 0 }; e.sum += v; e.n++; };
    for (const t of legs) {
      if (paired.has(t.id)) continue;
      const me = nameOf(t);
      if (pairOf[t.id]) { const m = pairOf[t.id]; add(me, nameOf(m), t.xfer.key === 'self' ? (t.cur !== m.cur ? 'exchange' : t.xfer.type) : t.xfer.type, accType(db, t.acc), -pln(db, t)); continue; }
      const out = t.amount < 0;
      add(out ? me : t.xfer.name, out ? t.xfer.name : me, t.xfer.type, accType(db, t.acc), Math.abs(pln(db, t)));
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
  // Konto nieaktualne (zamknięte): od dnia o.closed saldo zawsze 0 zł; historia sprzed tej daty bez zmian
  function balanceFn(db, o) {
    const f = balanceFn0(db, o);
    if (!o.closed) return f;
    return d => d >= o.closed ? 0 : f ? f(d) : null;
  }
  function balanceFn0(db, o) {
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
    // konta nieaktualne pomijam, jeśli zamknięto je przed początkiem okresu
    const list = ownList(db).filter(o => (o.type === 'savings' || o.type === 'invest') && !(o.closed && o.closed <= from));
    const prevDay = d => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() - 1); return x.toISOString().slice(0, 10); };
    return list.map(o => {
      const f = balanceFn(db, o), fl = ownFlows(db, o).filter(x => x.date >= from && x.date <= to);
      const acc = o.accId ? Object.values(db.tx).filter(t => t.acc === o.accId && !t.deleted && t.date >= from && t.date <= to) : [];
      const inn = o.accId ? acc.filter(t => t.amount > 0).reduce((s, t) => s + pln(db, t), 0) : fl.filter(x => x.d > 0).reduce((s, x) => s + x.d, 0);
      const out = o.accId ? -acc.filter(t => t.amount < 0).reduce((s, t) => s + pln(db, t), 0) : -fl.filter(x => x.d < 0).reduce((s, x) => s + x.d, 0);
      const pts = (o.points || []).slice().sort((a, b) => a.date.localeCompare(b.date));
      let result = null;
      if (o.type === 'invest' && pts.length >= 2) { const a = pts[pts.length - 2], b = pts[pts.length - 1]; const flw = ownFlows(db, o).filter(x => x.date > a.date && x.date <= b.date).reduce((s, x) => s + x.d, 0); result = { from: a.date, to: b.date, value: b.amount - a.amount - flw }; }
      const cur = accCur(db, o), rt = cur === 'PLN' ? 1 : (db.settings.rates[cur] || 0), cv = v => v == null ? null : Math.round(v * rt * 100) / 100;
      return { o, cur, has: !!f, now: f ? cv(f(to)) : null, start: f ? cv(f(prevDay(from))) : null, inn, out, fn: f, last: pts.length ? pts[pts.length - 1] : null, result };
    // w okresie pokazuję tylko konta aktywne: z saldem albo z ruchem; puste i nieaktualne bez ruchu pomijam
    }).filter(r => !((r.o.closed || r.now != null) && Math.abs(r.now || 0) < 0.5 && Math.abs(r.start || 0) < 0.5 && r.inn < 0.5 && r.out < 0.5));
  }

  // ---------- scalanie (dwa urządzenia) ----------
  // ---------- para: dane drugiej osoby (np. partnerki) w tym samym, zaszyfrowanym pliku ----------
  // konto/konto własne/kredyt/transakcja mają opcjonalne pole person: 'p' (partnerka); brak = 'me'; kredyt może mieć 'both'.
  // Widok osoby to płytka kopia bazy z przefiltrowanymi kolekcjami – wszystkie obliczenia działają bez zmian.
  const PCOLL = ['tx', 'accounts', 'own', 'loans'];
  const personOf = (db, t) => t.person || (((db.accounts || {})[t.acc]) || {}).person || 'me';
  const pairOn = db => !!(db.people && db.people.p && db.people.p.on);
  // Po scaleniu z Dyskiem zachowuję te same obiekty (transakcje, konta, reguły…) i tylko aktualizuję ich pola –
  // otwarte okna (np. „Zastosuj do zaznaczonych”) trzymają odwołania i ich zmiany nie mogą trafić w próżnię.
  function keepIds(oldR, newR) {
    if (!oldR || !newR || oldR === newR) return newR;
    const fill = (o, n) => { if (o === n) return o; for (const k of Object.keys(o)) if (!(k in n)) delete o[k]; return Object.assign(o, n); };
    const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
    for (const k of Object.keys(newR)) {
      const n = newR[k], o = oldR[k];
      if (Array.isArray(n) && Array.isArray(o)) {
        const byId = new Map(o.filter(x => isObj(x) && x.id != null).map(x => [x.id, x]));
        newR[k] = n.map(x => isObj(x) && x.id != null && byId.has(x.id) ? fill(byId.get(x.id), x) : x);
      } else if (isObj(n) && isObj(o) && k !== 'settings') {
        for (const id of Object.keys(n)) if (isObj(n[id]) && isObj(o[id])) n[id] = fill(o[id], n[id]);
      }
    }
    return newR;
  }
  function personView(root, who) {
    if (!pairOn(root) || who === 'all' || !who) return who === 'all' && pairOn(root) ? Object.assign({}, root, { __who: 'all' }) : root;
    const isP = who === 'p', v = Object.assign({}, root, { __who: who });
    const pick = (coll, f) => { const o = {}; for (const id in root[coll] || {}) if (f(root[coll][id], id)) o[id] = root[coll][id]; return o; };
    v.tx = pick('tx', t => (personOf(root, t) === 'p') === isP);
    v.accounts = pick('accounts', (a, id) => isP ? (a.person === 'p' || /^manual-/.test(id)) : a.person !== 'p');
    v.own = pick('own', o => (o.person === 'p') === isP);
    v.loans = pick('loans', l => l.person === 'both' || (l.person === 'p') === isP);
    if (isP) {
      const P = root.people.p, mine = Object.values(root.own || {}).filter(o => !o.deleted && o.person !== 'p' && o.type !== 'business').flatMap(o => o.ibans || []);
      v.settings = Object.assign({}, root.settings, { owners: (P.owners || []).slice(), partner: { name: (root.settings.owners || [])[0] || '', label: P.meLabel || 'Adam', ibans: mine, since: (root.settings.partner || {}).since || '', share: 100 - ((root.settings.partner || {}).share ?? 50) } });
    }
    return v;
  }
  // zapisuje zmiany z widoku osoby do pełnej bazy (nowe wpisy, podmienione obiekty, zmienione pola główne)
  function syncView(root, v) {
    if (!v || v === root) return root;
    const who = v.__who;
    for (const k of Object.keys(v)) {
      if (k === '__who') continue;
      if (PCOLL.includes(k) && who !== 'all') {
        const r = root[k] = root[k] || {};
        for (const id in v[k]) { const x = v[k][id]; if (r[id] !== x) { if (who === 'p') { if (k === 'tx') x.person = 'p'; else if (k === 'loans') x.person = x.person || 'p'; else if (!/^manual-/.test(id)) x.person = 'p'; } r[id] = x; } }
      } else if (k === 'settings' && who === 'p') {
        for (const s in v.settings) if (s !== 'partner' && s !== 'owners') root.settings[s] = v.settings[s];
        root.people.p.owners = v.settings.owners;
      } else root[k] = v[k];
    }
    return root;
  }
  // konta i identyfikatory z wyciągu partnerki nie mogą zderzyć się z Twoimi (np. Revolut bez numeru rachunku)
  function tagParsedForP(p, root) {
    const map = {};
    for (const a of p.accounts) { const ex = ((root || {}).accounts || {})[a.id]; if ((ex && ex.person !== 'p') || (!ex && a.bank === 'Revolut' && !a.iban)) { map[a.id] = a.id + '~p'; a.id = map[a.id]; } }
    for (const t of p.tx) { if (map[t.acc]) { t.acc = map[t.acc]; t.id = 'p' + t.id; } t.person = 'p'; }
    for (const a of p.accounts) a.person = 'p';
    return p;
  }

  // ---------- spójność między urządzeniami ----------
  // Przed zapisem porównuję dane z ostatnio zapisanym/pobranym stanem i oznaczam czasem to, co zmieniono na tym urządzeniu:
  // pola transakcji (fu), ustawienia (settings.su), zmiany nazw kategorii (aliasAt), a reszcie obiektów podbijam upd.
  // merge() używa tych znaczników, więc zmiana z jednego urządzenia nie ginie przez inną, późniejszą zmianę z drugiego.
  const TX_UNIT = { by: 'cat', manual: 'cat', scope: 'cat', payer: 'split', swSplit: 'split', swMulti: 'split', xfer: 'xfer', xferOff: 'xfer', swCorr: 'sw', swAuto: 'sw', swHers: 'sw', swCat: 'sw' };
  const txUnit = f => TX_UNIT[f] || f, NOSTAMP = new Set(['upd', 'fu']);
  const H_COLL = ['hnot', 'hwat', 'hheat', 'hled', 'hpow', 'hrate', 'hdoc']; // moduł „Mieszkanie” (home.js)
  const S_COLL = ['accounts', 'own', 'fixed', 'budgets', 'meters', 'loans', ...H_COLL], S_ARR = { rules: 'id', groups: 'id', categories: 'name' };
  const js = x => JSON.stringify(x === undefined ? null : x);
  function snapshot(db) {
    const s = { tx: {}, c: {}, a: {}, set: {}, al: { ...(db.catAlias || {}) }, people: js(db.people) };
    for (const id in db.tx || {}) s.tx[id] = JSON.stringify(db.tx[id]);
    for (const k of S_COLL) { s.c[k] = {}; for (const id in db[k] || {}) s.c[k][id] = js(db[k][id]); }
    for (const k in S_ARR) { s.a[k] = {}; for (const x of db[k] || []) s.a[k][x[S_ARR[k]]] = js(x); }
    for (const k in db.settings || {}) if (k !== 'upd' && k !== 'su') s.set[k] = js(db.settings[k]);
    return s;
  }
  // co zmieniono względem stanu s: klucze transakcji, obiektów i ustawień (do licznika zmian czekających na wysłanie)
  function changedKeys(db, s) {
    const out = []; if (!s || !db) return out;
    const cmp = (pre, a, b, ser) => { for (const id of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) if ((id in (a || {}) ? ser(a[id]) : undefined) !== (b || {})[id]) out.push(pre + ':' + id); };
    cmp('tx', db.tx, s.tx, x => JSON.stringify(x));
    for (const k of S_COLL) cmp(k, db[k], s.c[k], js);
    for (const k in S_ARR) cmp(k, Object.fromEntries((db[k] || []).map(x => [x[S_ARR[k]], x])), s.a[k], js);
    const { upd, su, ...st } = db.settings || {}; cmp('set', st, s.set, js);
    cmp('al', db.catAlias, s.al, x => x);
    if (js(db.people) !== s.people) out.push('people');
    return out;
  }
  function stamp(db, s, now) {
    if (!s || !db) return 0; now = now || Date.now(); let n = 0;
    for (const id in db.tx || {}) {
      const t = db.tx[id], o = s.tx[id]; if (!o || o === JSON.stringify(t)) continue;
      const p = JSON.parse(o), fu = { ...(t.fu || {}) }, ch = new Set();
      for (const f of new Set([...Object.keys(p), ...Object.keys(t)])) if (!NOSTAMP.has(f) && js(p[f]) !== js(t[f])) ch.add(txUnit(f));
      // automatyczne przeliczenia (kategoria bez ręcznej decyzji, wykryty przelew) nie dostają znacznika – nie wygrają z decyzją z innego urządzenia
      if (ch.has('cat') && !t.manual && !p.manual) ch.delete('cat');
      if (ch.has('xfer') && js(p.xferOff) === js(t.xferOff)) ch.delete('xfer');
      for (const u of ch) fu[u] = now;
      if (ch.size) t.fu = fu;
      if ((t.upd || 0) < now) t.upd = now; n++;
    }
    for (const k of S_COLL) for (const id in db[k] || {}) { const x = db[k][id]; if (x && typeof x === 'object' && s.c[k] && s.c[k][id] !== js(x) && (x.upd || 0) < now) { x.upd = now; n++; } }
    for (const k in S_ARR) for (const x of db[k] || []) if (s.a[k] && s.a[k][x[S_ARR[k]]] !== js(x) && (x.upd || 0) < now) { x.upd = now; n++; }
    const st = db.settings || {}, su = { ...(st.su || {}) }; let sc = false;
    for (const k of new Set([...Object.keys(st), ...Object.keys(s.set)])) if (k !== 'upd' && k !== 'su' && (k in st ? js(st[k]) : undefined) !== s.set[k]) { su[k] = now; sc = true; }
    if (sc) { st.su = su; st.upd = Math.max(st.upd || 0, now); n++; }
    const al = db.catAlias || {}, at = { ...(db.aliasAt || {}) }; let ac = false;
    for (const k of new Set([...Object.keys(al), ...Object.keys(s.al)])) if ((al[k] || null) !== (s.al[k] || null)) { at[k] = now; ac = true; }
    if (ac) { db.aliasAt = at; db.aliasUpd = Math.max(db.aliasUpd || 0, now); n++; }
    if (db.people && js(db.people) !== s.people && (db.people.upd || 0) < now) { db.people.upd = now; n++; }
    return n;
  }

  function merge(a, b) { // wynik: a uzupełnione o b; nowszy wpis wygrywa
    const out = migrate(JSON.parse(JSON.stringify(a))); b = migrate(JSON.parse(JSON.stringify(b)));
    // transakcje: nowsza wersja wygrywa, ale każda zmiana z własnym znacznikiem (kategoria, notatka, „bez faktury”, podział…)
    // przechodzi z tej strony, gdzie zrobiono ją później – zmiany z dwóch urządzeń w różnych polach się sumują
    for (const id in b.tx) {
      const x = out.tx[id], y = b.tx[id]; if (!x) { out.tx[id] = y; continue; }
      const w = (y.upd || 0) > (x.upd || 0) ? y : x, o = w === x ? y : x, fw = w.fu || {}, fo = o.fu || {}, fu = { ...fo, ...fw };
      for (const u in fo) if ((fo[u] || 0) > (fw[u] || 0)) {
        fu[u] = fo[u];
        for (const f of new Set([...Object.keys(o), ...Object.keys(w)])) if (!NOSTAMP.has(f) && txUnit(f) === u) { if (f in o) w[f] = o[f]; else delete w[f]; }
      }
      if (Object.keys(fu).length) w.fu = fu;
      out.tx[id] = w;
    }
    for (const id in b.accounts) if (!out.accounts[id] || (b.accounts[id].upd || 0) > (out.accounts[id].upd || 0)) out.accounts[id] = b.accounts[id];
    const rules = {}; for (const r of [...(b.rules || []), ...(out.rules || [])]) if (!rules[r.id] || (r.upd || 0) > (rules[r.id].upd || 0)) rules[r.id] = r;
    out.rules = Object.values(rules).sort((x, y) => (y.upd || 0) - (x.upd || 0));
    for (const id in b.own) if (!out.own[id] || (b.own[id].upd || 0) > (out.own[id].upd || 0)) out.own[id] = b.own[id];
    out.notOwn = [...new Set([...(out.notOwn || []), ...(b.notOwn || [])])];
    const gs = {}; for (const g of [...(out.groups || []), ...(b.groups || [])]) if (!gs[g.id] || (g.upd || 0) > (gs[g.id].upd || 0)) gs[g.id] = g;
    out.groups = Object.values(gs);
    // mapa zmian nazw/usunięć zawsze w całości z nowszej strony – sumowanie przywracało usunięte wpisy
    const A0 = { ...(out.catAlias || {}) }, B0 = { ...(b.catAlias || {}) }, ta = out.aliasAt || {}, tb = b.aliasAt || {};
    if ((b.aliasUpd || 0) > (out.aliasUpd || 0)) { out.catAlias = { ...b.catAlias }; out.aliasUpd = b.aliasUpd; }
    // pojedyncze zmiany nazw z obu urządzeń (ze znacznikiem czasu) – każda wygrywa osobno, łącznie z usunięciami
    const at = { ...ta }; for (const k in tb) at[k] = Math.max(at[k] || 0, tb[k]);
    for (const k in at) { const src = (tb[k] || 0) > (ta[k] || 0) ? B0 : A0; if (k in src) out.catAlias[k] = src[k]; else delete out.catAlias[k]; }
    if (Object.keys(at).length) out.aliasAt = at;
    for (const k in out.catAlias) if (out.catAlias[k] === k) delete out.catAlias[k];
    const cats = {}; for (const c of [...(b.categories || []), ...out.categories]) if (!cats[c.name] || (c.upd || 0) >= (cats[c.name].upd || 0)) cats[c.name] = c;
    out.categories = Object.values(cats).filter(c => !out.catAlias[c.name]);
    out.importedFiles = { ...(b.importedFiles || {}), ...(out.importedFiles || {}) };
    if (b.infakt && (!out.infakt || (b.infakt.fetched || 0) > (out.infakt.fetched || 0))) out.infakt = b.infakt;
    if (b.sw && (!out.sw || (b.sw.fetched || 0) > (out.sw.fetched || 0))) out.sw = b.sw;
    for (const k of ['fixed', 'budgets', 'meters', 'loans', ...H_COLL]) { out[k] = out[k] || {}; for (const id in (b[k] || {})) if (!out[k][id] || (b[k][id].upd || 0) > (out[k][id].upd || 0)) out[k][id] = b[k][id]; }
    { // ustawienia: każde pole osobno – zmiana jednego ustawienia na telefonie nie kasuje innej zmiany z komputera
      const sa = out.settings || {}, sb = b.settings || {}, nw = (sb.upd || 0) > (sa.upd || 0) ? sb : sa, ol = nw === sb ? sa : sb, S = { ...nw }, su = { ...(ol.su || {}) };
      for (const k in nw.su || {}) su[k] = Math.max(su[k] || 0, nw.su[k]);
      for (const k in ol.su || {}) if ((ol.su[k] || 0) > ((nw.su || {})[k] || 0)) { if (k in ol) S[k] = ol[k]; else delete S[k]; }
      if (Object.keys(su).length) S.su = su;
      out.settings = S;
    }
    if (b.people && (!out.people || (b.people.upd || 0) > (out.people.upd || 0))) out.people = b.people;
    return out;
  }

  // ---------- wyszukiwanie: kwota, zakres kwot, data, zakres dat, numer rachunku, tekst ----------
  const pad2 = n => String(n).padStart(2, '0');
  function parseDateTok(s, year) { // zwraca [od, do] w ISO albo null
    let m;
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) return [s, s];
    if ((m = s.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{2}|\d{4}))?$/))) {
      const d = +m[1], mo = +m[2]; let y = m[3] ? +m[3] : year; if (y < 100) y += 2000;
      if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
      const iso = y + '-' + pad2(mo) + '-' + pad2(d); return [iso, iso];
    }
    if ((m = s.match(/^(\d{1,2})\.(\d{4})$/)) || (m = s.match(/^(\d{4})-(\d{2})$/))) {
      const [y, mo] = m[1].length === 4 ? [+m[1], +m[2]] : [+m[2], +m[1]]; if (mo < 1 || mo > 12) return null;
      const last = new Date(y, mo, 0).getDate(); return [y + '-' + pad2(mo) + '-01', y + '-' + pad2(mo) + '-' + pad2(last)];
    }
    return null;
  }
  const numTok = s => /^\d+(?:[,.]\d{1,2})?$/.test(s) ? +s.replace(',', '.') : null;
  function parseQuery(q, year) {
    year = year || new Date().getFullYear();
    const r = { text: [], amt: null, date: null, acc: [], num: [] };
    let s = String(q || '').trim().replace(/\bzł\b|pln/gi, ' ');
    // IBAN wklejony ze spacjami → jeden ciąg cyfr
    s = s.replace(/(?:pl)?\s?\d{2}(?:\s\d{4}){2,}/gi, x => ' ' + x.replace(/\s|pl/gi, '') + ' ');
    for (let tok of s.split(/\s+/).filter(Boolean)) {
      tok = tok.replace(/[–—]/g, '-');
      let m;
      const dr = tok.includes('-') && !/^\d{4}-\d{2}(-\d{2})?$/.test(tok) ? tok.split('-') : null;
      if (dr && dr.length === 2) {
        const a = parseDateTok(dr[0], year), b = parseDateTok(dr[1], year);
        if (a && b && /\./.test(dr[0])) { r.date = [a[0], b[1]]; continue; }
        const x = numTok(dr[0]), y = numTok(dr[1]);
        if (x != null && y != null) { r.amt = [Math.min(x, y), Math.max(x, y)]; continue; }
        if (x != null && dr[1] === '') { r.amt = [x, Infinity]; continue; }
      }
      if ((m = tok.match(/^([<>])=?(\d+(?:[,.]\d{1,2})?)$/))) { const v = +m[2].replace(',', '.'); r.amt = m[1] === '>' ? [v, Infinity] : [0, v]; continue; }
      if ((m = tok.match(/^(\d+(?:[,.]\d{1,2})?)\+$/))) { r.amt = [+m[1].replace(',', '.'), Infinity]; continue; }
      const d = /[.-]/.test(tok) && !/,/.test(tok) ? parseDateTok(tok, year) : null;
      if (d) { r.date = d; continue; }
      if (/^\d{6,}$/.test(tok)) { r.acc.push(tok); continue; }
      if (/^\d+,\d{1,2}$/.test(tok)) { const v = numTok(tok); r.amt = [v - 0.005, v + 0.005]; continue; }
      if (/^\d{1,5}$/.test(tok)) { r.num.push(+tok); continue; }  // kwota albo końcówka rachunku
      r.text.push(norm(tok));
    }
    return r;
  }
  const accDigits = (db, t) => (t.cpAcc || '') + ' ' + (((db.accounts || {})[t.acc] || {}).iban || '');
  function matchQuery(db, t, pq, hay) {
    const a = Math.abs(t.amount), ap = Math.abs(pln(db, t));
    if (pq.amt && !((a >= pq.amt[0] && a <= pq.amt[1]) || (ap >= pq.amt[0] && ap <= pq.amt[1]))) return false;
    if (pq.date && (t.date < pq.date[0] || t.date > pq.date[1])) return false;
    if (pq.acc.length) { const d = accDigits(db, t); if (!pq.acc.every(x => d.includes(x))) return false; }
    for (const n of pq.num) {
      const okAmt = Math.abs(a - n) < 1 || Math.abs(ap - n) < 1 || Math.floor(a) === n;
      const okAcc = String(n).length >= 4 && accDigits(db, t).includes(String(n));
      const okTxt = hay.includes(String(n));
      if (!okAmt && !okAcc && !okTxt) return false;
    }
    return pq.text.every(w => hay.includes(w));
  }

  // ---------- stałe koszty i wpływy: wykrywanie + ręczne ----------
  const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const addM = (m, k) => { const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - 1 + k, 1); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); };
  const fixedKey = t => t.cpAcc ? 'acc:' + t.cpAcc + (t.amount < 0 ? '-' : '+') : 'mer:' + (merchantKey(t) || norm(label(t)).split(' ').slice(0, 3).join(' ')) + (t.amount < 0 ? '-' : '+');
  // zwykłe zakupy (sklep, paliwo, apteka) wracają co miesiąc, ale to nie rachunek: sam uznaję je za stałe tylko przy tej samej kwocie (np. karnet)
  const CODZIENNE = /jedzen|spozyw|zakup|restaur|kawiar|transport|paliw|zdrow|aptek|kosmet|ubran|gotowk|prezent|rozryw|podroz|dzieci|zwierz/;
  function detectFixed(db, asOf) {
    asOf = asOf || new Date().toISOString().slice(0, 10);
    const cur = asOf.slice(0, 7), from = addM(cur, -6) + '-01', g = {};
    for (const t of Object.values(db.tx)) {
      if (t.deleted || t.xfer || t.date < from || t.date > asOf) continue;
      const k = kindOf(db, t.cat); if (k === 'tr' || k === 'sav') continue;
      if (t.amount > 0 && k === 'exp') continue;
      if ((taxCatType(db, t.cat) && (taxOfTx(db, t) || taxKind(t))) || taxFirm(db, t)) continue; // ZUS, PIT, VAT – zmienne kwoty, liczone osobno (taxAverages)
      const key = fixedKey(t), e = g[key] = g[key] || { key, txs: [] };
      e.txs.push(t);
    }
    const out = [];
    const near = (a, b) => Math.abs(a - b) <= Math.max(5, Math.max(a, b) * 0.05);
    for (const e of Object.values(g)) {
      const byM = {};
      for (const t of e.txs) (byM[t.date.slice(0, 7)] = byM[t.date.slice(0, 7)] || []).push(t); // rachunki zawsze po kalendarzu, także przy własnym dniu miesiąca
      const ms = Object.keys(byM).sort(), full = ms.filter(m => m < cur);
      if (full.length < 3) continue;
      const last4 = [1, 2, 3, 4].map(k => addM(cur, -k));
      if (last4.filter(m => byM[m]).length < 3) continue;
      // stała część = kwota, która powtarza się co miesiąc (np. rata); pozostałe płatności to dodatki (np. nadpłaty)
      const recent = full.slice(-4), cands = recent.flatMap(m => byM[m].map(t => Math.abs(pln(db, t))));
      let best = null;
      for (const v of cands) {
        const hit = recent.filter(m => byM[m].some(t => near(Math.abs(pln(db, t)), v))).length;
        if (!best || hit > best.hit || (hit === best.hit && v < best.v)) best = { v, hit };
      }
      let base, extras = 0, extraN = 0;
      if (best && best.hit >= 3) {
        const pick = m => { const xs = byM[m].map(t => Math.abs(pln(db, t))).filter(x => near(x, best.v)); return xs.length ? xs[xs.length - 1] : null; };
        const seq = full.map(pick).filter(x => x != null);
        base = seq;
        for (const m of recent) for (const t of byM[m]) { const x = Math.abs(pln(db, t)); if (!near(x, best.v)) { extras += x; extraN++; } }
      } else {
        if (Object.values(byM).some(a => a.length > 2)) continue;
        base = full.map(m => byM[m].reduce((s2, t) => s2 + Math.abs(pln(db, t)), 0));
      }
      const med = median(base); if (med < 5) continue;
      const dev = median(base.map(v => Math.abs(v - med))) / med;
      if (dev > 0.25) continue;                                     // kwoty zbyt zmienne – to nie jest stały koszt
      const lastT = e.txs.sort((x, y) => y.date.localeCompare(x.date))[0];
      const day = Math.round(median(e.txs.map(t => +t.date.slice(8, 10))));
      const amount = Math.round((best && best.hit >= 3 ? base[base.length - 1] : median(base.slice(-3))) * 100) / 100;
      const taSama = !extraN && base.slice(-3).every(v => Math.abs(v - med) <= Math.max(1, med * 0.01));
      const pyt = lastT.amount < 0 && lastT.scope !== 'firma' && !taSama && CODZIENNE.test(norm(lastT.cat));
      // zapłacone w tym miesiącu: kwota podobna do którejś z ostatnich (rachunek może powoli rosnąć); a gdy odbiorca dostaje zawsze jedną płatność w miesiącu, wystarczy ±50%
      const jedna = !extraN && recent.every(m => byM[m].length === 1), ost = base.slice(-3);
      const toTen = x => near(x, best.v) || ost.some(v => near(x, v)) || (jedna && x >= amount * 0.5 && x <= amount * 1.5);
      const paidThis = !!byM[cur] && (best && best.hit >= 3 ? byM[cur].some(t => toTen(Math.abs(pln(db, t)))) : true);
      out.push({ key: e.key, auto: true, name: label(lastT), cat: lastT.cat, scope: lastT.scope || 'prywatne', kind: lastT.amount > 0 ? 'inc' : 'exp',
        amount, day, every: 1, start: ms[0], months: full.length, last: lastT.date, lastAcc: lastT.acc, lastCp: digits(lastT.cpAcc), tk: taxKind(lastT), paidThis, dev,
        extraAvg: extraN ? Math.round(extras / recent.length) : 0, extraN, pyt });
    }
    return out;
  }
  // lista stałych: wykryte (z Twoimi poprawkami) + dopisane ręcznie; off = wyłączone
  // podatki i ZUS firmy rozpoznawane po kategorii (np. „Firma: ZUS”, „Firma podatek PIT”, „Firma: VAT”)
  function taxCatType(db, cat) {
    const c = catOf(db, cat); if (!c || c.kind !== 'exp' || (c.scope !== 'firma' && !/^firma/i.test(c.name))) return '';
    const n = norm(c.name); return /\bzus\b/.test(n) ? 'zus' : /\bpit\b|ryczalt|dochodow/.test(n) ? 'pit' : /\bvat\b/.test(n) ? 'vat' : '';
  }
  // rodzaj podatku dla transakcji; w kategorii wspólnej z księgowością (np. „Firma: ZUS i księgowość”) biuro rachunkowe nie jest składką
  function taxOfTx(db, t) {
    const k = taxCatType(db, t.cat); if (!k || !/ksiegow/.test(norm(t.cat))) return k;
    const r = taxKind(t); return r === 'us' ? '' : r;
  }
  // podatek firmy także wtedy, gdy przelew trafił do innej kategorii: poznaję go po rachunku albo tytule
  function taxFirm(db, t) {
    const k = taxOfTx(db, t); if (k) return k; if (t.amount >= 0 || t.xfer || !(t.scope === 'firma' || accType(db, t.acc) === 'business')) return '';
    const r = taxKind(t); if (r === 'us' || !r) return '';
    return r === 'pit' && digits(t.cpAcc).slice(2, 10) !== '10100071' && !/\bppe\b|ryczalt|\bpit\b/.test(norm((t.title || '') + ' ' + (t.cp || ''))) ? '' : r; // sama „zaliczka” może być dla dostawcy
  }
  // średnia miesięczna z n pełnych miesięcy przed asOf (tylko miesiące, w których są jakiekolwiek transakcje)
  function monthsWithData(db, from, to) { const ms = new Set(); for (const t of Object.values(db.tx)) if (!t.deleted && t.date >= from && t.date < to) ms.add(t.date.slice(0, 7)); return Math.max(1, ms.size); }
  function taxAverages(db, asOf, n) {
    n = n || 6; const cur = asOf.slice(0, 7) + '-01', from = addM(asOf.slice(0, 7), -n) + '-01', s = { zus: 0, pit: 0, vat: 0 };
    for (const t of Object.values(db.tx)) { if (t.deleted || t.xfer || t.date < from || t.date >= cur) continue; const k = taxFirm(db, t); if (k) s[k] -= pln(db, t); }
    const m = monthsWithData(db, from, cur); return { zus: Math.max(0, s.zus / m), pit: Math.max(0, s.pit / m), vat: Math.max(0, s.vat / m), months: m };
  }
  // przeciętne wypłaty z firmy na konta prywatne (przelewy firmowe → bieżące prywatne, netto)
  function drawAverage(db, asOf, n) {
    n = n || 6; const cur = asOf.slice(0, 7) + '-01', from = addM(asOf.slice(0, 7), -n) + '-01'; let v = 0;
    for (const t of Object.values(db.tx)) if (!t.deleted && t.xfer && t.xfer.type === 'business' && accType(db, t.acc) === 'personal' && t.date >= from && t.date < cur) v += pln(db, t);
    return Math.max(0, v / monthsWithData(db, from, cur));
  }
  // propozycja czeka na odpowiedź, dopóki ktoś jej nie potwierdzi, nie poprawi albo nie połączy z kredytem lub licznikiem
  function doPytania(db, f) {
    if (!f.pyt) return false; const o = (db.fixed || {})[f.key]; if (o && (!o.bezOdp || o.deleted)) return false;
    return !Object.values(db.loans || {}).some(l => !l.deleted && l.key === f.key) && !Object.values(db.meters || {}).some(x => !x.deleted && x.fixKey === f.key);
  }
  const fixedAsk = (db, asOf) => detectFixed(db, asOf).filter(f => doPytania(db, f)).sort((a, b) => b.amount - a.amount);
  function fixedList(db, asOf) {
    const ov = db.fixed || {}, res = [];
    for (const f of detectFixed(db, asOf)) { if (doPytania(db, f)) continue; const o = ov[f.key]; if (o && o.deleted) continue; res.push(o ? { ...f, ...o, auto: true, key: f.key, paidThis: f.paidThis, last: f.last, lastAcc: f.lastAcc, lastCp: f.lastCp, tk: f.tk } : f); }
    for (const o of Object.values(ov)) if (o.manual && !o.deleted && !(o.raz && o.start < addM((asOf || new Date().toISOString()).slice(0, 7), -1))) res.push({ ...o, auto: false });
    return res.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'inc' ? 1 : -1) || a.day - b.day || a.name.localeCompare(b.name));
  }
  // raz: rachunek jednorazowy, tylko w miesiącu f.start
  const dueIn = (f, m) => { if (f.raz) return m === f.start; const k = Math.max(1, f.every || 1); if (!f.start) return k === 1; const d = (+m.slice(0, 4) - +f.start.slice(0, 4)) * 12 + (+m.slice(5, 7) - +f.start.slice(5, 7)); return d >= 0 && d % k === 0; };
  const dayIn = (m, d) => { const last = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate(); return m + '-' + pad2(Math.min(d, last)); };
  const workday = iso => { const d = new Date(iso + 'T12:00'); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); };
  // termin płatności f w miesiącu rozliczeniowym m albo ''
  const terminM = (f, m) => { const [od, kon] = cycRange(m); for (const mm of [m, addM(m, 1)]) { const d = dayIn(mm, f.day || 1); if (d >= od && d <= kon && dueIn(f, mm)) return d; } return ''; };
  // do którego dnia sięgają wyciągi z kont firmowych albo bieżących prywatnych
  function stmtDay(db, biz) { let m = ''; for (const t of Object.values(db.tx)) if (!t.deleted && t.src !== 'manual' && t.date > m && accType(db, t.acc) === (biz ? 'business' : 'personal')) m = t.date; return m; }
  // „Opłacone” zaznaczone, a wyciąg sięga już kilka dni dalej: pieniądze zeszły z konta, choć przelewu nie rozpoznałem
  const rozliczone = (db, k, date, stm) => { const z = ((db.settings || {}).oplacone || {})[k + '|' + date]; if (!z) return false; const d = new Date(z + 3 * 864e5); return stm >= d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  // stałe płatności po terminie (do 31 dni wstecz), których nie ma na wyciągu. Dodane ręcznie tylko wtedy, gdy są jednorazowe
  // albo zaznaczono, że jeszcze nie zapłacone (niezapl = miesiąc), bo nie da się ich powiązać z przelewem. Bez wpływów – spóźniona wypłata nie może powiększać wolnych środków.
  function lateFixed(db, asOf, list) {
    const back = n => { const x = new Date(asOf + 'T12:00'); x.setDate(x.getDate() - n); return x.toISOString().slice(0, 10); };
    const minus20 = d => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() - 20); return x.toISOString().slice(0, 10); };
    const paid = {}, from = back(31), since = back(62), out = [], stm = [stmtDay(db), stmtDay(db, true)];
    for (const t of Object.values(db.tx)) if (!t.deleted && t.date <= asOf && t.date >= since) (paid[fixedKey(t)] = paid[fixedKey(t)] || []).push(t.date);
    for (const f of list || fixedList(db, asOf)) {
      if (f.off || f.kind === 'inc') continue;
      for (const m of [addM(asOf.slice(0, 7), -1), asOf.slice(0, 7)]) {
        const date = dayIn(m, f.day || 1);
        if (!dueIn(f, m) || date >= asOf || date < from) continue;
        if (!f.auto) { if ((f.raz || f.niezapl === m) && !rozliczone(db, f.key, date, stm[f.scope === 'firma' ? 1 : 0])) out.push({ f, date }); continue; }
        if ((paid[f.key] || []).some(d => d.slice(0, 7) === m || d > minus20(date))) continue;
        out.push({ f, date });
      }
    }
    return out;
  }
  // niezapłacone stałe płatności do dnia endIso: najpierw po terminie, potem nadchodzące. Z tej samej listy korzysta prognoza
  function fixedDue(db, asOf, endIso, fxl) {
    const m0 = asOf.slice(0, 7), out = [], byKey = {}, od = dAdd(asOf, -60), stm = [stmtDay(db), stmtDay(db, true)];
    for (const t of Object.values(db.tx)) if (!t.deleted && t.date <= asOf && t.date >= od) (byKey[fixedKey(t)] = byKey[fixedKey(t)] || []).push(t.date);
    for (const { f, date } of lateFixed(db, asOf, fxl)) out.push({ f, date, overdue: true });
    for (const f of fxl) {
      if (f.off) continue;
      for (let k = 0; k <= 2; k++) {
        const m = addM(m0, k), date = dayIn(m, f.day || 1);
        if (!dueIn(f, m) || date < asOf || date > endIso || (m === m0 && f.paidThis)) continue;
        if ((byKey[f.key] || []).some(d => d > dAdd(date, -20))) continue; // zapłacone do 20 dni przed terminem
        if (!f.auto && rozliczone(db, f.key, date, stm[f.scope === 'firma' ? 1 : 0])) continue;
        out.push({ f, date });
      }
    }
    return out;
  }
  // terminy ZUS, PIT i VAT, za które jest przelew: każdy przelew należy do najbliższego terminu
  function taxDone(db, asOf, dues) { // dues: { zus: [daty], pit: […], vat: […] } rosnąco
    const pay = { zus: [], pit: [], vat: [], us: [] }, od = dAdd(asOf, -95), done = new Set(), dni = (a, b) => Math.abs(new Date(a) - new Date(b)) / 864e5;
    for (const t of Object.values(db.tx)) if (!t.deleted && !t.xfer && t.amount < 0 && t.date <= asOf && t.date >= od) { const k = taxOfTx(db, t) || taxKind(t); if (k) pay[k].push(t.date); }
    const bliski = (D, d) => D.reduce((b, x, i) => dni(x, d) < dni(D[b], d) ? i : b, 0);
    for (const ty of ['zus', 'pit', 'vat']) { const D = dues[ty] || [], pier = {}; for (const d of pay[ty].sort()) { if (!D.length) break; let i = bliski(D, d);
      if (pier[i] && dni(pier[i], d) > 5 && D[i + 1] && d > dAdd(D[i + 1], -20)) i++; // ten termin już zapłacony, więc to wpłata na następny
      if (d <= dAdd(D[i], -20)) continue; pier[i] = pier[i] || d; done.add(ty + D[i]); } }
    // przelew do urzędu bez opisu: PIT albo VAT, którego jeszcze brakuje
    for (const d of pay.us.sort()) { const x = ['pit', 'vat'].flatMap(ty => (dues[ty] || []).map(D => ({ ty, D }))).filter(x => !done.has(x.ty + x.D) && dni(x.D, d) <= 15).sort((a, b) => dni(a.D, d) - dni(b.D, d))[0]; if (x) done.add(x.ty + x.D); }
    return done;
  }
  // nadchodzące płatności (stałe + terminy firmowe) w oknie dni; niezapłacone po terminie mają overdue: true
  function upcoming(db, asOf, days) {
    asOf = asOf || new Date().toISOString().slice(0, 10); days = days || 45;
    const end = new Date(asOf + 'T12:00'); end.setDate(end.getDate() + days); const endIso = end.toISOString().slice(0, 10);
    const out = [], m0 = asOf.slice(0, 7), shift = (d, n) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
    for (const { f, date, overdue } of fixedDue(db, asOf, endIso, fixedList(db, asOf))) out.push({ date, name: f.name, amount: f.amount, kind: f.kind, cat: f.cat, scope: f.scope, src: 'fixed', key: f.key, ...(overdue ? { overdue: true } : {}), ...(f.auto ? {} : { recz: true }) });
    const stF = stmtDay(db, true);
    const tax = (db.settings || {}).taxDates, ifTax = db.infakt && db.infakt.tax && Object.keys(db.infakt.tax).length ? Object.values(matchTaxes(db)) : [];
    // kwota 0 za miesiąc, który jeszcze trwa, to nie „nic do zapłaty” – inFakt jeszcze nie policzył, więc zostaje mój szacunek
    const covered = new Set(ifTax.filter(x => x.state !== 'open').map(x => x.type + ':' + (x.due || '').slice(0, 7)));
    for (const x of ifTax) {
      if (!x.due || x.due > endIso || x.state === 'zero' || x.state === 'open') continue;
      const done = x.state === 'paid' || x.state === 'paidInfakt' || (x.state === 'diff' && x.paid);
      if (done) continue; // zapłacone – nie pokazuję w najbliższych
      if (x.due < addM(m0, -2) + '-01' || rozliczone(db, x.name, x.due, stF)) continue;
      out.push({ date: x.due, name: x.name, amount: x.amount, src: 'infakt', kind: 'exp', scope: 'firma', state: x.state, overdue: x.due < asOf && !done, txDate: x.txDate, txAmount: x.txAmount, type: x.type });
    }
    if (!tax || tax.on !== false) {
      const avg = taxAverages(db, asOf, 6), dues = d => [-3, -2, -1, 0, 1, 2, 3].map(k => workday(dayIn(addM(m0, k), d))), done = taxDone(db, asOf, { zus: dues(20), pit: dues(20), vat: dues(25) });
      for (let k = -1; k <= 2; k++) {
        const m = addM(m0, k), pm0 = addM(m, -1), pm = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'][+pm0.slice(5) - 1] + ' ' + pm0.slice(0, 4);
        const items = [[20, 'ZUS – składki za ' + pm], [20, 'PIT – ryczałt za ' + pm]];
        if (!tax || tax.vat !== false) items.push([25, 'VAT (JPK_V7) za ' + pm]);
        for (const [d, name] of items) { const date = workday(dayIn(m, d)), ty = /^ZUS/.test(name) ? 'zus' : /^PIT/.test(name) ? 'pit' : 'vat';
          if (covered.has(ty + ':' + date.slice(0, 7))) continue;
          if (date > endIso || done.has(ty + date) || rozliczone(db, name, date, stF)) continue;
          const est = ty === 'vat' ? vatEstimate(db, pm0) : null;
          // po terminie zostaje na liście, dopóki nie zobaczę przelewu (do 31 dni) – ale tylko podatek, który naprawdę płacisz
          const po = date < asOf; if (po && (date < shift(asOf, -31) || !(est ? est.due > 0 : avg[ty] > 0.5))) continue;
          out.push({ date, name, src: est ? 'est' : 'tax', kind: 'exp', scope: 'firma', amount: est ? Math.max(0, est.due) : undefined, est, type: ty, sr: est ? 0 : Math.round(avg[ty] || 0), ...(po ? { overdue: true } : {}) }); }
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || (a.src === 'tax' ? -1 : 1));
  }

  // ---------- prognoza ----------
  // historia miesięcznych sum kategorii (pełne miesiące przed m)
  function catHistory(db, m, n, view) {
    const all = Object.values(db.tx).filter(t => !t.deleted), res = {};
    for (let k = 1; k <= n; k++) {
      const mm = addM(m, -k), txs = all.filter(t => month(t) === mm && inView(db, t, view));
      if (!txs.length) continue;
      const s = summary(db, txs, 'cash', view || 'all');
      for (const [c, v] of Object.entries(s.cats)) (res[c] = res[c] || { exp: Array(n).fill(0), kind: 'exp' }).exp[k - 1] = v;
      for (const [c, v] of Object.entries(s.incCats)) (res[c] = res[c] || { exp: Array(n).fill(0), kind: 'inc' }).exp[k - 1] = v;
      res.__months = (res.__months || 0) + 1;
    }
    return res;
  }
  // m = miesiąc prognozy, asOf = dzisiaj; zwraca wiersze kategorii z plan / wydane / prognoza
  function forecastMonth(db, m, asOf, view) {
    view = view || 'all'; asOf = asOf || new Date().toISOString().slice(0, 10);
    const n = 6, h = catHistory(db, m, n, view), nMonths = h.__months || 0; delete h.__months;
    const txs = Object.values(db.tx).filter(t => !t.deleted && month(t) === m && t.date <= asOf && inView(db, t, view));
    const act = summary(db, txs, 'cash', view);
    const curM = cycM(asOf), past = m < curM, future = m > curM, [od, kon] = cycRange(m), dni = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5) + 1;
    const frac = past ? 1 : future ? 0 : Math.min(1, dni(od, asOf) / dni(od, kon));
    const fx = fixedList(db, asOf).filter(f => !f.off && terminM(f, m) && (view === 'all' || f.scope === view));
    const czeka = new Set(m === curM ? fixedDue(db, asOf, kon, fx).map(x => x.f.key + '|' + x.date) : []), stm = [stmtDay(db), stmtDay(db, true)];
    const rows = {};
    const row = (c, kind) => rows[c] = rows[c] || { cat: c, kind, est: 0, actual: 0, fixed: 0, fixedLeft: 0, raz: 0, budget: null };
    for (const [c, e] of Object.entries(h)) { const vals = e.exp.slice(0, Math.max(nMonths, 1)); row(c, e.kind).est = Math.round(median(vals)); }
    const hFrom = cycRange(addM(m, -n))[0], hTo = cycRange(addM(m, -1))[1], cnt = {};
    for (const t of Object.values(db.tx)) if (!t.deleted && !t.xfer && t.date >= hFrom && t.date <= hTo && (view === 'all' || t.scope === view)) cnt[t.cat] = (cnt[t.cat] || 0) + 1;
    for (const [c, v] of Object.entries(act.cats)) row(c, 'exp').actual = v;
    for (const [c, v] of Object.entries(act.incCats)) row(c, 'inc').actual = v;
    for (const f of fx) {
      const r = row(f.cat, f.kind), due = terminM(f, m), left = future || czeka.has(f.key + '|' + due);
      if (f.raz) { if (left) r.raz += f.amount; continue; } // jednorazowy: dochodzi do zwykłych wydatków, nie zastępuje ich
      // dodany ręcznie, termin minął i wyciąg go obejmuje, a w kategorii nie ma takiej kwoty: nie dopisuję wydatku, którego nigdzie nie widać
      if (!f.auto && f.kind !== 'inc' && m === curM && !left && stm[f.scope === 'firma' ? 1 : 0] > due && r.actual < f.amount * 0.9) continue;
      r.fixed += f.amount; if (left) r.fixedLeft += f.amount;
    }
    for (const [c, b] of Object.entries(db.budgets || {})) if (b && b.amt > 0 && !b.deleted && (rows[c] || catOf(db, c))) { const r = row(c, kindOf(db, c)); r.budget = b.amt; }
    for (const r of Object.values(rows)) {
      r.plan = r.budget != null ? r.budget : Math.max(r.est, r.fixed) + r.raz;
      const varEst = Math.max(0, r.est - r.fixed), varAct = Math.max(0, r.actual - (r.fixed - r.fixedLeft));
      const lump = r.kind === 'inc' || (cnt[r.cat] || 0) / Math.max(nMonths, 1) <= 2.5;   // płatność raz w miesiącu (wypłata, spłata karty)
      if (past) r.proj = r.actual;
      else if (lump) r.proj = Math.round(r.actual >= varEst * 0.6 + (r.fixed - r.fixedLeft) && r.actual > 0 ? r.actual + r.fixedLeft : Math.max(r.actual, r.est, r.fixed));
      else if (!frac) r.proj = Math.round(Math.max(r.actual, 0) + r.fixedLeft + varEst);
      else { const pace = varAct / frac, projVar = Math.max(varAct, frac * pace + (1 - frac) * varEst); r.proj = Math.round(r.actual + r.fixedLeft + projVar - varAct); }
      if (!past) r.proj += Math.round(r.raz);
      r.left = r.plan - r.actual;
      r.usage = r.plan > 0 ? r.actual / r.plan : null;
    }
    const list = Object.values(rows).filter(r => r.est || r.actual || r.fixed || r.raz || r.budget != null);
    const tot = k => list.filter(r => r.kind === k).reduce((a, r) => ({ plan: a.plan + r.plan, actual: a.actual + r.actual, proj: a.proj + r.proj }), { plan: 0, actual: 0, proj: 0 });
    return { m, frac, months: nMonths, rows: list.sort((a, b) => b.plan - a.plan || b.actual - a.actual), exp: tot('exp'), inc: tot('inc'), sav: act.sav };
  }
  // prognoza na kolejne miesiące: szacunek z mediany + stałe
  function forecastRange(db, asOf, k, view) {
    asOf = asOf || new Date().toISOString().slice(0, 10);
    const out = [], m0 = cycM(asOf);
    for (let i = 0; i < k; i++) {
      const m = addM(m0, i), f = forecastMonth(db, i === 0 ? m : m0, asOf, view);
      if (i === 0) { out.push({ m, inc: f.inc.proj, exp: f.exp.proj, cur: true }); continue; }
      const fa = fixedList(db, asOf).filter(x => !x.off && (view === 'all' || !view || x.scope === view)), fx = fa.filter(x => !x.raz), jest = {};
      let inc = 0, exp = 0;
      for (const r of f.rows) {
        jest[r.cat] = r;
        const fixedNow = fx.filter(x => x.cat === r.cat && terminM(x, m0)).reduce((a, x) => a + x.amount, 0);
        const fixedThen = fx.filter(x => x.cat === r.cat && terminM(x, m)).reduce((a, x) => a + x.amount, 0);
        const base = r.budget != null ? r.budget : Math.max(r.est - fixedNow, 0) + fixedThen;
        if (r.kind === 'inc') inc += base; else exp += base;
      }
      // jednorazowe i takie, których kategorii nie ma jeszcze w tym miesiącu
      for (const x of fa) { const r = jest[x.cat]; if ((x.raz ? r && r.budget != null : r) || !terminM(x, m)) continue; if (x.kind === 'inc') inc += x.amount; else exp += x.amount; }
      out.push({ m, inc: Math.round(inc), exp: Math.round(exp) });
    }
    for (const r of out) r.left = r.inc - r.exp;
    return out;
  }

  // ---------- prognoza długoterminowa: oszczędności i kredyt ----------
  // Punkt startowy z ostatnich 12 pełnych miesięcy (widok prywatny): średnie wpływy i wydatki BEZ rat kredytów
  // (raty liczone osobno z zakładki Kredyt), oszczędności = salda kont oszczędnościowych, inwestycji i celów.
  function scenarioBase(db, asOf, n) {
    asOf = asOf || new Date().toISOString().slice(0, 10); n = n || 12;
    const m0 = asOf.slice(0, 7), from = addM(m0, -n) + '-01', to = m0 + '-01';
    const txs = Object.values(db.tx).filter(t => !t.deleted && t.date >= from && t.date < to && inView(db, t, 'prywatne'));
    const months = Math.min(n, monthsWithData(db, from, to));
    const loans = Object.values(db.loans || {}).filter(l => !l.deleted);
    const keys = new Set(loans.flatMap(l => [l.key, ...(l.extraKeys || [])]).filter(Boolean));
    const s = summary(db, txs, 'cash', 'prywatne');
    let loanPaid = 0; for (const t of txs) if (!t.xfer && keys.has(fixedKey(t)) && kindOf(db, t.cat) === 'exp') loanPaid -= contrib(db, t, 'cash', 'prywatne');
    const L = loans.map(l => { const r = loanSim(db, l, asOf); return { id: l.id, name: l.name || 'Kredyt', bal: Math.max(0, r.bal || 0), inst: r.inst || 0, rate: r.rateNow != null ? +r.rateNow : +l.rate || 0, endM: r.endM }; }).filter(l => l.bal > 0);
    const savStart = accBalances(db, asOf).filter(x => ['savings', 'invest', 'goal'].includes(x.o.type)).reduce((a, x) => a + (x.pl || 0), 0);
    return { months, from, to, inc: s.inc / months, exp: Math.max(0, (s.exp + s.over - loanPaid) / months), loanAvg: loanPaid / months, savAvg: s.sav / months, savStart: Math.round(savStart), loans: L };
  }
  // Symulacja miesiąc po miesiącu. share – część nadwyżki (wpływy − wydatki − raty) na nadpłatę kredytów (najpierw najwyżej oprocentowany);
  // nadpłata skraca okres (rata bez zmian), po spłacie kredytu cała nadwyżka idzie na oszczędności. events: [{ m:'2027-06', amt:-40000 }]
  function scenarioRun(p) {
    const loans = (p.loans || []).map(l => ({ ...l, bal: +l.bal || 0 })), out = [], ev = {};
    for (const e of p.events || []) if (e && e.m && +e.amt) ev[e.m] = (ev[e.m] || 0) + +e.amt;
    let sav = +p.sav0 || 0, payoff = null, intTot = 0, overTot = 0;
    const share = Math.min(1, Math.max(0, +p.share || 0)), months = Math.max(1, +p.months || 12);
    if (!loans.some(l => l.bal > 0.5)) payoff = p.start;
    for (let i = 0; i < months; i++) {
      const m = addM(p.start, i), inc = (+p.inc || 0) * Math.pow(1 + (+p.grow || 0) / 100, i / 12), exp = (+p.exp || 0) * Math.pow(1 + (+p.infl || 0) / 100, i / 12);
      let inst = 0, interest = 0;
      for (const l of loans) { if (l.bal <= 0.005) continue; const it = l.bal * (+l.rate || 0) / 1200, pay = Math.min(+l.inst || 0, l.bal + it); l.bal = l.bal + it - pay; inst += pay; interest += it; }
      const surplus = inc - exp - inst;
      let over = 0;
      // przy ujemnych oszczędnościach nadwyżka najpierw je odbudowuje
      if (surplus > 0 && share > 0 && sav >= 0) { let rest = surplus * share; for (const l of loans.filter(x => x.bal > 0.005).sort((a, b) => (+b.rate || 0) - (+a.rate || 0))) { const x = Math.min(rest, l.bal); l.bal -= x; rest -= x; over += x; } }
      sav = sav * (1 + (+p.savRate || 0) / 1200) + surplus - over + (ev[m] || 0);
      const debt = loans.reduce((a, l) => a + Math.max(0, l.bal), 0);
      if (payoff == null && debt <= 0.5) payoff = m;
      intTot += interest; overTot += over;
      out.push({ m, inc, exp, inst, interest, surplus, over, ev: ev[m] || 0, sav, debt, net: sav - debt });
    }
    const last = out[out.length - 1];
    return { rows: out, payoff, interest: intTot, over: overTot, sav: last.sav, debt: last.debt, net: last.net, minSav: Math.min(...out.map(r => r.sav)) };
  }

  // ---------- liczniki mediów ----------
  // odczyty → zużycie w miesiącach (liniowo między odczytami)
  function meterMonthly(meter) {
    const rd = [...(meter.readings || [])].filter(r => r.date && isFinite(r.value)).sort((a, b) => a.date.localeCompare(b.date));
    const res = {};
    for (let i = 1; i < rd.length; i++) {
      const a = new Date(rd[i - 1].date + 'T12:00'), b = new Date(rd[i].date + 'T12:00'), days = Math.round((b - a) / 864e5);
      const used = rd[i].value - rd[i - 1].value; if (days <= 0 || used < 0) continue;
      const perDay = used / days;
      for (let d = new Date(a); d < b; d.setDate(d.getDate() + 1)) { const m = d.getFullYear() + '-' + pad2(d.getMonth() + 1); res[m] = (res[m] || 0) + perDay; }
    }
    return res;
  }
  function meterStats(meter, asOf) {
    asOf = asOf || new Date().toISOString().slice(0, 10);
    const rd = [...(meter.readings || [])].sort((a, b) => a.date.localeCompare(b.date)), mm = meterMonthly(meter);
    const last = rd[rd.length - 1] || null, prev = rd[rd.length - 2] || null;
    let perDay = null;
    if (last && prev) { const days = Math.round((new Date(last.date + 'T12:00') - new Date(prev.date + 'T12:00')) / 864e5); if (days > 0) perDay = (last.value - prev.value) / days; }
    const yAgo = addM(asOf.slice(0, 7), -12), months = Object.keys(mm).sort().filter(m => m > yAgo);
    const year = months.reduce((a, m) => a + mm[m], 0);
    return { last, prev, perDay, monthly: mm, year, yearCost: meter.price ? year * meter.price : null, monthCost: perDay != null && meter.price ? perDay * 30.4 * meter.price : null };
  }

  // ---------- inFakt: normalizacja danych z API (kwoty w groszach) ----------
  const gr = v => { if (v == null) return 0; if (typeof v === 'object') v = v.cents ?? v.amount_in_cents ?? v.value ?? v.amount ?? 0; const n = +v; return isFinite(n) ? n / 100 : 0; };
  const digits = s => String(s || '').replace(/[^0-9]/g, '');
  function normInfakt(raw) {
    const inv = {}, cost = {}, tax = {};
    for (const e of raw.invoices || []) {
      if (['proforma', 'fiscal_report', 'internal'].includes(e.kind) || e.status === 'draft') continue;
      const id = e.uuid || String(e.id);
      inv[id] = { id, number: e.number || '', kind: e.kind, status: e.status, date: e.invoice_date || '', sale: e.sale_date || e.invoice_date || '', due: e.payment_date || '', paidDate: e.paid_date || '',
        gross: gr(e.gross_price), net: gr(e.net_price), tax: gr(e.tax_price), left: e.left_to_pay != null ? gr(e.left_to_pay) : null, cur: e.currency || 'PLN',
        client: e.client_company_name || [e.client_first_name, e.client_last_name].filter(Boolean).join(' '), nip: digits(e.client_tax_code) };
    }
    for (const e of raw.costs || []) {
      if (e.kind && !['cost', 'document_scan'].includes(e.kind)) continue;
      const id = e.uuid || String(e.id), st = (e.statuses || []).map(x => x.symbol);
      cost[id] = { id, number: e.number || '', date: e.issue_date || '', due: e.due_date || '', gross: gr(e.gross_price), net: gr(e.net_price), tax: gr(e.tax_price), cur: e.currency || 'PLN',
        seller: e.seller_name || '', nip: digits(e.seller_tax_code), acc: digits(e.seller_bank_account), paid: st.includes('paid'), category: e.category || '', kind: e.kind || 'cost' };
    }
    const T = (type, e, amt) => { const id = type + '-' + (e.uuid || e.id); tax[id] = { id, type, symbol: e.symbol || '', period: e.period || '', periodName: e.period_name || '', due: e.payment_date || '',
      amount: amt, status: e.status || '', paid: e.status === 'paid' || (type === 'zus' && e.status === 'not_applicable') }; };
    for (const e of raw.zus || []) if (e.status !== 'not_applicable') T('zus', e, gr(e.sum_amount_price));
    for (const e of raw.pit || []) T('pit', e, gr(e.to_pay_price));
    for (const e of raw.vat || []) if (!e.correction_counter || !(raw.vat || []).some(o => o.period === e.period && (o.correction_counter || 0) > e.correction_counter)) T('vat', e, gr(e.tax_to_pay_price ?? e.to_pay_price));
    return { inv, cost, tax };
  }
  // szacunek VAT za miesiąc z faktur: VAT należny (sprzedaż) − VAT naliczony (koszty)
  function vatEstimate(db, m) {
    const ifk = db.infakt || {}; if (!ifk.inv) return null;
    const out = Object.values(ifk.inv).filter(i => (i.sale || i.date).slice(0, 7) === m && i.cur === 'PLN').reduce((a, i) => a + (i.tax || 0), 0);
    const inn = Object.values(ifk.cost || {}).filter(c => (c.date || '').slice(0, 7) === m && c.cur === 'PLN').reduce((a, c) => a + (c.tax || 0), 0);
    return { due: Math.round((out - inn) * 100) / 100, out, inn };
  }
  const TAXN = { zus: 'ZUS – składki', pit: 'Podatek – ryczałt', vat: 'VAT' };
  const taxName = x => (x.type === 'pit' && x.symbol && x.symbol !== 'PPE' ? 'Podatek – ' + x.symbol : TAXN[x.type]) + (x.periodName ? ' za ' + x.periodName.toLowerCase() : '');
  const dAdd = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  // rozpoznanie przelewów podatkowych: rachunek ZUS (6000 0002…), mikrorachunek US (1010 0071…), tytuł
  function taxKind(t) {
    const d = digits(t.cpAcc), bank = d.length >= 10 ? d.slice(2, 10) : '', txt = norm((t.title || '') + ' ' + (t.cp || ''));
    if (bank === '60000002' || /\bzus\b|zaklad ubezpieczen spol/.test(txt)) return 'zus';
    if (/\bppe\b|ryczalt|\bpit\b|zaliczk/.test(txt)) return 'pit';
    if (/\bvat ?7\b|jpk|\bvat\b.*(urzad|us\b|deklar)/.test(txt)) return 'vat';
    if (bank === '10100071') return 'us';
    return '';
  }
  // dla każdego zobowiązania z inFaktu: czy jest przelew na wyciągu
  function matchTaxes(db) {
    const ifk = db.infakt || {}, items = Object.values(ifk.tax || {}), out = {};
    const cand = Object.values(db.tx).filter(t => !t.deleted && !t.xfer && t.amount < 0).map(t => ({ t, k: taxKind(t), v: -pln(db, t) })).filter(c => c.k);
    const used = new Set();
    for (const x of items.sort((a, b) => a.due.localeCompare(b.due))) {
      const from = x.period || dAdd(x.due, -40), to = dAdd(x.due || from, 25);
      const pool = cand.filter(c => !used.has(c.t.id) && c.t.date >= from && c.t.date <= to && (c.k === x.type || (c.k === 'us' && x.type !== 'zus')));
      let m = pool.find(c => Math.abs(c.v - x.amount) < 0.015) || pool.find(c => Math.abs(c.v - x.amount) <= 1);
      let st;
      if (m) { used.add(m.t.id); st = 'paid'; }
      else if (x.amount < 0.01) st = (x.due || '').slice(0, 7) > new Date().toISOString().slice(0, 7) ? 'open' : 'zero'; // miesiąc jeszcze trwa: inFakt pokazuje 0, bo nie policzył podatku
      else { m = pool.find(c => c.k === x.type); if (m) { used.add(m.t.id); st = 'diff'; } else st = x.paid ? 'paidInfakt' : 'missing'; }
      out[x.id] = { ...x, name: taxName(x), state: st, tx: m ? m.t.id : null, txAmount: m ? m.v : null, txDate: m ? m.t.date : null };
    }
    return out;
  }
  // faktury sprzedaży ↔ wpływy: numer w tytule, potem kwota (brutto albo netto przy podzielonej płatności) + klient
  const invKey = s => norm(s).replace(/[^a-z0-9]/g, '');
  function matchInvoices(db) {
    const ifk = db.infakt || {}, invs = Object.values(ifk.inv || {}), byTx = {}, byInv = {};
    const inc = Object.values(db.tx).filter(t => !t.deleted && !t.xfer && t.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
    const ks = invs.map(i => ({ i, k: invKey(i.number) })).filter(x => x.k.length >= 4);
    const add = (t, i, how) => { (byTx[t.id] = byTx[t.id] || []).push({ id: i.id, number: i.number, how }); (byInv[i.id] = byInv[i.id] || []).push({ tx: t.id, date: t.date, amount: pln(db, t), how }); };
    const left = new Set(inc.map(t => t.id));
    for (const t of inc) {   // 1) numer faktury w tytule przelewu
      const hay = invKey(t.title + ' ' + (t.note || ''));
      const hit = ks.filter(x => hay.includes(x.k)).sort((a, b) => b.k.length - a.k.length)[0];
      if (hit) { add(t, hit.i, 'numer'); left.delete(t.id); }
    }
    for (const i of invs) {  // 2) kwota + klient/termin
      if (byInv[i.id]) continue;
      const amts = [i.gross, i.gross - i.tax, i.tax].filter(v => v > 0);
      const nameW = norm(i.client).split(' ').filter(w => w.length > 3).slice(0, 2);
      const c = inc.filter(t => left.has(t.id) && t.date >= dAdd(i.date || '2000-01-01', -5) && t.date <= dAdd(i.due || i.date || '2100-01-01', 90))
        .map(t => ({ t, a: amts.findIndex(v => Math.abs(pln(db, t) - v) < 0.015), nm: nameW.length && nameW.some(w => norm(t.cp + ' ' + t.title).includes(w)), nip: i.nip && digits(t.title).includes(i.nip) }))
        .filter(x => x.a >= 0 && (x.nm || x.nip || x.a === 0));
      const best = c.sort((p, q) => ((q.nm || q.nip) ? 1 : 0) - ((p.nm || p.nip) ? 1 : 0) || p.a - q.a)[0];
      if (best) {
        add(best.t, i, 'kwota'); left.delete(best.t.id);
        if (best.a === 1) { const v = c.find(x => x.a === 2 && x.t.id !== best.t.id); if (v) { add(v.t, i, 'VAT'); left.delete(v.t.id); } }   // netto + VAT osobno (MPP)
        if (best.a === 2) { const n = c.find(x => x.a === 1 && x.t.id !== best.t.id); if (n) { add(n.t, i, 'kwota'); left.delete(n.t.id); } }
      }
    }
    const list = invs.map(i => {
      const pays = byInv[i.id] || [], got = pays.reduce((a, p) => a + p.amount, 0);
      const paidBank = got >= i.gross - 0.02 || (pays.some(p => p.how === 'numer') && got >= i.gross - i.tax - 0.02);
      return { ...i, pays, got, paidBank, paidInfakt: i.status === 'paid' || !!i.paidDate };
    }).sort((a, b) => b.date.localeCompare(a.date));
    return { byTx, list };
  }
  // wydatki firmowe bez dokumentu kosztowego w inFakcie
  function missingCosts(db, from) {
    const ifk = db.infakt || {}, costs = Object.values(ifk.cost || {}), usedC = new Set(), res = [];
    if (!costs.length && !ifk.fetched) return [];
    from = from || (ifk.costFrom || '');
    const exps = Object.values(db.tx).filter(t => !t.deleted && !t.xfer && t.amount < 0 && t.scope === 'firma' && !t.noInv && t.date >= from && kindOf(db, t.cat) === 'exp' && !taxKind(t))
      .sort((a, b) => b.date.localeCompare(a.date));
    for (const t of exps) {
      const v = -pln(db, t), cd = digits(t.cpAcc), txt = norm(t.cp + ' ' + t.title);
      const c = costs.filter(c => !usedC.has(c.id) && t.date >= dAdd(c.date || '2000-01-01', -10) && t.date <= dAdd(c.due || c.date || '2100-01-01', 60))
        .map(c => ({ c, amt: Math.abs(c.gross - v) < 0.015 ? 2 : Math.abs(c.gross - v) <= Math.max(1, v * 0.01) ? 1 : 0, acc: !!(c.acc && cd && c.acc.endsWith(cd.slice(-10))), nm: norm(c.seller).split(' ').filter(w => w.length > 3).slice(0, 2).some(w => txt.includes(w)) }))
        .filter(x => x.amt && (x.amt === 2 || x.acc || x.nm))
        .sort((a, b) => b.amt - a.amt || (b.acc + b.nm) - (a.acc + a.nm))[0];
      if (c) usedC.add(c.c.id); else res.push(t);
    }
    return res;
  }

  // ---------- szyfrowanie (AES-GCM, klucz z hasła przez PBKDF2) ----------
  const b64 = u8 => { let s = ''; for (const x of u8) s += String.fromCharCode(x); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  // liczba iteracji zapisana w pliku (stare pliki: 310 000); nowe klucze: 600 000 (zalecenie OWASP dla PBKDF2-SHA256)
  const KDF_IT = 600000, KDF_OLD = 310000;
  async function deriveKey(password, salt, it) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: it || KDF_IT, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encrypt(obj, key, salt, it) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
    const env = { app: 'domowe-finanse', v: 1, salt: b64(salt), iv: b64(iv), data: b64(new Uint8Array(data)) };
    if (it && it !== KDF_OLD) env.it = it;
    return JSON.stringify(env);
  }
  async function decrypt(text, password, keyCache) {
    const e = JSON.parse(text); const salt = unb64(e.salt), it = e.it || KDF_OLD;
    const key = keyCache && keyCache.salt === e.salt ? keyCache.key : await deriveKey(password, salt, it);
    let plain;
    try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(e.iv) }, key, unb64(e.data)); }
    catch (err) { throw new Error('Nieprawidłowe hasło. Sprawdź wielkie litery i polskie znaki.'); }
    return { db: JSON.parse(new TextDecoder().decode(plain)), key, salt, it };
  }


  // ---------- Splitwise ----------
  // Wydatki z jedną osobą (bez grupy). Kwoty w walucie wydatku; daty lokalne.
  const swNum = v => Math.round((parseFloat(v) || 0) * 100) / 100;
  const swDate = s => { if (!s) return ''; const d = new Date(s); return isNaN(d) ? String(s).slice(0, 10) : d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  function normSw(list, meId, friendId) {
    const out = {};
    for (const e of list || []) {
      const us = e.users || [], me = us.find(u => +(u.user_id ?? (u.user || {}).id) === +meId), her = us.find(u => +(u.user_id ?? (u.user || {}).id) === +friendId);
      if (!me || !her) continue;
      out[e.id] = { id: String(e.id), date: swDate(e.date), desc: e.description || '', cost: swNum(e.cost), cur: e.currency_code || 'PLN', pay: !!e.payment,
        del: !!e.deleted_at, cat: (e.category || {}).name || '', myPaid: swNum(me.paid_share), myOwed: swNum(me.owed_share), herPaid: swNum(her.paid_share), herOwed: swNum(her.owed_share),
        others: us.length > 2, upd: e.updated_at || e.created_at || '' };
    }
    return out;
  }
  const dayDiff = (a, b) => Math.round((new Date(a + 'T12:00') - new Date(b + 'T12:00')) / 864e5);
  const toks = s => norm(s).split(' ').filter(w => w.length > 2);
  const nameScore = (t, desc) => { const a = toks(desc); if (!a.length) return 0; const h = norm(label(t) + ' ' + (t.title || '') + ' ' + (t.cp || '')); return a.filter(w => h.includes(w)).length / a.length; };
  const swPln = (db, x, v) => x.cur === 'PLN' ? v : v * ((db.settings.rates || {})[x.cur] || 0);
  // szuka transakcji z banku pasującej do wydatku: kwota, data (bank księguje 0–5 dni później), nazwa
  function swFindBank(db, x, amount, sign, extra) {
    const v = swPln(db, x, amount);
    const c = Object.values(db.tx).filter(t => !t.deleted && !t.sw && Math.sign(t.amount) === sign && (!t.manual || (extra && extra(t)))
      && (t.cur === x.cur ? Math.abs(Math.abs(t.amount) - amount) < 0.015 : Math.abs(Math.abs(pln(db, t)) - v) <= Math.max(1, v * 0.03))
      && dayDiff(t.date, x.date) >= -2 && dayDiff(t.date, x.date) <= 6 && (!extra || extra(t) !== false));
    return c.map(t => ({ t, s: nameScore(t, x.desc) * 3 - Math.abs(dayDiff(t.date, x.date)) * 0.2 })).sort((a, b) => b.s - a.s)[0]?.t || null;
  }
  const SW_CATS = { 'Dining out': 'Restauracje', 'Groceries': 'Jedzenie', 'Food and drink': 'Jedzenie', 'Liquor': 'Jedzenie', 'Rent': 'Mieszkanie i media', 'Mortgage': 'Kredyty', 'Electricity': 'Mieszkanie i media', 'Heat/gas': 'Mieszkanie i media', 'Water': 'Mieszkanie i media', 'Utilities': 'Mieszkanie i media', 'TV/Phone/Internet': 'Subskrypcje', 'Household supplies': 'Zakupy', 'Furniture': 'Zakupy', 'Clothing': 'Zakupy', 'Electronics': 'Zakupy', 'Gifts': 'Prezenty i okazje', 'Medical expenses': 'Zdrowie i sport', 'Sports': 'Zdrowie i sport', 'Insurance': 'Ubezpieczenia', 'Taxes': 'Podatki i urzędy',
    'Gas/fuel': 'Transport i auto', 'Car': 'Transport i auto', 'Parking': 'Transport i auto', 'Taxi': 'Transport i auto', 'Bus/train': 'Transport i auto', 'Bicycle': 'Transport i auto', 'Plane': 'Podróże', 'Hotel': 'Podróże', 'Movies': 'Rozrywka', 'Music': 'Rozrywka', 'Games': 'Rozrywka', 'Entertainment': 'Rozrywka',
    // nazwy z polskiej wersji Splitwise (eksport CSV)
    'Artykuły spożywcze': 'Jedzenie', 'Jedzenie i picie': 'Jedzenie', 'Alkohol': 'Jedzenie', 'Jedzenie na mieście': 'Restauracje', 'Czynsz': 'Mieszkanie i media', 'Prąd': 'Mieszkanie i media',
    'Ogrzewanie/gaz': 'Mieszkanie i media', 'Woda': 'Mieszkanie i media', 'Media': 'Mieszkanie i media', 'Utrzymanie': 'Mieszkanie i media', 'Meble': 'Zakupy', 'Benzyna': 'Transport i auto',
    'Samochód': 'Transport i auto', 'Parking': 'Transport i auto', 'Taxi': 'Transport i auto', 'Autobus/pociąg': 'Transport i auto', 'Samolot': 'Podróże', 'Hotel': 'Podróże', 'Filmy': 'Rozrywka',
    'Muzyka': 'Rozrywka', 'Gry': 'Rozrywka', 'Rozrywka - Inne': 'Rozrywka', 'Sport': 'Zdrowie i sport', 'Opieka medyczna': 'Zdrowie i sport', 'Prezenty': 'Prezenty i okazje', 'Ubrania': 'Zakupy', 'Elektronika': 'Zakupy' };
  // kategoria dla korekty zbiorczej: zapamiętana dla opisu → reguły aplikacji → kategoria Splitwise; sure = czy pewna
  const swDescKey = d => norm(String(d || '').replace(/[\d.,\-–\/]+/g, ' ')).replace(/\s+/g, ' ').trim();
  // słowa kluczowe → kategorie (pierwsza istniejąca u Ciebie); kolejność ma znaczenie
  const SW_KEYS = [
    [/karm|weteryn|\bpies\b|\bpsa\b|psie|gryzak|smycz|kaganiec|kleszcz|piłecz|domek pędzl|worki pies|woreczki pies|szczeniak/i, ['Pies', 'Zwierzęta', 'Zwierzęta domowe', 'Inne wydatki']],
    [/\bbuty\b|koszul|kurtk|spodni|ubran|skarpet|gatki|płaszcz|sukien|bluz|zelando|zalando/i, ['Ubrania', 'Odzież', 'Zakupy']],
    [/sushi|restaur|obiad|kolacj|śniadani|burger|pizz|mc ?donald|\bmc\b|kawiarn|kebab|bistro|\bbar\b|piwko|prosecco|delikatnie|fat bob/i, ['Restauracje', 'Jedzenie na mieście']],
    [/szczepion|\bleki?\b|apte|recept|syrop|suplement|tabletk|dentyst|lekarz/i, ['Zdrowie', 'Zdrowie i sport']],
    [/prezent|kwiat|urodzin|wesel|panieńsk|kawalersk|parapetów|imienin|święta|świąteczn/i, ['Prezenty i okazje', 'Prezenty']],
    [/\bkino\b|teatr|stand ?up|escape|\bgra\b|\bgry\b|koncert|bilet|pubquiz|quiz|tańc|kręgl|gokart|kajak|wystaw|beksiński|deadpool|diuna|spa\b/i, ['Rozrywka']],
    [/benzyn|paliw|parking|\buber|\bbolt\b|taxi|autostrad|winiet|spryskiw|\bauto\b|samoch|myjni/i, ['Transport i auto', 'Transport']],
    [/\bloty?\b|hotel|nocleg|airbnb|booking|wakacj|teneryf|kreta|włochy|hiszpan|sycyli/i, ['Podróże']],
    [/multisport|siłown|basen|fitness/i, ['Zdrowie i sport', 'Sport']],
    [/chemi|płyn do|plyn do|prani|worki na|śmieci|zmywark|odkamien|papier|serwetk|ręczni|filtr|gąbk|proszek|kapsułk/i, ['Dom', 'Chemia', 'Dom i chemia', 'Zakupy']],
    [/kaw|herbat|zakup|spożyw|spozyw|pieczyw|warzyw|owoc|mleko|oliw|lidl|biedr|selgros|carre?f|auchan|stokrot|żabk|zabk|dino|kaufland|netto|piekarn|pasta\b|alkohol|wino|whisky|gin\b/i, ['Jedzenie']],
    [/ikea|mebl|allegro|przedłużacz|wieszak|listw|ledy|lamp|rurki|ostrza|patelni|castorama|leroy|obi\b|zasłon|tablic|magnes|śmietnik|pojemnik|forma do/i, ['Dom', 'Zakupy']],
    [/ubezpiecz/i, ['Ubezpieczenia']], [/czynsz/i, ['Mieszkanie i media']]
  ];
  const catByName = (db, names) => { for (const n of names) { const r = resolve(db, n), c = catOf(db, r) || (db.categories || []).find(c => norm(c.name) === norm(n)); if (c && c.kind === 'exp') return c.name; } return null; };
  // kategoria dla wpisu ze Splitwise: zapamiętana dla opisu → reguły aplikacji → słowa kluczowe → kategoria ze Splitwise; sure = bez pytania
  function swGuessCat(db, x) {
    const mem = (((db.settings || {}).sw || {}).corrCat || {})[swDescKey(x.desc)];
    if (mem && catOf(db, mem)) return { cat: mem, sure: true };
    try { const r = categorize({ title: x.desc, cp: '', cpAcc: '', amount: -x.cost, acc: 'manual-partner' }, db); if (r.by !== 'fallback' && kindOf(db, r.cat) === 'exp') return { cat: r.cat, sure: true }; } catch (e) {}
    for (const [re, names] of SW_KEYS) if (re.test(x.desc || '')) { const c = catByName(db, names); if (c) return { cat: c, sure: false }; }
    const m = SW_CATS[x.cat]; if (m && catOf(db, resolve(db, m))) return { cat: resolve(db, m), sure: false };
    return { cat: resolve(db, 'Inne wydatki'), sure: false };
  }
  // zapamiętuje kategorię dla opisu i stosuje ją do wszystkich niezatwierdzonych wpisów ze Splitwise o tym opisie
  function swSetCat(db, desc, cat) {
    const s = db.settings.sw = db.settings.sw || {}, k = swDescKey(desc); if (!k) return 0;
    s.corrCat = { ...(s.corrCat || {}), [k]: cat }; s.upd = Date.now(); db.settings.upd = Date.now();
    const items = (db.sw || {}).items || {}; let n = 0;
    for (const t of Object.values(db.tx)) if (!t.deleted && t.by === 'sw' && (t.swCorr || t.payer === 'partner') && !t.ok && swDescKey((items[t.sw] || {}).desc || t.title) === k) { t.cat = cat; t.ok = true; t.swAuto = false; t.upd = Date.now(); n++; }
    return n;
  }
  // korekta zbiorcza: wpis „+ część drugiej osoby” w kategorii wydatku – zmniejsza Twoje koszty bez wskazywania transakcji
  function swCorrection(db, x, cat, auto) {
    if (!db.accounts['manual-sw']) db.accounts['manual-sw'] = { id: 'manual-sw', bank: 'Ręczne', name: 'Splitwise – korekty', cur: 'PLN', scope: 'prywatne' };
    const g = cat ? { cat, sure: true } : swGuessCat(db, x), now = Date.now(), id = 'm' + now.toString(36) + Math.random().toString(36).slice(2, 7);
    const t = db.tx[id] = { id, acc: 'manual-sw', src: 'manual', manual: true, by: 'sw', swCorr: true, swAuto: !!auto, ok: g.sure, cat: g.cat, scope: 'prywatne', payer: 'me', cp: '', cpAcc: '',
      sw: x.id, date: x.date, book: x.date, title: swCorrTitle(db, x), amount: Math.round(x.herOwed * 100) / 100, cur: x.cur, upd: now };
    return t;
  }
  const swCorrTitle = (db, x) => 'Część ' + ((((db.settings || {}).sw || {}).friendName) || 'drugiej osoby') + ' – ' + (x.desc || 'Splitwise');
  // wybór kilku transakcji, których suma jest najbliższa kwocie (płatności zbiorcze)
  function swSubset(list, target) {
    const T = Math.round(target * 100), xs = list.map(t => Math.round(Math.abs(t.v) * 100)).slice(0, 40), lim = Math.round(T * 1.15);
    const best = new Map([[0, []]]);
    xs.forEach((v, i) => { for (const [sum, ids] of [...best]) { const n = sum + v; if (n <= lim && !best.has(n)) best.set(n, [...ids, i]); } });
    let k = 0; for (const sum of best.keys()) if (Math.abs(sum - T) < Math.abs(k - T)) k = sum;
    return (best.get(k) || []).map(i => list[i]);
  }
  // Uzgadnia dane ze Splitwise z transakcjami. Zwraca listy do kolejki „Do zrobienia”.
  function swApply(db) {
    const sw = db.sw || {}, items = sw.items || {}, set = (db.settings || {}).sw || {}, since = set.since || '';
    const settle = resolve(db, 'Rozliczenia wspólne'), now = Date.now(), res = { linked: 0, created: 0, removed: 0, unmatched: [], unsent: [] };
    // naprawa: korekta zapisana starym oknem transakcji traciła oznaczenie „ze Splitwise” i znikała
    for (const t of Object.values(db.tx)) if (t.swCorr && t.by !== 'sw') {
      const other = Object.values(db.tx).some(u => u !== t && u.swCorr && !u.deleted && u.sw === t.sw);
      Object.assign(t, { by: 'sw', deleted: other, payer: 'me', upd: now }); delete t.split; delete t.swSplit;
    }
    const byId = {}; for (const t of Object.values(db.tx)) if (t.sw && !t.deleted) (byId[t.sw] = byId[t.sw] || []).push(t);
    const mkAcc = (id, name) => { if (!db.accounts[id]) db.accounts[id] = { id, bank: 'Ręczne', name, cur: 'PLN', scope: 'prywatne' }; };
    const newId = () => 'm' + now.toString(36) + Math.random().toString(36).slice(2, 7);
    const ignored = new Set(set.ignore || []);
    for (const x of Object.values(items)) {
      const linked = byId[x.id] || [];
      if (x.del || (since && x.date < since) || ignored.has(x.id)) {
        for (const t of linked) {
          if (t.by === 'sw') { t.deleted = true; res.removed++; }
          else { delete t.sw; if (t.swSplit) { t.split = null; delete t.swSplit; } }
          t.upd = now;
        }
        continue;
      }
      if (x.others || x.zero || !x.cost) continue;
      const share = x.cost ? Math.round(x.myOwed / x.cost * 1e4) / 1e4 : 0;
      if (x.pay) {                                                   // rozliczenie (Settle up)
        const inn = x.herPaid > 0, amount = inn ? x.herPaid : x.myPaid;
        let t = linked[0];
        if (!t || t.by === 'sw') {
          const b = swFindBank(db, x, amount, inn ? 1 : -1, u => (partnerMatch(u, db) || u.cat === settle) ? true : false);
          if (b) { if (t) { t.deleted = true; t.upd = now; } b.sw = x.id; b.cat = settle; b.by = b.by === 'partner' ? 'partner' : 'sw-link'; b.ok = true; b.upd = now; res.linked++; continue; }
        }
        if (!t) { mkAcc('manual-settle', 'Rozliczenia ręczne'); const id = newId(); t = db.tx[id] = { id, acc: 'manual-settle', src: 'manual', manual: true, by: 'sw', ok: true, cat: settle, scope: 'prywatne', cp: '', cpAcc: '' }; res.created++; }
        if (t.by === 'sw') Object.assign(t, { date: x.date, book: x.date, title: 'Splitwise: ' + (x.desc || 'rozliczenie'), amount: inn ? amount : -amount, cur: x.cur, sw: x.id, upd: now });
        continue;
      }
      const iPaid = x.myPaid >= x.cost - 0.01, shePaid = x.herPaid >= x.cost - 0.01;
      if (iPaid) {
        let bank = linked.filter(u => u.by !== 'sw'), corr = linked.find(u => u.swCorr);
        if (corr && corr.swAuto && set.auto === false) { corr.deleted = true; corr.upd = now; corr = null; }   // automat wyłączony
        if (!bank.length && (!corr || corr.swAuto)) {                // auto-korekta ustępuje, gdy pojawi się transakcja z wyciągu
          const t = swFindBank(db, x, x.cost, -1, u => u.acc === 'manual-cash' ? true : (u.manual ? false : true));
          if (t) { t.sw = x.id; bank = [t]; res.linked++; if (corr) { corr.deleted = true; corr.upd = now; corr = null; } }
        }
        if (bank.length) {
          for (const c of linked) if (c.swCorr && !c.deleted) { c.deleted = true; c.upd = now; }
          if (bank.length === 1 && !bank[0].swMulti) { const t = bank[0]; if (t.split !== share) { t.split = share; t.swSplit = true; t.payer = 'me'; t.upd = now; } continue; }
          // kilka transakcji: część drugiej osoby rozkładam proporcjonalnie do kwot
          const vs = bank.map(t => Math.abs(pln(db, t))), tot = vs.reduce((a, b) => a + b, 0) || 1, her = x.herOwed * (x.cur === 'PLN' ? 1 : (((db.settings || {}).rates || {})[x.cur] || 1));
          bank.forEach((t, i) => { const sp = Math.max(0, Math.round((1 - her / tot) * 1e4) / 1e4); if (t.split !== sp) { t.split = sp; t.swSplit = true; t.payer = 'me'; t.upd = now; } });
          continue;
        }
        if (corr) {
          if (!corr.ok) { const g = swGuessCat(db, x); if (g.sure) { corr.cat = g.cat; corr.ok = true; corr.upd = now; } }
          const amt = Math.round(x.herOwed * 100) / 100;
          if (corr.amount !== amt || corr.date !== x.date || corr.cur !== x.cur) Object.assign(corr, { amount: amt, date: x.date, book: x.date, cur: x.cur, title: swCorrTitle(db, x), upd: now });
          continue;
        }
        const old = dayDiff(set.today || new Date().toISOString().slice(0, 10), x.date) >= (set.autoDays || 7);
        if (set.auto !== false && old && x.herOwed > 0 && !(set.noAuto || []).includes(x.id)) { swCorrection(db, x, null, true); res.created++; res.auto = (res.auto || 0) + 1; continue; }
        res.unmatched.push({ item: x, why: 'bank' }); continue;
      } else if (shePaid) {
        let t = linked[0];
        if (!t) {                                                    // wpis dodany wcześniej ręcznie w aplikacji?
          t = Object.values(db.tx).find(u => !u.deleted && !u.sw && u.payer === 'partner' && Math.abs(Math.abs(u.amount) - x.cost) < 0.015 && Math.abs(dayDiff(u.date, x.date)) <= 3);
          if (t) { t.sw = x.id; res.linked++; }
        }
        if (!t) {
          mkAcc('manual-partner', 'Płaci: ' + (((db.settings || {}).partner || {}).label || 'druga osoba'));
          const id = newId(), probe = { title: x.desc, cp: '', cpAcc: '', amount: -x.cost, acc: 'manual-partner' };
          const g = swGuessCat(db, x);
          t = db.tx[id] = { id, acc: 'manual-partner', src: 'manual', manual: true, by: 'sw', ok: g.sure, cat: g.cat, scope: 'prywatne', payer: 'partner', cp: '', cpAcc: '', swCat: x.cat, swHers: true };
          res.created++;
        }
        if (t.by === 'sw') Object.assign(t, { date: x.date, book: x.date, title: x.desc, amount: -x.cost, cur: x.cur });
        if (t.by === 'sw' && !t.ok) { const g = swGuessCat(db, x); if (g.sure) { t.cat = g.cat; t.ok = true; t.upd = now; } else if (!t.swHers) { t.cat = g.cat; t.swHers = true; } }   // zapamiętana kategoria trafia też do starszych wpisów
        if (t.split !== share || t.sw !== x.id) { t.split = share; t.sw = x.id; t.payer = 'partner'; t.upd = now; }
      } else res.unmatched.push({ item: x, why: 'mixed' });
    }
    // oznaczone w aplikacji jako wspólne, ale nie ma ich w Splitwise
    if (sw.fetched) {
      const pend = new Set((sw.sent || []).map(String));
      for (const t of Object.values(db.tx)) {
        if (t.deleted || t.sw || t.xfer || (since && t.date < since) || pend.has(t.id) || (set.skip || []).includes(t.id)) continue;
        if (t.cat === settle) continue;
        if ((t.split != null && t.split < 1 && t.payer !== 'partner' && t.amount < 0) || (t.payer === 'partner' && t.by !== 'sw')) res.unsent.push(t);
      }
    }
    return res;
  }
  // pola dla /create_expense: kto zapłacił i ile kto jest winien
  function swExpenseBody(t, meId, friendId, db) {
    const cost = Math.round(Math.abs(t.amount) * 100) / 100, partner = t.payer === 'partner';
    const sp = t.split ?? 0.5, my = Math.round(cost * sp * 100) / 100, hers = Math.round((cost - my) * 100) / 100;
    return { cost: cost.toFixed(2), description: (t.title && t.manual ? t.title : label(t)).slice(0, 120) || 'Wydatek', date: t.date + 'T12:00:00Z', currency_code: t.cur || 'PLN',
      users__0__user_id: String(meId), users__0__paid_share: (partner ? 0 : cost).toFixed(2), users__0__owed_share: my.toFixed(2),
      users__1__user_id: String(friendId), users__1__paid_share: (partner ? cost : 0).toFixed(2), users__1__owed_share: hers.toFixed(2) };
  }

  // ---------- kredyt ----------
  // loan: { key (klucz stałej płatności), bal (saldo na dzień balDate), rate (% rocznie), months (pozostałe raty na dzień balDate, opcjonalnie) }
  // Kredyt: dwa tryby.
  //  A) dane początkowe (kwota, data uruchomienia, liczba rat wg umowy, oprocentowanie ze zmianami) – pełna historia od początku;
  //     miesiące bez wyciągów liczę wg harmonogramu, a podane saldo z banku (jeśli jest) koryguje wyliczenie.
  //  B) tylko saldo na dzień – liczę od tej daty.
  function loanSim(db, loan, asOf) {
    asOf = asOf || new Date().toISOString().slice(0, 10);
    const done = !!(loan.paidOff && loan.paidOff <= asOf.slice(0, 7)); // kredyt spłacony – liczę do miesiąca spłaty
    const keys = [loan.key, ...(loan.extraKeys || [])].filter(Boolean), aM = done ? loan.paidOff : asOf.slice(0, 7);
    const pays = Object.values(db.tx).filter(t => !t.deleted && t.amount < 0 && t.date <= asOf && keys.includes(fixedKey(t))).sort((a, b) => a.date.localeCompare(b.date));
    const np = overpays(db), kwoty = m => (byM[m] || []).map(x => x[0]), byM = {}; for (const t of pays) (byM[t.date.slice(0, 7)] = byM[t.date.slice(0, 7)] || []).push([-pln(db, t), np[t.id] || 0, t.date]);
    const dataFrom = Object.values(db.tx).filter(t => !t.deleted && !t.manual && !t.xfer).map(t => t.date).sort()[0]?.slice(0, 7) || aM;
    const near = (a, b) => Math.abs(a - b) <= Math.max(5, Math.max(a, b) * 0.05);
    const rates = (loan.rates || []).filter(x => x && x.from && +x.rate >= 0).sort((x, y) => x.from.localeCompare(y.from));
    const rateAt = m => { let r = rates.length ? +rates[0].rate : +loan.rate || 0; for (const x of rates) if (x.from <= m) r = +x.rate; return r / 1200; };
    const annu = (b, r, n) => n <= 0 ? b : r ? b * r / (1 - Math.pow(1 + r, -n)) : b / n;
    // rata: z ustawień → najczęstsza kwota w wyciągach → kwota stałej płatności
    let inst = +loan.inst || 0;
    if (!inst) { let best = null; const W = Object.keys(byM).map(kwoty); for (const v of W.flat()) { const h = W.filter(a => a.some(x => near(x, v))).length; if (!best || h > best.h || (h === best.h && v < best.v)) best = { v, h }; } if (best && best.h >= 2) inst = best.v; }
    if (!inst && loan.key) { const f = fixedList(db, asOf).find(f => f.key === loan.key); if (f) inst = f.amount; }
    const proj = (b, pay, r) => { let n = 0, ii = 0; if (pay <= b * r + 0.005) return { n: Infinity, int: Infinity }; while (b > 0.005 && n < 1200) { const x = b * r; ii += x; b = b + x - Math.min(pay, b + x); n++; } return { n, int: ii }; };
    const mDiff = (a, b) => (+a.slice(0, 4) - +b.slice(0, 4)) * 12 + (+a.slice(5, 7) - +b.slice(5, 7));
    const full = +loan.amount > 0 && loan.start && +loan.total > 0;
    const S = full ? loan.start.slice(0, 7) : (loan.balDate || asOf).slice(0, 7);
    let bal = full ? +loan.amount : +loan.bal || 0, interest = 0, paidInst = 0, paidExtra = 0, assumed = 0, calib = null, k = 0;
    const hist = [];
    // wpłaty z miesiąca podanego salda, ale po jego dacie: rata spłaca też odsetki za ten miesiąc, nadpłata tylko kapitał
    const poSaldzie = (b, r) => { let i = 0, ex = 0; for (const [v, p, d] of byM[loan.balDate.slice(0, 7)] || []) if (d > loan.balDate) { ex += v * p; i += v * (1 - p); } const int = i > 0 ? b * r : 0; return { i, ex, int, bal: Math.max(0, b + int - i - ex) }; };
    if (!full && loan.balDate && bal > 0 && S <= aM) { const x = poSaldzie(bal, rateAt(S)); if (x.i || x.ex) { bal = x.bal; interest += x.int; paidInst += x.i; paidExtra += x.ex; hist.push({ m: S, bal, inst: x.i, extra: x.ex, int: x.int, est: false, rate: rateAt(S) * 1200 }); } }
    for (let m = addM(S, 1); m <= aM && bal > 0.005; m = addM(m, 1), k++) {
      const r = rateAt(m), int = bal * r, left = full ? +loan.total - k : 0;
      let i = 0, ex = 0, est = false;
      if (m >= dataFrom || !full) {
        for (const [v, p] of byM[m] || []) { ex += v * p; i += v * (1 - p); } // ten sam podział na ratę i nadpłatę co w wydatkach
      }
      else { i = Math.min(bal + int, inst && m >= dataFrom ? inst : annu(bal, r, left)); est = true; assumed++; }
      interest += int; bal = bal + int - i - ex; paidInst += i; paidExtra += ex;
      if (full && loan.bal > 0 && loan.balDate && m === loan.balDate.slice(0, 7)) { calib = { diff: poSaldzie(+loan.bal, r).bal - bal, date: loan.balDate }; bal = poSaldzie(+loan.bal, r).bal; }
      hist.push({ m, bal: Math.max(0, bal), inst: i, extra: ex, int, est, rate: r * 1200 });
    }
    bal = done ? 0 : Math.max(0, bal);
    const rNow = rateAt(aM);
    if (!inst) inst = annu(bal, rNow, full ? Math.max(1, +loan.total - k) : (+loan.months || 300));
    const fut = done ? { n: 0, int: 0 } : proj(bal, inst, rNow), endM = done ? loan.paidOff : fut.n === Infinity ? null : addM(aM, fut.n);
    // plan bez nadpłat: harmonogram z umowy (rata przeliczana przy zmianie oprocentowania)
    let base;
    if (full) {
      let b = +loan.amount, bi = 0; const T = +loan.total;
      for (let j = 0; j < T && b > 0.005; j++) { const m = addM(S, j + 1), r = rateAt(m), pay = annu(b, r, T - j), x = b * r; bi += x; b = b + x - pay; }
      base = { int: bi, end: addM(S, T), pay: annu(+loan.amount, rateAt(addM(S, 1)), T) };
    } else if (+loan.months > 0) { const n = +loan.months, r = rateAt(addM(S, 1)), pay = annu(+loan.bal, r, n); base = { int: pay * n - (+loan.bal), end: addM(S, n), pay }; }
    else { const b = proj(+loan.bal, inst, rateAt(addM(S, 1))); base = { int: b.int, end: b.n === Infinity ? null : addM(S, b.n), pay: inst }; }
    const saved = base.int === Infinity || fut.int === Infinity ? null : Math.max(0, base.int - (interest + fut.int));
    const monthsSaved = endM && base.end ? Math.max(0, mDiff(base.end, endM)) : null;
    const principal = full ? +loan.amount : +loan.bal || 0;
    return { full, start: S, bal, inst, rateNow: rNow * 1200, interest, paidInst, paidExtra, hist, left: fut.n, futInt: fut.int, endM, baseEnd: base.end, baseInt: base.int, basePay: base.pay,
      saved, monthsSaved, passed: hist.length, assumed, dataFrom, calib, principal, paid: Math.max(0, principal - bal),
      paidOff: done ? loan.paidOff : null, paidTotal: Object.values(byM).flat().reduce((a, x) => a + x[0], 0) };
  }

  // ---------- wolne środki i „ile mogę wypłacić” ----------
  // waluta konta: z wyciągu, z ustawienia albo z nazwy (np. „Rachunek USD”)
  function accCur(db, o) {
    const a = o.accId && (db.accounts || {})[o.accId]; if (a && a.cur) return a.cur;
    if (o.cur) return o.cur;
    const m = /\b(EUR|USD|GBP|CHF|CZK|NOK|SEK|DKK|HUF|JPY)\b/i.exec(o.name || ''); return m ? m[1].toUpperCase() : 'PLN';
  }
  function accBalances(db, asOf) {
    asOf = asOf || new Date().toISOString().slice(0, 10);
    return ownList(db).map(o => { const f = balanceFn(db, o), bal = f ? f(asOf) : null, cur = accCur(db, o), r = cur === 'PLN' ? 1 : ((db.settings || {}).rates || {})[cur];
      return { o, bal, cur, rate: r || null, pl: bal == null ? null : r ? Math.round(bal * r * 100) / 100 : null }; }).filter(x => x.bal != null);
  }
  // doWyplaty: dzień wypłaty z ustawień; sama wypłata (także kilka dni wcześniej) to już pieniądze na następny okres, więc jej nie doliczam
  function freeCash(db, asOf, doWyplaty) {
    asOf = asOf || new Date().toISOString().slice(0, 10);
    const przed = doWyplaty ? new Date(new Date(doWyplaty + 'T12:00').getTime() - 4 * 864e5).toISOString().slice(0, 10) : '';
    const endM = doWyplaty || monthEndIso(asOf), bals = accBalances(db, asOf).filter(x => x.o.type === 'personal');
    const bal = bals.reduce((s, x) => s + (x.pl || 0), 0), up = upcoming(db, asOf, 40).filter(u => u.date <= endM && u.scope !== 'firma' && !(przed && u.kind === 'inc' && u.date > przed));
    const out = up.filter(u => u.kind !== 'inc').reduce((s, u) => s + (u.amount || 0), 0), inn = up.filter(u => u.kind === 'inc').reduce((s, u) => s + (u.amount || 0), 0);
    return { has: bals.length > 0, bal, out, inn, free: bal - out + inn, items: up, accs: bals, end: endM };
  }
  const monthEndIso = d => { const x = new Date(+d.slice(0, 4), +d.slice(5, 7), 0); return x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate()); };
  // ile można wypłacić z firmy: saldo − zobowiązania płatne do końca miesiąca (z rozbiciem na pozycje)
  // opt.accrued = true: odkłada też VAT naliczony za bieżący miesiąc (płatny w następnym)
  const PL_M = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
  const mName = m => PL_M[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
  function firmWithdraw(db, asOf, opt) {
    asOf = asOf || new Date().toISOString().slice(0, 10); opt = opt || {};
    const m0 = asOf.slice(0, 7), endM = monthEndIso(asOf), pm = addM(m0, -1);
    const bals = accBalances(db, asOf).filter(x => x.o.type === 'business');
    const isVat = x => /\bvat\b/i.test(x.o.name || '') || /\bvat\b/i.test(((db.accounts || {})[x.o.accId] || {}).name || '');
    const main = bals.filter(x => !isVat(x)), vatAcc = bals.filter(isVat);
    let bal = main.reduce((s, x) => s + (x.pl || 0), 0); const vatBal = vatAcc.reduce((s, x) => s + (x.pl || 0), 0);
    const bizAcc = new Set(bals.map(x => x.o.accId).filter(Boolean)), own = new Set(ownList(db).flatMap(o => o.ibans || []).map(digits));
    const items = [], next = []; let unknown = 0;
    // wpływy i koszty firmy dopisane ręcznie po ostatnim wyciągu z konta firmowego: saldo z wyciągu ich jeszcze nie zawiera
    // konto bez sald z wyciągu ma stan wpisany ręcznie: wpisy do dnia tego stanu już w nim są
    const zPkt = main.filter(x => !Object.values(db.tx).some(t => t.acc === x.o.accId && !t.deleted && t.bal != null)).flatMap(x => (x.o.points || []).map(p => p.date)).filter(d => d <= asOf);
    const stB = [stmtDay(db, true), ...zPkt].sort().pop(), zs = zastapione(db);
    const reczne = main.length ? Object.values(db.tx).filter(t => !t.deleted && recznyFirm(t) && !zs.has(t.id) && t.date > stB && t.date <= asOf)
      .map(t => ({ name: t.title || t.cat || 'Wpis ręczny', date: t.date, amount: Math.round(pln(db, t) * 100) / 100, id: t.id })).sort((a, b) => a.date.localeCompare(b.date)) : [];
    const recSum = reczne.reduce((s, x) => s + x.amount, 0); bal += recSum;
    const nm = addM(m0, 1), endN = monthEndIso(nm + '-01'), avg = taxAverages(db, asOf, 6);
    // 1) podatki i składki – tylko te płatne do końca bieżącego miesiąca
    for (const u of upcoming(db, asOf, 62)) {
      if (u.src === 'fixed' || u.scope !== 'firma' || u.kind === 'inc' || u.state === 'paid' || u.state === 'paidInfakt') continue;
      const type = u.type || (/^ZUS/.test(u.name) ? 'zus' : /^PIT|ryczał/i.test(u.name) ? 'pit' : /VAT/.test(u.name) ? 'vat' : 'other');
      if (u.date > endM && !u.overdue) { // płatne w następnym miesiącu: nie odejmuję, ale pokazuję obok kwoty; bez znanej kwoty biorę średnią z 6 miesięcy
        if (u.date <= endN) { const zn = u.amount != null, sr = zn ? 0 : Math.round(avg[type] || 0); next.push({ type, name: u.name, date: u.date, amount: zn ? u.amount : sr, src: zn ? (u.src === 'infakt' ? 'infakt' : 'est') : sr ? 'avg' : 'none', est: u.est }); }
        continue;
      }
      // bez znanej kwoty odkładam średnią z 6 miesięcy – tak samo jak przy następnym miesiącu i na liście terminów
      const zn = u.amount != null, sr = zn ? 0 : Math.round(avg[type] || 0); if (!zn && !sr) unknown++;
      items.push({ type, name: u.name, date: u.date, amount: zn ? u.amount : sr, src: zn ? (u.src === 'infakt' ? 'infakt' : 'est') : sr ? 'avg' : 'none', overdue: !!u.overdue, est: u.est });
    }
    // 2) VAT za bieżący miesiąc (płatny 25. następnego) – tylko informacyjnie albo gdy opt.accrued
    let accrued = null;
    if (!items.some(i => i.type === 'vat' && i.date > endM)) {
      const e = vatEstimate(db, m0);
      if (e && e.due > 0) accrued = { type: 'vat', name: 'VAT za ' + mName(m0) + ' – naliczony do dziś', date: workday(dayIn(addM(m0, 1), 25)), amount: e.due, src: 'est', est: e, accrued: true };
    }
    if (accrued && opt.accrued) items.push(accrued);
    // 3) stałe koszty firmy: jeden raz, tylko jeszcze niezapłacone w tym miesiącu; bez podatków, przelewów własnych i wypłat
    const stF = stmtDay(db, true), fxl = fixedList(db, asOf), stale = fxl.filter(f => !f.paidThis && dueIn(f, m0)).map(f => ({ f, date: dayIn(m0, f.day || 1) }));
    for (const x of lateFixed(db, asOf, fxl)) if (x.date < m0 + '-01') stale.push({ ...x, overdue: true }); // zaległe z poprzedniego miesiąca nie znikają 1. dnia nowego
    for (const { f, date, overdue } of stale) {
      if (f.off || f.kind === 'inc') continue;
      // dodany ręcznie: zaznaczony jako zapłacony, a wyciąg sięga już dalej, więc saldo go uwzględnia
      if (!f.auto && ((f.zaplM === date.slice(0, 7) && date < asOf && stF > date) || rozliczone(db, f.key, date, stF))) continue;
      const biz = f.lastAcc ? bizAcc.has(f.lastAcc) : f.scope === 'firma';
      if (!biz) continue;
      if (f.tk || /zus|\bpit\b|\bppe\b|ryczał|\bvat\b|urz[aą]d skarb/i.test(f.name || '')) continue;
      if (f.cat === DRAW || f.cat === XFER || (f.lastCp && own.has(f.lastCp))) continue;
      const k = kindOf(db, f.cat); if (k === 'tr' || k === 'sav') continue;
      items.push({ type: 'fixed', name: f.name, date, amount: f.amount || 0, src: 'fixed', key: f.key, overdue: !!overdue || (date < asOf && (f.auto || f.raz || f.niezapl === m0)) });
    }
    items.sort((a, b) => a.date.localeCompare(b.date));
    const sum = t => items.filter(i => i.type === t).reduce((s, i) => s + i.amount, 0);
    const zus = sum('zus'), pit = sum('pit'), vat = sum('vat'), other = sum('fixed') + sum('other');
    const vatFromMain = Math.max(0, vat - vatBal);
    // następny miesiąc: bez VAT już odłożonego wyżej; VAT najpierw schodzi z rachunku VAT
    const nx = accrued && opt.accrued ? next.filter(i => i.type !== 'vat') : next, nVat = nx.filter(i => i.type === 'vat').reduce((s, i) => s + i.amount, 0);
    const nSum = nx.reduce((s, i) => s + (i.type === 'vat' ? 0 : i.amount), 0) + Math.max(0, vat + nVat - vatBal) - vatFromMain;
    const nast = { month: nm, items: nx, sum: nSum, vatCov: nx.reduce((s, i) => s + i.amount, 0) - nSum, unknown: nx.filter(i => i.src === 'none').length, approx: nx.some(i => i.src !== 'infakt') };
    return { has: main.length > 0, nast, bal, bank: bal - recSum, reczne, recSum, vatBal, zus, pit, vat, vatFromMain, other, unknown, items, accrued, endM, prevMonth: mName(pm),
      can: bal - zus - pit - vatFromMain - other };
  }

  const DF = { inView, txAcc, recznyFirm, zastapione, loanCapsReset, overpays, overpay, loanCandidates, loanOfTx, scenarioBase, scenarioRun, contrib, reconcile, pairXfers, catsRepair, keepIds, norm, normIban, amt, hash, parseCSV, decode, isZip, unzip, detect, parseFile, DEFAULT_CATS, XFER, DRAW, LOCKED, OWN_TYPES, categorize, applyCategory, catOf, kindOf,
    label, ruleKey, matchesKey, merchantKey, cats2026, isForeign, snapshot, changedKeys, stamp, emptyDb, migrate, propagate, importParsed, recategorize, pln, month, summary, merge, resolve, renameCat, deleteCat,
    addManual, settlement, flows, ownerMatch, ownList, ownOfAcc, accType, registerAccount, detectXfer, buildLearn, learned, reviewList, assignOwn, rejectOwn,
    balanceFn, savingsOverview, KIND_NAMES, groupList, groupOf, addGroup, deleteGroup, otherGroup, typeName, condOk, parseQuery, matchQuery, detectFixed, fixedKey, fixedAsk, fixedList, taxCatType, taxOfTx, taxAverages, taxFirm, terminM, cycRange, drawAverage, upcoming, lateFixed, forecastMonth, forecastRange, meterMonthly, meterStats, vatEstimate, normInfakt, matchTaxes, matchInvoices, missingCosts, taxKind, taxName, median, addM, dueIn, normSw, swApply, swExpenseBody, swFindBank, loanSim, accBalances, accCur, freeCash, firmWithdraw, fixedKey, deriveKey, encrypt, decrypt, KDF_IT, KDF_OLD, swGuessCat, liteCats, setCycle, cycM, personOf, pairOn, personView, syncView, tagParsedForP, parseMbank, comparePeriods, monthsCovered, factor, swCorrection, swSubset, swDescKey, swSetCat, parseSplitwise, swImportCsv, swCsvSwap, isSplitwise };
  if (typeof module !== 'undefined') module.exports = DF; else root.DF = DF;
})(typeof window !== 'undefined' ? window : globalThis);
