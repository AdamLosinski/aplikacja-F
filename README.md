# Domowe Finanse – instrukcja uruchomienia

Prywatna aplikacja do finansów domowych i firmowych. Działa w przeglądarce na telefonie i komputerze. Dane trzyma **zaszyfrowane Twoim hasłem** w pliku `dane.json` na Twoim Dysku Google.

Konfiguracja jest jednorazowa i zajmuje ok. 20 minut. Składa się z trzech części:

1. **GitHub Pages** – darmowy, stały adres `https://…` dla aplikacji.
2. **Google Cloud** – zgoda na to, żeby aplikacja mogła czytać i zapisywać pliki na Twoim Dysku.
3. **Pierwsze uruchomienie** na komputerze i na telefonie.

> Chcesz najpierw tylko zobaczyć, jak działa? Otwórz `index.html` w Chrome/Edge, wpisz dowolne hasło i kliknij **Otwórz z tego urządzenia**. Wczytaj CSV: Wydatki → Dodaj → Wyciąg z banku. Dane zostaną wtedy tylko w tej przeglądarce.

---

## 1. GitHub Pages (adres aplikacji)

1. Załóż konto na <https://github.com> (jeśli nie masz).
2. Kliknij **+ → New repository**. Nazwa `aplikacja-F`, widoczność **Public** (darmowe Pages wymagają publicznego repozytorium). W repozytorium jest tylko kod, a Twoje dane nigdy tam nie trafiają.
3. W nowym repozytorium: **Add file → Upload files** i przeciągnij wszystkie pliki i foldery z tej paczki. Kliknij **Commit changes**.
4. **Settings → Pages**: w *Build and deployment* wybierz *Source: Deploy from a branch*, gałąź **main**, folder **/ (root)** → **Save**.
5. Po 1–2 minutach aplikacja będzie pod adresem `https://adamlosinski.github.io/aplikacja-F/`.

## 2. Google Cloud (dostęp do Dysku)

1. Wejdź na <https://console.cloud.google.com> i zaloguj się kontem Google, na którego Dysku mają leżeć dane.
2. U góry: **Wybierz projekt → Nowy projekt**, nazwa np. `Domowe Finanse` → **Utwórz**. Upewnij się, że projekt jest wybrany.
3. **Interfejsy API i usługi → Biblioteka** → wyszukaj **Google Drive API** → **Włącz**.
4. **Google Auth Platform** (dawniej „Ekran zgody OAuth”) → **Rozpocznij**:
   - nazwa aplikacji: `Domowe Finanse`, e-mail pomocy: Twój,
   - odbiorcy: **Zewnętrzni** (External),
   - dane kontaktowe: Twój e-mail → zaakceptuj zasady → **Utwórz**.
5. **Odbiorcy (Audience) → Użytkownicy testowi → Dodaj użytkowników** → wpisz swój adres Gmail → Zapisz.
6. **Dostęp do danych (Data access) → Dodaj lub usuń zakresy** → zaznacz `.../auth/drive.file` → Zaktualizuj → **Zapisz**. Z tym dostępem aplikacja widzi tylko pliki, które sama utworzyła, a wyciągi wczytujesz w Wydatki → Dodaj.
   *Opcjonalnie:* żeby aplikacja sama wczytywała pliki, które wrzucasz do folderu `Wyciagi`, dodaj też zakres `.../auth/drive` i wybierz „Cały Dysk” w Ustawieniach → Dysk Google.
7. **Klienci (Clients) → Utwórz klienta**:
   - typ: **Aplikacja internetowa**,
   - **Autoryzowane źródła JavaScript** → Dodaj URI: `https://adamlosinski.github.io` (**bez** `/aplikacja-F` i bez ukośnika na końcu – dokładny adres pokazuje aplikacja na ekranie logowania),
   - **Utwórz** → skopiuj **Client ID** (kończy się na `.apps.googleusercontent.com`).

## 3. Pierwsze uruchomienie

### Komputer (Windows)
1. Otwórz `https://adamlosinski.github.io/aplikacja-F/` w Chrome lub Edge.
2. Rozwiń **Połączenie z Google**, wklej Client ID → **Zapisz**.
3. Wpisz hasło do danych → **Otwórz z Dysku Google** → wybierz konto Google.
   - Google pokaże ostrzeżenie *„Aplikacja niezweryfikowana”*. To normalne dla prywatnej aplikacji: **Zaawansowane → Przejdź do Domowe Finanse** → zaznacz dostęp do Dysku → Kontynuuj.
4. Za pierwszym razem aplikacja poprosi o powtórzenie hasła i utworzy na Dysku:
   ```
   Finanse/
   ├── dane.json            ← zaszyfrowana baza
   └── Wyciagi/             ← tu wrzucasz CSV z banków
       └── Zaimportowane/   ← tu trafiają przetworzone pliki
   ```
5. Opcjonalnie: w pasku adresu Chrome/Edge kliknij ikonę **Zainstaluj**, a aplikacja otworzy się jak zwykły program.

### Telefon
1. Otwórz ten sam adres w przeglądarce.
2. Wklej Client ID (raz na każdym urządzeniu), wpisz **to samo hasło** → Otwórz z Dysku Google.
3. Dodaj do ekranu głównego:
   - **Android (Chrome):** menu ⋮ → *Dodaj do ekranu głównego / Zainstaluj aplikację*.
   - **iPhone (Safari):** Udostępnij → *Do ekranu początkowego*.

