# Osebni OS

Osebna nadzorna plošča za več uporabnikov: vsak si ustvari račun, poveže svoje koledarje (Google, Apple, šolski .ics) in vnaša svoje dogodke, naloge in zapiske. Pregled »Danes« z vremenom in briefingom. Next.js na Vercelu, baza Postgres, deluje kot aplikacija na domačem zaslonu telefona (PWA).

## Kaj zna

Stran je v angleščini (tudi AI briefing in obvestila). Razdeljena je na zavihke **Today**, **Calendar**, **Tasks** in **Notes** (tipke 1–4).

- **Računi:** registracija z uporabniškim imenom in geslom, prijava na več napravah, odjava, sprememba gesla, izbris računa z vsemi podatki. Vsak vidi samo svoje podatke.
- **Koledarji:** v Settings poveži poljubno število koledarjev (do 10) prek povezave .ics ali webcal://. Povezava se preveri ob dodajanju, dogodki se osvežujejo na 10 minut. Povezava je shranjena samo na strežniku, brskalnik vidi le ime strežnika.
- **Roki iz Moodla (Arnes učilnice):** povezavo za izvoz koledarja (Koledar → Izvozi koledar → Vsi predmeti → Get calendar URL) dodaj v Settings; prepozna se sama (ali odkljukaj »Deadlines«). Roki se pojavijo v Tasks z datumom in uro, odkljukaš jih sam; naslov, datum in ura se osvežujejo iz Moodla, odstranjeni roki izginejo (opravljeni ostanejo).
- **Datoteka .ics:** namesto povezave lahko v Settings naložiš datoteko .ics (do 2 MB). To je posnetek, ki se ne osvežuje; Moodlove datoteke se same prepoznajo kot roki. Uporabno, kadar strežnik povezavo zavrne (npr. HTTP 403).
- **Skrivanje dogodkov:** klik na uvožen dogodek → »Hide this one« ali »Hide all« (vsi z istim naslovom v tem koledarju). V Settings → Hidden events skriješ vse z določeno besedo v naslovu (npr. »2. skupina«) in skrite spet prikažeš. Skriti dogodki ne štejejo v briefing in opomnike.
- **Calendar:** pogledi Day, Week (na telefonu 3 dni) in Month; v mesecu tap na datum odpre ta dan. Z miško povleci čez mrežo in dodaš dogodek za ta čas; na telefonu tapni uro. Svoje dogodke premakneš z vlečenjem (tudi na drug dan) ali jim spodnji rob potegneš za daljši ali krajši čas. Pri vsakem dnevu piše število dogodkov in zasedene ure, med dogodki so označeni prosti termini, rdeča črta kaže trenutni čas. Naloge z datumom so v vrstici »all day«.
- **Tasks:** stolpci Today (danes in zamujeno), This week (do nedelje), Later in No date; opravljene so zložene spodaj.
- **Notes:** zapiski kot kartice.
- **Markets:** osebni seznam spremljanja (privzeto S&P 500, Nasdaq, Euro Stoxx 50, DAX, VWCE, EUR/USD, zlato, Brent, Bitcoin, Ethereum), trak s tečaji, toplotna karta, graf z obdobji 1D/5D/1M/1Y in kazalcem, iskanje simbolov in hitro dodajanje (BMW, Mercedes, Honda, Mazda …). Gumb »Why did it move?« iz zadnjih novic napiše kratko razlago (Groq). Podatki: javni Yahoo Finance (kot pri prijatelju), predpomnjeni 2–10 minut; niso naložbeni nasvet.
- **My financial plan (Markets):** tabela iz tvoje datoteke na OneDrive ali naložena .xlsx/.csv. Urejanje na strani (dodaj vrstico, spremeni ali počisti celice) se zapiše v datoteko; formul stran ne spreminja, Excel jih preračuna ob odprtju. Iskanje, razvrščanje, vsote zneskov (tudi samo za najdene vrstice) in graf stolpca.
- **Heatmap (Markets):** toplotna karta kot pri prijatelju: regije US, Europe, China (največja podjetja po sektorjih, velikost = tržna kapitalizacija) in ETF-ji (VWCE, IWDA, CSPX, QQQ, EXSA, SMH, XLE, XLF, MCHI) z deleži največjih naložb, sektorji ter Best/Worst. Podatki iz Yahoo Finance (tečaji, kapitalizacija in sestava ETF-jev); če Yahoo zavrne podroben dostop, so velikosti in deleži približni (konec 2025).
- **Vreme** za kraj, ki ga uporabnik nastavi v profilu: ARSO (trenutno stanje najbližjega kraja, 24 ur, 10 dni, uradna opozorila za regijo, radar padavin za zadnji 2 uri). Zunaj Slovenije ali ko ARSO ne odgovori, Open-Meteo.
- **Promet** (zavihek Outside): zapore, nesreče, zastoji in dela na izbranih cestah (npr. A2, H3) in v izbranem polmeru od doma, potovalni časi in kamere DARS in DRSI (do 12 izbranih, iskanje med vsemi s sliko). Vir: javni podatkovni kanal promet.si (`/dc/agg.dogodki.v2`, `agg.potovalnicasi.v2`, `agg.kamere.v2`). Če promet.si ni dosegljiv, kartica to pove, ostalo deluje.
- **Hribi** (zavihek Hills): osvojeni vrhovi (kolikokrat in kdaj, tudi samo z letom), seznam želja, poti z dolžino, višino, časom, zahtevnostjo in vrsto (označena, neoznačena, ferata, cesta, turni smuk, zimski vzpon), vreme na višini vrha z najboljšim dnevom in najpoznejšim začetkom, napoved hribi.net v ločenem okviru (njihova koda za druge strani, naloži jo brskalnik), kamere ARSO in cestne kamere DARS/DRSI v bližini, sneg, zaprte poti, načrt ture z izbiro izhodišča in vrste poti, povezavo do parkirišča na Google Maps, koledarjem in seznamom za pakiranje (po pravilih, z gumbom še z AI), oprema in zemljevid. Pot vneseš s povezavo, prilepljenim besedilom ali datoteko GPX; hribi.net in Facebook strežnikom branja ne dovolita, zato besedilo prilepiš. Viri: ARSO (napoved za gore, sneg, kamere, opozorila), Open-Meteo, PZS (stanje-poti.pzs.si). Seznama vrhov in parkirišč (`src/lib/peaks.json` in `starts.json`, naredita ju `scripts/peaks.py` in `scripts/starts.py`): © OpenStreetMap contributors, licenca ODbL.
- **AI briefing:** kratek povzetek dneva iz koledarja, nalog, vremena, opozoril ARSO in prometa na tvojih cestah, napiše ga AI prek Groq. Napiše se enkrat na dan in shrani; gumb »Refresh« ga napiše znova (največ vsakih 5 minut). Brez ključa Groq se uporabi preprost povzetek po pravilih.
- **Obvestila na telefon:** jutranji briefing kot obvestilo ob izbrani uri in opomniki pred dogodki (5 do 60 minut prej). Vsak jih vklopi v Settings, na vsaki napravi posebej.

