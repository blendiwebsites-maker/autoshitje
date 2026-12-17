# AutoShitje – Importi i veturave + 50 për faqe

Bazuar në degën testuese `autoshitje-audit-logjika-test-2026-12-17` (6733201). Ruhet ndërfaqja origjinale, sistemi i showroom-it dhe emaili Resend. Ky paketim nuk kërkon fshirjen ose migrimin e tabelave ekzistuese. Përdor D1 dhe R2 ekzistuese.

## Importimi nga admini
- Te **Importo veturë**, zgjidh 1–3 screenshot-e. Lexuesi Tesseract.js 6.0.1 me shqip dhe anglisht ngarkohet nga CDN në një iframe sandbox pa `allow-same-origin`.
- Kontrollo fushat e propozuara. Nuk bëhet publikim automatik. Nëse OCR nuk ngarkohet, mund të kopjosh tekstin ose të plotësosh manualisht.
- Ngarko 1–10 fotografi të veturës ose përdor prerjen manuale nga screenshot-i. Zgjidh fotografinë kryesore dhe llogarinë ose showroom-in. Konfirmo të drejtën e publikimit.
- Serveri verifikon autorizimin, të dhënat dhe formatet, ruan fotot në R2 dhe regjistron veturën dhe fotot në një batch D1. Kur ngarkimi dështon, objektet e ngarkuara pastrohen me best effort; nuk krijohet shpallja e paplotë.

## Ndryshimet tjera
- Katalogu, showroom-i dhe lista e adminit me 50 vetura për faqe dhe butona numerikë. Ballina mban seksionet e shkurtra të origjinalit.
- Kërkimi/filtrat publikë dhe të adminit në databazë, jo vetëm brenda faqes së shfaqur. VIP: kërko objektivin sipas veturës/shitësit; shfaqen emri dhe statusi i promovimit.
- Statistika të reja për llogaritë e verifikuara, në pritje, shpalljet e çaktivizuara dhe VIP aktive. Nuk përfshihen statistika të vizitorëve.
- Publikimi normal me foto përdor ngarkim të kompresuar dhe batch D1; pa foto kërkon konfirmim. Fushat e vjetra të paruajtura "Çmimi i vjetër" dhe "Shitësi" janë hequr; roli varet nga llogaria.
- Kufizim tentativash kyçjeje dhe kontroll i origin për kërkesat që modifikojnë të dhënat. Fiksimi hiqet kur vetura shitet.

## Testet lokale
`node test-import-50.mjs`, `node test-import-parser.mjs`, `node test-mail.mjs`, `node test-inventory.mjs`. Testi i R2 simulon ruajtjen dhe dështimin; nuk është test i R2 real. Kontrolli i sintaksës JS kaloi. Testi vizual në Chromium u bllokua nga politika e ambientit; OCR me screenshot real, Safari/iPhone dhe Cloudflare production nuk janë verifikuar. Nuk është audit i plotë sigurie.

Mos e publikoni pa kontrolluar versionin dhe testuar screenshot-in real. Mbani Resend secrets ekzistuese në Cloudflare. Asnjë shpenzim i ri nuk është aktivizuar.
