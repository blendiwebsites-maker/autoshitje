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

## SHOWROOM FIX — ndryshimet e këtij versioni
- Profili publik `/autosallon/{id}`, i lidhur me pronësinë e llogarisë. Veturat aktive shfaqen automatikisht, me kartela, foto, çmim, vit, kilometra, filtra markë/model, renditje dhe faqe nga 40 (deri 1000 vetura të lexuara për showroom). Shpalljet e personave të tjerë nuk shfaqen nga përputhja e emrit.
- Vetëm llogaria autosallon mund të krijojë showroom publik nga formulari, një për pronar; logo nga profili, kopertinë nga fotografia kryesore, kontaktet dhe lidhja nga vetura.
- Testet lokale të API/SEO kaluan, përfshirë inventarin, filtrimin, dublikatën, përjashtimin e shitësit tjetër dhe lidhjen e showroom-it në sitemap. Testi vizual, R2 real dhe deploy nuk janë kryer. Follow, link personal me slug të zgjedhur, fiksimi i veturave dhe lidhja e inventarit të importuar nga admini me pronarin ende kërkojnë përshtatje. Nuk pretendohet barazi e plotë me ZIP-in origjinal.

## Rikthimi i logjikës origjinale të AutoShitje
Referenca është ZIP-i origjinal `autoshitje-autoshitje-origjinal-sakte 3(1).zip`, jo vetëm GjejPun. Përveç showroom-it me inventar sipas pronësisë, ky version shton:
- Ndjekjen e autosalloneve në llogari, numër publik ndjekësish dhe feed të 60 veturave më të reja nga autosallonet e ndjekura; jo identitetet private të ndjekësve.
- Favoritet e veturave në llogari, të sinkronizuara nga faqja kryesore dhe faqja e veturës. Vizitorët pa llogari vazhdojnë me ruajtjen lokale; të ruajturat e mysafirit nuk importohen automatikisht.
- Fiksimin e maksimumi tri veturave aktive nga pronari autosallon, me renditje përpara të tjerave në showroom. Jo promovim me pagesë.
- Statusin e shitur dhe rikthimin në shitje nga pronari; vetura e shitur nuk shfaqet publikisht, fotografitë mbeten, promovimi ndalet dhe fiksimi hiqet. Nuk është rikthim i pagesës së promovimit.
- Link personal i showroom-it, orari, WhatsApp, Instagram, Facebook. Linku personal ridrejton te URL kanonike me ID; URL-të e mëparshme mbeten alias. Kontroll i pronësisë dhe i konfliktit të slug-ut.
- Kontroll i dublikatës në llogarinë e shitësit sipas markës, titullit/modelit, vitit, km dhe çmimit kur specifikimet janë plotësuar.
Pesë tabelat shtesë asgp_* krijohen me CREATE TABLE IF NOT EXISTS; nuk fshijnë tabela origjinale. Nuk është kryer migrimi i historikut të vjetër, sipas kërkesës për fillim nga zero. Testet e API-së me SQLite lokale kanë kaluar për këto funksione dhe regresionin e adminit/SEO. Nuk është verifikuar ndërfaqja në Safari, ngarkimi real R2, pagesa ose dërgimi i emailit. Ende nuk është paritet i plotë me origjinalin: mungon renditja manuale e autosalloneve nga admini si në ZIP-in e vjetër, kontrolli i plotë i VIP/banerëve të vjetër, rrjedha e kërkesës për fshirje llogarie dhe përputhja 1:1 e të gjitha fushave e filtrave. Mos e quaj version përfundimtar pa auditim praktik. Asnjë deploy i këtij korrigjimi nuk është kryer.

