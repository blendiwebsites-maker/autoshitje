import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {DatabaseSync} from 'node:sqlite';
const source=fs.readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const sql=new DatabaseSync(':memory:');
sql.exec(fs.readFileSync(new URL('../schema-real.sql',import.meta.url),'utf8'));
sql.exec("ALTER TABLE as_cars ADD COLUMN category TEXT; ALTER TABLE as_cars ADD COLUMN customs TEXT; ALTER TABLE as_cars ADD COLUMN pinned INTEGER DEFAULT 0; CREATE TABLE as_admin_suspensions(user_id TEXT PRIMARY KEY); CREATE TABLE as_dealer_profiles(user_id TEXT PRIMARY KEY,slug TEXT,city TEXT);");
sql.prepare("INSERT INTO as_users(id,name,email,password_hash,salt,role) VALUES('owner','Owner','owner@example.test','x','x','privat')").run();
const insert=sql.prepare("INSERT INTO as_cars(id,user_id,brand,model,year,km,price,city,phone,status) VALUES(?,'owner',?,?,2018,100000,12000,'Gjilan','040','active')");
const uuid=i=>'e1fd1e32-2f97-4bc0-bd9f-'+String(i).padStart(12,'0');
for(let i=1;i<=3;i++)insert.run(uuid(i),i===3?'Škoda':'Volkswagen',i===3?'Octavia 2018':'Golf 7');
class Statement{
 constructor(q,a=[]){this.q=q;this.a=a}
 bind(...a){assert.ok(a.length<=100);return new Statement(this.q,a)}
 first(){queries++;return sql.prepare(this.q).get(...this.a)??null}
 all(){queries++;return {results:sql.prepare(this.q).all(...this.a)}}
 run(){queries++;return {meta:{changes:sql.prepare(this.q).run(...this.a).changes}}}
}
let queries=0;
const env={DB:{prepare:q=>new Statement(q)},ASSETS:{fetch:async()=>new Response(html,{headers:{'content-type':'text/html'}})}};
const req=async path=>{queries=0;const result=await worker.fetch(new Request('https://autoshitje.com'+path),env);assert.ok(queries<=50,'D1 queries '+queries+' on '+path);return result};
let r=await req('/sitemap.xml');assert.equal(r.status,200);
const urls=[...(await r.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map(x=>new URL(x[1]).pathname);
const cars=urls.filter(x=>/^\/vetura\/(?!marka\/)/.test(x));assert.equal(cars.length,3);assert.equal(new Set(cars).size,3);
assert.ok(cars[0].startsWith('/vetura/volkswagen-golf-7-2018-'));assert.ok(cars[1].startsWith('/vetura/volkswagen-golf-7-2018-'));
assert.match(cars[2],/^\/vetura\/skoda-octavia-2018-\d+$/);
for(let i=0;i<cars.length;i++){
 const old=await req('/vetura/'+uuid(i+1));assert.equal(old.status,301);assert.equal(old.headers.get('location'),'https://autoshitje.com'+cars[i]);
 const page=await req(cars[i]);assert.equal(page.status,200);const initial=await page.text();assert.ok(initial.includes('rel="canonical" href="https://autoshitje.com'+cars[i]+'"'));assert.ok(initial.includes('id="vetura" class="view active"'));assert.ok(!initial.includes('id="ballina" class="view active"'));assert.ok(initial.includes('Duke ngarkuar veturën…'));
 for(const key of [uuid(i+1),cars[i].split('/').pop()]){
  const response=await req('/api/cars/'+key);assert.equal(response.status,200);
  const car=(await response.json()).car;assert.equal(car.id,uuid(i+1));assert.equal(car.public_path,cars[i]);
 }
}
const home=await (await req('/')).text();assert.ok(home.includes('id="ballina" class="view active"'));assert.ok(home.includes('id="vetura" class="view"'));
const all=await (await req('/api/cars?limit=50')).json();assert.equal(all.cars.length,3);for(const car of all.cars)assert.ok(cars.includes(car.public_path));
sql.prepare("UPDATE as_cars SET model='Golf 7 Facelift' WHERE id=?").run(uuid(1));
assert.equal((await req('/vetura/'+uuid(1))).headers.get('location'),'https://autoshitje.com'+cars[0]);
assert.ok((await (await req(cars[0])).text()).includes('Golf 7 Facelift'));
assert.equal((await req('/vetura/does-not-exist-999999999')).status,404);
assert.equal((await req('/api/cars/does-not-exist-999999999')).status,404);
let wrong=await req('/vetura/not-the-original-'+cars[0].split('-').at(-1));assert.equal(wrong.status,301);assert.equal(wrong.headers.get('location'),'https://autoshitje.com'+cars[0]);
sql.prepare("UPDATE as_cars SET status='sold' WHERE id=?").run(uuid(2));assert.equal((await req(cars[1])).status,404);
assert.ok(!(await (await req('/sitemap.xml')).text()).includes(cars[1]));
sql.prepare("UPDATE as_cars SET status='active' WHERE id=?").run(uuid(2));assert.equal((await req(cars[1])).status,200);
const pathHelper=vm.runInNewContext(html.split('\n').find(l=>l.startsWith('function asCarPath('))+'\nasCarPath');
const routeHelper=vm.runInNewContext(html.split('\n').find(l=>l.startsWith('function asCarRouteKey('))+'\nasCarRouteKey');
assert.equal(pathHelper({id:uuid(1),public_path:cars[0]}),cars[0]);assert.equal(routeHelper(cars[0]),cars[0].split('/').at(-1));assert.equal(routeHelper('/vetura/marka/volkswagen'),'');assert.equal(pathHelper({id:uuid(1),public_path:'https://evil.example'}),'/vetura/'+uuid(1));
assert.ok(html.includes('href="${esc(asCarPath(c))}"'));assert.ok(html.includes('data-copy-car="${esc(asCarPath(c))}"'));assert.ok(html.includes("await openCar(asCarRouteKey(path),true)"));
for(let i=4;i<=405;i++)insert.run(uuid(i),'Audi','A4');
const index=await (await req('/sitemap.xml')).text();assert.ok(index.includes('<sitemapindex'));assert.ok(index.includes('/sitemap-cars-2.xml'));
for(const [part,count] of [[1,400],[2,5]]){
 const response=await req('/sitemap-cars-'+part+'.xml');assert.equal(response.status,200);
 const pathList=[...(await response.text()).matchAll(/<loc>(.*?)<\/loc>/g)];assert.equal(pathList.length,count);assert.equal(new Set(pathList.map(x=>x[1])).size,count);
}
assert.equal(sql.prepare('SELECT COUNT(*) n FROM as_car_public_urls').get().n,405);
console.log('PASS unique stable slug, identical titles, accents, year dedupe, old URLs 301, API detail/list, canonical, status, pagination and D1 query/parameter limits, browser links');
