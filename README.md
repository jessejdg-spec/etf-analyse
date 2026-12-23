# ETF-analyse

Volgt koersen van ETF's, analyseert ze elke handelsdag en helpt je een investering af te wegen. Staat volledig los van het financiële dashboard.

## Hoe het werkt

| Onderdeel | Waar | Wat het doet |
|---|---|---|
| Back-end | GitHub Actions (`backend/`) | Haalt op schema slotkoersen op, analyseert ze en publiceert het resultaat versleuteld |
| Pagina | GitHub Pages (`index.html`) | Toont koersen, analyse, vergelijking, simulatie en afweging. Kijkt elke tien minuten of er iets nieuws is |
| Jouw invoer | Je eigen browser | Portefeuilles, bedragen en grenzen, versleuteld. Gaat nooit naar GitHub |

## Instellen (eenmalig)

1. Vraag een gratis sleutel aan op alphavantage.co/support/#api-key.
2. Ga in deze repository naar **Settings > Secrets and variables > Actions** en maak twee geheimen aan met **New repository secret**:
   - `ALPHAVANTAGE_KEY`: je sleutel.
   - `TOEGANG_WACHTWOORD`: een wachtwoord van minstens 12 tekens dat je nergens anders gebruikt. Hiermee open je straks de pagina.
3. Ga naar **Settings > Pages** en kies bij **Source** voor **GitHub Actions**.
4. Ga naar **Actions > Koersen ophalen en publiceren** en klik op **Run workflow**.
5. Na een paar minuten staat het adres van je pagina bij **Settings > Pages**.

De eerste automatische poging kan mislukken omdat de geheimen er nog niet waren. Stap 4 lost dat op.

Zet sleutel en wachtwoord nooit in een bestand: deze repository is openbaar.

## Fondsen kiezen

De lijst staat in `backend/fondsen.json`. Er staan drie fondsen in, met cijfers uit documenten van de aanbieders (opgehaald op 23 december 2026). Kopieer een blok om een fonds toe te voegen:

- `id`: een eigen korte naam, zonder spaties.
- `symbol`: de code bij Alpha Vantage, bijvoorbeeld `VWCE.DEX` voor Xetra. Kies een notering in euro.
- `ter`, `td`, `top10`: in honderdsten van procenten (0,14% is `14`). `size` is in miljoenen.
- Weet je iets niet, zet dan `null`. De app toont het als ontbrekend.

Een nieuw fonds kost drie verzoeken, daarna één per dag en één extra per week. De gratis limiet is 25 per dag; de back-end stopt bij 22. Meer dan twintig fondsen wordt geweigerd.

## Goed om te weten

- **Geen realtime koersen.** Gratis zijn alleen slotkoersen beschikbaar. De back-end draait dinsdag tot en met zaterdag rond 6 of 7 uur Nederlandse tijd. GitHub kan een geplande start vertragen of overslaan.
- **Schema kan stoppen.** GitHub zet schema's in openbare repositories uit na 60 dagen zonder activiteit. Elke geslaagde run slaat een bestand op, wat normaal als activiteit telt. De pagina waarschuwt als er ruim vier dagen niets binnenkwam.
- **Gebruiksvoorwaarden.** De gratis sleutel is voor persoonlijk, niet-commercieel gebruik. Daarom zijn de koersen versleuteld. Deel je wachtwoord niet en lees zelf de voorwaarden van Alpha Vantage.
- **Openbaar bestand.** Iedereen kan het versleutelde bestand downloaden en ongestoord wachtwoorden proberen. Een lang, uniek wachtwoord is dus belangrijk. Oude versies blijven in de geschiedenis staan en houden hun oude wachtwoord.
- **Wachtwoord wijzigen.** Pas het geheim aan en start de workflow. De pagina vraagt dan één keer om je oude wachtwoord om je eigen invoer over te zetten.
- **Gedeeld webadres.** Al je GitHub Pages staan op hetzelfde webadres. Andere pagina's van jou kunnen de versleutelde opslag van deze app zien of wissen, niet lezen.
- **Beveilig je GitHub-account** met tweestapsverificatie: wie daar toegang heeft, kan de app aanpassen.

## Afweging, geen advies

Het onderdeel Afweging toetst fondsen en portefeuilles aan grenzen die jij invult: looptijd, daling, kosten en spreiding. Het zegt of iets daarbij past en waarom, niet wat je moet kopen. Koersen zeggen niets over je inkomen, schulden of doelen, en voorspellen de toekomst niet.

Regels:

- **Past:** alle onderdelen zijn bekend en vallen binnen je grenzen.
- **Past deels:** één onderdeel valt erbuiten, maar niet de koersdaling.
- **Past niet:** de koersdaling of minstens twee onderdelen vallen erbuiten.
- **Onvoldoende gegevens:** er is geen bezwaar gevonden, maar er ontbreekt iets.
- **Looptijd** voldoet als hooguit 10% van de historische perioden van die lengte met verlies eindigde. Korter dan vijf jaar voldoet nooit. Deze grenzen zijn een keuze en staan in `src/etf/assess.js`.

## Aanpassen en testen

`index.html` wordt gemaakt uit `src/`. Pas dat bestand niet rechtstreeks aan: de browser weigert dan de code.

```
npm install
npm run build
npm test
```

De browsertest `tests/browser.e2e.mjs` vraagt om het pakket `playwright`.

**Getest op 23 december 2026, met verzonnen gegevens:** 42 automatische tests en 25 stappen door de hele keten, van nagebootste koersleverancier tot browser (Chrome op Linux). **Niet getest:** een echte Alpha Vantage-sleutel, de workflow op GitHub zelf, andere browsers en echte telefoons.

Bevat Chart.js (MIT) en Hanken Grotesk (OFL 1.1); zie `licenties/`.