## LOGJIKA ORIGJINALE — V2 (17.12.2026)
- Admini: menyja «Showroom · VIP · banerë» për renditjen manuale të deri 200 autosalloneve, VIP me afat dhe pozicion, banerë HTTPS dhe kërkesa për fshirje llogarie. VIP përdor tabelat ekzistuese të promovimeve, jo pagesë të re; renditja VIP ka përparësi në renditjen standarde. Banerët shfaqen në ballinë, me referrer-policy no-referrer; imazhet nga hostet HTTPS të jashtme mund të marrin IP-në e vizitorit. Nuk është shtuar rrjet reklamash apo tracker.
- Admini mund t'ia lidhë një veturë të importuar pa pronar një showroom-i aktiv; kontrolli bëhet me ID të llogarisë. Nuk transferohet automatikisht vetura që ka pronar. Nuk është shtuar reassign i pronësisë.
- Kërkesa për fshirje me konfirmim fjalëkalimi, regjistrohet dhe shqyrtohet nga admini. Statusi «e shqyrtuar» nuk fshin llogarinë; opsioni i mëparshëm për fshirje nga vetë pronari ruhet.
- Filtrat në server: modeli me kërkim në titull, viti nga/deri, km nga/deri, çmimi dhe renditja sipas çmimit, vitit, km ose më të rejave. Marka mbetet e veçantë; modeli nuk është kolonë e veçantë si në strukturën e vjetër. Kartelat shfaqin specifikime në vend të afatit zyrtar të punës. Ruhet paginimi 40/faqe.
- Pronësia e shitësit ruhet gjatë editimit; nuk lejohet ndryshimi i tipit të shitësit përmes formularit. 4 tabela shtesë asgp_* krijohen sipas nevojës, pa DROP mbi databazën e vjetër. Skema e vjetër e transferimit mbetet vetëm referencë; mos e ekzekuto për fillimin nga zero.
- Testet: node --check për të gjithë JS dhe test-local.mjs me SQLite PASS, përfshirë renditjen, VIP, lidhjen e inventarit, filtrat, banerët, kërkesat dhe kontrollin e lejeve. Shfletuesi lokal u bllokua me ERR_BLOCKED_BY_ADMINISTRATOR, ndaj nuk është konfirmuar pamja në telefon. Nuk është bërë deploy, as test me D1/R2 real, email, OCR të imazheve ose pagesa. Nuk pretendohet paritet 1:1 me të gjitha veçoritë e dy platformave. SEO_LIVE=1 ruhet nga versioni paraprak; aktivizimi real varet nga deploy dhe hosti.

## V3 — plotësimi i logjikës origjinale
- Modeli ruhet veçmas në JSON e specifikimeve, nga publikimi dhe editimi (admin/pronar); titujt e vjetër pa model përdoren si fallback në filtër. Nuk kërkon kolonë apo migrim të ri.
- Faqet `/vetura/marka/{slug}` për markat e katalogut, me HTML dhe lidhje drejt shpalljeve aktive; sitemap përfshin vetëm markat me inventar. Markat e zbrazëta marrin noindex dhe slug-u i panjohur 404. Marka shfaq maksimumi 40 veturat e fundit me link për kërkim të plotë në ballinë.
- Deri 6 vetura të ngjashme sipas markës, WhatsApp me tekst/link të paraplotësuar, ruajtje e filtrave dhe faqes së fundit në sessionStorage (rikthim nga detaji), formular me 4 hapa dhe përmbledhje para publikimit për shitjen. Formularët e tjerë mbeten të pandryshuar. U pastruan disa terma pune nga editimi i adminit dhe u përditësua cache i aplikacionit.
- Testet lokale V3 mbulojnë modelin, filtrimin, SEO të markave, 404/noindex, veturat e ngjashme dhe WhatsApp. Sintaksa JS e kontrolluar. Nuk është kryer test vizual: Chromium nuk përfundoi testin bazë në këtë ambient. Wizard-i, ruajtja e kërkimit dhe pamja mobile duhen provuar në browser. Nuk është bërë test me Cloudflare/D1/R2 real, email, OCR nga foto reale ose pagesa. Nuk garantohet barazi e plotë me të dy ZIP-at dhe nuk është kryer publikim. Sipas vendimit të pronarit, nisja nga zero nuk kërkon migrimin e të dhënave provuese të vjetra; lëri tabelat ekzistuese të paprekura.
