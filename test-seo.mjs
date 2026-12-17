import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
// Import the actual Worker as an ES module without changing Wrangler config.
const worker=(await import('data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('./src/index.js',import.meta.url))).toString('base64'))).default;
const sql=new DatabaseSync(':memory:');
for(const file of ['schema-real.sql','schema-features.sql','schema-final-additions.sql'])sql.exec(readFileSync(new URL(file,import.meta.url),'utf8'));
sql.exec("INSERT INTO as_users(id,name,email,password_hash,salt,role) VALUES ('dealer-id','Auto & Test','hidden@example.com','x','x','autosallon'); INSERT INTO as_dealer_profiles(user_id,slug,city) VALUES ('dealer-id','auto-test','Gjilan');");
const add=sql.prepare("INSERT INTO as_cars(id,user_id,brand,model,year,km,price,city,phone,description,photo_key,status) VALUES (?,'dealer-id', 'BMW',?,2020,100000,12000,'Gjilan','044000000',?,'sample',?)");
const a='f6e8036b-f762-43d0-baf2-22c899beb012',b='9d66b078-ded5-48da-834e-9416c92716b1';
add.run(a,'320 & Test','<script>alert(1)</script> $&','active');add.run(b,'Sold','old','sold');
const DB={prepare(query){const stmt=sql.prepare(query);const wrap=(args=[])=>({bind(...vals){return wrap(vals)},async all(){return {success:true,results:stmt.all(...args)}},async first(){return stmt.get(...args)||null}});return wrap()}};
const asset=readFileSync(new URL('./public/index.html',import.meta.url),'utf8');
const env={DB,ASSETS:{fetch:async()=>new Response(asset,{headers:{'content-type':'text/html'}})}};
const get=(path,method='GET',e=env,host='https://autoshitje.com')=>worker.fetch(new Request(host+path,{method}),e);
let r=await get('/sitemap.xml');assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/application\/xml/);let xml=await r.text();assert.match(xml,new RegExp(a));assert.ok(!xml.includes(b));assert.match(xml,/\/autosallon\/auto-test/);assert.match(xml,/\/vetura\/marka\/bmw/);assert.equal((await get('/sitemap.xml','HEAD')).body,null);
r=await get('/vetura/'+a);assert.equal(r.status,200);let html=await r.text();assert.match(html,/rel="canonical" href="https:\/\/autoshitje.com\/vetura\//);assert.match(html,/320 &amp; Test/);assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);assert.ok(!html.includes('hidden@example.com'));assert.match(html,/"@type":"Car"/);assert.match(html,/<section id="vetura" class="view active">/);
assert.equal((await get('/vetura/'+b)).status,404);assert.equal((await get('/vetura/nonexistent')).status,404);assert.equal((await get('/vetura/marka/not-a-brand')).status,404);assert.equal((await get('/vetura/marka/audi')).headers.get('x-robots-tag'),'noindex, follow');
for(const p of ['/','/veturat','/autosallonet','/autosallon/auto-test','/vetura/marka/bmw']){r=await get(p);assert.equal(r.status,200,p);assert.match(await r.text(),/rel="canonical"/);}
r=await get('/autosallon/dealer-id');assert.equal(r.status,301);assert.equal(r.headers.get('location'),'https://autoshitje.com/autosallon/auto-test');r=await get('/vetura/'+a+'/?x=1');assert.equal(r.status,301);assert.equal(r.headers.get('location'),'https://autoshitje.com/vetura/'+a+'?x=1');
r=await get('/sitemap.xml','GET',env,'https://www.autoshitje.com');assert.equal(r.status,301);
assert.equal((await get('/sitemap.xml','GET',{...env,DB:null})).status,503);
const c='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';add.run(c,'New','new listing','active');xml=await (await get('/sitemap.xml')).text();assert.ok(xml.includes(c));sql.prepare("UPDATE as_cars SET status='deleted' WHERE id=?").run(c);assert.ok(!(await (await get('/sitemap.xml')).text()).includes(c));
sql.exec('BEGIN');for(let i=0;i<5000;i++)add.run('test-'+i,'Bulk','','active');sql.exec('COMMIT');xml=await (await get('/sitemap.xml')).text();assert.match(xml,/<sitemapindex/);assert.match(xml,/sitemap-2.xml/);assert.match(await (await get('/sitemap-2.xml')).text(),/<urlset/);assert.equal((await get('/sitemap-3.xml')).status,404);
console.log('PASS: XML, new/deleted listings, pagination, HEAD, canonicals, SSR, escaping, redirects, 404, 503.');
