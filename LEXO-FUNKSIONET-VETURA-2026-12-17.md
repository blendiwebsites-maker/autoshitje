# AutoShitje — SEO + admin + llogaria + funksionet për vetura
Baza: AutoShitje-SEO-ADMIN-LLOGARIA-2026-12-17.zip. Referenca: blendi e fundit GjejaPun.zip.

## Çfarë është shtuar
- Admin: import nga 1–2 screenshot-e me OCR në browser (Tesseract.js 6.0.1, sqi/eng nga CDN); ose tekst i ngjitur. Plotëson draftin e markës/modelit/vitit/km/çmimit/qytetit/telefonit/karburantit/transmisionit/doganës kur parseri i njeh. Kontrolli manual, emaili i pronarit dhe fotot për publikim plotësohen veçmas. Nuk përdor AI API me pagesë.
- CSV: maksimumi 50 rreshta, parapamje, zgjedhje e rreshtave dhe konfirmim para publikimit. Pronari duhet të ketë llogari ekzistuese. Dublikatat kontrollohen nga API sipas pronarit, markës, modelit, vitit, km dhe çmimit. Nuk ka import masiv fotografish. Nuk ka rollback të gjithë CSV-së; secili rresht ka rezultat individual.
- Raportime: vizitorët mund të raportojnë veturat aktive; admini sheh, mbyll dhe rihap raportet. Nuk ka fshirje automatike. Kufizim 5 raportime/orë sipas IP (mekanizmi ekzistues i rate limit).
- Fotografitë: admini/pronari mund të renditin, zgjedhin kryesoren dhe heqin nga shpallja. Objektet R2 dhe referencat e rikuperimit ruhen; nuk ka UI për rikthimin. Fotot e reja ngarkohen me funksionin ekzistues, jo përmes CSV. Heqja nuk fshin objektin R2, prandaj përdorimi i hapësirës nuk ulet.
- Email: verifikim opsional për llogaritë ekzistuese dhe të reja me kod 6-shifror (10 minuta). Nuk bllokon hyrjen apo publikimin. Kërkon RESEND_API_KEY dhe MAIL_FROM, njësoj si rikuperimi. Konfigurimi dhe dërgimi real nuk janë kryer.
- Promovime: regjistër manual i porosive të veturave/autosalloneve, shuma EUR, statuset dhe statistika. Nuk vendos çmime, nuk faturon, nuk kryen pagesë/rimbursim real dhe nuk aktivizon VIP automatikisht. Funksionet VIP ekzistuese ruhen.
- Manifest i veçantë për adminin (emër/ikonë AutoShitje); shtimi në ekranin kryesor varet nga shfletuesi. Nuk ka offline/service worker të ri.

## Publikimi
Asnjë deploy nuk është kryer. Ruaj backup të kodit dhe D1. Mbaj binding DB dhe PHOTOS identike. Tabelat e reja krijohen me CREATE TABLE IF NOT EXISTS kur përdoren; nuk kërkohet DROP ose migrim destruktiv. Mos ekzekuto skemat e vjetra ALTER TABLE përsëri mbi databazën live. Nëse konfigurimi ekzistues i adminit nuk është aplikuar, kontrollo udhëzimet e bazës së mëparshme përpara deploy. Mos vendos sekrete në GitHub.

## Testet dhe kufizimet
- node --experimental-sqlite test-admin-account.mjs: testet lokale të API, autorizimit, raportimeve, fotografive, porosive manuale, verifikimit me email të simuluar, rikuperimit, statistikave dhe sitemap-it kaluan.
- node --experimental-sqlite test-seo.mjs: kaloi.
- Sintaksa JS e worker-it, skripteve të reja dhe skripteve inline u kontrollua.
- Parseri dhe CSV u testuan me shembull BMW 320, me ndarës mijëshe dhe përshkrim me presje.
- Testi i shfletuesit u bllokua nga ambienti (ERR_BLOCKED_BY_ADMINISTRATOR). OCR nga imazh real, instalimi PWA, pamja në telefon, dërgimi real i emailit dhe deploy nuk janë verifikuar. OCR varet nga CDN dhe mund të dështojë për imazhe të paqarta apo kufizime të browser-it; alternativa është ngjitja e tekstit. Përpara publikimit live provo të gjitha me llogari testuese, kontrollo sitemap.xml dhe Search Console. Google vendos indeksimin.