## Vnos z AI (ukazna vrstica)

Napiši po svoje, v angleščini ali slovenščini, tudi več stvari naenkrat, npr. `tomorrow 3pm coffee with Maja in Kranj, buy milk by Friday` ali `v četrtek ob pol 9 predavanje, oddaj seminarsko do petka`. AI (Groq) iz tega naredi dogodke, naloge in zapiske ter jih pokaže na kartici **Add these?**, kjer odkljukaš, kar ne drži, in potrdiš. Nič se ne shrani brez potrditve.

`n: ideja` (ali `z: ideja`) shrani zapisek takoj, brez AI. Brez ključa Groq ali če AI ne odgovori, se uporabi preprost razčlenjevalnik:

| Vpišeš | Zgodi se |
| --- | --- |
| `jutri 10:00 kolokvij PIS` / `tomorrow at 10:00 exam` | dogodek jutri 10:00–11:00 |
| `pet 18:00-19:30 trening` / `friday 18:00 to 19:30 gym` | dogodek v petek 18:00–19:30 |
| `20.12. rojstni dan` | naloga na datum |
| `kupi mleko` | naloga brez datuma |
| `n: ideja za darilo` | zapisek |

## Objava na Vercelu

1. **Baza:** v projektu na Vercelu odpri **Storage → Create Database → Neon (Postgres)**, brezplačni paket, regija Frankfurt. Vercel sam doda spremenljivko `DATABASE_URL`. Tabele se ustvarijo same ob prvem zagonu.
2. **Spremenljivke** (Settings → Environment Variables):

   | Spremenljivka | Opis |
   | --- | --- |
   | `DATABASE_URL` | Doda jo Vercel pri koraku 1. |
   | `SIGNUP_CODE` | Priporočeno. Koda, ki jo mora vpisati, kdor si ustvari račun. Brez nje si lahko račun ustvari kdorkoli s povezavo. Kodo daš prijateljem, ki jim dovoliš dostop. |
   | `GROQ_API_KEY` | Ključ za AI briefing: console.groq.com → API Keys (brezplačni paket). |
   | `GROQ_MODEL` | Neobvezno. Privzeto `openai/gpt-oss-120b`. |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Ključa za obvestila. Ustvariš ju enkrat na svojem računalniku z `npx web-push generate-vapid-keys`. Zasebnega ne deli z nikomer. |
   | `VAPID_SUBJECT` | Neobvezno, `mailto:` naslov za kontakt ponudnikov obvestil. |
   | `MS_CLIENT_ID`, `MS_CLIENT_SECRET` | Neobvezno, za povezavo z OneDrive (glej spodaj). Skrivnosti ne deli z nikomer. |
   | `MS_TENANT` | Neobvezno. Privzeto `common`. Če si aplikacijo registriral samo za osebne račune, nastavi `consumers`. |
   | `CRON_SECRET` | Poljubno dolgo naključno besedilo. Vercel ga sam pošlje svojemu dnevnemu časovniku. |
   | `DISCOGS_TOKEN` | Neobvezno. Osebni žeton z discogs.com/settings/developers: omogoči iskanje plošč po imenu. Cene vinilov delujejo tudi brez njega (prilepiš povezavo do plošče). |

   Zavihek Music bere poslušanje z ListenBrainz (brezplačno, brez ključa): vsak uporabnik v zavihku vpiše svoje ListenBrainz uporabniško ime. Last.fm za branje podatkov od 1. 12. 2026 zahteva plačljiv Pro, zato ga stran ne uporablja.

   Stare spremenljivke `APP_PASSWORD` in `CAL_*` niso več v uporabi; koledarje vsak poveže sam v Settings. Lahko jih izbrišeš.
