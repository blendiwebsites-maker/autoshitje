import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {DatabaseSync} from 'node:sqlite';
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const src=read('../src/index.js'),html=read('../public/index.html');
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
const db=new DatabaseSync(':memory:');
db.exec(`CREATE TABLE as_users(id TEXT PRIMARY KEY,name TEXT,role TEXT,is_admin INTEGER);
CREATE TABLE as_admin_suspensions(user_id TEXT PRIMARY KEY);
CREATE TABLE as_cars(id TEXT PRIMARY KEY,user_id TEXT,brand TEXT,model TEXT,year INTEGER,km INTEGER,price INTEGER,city TEXT,fuel TEXT,gear TEXT,category TEXT,customs TEXT,description TEXT,phone TEXT,photo_key TEXT,created_at TEXT,status TEXT,pinned INTEGER);
CREATE TABLE as_car_photos(car_id TEXT,photo_key TEXT,position INTEGER,created_at TEXT);
CREATE TABLE as_dealer_profiles(user_id TEXT PRIMARY KEY,city TEXT,cover_url TEXT,slug TEXT);`);
db.exec(read('../schema-superadmin-phase2.sql'));
for(const u of [['private','Private','privat',0],['dealer','Dealer','autosallon',0],['suspended','Suspended','autosallon',0],['admin','Admin','autosallon',1]])db.prepare('INSERT INTO as_users VALUES(?,?,?,?)').run(...u);
db.exec("INSERT INTO as_admin_suspensions VALUES('suspended'); INSERT INTO as_dealer_profiles VALUES('dealer','Gjilan','https://example.test/cover.jpg','dealer-slug')");
const ids=Array.from({length:8},(_,i)=>'12345678-0000-0000-0000-'+String(i+1).padStart(12,'0'));
const data=[['private','Volkswagen','Golf',8000,'Gjilan','active'],['dealer','Volkswagen','Golf',9000,'Gjilan','active'],['dealer','Audi','A4',12000,'Prishtinë','active'],['dealer','Volkswagen','Golf',7000,'Gjilan','sold'],['suspended','Volkswagen','Golf',7500,'Gjilan','active'],['private','Volkswagen','Golf',6500,'Gjilan','active'],['private','Volkswagen','Golf',6000,'Gjilan','active'],['private','Volkswagen','Golf',5000,'Gjilan','active']];
for(let i=0;i<data.length;i++){const [owner,brand,model,price,city,status]=data[i];db.prepare('INSERT INTO as_cars VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(ids[i],owner,brand,model,2018,100000,price,city,'Dizel','Manual','Sedan','Me doganë të paguar','','','photo-'+i,`2026-01-0${i+1}`,status,0)}
function promo(type,target,position,starts="2020-01-01",ends="2099-01-01",enabled=1){db.prepare('INSERT INTO as_admin_promotions(type,target_id,position,starts_at,ends_at,enabled) VALUES(?,?,?,?,?,?)').run(type,target,position,starts,ends,enabled)}
promo('car',ids[0],3);promo('car',ids[1],1);promo('car',ids[2],2);promo('car',ids[3],1);promo('car',ids[4],1);promo('car',ids[5],1,'2020-01-01','2021-01-01');promo('car',ids[6],1,'2020-01-01','2099-01-01',0);promo('car',ids[7],1,'2098-01-01');promo('dealer','dealer',1);promo('dealer','suspended',1);promo('dealer','admin',1);
db.exec("INSERT INTO as_admin_banners(id,title,image_url,link_url) VALUES('b1','Banner','https://example.test/image.jpg','https://example.test')");
class Stmt{constructor(q,a=[]){this.q=q;this.a=a}bind(...a){return new Stmt(this.q,a)}first(){return db.prepare(this.q).get(...this.a)??null}all(){return {results:db.prepare(this.q).all(...this.a)}}run(){return {meta:{changes:Number(db.prepare(this.q).run(...this.a).changes)}}}}
const env={DB:{prepare:q=>new Stmt(q)}};
async function request(path){const r=await worker.fetch(new Request('https://autoshitje.com'+path),env);const j=await r.json();assert.equal(r.status,200,JSON.stringify(j));return j}
const home=await request('/api/home/promotions');assert.deepEqual(home.promotions.filter(p=>p.type==='car').map(p=>p.target_id),[ids[1],ids[2],ids[0]]);assert.deepEqual(home.promotions.filter(p=>p.type==='dealer').map(p=>p.target_id),['dealer']);assert.equal(home.promotions.find(p=>p.type==='dealer').slug,'dealer-slug');assert.equal(home.banners.length,1);
const base=await request('/api/cars?limit=2&sort=price_asc');const sponsored=await request('/api/cars?limit=2&sort=price_asc&promotions=1');assert.deepEqual(base.cars,sponsored.cars);assert.equal(base.total,sponsored.total);assert.equal(base.nextOffset,sponsored.nextOffset);assert.deepEqual(sponsored.promotions.map(p=>p.target_id),[ids[1],ids[2],ids[0]]);assert.ok(sponsored.promotions.every(p=>p.id===p.target_id));
const filtered=await request('/api/cars?promotions=1&seller=privat&city=Gjilan&q=Golf&fuel=Dizel&gear=Manual&maxPrice=8500&category=Sedan&customs=Me%20dogan%C3%AB%20t%C3%AB%20paguar');assert.deepEqual(filtered.promotions.map(p=>p.id),[ids[0]]);assert.equal((await request('/api/cars?promotions=1&q=Mercedes')).promotions.length,0);assert.equal((await request('/api/cars?promotions=1&offset=2&limit=2')).promotions.length,0);assert.equal((await request('/api/cars?promotions=1&ids='+ids[0])).promotions.length,0);
console.log('PASS ranked active car/dealer promotions, exact search filters, exclusions, organic pagination unchanged');
// Test the actual UI search drawing function: highlighted results are shown once; stale/filter/page transitions clear placements.
const line=html.split('\n').find(s=>s.startsWith('function asDrawSearch()'));const fields={'#all-cars':{innerHTML:''},'#result-count':{textContent:''},'#as-retry-cars':{}};let seen=[];const context={$:s=>fields[s],window:{asRenderSearchPromos:rows=>{seen=rows;return new Set(rows.map(x=>x.id))}},asSearchReady:true,asSearchError:false,asSearchPage:1,asSearchPromotions:[{id:'p'}],asSearchRows:[{id:'p'},{id:'o'}],card:c=>c.id,bindCards(){},renderLoadMore(){}};vm.createContext(context);vm.runInContext(line,context);context.asDrawSearch();assert.equal(fields['#all-cars'].innerHTML,'o');assert.equal(seen.length,1);context.asSearchRows=[{id:'p'}];context.asDrawSearch();assert.equal(fields['#all-cars'].innerHTML,'');context.asSearchPage=2;context.asDrawSearch();assert.equal(fields['#all-cars'].innerHTML,'p');assert.equal(seen.length,0);context.asSearchPage=1;context.asSearchReady=false;context.asDrawSearch();assert.equal(seen.length,0);assert.ok(fields['#all-cars'].innerHTML.includes('Duke kërkuar'));
for(const id of ['as-home-car-promos','as-home-dealer-promos','as-home-banner-promos','as-search-promos'])assert.ok(html.includes('id="'+id+'" class="as-sponsored-slot" hidden'));
assert.ok(html.indexOf('id="home-find"')<html.indexOf('id="as-home-car-promos"'));assert.ok(html.indexOf('id="as-sort"')<html.indexOf('id="as-search-promos"'));assert.ok(html.indexOf('id="as-search-promos"')<html.indexOf('id="all-cars"'));assert.ok(!html.includes('home.prepend(wrap)'));assert.ok(html.includes('grid-auto-columns:calc((100% - 8px)/2)'));
console.log('PASS placement order, mobile widths, no repeat card on first page, loading and pagination clearing');
