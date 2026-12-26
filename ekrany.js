/* Domowe Finanse – pięć głównych ekranów (Start, Wydatki, Plan, Majątek, Firma) i spis Ustawień.
   Każdy ekran odpowiada na jedno pytanie. Pieniądze firmy są tylko na ekranie Firma, pozostałe liczą się z widoku prywatnego.
   Obliczenia są w core.js; tu jest tylko układ i to, co użytkownik klika. Główny skrypt przekazuje potrzebne funkcje (Ekrany(A)). */
window.Ekrany = function (A) {
  'use strict';
  const { LITE, $, $$, esc, zl0, zl2, fmtD, todayIso, MONTHS, DOW, dialog, closeDlg, toast, persist, render, show, prevM, mLabel, mRange, monthEnd } = A;
  const V = LITE ? 'all' : 'prywatne'; // w Budżecie domowym nie ma firmy – liczy się wszystko
  const MIES = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
  const MIES_D = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
  const DNI = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
  const mN = m => MIES[+m.slice(5, 7) - 1], wielka = s => s[0].toUpperCase() + s.slice(1);
  const addD = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return A.isoD(d); };
  const ile = (a, b) => Math.round((new Date(a + 'T12:00') - new Date(b + 'T12:00')) / 864e5);
  const dzienDo = iso => +iso.slice(8, 10) + ' ' + MIES_D[+iso.slice(5, 7) - 1];
  const kiedy = iso => { const n = ile(iso, todayIso()), k = iso.slice(8, 10) + '.' + iso.slice(5, 7); return n === 0 ? 'dziś, ' + k : n === 1 ? 'jutro, ' + k : n === -1 ? 'wczoraj, ' + k : DNI[new Date(iso + 'T12:00').getDay()] + ' ' + k + (iso.slice(0, 4) !== todayIso().slice(0, 4) ? '.' + iso.slice(0, 4) : ''); };
  // przy dniu miesiąca z boku wystarczy miesiąc i odległość: „27 grudnia, za 4 dni”
  const zaIle = iso => { const n = ile(iso, todayIso()); return dzienDo(iso) + ', ' + (n === 0 ? 'dziś' : n === 1 ? 'jutro' : n === -1 ? 'wczoraj' : n > 0 ? 'za ' + n + ' dni' : -n + ' dni temu'); };
  const plr = (n, one, few, many) => n + ' ' + (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? few : many);
  // przy własnym dniu miesiąca sama nazwa myli, więc dopisuję daty: „28 listopada – 27 grudnia”
  const zakres = m => { const r = mRange(m); return r.from.slice(8) === '01' ? '' : dzienDo(r.from) + ' – ' + dzienDo(r.to); };
  const pln = t => DF.pln(A.db, t), uiE = { skip: new Set(), poz: 60, wsz: false, extra: {}, stycz: false };
  const dt = (d, pil) => `<span class="dt${pil ? ' pil' : ''}"><b>${+d.slice(8, 10)}</b><i>${DOW[new Date(d + 'T12:00').getDay()]}</i></span>`; // dzień miesiąca z lewej strony wiersza
  const wiersz = (a, b, v, o = {}) => `<${o.tag || 'button'} class="wi${o.cls ? ' ' + o.cls : ''}" ${o.attr || ''}>${o.data ? dt(o.data, o.hot) : ''}<span class="wn"><b>${esc(a)}</b>${b ? `<small${o.hot ? ' class="hot"' : ''}>${esc(b)}</small>` : ''}</span><span class="wk">${v}</span></${o.tag || 'button'}>`;
  const strz = '<svg class="st" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>', ptk = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 13 4 4L19 7"/></svg>';
  const sekcja = (t, b, r = '') => `<section class="se"><div class="sh"><h2>${esc(t)}</h2>${r}</div>${b}</section>`;
  const tabela = rows => `<div class="skad">${rows.map(([a, v, b]) => `<div${b ? ' class="raz"' : ''}><span>${a}</span><span class="num">${v}</span></div>`).join('')}</div>`;
  // żółte pole (gora) i kolumny pod nim: na telefonie jedna pod drugą, na komputerze obok siebie; puste pomijam
  const ekran = (id, gora, kolumny, cls = '', nad = '') => { const k = kolumny.filter(Boolean); $('#v-' + id).innerHTML = `<div class="ek"><div class="gora${cls ? ' ' + cls : ''}">${gora}</div>${nad}<div class="spod" style="--ile:${k.length}">${k.map(x => `<div class="kol">${x}</div>`).join('')}</div></div>`; };
  const na = (sel, fn, root) => (root || document).querySelectorAll(sel).forEach(el => { el.onclick = () => fn(el); });
  const tryb = () => A.who !== 'all' && A.mod.wspolne && A.db.settings.udzial ? 'share' : 'cash';

  // ---------- liczenie ----------
  // widok prywatny: transakcje prywatne oraz koszty firmy zapłacone prywatnie (te pomniejszają wypłatę z firmy, nie są wydatkiem)
  const pryw = t => V === 'all' || t.scope === 'prywatne' || (t.scope === 'firma' && !t.xfer && DF.txAcc(A.db, t) !== 'business');
  const sum = txs => DF.summary(A.db, txs, tryb(), V);
  function poMies() { const by = {}; for (const t of A.allTx()) if (pryw(t)) (by[DF.cycM(t.date)] = by[DF.cycM(t.date)] || []).push(t); return by; }
  // „Odłożone” z podsumowania dzielę na oszczędności i inwestycje – te same zasady co w DF.summary, więc suma zawsze się zgadza
  function odlozone(txs, sav) {
    let inv = 0;
    for (const t of txs) {
      if (t.deleted) continue; const v = pln(t) * DF.factor(t, tryb()), own = DF.txAcc(A.db, t);
      if (t.xfer) { if (!['savings', 'invest', 'goal'].includes(own) && t.xfer.type === 'invest') inv -= v; }
      else if (own === 'invest' && DF.kindOf(A.db, t.cat) !== 'tr' && !(V === 'prywatne' && t.scope === 'firma')) inv += v;
    }
    return { inv, osz: sav - inv };
  }

  // ---------- rachunki i oznaczanie „opłacone” ----------
  // Oznaczenie tylko zdejmuje sprawę z list. Pieniądze odejmuję od wolnych środków, dopóki przelewu nie widać na wyciągu.
  const bKey = u => (u.key || u.name) + '|' + u.date, oplac = () => A.db.settings.oplacone || {};
  const zapl = u => !!oplac()[bKey(u)];
  function ustawOplacone(u, on) {
    const p = { ...oplac() }, stare = Date.now() - 120 * 864e5;
    for (const k in p) if (p[k] < stare) delete p[k];
    if (on) p[bKey(u)] = Date.now(); else delete p[bKey(u)];
    A.db.settings.oplacone = p; A.db.settings.upd = Date.now(); persist(); render();
  }
  function oplacone(u) { ustawOplacone(u, true); toast(u.name + ': opłacone', 7000, () => ustawOplacone(u, false)); }
  // przelew do ZUS lub urzędu wykryty jako stała płatność to ten sam podatek, który mam już z terminem – pokazuję go raz (tak jak DF.firmWithdraw)
  function bezDubli(l) {
    const fx = l.some(u => u.scope === 'firma' && u.src === 'fixed') ? DF.fixedList(A.db, todayIso()) : [], sa = (A.db.settings.taxDates || {}).on !== false || l.some(u => u.src === 'infakt');
    return !sa ? l : l.filter(u => !(u.scope === 'firma' && u.src === 'fixed' && ((fx.find(f => f.key === u.key) || {}).tk || /zus|\bpit\b|\bppe\b|ryczał|\bvat\b|urz[aą]d skarb/i.test(u.name || ''))));
  }
  const doZaplaty = (dni, firma) => bezDubli(DF.upcoming(A.db, todayIso(), dni)).filter(u => u.kind !== 'inc' && (firma ? u.scope === 'firma' : u.scope !== 'firma') && !zapl(u) && !['paid', 'paidInfakt', 'zero'].includes(u.state));
  const MIEJSC = ['styczniu', 'lutym', 'marcu', 'kwietniu', 'maju', 'czerwcu', 'lipcu', 'sierpniu', 'wrześniu', 'październiku', 'listopadzie', 'grudniu'];
  const wMies = m => 'w ' + MIEJSC[+m.slice(5, 7) - 1], okolo = n => (n.approx ? 'ok. ' : '') + zl0.format(n.sum);
  // podatki i ZUS płatne w następnym miesiącu – „Możesz wypłacić” ich nie odejmuje, więc mówię o nich przy kwocie
  const nastTxt = n => !n.items.length ? '' : n.sum >= 1 ? `${wielka(wMies(n.month))} do zapłaty będzie jeszcze ${okolo(n)} podatków i ZUS. Tej kwoty tu nie odjąłem.` + (n.unknown ? ' Części kwot jeszcze nie znam.' : '')
    : n.unknown ? `${wielka(wMies(n.month))} do zapłaty będą jeszcze podatki i ZUS. Nie znam ich kwot i ich tu nie odjąłem.` : '';
  const kwU = u => u.amount ? zl2.format(u.amount) : u.sr ? 'ok. ' + zl0.format(u.sr) : 'kwota nieznana'; // sr: średnia z 6 miesięcy
  const koniecM = () => monthEnd(todayIso().slice(0, 7));
  // Start i Plan liczą do tego samego dnia: do wypłaty z ustawień, a bez niej do końca miesiąca
  const maWyplate = () => (A.db.settings.cycle || {}).day >= 1, doKiedy = () => maWyplate() ? addD(todayIso(), A.upHorizon().n) : koniecM();
  const wolneSr = () => DF.freeCash(A.db, todayIso(), maWyplate() ? doKiedy() : '');

  // ---------- START ----------
  // podobne transakcje (ten sam sklep lub rachunek, ta sama propozycja) to jedna sprawa – jedna decyzja porządkuje wszystkie
  function grupyTx() {
    const od = addD(todayIso(), -45), g = {}, stare = [];
    for (const t of A.allTx()) if (A.isTodo(t)) { if (!A.mod.firma && !pryw(t)) continue; if (t.date < od) { stare.push(t); continue; } const k = (t.amount < 0 ? '-' : '+') + (t.cpAcc || DF.merchantKey(t) || DF.label(t)) + '|' + t.cat; (g[k] = g[k] || []).push(t); }
    return { g: Object.entries(g).map(([k, ts]) => ({ typ: 'kat', k: 'kat:' + k, ts: ts.sort((a, b) => b.date.localeCompare(a.date)) })).sort((a, b) => (a.ts[0].by === 'fallback' ? 0 : 1) - (b.ts[0].by === 'fallback' ? 0 : 1) || b.ts.length - a.ts.length || b.ts[0].date.localeCompare(a.ts[0].date)), stare };
  }
  $('#v-start').addEventListener('click', e => { if (e.detail > 0 && Date.now() < (uiE.blok || 0) && e.target.closest('#sprawa')) { e.stopPropagation(); e.preventDefault(); } }, true);
  function sprawy() {
    const rach = doZaplaty(7, false).concat(A.mod.firma ? doZaplaty(7, true) : []).sort((a, b) => a.date.localeCompare(b.date)).map(u => ({ typ: 'rach', k: 'rach:' + bKey(u), u }));
    const { g, stare } = grupyTx(), inne = A.homeTodo().map(x => ({ typ: 'inne', k: x.k, x }));
    if (stare.length) inne.push({ typ: 'inne', k: 'stare', x: { k: 'td:stare', t: plr(stare.length, 'starsza transakcja czeka', 'starsze transakcje czekają', 'starszych transakcji czeka') + ' na potwierdzenie kategorii', s: 'Możesz zatwierdzić wiele naraz.', b: 'Przejrzyj', go: () => show('rev') } });
    const h = A.db.settings.todoHide || {}, w = inne.filter(s => !(h[s.x.k] && (h[s.x.k] === 'always' || h[s.x.k] > todayIso())));
    return [...w.filter(s => s.x.p === 1), ...rach, ...g, ...w.filter(s => s.x.p !== 1)];
  }
  function podpowiedzi(t) {
    const kind = t.amount < 0 ? 'exp' : 'inc', ok = c => { const x = DF.catOf(A.db, c); return x && !DF.LOCKED.includes(c) && (x.kind === kind || c === t.cat) && (x.scope === 'firma') === (t.scope === 'firma') && !/^Inne /.test(c); };
    const cnt = {}, od = addD(todayIso(), -180), mk = DF.merchantKey(t);
    for (const x of A.allTx()) if (!x.xfer && x.date >= od && (x.amount < 0) === (t.amount < 0) && (x.ok || x.manual)) cnt[x.cat] = (cnt[x.cat] || 0) + (mk && DF.merchantKey(x) === mk ? 1000 : 1);
    const naj = Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(x => x[0]), dom = kind === 'exp' ? ['Zakupy spożywcze', 'Jedzenie', 'Zakupy osobiste', 'Zakupy', 'Zdrowie', 'Transport', 'Restauracje', 'Dom'] : ['Wynagrodzenie', 'Zwroty'];
    const wsz = A.catsSorted(kind).map(c => c.name), pierw = /^Inne /.test(t.cat || '') ? [] : [t.cat];
    return [...new Set([...pierw, ...naj, ...dom, ...wsz])].filter(ok).slice(0, 4);
  }
  function nadajKat(ts, cat) {
    const c = DF.catOf(A.db, cat), t = ts[0], przed = ts.map(x => [x, { cat: x.cat, manual: x.manual, by: x.by, ok: x.ok, scope: x.scope }]), bylo = JSON.stringify(A.db.rules);
    const zmiana = t.cat !== cat || t.by === 'default' || t.by === 'fallback', zwrot = t.amount > 0 && c && c.kind === 'exp';
    for (const x of ts) { if (x.cat !== cat) { x.cat = cat; x.manual = true; x.by = 'manual'; if (c && c.scope) x.scope = c.scope; } x.ok = true; x.upd = Date.now(); }
    const regula = zmiana && !zwrot, bezReguly = () => { const st = JSON.parse(bylo), ids = new Set(st.map(r => r.id)); for (const r of A.db.rules) if (!ids.has(r.id)) { r.deleted = true; r.upd = Date.now(); } else { const o = st.find(x => x.id === r.id); if (o && (o.upd || 0) !== (r.upd || 0)) Object.assign(r, o, { upd: Date.now() }); } };
    if (regula) A.saveRule(DF.ruleKey(t), { sign: t.amount < 0 ? -1 : 1, cat, scope: (c && c.scope) || '', cond: null });
    persist(); render();
    toast(DF.label(t) + ': ' + cat + (ts.length > 1 ? ' (' + plr(ts.length, 'transakcja', 'transakcje', 'transakcji') + ')' : '') + (regula ? '. Zapamiętam na przyszłość.' : ''), regula ? 9000 : 7000, () => {
      for (const [x, o] of przed) { const y = A.db.tx[x.id] || x; Object.assign(y, o); y.upd = Date.now(); }
      if (regula) bezReguly();
      persist(); render();
    }, regula ? { t: 'Tylko ten raz', fn: () => { bezReguly(); persist(); render(); toast('Zmieniam tylko teraz, bez zapamiętywania'); } } : null);
  }
  // góra karty: po lewej nazwa i opis, po prawej kwota – ten sam układ co wiersze niżej
  const kartaG = (n, opis, kwota) => `<div class="kh"><div><div class="kn">${esc(n)}</div>${opis}</div>${kwota ? `<div class="kw">${kwota}</div>` : ''}</div>`;
  function kartaKat(ts) {
    const t = ts[0], op = podpowiedzi(t), znana = t.by !== 'fallback' && op[0] === t.cat, raz = ts.reduce((a, x) => a + x.amount, 0);
    return kartaG(DF.label(t), `<span class="mu">${t.amount > 0 ? 'Wpływ, ' : ''}${ts.length > 1 ? plr(ts.length, 'transakcja', 'transakcje', 'transakcji') + ', ostatnia ' : ''}${esc(kiedy(t.date))}</span>`, A.money(Math.abs(ts.length > 1 ? raz : t.amount), t.cur)) + `<span class="pyt">${znana ? 'Czy to dobra kategoria?' : 'Jaka to kategoria?'}</span>
      <div class="op">${op.map((c, i) => `<button data-kat="${esc(c)}"${znana && !i ? ' class="primary"' : ''}>${esc(c)}</button>`).join('')}</div>
      <div class="kd"><button class="link" data-inna>Inna kategoria</button><button class="link" data-szcz>Szczegóły</button><button class="link" data-pozniej>Później</button></div>`;
  }
  const stalaU = u => u && u.src === 'fixed' ? DF.fixedList(A.db, todayIso()).find(f => f.key === u.key && !f.raz) : null;
  const terminU = (u, wFirmie) => `<span${u.overdue ? ' class="hot"' : ''}>${u.overdue ? 'Po terminie' : 'Do zapłaty'}: ${esc(kiedy(u.date))}${u.scope === 'firma' && !wFirmie ? ', firma' : ''}</span>`;
  const kartaRach = u => kartaG(u.name, terminU(u), u.amount || u.sr ? kwU(u) : '<span class="mu">kwoty jeszcze nie znam</span>') + `${u.overdue ? '<span class="pyt">Nie widzę tej płatności na wyciągu. Czy jest już opłacona?</span>' : ''}
      <div class="kp"><button class="primary" data-opl>Opłacone</button><button data-pozniej>Później</button></div>${stalaU(u) ? '<div class="kd"><button class="link" data-nst>To nie jest stała płatność</button></div>' : ''}`;
  const kartaInna = x => `<div class="kn">${esc(x.t)}</div>${x.s ? `<span class="mu">${esc(x.s)}</span>` : ''}<div class="kp"><button class="primary" data-go>${esc(x.b)}</button><button data-pozniej>Później</button></div>${x.wazna ? '' : '<div class="kd"><button class="link" data-ukryj>Nie pokazuj tej sprawy</button></div>'}`;
  function kiedyDalej() { const u = doZaplaty(45, false).concat(A.mod.firma ? doZaplaty(45, true) : []).sort((a, b) => a.date.localeCompare(b.date))[0]; return u ? `Następny termin: ${dzienDo(u.date)}, ${u.name}.` : 'Nie widzę żadnych zbliżających się terminów.'; }
  // wyliczenie wolnych środków stoi od razu pod kwotą; całe w oknie dopiero przy długiej liście rachunków
  const wolneW = (f, n) => { const it = f.items.slice(0, n), re = f.items.slice(n), kwo = u => u.amount ? (u.kind === 'inc' ? '+' : '−') + zl2.format(u.amount) : 'kwota nieznana', o = { tag: 'div', cls: 'lek' };
    const li = A.lastImport(); return wiersz('Na kontach bieżących', li ? 'z wyciągów do ' + dzienDo(li) : '', zl2.format(f.bal), o) + it.map(u => wiersz(u.name, (u.overdue ? 'po terminie, ' : '') + kiedy(u.date) + (u.kind !== 'inc' && zapl(u) ? ', opłacone, czekam na wyciąg' : ''), kwo(u), o)).join('')
      + (re.length ? wiersz('Pozostałe', plr(re.length, 'pozycja', 'pozycje', 'pozycji'), (s => (s < 0 ? '−' : '+') + zl2.format(Math.abs(s)))(re.reduce((a, u) => a + (u.kind === 'inc' ? 1 : -1) * (u.amount || 0), 0)), { attr: 'id="kWiecej"', cls: 'lek' }) : ''); };
  // ręczne wpisy nie zmieniają stanu konta z wyciągu, więc mówię, że kwota ich nie obejmuje
  const reczneTxt = () => { const od = mRange(A.curMonth()).from, s = A.allTx().filter(t => t.src === 'manual' && !t.xfer && t.amount < 0 && t.date >= od && t.date <= todayIso() && pryw(t)).reduce((a, t) => a - pln(t) * DF.factor(t, 'cash'), 0); return s >= 0.5 ? ` Wydatków dopisanych ręcznie (w tym miesiącu ${zl2.format(s)}) tu nie odejmuję, bo nie schodzą z konta, które widzę na wyciągu.` : ''; };
  function dlgWolne() { const f = wolneSr(); dialog('Wolne do ' + dzienDo(f.end), wolneW(f, 999) + wiersz('Wolne', '', `<b class="duza">${zl2.format(f.free)}</b>`, { tag: 'div', cls: 'razem' }), [{ label: 'Zamknij', primary: true }]); }
  const swiezosc = () => { const li = A.lastImport(); return li ? `Dane z wyciągów do ${dzienDo(li)}.` : ''; };
  function renderStart() {
    const as = todayIso(), list = sprawy(), ks = new Set(list.map(s => s.k)); for (const k of uiE.skip) if (!ks.has(k)) uiE.skip.delete(k);
    if (list.length && list.every(s => uiE.skip.has(s.k))) uiE.skip.clear();
    const s = list.find(x => x.k === uiE.wyb) || list.find(x => !uiE.skip.has(x.k)), n = list.length, kol = list.filter(x => x !== s && !uiE.skip.has(x.k)).concat(list.filter(x => x !== s && uiE.skip.has(x.k)));
    if (uiE.ost && uiE.ost !== (s || {}).k) uiE.blok = Date.now() + 400; uiE.ost = (s || {}).k; // szybkie drugie dotknięcie nie może trafić w przycisk następnej sprawy
    A.podtytul(''); $('#ekrT').textContent = 'Start';
    const karta = !s ? `<div class="kn">Wszystko zrobione</div><span class="mu">${esc(kiedyDalej())}</span>` : s.typ === 'kat' ? kartaKat(s.ts) : s.typ === 'rach' ? kartaRach(s.u) : kartaInna(s.x);
    const f = wolneSr(), fw = A.mod.firma ? DF.firmWithdraw(A.db, as, { accrued: !!(A.db.settings.fw || {}).accrued }) : null;
    const m = A.curMonth(), r = mRange(m), txs = (poMies()[m] || []).filter(t => t.date >= r.from && t.date <= r.to), S = sum(txs), o = odlozone(txs, S.sav);
    const cz = [['Wydatki', S.exp, 'a'], ['Odłożone', o.osz, 'b'], ['Inwestycje', o.inv, 'c'], ...(S.over >= 0.5 ? [['Nadpłata kredytu', S.over, 'e']] : []), ['Reszta', S.left, 'd']], raz = Math.max(1, cz.reduce((a, x) => a + Math.max(0, x[1]), 0));
    const nb = doZaplaty(30, false).concat(A.mod.firma ? doZaplaty(30, true) : []).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
    const mial = $('#sprawa') && $('#sprawa').contains(document.activeElement), pusto = !A.allTx().length;
    // pozostałe sprawy: widać, co czeka, i można zacząć od dowolnej
    const opisS = x => x.typ === 'kat' ? [DF.label(x.ts[0]), (x.ts.length > 1 ? plr(x.ts.length, 'transakcja', 'transakcje', 'transakcji') + ', ' : '') + (x.ts[0].by === 'fallback' ? 'bez kategorii' : 'kategoria: ' + x.ts[0].cat + '?'), A.money(Math.abs(x.ts.reduce((a, t) => a + t.amount, 0)), x.ts[0].cur)] : x.typ === 'rach' ? [x.u.name, (x.u.overdue ? 'po terminie, ' : '') + kiedy(x.u.date), x.u.amount || x.u.sr ? kwU(x.u) : ''] : [x.x.t, '', ''];
    const rodzS = x => x.typ === 'rach' ? 'Do zapłaty' : x.typ === 'kat' ? 'Kategorie do potwierdzenia' : x.x.p === 1 ? 'Ważne' : 'Pozostałe';
    // w skrócie po kilka spraw z każdej grupy, żeby rachunki nie zasłoniły kategorii
    const ileR = {}, skrot = kol.map(x => { const r = rodzS(x); ileR[r] = (ileR[r] || 0) + 1; return ileR[r] <= (x.typ === 'rach' ? 3 : 2); }), ukryte = skrot.filter(x => !x).length, W = kol.map((x, i) => [x, i]).filter(([, i]) => uiE.wszy || skrot[i]);
    const inneS = kol.length ? `<div class="inne" role="group" aria-label="Pozostałe sprawy">${W.map(([x, i], j) => { const [a, b, c] = opisS(x), gr = rodzS(x); return (!j || rodzS(W[j - 1][0]) !== gr ? `${j ? '</div>' : ''}<div class="gr"><h3>${gr}</h3>` : '') + `<button type="button" class="sp" data-wyb="${i}"><span>${esc(a)}${b ? `<small${x.typ === 'rach' && x.u.overdue ? ' class="hot"' : ''}>${esc(b)}</small>` : ''}</span><span class="num">${c}</span></button>`; }).join('')}</div>${ukryte ? `<button type="button" class="link" id="stWszy" aria-expanded="${!!uiE.wszy}">${uiE.wszy ? 'Pokaż mniej' : 'Pokaż jeszcze ' + plr(ukryte, 'sprawę', 'sprawy', 'spraw')}</button>` : ''}</div>` : '';
    const wolne = `<section class="se"><div class="sh"><h2>Wolne do ${dzienDo(f.end)}</h2><b class="duza" id="kWolne">${f.has ? zl2.format(f.free) : '—'}</b></div>${f.has ? wolneW(f, 5) + '<p class="mu">Odejmuję znane rachunki i raty. Codziennych zakupów nie zgaduję.' + (maWyplate() ? ' Najbliższej wypłaty jeszcze nie doliczam.' : '') + reczneTxt() + '</p>' : '<p class="mu">Nie widzę salda kont bieżących. Wczytaj wyciąg albo ustaw typ konta w Ustawieniach.</p>'}</section>`
      + (fw ? `<section class="se"><button class="wi razem" id="kFirma"><span class="wn"><b>Do wypłaty z firmy</b><small>${fw.has && fw.nast.sum >= 1 ? `bez ${okolo(fw.nast)} podatków i ZUS ${wMies(fw.nast.month)}` : 'po odjęciu podatków i kosztów do końca miesiąca'}</small></span><span class="wk"><b>${fw.has ? zl0.format(Math.max(0, fw.can)) : '—'}</b>${strz}</span></button></section>` : '');
    const mies = sekcja(wielka(mN(m)), `${zakres(m) ? `<p class="mu">${zakres(m)}</p>` : ''}<div class="mies"><div class="podz" aria-hidden="true">${cz.map(([, v, c]) => v > 0 ? `<i class="p-${c}" style="width:${(v / raz * 100).toFixed(2)}%"></i>` : '').join('')}</div>${wiersz('Wpływy', '', '<b class="wpl">' + zl0.format(S.inc) + '</b>', { tag: 'div' })}${cz.map(([l, v, c]) => `<div class="wi lek"><i class="kwa p-${c}"></i><span class="wn"><b>${l}</b></span><span class="wk${v < 0 ? ' hot' : ''}">${zl0.format(v)}</span></div>`).join('')}</div><p class="mu">Reszta to wpływy z tego miesiąca minus wydatki, odłożone${S.over >= 0.5 ? ', inwestycje i nadpłata kredytu' : ' i inwestycje'}. Nie liczę w niej pieniędzy, które masz już na kontach${A.mod.firma ? '. Tylko prywatne' : ''}${tryb() === 'share' ? ', ze wspólnych wydatków Twoja część' : ''}.</p>${!f.has && swiezosc() ? `<p class="mu sw">${esc(swiezosc())}</p>` : ''}`, '<button class="link" id="naCo">Na co poszło</button>');
    const rach = sekcja('Najbliższe rachunki', nb.length ? '<div>' + nb.map(u => wiersz(u.name, (u.overdue ? 'po terminie, ' : '') + zaIle(u.date) + (u.scope === 'firma' ? ', firma' : ''), kwU(u), { tag: 'div', data: u.date, hot: u.overdue || ile(u.date, as) <= 1 })).join('') + '</div>' : '<p class="mu">W najbliższych 30 dniach nic nie widzę.</p>', '<button class="link" id="doPlan">Cały plan</button>');
    ekran('start', `<h2 class="dz">Do zrobienia${n ? ` <span id="ileS">${n}</span>` : ''}</h2><div class="karta" id="sprawa" tabindex="-1">${karta}</div>${inneS}`, pusto ? [sekcja('Co zobaczysz po wczytaniu wyciągu', `<div>${[['Ile możesz jeszcze wydać', 'pieniądze na koncie po odjęciu rachunków do końca miesiąca'], ['Co trzeba zapłacić', 'stałe rachunki rozpoznaję sam i przypominam o terminach'], ['Na co poszły pieniądze', 'wydatki podzielone na kategorie, miesiąc po miesiącu']].map(([a, b]) => wiersz(a, b, '', { tag: 'div' })).join('')}</div><p class="mu">Wystarczy jeden plik z banku. Im więcej miesięcy, tym lepiej rozpoznam stałe rachunki.</p><button class="link" id="stPomoc">Jak to działa</button>`)] : [wolne, mies, rach]);
    na('#v-start [data-wyb]', b => { uiE.wyb = kol[+b.dataset.wyb].k; renderStart(); $('#sprawa').focus({ preventScroll: true }); if ($('#sprawa').getBoundingClientRect().top < 0) scrollTo(0, 0); });
    if ($('#stWszy')) $('#stWszy').onclick = () => { uiE.wszy = !uiE.wszy; renderStart(); const b = $('#stWszy'); (uiE.wszy ? $(`#v-start [data-wyb="${skrot.indexOf(false)}"]`) : b).focus({ preventScroll: true }); if (!uiE.wszy) b.scrollIntoView({ block: 'nearest' }); };
    if (mial) $('#sprawa').focus({ preventScroll: true }); // po decyzji klawiatura i czytnik ekranu trafiają na następną sprawę
    if (n === 1) $$('#sprawa [data-pozniej]').forEach(b => b.remove()); // jedynej sprawy nie ma za czym odłożyć
    if (!pusto) { $('#doPlan').onclick = () => show('plan'); if ($('#kWiecej')) $('#kWiecej').onclick = dlgWolne; if ($('#kFirma')) $('#kFirma').onclick = () => show('firma'); $('#naCo').onclick = () => { A.ui.month = m; wydReset(); show('wyd'); }; }
    if ($('#stPomoc')) $('#stPomoc').onclick = () => show('set:pomoc');
    if (!s) return;
    const box = $('#sprawa'), q = x => box.querySelector(x), dalej = () => { uiE.skip.add(s.k); uiE.wyb = ''; renderStart(); };
    if (q('[data-pozniej]')) q('[data-pozniej]').onclick = dalej;
    na('[data-kat]', b => nadajKat(s.ts, b.dataset.kat), box);
    if (q('[data-inna]')) q('[data-inna]').onclick = () => dialog(DF.label(s.ts[0]), `<label for="inK">Kategoria</label><select id="inK">${A.catOptions(s.ts[0].cat)}</select>`, [{ label: 'Zapisz', primary: true, onClick: () => { const c = $('#inK').value; setTimeout(() => nadajKat(s.ts, c), 0); } }, { label: 'Anuluj' }]);
    if (q('[data-szcz]')) q('[data-szcz]').onclick = () => s.ts.length === 1 ? A.txDialog(s.ts[0]) : dialog(DF.label(s.ts[0]), `<p class="mu">Wybierz transakcję, jeśli ma mieć inną kategorię niż pozostałe.</p>${lista(s.ts)}`, [{ label: 'Zamknij', primary: true }], b => na('[data-tx]', el => { closeDlg(); setTimeout(() => A.txDialog(A.db.tx[el.dataset.tx]), 0); }, b));
    if (q('[data-opl]')) q('[data-opl]').onclick = () => oplacone(s.u);
    if (q('[data-nst]')) q('[data-nst]').onclick = () => A.nieStala(stalaU(s.u));
    if (q('[data-go]')) q('[data-go]').onclick = () => s.x.go();
    if (q('[data-ukryj]')) q('[data-ukryj]').onclick = () => A.todoHideDialog(s.x);
  }

  // ---------- WYDATKI ----------
  function wydReset() { Object.assign(A.ui, { wGrp: '', wCat: '', wList: '', wQ: '' }); uiE.poz = 60; }
  wydReset();
  const opisTx = t => { const c = t.xfer ? 'przelew między kontami' : t.cat, np = DF.overpay(A.db, t); return c + (np === 1 ? ' · nadpłata' : np ? ' · w tym nadpłata ' + zl0.format(-pln(t) * np) : '') + (A.isTodo(t) ? ' · do potwierdzenia' : '') + (A.mod.wspolne && (t.split != null || t.payer === 'partner') ? ' · wspólne' : '') + (t.scope === 'firma' ? ' · firma' : ''); };
  function lista(ts) {
    let d = '', h = '';
    for (const t of ts) { if (t.date !== d) { d = t.date; h += `<h3 class="dz">${esc(kiedy(d))}</h3>`; } h += wiersz(DF.label(t), opisTx(t), `<span class="${t.amount > 0 ? 'wpl' : ''}">${t.amount > 0 ? '+' : ''}${A.money(t.amount, t.cur).replace(/^-/, '−')}</span>`, { attr: `data-tx="${esc(t.id)}"`, hot: false, cls: t.xfer ? 'ci' : '' }); }
    return h;
  }
  function renderWyd() {
    const ui = A.ui, by = poMies(), cur = A.curMonth(); if (ui.month > cur) ui.month = cur;
    const m = ui.month, y = m.slice(0, 4), wyd = {}, S = x => wyd[x] = wyd[x] || sum(by[x] || []), lata = Object.keys(by).map(x => x.slice(0, 4)).sort(), y0 = lata[0] || y;
    const ms = MONTHS.map((l, i) => ({ l, k: y + '-' + String(i + 1).padStart(2, '0') })), mx = Math.max(1, ...ms.map(x => S(x.k).exp));
    const s = S(m), pm = prevM(m), trwa = m === cur;
    // trwający miesiąc porównuję z tą samą liczbą dni poprzedniego, nie z całym; liczy się dzień ostatniego wyciągu
    const od = mRange(m).from, li = A.lastImport(), dzis = todayIso(), dop = li >= od && li < dzis ? li : dzis, doD = trwa ? [addD(mRange(pm).from, ile(dop, od)), mRange(pm).to].sort()[0] : '';
    const p = trwa ? sum((by[pm] || []).filter(t => t.date <= doD)) : S(pm), sP = trwa && dop < dzis ? sum((by[m] || []).filter(t => t.date <= dop)) : s, r = sP.exp - p.exp, niz = trwa ? 'do ' + dzienDo(doD) : 'miesiąc wcześniej';
    const pelne = ms.filter(x => x.k < cur && by[x.k]), rok = ms.reduce((a, x) => a + S(x.k).exp, 0), sr = pelne.length ? pelne.reduce((a, x) => a + S(x.k).exp, 0) / pelne.length : 0;
    A.podtytul(A.mod.firma ? 'tylko prywatne' : '');
    // rodzaje kategorii
    const grOf = c => { const x = DF.catOf(A.db, c), g = x && DF.groupOf(A.db, x); return g ? g.name : 'Pozostałe'; }, gr = {}, grP = {}, grT = {};
    for (const [c, v] of Object.entries(s.cats)) gr[grOf(c)] = (gr[grOf(c)] || 0) + v; for (const [c, v] of Object.entries(p.cats)) grP[grOf(c)] = (grP[grOf(c)] || 0) + v; for (const [c, v] of Object.entries(sP.cats)) grT[grOf(c)] = (grT[grOf(c)] || 0) + v;
    const g = Object.entries(gr).filter(x => Math.abs(x[1]) > 0.5).sort((a, b) => b[1] - a[1]), gm = Math.max(1, ...g.map(x => x[1]));
    const slup = (n, v, tv, pv, wmax, at) => /* v: cały miesiąc, tv i pv: te same dni w obu miesiącach */ `<button class="kat" ${at}><span class="kg"><b>${esc(n)}</b><span class="num">${zl0.format(v)}</span></span><span class="to"><i style="width:${Math.max(0, v / wmax * 100).toFixed(1)}%"></i></span>${by[pm] ? `<small>${Math.abs(tv - pv) < 0.5 ? 'tyle samo co' : zl0.format(Math.abs(tv - pv)) + (tv > pv ? ' więcej' : ' mniej') + ' niż'} ${niz}</small>` : ''}</button>`;
    // lista: wyszukiwanie w całej historii albo transakcje z miesiąca
    const q = (ui.wQ || '').trim(); let L = null, tyt = '', nad = '';
    if (q) {
      const pq = DF.parseQuery(q, +y); tyt = 'Wyniki w całej historii';
      L = A.allTx().filter(pryw).filter(t => DF.matchQuery(A.db, t, pq, DF.norm(t.title + ' ' + t.cp + ' ' + DF.label(t) + ' ' + (t.note || '') + ' ' + t.cat)));
    } else if (ui.wList === 'wsz') { tyt = 'Wszystkie transakcje'; L = by[m] || []; }
    else if (ui.wList === 'wpl') { tyt = 'Wpływy'; L = (by[m] || []).filter(t => !t.xfer ? DF.kindOf(A.db, t.cat) === 'inc' : DF.summary(A.db, [t], 'cash', V).inc !== 0); }
    else if (ui.wList === 'nad') { tyt = 'Nadpłata kredytu'; L = (by[m] || []).filter(t => sum([t]).over > 0); }
    else if (ui.wGrp) {
      tyt = ui.wGrp; const cs = Object.entries(s.cats).filter(([c, v]) => grOf(c) === ui.wGrp && Math.abs(v) > 0.5).sort((a, b) => b[1] - a[1]);
      if (cs.length > 1) nad = `<div class="kaf">${cs.map(([c, v]) => `<button data-wc="${esc(c)}" aria-pressed="${ui.wCat === c}">${esc(c)} <b>${zl0.format(v)}</b></button>`).join('')}</div>`;
      L = (by[m] || []).filter(t => !t.xfer && t.cat && grOf(t.cat) === ui.wGrp && (!ui.wCat || t.cat === ui.wCat) && DF.kindOf(A.db, t.cat) === 'exp' && DF.overpay(A.db, t) < 1 && !(V === 'prywatne' && t.scope === 'firma'));
    }
    if (L) L = L.slice().sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    const ls = L && L.length ? sum(L) : null, opisL = !ls ? '' : [plr(L.length, 'transakcja', 'transakcje', 'transakcji'), ui.wList === 'nad' && !q ? 'razem ' + zl2.format(ls.over) : ui.wGrp && !q ? 'razem ' + zl2.format(ls.exp) : '', ...(q || ui.wList === 'wsz' || ui.wList === 'wpl' ? [ls.exp && 'wydatki ' + zl2.format(ls.exp), ls.inc && 'wpływy ' + zl2.format(ls.inc)] : [])].filter(Boolean).join(', ');
    const sw = A.mod.wspolne ? A.swBalance() : null, wv = sw ? sw.v : 0, imie = A.partnerLabel();
    const wsp = !A.mod.wspolne ? '' : wiersz('Wspólne wydatki', !sw ? 'rozliczenia z drugą osobą' : Math.abs(wv) < 1 ? 'jesteście rozliczeni' : wv > 0 ? 'do zwrotu dla Ciebie' : 'do oddania: ' + imie, (sw && Math.abs(wv) >= 1 ? zl0.format(Math.abs(wv)) : '') + strz, { attr: 'id="wWsp"' });
    const pusto = !A.allTx().length;
    const kategorie = pusto ? '' : sekcja('Na co poszło', g.length ? g.map(([n, v]) => slup(n, v, grT[n] || 0, grP[n] || 0, gm, `data-g="${esc(n)}"${ui.wGrp === n && !q ? ' aria-current="true"' : ''}`)).join('') + (tryb() === 'share' ? '<p class="mu">Ze wspólnych wydatków liczę Twoją część.</p>' : '') : '<p class="mu">Brak wydatków w tym miesiącu.</p>')
      + (s.over >= 0.5 ? sekcja('Poza wydatkami', wiersz('Nadpłata kredytu', 'zmniejsza dług, więc nie liczę jej jako wydatku', zl0.format(s.over) + strz, { attr: 'id="wNad"' + (ui.wList === 'nad' && !q ? ' aria-current="true"' : '') })) : '');
    const nadR = ms.reduce((a, x) => a + S(x.k).over, 0);
    ekran('wyd', `<div class="karta"><div class="kn">${wielka(mN(m))}${y !== cur.slice(0, 4) ? ' ' + y : ''}</div>${zakres(m) ? `<span class="mu">${zakres(m)}</span>` : ''}<div class="wielka">${zl0.format(s.exp)}</div>${by[pm] ? `<span>${Math.abs(s.exp - sP.exp) >= 0.5 ? `Do ${dzienDo(dop)} było ` : ''}${zl0.format(Math.abs(r))} ${r >= 0 ? 'więcej' : 'mniej'} niż ${niz}</span>` : ''}</div>
      <div><div class="rok">${ms.map(x => { const v = S(x.k).exp, nie = x.k > cur || (!by[x.k] && x.k !== m); return `<button data-m="${x.k}" aria-pressed="${x.k === m}"${nie ? ' disabled' : ''} aria-label="${wielka(mN(x.k))}: ${zl0.format(v)}"><i style="height:${Math.max(nie ? 0 : 3, Math.round(v / mx * 92))}px"></i><span>${x.l}</span></button>`; }).join('')}</div>
      <div class="lata"><button class="arr" data-y="-1" aria-label="Poprzedni rok"${y > y0 ? '' : ' disabled'}>‹</button><span class="mu">${y}: razem <b>${zl0.format(rok)}</b>${pelne.length > 1 ? `, średnio ${zl0.format(sr)} miesięcznie` : ''}${nadR >= 0.5 ? `. Nadpłaty kredytu osobno: ${zl0.format(nadR)}` : ''}</span><button class="arr" data-y="1" aria-label="Następny rok"${y < cur.slice(0, 4) ? '' : ' disabled'}>›</button></div></div>`,
      [(L ? `<div class="wlewo">${kategorie}</div>` : `<div id="wTresc">${pusto ? '<section class="se"><p>Nie ma jeszcze transakcji.</p><button class="primary" id="wImp">Wczytaj wyciąg z banku</button></section>' : kategorie}</div>`),
      L && `<div id="wTresc"><section class="se"><div class="sh"><h2>${esc(tyt)}</h2><button class="link" id="wWroc"><span class="w-tel">Wróć do kategorii</span><span class="w-szer">Zamknij</span></button></div>${opisL ? `<p class="mu" id="wSuma">${opisL}</p>` : ''}${nad}${L.length ? lista(L.slice(0, uiE.poz)) : '<p class="mu">Nic tu nie pasuje.</p>'}${L.length > uiE.poz ? `<button id="wWiecej">Pokaż więcej (${L.length - uiE.poz})</button>` : ''}</section></div>`,
      pusto ? '' : sekcja('Transakcje', wierszWpl(s) + wiersz('Wszystkie transakcje', 'wpływy, wydatki i przelewy', plr((by[m] || []).length, 'pozycja', 'pozycje', 'pozycji') + strz, { attr: 'id="wWsz"' }) + wsp + wiersz('Filtry i zmiana wielu naraz', 'własny okres, konto, kwota, kategorie', strz, { attr: 'id="wFil"' }))], '',
      `<div class="nadk"><label for="wSz">Szukaj po nazwie, kategorii, kwocie lub dacie</label><input id="wSz" type="search" value="${esc(ui.wQ || '')}"></div>`);
    $('#v-wyd .ek').classList.toggle('obok', !!L);
    function wierszWpl(s) { return wiersz('Wpływy', m === cur ? 'w tym miesiącu' : mN(m), zl0.format(s.inc) + strz, { attr: 'id="wWpl"' }); }
    // otwarta kategoria albo lista: tytuł ma być widoczny, a czytnik i klawiatura zaczynają od niego
    const otworz = () => { A.navWyd(); renderWyd(); const h = $('#wTresc h2'); if (!h) return; const r = h.getBoundingClientRect(), g = A.paski(); if (r.top < g.gora || r.bottom > innerHeight - g.dol) $('#wTresc').scrollIntoView({ block: 'start' }); h.tabIndex = -1; h.focus({ preventScroll: true }); };
    na('#v-wyd [data-m]', b => { ui.month = b.dataset.m; ui.wCat = ''; ui.wQ = ''; uiE.poz = 60; A.navWyd(); renderWyd(); });
    na('#v-wyd [data-y]', b => { const ny = String(+y + +b.dataset.y), ost = Object.keys(by).filter(x => x.startsWith(ny) && x <= cur).sort().pop(); ui.month = ny === cur.slice(0, 4) ? cur : ost || ny + '-12'; ui.wCat = ''; renderWyd(); });
    na('#v-wyd [data-g]', b => { wydReset(); ui.wGrp = b.dataset.g; otworz(); });
    na('#v-wyd [data-wc]', b => { ui.wCat = ui.wCat === b.dataset.wc ? '' : b.dataset.wc; A.navWyd(); renderWyd(); });
    na('#v-wyd [data-tx]', b => A.txDialog(A.db.tx[b.dataset.tx]));
    const k = (id, fn) => { if ($(id)) $(id).onclick = fn; };
    k('#wWroc', A.wydWstecz); k('#wWsz', () => { wydReset(); ui.wList = 'wsz'; otworz(); }); k('#wWpl', () => { wydReset(); ui.wList = 'wpl'; otworz(); }); k('#wNad', () => { wydReset(); ui.wList = 'nad'; otworz(); }); k('#wWiecej', () => { uiE.poz += 100; renderWyd(); });
    k('#wWsp', () => show('sh')); k('#wImp', () => show('imp')); k('#wFil', () => A.doFiltrow(LITE ? '' : 'prywatne', q));
    $('#wSz').oninput = e => { ui.wQ = e.target.value; uiE.poz = 60; clearTimeout(uiE.h); uiE.h = setTimeout(() => { if (ui.view !== 'wyd') return; const p = $('#wSz').selectionStart; A.navWyd(); renderWyd(); const i = $('#wSz'); i.focus(); try { i.setSelectionRange(p, p); } catch (e) {} }, 250); };
  }

  // ---------- PLAN ----------
  function renderPlan() {
    const db = A.db, as = todayIso(), kon = doKiedy(), hz = ile(kon, as);
    const nast = monthEnd(prevM(as.slice(0, 7), -1)), wsz = DF.upcoming(db, as, Math.max(hz, ile(nast, as))).filter(u => u.scope !== 'firma');
    const teraz = wsz.filter(u => u.date <= kon && u.kind !== 'inc'), rach = teraz.filter(u => !zapl(u)), ozn = teraz.filter(zapl), wpl = wsz.filter(u => u.date <= kon && u.kind === 'inc'), dalej = wsz.filter(u => u.date > kon && u.kind !== 'inc');
    const suma = l => l.reduce((a, u) => a + (u.amount || 0), 0);
    A.podtytul(A.mod.firma ? 'tylko prywatne' : '');
    const pasek = Array.from({ length: 21 }, (_, i) => { const d = addD(as, i), n = rach.concat(dalej).filter(u => u.date === d && !zapl(u)).length; return `<div class="${n ? 'ma' : ''}${i ? '' : ' dzis'}${d.slice(8) === '01' && i ? ' nowy' : ''}"><span>${i ? DOW[new Date(d + 'T12:00').getDay()] : 'dziś'}</span><b>${+d.slice(8)}</b><i>${n || 0}</i></div>`; }).join('');
    const osD = {}; for (const u of rach.concat(dalej)) if (!zapl(u) && u.date >= as && ile(u.date, as) < 21) osD[u.date] = (osD[u.date] || 0) + 1;
    const osTxt = 'Najbliższe 21 dni. ' + (Object.keys(osD).sort().map(d => dzienDo(d) + ': ' + plr(osD[d], 'rachunek', 'rachunki', 'rachunków')).join(', ') || 'Bez rachunków') + '.';
    const poz = (u, i) => `<div class="ra">${wierszU(u, i)}<button class="ptk" data-opl="${i}" aria-label="Oznacz jako opłacone: ${esc(u.name)}">${ptk}</button></div>`;
    const wierszU = (u, i) => wiersz(u.name, (u.overdue ? 'po terminie, ' : '') + zaIle(u.date), kwU(u), { attr: `data-fx="${esc(u.key || '')}"`, data: u.date, hot: u.overdue || ile(u.date, as) <= 1 });
    let f = null; try { f = DF.forecastMonth(db, A.curMonth(), as, V); } catch (e) { console.error(e); }
    const ex = f ? f.rows.filter(r => r.kind === 'exp' && (r.budget != null || r.plan >= 50 || r.actual >= 50)).map(r => ({ r, nad: r.budget != null && Math.max(r.proj, r.actual) - r.budget >= 1 })).sort((a, b) => b.nad - a.nad || (b.r.budget != null) - (a.r.budget != null) || b.r.plan - a.r.plan) : [], nJuz = ex.filter(x => x.nad && x.r.actual > x.r.budget).length, nN = ex.filter(x => x.nad).length - nJuz;
    // kategoria nazwana jak cała grupa (Wydatki pokazują grupy) – dopisuję, że to tylko jej część
    const jakGrupa = c => { const x = DF.catOf(db, c), g = x && DF.groupOf(db, x); return g && g.name === c && db.categories.filter(y => !y.deleted && y.group === g.id).length > 1; };
    const bud = ({ r, nad }) => { const p = Math.max(1, r.plan), prz = Math.max(r.proj, r.actual); return `<button class="bu${nad ? ' nad' : ''}" data-bu="${esc(r.cat)}"><span class="kg"><b>${esc(r.cat)}</b><span class="num">${zl0.format(r.actual)} ${r.budget != null ? 'z ' + zl0.format(r.budget) : ''}</span></span>${r.budget == null ? '' : `<span class="to"><i style="width:${Math.min(100, Math.max(0, r.actual / p * 100)).toFixed(1)}%"></i><em style="left:calc(${Math.min(100, prz / p * 100).toFixed(1)}% - 3px)"></em></span>`}<small>${nad ? (r.actual > r.budget ? 'budżet przekroczony o ' + zl0.format(r.actual - r.budget) : 'przekroczysz o ' + zl0.format(r.proj - r.budget)) : 'prognoza ' + zl0.format(r.proj) + (r.budget == null ? ', zwykle ' + zl0.format(r.est || r.plan) : '')}${jakGrupa(r.cat) ? '. Tylko ta kategoria, bez reszty grupy' : ''}</small></button>`; };
    let fut = []; try { fut = DF.forecastRange(db, as, 6, V); } catch (e) { console.error(e); } const fm = Math.max(1, ...fut.map(x => Math.abs(x.left)));
    ekran('plan', `<div class="karta"><div class="kn">Do zapłaty do ${dzienDo(kon)}</div><div class="wielka">${zl2.format(suma(rach))}</div></div><div class="os" role="img" aria-label="${esc(osTxt)}">${pasek}</div>`,
      [sekcja('Do ' + dzienDo(kon), `<div class="rachunki">${rach.length ? rach.map(poz).join('') : '<p style="padding-top:14px"><b>Nic do zapłaty.</b></p>'}${wpl.map(u => wierszU({ ...u, overdue: false }, '').replace('<span class="wk">', '<span class="wk wpl">+')).join('')}</div>${ozn.length ? `<button class="link" id="plOzn">Oznaczone jako opłacone: ${ozn.length}</button>` : ''}${rach.length ? `<p class="mu">Kwadrat przy kwocie oznacza rachunek jako opłacony.${rach.some(u => u.src === 'fixed') ? ' Wybierz nazwę, żeby poprawić rachunek.' : ''}</p>` : ''}`)
      + sekcja('Kolejne rachunki', dalej.length ? `<p class="mu">Do ${dzienDo(nast)} razem ${zl0.format(suma(dalej))}.</p><div>${(uiE.stycz ? dalej : dalej.slice(0, 5)).map(u => wierszU(u, '')).join('')}</div>${dalej.length > 5 ? `<button class="link" id="plDal">${uiE.stycz ? 'Pokaż mniej' : 'Pokaż wszystkie (' + dalej.length + ')'}</button>` : ''}` : `<p class="mu">Do ${dzienDo(nast)} nie widzę innych rachunków.</p>`, '<button class="link" id="plStale">Stałe płatności</button>')
      + '<button id="plDodaj">Dodaj rachunek</button>',
      sekcja('Budżety kategorii', (zakres(A.curMonth()) ? `<p class="mu">${zakres(A.curMonth())}</p>` : '') + (f && f.months ? '' : '<p class="mu">Prognoza pojawi się, gdy wczytasz wyciągi z poprzednich miesięcy.</p>') + (nJuz || nN ? `<p class="hot">${[nJuz && plr(nJuz, 'kategoria przekroczyła budżet', 'kategorie przekroczyły budżet', 'kategorii przekroczyło budżet'), nN && plr(nN, 'kategoria go przekroczy', 'kategorie go przekroczą', 'kategorii go przekroczy').replace(/ go /, nJuz ? ' go ' : ' ').replace(/$/, nJuz ? '' : ' budżet')].filter(Boolean).join(', ')}.</p>` : '') + (uiE.wsz ? ex : ex.slice(0, 6)).map(bud).join('') + (ex.length > 6 ? `<button class="link" id="plWsz">${uiE.wsz ? 'Pokaż mniej' : 'Pokaż wszystkie (' + ex.length + ')'}</button>` : '') + (ex.length ? `<p class="mu">${ex.some(x => x.r.budget != null) ? 'Kreska to prognoza na koniec miesiąca. ' : ''}Wybierz kategorię, żeby ustawić budżet.</p>` : '')),
      (f && f.months ? sekcja('Prognoza: wpływy minus wydatki', `<div class="slupy sz">${fut.map((x, i) => `<div><b${x.left < 0 ? ' class="hot"' : ''}>${zl0.format(x.left).replace(/\s?zł/, '')}</b><i class="${x.left < 0 ? 's-w' : i ? 's-p' : 's-r'}" style="height:${Math.max(3, Math.round(Math.abs(x.left) / fm * 100))}px"></i><span>${MONTHS[+x.m.slice(5) - 1]}</span></div>`).join('')}</div><p class="mu">Pokazuje, czy miesiąc wyjdzie na plus. To nie stan konta: pieniędzy, które już masz, tu nie liczę. Odłożonych też nie odejmuję, więc wynik różni się od „Reszty” na Starcie.${f.rows.some(r => r.kind === 'exp' && r.budget != null) ? ' Tam, gdzie masz budżet, zakładam w kolejnych miesiącach, że wydasz go w całości.' : ''}${Object.values(DF.overpays(db)).some(x => x) ? ' Nadpłat kredytu tu nie zakładam.' : ''} Kwoty w złotych.</p>`) : '')
      + (LITE ? sekcja('Liczniki', '<p class="mu">Wpisuj stan prądu, wody lub gazu, a policzę zużycie i koszt.</p>', '<button class="link" id="plMies">Otwórz</button>') : '')], 'szer');
    na('#v-plan [data-opl]', b => oplacone(rach[+b.dataset.opl]));
    na('#v-plan [data-fx]', b => { const x = DF.fixedList(db, as).find(z => z.key === b.dataset.fx); if (x) A.fixDialog(x); });
    na('#v-plan [data-bu]', b => A.budgetDialog(b.dataset.bu, f.rows.find(r => r.cat === b.dataset.bu), V));
    const k = (id, fn) => { if ($(id)) $(id).onclick = fn; };
    k('#plWsz', () => { uiE.wsz = !uiE.wsz; renderPlan(); }); k('#plDal', () => { uiE.stycz = !uiE.stycz; renderPlan(); });
    k('#plStale', () => { A.ui.fixScope = V; show('fix'); }); k('#plMies', () => show('mies')); k('#plDodaj', () => A.rachunekDialog());
    k('#plOzn', () => dialog('Oznaczone jako opłacone', `<p class="mu">Znikną stąd same, gdy przelew pojawi się na wyciągu.</p>${ozn.map((u, i) => `<div class="ra">${wierszU({ ...u, overdue: false }, '')}<button data-cof="${i}">Cofnij</button></div>`).join('')}`, [{ label: 'Zamknij', primary: true }], b => na('[data-cof]', el => { closeDlg(); ustawOplacone(ozn[+el.dataset.cof], false); }, b)));
  }

  // ---------- MAJĄTEK ----------
  // spłata od dzisiejszego salda stałą kwotą co miesiąc – ten sam rachunek co w DF.loanSim
  function splata(bal, rata, proc) { const r = proc / 1200; let n = 0, od = 0; if (!(rata > bal * r + 0.005)) return null; while (bal > 0.005 && n < 1200) { const x = bal * r; od += x; bal = bal + x - Math.min(rata, bal + x); n++; } return { n, od }; }
  const okres = n => { const y = Math.floor(n / 12), m = n % 12; return [y && (y === 1 ? '1 rok' : plr(y, 'rok', 'lata', 'lat')), m && m + ' mies.'].filter(Boolean).join(' i ') || '0 mies.'; };
  function renderMaj() {
    const db = A.db, as = todayIso(), stany = DF.accBalances(db, as).filter(x => x.o.type !== 'business' && !(x.o.closed && x.o.closed <= as));
    const s = ty => stany.filter(x => x.o.type === ty).reduce((a, x) => a + (x.pl || 0), 0), osz = s('savings'), inw = s('invest'), raz = osz + inw;
    const kred = A.mod.kredyt ? Object.values(db.loans || {}).filter(l => !l.deleted && !l.paidOff).map(l => ({ l, r: DF.loanSim(db, l, as) })) : [], dlug = kred.reduce((a, x) => a + x.r.bal, 0);
    const wlasne = DF.ownList(db).filter(o => ['savings', 'invest', 'goal'].includes(o.type) && !(o.closed && o.closed <= as)), ost = o => (o.points || []).map(p => p.date).sort().pop() || '';
    const pyt = wlasne.filter(o => !o.accId && (!ost(o) || ile(as, ost(o)) > 30)).sort((a, b) => ost(a).localeCompare(ost(b)))[0];
    A.podtytul('');
    const TY = { savings: 'oszczędności', invest: 'inwestycje', personal: 'na bieżąco', goal: 'cel w banku, poza sumą' }, KOL = ['savings', 'invest', 'goal', 'personal'], rowsO = stany.slice();
    for (const o of wlasne) if (!stany.some(x => x.o.id === o.id)) rowsO.push({ o, bal: null, pl: null, cur: 'PLN' });
    rowsO.sort((a, b) => KOL.indexOf(a.o.type) - KOL.indexOf(b.o.type) || (b.pl || 0) - (a.pl || 0));
    const konta = () => sekcja('Wszystkie konta', rowsO.length ? `<div>${rowsO.map(x => wierszK(x)).join('')}</div>` : '<p class="mu">Nie ma jeszcze żadnych kont. Pojawią się po wczytaniu wyciągu. Konto bez wyciągu dodasz w Ustawieniach.</p>', '<button class="link" id="mjKonta">Zmień konta</button>');
    // kwota zawiera też przelewy po dniu wpisanego stanu – mówię o tym, żeby zgadzała się z bankiem
    const poStanie = x => { const p = (x.o.points || []).find(p => p.date === ost(x.o)), d = x.bal == null || !p ? 0 : x.bal - p.amount; return Math.abs(d) < 0.5 ? '' : d > 0 ? ' i późniejsze wpłaty' : ' i późniejsze wypłaty'; };
    const wierszK = x => wiersz(x.o.name, (TY[x.o.type] || '') + (x.o.accId ? '' : ost(x.o) ? ', stan z ' + fmtD(ost(x.o)) + poStanie(x) : ', brak stanu') + (x.cur !== 'PLN' ? x.pl != null ? ', ' + A.money(x.bal, x.cur) : ', brak kursu waluty' : ''), x.pl != null ? zl0.format(x.pl) : x.bal != null ? A.money(x.bal, x.cur) : 'wpisz stan', { attr: `data-ko="${esc(x.o.id)}"` });
    const kredyt = () => kred.length ? kred.map(({ l, r }, i) => { const mxn = Math.max(2000, Math.ceil(r.inst / 1000) * 1000); return `<section class="se kr" data-l="${i}"><div class="sh"><h2>${esc(l.name || 'Kredyt')}</h2><button class="link" data-szl>Szczegóły</button></div><div class="fakty"><div><small>Zostało</small><b>${zl0.format(r.bal)}</b></div><div><small>Rata</small><b>${zl0.format(r.inst)}</b></div><div><small>Oprocentowanie</small><b>${String(Math.round(r.rateNow * 100) / 100).replace('.', ',')}%</b></div></div>
        <div><div class="kg"><label for="nad${i}">Nadpłata co miesiąc</label><b data-ex></b></div><input id="nad${i}" type="range" min="0" max="${mxn}" step="100" value="${uiE.extra[l.id] || 0}"></div><div data-wy></div></section>`; }).join('') : sekcja('Kredyt', '<p>Policzę, ile zostało do spłaty i co da nadpłacanie.</p>', '<button class="link" id="mjKr">Dodaj kredyt</button>');
    const B = DF.scenarioBase(db, as, 12); if (uiE.odk == null) { uiE.odk = Math.max(0, Math.round(B.savAvg / 100) * 100); uiE.pro = db.settings.scen && db.settings.scen.savRate != null && db.settings.scen.savRate !== '' ? +db.settings.scen.savRate : 4; }
    const lata = () => sekcja('Za kilka lat', `<div><div class="kg"><label for="odk">Odkładam co miesiąc</label><b id="odkT"></b></div><input id="odk" type="range" min="0" max="${Math.max(6000, Math.ceil(uiE.odk / 1000) * 2000)}" step="100" value="${uiE.odk}"></div><div><div class="kg"><label for="pro">Zysk w skali roku</label><b id="proT"></b></div><input id="pro" type="range" min="0" max="10" step="0.5" value="${uiE.pro}"></div><div class="slupy sp" id="latS"></div><p id="latP">Przesuń pierwszy suwak, a pokażę, ile się uzbiera.</p><p class="mu">Szacunek bez podatku i inflacji. Zaczynam od dzisiejszej sumy${B.savAvg > 0 ? `; średnio odkładasz teraz ${zl0.format(B.savAvg)} miesięcznie` : ''}.</p>`);
    ekran('maj', `<div class="karta"><div class="kn">Odłożone i zainwestowane</div><div class="wielka">${zl0.format(raz)}</div></div><div class="karta pelna">${osz > 0 && inw > 0 ? `<div class="dziel"><i style="width:${Math.max(0, Math.min(100, osz / raz * 100)).toFixed(1)}%"></i></div>` : ''}<div class="kg"><span>Oszczędności <b>${zl0.format(osz)}</b></span><span>Inwestycje <b>${zl0.format(inw)}</b></span></div>
      ${dlug > 0 ? `<div class="kg lin"><span>Kredyt do spłaty</span><b>${zl0.format(dlug)}</b></div>` : ''}${pyt ? `<div class="karta mala"><span class="mu">${ost(pyt) ? 'Ostatni stan z ' + dzienDo(ost(pyt)) : 'Nie znam jeszcze stanu tego konta'}</span><div class="kg"><b>Ile masz dziś na: ${esc(pyt.name)}?</b><button class="primary" id="mjWpisz">Wpisz</button></div></div>` : ''}</div>`,
      [konta(), A.mod.kredyt && kredyt(), lata()]);
    na('#v-maj [data-ko]', b => dlgKonto(db.own[b.dataset.ko]));
    const k = (id, fn) => { if ($(id)) $(id).onclick = fn; };
    k('#mjWpisz', () => A.pointDialog(pyt)); k('#mjKonta', () => show('set:konta')); k('#mjKr', () => A.loanDialog(null, A.loanGuess()));
    $$('#v-maj .kr').forEach(el => { const { l, r } = kred[+el.dataset.l], sl = el.querySelector('input'), licz = () => {
      const x = +sl.value, a = splata(r.bal, r.inst, r.rateNow), b = splata(r.bal, r.inst + x, r.rateNow); uiE.extra[l.id] = x; el.querySelector('[data-ex]').textContent = x ? zl0.format(x) : 'bez nadpłaty';
      const kM = b && DF.addM(as.slice(0, 7), b.n); el.querySelector('[data-wy]').innerHTML = !b ? '<p class="hot">Rata nie pokrywa odsetek. Sprawdź dane kredytu.</p>' : `<span class="mu">Koniec spłaty</span><div class="sred">${mN(kM)} ${kM.slice(0, 4)}</div>${x && a ? `<div class="to gr"><i style="width:${(b.n / Math.max(1, a.n) * 100).toFixed(1)}%"></i></div><p>Wcześniej o <b>${okres(a.n - b.n)}</b>, a odsetki niższe o około <b>${zl0.format(a.od - b.od)}</b>.</p>` : `<p class="mu">Odsetki do końca: około ${zl0.format(b.od)}.</p>`}`; };
      sl.oninput = licz; licz(); el.querySelector('[data-szl]').onclick = () => show('loan'); });
    { const licz = () => { uiE.odk = +$('#odk').value; $('#latP').classList.toggle('hidden', raz >= 1 || uiE.odk > 0); uiE.pro = +$('#pro').value; $('#odkT').textContent = zl0.format(uiE.odk); $('#proT').textContent = String(uiE.pro).replace('.', ',') + '%';
      const w = [0, 5, 10, 15, 20].map(y => ({ y, v: zaLata(raz, uiE.odk, uiE.pro, y) })), mx = Math.max(1, ...w.map(x => x.v)); $('#latS').innerHTML = mx < 500 ? '' : w.map(x => `<div><b>${x.v >= 1e6 ? (x.v / 1e6).toFixed(2).replace('.', ',') + ' mln' : Math.round(x.v / 1000) + ' tys.'}</b><i class="s-z" style="height:${Math.max(3, Math.round(x.v / mx * 130))}px"></i><span>${x.y ? x.y + ' lat' : 'dziś'}</span></div>`).join(''); }; $('#odk').oninput = $('#pro').oninput = licz; licz(); }
  }
  const zaLata = (start, mies, proc, lat) => { let v = start; for (let i = 0; i < lat * 12; i++) v = v * (1 + proc / 1200) + mies; return v; };
  function dlgKonto(o) {
    const as = todayIso(), od = prevM(as.slice(0, 7), 11) + '-01', r = DF.savingsOverview(A.db, od, as).find(x => x.o.id === o.id), b = DF.accBalances(A.db, as).find(x => x.o.id === o.id);
    const zm = v => (v >= 0 ? '+' : '−') + zl0.format(Math.abs(v));
    dialog(o.name, `<div class="wielka">${b ? A.money(b.bal, b.cur) : '—'}</div>${r && r.has ? A.spark(r.fn, as.slice(0, 7)) + tabela([...(r.start != null ? [['Zmiana w 12 miesięcy', zm(r.now - r.start)]] : []), ['Wpłaty', zl0.format(r.inn)], ['Wypłaty', zl0.format(r.out)], ...(r.result ? [[`Wynik ${fmtD(r.result.from)}–${fmtD(r.result.to)}`, zm(r.result.value)]] : [])]) : ''}`,
      [...(o.accId ? [] : [{ label: 'Wpisz stan', primary: true, onClick: () => { setTimeout(() => A.pointDialog(o), 0); } }]), { label: 'Przelewy i transakcje', onClick: () => { setTimeout(() => A.ownTxDialog(o), 0); } }, { label: 'Zamknij' }]);
  }

  // ---------- FIRMA ----------
  function renderFirma() {
    const db = A.db, as = todayIso(), fw = DF.firmWithdraw(db, as, { accrued: !!(db.settings.fw || {}).accrued }), all = A.allTx(), y0 = as.slice(0, 4) + '-01-01', firm = all.filter(t => t.scope === 'firma' && t.date >= y0 && t.date <= as);
    A.podtytul('');
    if (!fw.has && !all.some(t => t.scope === 'firma')) { ekran('firma', `<div class="karta"><div class="kn">Zacznij od konta firmowego</div><span class="mu">Wczytaj wyciąg z konta firmowego i ustaw mu typ „firmowe”. Policzę, ile możesz wypłacić po odłożeniu podatków.</span><div class="kp"><button class="primary" id="fiImp">Wczytaj wyciąg</button><button id="fiKo">Ustaw typ konta</button></div></div>`, ['<section class="se"><p class="mu">Nie prowadzisz firmy? W Ustawieniach możesz wyłączyć tę część.</p></section>']); $('#fiImp').onclick = () => show('imp'); $('#fiKo').onclick = () => show('set:konta'); return; }
    const ta = DF.taxAverages(db, as, 6), ty = u => u.type || (/^ZUS/.test(u.name) ? 'zus' : /^PIT/.test(u.name) ? 'pit' : /VAT/.test(u.name) ? 'vat' : ''), kw = u => u.amount ? zl2.format(u.amount) : ta[ty(u)] > 0.5 ? 'ok. ' + zl0.format(ta[ty(u)]) : 'kwota nieznana';
    const term = doZaplaty(45, true), u0 = term[0], reszta = term.slice(1);
    const S = DF.summary(db, firm, 'cash', 'firma'), pc = DF.resolve(db, 'Przychód firmy'), zast = DF.zastapione(db), prz = firm.filter(t => t.cat === pc && !t.xfer && !zast.has(t.id)).reduce((a, t) => a + pln(t), 0);
    const jest = db.infakt && db.infakt.inv, mi = jest ? DF.matchInvoices(db).list : [], nie = mi.filter(i => !i.paidBank && !i.paidInfakt).sort((a, b) => (a.due || '').localeCompare(b.due || '')), tak = mi.filter(i => i.paidBank || i.paidInfakt).sort((a, b) => b.date.localeCompare(a.date)).slice(0, nie.length ? 2 : 3), br = jest ? DF.missingCosts(db) : [];
    ekran('firma', `<div class="karta"><div class="kn">Możesz wypłacić</div><div class="wielka">${fw.has ? zl0.format(Math.max(0, fw.can)) : '—'}</div><span>${fw.has ? `Tyle zostaje na koncie firmowym po podatkach i kosztach do ${dzienDo(fw.endM)}.` : 'Wczytaj wyciąg z konta firmowego, a policzę tę kwotę.'}</span>${fw.has && nastTxt(fw.nast) ? `<b id="fwNast">${nastTxt(fw.nast)}</b>` : ''}</div>
      <div class="karta mala">${u0 ? `<div class="kg"><div class="kn">${esc(u0.name)}</div><span class="duza">${kw(u0)}</span></div>${terminU(u0, true)}<div class="kp g8"><button class="primary" id="fiOpl">Opłacone</button></div>${stalaU(u0) ? '<div class="kd"><button class="link" id="fiNst">To nie jest stała płatność</button></div>' : ''}` : '<div class="kn">Nic do zapłaty</div><span class="mu">W najbliższych 45 dniach nie ma terminów.</span>'}</div>`,
      [fw.has && sekcja('Skąd ta kwota', '<div id="fwPanel"></div>'),
       sekcja('Kolejne terminy', reszta.length ? '<div>' + reszta.map((u, i) => `<div class="ra">${wierszF(u)}<button class="ptk" data-opl="${i}" aria-label="Oznacz jako opłacone: ${esc(u.name)}">${ptk}</button></div>`).join('') + '</div><p class="mu">Kwadrat przy kwocie oznacza płatność jako opłaconą.</p>' : '<p class="mu">Nie ma kolejnych terminów w najbliższych 45 dniach.</p>', '<button class="link" id="fiStale">Stałe koszty</button>')
        + sekcja('Wynik od początku roku', tabela([['Przychód', zl0.format(prz)], ['Koszty, z podatkami i ZUS', '−' + zl0.format(S.exp)], ['Zostało po kosztach', zl0.format(prz - S.exp), 1], ['Z tego na Twoje konto', zl0.format(S.draw)]]) + (prz ? '' : '<p class="mu">Nie widzę przychodów firmy. Sprawdź, czy jest wczytany wyciąg z konta firmowego.</p>'), '<button class="link" id="fiTx">Transakcje</button>'),
       (!jest ? sekcja('Faktury', '<p class="mu">Połącz inFakt, żeby widzieć prawdziwe kwoty podatków, faktury po terminie i brakujące faktury kosztowe.</p><button id="fiIfk">Połącz inFakt</button>') :
        sekcja('Brakuje faktur kosztowych', br.length ? br.slice(0, 4).map(t => `<div class="ra">${wierszT(t)}<button data-no="${esc(t.id)}">Nie potrzeba</button></div>`).join('') + (br.length > 4 ? `<button class="link" data-fak>Pokaż wszystkie (${br.length})</button>` : '') : '<p class="mu">Wszystkie wydatki firmowe mają faktury.</p>')
        + sekcja('Faktury sprzedaży', nie.slice(0, 5).concat(tak).map(i => wierszI(i)).join('') || '<p class="mu">Brak faktur.</p>', '<button class="link" data-fak>Wszystkie</button>'))]);
    function wierszF(u) { return wiersz(u.name, (u.overdue ? 'po terminie, ' : '') + zaIle(u.date) + (u.src === 'est' ? ', szacunek z faktur' : ''), kw(u), u.src === 'fixed' ? { attr: `data-fx="${esc(u.key)}"`, data: u.date, hot: u.overdue } : { tag: 'div', data: u.date, hot: u.overdue }); }
    function wierszT(t) { return wiersz(DF.label(t), kiedy(t.date), zl2.format(-pln(t)), { attr: `data-tx="${esc(t.id)}"` }); }
    function wierszI(i) { const z = i.paidBank || i.paidInfakt, po = !z && i.due && i.due < as; return wiersz(i.client || i.number, i.number + (z ? ', zapłacona' : po ? ', po terminie ' + plr(ile(as, i.due), 'dzień', 'dni', 'dni') : ', czeka na wpływ' + (i.due ? ', termin ' + fmtD(i.due) : '')), zl2.format(i.gross), { tag: 'div', hot: po }); }
    const k = (id, fn) => { if ($(id)) $(id).onclick = fn; };
    if (fw.has) A.renderFw(); k('#fiOpl', () => oplacone(u0)); k('#fiNst', () => A.nieStala(stalaU(u0))); na('#v-firma [data-fx]', b => { const x = DF.fixedList(db, as).find(z => z.key === b.dataset.fx); if (x) A.fixDialog(x); }); k('#fiIfk', () => show('set:ifk')); k('#fiTx', () => A.doFiltrow('firma', '')); k('#fiStale', () => { A.ui.fixScope = 'firma'; show('fix'); });
    na('#v-firma [data-opl]', b => oplacone(reszta[+b.dataset.opl])); na('#v-firma [data-fak]', () => show('fak')); na('#v-firma [data-tx]', b => A.txDialog(db.tx[b.dataset.tx]));
    na('#v-firma [data-no]', b => { const t = db.tx[b.dataset.no], us = on => { const x = A.db.tx[t.id]; x.noInv = on; x.upd = Date.now(); persist(); render(); }; us(true); toast(DF.label(t) + ': faktura niepotrzebna', 7000, () => us(false)); });
  }

  // ---------- USTAWIENIA ----------
  function renderUst() {
    const db = A.db, m = A.mod; A.podtytul('');
    const prz = (k, n, o) => `<div class="prz"><span><b id="pz-${k}">${n}</b><small>${o}</small></span><button role="switch" aria-checked="${!!m[k]}" aria-labelledby="pz-${k}" data-mod="${k}"><i></i></button></div>`;
    const w = (v, n, o) => wiersz(n, o, strz, { attr: `data-v="${v}"` }), il = DF.ownList(db).filter(o => !o.closed).length, kt = db.categories.filter(c => !c.deleted && !DF.LOCKED.includes(c.name)).length, rg = db.rules.filter(r => !r.deleted).length, P = db.settings.partner || {}, inf = db.settings.infakt || {};
    ekran('ust', `<div class="karta"><div class="kn">Czego używasz</div><span>Wyłączone części znikają z aplikacji. Dane zostają.</span></div><div>${LITE ? '' : prz('firma', 'Firma', 'podatki, faktury i wypłata z firmy')}${prz('kredyt', 'Kredyt', 'spłata i nadpłaty')}${LITE ? '' : prz('wspolne', 'Wspólne wydatki', 'rozliczenia z drugą osobą')}</div>`,
      [sekcja('Twoje finanse', w('set:kat', 'Kategorie', plr(kt, 'kategoria', 'kategorie', 'kategorii')) + w('set:reg', 'Zasady przypisywania', rg ? plr(rg, 'zapamiętana zasada', 'zapamiętane zasady', 'zapamiętanych zasad') : 'aplikacja jeszcze nic nie zapamiętała') + w('set:konta', 'Moje konta', plr(il, 'konto', 'konta', 'kont') + ' i kursy walut') + w('set:ty', 'Ty i Twój miesiąc', 'imię, dzień wypłaty, ukryte sprawy') + (m.wspolne ? w('set:para', 'Wspólne wydatki', P.name || P.label ? A.partnerLabel() + ', Twój udział ' + (P.share ?? 50) + '%' : 'jeszcze nie ustawione') : '')),
      sekcja('Dane i bezpieczeństwo', w('set:dysk', 'Dysk Google', A.mode === 'drive' ? 'połączony' : 'dane tylko na tym urządzeniu') + (m.firma ? w('set:ifk', 'inFakt', inf.key ? 'połączony' : 'niepołączony') : '') + (m.wspolne ? w('set:sw', 'Splitwise', A.swOn() ? 'połączony' : 'niepołączony') : '') + w('set:has', 'Kopia i hasło', 'kopia zapasowa, zmiana hasła, wylogowanie') + w('set:pomoc', 'Pomoc', 'jak zacząć i co gdzie jest'))]);
    na('#v-ust [data-v]', b => show(b.dataset.v));
    na('#v-ust [data-mod]', b => A.ustawMod(b.dataset.mod, b.getAttribute('aria-checked') !== 'true'));
  }

  Object.assign(A.widoki, { start: renderStart, wyd: renderWyd, plan: renderPlan, maj: renderMaj, firma: renderFirma, ust: renderUst });
  A.wydReset = wydReset;
  window.EkranyTest = { splata, zaLata, odlozone, sprawy, poMies, sum }; // dla testów (testy/index.html)
};
