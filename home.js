/* Domowe Finanse – moduł „Mieszkanie”: dane czynszu, wody, ogrzewania i prądu oraz odczyt dokumentów.
   Czysta logika (bez DOM), testowalna w Node. Dane w bazie: db.hnot (zawiadomienia o opłatach), db.hwat (rozliczenia wody),
   db.hheat (rozliczenia ogrzewania), db.hled (kartoteka: naliczenia/wpłaty/saldo), db.hpow (faktury za prąd),
   db.hrate (historia stawek prądu), db.hdoc (dokumenty z folderu/plików: kolejka do zatwierdzenia). */
(function (root) {
  'use strict';
  const COLLS = ['hnot', 'hwat', 'hheat', 'hled', 'hpow', 'hrate', 'hdoc'];
  const r2 = v => Math.round(v * 100) / 100;
  // „1 209,47”, „1.063,44”, „641,58”, „115000” (OCR zgubił przecinek – tylko gdy allowNoComma)
  function amt(s, allowNoComma) {
    if (s == null) return null; s = String(s).trim().replace(/[zł\s]+$/i, '');
    let m = s.match(/^-?\d{1,3}(?:[ .\u00a0]\d{3})*,\d{2}$/) || s.match(/^-?\d+,\d{2}$/);
    if (m) return +s.replace(/[ .\u00a0]/g, '').replace(',', '.');
    m = s.match(/^-?\d+[.,]\d{1,6}$/); if (m) return +s.replace(',', '.');
    if (allowNoComma && /^\d{3,7}$/.test(s)) return +s / 100;
    return null;
  }
  const num = s => { const v = amt(s); return v == null && /^\d+$/.test(String(s || '').trim()) ? +s : v; };
  const MONEY = /(?<![\d,])(\d{1,3}(?:[ .\u00a0]\d{3})+,\d{2}|\d+,\d{2})(?!\d)/g;
  // cyfry b występują po kolei w a (OCR dodał znak, np. 270,81 → 2710,81)
  const subseq = (a, b) => { let i = 0; for (const c of a) if (c === b[i]) i++; return i === b.length; };
  const lastMoney = l => { const all = [...l.matchAll(MONEY)]; return all.length ? amt(all[all.length - 1][1]) : null; };
  const dmy = s => { const m = String(s || '').match(/(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})/); return m ? `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}` : null; };
  const ymd = s => { const m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : null; };
  const anyDate = s => ymd(s) || dmy(s);
  const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
  const clean = t => String(t || '').replace(/[„”“"]/g, '').replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  const lines = t => clean(t).split('\n').map(l => l.trim()).filter(Boolean);

  // ---------- rozpoznanie rodzaju dokumentu ----------
  function classify(text) {
    const f = fold(text);
    if (/enea/.test(f) && /faktura/.test(f) && /korekta/.test(f.slice(0, 1500))) return 'powerCorr';
    if (/enea/.test(f) && /faktura/.test(f) && /energi/.test(f)) return 'power';
    if (/naliczenia\s+wplaty\s+saldo/.test(f) || /saldo\s+poczatkowe/.test(f)) return 'ledger';
    if (/rozliczenie zuzycia wody/.test(f)) return 'water';
    if (/techem|rozliczenie indywidualne kosztow/.test(f)) return 'heat';
    if (/zawiadomienie o wysokosci oplat|miesieczne obciazenie|skladniki naliczenia|oplata miesieczna wynosi/.test(f)) return 'notice';
    return 'other';
  }
  const KIND_NAMES = { power: 'Faktura za prąd', powerCorr: 'Korekta faktury za prąd', ledger: 'Kartoteka opłat (naliczenia i wpłaty)', water: 'Rozliczenie wody', heat: 'Rozliczenie ogrzewania', notice: 'Zawiadomienie o opłatach', other: 'Inny dokument' };

  // ---------- zawiadomienie o wysokości opłat ----------
  const NOTICE_CODES = [
    ['eksploatacja', /eksploat/, 'Eksploatacja', 'm2'],
    ['co_stala', /(c\.?o\.?|centr|ogrzew).*stal/, 'C.O. – opłata stała', 'm2'],
    ['co_zaliczka', /(c\.?o\.?|centr|ogrzew).*(zalicz|zmien)/, 'C.O. – zaliczka', 'GJ'],
    ['cw_stala', /ciepl\w* wod.*stal|c\.?w\.?.*stal/, 'Ciepła woda – opłata stała', 'm2'],
    ['podgrzew_zaliczka', /podgrzew|ciepl\w* wod.*(zmien|zalicz)/, 'Podgrzew wody – zaliczka', 'm3'],
    ['zw_zaliczka', /zimn\w* wod|scieki/, 'Zimna woda i ścieki – zaliczka', 'm3'],
    ['odpady', /odpad/, 'Odpady komunalne', 'os'],
  ];
  const NOTICE_NAME = Object.fromEntries(NOTICE_CODES.map(c => [c[0], c[2]]));
  function noticeCode(name) { const f = fold(name); for (const [c, re] of NOTICE_CODES) if (re.test(f)) return c; return null; }
  function parseNotice(text, meta) {
    const L = lines(text), T = clean(text), warn = [];
    let from = null, m;
    if ((m = T.match(/(?:od dnia|obowi[aą]zuje od dnia:?)\s*(\d{1,2})\s*[.,\s]*\s*(\d{1,2})\s*\.\s*(\d{4})/i))) from = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (!from && (m = T.match(/zmiana op[lł]at za mieszkanie od\s*(\d{1,2}\.\d{1,2}\.\d{4})/i))) from = dmy(m[1]);
    if (!from && (m = T.match(/sk[lł]adniki naliczenia[^(]*\((\d{2})\.(\d{4})\)/i))) from = `${m[2]}-${m[1]}-01`;
    if (!from) warn.push('Nie odczytałem daty „od kiedy” – uzupełnij.');
    let total = null;
    for (const l of L) if (/^(razem|wysoko[sś][cć] op[lł]aty|czynsz)\b/i.test(l)) { const v = lastMoney(l); if (v) total = v; }
    let area = null; if ((m = T.match(/powierzchni\w*(?: u[zż]ytkowa)?:?\s*(\d{2,3}[,.]\d{1,2})/i))) area = num(m[1]);
    let gj = null; if ((m = T.match(/prognoza zu[zż]ycia ciep[lł]a[^\n]*?(\d+[,.]\d{1,3})\s*\[?G/i))) gj = num(m[1]);
    const reason = ((T.match(/zmiana op[lł]at[^\n]*?(z tyt[^\n]*)/i) || [])[1] || '').replace(/\s+/g, ' ').trim();
    const items = [], seen = new Set();
    for (const l of L) {
      if (/^(razem|wysoko|s[lł]ownie|termin|nr rach|op[lł]aty (nie)?zale[zż]ne|nazwa|sk[lł]adniki|powierzchnia|prognoza|liczba os)/i.test(l)) continue;
      const code = noticeCode(l); if (!code || seen.has(code)) continue;
      const v = lastMoney(l); if (v == null) continue;
      // rozbicie „ilość * cena”: liczby w środku linii (bez kwoty końcowej)
      const mid = [...l.matchAll(/(\d+[,.]\d{1,4})/g)].map(x => num(x[1])).filter(x => x != null);
      mid.pop();
      const unit = NOTICE_CODES.find(c => c[0] === code)[3];
      let qty = null, price = null;
      if (unit === 'm2') { qty = area || mid.find(x => x > 20 && x < 300) || null; }
      else if (unit === 'GJ') { qty = gj || mid.find(x => x > 0 && x < 10 && Math.abs(x - Math.round(x)) > 0.001) || null; }
      else if (unit === 'os') { qty = mid.find(x => x >= 1 && x <= 9 && Number.isInteger(x)) || 1; }
      else { qty = mid.find(x => x > 0 && x < 50 && v / x > 5 && v / x < 120) || null; }
      if (qty) { price = r2(v / qty); if (unit === 'GJ' || unit === 'm3') price = Math.round(v / qty * 100) / 100; }
      // para „ilość × cena” odczytana z linii, gdy iloczyn zgadza się z kwotą: cena to liczba przy „zł”, a gdy jej nie widać – ta z 2 miejscami po przecinku
      const raw = [...l.matchAll(/(\d+[,.]\d{1,4})\s*(z\S{0,2})?/g)].map(x => ({ v: num(x[1]), dec: x[1].split(/[,.]/)[1].length, zl: !!x[2] && /^z/i.test(x[2]) })).filter(x => x.v != null && Math.abs(x.v - v) > 0.001);
      let pair = null;
      for (let a = 0; a < raw.length && !pair; a++) for (let b2 = 0; b2 < raw.length; b2++) if (a !== b2 && Math.abs(raw[a].v * raw[b2].v - v) < 0.06) { pair = [raw[a], raw[b2]]; break; }
      if (pair) {
        const [x, y] = pair, xp = x.zl && !y.zl ? true : y.zl && !x.zl ? false : unit === 'm2' ? Math.abs(y.v - (area || y.v)) < Math.abs(x.v - (area || x.v)) : unit === 'os' ? y.v <= 9 && Number.isInteger(y.v) : (x.dec === 2 && y.dec !== 2) || (x.dec === y.dec && x.v > y.v);
        price = xp ? x.v : y.v; qty = xp ? y.v : x.v;
      }
      seen.add(code); items.push({ code, name: NOTICE_NAME[code], price, qty, unit, amount: v });
    }
    let sum = r2(items.reduce((a, i) => a + i.amount, 0));
    // jedna kwota z dopisanym przez OCR znakiem: zastępuję ją różnicą do „Razem”, jeśli cyfry się zgadzają
    if (total != null && Math.abs(sum - total) > 0.02) for (const i of items) {
      const want = r2(total - (sum - i.amount));
      if (want > 0 && subseq(String(Math.round(i.amount * 100)), String(Math.round(want * 100)))) { warn.push(`Kwotę „${i.name}” odczytałem jako ${i.amount.toFixed(2)} zł, a z sumy wynika ${want.toFixed(2)} zł – poprawiłem, sprawdź.`); i.amount = want; if (i.qty) i.price = r2(want / i.qty); i.fixed = true; sum = r2(items.reduce((a, x) => a + x.amount, 0)); break; }
    }
    if (total == null) warn.push('Nie odczytałem kwoty „Razem” – uzupełnij.');
    else if (Math.abs(sum - total) > 0.02) {
      warn.push(`Suma pozycji ${sum.toFixed(2)} zł nie zgadza się z „Razem” ${total.toFixed(2)} zł – ${total > sum ? 'brakuje pozycji na ' + (total - sum).toFixed(2) + ' zł (dodałem ją – wybierz, co to jest)' : 'któraś kwota jest źle odczytana'}.`);
      if (total > sum) items.push({ code: null, name: 'Nieodczytana pozycja', price: null, qty: null, unit: '', amount: r2(total - sum), missing: true });
    }
    return { kind: 'notice', from, total, items, reason, area, gj, warn, ok: !warn.length };
  }

  // ---------- rozliczenie wody ----------
  function parseWater(text) {
    const T = clean(text), L = lines(text), warn = []; let m;
    const r = { kind: 'water', from: null, to: null, coldM3: null, hotM3: null, cost: null, advances: null, balance: null, newAdvance: null, issued: null };
    if ((m = T.match(/okres rozliczenia\s*(\d{2}\.\d{2}\.\d{4})\s*-\s*(\d{2}\.\d{2}\.\d{4})/i))) { r.from = dmy(m[1]); r.to = dmy(m[2]); }
    if ((m = T.match(/(?:data:?|pozna[nń],?)\s*(\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2})/i))) r.issued = anyDate(m[1]);
    if ((m = T.match(/koszty zu[zż]ycia og[oó][lł]em\s*([\d .]+,\d{2})/i)) || (m = T.match(/og[oó][lł]em\s*\(z\.?w\.?\s*\+\s*c\.?w\.?\)\s*([\d .]+,\d{2})/i))) r.cost = amt(m[1]);
    for (const l of L) {
      if (/naliczone zaliczki|za poprzednie miesi[aą]ce naliczono/i.test(l)) { const v = lastMoney(l); if (v != null) r.advances = v; }
      if (/^niedop[lł]ata/i.test(l)) { const v = lastMoney(l); if (v != null) r.balance = -v; }
      if (/^nadp[lł]ata/i.test(l)) { const v = lastMoney(l); if (v != null) r.balance = v; }
      if (/miesi[eę]czne zaliczki na wod|miesi[eę]czna op[lł]ata za wod/i.test(l)) { const v = lastMoney(l); if (v != null) r.newAdvance = v; }
    }
    // nowy format: wiersze sum „96,98 1 562,23” (zimna woda i ścieki = cała woda) i „45,05 2 803,45” (podgrzew = ciepła)
    const sums = /podsumowanie odczyt/i.test(T) ? [] : L.filter(l => /^\d{1,3},\d{2,4}\s+(\d{1,3}(?: \d{3})*|\d+),\d{2}$/.test(l)).map(l => l.split(/\s+/)[0]).map(num);
    if (sums.length >= 2) { r.totalM3 = sums[0]; r.hotM3 = sums[1]; r.coldM3 = r2(sums[0] - sums[1]); }
    // stary format: „Podsumowanie odczytów w miejscu K woda C 3,35 182”
    const pod = L.filter(l => /podsumowanie odczyt/i.test(l)).map(l => ({ c: /woda\s*c\b/i.test(l), v: num((l.match(/woda\s*[cz]\s+(\d+,\d+)/i) || [])[1]) })).filter(x => x.v != null);
    if (pod.length && r.hotM3 == null) { r.hotM3 = r2(pod.filter(x => x.c).reduce((a, x) => a + x.v, 0)); r.coldM3 = r2(pod.filter(x => !x.c).reduce((a, x) => a + x.v, 0)); r.totalM3 = r2(r.hotM3 + r.coldM3); }
    if (!r.from) { const ds = [...T.matchAll(/(\d{2}\.\d{2}\.\d{4})/g)].map(x => dmy(x[1])).filter(Boolean).filter(d => d !== r.issued).sort(); if (ds.length >= 2) { r.from = ds[0]; r.to = ds[ds.length - 1]; } }
    if (r.from && r.to) r.days = Math.round((new Date(r.to) - new Date(r.from)) / 864e5);
    if (r.cost != null && r.advances != null && r.balance == null) r.balance = r2(r.advances - r.cost);
    if (r.cost != null && r.advances != null && r.balance != null && Math.abs(r.advances - r.cost - r.balance) > 0.02) warn.push('Koszt, zaliczki i saldo nie sumują się – sprawdź kwoty.');
    for (const [k, n] of [['from', 'początek okresu'], ['to', 'koniec okresu'], ['cost', 'koszt'], ['hotM3', 'zużycie ciepłej wody'], ['coldM3', 'zużycie zimnej wody']]) if (r[k] == null) warn.push(`Brak: ${n}.`);
    r.warn = warn; r.ok = !warn.length; return r;
  }

  // ---------- rozliczenie ogrzewania (Techem) ----------
  function parseHeat(text) {
    const T = clean(text), warn = []; let m;
    const r = { kind: 'heat', from: null, to: null, cost: null, heatCost: null, feeCost: null, advances: null, balance: null, issued: null };
    if ((m = T.match(/okres rozliczeniowy:?\s*(\d{4}-\d{2}-\d{2})\s*-\s*(\d{4}-\d{2}-\d{2})/i))) { r.from = m[1]; r.to = m[2]; }
    if ((m = T.match(/data wydruku rozliczenia:?\s*(\d{4}-\d{2}-\d{2})/i))) r.issued = m[1];
    if ((m = T.match(/koszty ogrzewania\s*([\d .]+,\d{2})\s*PLN/i))) r.heatCost = amt(m[1]);
    if ((m = T.match(/koszty rozliczenia\s*([\d .]+,\d{2})\s*PLN/i))) r.feeCost = amt(m[1]);
    if ((m = T.match(/([\d .]+,\d{2})\s*PLN\s+([\d .]+,\d{2})\s*PLN\s+(nadp[lł]ata|niedop[lł]ata)\s*([\d .]+,\d{2})/i))) {
      r.cost = amt(m[1]); r.advances = amt(m[2]); r.balance = (/nadp/i.test(m[3]) ? 1 : -1) * amt(m[4]);
    }
    if (r.cost == null && r.heatCost != null) r.cost = r2(r.heatCost + (r.feeCost || 0));
    if (r.cost != null && r.advances != null && r.balance != null && Math.abs(r.advances - r.cost - r.balance) > 0.02) warn.push('Koszt, przedpłaty i saldo nie sumują się – sprawdź kwoty.');
    for (const [k, n] of [['from', 'początek okresu'], ['cost', 'koszt'], ['advances', 'przedpłaty'], ['balance', 'saldo']]) if (r[k] == null) warn.push(`Brak: ${n}.`);
    r.warn = warn; r.ok = !warn.length; return r;
  }

  // ---------- kartoteka (naliczenia / wpłaty / saldo) – np. zrzut ekranu z e-kartoteki ----------
  const MONTHS = ['styczen', 'luty', 'marzec', 'kwiecien', 'maj', 'czerwiec', 'lipiec', 'sierpien', 'wrzesien', 'pazdziernik', 'listopad', 'grudzien'];
  function parseLedger(text) {
    const L = lines(text), rows = [], warn = []; let start = null;
    // nazwa miesiąca bywa w osobnej linii niż liczby (zawijanie) – zbieram linie do następnego miesiąca
    const ent = [];
    for (const l of L) { const f = fold(l); const mi = MONTHS.findIndex(n => f.startsWith(n)); if (mi >= 0) ent.push({ mi, t: l }); else if (ent.length && !/^saldo/.test(f) && ent[ent.length - 1].t.length < 120) ent[ent.length - 1].t += ' ' + l; if (/^saldo/.test(f)) ent.push({ mi: -1, t: '' }); }
    for (const e of ent) {
      if (e.mi < 0) continue;
      const y = (e.t.match(/\b(20\d{2})\b/) || [])[1]; if (!y) continue;
      // tokeny: „1 213,87” sklejam z grupy tysięcy; bez przecinka (OCR) → /100 i oznaczam jako niepewne
      const tk = e.t.replace(/\b20\d{2}\*?/, ' ').split(/\s+/).filter(x => /\d/.test(x)), vals = [];
      for (let i = 0; i < tk.length; i++) {
        let x = tk[i]; if (/^\d{1,3}$/.test(x) && /^\d{3},\d{2}$/.test(tk[i + 1] || '')) { x += tk[i + 1]; i++; }
        if (/^\d+,\d{2}$/.test(x)) vals.push({ v: amt(x), sus: false });
        else if (/^\d{4,7}$/.test(x)) vals.push({ v: +x / 100, sus: true });
        else vals.push({ v: null, sus: true });
      }
      const [c, p, sd] = [vals[0] || { v: null, sus: true }, vals[1] || { v: null, sus: true }, vals[2] || { v: null, sus: true }];
      rows.push({ month: `${y}-${String(e.mi + 1).padStart(2, '0')}`, charge: c.v, paid: p.v, saldo: sd.v, sus: [c.sus, p.sus, sd.sus], est: /\*/.test(e.t) });
    }
    const sm = clean(text).match(/saldo[\s\S]{0,60}?(\d{1,3}(?: \d{3})*,\d{2})[\s\S]{0,60}?(\d{2}\.\d{2}\.\d{4})/i) || clean(text).match(/saldo[\s\S]{0,40}?(\d{2}\.\d{2}\.\d{4})[\s\S]{0,40}?(\d{1,3}(?: \d{3})*,\d{2})/i);
    if (sm) { const a = /,/.test(sm[1]) ? sm[1] : sm[2], d = /,/.test(sm[1]) ? sm[2] : sm[1]; start = { date: dmy(d), saldo: amt(a) }; }
    // naprawa przez ciągłość salda: saldo = poprzednie + wpłata − naliczenie
    const uniq = {}; for (const r of rows) uniq[r.month] = r; const ch = Object.values(uniq).sort((a, b) => a.month.localeCompare(b.month));
    let prev = start ? start.saldo : null, fixed = 0;
    const K = ['charge', 'paid', 'saldo'];
    for (const r of ch) {
      if (prev != null) {
        const eq = () => r.charge != null && r.paid != null && r.saldo != null && Math.abs(prev + r.paid - r.charge - r.saldo) < 0.02;
        if (!eq()) {
          // nieznana lub niepewna wartość liczona z pozostałych: saldo = poprzednie + wpłata − naliczenie
          const calc = k => k === 'saldo' ? r2(prev + r.paid - r.charge) : k === 'paid' ? r2(r.saldo - prev + r.charge) : r2(prev + r.paid - r.saldo);
          const order = [0, 1, 2].sort((a, b) => (r[K[b]] == null) - (r[K[a]] == null) || (r.sus || [])[b] - (r.sus || [])[a]);
          for (const i of order) { const k = K[i], others = K.filter(x => x !== k); if (others.some(x => r[x] == null)) continue; const v = calc(k); if (v >= -1e6) { r[k] = v; fixed++; break; } }
        }
      }
      delete r.sus; prev = r.saldo;
    }
    if (fixed) warn.push(`Poprawiłem ${fixed} nieczytelne kwoty na podstawie ciągłości salda – sprawdź.`);
    if (!ch.length) warn.push('Nie znalazłem wierszy z miesiącami.');
    return { kind: 'ledger', start, rows: ch, warn, ok: !warn.length };
  }

  // ---------- faktura ENEA (PDF z tekstem) ----------
  const POWER_RATES = [
    ['energia', /^energia (elektryczna )?czynna/i, 'zł/kWh', 'Energia czynna'],
    ['handlowa', /^op[lł]ata handlowa/i, 'zł/mc', 'Opłata handlowa'],
    ['stala', /^op[lł]ata sta[lł]a sieciowa/i, 'zł/mc', 'Opłata stała sieciowa'],
    ['zmienna', /^op[lł]ata zmienna sieciowa/i, 'zł/kWh', 'Opłata zmienna sieciowa'],
    ['przejsciowa', /^op[lł]ata przej[sś]ciowa/i, 'zł/mc', 'Opłata przejściowa'],
    ['oze', /^op[lł]ata oze/i, 'zł/kWh', 'Opłata OZE'],
    ['mocowa', /^op[lł]ata mocowa/i, 'zł/mc', 'Opłata mocowa'],
    ['kogeneracyjna', /^op[lł]ata kogeneracyjna/i, 'zł/kWh', 'Opłata kogeneracyjna'],
    ['jakosciowa', /^op[lł]ata jako[sś]ciowa/i, 'zł/kWh', 'Opłata jakościowa'],
    ['abonament', /^op[lł]ata abonamentowa/i, 'zł/mc', 'Opłata abonamentowa'],
  ];
  const POWER_NAME = Object.fromEntries(POWER_RATES.map(x => [x[0], x[3]])), POWER_UNIT = Object.fromEntries(POWER_RATES.map(x => [x[0], x[2]]));
  function parsePower(text) {
    const T = clean(text), L = lines(text), warn = []; let m;
    const r = { kind: 'power', nr: null, issued: null, from: null, to: null, kwh: null, gross: null, energyNet: null, distNet: null, toPay: null, readings: [], rates: {} };
    if ((m = T.match(/NR\s+(P\/[\d/]+)/))) r.nr = m[1];
    if ((m = T.match(/Data wystawienia:\s*(\d{2}[./]\d{2}[./]\d{4})/))) r.issued = dmy(m[1]);
    if ((m = T.match(/Za okres od\s*(\d{2}[./]\d{2}[./]\d{4})\s*do\s*(\d{2}[./]\d{2}[./]\d{4})/))) { r.from = dmy(m[1]); r.to = dmy(m[2]); }
    if ((m = T.match(/Og[oó][lł]em zu[zż]ycie:\s*(\d+)/))) r.kwh = +m[1];
    if ((m = T.match(/PODSUMOWANIE:\s*[\d .]+,\d{2}\s+[\d .]+,\d{2}\s+([\d .]+,\d{2})/))) r.gross = amt(m[1]);
    if ((m = T.match(/sprzeda[zż] energii:\s*([\d .]+,\d{2})/))) r.energyNet = amt(m[1]);
    if ((m = T.match(/us[lł]uga dystrybucji:\s*([\d .]+,\d{2})/))) r.distNet = amt(m[1]);
    if ((m = T.match(/Do zap[lł]aty:\s*([-\d .]+,\d{2})/))) r.toPay = amt(m[1]);
    if ((m = T.match(/Do zwrotu:\s*([\d .]+,\d{2})/))) r.refund = amt(m[1]);
    if ((m = T.match(/Kod PPE:\s*(\d+)/))) r.ppe = m[1];
    if ((m = T.match(/Grupa taryfowa:\s*(\w+)/))) r.tariff = m[1];
    if (/KOREKTA/.test(T.slice(0, 2000))) { r.kind = 'powerCorr'; r.reason = ((T.match(/Korekta (?:zmniejszaj|zwiększaj)\w+\s+([^\n]+)/) || [])[1] || '').trim(); r.ofNr = ((T.match(/DO FAKTURY[^\n]*?(P\/[\d/]+)/i) || T.match(/dotyczy[^\n]*?(P\/[\d/]+)/i) || [])[1]) || null; }
    // odczyty: „całodobowa 22/01/2024 23.732 23.541,6 1 190 Fizyczny 0 190”
    for (const l of L) { const x = l.match(/^ca[lł]odobowa\s+(\d{2}[./]\d{2}[./]\d{4})\s+([\d.,]+)\s+([\d.,]+)\s+1\s+(\d+)\s*(Fizyczny|Zdalny|Szacowany)?/i); if (x) r.readings.push({ date: dmy(x[1]), cur: x[2], prev: x[3], kwh: +x[4], how: x[5] || '' }); }
    // pozycje faktury: etykieta, a pod nią wiersze „[strefa] jedn. [data końca okresu] ilość cena należność VAT”
    // (data bywa też w tej samej linii co etykieta). Zapisuję każdą pozycję: z nich liczę koszt składników i historię stawek.
    r.lines = {}; r.parts = {}; let cur = null;
    const LN = /(?:(\d{2}[\/.]\d{2}[\/.]\d{4})\s+)?(\d+(?:,\d+)?)\s+(?:0,0000\s+)?(\d+,\d{2,5})\s+(-?[\d ]*\d,\d{2})\s+23$/; // „0,0000” = kolumna współczynnika w starszych fakturach
    for (const l of L) {
      const lab = POWER_RATES.find(x => x[1].test(l)); if (lab) cur = lab[0];
      if (!cur) continue;
      if (!lab && /^(ROZLICZENIE|Og[oó][lł]em|Od \d+ kWh|Zu[zż]ycie:|Warto[sś][cć]|PODSUMOWANIE|Razem)/i.test(l)) { cur = null; continue; }
      const m2 = l.match(LN); if (!m2) continue;
      const it = { to: m2[1] ? dmy(m2[1].replace(/\./g, '/')) : null, qty: num(m2[2]), price: num(m2[3]), amount: amt(m2[4].replace(/\s/g, '')) };
      if (!it.qty) continue; // pozycja z ilością 0 (np. opłata handlowa bez e-faktury) – nie jest stawką, którą płacisz
      (r.lines[cur] = r.lines[cur] || []).push(it); r.parts[cur] = r2((r.parts[cur] || 0) + it.amount); r.rates[cur] = it.price;
    }
    if (r.kind === 'power') for (const [k, n] of [['from', 'okres'], ['kwh', 'zużycie'], ['gross', 'kwota brutto']]) if (r[k] == null) warn.push(`Brak: ${n}.`);
    if (r.kind === 'power' && r.readings.length && r.kwh != null && r.readings.reduce((a, x) => a + x.kwh, 0) !== r.kwh) warn.push('Suma odczytów nie zgadza się z zużyciem.');
    r.warn = warn; r.ok = !warn.length; return r;
  }

  function parse(text, kind) {
    kind = kind || classify(text);
    if (kind === 'notice') return parseNotice(text);
    if (kind === 'water') return parseWater(text);
    if (kind === 'heat') return parseHeat(text);
    if (kind === 'ledger') return parseLedger(text);
    if (kind === 'power' || kind === 'powerCorr') return parsePower(text);
    return { kind: 'other', warn: ['Nie rozpoznałem rodzaju dokumentu.'], ok: false };
  }

  // ---------- zapis zatwierdzonych danych ----------
  function ensure(db) { for (const k of COLLS) db[k] = db[k] || {}; db.settings.home = db.settings.home || {}; return db; }
  function addRate(db, key, from, price, src) {
    if (price == null || !from) return;
    const r = db.hrate[key] = db.hrate[key] || { id: key, name: POWER_NAME[key] || key, unit: POWER_UNIT[key] || '', ch: [] };
    const m = from.slice(0, 7), ch = r.ch.filter(x => x[0] <= m).sort((a, b) => a[0].localeCompare(b[0])), last = ch[ch.length - 1];
    if (last && Math.abs(last[1] - price) < 1e-6) return;
    if (r.ch.some(x => x[0] === m)) r.ch = r.ch.map(x => x[0] === m ? [m, price] : x); else r.ch.push([m, price]);
    r.ch.sort((a, b) => a[0].localeCompare(b[0])); r.ch = r.ch.filter((x, i, A) => !i || Math.abs(A[i - 1][1] - x[1]) > 1e-9); r.upd = Date.now();
  }
  // zapis jednego zatwierdzonego dokumentu (parsed po poprawkach użytkownika); docId – wpis w hdoc
  function apply(db, p, docId) {
    ensure(db); const now = Date.now(), src = docId ? { doc: docId } : {};
    if (p.kind === 'notice') {
      const id = 'n-' + p.from, old = db.hnot[id];
      // ten sam dokument wczytany wcześniej dokładniej (np. z pliku): uzupełniam brakującą cenę i ilość pozycji o tej samej kwocie
      if (old && !old.deleted) for (const i of p.items) if (i.price == null) { const o = (old.items || []).find(x => x.code === i.code && Math.abs((x.amount || 0) - (i.amount || 0)) < 0.02); if (o) { i.price = o.price; i.qty = o.qty; i.unit = o.unit || i.unit; } }
      db.hnot[id] = { id, from: p.from, total: p.total, items: p.items, reason: p.reason || '', ...src, upd: now }; if (p.area) db.settings.home.area = p.area; }
    else if (p.kind === 'water') { const id = 'w-' + (p.from || p.to); dropSame(db.hwat, id, p.to); db.hwat[id] = { id, ...pick(p, ['from', 'to', 'days', 'coldM3', 'hotM3', 'totalM3', 'cost', 'advances', 'balance', 'newAdvance', 'issued']), ...src, upd: now }; }
    else if (p.kind === 'heat') { const id = 'h-' + p.from; dropSame(db.hheat, id, p.to); db.hheat[id] = { id, ...pick(p, ['from', 'to', 'cost', 'heatCost', 'feeCost', 'advances', 'balance', 'issued']), ...src, upd: now }; }
    else if (p.kind === 'ledger') {
      if (p.start && p.start.date) db.hled['start-' + p.start.date] = { id: 'start-' + p.start.date, start: true, date: p.start.date, saldo: p.start.saldo, upd: now };
      for (const r of p.rows) db.hled[r.month] = { id: r.month, month: r.month, charge: r.charge, paid: r.paid, saldo: r.saldo, est: !!r.est, ...src, upd: now };
    }
    else if (p.kind === 'power' || p.kind === 'powerCorr') {
      const id = p.nr || ('p-' + p.from); db.hpow[id] = { id, ...pick(p, ['kind', 'nr', 'issued', 'from', 'to', 'kwh', 'gross', 'energyNet', 'distNet', 'toPay', 'refund', 'readings', 'rates', 'lines', 'parts', 'reason', 'ofNr', 'tariff']), ...src, upd: now };
      if (p.kind === 'power') rateHistory(db, p);
    }
    if (docId && db.hdoc[docId]) { db.hdoc[docId].status = 'done'; db.hdoc[docId].kind = p.kind; db.hdoc[docId].upd = now; }
  }
  // historia stawek z pozycji faktury: każdy wiersz obowiązuje od dnia po poprzednim wierszu (albo od początku okresu)
  function rateHistory(db, p) {
    for (const k in p.lines || {}) { let start = p.from; for (const it of p.lines[k]) { addRate(db, k, start, it.price); if (it.to) { const d = new Date(it.to + 'T12:00'); d.setDate(d.getDate() + 1); start = d.toISOString().slice(0, 10); } } }
    if (!p.lines) for (const k in p.rates || {}) addRate(db, k, p.from, p.rates[k]);
  }
  // to samo rozliczenie zapisane wcześniej z inną datą początku (np. 31.07 zamiast 01.08) – zastępuję je
  const dropSame = (coll, id, to) => { if (!to) return; for (const x of Object.values(coll)) if (x.id !== id && !x.deleted && x.to === to) { x.deleted = true; x.upd = Date.now(); } };
  const pick = (o, ks) => { const r = {}; for (const k of ks) if (o[k] !== undefined) r[k] = o[k]; return r; };

  // ---------- import pliku czynsz-dane.json (przygotowanego z dokumentów) ----------
  function importJson(db, j) {
    ensure(db); const now = Date.now(); let n = 0;
    if (j.lokal) Object.assign(db.settings.home, { area: j.lokal.pow_m2, persons: j.lokal.osoby, code: j.lokal.kod });
    let prev = null;
    for (const x of j.naliczenia || []) {
      const items = x.pozycje ? x.pozycje.map(p => ({ code: p.kod, name: p.nazwa || NOTICE_NAME[p.kod] || p.kod, price: p.cena, qty: p.ilosc, unit: p.jm, amount: p.kwota })) : (prev ? prev.items : []);
      const id = 'n-' + x.od; db.hnot[id] = { id, from: x.od, total: x.razem, items, reason: x.zrodlo || '', upd: now }; prev = db.hnot[id]; n++;
    }
    for (const w of j.rozliczenia_wody || []) { const id = 'w-' + w.od; db.hwat[id] = { id, from: w.od, to: w.do, days: w.dni, coldM3: w.zimna_m3, hotM3: w.ciepla_m3, totalM3: r2((w.zimna_m3 || 0) + (w.ciepla_m3 || 0)), cost: w.koszt, advances: w.zaliczki, balance: w.saldo, issued: w.wystawiono || null, upd: now }; n++; }
    for (const h of j.rozliczenia_co || []) { const id = 'h-' + h.od; db.hheat[id] = { id, from: h.od, to: h.do, cost: h.koszt, heatCost: h.koszt_ogrzewania, feeCost: h.koszt_rozliczenia, advances: h.zaliczki, balance: h.saldo, issued: h.wystawiono, upd: now }; n++; }
    if (j.kartoteka) {
      const s = j.kartoteka.saldo_poczatkowe; if (s) db.hled['start-' + s.data] = { id: 'start-' + s.data, start: true, date: s.data, saldo: s.saldo, upd: now };
      for (const r of j.kartoteka.miesiace || []) { db.hled[r.miesiac] = { id: r.miesiac, month: r.miesiac, charge: r.naliczenie, paid: r.wplata, saldo: r.saldo, upd: now }; n++; }
    }
    if (j.prad) {
      for (const f of j.prad.faktury || []) { const id = f.nr; db.hpow[id] = { id, kind: 'power', nr: f.nr, issued: dmy(f.wystawiono), from: f.od, to: f.do, kwh: f.kwh, gross: f.brutto, energyNet: f.energia_netto, distNet: f.dystrybucja_netto, ...(f.pozycje ? { lines: f.pozycje, parts: Object.fromEntries(Object.entries(f.pozycje).map(([k, v]) => [k, r2(v.reduce((a, x) => a + x.amount, 0))])) } : {}), upd: now }; n++; }
      const withLines = (j.prad.faktury || []).filter(f => f.pozycje);
      for (const k of j.prad.korekty || []) { db.hpow[k.nr] = { id: k.nr, kind: 'powerCorr', nr: k.nr, issued: dmy(k.wystawiono), ofNr: k.dotyczy, reason: k.opis, refund: k.do_zwrotu, upd: now }; n++; }
      const map = { 'energia czynna': 'energia', 'opłata handlowa': 'handlowa', 'opłata stała sieciowa (1-faz.)': 'stala', 'opłata zmienna sieciowa': 'zmienna', 'opłata jakościowa': 'jakosciowa', 'opłata OZE': 'oze', 'opłata kogeneracyjna': 'kogeneracyjna', 'opłata mocowa': 'mocowa', 'opłata przejściowa': 'przejsciowa', 'opłata abonamentowa': 'abonament' };
      if (withLines.length) { for (const k of Object.keys(db.hrate)) delete db.hrate[k]; for (const f of withLines.sort((a, b) => a.od.localeCompare(b.od))) rateHistory(db, { from: f.od, lines: f.pozycje }); }
      else for (const s of j.prad.stawki_netto || []) { const k = map[s.skladnik]; if (!k) continue; db.hrate[k] = { id: k, name: POWER_NAME[k], unit: s.jm, ch: s.zmiany.map(x => [x[0], x[1]]), note: s.uwaga || '', upd: now }; }
    }
    return n;
  }

  // ---------- analiza ----------
  const live = o => Object.values(o || {}).filter(x => x && !x.deleted);
  function notices(db) { return live(db.hnot).sort((a, b) => a.from.localeCompare(b.from)); }
  function noticeAt(db, iso) { let r = null; for (const n of notices(db)) if (n.from <= iso) r = n; return r; }
  // zmiany stawek w zawiadomieniach: dla każdego składnika kolejne różne ceny
  function noticeRates(db) {
    const out = {};
    for (const n of notices(db)) for (const i of n.items || []) {
      if (i.price == null) continue; const o = out[i.code] = out[i.code] || { code: i.code, name: NOTICE_NAME[i.code] || i.name, unit: i.unit, ch: [] };
      const last = o.ch[o.ch.length - 1]; if (!last || Math.abs(last.price - i.price) > 1e-6) o.ch.push({ from: n.from, price: i.price });
    }
    return Object.values(out);
  }
  function ledger(db) {
    const rows = live(db.hled).filter(r => !r.start).sort((a, b) => a.month.localeCompare(b.month));
    const starts = live(db.hled).filter(r => r.start).sort((a, b) => a.date.localeCompare(b.date));
    const last = rows[rows.length - 1] || null;
    // ile miesięcy wystarczy nadpłaty przy obecnej wpłacie i naliczeniu
    let runOut = null;
    if (last && last.saldo > 0 && last.paid != null && last.charge != null) {
      const gap = last.charge - last.paid;
      if (gap > 0.5) { const months = Math.floor(last.saldo / gap); const d = new Date(last.month + '-01T12:00'); d.setMonth(d.getMonth() + months); runOut = { months, month: d.toISOString().slice(0, 7), gap: r2(gap) }; }
    }
    return { rows, start: starts[0] || null, last, runOut };
  }
  function water(db) {
    return live(db.hwat).filter(w => w.from && w.to).sort((a, b) => a.from.localeCompare(b.from)).map(w => {
      const days = w.days || Math.round((new Date(w.to) - new Date(w.from)) / 864e5) || null, tot = w.totalM3 != null ? w.totalM3 : (w.coldM3 || 0) + (w.hotM3 || 0);
      return { ...w, days, per30: days ? r2(tot / days * 30) : null, cold30: days && w.coldM3 != null ? r2(w.coldM3 / days * 30) : null, hot30: days && w.hotM3 != null ? r2(w.hotM3 / days * 30) : null, cost30: days && w.cost != null ? r2(w.cost / days * 30) : null };
    });
  }
  function heat(db) { return live(db.hheat).sort((a, b) => (a.from || '').localeCompare(b.from || '')); }
  function power(db) {
    const inv = live(db.hpow).filter(p => p.kind !== 'powerCorr' && p.from && p.to).sort((a, b) => a.from.localeCompare(b.from)).map(p => {
      const days = Math.round((new Date(p.to) - new Date(p.from)) / 864e5) + 1;
      return { ...p, days, perDay: p.kwh != null ? r2(p.kwh / days) : null, perKwh: p.kwh ? Math.round(p.gross / p.kwh * 1000) / 1000 : null, perMonth: p.gross != null ? r2(p.gross / days * 30.4) : null };
    });
    // rozbicie na lata kalendarzowe proporcjonalnie do dni
    const years = {};
    for (const p of inv) { const a = new Date(p.from + 'T12:00'), b = new Date(p.to + 'T12:00'); for (let d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) { const y = years[d.getFullYear()] = years[d.getFullYear()] || { year: d.getFullYear(), kwh: 0, gross: 0, days: 0 }; y.kwh += (p.kwh || 0) / p.days; y.gross += (p.gross || 0) / p.days; y.days++; } }
    const ys = Object.values(years).map(y => ({ year: y.year, kwh: Math.round(y.kwh), gross: r2(y.gross), days: y.days, perDay: r2(y.kwh / y.days), perMonth: r2(y.gross / y.days * 30.4), perKwh: y.kwh ? Math.round(y.gross / y.kwh * 1000) / 1000 : null }));
    const corr = live(db.hpow).filter(p => p.kind === 'powerCorr');
    // koszt każdego składnika (stawka × Twoje zużycie dzień po dniu, opłaty miesięczne proporcjonalnie do dni, z VAT 23%)
    const R0 = live(db.hrate).map(r => ({ id: r.id, name: r.name || POWER_NAME[r.id] || r.id, unit: r.unit || POWER_UNIT[r.id] || '', ch: (r.ch || []).slice().sort((a, b) => a[0].localeCompare(b[0])) })).filter(r => r.ch.length);
    const rateAt = (r, m) => { let v = r.ch[0][1]; for (const [mm, p] of r.ch) if (mm <= m) v = p; return v; };
    const VAT = 1.23, by = {}, first = {}; for (const r of R0) first[r.id] = r.ch[0][1];
    for (const p of inv) {
      // z pozycji faktury (dokładnie), a gdy ich nie ma – ze stawek × zużycie
      let comp = {}, atFirst = 0;
      if (p.parts) { for (const k in p.parts) comp[k] = p.parts[k] * VAT; for (const k in p.lines || {}) for (const it of p.lines[k]) atFirst += it.qty * (first[k] ?? it.price) * VAT; }
      else { for (const r of R0) { const v = /kWh/.test(r.unit) ? rateAt(r, p.from.slice(0, 7)) * p.kwh : rateAt(r, p.from.slice(0, 7)) * p.days / 30.4; comp[r.id] = v * VAT; atFirst += (/kWh/.test(r.unit) ? first[r.id] * p.kwh : first[r.id] * p.days / 30.4) * VAT; } }
      const a = new Date(p.from + 'T12:00'), b = new Date(p.to + 'T12:00'), perDay = (p.kwh || 0) / p.days;
      for (let d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) {
        const y = d.getFullYear(), Y = by[y] = by[y] || { year: y, days: 0, kwh: 0, comp: {}, firstRates: 0, gross: 0 };
        Y.days++; Y.kwh += perDay; Y.gross += (p.gross || 0) / p.days; Y.firstRates += atFirst / p.days;
        for (const k in comp) Y.comp[k] = (Y.comp[k] || 0) + comp[k] / p.days;
      }
      p.calc = r2(Object.values(comp).reduce((x, v) => x + v, 0));
    }
    const bk = Object.values(by).sort((a, b) => a.year - b.year).map(Y => ({ year: Y.year, days: Y.days, kwh: Math.round(Y.kwh), gross: r2(Y.gross), comp: Object.fromEntries(Object.entries(Y.comp).map(([k, v]) => [k, r2(v)])), total: r2(Object.values(Y.comp).reduce((x, v) => x + v, 0)), atFirst: r2(Y.firstRates) }));
    const comps = R0.map(r => ({ id: r.id, name: r.name, unit: r.unit }));
    const rates = live(db.hrate).map(r => ({ ...r, ch: (r.ch || []).slice().sort((a, b) => a[0].localeCompare(b[0])) }));
    return { inv, years: ys.sort((a, b) => a.year - b.year), corr, rates, breakdown: { years: bk, comps } };
  }
  // procentowa zmiana od pierwszej do ostatniej wartości
  const pct = (a, b) => a ? Math.round((b - a) / a * 100) : null;

  const DH = { COLLS, KIND_NAMES, NOTICE_NAME, POWER_NAME, amt, classify, parse, parseNotice, parseWater, parseHeat, parseLedger, parsePower, apply, importJson, ensure, notices, noticeAt, noticeRates, ledger, water, heat, power, pct, addRate };
  if (typeof module !== 'undefined' && module.exports) module.exports = DH; else root.DH = DH;
})(typeof window !== 'undefined' ? window : globalThis);
