# AutoShitje — SEO + Admin + Llogaria (17.12.2026)

Baza: AutoShitje-SEO-FIX-2026-12-17.zip. Referenca e funksioneve: blendi e fundit GjejaPun.zip. Versioni nuk është publikuar. Përpara publikimit, ruaj snapshot të D1 dhe commit-in aktual të GitHub. Mos ekzekuto përsëri ALTER TABLE nga skedarët e vjetër.

## Funksione të përshtatura
- /admin: paneli ekzistues, me Trafiku, Publiko/Edito, Sistemi/Eksporti. Kërkimi i veturave dhe përdoruesve bëhet në server me faqe prej 50 rezultatesh. Ruhet kontrolli ekzistues i administratorit (as_users.is_admin). Nuk kopjohen llogaritë apo skemat e GjejPun.
- Publikim në emër të llogarisë ekzistuese me emailin e pronarit, kontroll i dublikatës në atë llogari; editim i të dhënave dhe shtim i fotove (deri në 10, 4 MB secila). Fshirja e veturës mbetet çaktivizim. Nuk zëvendësohen fotografitë ekzistuese. Promovimet dhe renditja e autosalloneve ruhen.
- Regjistrimi nga forma publike kërkon kyçje pas suksesit; hyrja dhe hash-et e llogarive të vjetra mbeten kompatibile. Mesazhe në formë, fjalëkalime të dobëta refuzohen për regjistrimet dhe ndryshimet e reja, kufizim tentativash, editim i emrit të profilit.
- Rikuperimi me email: link njëpërdorimësh 30 minuta, ruhet vetëm digest-i i tokenit, anulohen sesionet pas reset-it. Shërbimi mbetet joaktiv pa RESEND_API_KEY dhe MAIL_FROM. Vendos këto vetëm pas miratimit të pronarit dhe verifikimit të dërguesit autoshitje.com. Mos përdor kredenciale të GjejPun pa autorizim. Nuk është bërë dërgesë reale. Resend mund të ketë tarifa/kufizime.
- Trafiku: vizita dhe vlerësime të shfletuesve unikë sipas ditës/javës/muajit/vitit/gjithsej; shtete, qytete, shfletues aktivë brenda 5 minutash. Matja fillon kur publikohet versioni, jo historik i Cloudflare. Bazohet në sinjale nga shfletuesit dhe nuk është numër ekzakt i personave. Respekton DNT/GPC dhe filtron robotët e njohur. Kërkesat e matjes krijojnë operacione D1; monitoro kuotat. Tabelat shtesë krijohen me CREATE TABLE IF NOT EXISTS në përdorimin e parë; asnjë ALTER mbi tabelat ekzistuese.
- Hapje veturash / klikime telefon e WhatsApp: statistika për pronarin dhe adminin. Klikimet nuk provojnë kontakt të realizuar. Nuk ka matje historike.
- Eksport CSV i veturave dhe përdoruesve (pa hash, salt, token, foto, por përfshin emailin e përdoruesve). Ruaje privatisht. Nuk është backup i plotë D1/R2. Kontrolli i sistemit tregon lidhjet e D1/R2 dhe konfigurimin e emailit, jo test real të dërgimit apo të shkrimit në R2.
- SEO FIX ruhet: sitemap automatik, canonical, HTML server-side, statuset 404/503, 301.

## Ende nuk janë transferuar
OCR/import masiv dhe import nga screenshot i GjejPun janë ndërtuar për konkurse pune; duhen parser i veturave, kontroll i dublikatave ndërmjet shitësve dhe testim veçmas. Nuk janë transferuar pagesat/porositë bankare/financat, konfigurimi i çmimeve, raportimet e shpalljeve, verifikimi i emailit, importimi/migrimi masiv R2, instalimi PWA i adminit dhe menaxhimi i plotë i fotove ekzistuese. Nuk është kopjuar hyrja me kredenciale të veçanta të adminit nga GjejPun: ruhet modeli i autorizimit të AutoShitje. Disa veprime të vjetra (promovimet) ende përdorin listën e 200 rekordeve më të fundit. Paneli nuk është paritet i plotë me GjejPun.

## Teste
Node 22: node --experimental-sqlite test-seo.mjs dhe node --experimental-sqlite test-admin-account.mjs. SQLite lokal si imitues i D1; R2 dhe Resend të simuluara. Testet e API-së, sintaksa JS dhe regresioni SEO kaluan. Testimi vizual në shfletues u bllokua nga ambienti dhe nuk është konfirmuar. Nuk është testuar mbi databazën aktive, as nuk është konfirmuar gabimi real 403 nga Google Search Console.

## Publikimi i sigurt (vetëm pas miratimit)
1. Backup/snapshot D1, verifiko commit-in e tanishëm dhe lidhjet DB/PHOTOS. Mos fshi tabelat apo R2.
2. Publiko në ambient provues me D1/R2 provuese, jo prodhim. Kontrollo /admin, regjistrimin, kyçjen e vjetër, editimin, upload-in e fotove, trafikun dhe sitemap-in. Për emailin, verifiko dërguesin dhe planin para aktivizimit.
3. Vetëm pas testit vizual/funksional dhe miratimit të pronarit, ngarko ndryshimet në branch-in e prodhimit. Në GitHub mos zëvendëso të gjithë repo-n verbërisht: krahaso me commit-in aktual. Skedari wrangler.toml mbetet i pandryshuar.
4. Kontrollo URL Inspection dhe ridërgo sitemap-in në Search Console. Google vendos kur dhe nëse indekson; nuk premtohet indeksim automatik i garantuar.
