# AutoShitje — rindërtim mbi GjejPun

**Baza e përdorur:** ZIP-i i dërguar `blendi e fundit GjejaPun(2).zip` (58 skedarë). Kjo nuk është shtesë mbi ndërfaqen e vjetër AutoShitje. Struktura e faqes, llogaria dhe paneli i administrimit janë marrë nga GjejPun; marka, teksti, katalogu, filtrat dhe importimi janë përshtatur për veturat. Logoja e AutoShitje vjen nga paketa origjinale AutoShitje, e vendosur mbi sfond të errët për kontrast. Ilustrimet janë zëvendësuar me veturë. Stilet bazë të GjejPun ruhen.

## Funksionet dhe kufijtë
- Tri kategori: Shes veturë, Kërkoj veturë, Autosallone. Asnjë kategori për autoservise ose shërbime. Katalog markash, modele të sugjeruara, vit, km, çmim, karburant, transmision, doganë, gjendje, lloj shitësi; filtrat dhe 40 shpallje për faqe.
- Paneli i GjejPun me të gjitha modulet burimore: dashboard, trafik, publikim/editim, import, bulk, dublikata, përdorues, regjistër autosallonesh, promovime, porosi, financa, historik, CRM, media, sistem/eksport. Disa funksione varen nga konfigurimi dhe nuk janë testuar plotësisht.
- Importi lokal OCR/tekst: parser i veturave. OCR i fotografive reale dhe importi masiv me AI nuk janë provuar; AI kërkon binding AI dhe kuotë. Nuk është aktivizuar AI me pagesë. Kontroll manual para publikimit.
- Llogaritë: regjistrim, kyçje, profil, shpalljet personale, menaxhim fotografish, raportim dhe ruajtje. Emaili kërkon konfigurim `RESEND_API_KEY` dhe `MAIL_FROM`. Për adminin duhen `ADMIN_TOKEN` (minimumi 24 karaktere), `ADMIN_USERNAME`, `ADMIN_PASSWORD` (minimumi 12, i ndryshëm nga tokeni). Sekretet nuk vendosen në GitHub. Nuk përfshihen kredenciale reale. Tokeni nevojitet edhe për kufizimin e kërkesave publike.
- Deri 10 fotografi, zgjedhja e fotos kryesore, ruajtje R2, zmadhim në galeri. Nuk fshihen objektet e vjetra R2 nga skripti i transferimit.
- SEO: sitemap dinamik, 301 nga URL-ja e vjetër `/vetura/{id}`, alias për autosallonin e migruar, canonical, 404, përmbajtje HTML në server dhe `Car/Offer`. Sitemap/indeksimi aktivizohen vetëm pasi `SEO_LIVE=1` të vendoset për prodhim. Aktualisht `SEO_LIVE=0` për të mos indeksuar një instalim të papërgatitur. Google vendos kur dhe nëse indekson. Nuk ka Google Indexing API për vetura.
- Promovimet: moduli i GjejPun është ruajtur, por çmimet fillestare janë 0 derisa pronari t'i konfigurojë dhe llogaria bankare është e çaktivizuar. Nuk bëhet pagesë reale. Nuk janë kopjuar llogari bankare, API keys ose konfigurime reale nga GjejPun. Dokumentet ligjore duhen verifikuar nga operatori para publikimit; nuk janë këshillë ligjore.

## Databaza — MOS publiko para transferimit
`wrangler.toml` mban emrin e Worker-it dhe binding-et e AutoShitje (`DB` dhe `PHOTOS`). Skema e GjejPun dhe AutoShitje nuk është e njëjtë. Moduli i ri përdor tabelat e izoluara `asgp_*`. Asnjë rresht nuk është fshirë ose transferuar në prodhim.

1. Kontrollo logjet e Cloudflare build-it të dështuar më parë. Kjo paketë përdor strukturë Workers me `src/index.js` dhe `public/`, jo formatin Pages `_worker.js`.
2. Ruaj kopje të kodit, D1 dhe konfigurimit ekzistues. Përdor një D1/R2 provuese për test. Mos krijo resurse me pagesë pa miratim.
3. Ekzekuto `schema-autoshitje.sql` mbi databazën provuese. Nëse teston kopjen e AutoShitje, verifiko skemat ekzistuese dhe vetëm pastaj provo `migrate-existing-preview.sql`. Skripti është i ndarë nga Worker-i; nuk ekzekutohet automatikisht. Ai kopjon përdoruesit, veturat, pronësinë, autosallonet, pezullimet, referencat e fotove të vjetra dhe disa promovime aktive në tabelat e reja. Hash-et v2 të fjalëkalimeve të vjetra mbështeten. Sesionet e vjetra nuk kopjohen: përdoruesit duhet të kyçen përsëri.
4. Kontrollo numrat, përputhjen e fushave, fotot dhe hyrjen e llogarive. Disa të dhëna të modelit origjinal (pëlqime, ndjekje, renditje të veçanta, histori, imazhe të jashtme dhe metrika) nuk migrohen në ndërfaqen e re. Tabelat burimore mbeten të paprekura, por duhet plan i veçantë për barazi të plotë. Kjo nuk është garanci e migrimit real të të gjitha të dhënave.
5. Konfiguro sekretet vetëm te Cloudflare. Verifiko kyçjen, publikimin, editimin, fotot, fshirjen/arkivimin, mobile dhe adminin. Kontrollo D1/R2, sitemap, 301 dhe 404. Bëj deploy provues para prodhimit.
6. Vetëm pas testimit praktik dhe kontrollit të transferimit, bëj publikimin në degën aktive të AutoShitje. Aktivizo `SEO_LIVE=1` dhe ridërgo sitemap në Google Search Console.

## Testet lokale
- Kontrolli i sintaksës për të gjitha skedarët JS: PASS.
- `node --experimental-sqlite test-local.mjs` (Node 22): PASS për regjistrim, kyçje, sesion admini, API dashboard/listë/health/settings/media/trafik/financa/reklama, publikim/editim, filtrat, sitemap, Car schema dhe 404 pas arkivimit.
- Parseri i tekstit: PASS me BMW 320d, vit, km, çmim, qytet, telefon dhe doganë.
- Transferim provues në SQLite: përdorues, veturë, autosallon, 10 referenca fotografish, alias; përsëritje pa dublikim; tabelat e vjetra të pandryshuara.
- Testimi vizual u bllokua (`ERR_BLOCKED_BY_ADMINISTRATOR`). Nuk është testuar në Cloudflare, D1/R2 real, me AI/email real ose me pagesa. Ky është version për testim, jo version LIVE i verifikuar.
