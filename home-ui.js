/* Domowe Finanse – ekran Dom (czynsz, media i liczniki) oraz odczyt dokumentów (PDF, skany, zdjęcia) z folderu „Mieszkanie” na Dysku.
   Główny skrypt przekazuje mu wybrane funkcje i odczyt danych (HomeUI(A)). Biblioteki pdf.js i Tesseract
   leżą w /vendor (kopia w repozytorium) i są ładowane dopiero przy pierwszym dokumencie. */
window.HomeUI = function (A) {
  'use strict';
  if (A.LITE) return;
  const { $, $$, esc, zl0, zl2, fmtD, todayIso, MONTHS, dialog, closeDlg, toast, persist, render, syncState, Drive } = A;
  const VENDOR = new URL('vendor/', new URL(document.querySelector('script[src$="core.js"]').getAttribute('src'), location.href)).href;
  const ui2 = { busy: false };
  const COLORS = ['var(--w1)', 'var(--w2)', 'var(--w3)', 'var(--w4)', 'var(--w5)', 'var(--w6)', 'var(--rule)'];
  const GROUP_OF = { eksploatacja: 0, co_stala: 1, co_zaliczka: 1, cw_stala: 2, podgrzew_zaliczka: 2, zw_zaliczka: 3, odpady: 4 };
  const GROUP_NAMES = ['Eksploatacja', 'Ogrzewanie (C.O.)', 'Ciepła woda', 'Zimna woda i ścieki', 'Odpady', 'Inne'];
  const z2 = v => v == null || isNaN(v) ? '–' : zl2.format(v), d = iso => iso ? fmtD(iso) : '–';
  const mL = m => { const [y, mm] = m.split('-'); return MONTHS[+mm - 1].slice(0, 3) + ' ' + y; };
  const pctTxt = (a, b) => { const p = DH.pct(a, b); return p == null ? '' : `<span class="${p > 0 ? 'neg' : 'pos'}">${p > 0 ? '+' : ''}${p}%</span>`; };

  // ---------- znaczniki w głównej aplikacji ----------
  const sec = $('#v-mies'), box = document.createElement('div');
  box.innerHTML = `<style>@media(max-width:600px){#v-mies .hideN{display:none}}</style>
  <div class="gora szer"><div class="kpis" id="hmKpis"></div>
  <div class="op"><label class="btn glowny" style="margin:0"><input type="file" id="hmFile" class="ukryte" accept="application/pdf,image/*,.json" multiple>Dodaj dokument</label>
    <button id="hmScan">Sprawdź folder „Mieszkanie”</button><button id="hmManual">Wpisz ręcznie</button></div>
  <p class="mu" id="hmHint"></p></div>
  <div class="dol"><div class="panel hidden" id="hmQueueP"><h2>Dokumenty do zatwierdzenia</h2><div class="list2" id="hmQueue"></div></div>
  <div id="hmStat">
  <div class="grid2">
    <div class="panel"><h2>Opłata miesięczna w Spółdzielni</h2><div id="hmNotLeg" class="small mute" style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:6px"></div><svg id="hmNotSvg" width="100%" height="220" role="img" aria-label="Skład opłaty miesięcznej w kolejnych zawiadomieniach"></svg><div id="hmNotTbl" class="scroll"></div></div>
    <div class="panel"><h2>Stawki i podwyżki</h2><div id="hmRates" class="scroll"></div></div>
  </div>
  <div class="grid2">
    <div class="panel"><h2>Kartoteka i nadpłata</h2><div id="hmLed"></div></div>
    <div class="panel"><h2>Woda</h2><div id="hmWat" class="scroll"></div><h2>Ogrzewanie</h2><div id="hmHeat" class="scroll"></div></div>
  </div>
  <div class="panel"><h2>Prąd</h2><svg id="hmPowSvg" width="100%" height="200" role="img" aria-label="Średnie zużycie prądu na dobę w okresach rozliczeniowych"></svg><div id="hmPowYears" class="scroll"></div>
    <div class="row" style="justify-content:space-between;align-items:center;margin-top:16px;flex-wrap:wrap;gap:8px"><h3 style="margin:0">Ile kosztuje każdy składnik rachunku</h3><div class="seg" id="hmBkSeg" role="group" aria-label="Okres"><button data-p="m" aria-pressed="true">Średnio na miesiąc</button><button data-p="y" aria-pressed="false">Za rok</button></div></div>
    <div id="hmPowBk" class="scroll"></div>
    <details style="margin-top:10px"><summary style="cursor:pointer">Historia stawek (netto)</summary><div id="hmPowRates" class="scroll"></div></details>
    <details style="margin-top:6px"><summary style="cursor:pointer">Faktury i korekty</summary><div id="hmPowInv" class="scroll"></div></details></div>
  <div class="panel"><h2>Dokumenty</h2><div class="list2" id="hmDocs"></div></div></div></div>`;
  const licz = sec.firstElementChild; sec.prepend(box); $('#hmQueueP').after(licz); // najpierw kwoty, potem liczniki i szczegóły

  // ---------- odczyt plików ----------
  const Docs = (() => {
    let pdfjs = null, tw = null;
    const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Nie udało się wczytać biblioteki ' + src.split('/').pop())); document.head.appendChild(s); });
    async function pdfLib() { if (!pdfjs) { pdfjs = await import(VENDOR + 'pdfjs/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = VENDOR + 'pdfjs/pdf.worker.min.mjs'; } return pdfjs; }
    async function worker(step) {
      if (tw) return tw;
      if (!window.Tesseract) await loadScript(VENDOR + 'tesseract/tesseract.min.js');
      step && step('Przygotowuję rozpoznawanie tekstu (za pierwszym razem pobieram ok. 15 MB)…');
      tw = await Tesseract.createWorker('pol', 1, { workerPath: VENDOR + 'tesseract/worker.min.js', corePath: VENDOR + 'tesseract/core', langPath: VENDOR + 'tesseract/lang', gzip: false, workerBlobURL: false,
        logger: m => { if (step && m.status === 'recognizing text') step(`Rozpoznaję tekst… ${Math.round((m.progress || 0) * 100)}%`); } });
      await tw.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
      return tw;
    }
    // tekst PDF ułożony w linie (jak w wydruku): grupuję elementy po wysokości, w linii po kolei od lewej
    function toLines(items) {
      const rows = [];
      for (const it of items) { if (!it.str || !it.str.trim()) continue; const y = it.transform[5], x = it.transform[4]; let r = rows.find(r => Math.abs(r.y - y) < 2.5); if (!r) rows.push(r = { y, it: [] }); r.it.push({ x, s: it.str, w: it.width || 0 }); }
      rows.sort((a, b) => b.y - a.y);
      return rows.map(r => { r.it.sort((a, b) => a.x - b.x); let s = '', end = null; for (const t of r.it) { s += (end != null && t.x - end > 1 ? ' ' : '') + t.s; end = t.x + t.w; } return s.replace(/\s+/g, ' ').trim(); }).join('\n');
    }
    function fit(src, w, h, max) { const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0, c.width, c.height); return c; }
    async function extract(buf, name, mime, step) {
      const isPdf = /pdf/i.test(mime || '') || /\.pdf$/i.test(name) || new TextDecoder().decode(new Uint8Array(buf.slice(0, 5))) === '%PDF-';
      if (isPdf) {
        step && step('Czytam PDF…');
        const lib = await pdfLib(), doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise, pages = [];
        for (let i = 1; i <= doc.numPages; i++) pages.push(toLines((await (await doc.getPage(i)).getTextContent()).items));
        const text = pages.join('\n');
        if (text.replace(/\s/g, '').length >= 80 * doc.numPages) return { text, how: 'pdf' };
        // skan zapisany jako PDF – renderuję strony i rozpoznaję tekst
        const w = await worker(step), out = [];
        for (let i = 1; i <= Math.min(doc.numPages, 15); i++) {
          step && step(`Rozpoznaję stronę ${i} z ${doc.numPages}…`);
          const pg = await doc.getPage(i), v1 = pg.getViewport({ scale: 1 }), sc = Math.min(3, 1800 / v1.width), vp = pg.getViewport({ scale: sc });
          const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
          const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
          await pg.render({ canvasContext: x, viewport: vp }).promise;
          out.push((await w.recognize(c)).data.text);
        }
        return { text: out.join('\n'), how: 'ocr' };
      }
      if (/^image\//.test(mime || '') || /\.(jpe?g|png|webp|heic)$/i.test(name)) {
        const bmp = await createImageBitmap(new Blob([buf], { type: mime || 'image/jpeg' })), c = fit(bmp, bmp.width, bmp.height, 2400), w = await worker(step);
        step && step('Rozpoznaję tekst…');
        return { text: (await w.recognize(c)).data.text, how: 'ocr' };
      }
      throw new Error('Obsługuję PDF i zdjęcia (JPG, PNG).');
    }
    return { extract };
  })();
  window.HomeDocs = Docs;

  async function sha(buf) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].slice(0, 10).map(x => x.toString(16).padStart(2, '0')).join(''); }
  // jeden plik → wpis w kolejce; faktury za prąd z PDF (dokładny tekst) zapisuję od razu, skany czekają na zatwierdzenie
  async function addFile(buf, name, mime, extra) {
    DH.ensure(A.db); const id = 'd' + await sha(buf);
    if (A.db.hdoc[id] && A.db.hdoc[id].status !== 'error') return { id, dup: true };
    const doc = A.db.hdoc[id] = { id, name, mime: mime || '', added: todayIso(), status: 'reading', ...(extra || {}), upd: Date.now() };
    try {
      const r = await window.HomeDocs.extract(buf, name, mime, msg => syncState(name + ': ' + msg));
      const kind = DH.classify(r.text), p = DH.parse(r.text, kind);
      Object.assign(doc, { how: r.how, kind, text: r.text.slice(0, 30000), parsed: p, status: 'pending', upd: Date.now() });
      if ((kind === 'power' || kind === 'powerCorr') && r.how === 'pdf' && p.ok) { DH.apply(A.db, p, id); doc.auto = true; }
    } catch (e) { Object.assign(doc, { status: 'error', err: e.message, upd: Date.now() }); }
    return { id, doc };
  }
  async function addLocal(files) {
    if (ui2.busy) return; ui2.busy = true; const res = [];
    try {
      for (const f of files) {
        const buf = await f.arrayBuffer();
        if (/\.json$/i.test(f.name)) { try { const n = DH.importJson(A.db, JSON.parse(new TextDecoder().decode(buf))); res.push(`${f.name}: wczytano ${n} wpisów`); } catch (e) { res.push(`${f.name}: ${e.message}`); } continue; }
        const r = await addFile(buf, f.name, f.type); res.push(r.dup ? `${f.name}: już był wczytany` : `${f.name}: ${r.doc.status === 'error' ? 'błąd – ' + r.doc.err : DH.KIND_NAMES[r.doc.kind]}${r.doc.auto ? ' – zapisano' : ''}`);
      }
    } finally { ui2.busy = false; }
    persist(); render(); syncState('Gotowe'); if (res.length) toast(res.join(' · '), 6000);
  }
  async function scanHouse(silent) {
    if (A.mode !== 'drive' || !Drive.connected()) { if (!silent) toast('Połącz z Dyskiem, żeby sprawdzić folder „Mieszkanie”.'); return; }
    if (A.conf.scope !== 'wide') { if (!silent) toast('Folder „Mieszkanie” wymaga dostępu do całego Dysku (Ustawienia → Dysk Google). Możesz też użyć „Dodaj dokument”.', 7000); return; }
    if (ui2.busy) return; ui2.busy = true; let n = 0, err = 0;
    try {
      syncState('Sprawdzam folder Mieszkanie…');
      const files = await Drive.house();
      for (const f of files) {
        try { const r = await addFile(await Drive.readFile(f), f.name, f.mimeType, { fileId: f.id, link: f.webViewLink || '' }); if (!r.dup && r.doc.status === 'error') err++; else { n++; await Drive.houseDone(f); } }
        catch (e) { err++; }
      }
      if (n || err) { persist(); render(); toast(`Folder „Mieszkanie”: ${n} ${n === 1 ? 'dokument' : n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? 'dokumenty' : 'dokumentów'}${err ? `, ${err} z błędem` : ''}`); }
      else if (!silent) toast('Brak nowych dokumentów w folderze „Mieszkanie”');
      syncState('Folder sprawdzony');
    } catch (e) { syncState(e.message, true); } finally { ui2.busy = false; }
  }
  window.scanHouse = scanHouse;

  // ---------- zatwierdzanie dokumentu (formularz z odczytanymi wartościami) ----------
  const inp = (id, v, type = 'text', w = '') => `<input id="${id}" type="${type}" value="${v == null ? '' : esc(String(v))}"${type === 'number' ? ' step="any" inputmode="decimal"' : ''} style="${w}">`;
  const val = id => { const e = $('#' + id); if (!e) return null; const v = e.value.trim(); return e.type === 'number' ? (v === '' ? null : +v) : v || null; };
  function review(doc) {
    const p = JSON.parse(JSON.stringify(doc.parsed || { kind: 'other' })), kinds = ['notice', 'water', 'heat', 'ledger', 'power', 'powerCorr', 'other'];
    const head = `<p class="small mute" style="margin-top:0">${esc(doc.name)}${doc.link ? ` · <a href="${esc(doc.link)}" target="_blank" rel="noopener">otwórz plik</a>` : ''} · ${doc.how === 'ocr' ? 'odczytane ze skanu – sprawdź liczby' : 'odczytane z tekstu PDF'}</p>
      <label for="rvKind">Rodzaj dokumentu</label><select id="rvKind">${kinds.map(k => `<option value="${k}"${k === p.kind ? ' selected' : ''}>${esc(DH.KIND_NAMES[k])}</option>`).join('')}</select>
      ${(p.warn || []).length ? `<p class="note">${p.warn.map(esc).join('<br>')}</p>` : ''}`;
    let body = '';
    if (p.kind === 'notice') {
      const opts = c => Object.entries(DH.NOTICE_NAME).map(([k, n]) => `<option value="${k}"${k === c ? ' selected' : ''}>${esc(n)}</option>`).join('') + `<option value=""${!c ? ' selected' : ''}>— wybierz —</option>`;
      body = `<div class="grid2"><div><label for="rvFrom">Obowiązuje od</label>${inp('rvFrom', p.from, 'date')}</div><div><label for="rvTot">Razem (zł)</label>${inp('rvTot', p.total, 'number')}</div></div>
        <table style="margin-top:10px"><thead><tr><th>Pozycja</th><th>Ilość</th><th>Cena</th><th>Kwota</th></tr></thead><tbody id="rvItems">${(p.items || []).map((i, k) => `<tr><td><select data-f="code" data-k="${k}">${opts(i.code)}</select></td><td>${inp('q' + k, i.qty, 'number', 'width:80px')}</td><td>${inp('p' + k, i.price, 'number', 'width:80px')}</td><td>${inp('a' + k, i.amount, 'number', 'width:96px')}</td></tr>`).join('')}</tbody></table>
        <button class="link" id="rvAdd">+ dodaj pozycję</button> <span class="small" id="rvSum"></span>
        <label for="rvReason" style="margin-top:8px">Powód zmiany (opcjonalnie)</label>${inp('rvReason', p.reason)}`;
    } else if (p.kind === 'water') {
      body = `<div class="grid2"><div><label for="rvFrom">Od</label>${inp('rvFrom', p.from, 'date')}</div><div><label for="rvTo">Do</label>${inp('rvTo', p.to, 'date')}</div>
        <div><label for="rvCold">Zimna woda (m³)</label>${inp('rvCold', p.coldM3, 'number')}</div><div><label for="rvHot">Ciepła woda (m³)</label>${inp('rvHot', p.hotM3, 'number')}</div>
        <div><label for="rvCost">Koszt (zł)</label>${inp('rvCost', p.cost, 'number')}</div><div><label for="rvAdv">Zaliczki (zł)</label>${inp('rvAdv', p.advances, 'number')}</div>
        <div><label for="rvBal">Saldo (+ nadpłata, − niedopłata)</label>${inp('rvBal', p.balance, 'number')}</div><div><label for="rvNew">Nowa zaliczka miesięczna (zł)</label>${inp('rvNew', p.newAdvance, 'number')}</div></div>`;
    } else if (p.kind === 'heat') {
      body = `<div class="grid2"><div><label for="rvFrom">Od</label>${inp('rvFrom', p.from, 'date')}</div><div><label for="rvTo">Do</label>${inp('rvTo', p.to, 'date')}</div>
        <div><label for="rvCost">Koszt (zł)</label>${inp('rvCost', p.cost, 'number')}</div><div><label for="rvAdv">Przedpłaty (zł)</label>${inp('rvAdv', p.advances, 'number')}</div>
        <div><label for="rvBal">Saldo (+ nadpłata, − niedopłata)</label>${inp('rvBal', p.balance, 'number')}</div></div>`;
    } else if (p.kind === 'ledger') {
      body = `<div class="grid2"><div><label for="rvSd">Saldo początkowe – dzień</label>${inp('rvSd', p.start && p.start.date, 'date')}</div><div><label for="rvSs">Saldo początkowe (zł)</label>${inp('rvSs', p.start && p.start.saldo, 'number')}</div></div>
        <table style="margin-top:10px"><thead><tr><th>Miesiąc</th><th>Naliczenie</th><th>Wpłata</th><th>Saldo</th></tr></thead><tbody>${(p.rows || []).map((r, k) => `<tr><td>${esc(mL(r.month))}</td><td>${inp('lc' + k, r.charge, 'number', 'width:96px')}</td><td>${inp('lp' + k, r.paid, 'number', 'width:96px')}</td><td>${inp('ls' + k, r.saldo, 'number', 'width:96px')}</td></tr>`).join('')}</tbody></table>`;
    } else if (p.kind === 'power' || p.kind === 'powerCorr') {
      body = `<div class="grid2"><div><label for="rvFrom">Od</label>${inp('rvFrom', p.from, 'date')}</div><div><label for="rvTo">Do</label>${inp('rvTo', p.to, 'date')}</div>
        <div><label for="rvKwh">Zużycie (kWh)</label>${inp('rvKwh', p.kwh, 'number')}</div><div><label for="rvGross">Kwota brutto (zł)</label>${inp('rvGross', p.gross, 'number')}</div></div>
        <p class="small mute">Stawki netto z faktury: ${Object.entries(p.rates || {}).map(([k, v]) => `${esc(DH.POWER_NAME[k] || k)} ${v}`).join(' · ') || '–'}</p>`;
    } else body = `<p>Nie rozpoznałem tego dokumentu. Wybierz rodzaj powyżej albo zapisz go tylko na liście dokumentów.</p><details><summary>Odczytany tekst</summary><pre class="small" style="white-space:pre-wrap;max-height:240px;overflow:auto">${esc((doc.text || '').slice(0, 4000))}</pre></details>`;
    const collect = wszystkie => {
      const q = JSON.parse(JSON.stringify(p));
      if (q.kind === 'notice') {
        q.from = val('rvFrom'); q.total = val('rvTot'); q.reason = val('rvReason') || '';
        q.items = [...$$('#rvItems tr')].map((tr, k) => { const code = tr.querySelector('select').value || null, u = { eksploatacja: 'm2', co_stala: 'm2', cw_stala: 'm2', co_zaliczka: 'GJ', podgrzew_zaliczka: 'm3', zw_zaliczka: 'm3', odpady: 'os' }[code] || ''; return { code, name: DH.NOTICE_NAME[code] || 'Inna pozycja', qty: val('q' + k), price: val('p' + k), unit: u, amount: val('a' + k) }; }).filter(i => wszystkie || i.amount != null);
      } else if (q.kind === 'water') Object.assign(q, { from: val('rvFrom'), to: val('rvTo'), coldM3: val('rvCold'), hotM3: val('rvHot'), cost: val('rvCost'), advances: val('rvAdv'), balance: val('rvBal'), newAdvance: val('rvNew') }), q.totalM3 = (q.coldM3 || 0) + (q.hotM3 || 0), q.days = q.from && q.to ? Math.round((new Date(q.to) - new Date(q.from)) / 864e5) : null;
      else if (q.kind === 'heat') Object.assign(q, { from: val('rvFrom'), to: val('rvTo'), cost: val('rvCost'), advances: val('rvAdv'), balance: val('rvBal') });
      else if (q.kind === 'ledger') { q.start = val('rvSd') ? { date: val('rvSd'), saldo: val('rvSs') } : null; q.rows = q.rows.map((r, k) => ({ ...r, charge: val('lc' + k), paid: val('lp' + k), saldo: val('ls' + k) })); }
      else if (q.kind === 'power' || q.kind === 'powerCorr') Object.assign(q, { from: val('rvFrom'), to: val('rvTo'), kwh: val('rvKwh'), gross: val('rvGross') });
      return q;
    };
    const need = q => q.kind === 'notice' ? (q.from && q.total != null && q.items.length && q.items.every(i => i.code)) : q.kind === 'water' || q.kind === 'heat' ? (q.from && q.to && q.cost != null) : q.kind === 'ledger' ? q.rows.length : q.kind === 'power' ? (q.from && q.to && q.kwh != null && q.gross != null) : true;
    dialog(DH.KIND_NAMES[p.kind] + ' – sprawdź i zapisz', head + body,
      [{ label: 'Zapisz', primary: true, onClick: () => { const q = collect(); if (!need(q)) { toast(q.kind === 'notice' && q.items.some(i => !i.code) ? 'Wybierz rodzaj każdej pozycji' : 'Uzupełnij wymagane pola (daty i kwoty)'); return false; } if (q.kind === 'other') { doc.status = 'done'; doc.kind = 'other'; doc.upd = Date.now(); } else DH.apply(A.db, q, doc.id); if (doc.editOf && doc.editOf !== 'n-' + q.from && A.db.hnot[doc.editOf]) { A.db.hnot[doc.editOf].deleted = true; A.db.hnot[doc.editOf].upd = Date.now(); } doc.parsed = q; persist(); render(); toast('Zapisano'); } },
       doc.editOf ? { label: 'Usuń zawiadomienie', usun: true, onClick: () => { const n = A.db.hnot[doc.editOf]; if (n) { n.deleted = true; n.upd = Date.now(); persist(); render(); toast('Usunięto zawiadomienie', 9000, () => { const y = A.db.hnot[doc.editOf] || n; y.deleted = false; y.upd = Date.now(); persist(); render(); toast('Przywrócono'); }); } } } : { label: 'Pomiń dokument', onClick: () => { doc.status = 'skipped'; doc.upd = Date.now(); persist(); render(); } }, { label: 'Później' }],
      () => {
        $('#rvKind').onchange = e => { const k = e.target.value; doc.parsed = k === 'other' ? { kind: 'other', warn: [] } : DH.parse(doc.text || '', k); doc.parsed.kind = k; closeDlg(); setTimeout(() => review(doc), 50); };
        const sum = () => { const el = $('#rvSum'); if (!el) return; const s = [...$$('#rvItems tr')].reduce((a, tr, k) => a + (val('a' + k) || 0), 0), t = val('rvTot'); el.innerHTML = `Suma pozycji: <b>${z2(s)}</b>${t != null ? (Math.abs(s - t) < 0.02 ? ' – zgadza się z „Razem”' : ` – różnica ${z2(t - s)}`) : ''}`; };
        if ($('#rvAdd')) { $('#rvAdd').onclick = () => { Object.assign(p, collect(true)); p.items.push({ code: null, amount: null }); closeDlg(); doc.parsed = p; setTimeout(() => review(doc), 50); }; $$('#dlgB input').forEach(i => i.oninput = sum); sum(); }
      });
  }
  function manual() {
    dialog('Wpisz ręcznie', `<p>Co chcesz dodać?</p>`, [
      { label: 'Zawiadomienie o opłatach', primary: true, onClick: () => { const last = DH.notices(A.db).pop(); setTimeout(() => review({ id: 'm' + Date.now(), name: 'wpis ręczny', how: 'pdf', parsed: { kind: 'notice', from: todayIso().slice(0, 8) + '01', total: last ? last.total : null, items: last ? JSON.parse(JSON.stringify(last.items)) : [], warn: [] } }), 50); } },
      { label: 'Miesiąc w kartotece', onClick: () => { const L = DH.ledger(A.db), m = L.last ? DF.addM(L.last.month, 1) : todayIso().slice(0, 7); setTimeout(() => review({ id: 'm' + Date.now(), name: 'wpis ręczny', how: 'pdf', parsed: { kind: 'ledger', start: null, rows: [{ month: m, charge: L.last ? L.last.charge : null, paid: L.last ? L.last.paid : null, saldo: null }], warn: [] } }), 50); } },
      { label: 'Rozliczenie wody', onClick: () => setTimeout(() => review({ id: 'm' + Date.now(), name: 'wpis ręczny', how: 'pdf', parsed: { kind: 'water', warn: [] } }), 50) },
      { label: 'Rozliczenie ogrzewania', onClick: () => setTimeout(() => review({ id: 'm' + Date.now(), name: 'wpis ręczny', how: 'pdf', parsed: { kind: 'heat', warn: [] } }), 50) },
      { label: 'Anuluj' }]);
  }

  // ---------- wykresy ----------
  function stackSvg(svg, cols, legend) {
    const W = svg.clientWidth || 600, H = svg.clientHeight || 220, L = 52, B = 24, T = 18, R = 6, n = cols.length; if (!n) { svg.innerHTML = ''; return; }
    const max = Math.max(1, ...cols.map(c => c.parts.reduce((a, x) => a + x, 0))), step = Math.pow(10, Math.floor(Math.log10(max))), nice = Math.ceil(max / step) * step;
    const y = v => T + (H - T - B) * (1 - v / nice), gw = (W - L - R) / n, bw = Math.min(46, gw * 0.6);
    let s = '';
    for (let i = 0; i <= 4; i++) { const v = nice * i / 4; s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--mute)">${Math.round(v)}</text>`; }
    cols.forEach((c, i) => {
      const x = L + gw * i + (gw - bw) / 2; let acc = 0;
      c.parts.forEach((v, k) => { if (v <= 0) return; const y1 = y(acc + v), h = y(acc) - y1; s += `<rect x="${x}" y="${y1}" width="${bw}" height="${Math.max(0, h - 1)}" fill="${COLORS[k]}"><title>${esc(legend[k])}: ${z2(v)}</title></rect>`; acc += v; });
      s += `<text x="${x + bw / 2}" y="${y(acc) - 4}" text-anchor="middle" font-size="11" fill="var(--ink)">${Math.round(acc)}</text><text x="${x + bw / 2}" y="${H - 7}" text-anchor="middle" font-size="11" fill="var(--mute)">${esc(c.label)}</text>`;
    });
    svg.innerHTML = s;
  }
  function barSvg(svg, vals, labels, unit) {
    const W = svg.clientWidth || 600, H = svg.clientHeight || 200, L = 40, B = 24, T = 12, R = 6, n = vals.length; if (!n) { svg.innerHTML = ''; return; }
    const max = Math.max(1, ...vals), nice = Math.ceil(max), y = v => T + (H - T - B) * (1 - v / nice), gw = (W - L - R) / n, bw = Math.max(4, Math.min(28, gw * 0.7));
    let s = ''; for (let i = 0; i <= nice; i++) s += `<line x1="${L}" x2="${W - R}" y1="${y(i)}" y2="${y(i)}" stroke="var(--rule)"/><text x="${L - 6}" y="${y(i) + 4}" text-anchor="end" font-size="11" fill="var(--mute)">${i}</text>`;
    vals.forEach((v, i) => { const x = L + gw * i + (gw - bw) / 2; s += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${y(0) - y(v)}" fill="var(--w1)"><title>${esc(labels[i])}: ${v} ${unit}</title></rect>`; if (i % Math.max(1, Math.ceil(n * 44 / (W - L))) === 0) s += `<text x="${x + bw / 2}" y="${H - 7}" text-anchor="middle" font-size="10" fill="var(--mute)">${esc(labels[i])}</text>`; });
    svg.innerHTML = s;
  }

  // ---------- widok ----------
  function renderHouse() {
    DH.ensure(A.db);
    const N = DH.notices(A.db), cur = N[N.length - 1], first = N[0], L = DH.ledger(A.db), W = DH.water(A.db).filter(w => w.days >= 28), H = DH.heat(A.db), P = DH.power(A.db);
    const docs = Object.values(A.db.hdoc).filter(x => !x.deleted), pend = docs.filter(x => x.status === 'pending' || x.status === 'error').sort((a, b) => b.added.localeCompare(a.added));
    $('#hmHint').textContent = `Wrzuć skan lub PDF (czynsz, rozliczenia, rachunki za prąd) do folderu „${A.conf.folder || 'Finanse'}/Mieszkanie” na Dysku albo użyj „Dodaj dokument”. Skany sprawdzasz przed zapisaniem; faktury ENEA w PDF zapisuję od razu.`;
    $('#hmQueueP').classList.toggle('hidden', !pend.length);
    $('#hmQueue').innerHTML = pend.map(x => `<div data-d="${esc(x.id)}" style="cursor:pointer"><span class="dd">${esc(x.added.slice(8, 10) + '.' + x.added.slice(5, 7))}<small>${esc(x.added.slice(0, 4))}</small></span><span class="nm">${esc(x.name)}<small>${x.status === 'error' ? `<span class="tag tax">błąd: ${esc(x.err || '')}</span>` : `${esc(DH.KIND_NAMES[x.kind] || '')}${(x.parsed && x.parsed.warn || []).length ? ' · <span class="tag tax">do sprawdzenia</span>' : ' · <span class="tag ok">odczytane</span>'}`}</small></span><span class="am"><button>${x.status === 'error' ? 'Szczegóły' : 'Sprawdź'}</button></span></div>`).join('');
    $$('#hmQueue [data-d]').forEach(el => el.onclick = () => { const x = A.db.hdoc[el.dataset.d]; if (x.status === 'error') dialog('Nie udało się odczytać', `<p>${esc(x.name)}: ${esc(x.err || '')}</p>`, [{ label: 'Usuń z listy', onClick: () => { x.status = 'skipped'; x.upd = Date.now(); persist(); render(); } }, { label: 'Zamknij', primary: true }]); else review(x); });

    // bez dokumentów nie pokazuję pustych wykresów i tabel
    const pusto = !docs.length && !N.length && !L.last && !W.length && !H.length && !P.inv.length; $('#hmStat').classList.toggle('hidden', pusto); $('#hmKpis').classList.toggle('hidden', pusto);

    // karty
    const prevN = N.length > 1 ? N[N.length - 2] : null, pw = P.inv.slice(-6), pwM = pw.length ? pw.reduce((a, p) => a + p.gross, 0) / pw.reduce((a, p) => a + p.days, 0) * 30.4 : null, pw0 = P.inv.slice(0, 6), pw0M = pw0.length ? pw0.reduce((a, p) => a + p.gross, 0) / pw0.reduce((a, p) => a + p.days, 0) * 30.4 : null;
    const wl = W[W.length - 1], wp = W.length > 1 ? W[W.length - 2] : null;
    $('#hmKpis').innerHTML = [
      ['Opłata w Spółdzielni', cur ? zl0.format(cur.total) : '–', cur ? `od ${d(cur.from)}${prevN ? ` · poprzednio ${zl0.format(prevN.total)}` : ''}${first && first !== cur ? ` · od ${first.from.slice(0, 7).split('-').reverse().join('.')}: ${pctTxt(first.total, cur.total)}` : ''}` : 'dodaj zawiadomienie'],
      ['Nadpłata w Spółdzielni', L.last && L.last.saldo != null ? zl0.format(L.last.saldo) : '–', L.last ? `${mL(L.last.month)}${L.runOut ? ` · przy obecnej wpłacie wystarczy do ok. ${mL(L.runOut.month)}` : ''}` : 'dodaj kartotekę', L.last && L.last.saldo < 0 ? 'neg' : ''],
      ['Prąd – miesięcznie', pwM ? zl0.format(pwM) : '–', pwM ? `średnio z ostatnich ${pw.length} faktur${pw0M && P.inv.length > 6 ? ` · na początku ${zl0.format(pw0M)}` : ''}` : 'dodaj faktury'],
      ['Woda – na 30 dni', wl ? wl.per30.toLocaleString('pl-PL') + ' m³' : '–', wl ? `${d(wl.from)} – ${d(wl.to)}${wp ? ` · wcześniej ${wp.per30.toLocaleString('pl-PL')} m³ (${pctTxt(wp.per30, wl.per30)})` : ''}` : 'dodaj rozliczenie wody']
    ].map(([l, v, s, c]) => `<div class="kpi ${c || ''}"><div class="l">${esc(l)}</div><div class="v">${v}</div><div class="d">${s}</div></div>`).join('');

    // opłata miesięczna – skład
    $('#hmNotLeg').innerHTML = GROUP_NAMES.slice(0, 5).map((n, k) => `<span style="display:flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:2px;background:${COLORS[k]}"></span>${esc(n)}</span>`).join('');
    const cols = N.map(n => { const parts = [0, 0, 0, 0, 0, 0]; for (const i of n.items || []) parts[GROUP_OF[i.code] ?? 5] += i.amount || 0; return { label: n.from.slice(5, 7) + '.' + n.from.slice(2, 4), parts }; });
    stackSvg($('#hmNotSvg'), cols, GROUP_NAMES);
    $('#hmNotTbl').innerHTML = N.length ? `<table><thead><tr><th>Od</th><th style="text-align:right">Razem</th><th style="text-align:right">Zmiana</th><th class="hideN">Powód</th></tr></thead><tbody>${N.slice().reverse().map((n, i, A) => { const pv = A[i + 1]; return `<tr data-n="${esc(n.id)}" style="cursor:pointer"><td><button type="button" class="wb">${d(n.from)}</button></td><td style="text-align:right">${z2(n.total)}</td><td style="text-align:right">${pv ? `${n.total >= pv.total ? '+' : ''}${z2(n.total - pv.total)}` : ''}</td><td class="small mute hideN">${esc((n.reason || '').slice(0, 60))}</td></tr>`; }).join('')}</tbody></table>` : '<p class="mute">Brak zawiadomień.</p>';
    $$('#hmNotTbl [data-n]').forEach(tr => tr.onclick = () => { const n = A.db.hnot[tr.dataset.n]; review({ id: 'e' + n.id, editOf: n.id, name: 'zawiadomienie od ' + d(n.from), how: 'pdf', parsed: { kind: 'notice', from: n.from, total: n.total, items: n.items, reason: n.reason, warn: [] } }); });

    // stawki
    const R = DH.noticeRates(A.db);
    const zw = W.length ? null : null;
    $('#hmRates').innerHTML = R.length ? `<table><thead><tr><th>Składnik</th><th>Stawki od – do</th><th style="text-align:right">Zmiana</th></tr></thead><tbody>${R.map(r => `<tr><td>${esc(r.name)}<div class="small mute">zł/${esc(r.unit === 'm2' ? 'm²' : r.unit === 'm3' ? 'm³' : r.unit)}</div></td><td class="small">${r.ch.map(c => `${c.price.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} <span class="mute">(${c.from.slice(5, 7)}.${c.from.slice(0, 4)})</span>`).join(' → ')}</td><td style="text-align:right">${r.ch.length > 1 ? pctTxt(r.ch[0].price, r.ch[r.ch.length - 1].price) : '–'}</td></tr>`).join('')}</tbody></table>
      <p class="small mute">Ceny z zawiadomień. Zaliczki na ogrzewanie zmieniają się też przez prognozę zużycia (GJ), a na wodę – przez średnie zużycie z ostatniego rozliczenia.</p>` : '<p class="mute">Stawki pojawią się po dodaniu zawiadomień.</p>';

    // kartoteka
    const lr = L.rows.slice(-12).reverse();
    $('#hmLed').innerHTML = lr.length ? `${L.last && L.runOut ? `<p class="small">Wpłacasz ${z2(L.last.paid)}, a naliczenie to ${z2(L.last.charge)} – nadpłata maleje o ${z2(L.runOut.gap)} miesięcznie i przy tym tempie wystarczy na ok. ${L.runOut.months} mies. (do ${mL(L.runOut.month)}). Rozliczenia wody i ogrzewania mogą to zmienić.</p>` : ''}
      <table><thead><tr><th>Miesiąc</th><th style="text-align:right">Naliczenie</th><th style="text-align:right">Wpłata</th><th style="text-align:right">Saldo</th></tr></thead><tbody>${lr.map(r => `<tr><td>${esc(mL(r.month))}${r.est ? '*' : ''}</td><td style="text-align:right">${z2(r.charge)}</td><td style="text-align:right">${z2(r.paid)}</td><td style="text-align:right" class="${r.saldo < 0 ? 'neg' : ''}">${z2(r.saldo)}</td></tr>`).join('')}</tbody></table>
      <p class="small mute">Saldo dodatnie = nadpłata. Dodaj zrzut ekranu kartoteki ze strony Spółdzielni, żeby uzupełnić kolejne miesiące.</p>` : '<p class="mute">Dodaj zrzut ekranu kartoteki (naliczenia, wpłaty, saldo) albo wpisz miesiąc ręcznie.</p>';

    // woda i ogrzewanie
    $('#hmWat').innerHTML = W.length ? `<table><thead><tr><th>Okres</th><th style="text-align:right">Zimna</th><th style="text-align:right">Ciepła</th><th style="text-align:right">m³/30 dni</th><th style="text-align:right">Koszt/30 dni</th><th style="text-align:right">Saldo</th></tr></thead><tbody>${W.slice().reverse().map(w => `<tr><td class="small">${d(w.from)} – ${d(w.to)}</td><td style="text-align:right">${w.coldM3 ?? '–'}</td><td style="text-align:right">${w.hotM3 ?? '–'}</td><td style="text-align:right">${w.per30 ?? '–'}</td><td style="text-align:right">${z2(w.cost30)}</td><td style="text-align:right" class="${w.balance < 0 ? 'neg' : 'pos'}">${z2(w.balance)}</td></tr>`).join('')}</tbody></table>` : '<p class="mute">Dodaj rozliczenie wody.</p>';
    $('#hmHeat').innerHTML = H.length ? `<table><thead><tr><th>Sezon</th><th style="text-align:right">Koszt</th><th style="text-align:right">Zaliczki</th><th style="text-align:right">Saldo</th></tr></thead><tbody>${H.slice().reverse().map(h => `<tr><td class="small">${d(h.from)} – ${d(h.to)}</td><td style="text-align:right">${z2(h.cost)}</td><td style="text-align:right">${z2(h.advances)}</td><td style="text-align:right" class="${h.balance < 0 ? 'neg' : 'pos'}">${z2(h.balance)}</td></tr>`).join('')}</tbody></table>` : '<p class="mute">Dodaj rozliczenie ogrzewania (np. Techem).</p>';

    // prąd
    barSvg($('#hmPowSvg'), P.inv.map(p => p.perDay), P.inv.map(p => p.to.slice(5, 7) + '.' + p.to.slice(2, 4)), 'kWh/dobę');
    $('#hmPowYears').innerHTML = P.years.length ? `<table><thead><tr><th>Rok</th><th style="text-align:right">kWh</th><th style="text-align:right">na dobę</th><th style="text-align:right">Koszt</th><th style="text-align:right">mies.</th><th style="text-align:right">zł/kWh</th></tr></thead><tbody>${P.years.slice().reverse().map(y => `<tr><td>${y.year}${y.days < 360 ? `<span class="small mute"> (${y.days} dni)</span>` : ''}</td><td style="text-align:right">${y.kwh}</td><td style="text-align:right">${y.perDay}</td><td style="text-align:right">${zl0.format(y.gross)}</td><td style="text-align:right">${zl0.format(y.perMonth)}</td><td style="text-align:right">${y.perKwh != null ? y.perKwh.toLocaleString('pl-PL') : '–'}</td></tr>`).join('')}</tbody></table><p class="small mute">Faktury rozdzielone na lata proporcjonalnie do dni.</p>` : '<p class="mute">Dodaj faktury za prąd (PDF z ENEA zapisuję automatycznie).</p>';
    // stawki przeliczone na złotówki: stawka × Twoje zużycie (dzień po dniu), z VAT
    const BK = P.breakdown, per = ui2.bk || 'm', yrs = BK.years.filter(y => y.days >= 60), fy = yrs.find(y => y.days >= 360) || yrs[0], ly = yrs[yrs.length - 1];
    const vv = (y, v) => per === 'm' ? v / y.days * 30.4 : v, fm = v => zl0.format(v);
    const rowsBk = BK.comps.map(c => ({ ...c, last: ly ? ly.comp[c.id] / ly.days : 0 })).sort((a, b) => b.last - a.last);
    $('#hmPowBk').innerHTML = yrs.length ? `<table><thead><tr><th>Składnik</th>${yrs.map(y => `<th style="text-align:right">${y.year}${y.days < 360 ? `<div class="small mute">${y.days} dni</div>` : ''}</th>`).join('')}<th style="text-align:right">Zmiana<div class="small mute">mies., ${fy.year}→${ly.year}</div></th></tr></thead><tbody>
      ${rowsBk.map(c => { const a = fy.comp[c.id] / fy.days * 30.4, b2 = ly.comp[c.id] / ly.days * 30.4; return `<tr><td>${esc(c.name)}<div class="small mute">${/kWh/.test(c.unit) ? 'zależy od zużycia' : 'stała miesięczna'}</div></td>${yrs.map(y => `<td style="text-align:right">${fm(vv(y, y.comp[c.id] || 0))}</td>`).join('')}<td style="text-align:right" class="${b2 - a > 0.5 ? 'neg' : b2 - a < -0.5 ? 'pos' : ''}">${b2 - a >= 0 ? '+' : ''}${zl0.format(b2 - a)}</td></tr>`; }).join('')}
      </tbody><tfoot><tr><td><b>Razem ze składników</b></td>${yrs.map(y => `<td style="text-align:right"><b>${fm(vv(y, y.total))}</b></td>`).join('')}<td style="text-align:right"><b>${(ly.total / ly.days - fy.total / fy.days) >= 0 ? '+' : ''}${zl0.format((ly.total / ly.days - fy.total / fy.days) * 30.4)}</b></td></tr>
      <tr><td class="small">Według faktur</td>${yrs.map(y => `<td style="text-align:right" class="small">${fm(vv(y, y.gross))}</td>`).join('')}<td></td></tr>
      <tr><td class="small">Przy stawkach z ${esc(BK.comps.length ? (P.rates[0] && P.rates[0].ch[0] ? P.rates[0].ch[0][0].slice(5) + '.' + P.rates[0].ch[0][0].slice(0, 4) : '') : '')} (to samo zużycie)</td>${yrs.map(y => `<td style="text-align:right" class="small">${fm(vv(y, y.atFirst))}</td>`).join('')}<td></td></tr></tfoot></table>
      <p class="small">${(() => { const d = (ly.total - ly.atFirst) / ly.days * 30.4, use = (ly.kwh / ly.days - fy.kwh / fy.days) / (fy.kwh / fy.days) * 100; return `W ${ly.year} r. zmiany stawek kosztują Cię ok. <b>${zl0.format(d)} miesięcznie</b> (${zl0.format(d * 12)} rocznie) w porównaniu z pierwszymi stawkami. Zużycie na dobę zmieniło się od ${fy.year} r. o ${use >= 0 ? '+' : ''}${Math.round(use)}%.`; })()}</p>
      <p class="small mute">Kwoty z pozycji faktur (netto + VAT 23%) rozłożone na lata dzień po dniu; faktury bez pozycji – stawka × zużycie. Wiersz „przy stawkach z…” to te same ilości (kWh, miesiące) wycenione pierwszymi stawkami.</p>` : '<p class="mute">Brak danych.</p>';
    $$('#hmBkSeg button').forEach(b => { b.setAttribute('aria-pressed', b.dataset.p === per); b.onclick = () => { ui2.bk = b.dataset.p; renderHouse(); }; });
    $('#hmPowRates').innerHTML = P.rates.length ? `<table><tbody>${P.rates.map(r => `<tr><td>${esc(r.name)}<div class="small mute">${esc(r.unit)}${r.note ? ' · ' + esc(r.note) : ''}</div></td><td class="small">${r.ch.map(c => `${c[1].toLocaleString('pl-PL', { maximumFractionDigits: 5 })} <span class="mute">(${c[0].slice(5)}.${c[0].slice(0, 4)})</span>`).join(' → ')}</td><td style="text-align:right">${r.ch.length > 1 && r.ch[0][1] > 0 ? pctTxt(r.ch[0][1], r.ch[r.ch.length - 1][1]) : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="mute">Brak.</p>';
    $('#hmPowInv').innerHTML = P.inv.length || P.corr.length ? `<table><thead><tr><th>Okres</th><th style="text-align:right">kWh</th><th style="text-align:right">kWh/dobę</th><th style="text-align:right">Brutto</th><th style="text-align:right">zł/kWh</th></tr></thead><tbody>${P.inv.slice().reverse().map(p => `<tr><td class="small">${d(p.from)} – ${d(p.to)}</td><td style="text-align:right">${p.kwh}</td><td style="text-align:right">${p.perDay}</td><td style="text-align:right">${z2(p.gross)}</td><td style="text-align:right">${p.perKwh != null ? p.perKwh.toLocaleString('pl-PL') : '–'}</td></tr>`).join('')}${P.corr.map(c => `<tr><td class="small" colspan="3">Korekta ${esc(c.nr || '')} z ${d(c.issued)}: ${esc(c.reason || '')}</td><td style="text-align:right" class="pos">${c.refund ? '+' + z2(c.refund) : ''}</td><td></td></tr>`).join('')}</tbody></table>` : '';

    // dokumenty
    const done = docs.filter(x => x.status === 'done' || x.status === 'skipped').sort((a, b) => b.added.localeCompare(a.added)).slice(0, 20);
    $('#hmDocs').innerHTML = done.length ? done.map(x => `<div><span class="dd">${esc(x.added.slice(8, 10) + '.' + x.added.slice(5, 7))}<small>${esc(x.added.slice(0, 4))}</small></span><span class="nm">${esc(x.name)}<small>${esc(DH.KIND_NAMES[x.kind] || '')}${x.status === 'skipped' ? ' · pominięty' : ''}${x.auto ? ' · zapisany automatycznie' : ''}</small></span><span class="am">${x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">otwórz</a>` : ''}</span></div>`).join('') : '<p class="mute">Tu pojawią się wczytane dokumenty z linkami do plików na Dysku.</p>';
  }
  window.renderHouse = renderHouse;
  window.housePending = () => Object.values((A.db && A.db.hdoc) || {}).filter(x => !x.deleted && (x.status === 'pending' || x.status === 'error')).length;
  let lastW = 0; new ResizeObserver(() => { const w = sec.clientWidth; if (A.ui.view === 'mies' && A.db && Math.abs(w - lastW) > 20) { lastW = w; renderHouse(); } }).observe(sec);

  $('#hmScan').onclick = () => scanHouse(false);
  $('#hmFile').onchange = e => { const f = [...e.target.files]; e.target.value = ''; addLocal(f); };
  $('#hmManual').onclick = manual;
};
