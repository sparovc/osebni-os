# Osebni OS

Osebna nadzorna plošča za več uporabnikov: vsak si ustvari račun, poveže svoje koledarje (Google, Apple, šolski .ics) in vnaša svoje dogodke, naloge in zapiske. Pregled »Danes« z vremenom in briefingom. Next.js na Vercelu, baza Postgres, deluje kot aplikacija na domačem zaslonu telefona (PWA).

## Kaj zna

- **Računi:** registracija z uporabniškim imenom in geslom, prijava na več napravah, odjava, sprememba gesla, izbris računa z vsemi podatki. Vsak vidi samo svoje podatke.
- **Koledarji:** v Nastavitvah poveži poljubno število koledarjev (do 10) prek povezave .ics ali webcal://. Povezava se preveri ob dodajanju, dogodki se osvežujejo na 10 minut. Povezava je shranjena samo na strežniku, brskalnik vidi le ime strežnika.
- **Lastni dogodki:** prek ukazne vrstice ali gumba »+ Dogodek«; klik na lasten dogodek ga odpre za urejanje ali brisanje.
- **Naloge in zapiski** v bazi, na vseh napravah. Naloge in zapiski iz prve različice (shranjeni v brskalniku) se ob prvi prijavi samodejno prenesejo v račun.
- **Vreme** za kraj, ki ga uporabnik nastavi v profilu (Open-Meteo).

## Ukazna vrstica

| Vpišeš | Zgodi se |
| --- | --- |
| `jutri 10:00 kolokvij PIS` | dogodek jutri 10:00–11:00 |
| `pet 18:00-19:30 trening` | dogodek v petek 18:00–19:30 (pon, tor, sre, čet, pet, sob, ned) |
| `danes ob 15.30 frizer` | dogodek danes ob 15:30 |
| `20.12. rojstni dan` | naloga na datum |
| `kupi mleko` | naloga brez datuma |
| `z: ideja za darilo` | zapisek |

## Objava na Vercelu

1. **Baza:** v projektu na Vercelu odpri **Storage → Create Database → Neon (Postgres)**, brezplačni paket, regija Frankfurt. Vercel sam doda spremenljivko `DATABASE_URL`. Tabele se ustvarijo same ob prvem zagonu.
2. **Spremenljivke** (Settings → Environment Variables):

   | Spremenljivka | Opis |
   | --- | --- |
   | `DATABASE_URL` | Doda jo Vercel pri koraku 1. |
   | `SIGNUP_CODE` | Priporočeno. Koda, ki jo mora vpisati, kdor si ustvari račun. Brez nje si lahko račun ustvari kdorkoli s povezavo. Kodo daš prijateljem, ki jim dovoliš dostop. |

   Stare spremenljivke `APP_PASSWORD` in `CAL_*` niso več v uporabi; koledarje vsak poveže sam v Nastavitvah. Lahko jih izbrišeš.
3. **Redeploy**, nato odpri stran, ustvari račun in poveži koledarje.
4. Na iPhonu odpri stran v Safariju → Deli → **Dodaj na začetni zaslon**.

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