## Na co dzień

1. Pobierz CSV z banku i wczytaj go w Wydatki → Dodaj (przy dostępie do całego Dysku wystarczy zapisać go w `Finanse/Wyciagi`):
   - **Erste:** bankowość internetowa → Historia → okres → Pobierz → CSV (w aplikacji mobilnej Erste jest tylko PDF).
   - **Revolut:** konto → … → Wyciąg → Excel/CSV → Udostępnij → Dysk Google → `Wyciagi`.
2. Ten sam okres możesz wczytać kilka razy – duplikaty są pomijane.
3. Na ekranie **Start** nadaj kategorie: jedna decyzja obejmuje wszystkie podobne transakcje i zostaje zapamiętana. Zapłacone rachunki oznacz przyciskiem **Opłacone**.

## Co gdzie jest

- **Start** – jedna sprawa do zrobienia naraz, wolne środki do wypłaty albo do końca miesiąca, kwota do wypłaty z firmy i podsumowanie miesiąca.
- **Wydatki** – na co poszły pieniądze: miesiąc wybierasz na wykresie, potem kategorię. Tu jest też **Dodaj** (wyciąg, gotówka, wspólny wydatek, licznik).
- **Plan** – rachunki, budżety, prognoza, czynsz i media.
- **Majątek** – konta, oszczędności, inwestycje i kredyt.
- **Firma** – wypłata, podatki i faktury. Pieniędzy firmy nie ma na innych ekranach.
- **Ustawienia** (ikona w rogu) – wyłączniki części, których nie używasz, kategorie, konta, Dysk, kopia i hasło.

Gdy aplikacja uzna zwykły wydatek za stałą płatność, wybierz przy nim **To nie jest stała płatność**. Przestanie go liczyć w rachunkach, prognozie i wolnych środkach. Listę takich pozycji i przycisk **Przywróć** znajdziesz w Plan → Wszystkie stałe płatności.

„Opłacone” tylko zdejmuje rachunek z listy. Aplikacja niczego nie płaci, a kwotę odejmuje od wolnych środków, dopóki przelewu nie ma na wyciągu.

## Pliki aplikacji

| Plik | Co zawiera |
|---|---|
| `index.html`, `budzet/index.html` | strony startowe obu wersji (Domowe Finanse i Budżet domowy); reszta plików jest wspólna |
| `szkielet.js`, `styl.css` | układ stron i wygląd |
| `ekrany.js` | Start, Wydatki, Plan, Majątek, Firma i spis Ustawień |
| `aplikacja.js` | hasło, zapis, Dysk Google, wczytywanie wyciągów, okna i strony szczegółowe |
| `core.js` | odczyt wyciągów, szyfrowanie i wszystkie obliczenia |
| `home.js`, `home-ui.js` | czynsz, media i odczyt dokumentów |
| `testy/index.html` | testy na zmyślonych danych, tylko na własnym komputerze |

## Ważne

- **Hasła nie da się odzyskać.** Bez niego plik `dane.json` jest nie do odczytania. Zapisz je w menedżerze haseł. Zaszyfrowaną kopię pobierzesz w Ustawieniach → Kopia, hasło i blokada.
- Pliki CSV w folderze `Wyciagi` / `Zaimportowane` **nie są szyfrowane** (to zwykłe pliki z banku). Jeśli wolisz, w Ustawieniach → Dysk Google wybierz „przenieś do kosza Dysku”.
- **Bez internetu** zmiany zapisują się na urządzeniu, a u góry widać, ile ich czeka na wysłanie. Po powrocie internetu wyślą się same; jeśli dostęp Google wygasł (ok. godziny), wystarczy jedno kliknięcie. Nie czyść danych przeglądarki, dopóki zmiany czekają.
- Włącz **weryfikację dwuetapową** na koncie Google – to konto chroni teraz dostęp do Twoich wyciągów.
- Przy każdym otwarciu Google może na chwilę pokazać okienko logowania. To normalne, bo aplikacja nie przechowuje stałego klucza do Twojego Dysku.

## Jak liczone są kwoty

- **Wydatki** – kategorie wydatków (spłata karty kredytowej liczy się jako wydatek, dopóki nie importujesz wyciągów samej karty).
- **Nadpłata kredytu** – zmniejsza dług, więc nie jest wydatkiem. Liczona osobno na ekranach Start i Wydatki; rata zostaje w wydatkach. Gdy aplikacja źle rozpozna wpłatę, popraw to w szczegółach transakcji.
- **Odłożone** – przelewy na cele, fundusze, konto maklerskie i oszczędnościowe (netto: wpłaty minus wypłaty).
- **Przelew własny** – pomijany w sumach (np. doładowanie Revoluta, przelewy między Twoimi kontami).
- Kwoty w EUR i innych walutach są przeliczane po kursie z Ustawienia → Moje konta (EUR uzupełnia się z wymian w Revolucie).
- **Ryczałt:** podatek = przychód firmy × stawka. Koszty go nie obniżają, ale aplikacja pokazuje je, żeby było widać realny zysk. To szacunek, nie rozliczenie.
