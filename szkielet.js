/* Wspólny szkielet obu wersji: ekran blokady, nawigacja i strony. Wersję wybiera atrybut data-wersja w <html>:
   „budzet” = Budżet domowy (folder budzet/), brak = Domowe Finanse. Pięć głównych ekranów rysuje ekrany.js. */
{
  const NAZWA = document.documentElement.dataset.wersja === 'budzet' ? 'Budżet domowy' : 'Domowe Finanse';
  const BUDZET = NAZWA === 'Budżet domowy';
  // jak pobrać wyciąg: Budżet domowy pokazuje to na stronie wczytywania i w powitaniu (aplikacja.js)
  window.BANKI = {
    erste: ['Erste', '<li>Zaloguj się na stronie banku, najlepiej na komputerze. Aplikacja mobilna Erste nie zapisuje plików CSV.</li><li>Historia → wybierz rachunek i okres.</li><li><b>Pobierz → CSV</b>.</li>'],
    mbank: ['mBank', '<li>Zaloguj się na stronie mBanku i otwórz <b>Historię</b>.</li><li>Wybierz rachunek i okres.</li><li>Na dole listy: <b>Pobierz / Eksportuj</b> → format <b>CSV</b>.</li>'],
    revolut: ['Revolut', '<li>W aplikacji Revolut: konto → <b>…</b> → Wyciąg.</li><li>Wybierz format <b>Excel/CSV</b> i okres.</li><li>Zapisz plik. Na Androidzie możesz też wybrać „Udostępnij” → <b>Budżet</b>, jeśli masz tę aplikację na ekranie głównym.</li>']
  };
  document.getElementById('szkielet').outerHTML = `<section id="lock">
  <div class="panel">
    <svg class="mark" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#1a1808"/><path d="M14 16h36v8H14zM14 28h25v8H14zM14 40h13v8H14z" fill="#ffd23f"/></svg>
    <h1>${NAZWA}</h1>
    <p class="mute" id="lockInfo">Twoje dane są zaszyfrowane hasłem. Bez hasła nikt ich nie odczyta, także Google.</p>
    <div id="witaj" class="hidden">
      <p>Pokazuję, na co idą Twoje pieniądze, jakie rachunki Cię czekają i ile zostało do końca miesiąca.</p>
      <p><b>Potrzebny jest wyciąg CSV</b> z Erste, mBanku albo Revoluta. Masz inny bank? Poproś osobę, od której masz tę aplikację, o dodanie go. Potrzebny będzie Twój przykładowy wyciąg.</p>
      <p>Dane szyfruję Twoim hasłem. Nikt inny ich nie odczyta, także osoba, od której masz tę aplikację.</p>
      <div class="stos"><button class="primary" id="wNowe" type="button">Zaczynam pierwszy raz</button><button id="wMam" type="button">Mam już dane na Dysku Google</button></div>
    </div>
    <form id="lockForm" autocomplete="off">
      <h2 id="krokT" class="k2 hidden" tabindex="-1">Gdzie zapisywać dane?</h2>
      <label for="pw" id="pwL" class="k1">Hasło do danych</label>
      <input id="pw" class="k1" type="password" autocomplete="current-password" required>
      <div id="pw2Wrap" class="k1 hidden">
        <label for="pw2" id="pw2L">Nie ma tu jeszcze danych, więc to nowe hasło. Powtórz je i zapisz, bo nie da się go odzyskać</label>
        <input id="pw2" type="password" autocomplete="new-password">
      </div>
      <label class="chkl k1"><input type="checkbox" id="pokazPw1"> Pokaż hasło</label>
      <p id="pwUwaga" class="uwaga k1 hidden"><b>Zapisz to hasło w bezpiecznym miejscu.</b> Nie da się go odzyskać, a bez niego nie otworzysz swoich danych.</p>
      <label class="chkl zaufaj k2"><input type="checkbox" id="trustChk"> Zapamiętaj to urządzenie na
        <select id="trustDays" aria-label="Na jak długo zapamiętać" style="width:auto;padding:4px 8px"><option value="1">1 dzień</option><option value="7">7 dni</option><option value="14" selected>14 dni</option><option value="30">30 dni</option></select></label>
      <p class="small mute k2 opis">Na zaufanym urządzeniu aplikacja otworzy się bez hasła. Nie zaznaczaj na cudzym ani wspólnym komputerze.</p>
      <p id="wTel" class="uwaga na-tel k2 hidden"><b>Zaczynasz na telefonie?</b> Wyciąg z Erste i mBanku najłatwiej pobrać na komputerze. Wybierz wtedy Dysk Google, a te same dane otworzysz na obu urządzeniach. Do Revoluta wystarczy telefon.</p>
      <div class="err" id="lockErr" role="alert"></div>
      <button class="primary k1 hidden" id="lockDalej" type="button">Dalej</button>
      <div class="row k2" id="lockBtns" style="margin-top:16px">
        <button class="primary" id="btnDrive" type="submit">Otwórz z Dysku Google</button><small id="btnDriveO" class="mute hidden">Dane masz też na innych urządzeniach i nie znikną razem z telefonem. Google zapyta o zgodę; widzę tylko pliki, które sam utworzę.</small>
        <button id="btnLocal" type="button">Otwórz z tego urządzenia</button><small id="btnLocalO" class="mute hidden">Bez konta Google. Dane są tylko w tej przeglądarce i znikną, gdy wyczyścisz jej dane. Na Dysk możesz przejść później.</small>
      </div>
      <button class="link hidden" id="lockWroc" type="button">Wróć</button>
    </form>
    <details id="cfgBox" class="g8">
      <summary class="small mute" style="cursor:pointer;padding:8px 0">Połączenie z Google (jednorazowa konfiguracja)</summary>
      <label for="cfgClient">Identyfikator klienta OAuth (Client ID)</label>
      <input id="cfgClient" placeholder="123…apps.googleusercontent.com" spellcheck="false">
      <p class="small mute">Adres tej aplikacji do wpisania w Google Cloud („Authorized JavaScript origins”):<br><code id="originTxt"></code></p>
      <button id="cfgSave" type="button">Zapisz</button>
    </details>
    <p class="pryw"><a href="${BUDZET ? '../' : ''}prywatnosc.html" target="_blank" rel="noopener">Polityka prywatności</a></p>
  </div>
</section>

<div id="app" class="hidden">
  <nav class="tabs" aria-label="Główne"><b class="marka">${NAZWA}</b>
    <button data-v="start"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/></svg><span>Start</span></button>
    <button data-v="wyd"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h9"/></svg><span>Wydatki</span></button>
    <button data-v="plan"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v14H4zM4 10h16M9 3v4M15 3v4"/></svg><span>Plan</span></button>
    <button data-v="maj"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/></svg><span>Majątek</span></button>
    ${BUDZET ? '' : '<button data-v="mies"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 20V4h12v16M3 20h18M10 20v-4h4v4M10 8h.01M14 8h.01M10 12h.01M14 12h.01"/></svg><span>Dom</span></button>'}
    <button data-v="firma"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h18v11H3zM9 8V5h6v3M3 13h18"/></svg><span>Firma</span></button></nav>
  <div class="tresc">
<header class="top">
  <button id="backBtn" class="ico hidden" aria-label="Wróć"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button>
  <div class="tyt"><h1 id="ekrT" tabindex="-1">Start</h1><span id="ekrS"></span></div>
  <span id="sync" aria-live="polite"></span>
  <button id="reauth" class="hidden primary">Synchronizuj</button>
  <button id="addBtn" class="primary hidden">Dodaj</button>
  <button id="gearBtn" class="ico" aria-label="Ustawienia" title="Ustawienia"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg></button>
  <div class="seg hidden" id="whoSeg" role="group" aria-label="Czyje finanse"></div>
</header>
<main>
<section id="v-start" class="hidden"></section>
<section id="v-wyd" class="hidden"></section>
<section id="v-plan" class="hidden"></section>
<section id="v-maj" class="hidden"></section>
<section id="v-firma" class="hidden"></section>
<section id="v-ust" class="hidden"></section>

<!-- WYDATKI: filtry i zmiana wielu naraz -->
<section id="v-tx" class="hidden">
 <div class="txwrap">
  <aside class="tree"><button class="tfold" id="treeFold" type="button"></button><details id="treeBox" open><summary id="treeSum">Kategorie</summary><div id="catTree"></div></details></aside>
  <div class="txmain">
  <div class="per"><select id="perSel" aria-label="Okres"><option value="month">Miesiąc</option><option value="custom">Własny okres</option><option value="all">Cała historia</option></select>
  <button id="mPrev" class="arr" aria-label="Poprzedni miesiąc">‹</button><input id="month" type="month" aria-label="Miesiąc"><button id="mNext" class="arr" aria-label="Następny miesiąc">›</button>
  <span id="perCustom" class="hidden"><input id="pFrom" type="date" aria-label="Od"> – <input id="pTo" type="date" aria-label="Do"></span></div>
  <div class="filters">
    <input id="fQ" class="wide" type="search" placeholder="Szukaj: tekst, kwota, data, nr konta" aria-label="Szukaj: tekst, kwota, data albo numer rachunku">
  </div>
  <details id="advBox" class="adv"><summary>Filtry<span id="advN"></span></summary>
    <div class="filters" style="margin:4px 0 10px">
    <select id="fType" aria-label="Rodzaj"><option value="">Wpływy i wydatki</option><option value="inc">Tylko wpływy</option><option value="exp">Tylko wydatki</option><option value="xfer">Przelewy między kontami</option></select>
    <select id="fScope" aria-label="Zakres"><option value="">Prywatne i firma</option><option value="prywatne">Prywatne</option><option value="firma">Firma</option></select>
    <select id="fAcc" aria-label="Konto"></select>
    </div>
  <div class="row small" style="margin-bottom:10px">
    <input type="checkbox" id="fAll" class="hidden" tabindex="-1" aria-hidden="true">
    <label style="margin:0;display:flex;gap:6px;align-items:center;color:var(--ink)"><input type="checkbox" id="fOther" class="auto"> tylko „Inne” do przejrzenia</label>
    <label style="margin:0;display:flex;gap:6px;align-items:center;color:var(--ink)"><input type="checkbox" id="fShared" class="auto"> tylko wspólne</label>
  </div>
    <div class="advg">
      <label>Data od<input id="fD1" type="date"></label><label>Data do<input id="fD2" type="date"></label>
      <label>Kwota od (zł)<input id="fA1" type="number" min="0" step="0.01" inputmode="decimal"></label><label>Kwota do (zł)<input id="fA2" type="number" min="0" step="0.01" inputmode="decimal"></label>
      <label class="w">Numer rachunku nadawcy / odbiorcy (całość lub fragment)<input id="fIb" inputmode="numeric" spellcheck="false" placeholder="np. 4894 albo PL61 1090…"></label>
    </div>
    <p class="note" style="margin:8px 0 0">Daty wpisane tutaj albo w wyszukiwarce zastępują wybrany miesiąc. <button class="link" id="advClr">Wyczyść filtr</button></p>
  </details>
  <p class="hint small mute" id="qHint"></p>
  <div class="sumx" id="txTot" aria-live="polite"></div>
  <p class="sum"><label style="margin:0;display:flex;gap:6px;align-items:center;color:var(--ink)"><input type="checkbox" id="selAll" class="auto"> zaznacz wszystkie</label><span id="txSum"></span></p>
  <div class="bulk hidden" id="bulk" role="region" aria-label="Działania na zaznaczonych">
    <span class="bsum" id="bulkSum"></span>
    <span>Zaznaczono <b id="bulkN">0</b> · zmień kategorię na:</span>
    <select id="bulkCat" aria-label="Zmień kategorię zaznaczonych na"></select>
    <button id="bulkSet" class="primary">Zmień</button>
    <button id="bulkOk">Zatwierdź kategorie</button>
    <button id="bulkClr" class="link">Odznacz</button>
  </div>
  <div class="txl" id="txList"></div>
  <div style="text-align:center;margin-top:12px"><button id="more" class="hidden">Pokaż więcej</button></div>
  </div>
 </div>
</section>

<!-- WYDATKI: wspólne -->
<section id="v-sh" class="hidden">
  <div class="gora" id="shBal"></div>
  <div class="dol uklad">
  <div class="panel" id="shHist">
    <div class="row boki"><h2 class="m0">Historia</h2>
      <select id="shFilter" style="width:auto" aria-label="Pokaż"><option value="">Wszystko</option><option value="me">Płacę ja</option><option value="her">Płaci druga osoba</option><option value="set">Rozliczenia</option></select></div>
    <div class="list2" id="shList"></div>
    <div class="wiecej"><button id="shMore" class="hidden">Pokaż więcej</button></div>
  </div>
  <div class="boczna"><div class="panel" id="shLicz"><h2>Jak liczę</h2>
    <label class="chkl" id="shUdz"><input type="checkbox" id="udzial"> W Wydatkach i na Starcie licz tylko moją część wspólnych wydatków</label>
    <p class="note" id="shNote"></p></div></div>
  </div>
</section>

<!-- WYDATKI: wczytywanie wyciągów -->
<section id="v-imp" class="hidden">
  <div class="dol"><div class="grid2">
    <div class="stos0">
      <div class="panel" id="drivePanel">
        <h2>Folder na Dysku</h2>
        <p class="mute">Wrzucaj wyciągi CSV do folderu <b id="inboxName">Finanse/Wyciagi</b>. Aplikacja sprawdza go przy każdym otwarciu.</p>
        <button class="primary" id="scan">Sprawdź folder teraz</button>
      </div>
      <div class="drop" id="drop">
        <h2>Wczytaj plik z tego urządzenia</h2>
        <p class="mute small">Plik CSV z Erste, mBanku albo Revoluta. Może być też ZIP z kilkoma wyciągami.<span class="z-mysza"> Możesz go tu przeciągnąć.</span></p>
        <label class="btn glowny"><input type="file" id="file" class="ukryte" accept=".csv,text/csv,.zip,application/zip" multiple>Wybierz plik</label>
      </div>
      <div id="impResult" aria-live="polite"></div>
    </div>
    ${BUDZET ? `<div class="panel">
      <h2>Jak pobrać wyciąg</h2>
      ${Object.values(BANKI).map(([n, k]) => `<h3>${n}</h3><ol class="small">${k}</ol>`).join('')}
      <p class="small mute">Najlepiej od razu kilka miesięcy wstecz. Ten sam okres możesz wczytać kilka razy, powtórki pomijam.</p>
    </div>` : `<div class="panel">
      <h2>Jak pobrać wyciąg</h2>
      <h3>Erste</h3>
      <ol class="small"><li>Zaloguj się do bankowości internetowej (w aplikacji mobilnej eksport CSV nie jest dostępny).</li><li>Historia → wybierz okres → <b>Pobierz → CSV</b>.</li><li>Zapisz plik w folderze <b>Wyciagi</b> na Dysku.</li></ol>
      <h3>Revolut</h3>
      <ol class="small"><li>W aplikacji: konto → <b>…</b> → Wyciąg → format <b>Excel/CSV</b>, wybierz zakres dat.</li><li>„Udostępnij” → <b>Finanse</b> (gdy aplikacja jest zainstalowana na telefonie z Androidem – plik wczyta się sam po odblokowaniu) albo → Dysk Google → folder <b>Wyciagi</b>.</li></ol>
      <h3>mBank</h3>
      <ol class="small"><li>W serwisie internetowym mBanku: <b>Historia</b> → wybierz rachunek i okres.</li><li>Na dole listy <b>Pobierz / Eksportuj</b> → format <b>CSV</b>.</li><li>Wczytaj plik tutaj.</li></ol>
      <h3 class="nolite">Splitwise</h3>
      <ol class="small nolite"><li>W Splitwise (strona albo aplikacja) otwórz znajomego, z którym się rozliczasz.</li><li>Ustawienia (koło zębate) → <b>Eksportuj jako arkusz</b> – powstanie plik CSV.</li><li>Wczytaj go tutaj, udostępnij do Finanse albo wrzuć do folderu <b>Wyciagi</b>. Każdy nowy eksport zastępuje poprzedni.</li></ol>
      <p class="small mute">Ten sam okres możesz wczytać kilka razy – powtórki pomijam.</p>
    </div>`}
  </div>
  <div class="panel"><h2>Wczytane wyciągi</h2><div class="scroll cards" id="impLog"></div></div></div>
</section>

<!-- PLAN: wszystkie stałe płatności -->
<section id="v-fix" class="hidden">
  <div class="gora szer"><div class="kpis" id="fixKpis"></div><p class="mu" id="fixScopeNote"></p></div>
  <div class="dol uklad">
    <div class="panel">
      <div class="row boki"><h2 class="m0">Stałe koszty i wpływy</h2><button id="fixAdd" class="primary">+ Dodaj</button></div>
      <p class="note">Wykryte automatycznie: płatności co miesiąc do tego samego odbiorcy, w podobnej kwocie, w co najmniej 3 z ostatnich 4 miesięcy. Kliknij pozycję, aby poprawić kwotę, dzień lub częstotliwość. Gdy to zwykły wydatek, wybierz „To nie jest stała płatność”. O zwykłe zakupy pytam niżej.</p>
      <div class="list2" id="fixList"></div>
    </div>
    <div class="boczna"><div class="panel hidden" id="fixPyt"></div><div class="panel hidden" id="fixNie"></div></div>
  </div>
</section>

<!-- PLAN: czynsz, media i liczniki (dokumenty dokłada home-ui.js) -->
<section id="v-mies" class="hidden"><div class="panel">
    <div class="row boki"><h2 class="m0">Liczniki</h2><button id="mtAdd" class="primary">+ Dodaj licznik</button></div>
    <p class="note">Wpisuj odczyty liczników (np. raz w miesiącu). Zużycie między odczytami dzielę równo na dni, więc odczyty nie muszą być w tym samym dniu miesiąca. Cena za jednostkę daje szacunek kosztu.</p>
    <div class="meters" id="mtList"></div>
  </div></section>

<!-- MAJĄTEK: szczegóły kredytu -->
<section id="v-loan" class="hidden"><div id="loanBox"></div></section>

<!-- FIRMA: faktury i podatki -->
<section id="v-fak" class="hidden">
  <div class="gora szer"><div class="kpis" id="ifkKpis"></div></div>
  <div class="dol pol"><div class="stos0">
  <div class="panel" id="ifkTaxP">
    <h2>Podatki i ZUS</h2>
    <p class="note">Kwoty z inFaktu porównane z przelewami z wyciągów (rachunek ZUS, mikrorachunek podatkowy, tytuł „ZUS”, „PPE”, „VAT”, płatności przez Autopay).</p>
    <div class="list2" id="ifkTax"></div>
  </div>
  <div class="panel ifkR">
    <div class="row boki"><h2 class="m0">Faktury sprzedaży</h2>
      <select id="ifkInvF" style="width:auto" aria-label="Pokaż faktury"><option value="open">Nieopłacone</option><option value="all">Wszystkie (12 mies.)</option><option value="diff">Opłacone, ale nieoznaczone w inFakcie</option></select></div>
    <p class="note">Wpływ łączę z fakturą po numerze w tytule przelewu (np. INV/2026/30), a gdy go brak – po kwocie brutto, netto lub VAT (podzielona płatność) i nazwie klienta.</p>
    <div class="list2" id="ifkInv"></div>
  </div></div>
  <div class="panel ifkR">
    <h2>Brakujące faktury kosztowe</h2>
    <p class="note">Wydatki z zakresu „firma”, do których nie znalazłem dokumentu w kosztach inFaktu (po kwocie i dacie, nazwie sprzedawcy albo numerze konta). Dodaj fakturę w inFakcie albo wybierz „Nie potrzeba”. Płatności podatków i ZUS pomijam.</p>
    <div class="list2" id="ifkMiss"></div>
    <div class="wiecej"><button id="ifkMissMore" class="hidden">Pokaż więcej</button></div>
      <p class="small" id="ifkNoInv"></p>
  </div></div>
</section>

<!-- USTAWIENIA: strony -->
<section id="v-set" class="hidden">
  <div class="sets">
    <div class="panel wide" data-sp="kat">
      <p class="small mute">Zmień nazwę, typ albo grupę<span class="nolite">, możesz też oznaczyć kategorię jako firmową</span>. Usunięta kategoria przenosi swoje transakcje i zasady do wybranej innej.</p>
      <div id="nc26" class="nolite"></div>
      <div class="scroll cards" id="catTbl"></div>
      <div class="row g12"><input id="newCat" aria-label="Nazwa nowej kategorii" placeholder="Nowa kategoria" style="flex:2;min-width:180px"><select id="newKind" aria-label="Typ nowej kategorii" class="pp"><option value="exp">wydatek</option><option value="inc">wpływ</option><option value="sav">oszczędności</option><option value="tr">pomijana (przelew)</option></select><select id="newGrp" style="flex:1;min-width:150px" aria-label="Grupa"></select><button id="addCat">Dodaj</button></div>
    </div>
    <div class="panel wide" data-sp="kat"><h2>Grupy kategorii</h2>
      <p class="small mute">Grupy porządkują kategorie w Wydatkach, w filtrach i na listach wyboru. Po usunięciu grupy jej kategorie trafią do „Pozostałe”.</p>
      <div class="scroll cards" id="grpTbl"></div>
      <div class="row g10"><input id="newGrpName" aria-label="Nazwa nowej grupy" placeholder="Nowa grupa, np. Dzieci" style="flex:2;min-width:180px"><select id="newGrpKind" aria-label="Typ nowej grupy" class="pp"><option value="exp">wydatki</option><option value="inc">wpływy</option><option value="sav">oszczędności</option><option value="tr">pomijane</option></select><button id="addGrp">Dodaj grupę</button></div>
    </div>
    <div class="panel wide" id="ownPanel" data-sp="konta">
      <p class="small mute">Przelewy między tymi kontami nie są wydatkami ani wpływami. Typ decyduje, jak się liczą: <b>oszczędnościowe / inwestycyjne</b> – „Odłożone” i ekran Majątek; ${BUDZET ? '' : '<b>firmowe</b> – widać je tylko na ekranie Firma, a przelew na Twoje konto to „Wypłata z firmy”; '}<b>bieżące prywatne</b> i <b>cele w banku</b> – przelewy na nie nie zmieniają żadnej sumy. Konta z wczytanych wyciągów dodają się same.</p>
      <div class="scroll cards" id="ownTbl"></div>
      <div class="row g12"><input id="ownNewNm" aria-label="Nazwa nowego konta" placeholder="Nazwa, np. Fundusz" style="flex:2;min-width:160px"><input id="ownNewIb" aria-label="Numer rachunku nowego konta (opcjonalnie)" placeholder="Numer rachunku (opcjonalnie)" style="flex:2;min-width:200px" spellcheck="false"><select id="ownNewTp" aria-label="Typ nowego konta" style="flex:1;min-width:150px"></select><button id="ownAdd">Dodaj konto</button></div>
    </div>
    <div class="panel wide" data-sp="konta"><h2>Nazwy typów kont</h2>
      <p class="small mute">Własne nazwy, które aplikacja pokazuje zamiast domyślnych. Puste pole = nazwa domyślna. Sposób liczenia typu się nie zmienia.</p>
      <div class="row" id="typeNames"></div>
    </div>
    <div class="panel" data-sp="konta"><h2 id="revTitle">Do sprawdzenia</h2>
      <p class="small mute">Przelewy, które wyglądają na przelewy między Twoimi kontami, ale rachunek nie jest jeszcze przypisany. Do czasu decyzji nie liczę ich ani do wydatków, ani do wpływów.</p>
      <div class="cands" id="revList"></div>
    </div>
    <div class="panel" data-sp="para"><h2>Druga osoba i wspólne wydatki</h2>
      <label for="pName">Imię i nazwisko (tak jak w przelewach)</label><input id="pName" placeholder="np. Anna Nowak">
      <label for="pLabel">Nazwa w aplikacji</label><input id="pLabel" placeholder="np. Anna">
      <label for="pIb">Numery rachunków tej osoby (opcjonalnie, po jednym w linii)</label><textarea id="pIb" rows="2" spellcheck="false"></textarea>
      <label for="pShare">Twój domyślny udział we wspólnych wydatkach (%)</label><input id="pShare" type="number" min="0" max="100" step="5">
      <label for="pSince">Rozliczenie liczone od dnia</label><input id="pSince" type="date">
      <p class="small mute">Przelewy od tej osoby i do niej trafiają do kategorii „Rozliczenia wspólne” i zmniejszają saldo. Starsze przelewy (sprzed daty) nie wpływają na rozliczenie.</p>
      <button id="savePartner">Zapisz</button></div>
    <div class="panel" data-sp="para"><h2>Finanse w parze</h2>
      <label class="row" style="gap:8px;align-items:center;margin:0"><input type="checkbox" id="pairOn" class="auto"> Wczytuję też wyciągi tej osoby</label>
      <p class="small mute">Na górze pojawi się przełącznik <b>Ja / imię drugiej osoby / Razem</b>. Jej wyciągi wczytujesz tak jak swoje. Rozpoznam je po koncie lub imieniu, a w razie wątpliwości zapytam. „Razem” pokazuje wspólny budżet: przelewy między wami się znoszą, a wydatki ze Splitwise nie liczą się podwójnie.</p>
      <div id="pairBox"></div></div>
    <div class="panel wide" data-sp="sw" id="swPanel"></div>
    <div class="panel wide" data-sp="sw" id="proxyPanel"></div>
    <div class="panel wide" data-sp="reg"><p class="small mute">Powstają, gdy wybierzesz kategorię na Starcie albo zmienisz ją w transakcjach i zostawisz „zapamiętaj”. Sklep czy numer rachunku nie zawsze wystarczą – dodaj warunek: słowo w opisie i/lub zakres kwoty. Zasady z warunkami są sprawdzane najpierw. Kategorie nadane automatycznie są tylko propozycjami, dopóki ich nie zatwierdzisz.</p><div class="scroll cards" id="ruleTbl"></div>
      <div class="row g12"><button id="recat">Przelicz kategorie</button></div></div>
    <div class="panel" data-sp="ty"><h2>Ty</h2>
      <input id="ryc" type="hidden">
      <label for="owners">Twoje imię i nazwisko (rozpoznawanie przelewów własnych)</label><input id="owners" placeholder="np. Jan Kowalski">
      <button id="saveMisc" class="g10">Zapisz</button>
      <p class="small g12" id="todoHidden"></p></div>
    <div class="panel" data-sp="ty"><h2>Mój dzień miesiąca</h2>
      <p class="small mute g0">Np. dzień wypłaty. Wolne środki na Starcie i rachunki w Planie policzę do tego dnia, a nie do końca miesiąca.</p>
      <label for="cycDay">Dzień miesiąca (puste = wyłączone)</label><input id="cycDay" type="number" min="1" max="28" step="1" inputmode="numeric" placeholder="np. 10">
      <label class="row" style="gap:8px;align-items:flex-start;margin-top:10px"><input type="checkbox" id="cycPer" style="width:auto;min-height:0;margin-top:3px"> Licz też miesiąc od tego dnia (np. przy 10: „grudzień” to 10.12–9.01) – podsumowania i Wydatki</label>
      <button id="saveCyc" class="g10">Zapisz</button></div>
    
    <div class="panel" data-sp="konta"><h2>Kursy walut</h2><div id="rates" class="row"></div>
      <p class="small mute">Kurs EUR uzupełnia się sam z wymian walut w wyciągu z Revoluta. Możesz wpisać własny.</p></div>
    <div class="panel${BUDZET ? '' : ' hidden'}"${BUDZET ? ' data-sp="dysk"' : ''}><div id="dyskStan"></div></div>
    <div class="panel${BUDZET ? ' hidden' : ''}"${BUDZET ? '' : ' data-sp="dysk"'}><h2>Dysk Google</h2>
      <label for="setClient">Client ID</label><input id="setClient" spellcheck="false">
      <label for="setFolder">Folder główny</label><input id="setFolder">
      <label for="setScope" class="nolite">Dostęp do Dysku</label><select id="setScope" class="nolite"><option value="file">Tylko pliki aplikacji (zalecane)</option><option value="wide">Cały Dysk – sam wczytuję pliki z folderu Wyciagi</option></select>
      <p class="note">„Tylko pliki aplikacji”: aplikacja widzi wyłącznie swój zaszyfrowany plik i foldery, które sama utworzyła – nic więcej z Twojego Dysku. Wyciągi wczytujesz wtedy przyciskiem Wydatki → Dodaj lub przez „Udostępnij” na telefonie. Po zmianie zaloguj się ponownie; stare szerokie uprawnienie usuń na myaccount.google.com/permissions.</p>
      <label for="setAfter">Plik po wczytaniu (tylko przy dostępie do całego Dysku)</label><select id="setAfter"><option value="trash">przenieś do kosza Dysku (zalecane – wyciągi nie są szyfrowane)</option><option value="move">przenieś do „Zaimportowane”</option></select>
      <p class="small mute">Adres aplikacji (dla Google Cloud): <code id="originTxt2"></code></p>
      <button id="saveDrive">Zapisz</button></div>
    <div class="panel wide help" data-sp="pomoc">
      <p class="g0">Aplikacja czyta wyciągi z Twojego banku, przypisuje wydatki do kategorii i pokazuje, co masz do zrobienia i ile możesz wydać. Dane są zaszyfrowane Twoim hasłem i zapisane na tym urządzeniu, a jeśli chcesz, także na Twoim Dysku Google.</p>
      <h2>Pierwsze kroki</h2>
      <ol>
        <li><b>Dodaj aplikację do ekranu głównego telefonu</b> (Chrome: menu ⋮ → „Dodaj do ekranu głównego”; Safari: Udostępnij → „Do ekranu początkowego”).</li>
        <li><b>Zapisz hasło w bezpiecznym miejscu.</b> Nie da się go odzyskać. Jeśli Google pokaże „Odmowa dostępu”, napisz do osoby, która udostępniła Ci aplikację<span id="helpContact"></span>.</li>
        <li><b>Wczytaj wyciąg.</b> W banku pobierz historię jako CSV, a tutaj wybierz Wydatki → Dodaj. Najlepiej od razu kilka miesięcy wstecz.</li>
        <li><b>Nadaj kategorie na Starcie.</b> Jedna decyzja obejmuje wszystkie podobne transakcje i zostaje zapamiętana na przyszłość.</li>
      </ol>
      <h2>Co gdzie jest</h2>
      <ul>
        <li><b>Start</b>: co masz zrobić, ile możesz wydać i jak wygląda miesiąc.</li>
        <li><b>Wydatki</b>: na co poszły pieniądze. Wybierz miesiąc na wykresie, a potem kategorię. Przyciskiem „Dodaj” (także na Starcie) dodasz wyciąg, wydatek gotówką albo wpływ.</li>
        <li><b>Plan</b>: rachunki, budżety i prognoza.</li>
        <li><b>Majątek</b>: konta, oszczędności, inwestycje i kredyt.</li>
        <li class="nolite"><b>Dom</b>: czynsz, media i liczniki.</li>
        <li class="tylko-firma"><b>Firma</b>: ile możesz wypłacić, podatki i faktury. Pieniędzy firmy nie ma na innych ekranach.</li>
      </ul>
      <h2>Skąd się biorą kwoty</h2>
      <ul>
        <li><b>Wolne</b> (Start): stan kont bieżących z ostatniego wyciągu minus rachunki i raty do końca miesiąca albo do dnia wypłaty. Zakupów, których jeszcze nie było, nie zgaduję. <button class="link" data-idz="start">Zobacz na Starcie</button></li>
        <li><b>Reszta</b> (Start): wpływy z tego miesiąca minus wydatki, odłożone, inwestycje i nadpłaty kredytu. Może być na minusie, nawet gdy na koncie są pieniądze z poprzednich miesięcy.</li>
        <li><b>Różnica</b> (Transakcje): wpływy minus wydatki i nadpłaty kredytu, ale tylko z transakcji, które widać na liście po użyciu filtrów. <button class="link" data-idz="tx">Zobacz Transakcje</button></li>
        <li><b>Prognoza</b> (Plan): ile wpływów i wydatków spodziewam się w całym miesiącu, na podstawie poprzednich miesięcy i stałych rachunków. Odłożonych pieniędzy nie odejmuję. <button class="link" data-idz="plan">Zobacz Plan</button></li>
        <li class="tylko-firma"><b>Możesz wypłacić</b> (Firma): stan konta firmowego minus podatki, ZUS i stałe koszty do końca miesiąca. Podatek po terminie odejmuję tak długo, aż zobaczę przelew na wyciągu. <button class="link" data-idz="firma">Zobacz Firmę</button></li>
      </ul>
      <h2>Rachunek, którego nie widzę</h2>
      <p>Stałe rachunki rozpoznaję po trzech miesiącach. Wcześniej, albo gdy rachunek jest jednorazowy, dodaj go sam: Plan → „Dodaj rachunek”.</p>
      <h2>„Opłacone”</h2>
      <p>Oznaczenie rachunku tylko zdejmuje go z listy. Aplikacja niczego nie płaci. Kwotę odejmuję od wolnych środków, dopóki przelewu nie ma na wyciągu.</p>
      <div class="z-mysza"><h2>Skróty na klawiaturze</h2>
      <p>Alt i cyfra otwiera kolejny ekran z menu, Alt+N to „Dodaj”, a Alt+S szukanie w wydatkach. Escape zamyka okno.</p></div>
      <h2>Prywatność</h2>
      <p>Danych nie dostaje nikt poza Tobą. Szczegóły są w <a href="${BUDZET ? '../' : ''}prywatnosc.html" target="_blank" rel="noopener">polityce prywatności</a>.</p>
    </div>
    <div class="panel wide" id="ifkConn" data-sp="ifk"></div>
    <div class="panel wide" data-sp="ifk"><h2>Terminy podatków</h2>
      <div class="row small g10">
        <label style="margin:0;display:flex;gap:6px;align-items:center;color:var(--ink)"><input type="checkbox" id="taxOn" class="auto"> terminy firmowe (ZUS, PIT)</label>
        <label style="margin:0;display:flex;gap:6px;align-items:center;color:var(--ink)"><input type="checkbox" id="vatOn" class="auto"> VAT (JPK_V7)</label>
      </div>
      <p class="note">Po połączeniu z inFaktem pokazuję prawdziwe kwoty i sprawdzam przelewy. Bez niego same terminy: ZUS i ryczałt do 20., VAT do 25. dnia za poprzedni miesiąc (w weekend następny dzień roboczy, bez świąt). Sprawdź u księgowej, jeśli rozliczasz się inaczej, np. kwartalnie.</p></div>
    <div class="panel" data-sp="has"><h2>Kopia zapasowa</h2>
      <div class="row"><button id="backup">Pobierz kopię (zaszyfrowaną)</button><label class="btn m0"><input type="file" id="restore" class="ukryte" accept=".json">Wczytaj kopię z pliku</label></div></div>
    <div class="panel" data-sp="has"><h2>Zaufane urządzenie</h2><p class="small" id="trustInfo"></p>
      <div class="row"><button id="trustBtn"></button><button id="lockBtn">Wyloguj</button></div></div>
    <div class="panel" data-sp="has"><h2>Zmień hasło</h2>
      <form id="pwForm" autocomplete="off">
        <label for="newPw">Nowe hasło (co najmniej 12 znaków)</label><input id="newPw" type="password" autocomplete="new-password">
        <label for="newPw2">Powtórz nowe hasło</label><input id="newPw2" type="password" autocomplete="new-password">
        <label class="row" style="gap:8px;margin-top:10px"><input type="checkbox" id="pokazPw" class="auto"> Pokaż hasło</label>
        <p class="uwaga"><b>Zapisz nowe hasło w bezpiecznym miejscu.</b> Nie da się go odzyskać. Kopie pobrane wcześniej otworzysz tylko starym hasłem.</p>
        <div class="err" id="pwErr" role="alert"></div>
        <button id="chPw" type="submit" class="primary g10">Zmień hasło</button></form></div>
  </div>
</section>
</main>
  </div>
</div>

<!-- okno dialogowe -->
<div id="dlg" class="hidden" role="dialog" aria-modal="true" aria-labelledby="dlgT"><div class="panel" tabindex="-1"><h3 id="dlgT"></h3><div id="dlgB"></div><div class="err" id="dlgErr" role="alert"></div><div class="btns" id="dlgBtns"></div></div></div>
<div id="toast" class="hidden" role="status"></div>`;
}