3. **Redeploy**, nato odpri stran, ustvari račun in poveži koledarje.
4. Na iPhonu odpri stran v Safariju → Deli → **Dodaj na začetni zaslon**.

### Časovnik za obvestila

`vercel.json` nastavi dnevni klic `/api/cron` ob 5:00 UTC. Na brezplačnem paketu Vercel dovoli le en klic na dan, z odstopanjem do ene ure, zato jutranji briefing pride med 6. in 9. uro po slovenskem času, opomnikov pred dogodki pa sam ne more pošiljati.

Za točno uro briefinga in opomnike nastavi brezplačen zunanji časovnik (npr. cron-job.org): vsakih 5 minut naj kliče `https://<tvoja-stran>/api/cron` z glavo `Authorization: Bearer <CRON_SECRET>`. Vsako obvestilo se pošlje samo enkrat. Ko časovnik teče, dnevni Vercelov cron ne pošlje briefinga prezgodaj, ampak ga vsak dobi ob uri, ki jo je izbral v Settings.

### Povezava z OneDrive (finančni načrt)

Stran tvojo datoteko bere in vanjo zapiše spremembe, ki jih narediš na strani (dovoljenje `Files.ReadWrite`). Zapiše samo spremenjene celice: oblika, formule in drugi listi ostanejo. Microsoft zahteva, da stran registriraš kot aplikacijo:

