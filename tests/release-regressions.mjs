// Run with Node.js 22.13+ (built-in SQLite): node tests/release-regressions.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
const readPublic=name=>fs.readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
const workerSource=fs.readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(workerSource).toString('base64'));
const html=readPublic('index.html');
// Validate every inline script and separate scripts.
for(const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);
for(const name of ['admin-car-import.js','admin-reports.js','listing-tools.js'])new vm.Script(readPublic(name));
console.log('PASS JS syntax (worker + public/admin)');
const sql=new DatabaseSync(':memory:');
sql.exec(`
CREATE TABLE as_users(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,is_admin INTEGER);
CREATE TABLE as_sessions(token_hash TEXT,user_id TEXT,expires_at INTEGER);
CREATE TABLE as_admin_suspensions(user_id TEXT);
CREATE TABLE as_cars(id TEXT PRIMARY KEY,user_id TEXT,brand TEXT,model TEXT,year INTEGER,price INTEGER,city TEXT,photo_key TEXT,status TEXT);
CREATE TABLE as_car_photos(car_id TEXT,photo_key TEXT,position INTEGER,created_at TEXT);
`);
class Stmt{
 constructor(q,args=[]){this.q=q;this.args=args;}
 bind(...args){return new Stmt(this.q,args)}
 first(){return sql.prepare(this.q).get(...this.args)??null}
 all(){return {results:sql.prepare(this.q).all(...this.args)}}
 run(){return {meta:{changes:sql.prepare(this.q).run(...this.args).changes}}}
}
const db={prepare:q=>new Stmt(q),batch:async xs=>{sql.exec('BEGIN');try{const r=xs.map(x=>x.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
const env={DB:db,ASSETS:{fetch:async()=>new Response(html,{headers:{'content-type':'text/html'}})}};
for(const [id,admin] of [['owner',0],['reporter',0],['admin',1],['other',0]]){sql.prepare('INSERT INTO as_users VALUES(?,?,?,?,?)').run(id,id,id+'@example.test','privat',admin);sql.prepare('INSERT INTO as_sessions VALUES(?,?,?)').run(createHash('sha256').update(id).digest('hex'),id,Date.now()+100000);}
const car='12345678-1234-1234-1234-123456789001',second='12345678-1234-1234-1234-123456789002';
const insert=sql.prepare('INSERT INTO as_cars VALUES(?,?,?,?,?,?,?,?,?)');
insert.run(car,'owner','Volkswagen','Golf 2013',2013,9700,'Gjilan','photo1','active');
insert.run(second,'owner','BMW','320d',2019,27999,'Prizren','photo2','active');
const fetchReq=async(path,token,data,origin='https://autoshitje.com')=>worker.fetch(new Request('https://autoshitje.com'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(token?{cookie:'as_session='+token}:{}),...(data!==undefined?{'content-type':'application/json'}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})}),env);
for(const [key,want] of [[car,'Volkswagen Golf 2013 — AutoShitje'],[second,'BMW 320d 2019 — AutoShitje']]){
 const old=await fetchReq('/vetura/'+key);assert.equal(old.status,301);const path=new URL(old.headers.get('location')).pathname;assert.match(path,/^\/vetura\/[a-z0-9-]+-\d{4,}$/);const r=await fetchReq(path);assert.equal(r.status,200);let body=await r.text();assert.ok(body.includes('<title>'+want+'</title>'));assert.ok(body.includes('property="og:title" content="'+want+'"'));assert.ok(body.includes('rel="canonical" href="https://autoshitje.com'+path+'"'));
}
assert.equal((await fetchReq('/vetura/00000000-0000-0000-0000-000000000000')).status,404);
console.log('PASS duplicated year, normal year, OG/canonical, 404');
const clientSeo=vm.runInNewContext(html.split('\n').find(l=>l.startsWith('function asListingSeoTitle('))+'\nasListingSeoTitle');
assert.equal(clientSeo({brand:'Volkswagen',model:'Golf 2013',year:2013}),'Volkswagen Golf 2013 — AutoShitje');
assert.equal(clientSeo({brand:'BMW',model:'320d',year:2019}),'BMW 320d 2019 — AutoShitje');
assert.ok(html.includes('document.title=asListingSeoTitle(c);'));
console.log('PASS browser-side listing title');
const valid={carId:car,reason:'incorrect',details:'Test vetëm lokal'};
assert.equal((await fetchReq('/api/reports',null,valid)).status,401);
assert.equal((await fetchReq('/api/reports','reporter',valid,'https://example.test')).status,403);
assert.equal((await fetchReq('/api/reports','owner',valid)).status,400);
assert.equal((await fetchReq('/api/reports','reporter',{...valid,reason:'bad'})).status,400);
assert.equal((await fetchReq('/api/reports','reporter',{...valid,reason:'other',details:''})).status,400);
assert.equal((await fetchReq('/api/reports','reporter',valid)).status,201);
let r=await fetchReq('/api/reports','reporter',valid);assert.equal(r.status,200);assert.ok((await r.json()).already);
assert.equal((await fetchReq('/api/admin/reports','reporter')).status,403);
r=await fetchReq('/api/admin/reports','admin');assert.equal(r.status,200);let list=await r.json();assert.equal(list.total,1);assert.equal(list.reports[0].reason,'incorrect');assert.equal(list.reports[0].reporter_id,undefined);
const rid=list.reports[0].id;assert.equal((await fetchReq('/api/admin/reports/'+rid,'admin',{status:'resolved'})).status,200);
assert.equal((await fetchReq('/api/admin/reports/'+rid,'admin',{status:'dismissed'})).status,404);
assert.equal((await (await fetchReq('/api/admin/reports?status=resolved','admin')).json()).total,1);
assert.equal(sql.prepare('SELECT status FROM as_cars WHERE id=?').get(car).status,'active');
for(let i=0;i<11;i++){const c='12345678-1234-1234-1234-'+String(i+100).padStart(12,'0');insert.run(c,'owner','Audi','A4',2020,10000,'Gjilan','p','active');const r=await fetchReq('/api/reports','other',{...valid,carId:c});assert.equal(r.status,i<10?201:429);}
console.log('PASS reports: auth, same origin, ownership, reasons, duplicate, admin, privacy, review, no takedown, limit');
const ocrSrc=readPublic('admin-car-import.js');
const parse=ocrSrc.slice(ocrSrc.indexOf('const brandNames='),ocrSrc.indexOf('window.asParseCarText'));
const fields={city:{options:['','Gjilan','Prishtinë','Ferizaj'].map(value=>({value}))},category:{options:['','SUV','Sedan'].map(value=>({value}))}};
const parseCar=vm.runInNewContext(parse+'\nparseCarText',{fields});
const a=parseCar('Marka: Volkswagen\nModeli: Golf 7\nViti: 2016\nKilometrat: 195.344\nÇmimi: 10.500 €\nKomuna: Gjilan\nNdërruesi: Automatik\nKarburanti: Dizel\nKontakt: 044 123 456\nDritat automatike');
for(const [k,val] of Object.entries({brand:'Volkswagen',model:'Golf 7',year:'2016',km:'195344',price:'10500',city:'Gjilan',phone:'044 123 456',gear:'Automatik',fuel:'Dizel'}))assert.equal(a[k],val,k);
const b=parseCar('BMW 320d 2019\n105 488 km\n27.999 EUR\nNë Prishtinë\nManual\nDritat automatike\nTel: +383 49 111 222');assert.equal(b.gear,'Manual');assert.equal(b.phone,'+383 49 111 222');assert.equal(b.price,'27999');assert.equal(b.km,'105488');
const c=parseCar('Audi A4 2018\nDritat automatike\nTransmetuesi: Manual');assert.equal(c.gear,'Manual');
const d=parseCar('Audi A4 2018\nManual\nAutomatik');assert.equal(d.gear,undefined);
console.log('PASS OCR textual parser: labeled values, phone, thousands groups, transmission conflict');
// Test exact VIP renderer with a tiny DOM stand-in for load and error events.
const vipLine=html.split('\n').find(line=>line.includes('const picture=(url,label,type)=>'));
const make=(tag,cls,text)=>({tag,cls,text,children:[],events:{},append(...kids){for(const k of kids){k.parent=this;this.children.push(k)}},remove(){this.parent.children=this.parent.children.filter(x=>x!==this)},addEventListener(name,callback){this.events[name]=callback}});
const picture=vm.runInNewContext(vipLine+'\npicture',{make,URL,location:{origin:'https://autoshitje.com'}});
let good=picture('/api/photos/test','Car','car');assert.equal(good.children.length,2);good.children[1].events.load();assert.equal(good.children.length,1);assert.equal(good.children[0].tag,'img');
let bad=picture('/api/photos/test','Car','car');bad.children[1].events.error();assert.equal(bad.children.length,1);assert.equal(bad.children[0].cls,'as-sponsored-fallback');
assert.equal(picture(null,'Car','car').children.length,1);
console.log('PASS VIP image load/error/no URL');
