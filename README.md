# Osebni OS

Osebna nadzorna plošča: uvoz koledarjev (Google, Apple, šolski .ics), pregled »Danes«, vreme, naloge, zapiski in ukazna vrstica. Next.js na Vercelu, deluje kot aplikacija na domačem zaslonu telefona (PWA).

## Ukazna vrstica

| Vpišeš | Zgodi se |
| --- | --- |
| `jutri 10:00 kolokvij PIS` | naloga jutri ob 10:00 |
| `pet 18:00 trening` | naloga v petek ob 18:00 (pon, tor, sre, čet, pet, sob, ned) |
| `20.12. rojstni dan` | naloga na datum |
| `danes ob 15.30 frizer` | naloga danes ob 15:30 |
| `kupi mleko` | naloga brez datuma |
| `z: ideja za darilo` | zapisek |

Naloge in zapiski so v tej različici shranjeni v brskalniku (vsaka naprava ima svoje). Skupna baza pride v naslednjem koraku.

## Nastavitve (spremenljivke okolja na Vercelu)

| Spremenljivka | Primer | Opis |
| --- | --- | --- |
| `APP_PASSWORD` | dolgo geslo | Obvezno na Vercelu: brez njega je stran s tvojim koledarjem javna. |
| `CAL_GOOGLE` | `https://calendar.google.com/calendar/ical/.../basic.ics` | Tajni iCal naslov Google Koledarja |
| `CAL_APPLE` | `webcal://p123-caldav.icloud.com/published/2/...` | Javna povezava Apple koledarja (`webcal://` je v redu) |
| `CAL_FOV` | povezava `.ics` s strani šole | Šolski urnik |
| `WEATHER_PLACE`, `WEATHER_LAT`, `WEATHER_LON` | `Kranj`, `46.239`, `14.355` | Kraj za vreme (privzeto Ljubljana) |

Vsaka spremenljivka, ki se začne s `CAL_`, je en koledar; ime za `CAL_` se pokaže kot oznaka. Koledarji se osvežujejo na 10 minut.

### Kje dobiš povezave koledarjev

- **Google:** calendar.google.com → nastavitve (zobnik) → levo izberi koledar → »Integriraj koledar« → **Tajni naslov v formatu iCal**. Naslov je kot geslo: nikomur ga ne pošiljaj in ga ne objavi v kodi.
- **Apple (iCloud):** v aplikaciji Koledar na iPhonu tapni »Koledarji« → (i) ob koledarju → vklopi **Javni koledar** → »Deli povezavo«. Na Macu: desni klik na koledar → Skupna raba → Javni koledar. Kdor ima povezavo, lahko vidi koledar, zato jo hrani skrivaj.
- **Šola:** povezava `.ics` s spletne strani, kot jo že dobiš.

## Objava na Vercelu

1. vercel.com → prijava z GitHubom → **Add New → Project** → izberi repozitorij `osebni-os` → Import.
2. Pred »Deploy« odpri **Environment Variables** in dodaj spremenljivke iz tabele zgoraj (vsaj `APP_PASSWORD` in koledarje).
3. Deploy. Ob spremembi spremenljivk na Vercelu naredi **Redeploy**.
4. Na iPhonu odpri stran v Safariju → Deli → **Dodaj na začetni zaslon**.

## Lokalni razvoj

```bash
npm install
CAL_FOV="https://..." npm run dev   # brez APP_PASSWORD ni prijave
npm test                            # testi ukazne vrstice in uvoza koledarja
```