1. Odpri [entra.microsoft.com](https://entra.microsoft.com) in se prijavi z Microsoftovim računom, na katerem je tvoj OneDrive. Če piše, da nimaš imenika (directory), najprej ustvari brezplačen račun Azure (azure.microsoft.com/free); Microsoft pri tem običajno zahteva kartico za preverjanje.
2. **Applications → App registrations → New registration.** Ime: `Personal OS`. Supported account types: **Accounts in any organizational directory and personal Microsoft accounts**. Redirect URI: **Web**, `https://<tvoja-stran>/api/onedrive/callback` (npr. `https://osebni-os.vercel.app/api/onedrive/callback`). Za predogledne povezave Vercela dodaj še njihove naslove.
3. Na strani aplikacije kopiraj **Application (client) ID** v `MS_CLIENT_ID`.
4. **Certificates & secrets → New client secret** (npr. 24 mesecev). Kopiraj **Value** (ne Secret ID) v `MS_CLIENT_SECRET`. Ko skrivnost poteče, ustvari novo in jo zamenjaj; nato OneDrive na strani poveži znova.
5. **API permissions → Add a permission → Microsoft Graph → Delegated:** `Files.ReadWrite` in `offline_access`.
6. Redeploy. Na zavihku Markets tapni **Connect OneDrive**, se prijavi in izberi datoteko.

Microsoftov Excelov vmesnik (workbook API) z osebnimi OneDrive računi ne deluje, zato stran prenese celo datoteko in prebere zadnje shranjene vrednosti celic. Če datoteko zamenjaš z novo (drugo ime), jo na strani izberi znova z »Change file«.

### Obvestila na iPhonu

Delujejo le, če je stran dodana na začetni zaslon (Safari → Deli → Dodaj na začetni zaslon) in odprta od tam. Potem v Settings tapni »Turn on notifications on this device« in dovoli obvestila.

### Kje dobiš povezave koledarjev

- **Google:** calendar.google.com → nastavitve (zobnik) → levo izberi koledar → »Integriraj koledar« → **Tajni naslov v formatu iCal**. Naslov je kot geslo: nikomur ga ne pošiljaj.
- **Apple (iCloud):** na iPhonu Koledar → Koledarji → (i) ob koledarju → vklopi **Javni koledar** → »Deli povezavo«. Na Macu: desni klik na koledar → Skupna raba → Javni koledar.
- **Šola:** povezava `.ics` s spletne strani urnika.

## Varnost

- Gesla so shranjena kot scrypt zgoščene vrednosti, seje kot naključni žetoni (v bazi le njihova SHA-256 vrednost), piškotek je HttpOnly.
- Po 5 napačnih prijavah za isto ime je prijava za minuto zaklenjena.
- Strežnik bere samo javne `https://` koledarje: notranji in zasebni naslovi so zavrnjeni, največ 3 preusmeritve, 10 s in 5 MB.
- Vsaka poizvedba v bazo je omejena na prijavljenega uporabnika.

## Lokalni razvoj

```bash
npm install
# lokalni Postgres, npr. postgres://user:pass@localhost:5432/oos
DATABASE_URL="postgres://..." npm run dev
npm test   # ukazna vrstica, uvoz .ics, časovni pasovi, zaščita povezav
```

Za preizkus s koledarjem na lastnem računalniku nastavi `ALLOW_PRIVATE_CALENDARS=1` (deluje samo v razvoju, nikoli v produkciji).
