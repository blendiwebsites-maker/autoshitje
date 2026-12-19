import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {DatabaseSync} from 'node:sqlite';
const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8');
const src=read('../src/index.js'),html=read('../public/index.html');
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
const db=new DatabaseSync(':memory:');
db.exec(read('../schema-real.sql'));db.exec(read('../schema-superadmin-phase1.sql'));db.exec(read('../schema-superadmin-phase2.sql'));
db.exec("ALTER TABLE as_cars ADD COLUMN category TEXT; ALTER TABLE as_cars ADD COLUMN customs TEXT; ALTER TABLE as_cars ADD COLUMN pinned INTEGER DEFAULT 0; INSERT INTO as_users(id,name,email,password_hash,salt,role) VALUES('owner','Private','owner@example.test','x','x','privat')");
const ids=Array.from({length:50},(_,i)=>'11111111-1111-4111-8111-'+String(i).padStart(12,'0'));
for(const [i,id] of ids.entries()){
 db.prepare("INSERT INTO as_cars(id,user_id,brand,model,year,km,price,city,phone,description,photo_key) VALUES(?,'owner','Volkswagen','Golf',2020,50000,?,'Gjilan','040',?,'legacy')").run(id,10000+i,'Long car detail '.repeat(150));
 for(let k=0;k<8;k++)db.prepare('INSERT INTO as_car_photos(id,car_id,photo_key,position) VALUES(?,?,?,?)').run(id+'p'+k,id,id+'photo'+k,k);
}
db.prepare("INSERT INTO as_admin_promotions(type,target_id,position,starts_at,ends_at,enabled) VALUES('car',?,1,'2020-01-01','2099-01-01',1)").run(ids[0]);
let queries=[];
class Stmt{constructor(q,a=[]){this.q=q;this.a=a}bind(...a){return new Stmt(this.q,a)}first(){queries.push(this.q);return db.prepare(this.q).get(...this.a)??null}all(){queries.push(this.q);return {results:db.prepare(this.q).all(...this.a)}}run(){queries.push(this.q);return {meta:{changes:db.prepare(this.q).run(...this.a).changes}}}}
const env={DB:{prepare:q=>new Stmt(q)}};
const get=async path=>{const res=await worker.fetch(new Request('https://autoshitje.com'+path),env);const data=await res.json();assert.equal(res.status,200,JSON.stringify(data));assert.equal(res.headers.get('cache-control'),'no-store');return data};
const full=await get('/api/cars?limit=50&promotions=1&sort=price_asc');
queries=[];
const compact=await get('/api/cars?limit=50&compact=1&promotions=1&sort=price_asc');
assert.equal(queries.length,4,'warm search uses count, page, promotions, shared path mapping');
assert.ok(!queries.some(q=>q.startsWith('CREATE TABLE')));assert.ok(!queries.some(q=>q.startsWith('SELECT car_id,photo_key FROM as_car_photos')));
assert.equal(compact.total,50);assert.equal(compact.cars.length,50);assert.equal(compact.promotions.length,1);
for(let i=0;i<50;i++){assert.equal(compact.cars[i].id,full.cars[i].id);assert.equal(compact.cars[i].public_path,full.cars[i].public_path);assert.deepEqual(compact.cars[i].photos,[full.cars[i].photos[0]]);assert.equal(compact.cars[i].description,undefined);assert.equal(compact.cars[i].phone,undefined)}
assert.deepEqual(compact.promotions[0].photos,[full.promotions[0].photos[0]]);
queries=[];const home=await get('/api/cars?limit=12&compact=1');assert.equal(home.cars.length,12);assert.equal(home.total,50);assert.equal(queries.length,3);
assert.ok(JSON.stringify(home).length<JSON.stringify(compact).length/3);
assert.ok(html.includes("api('/api/cars?limit=12&compact=1')"));
assert.ok(html.includes('const AS_PAGE_SIZE=50'));
assert.ok(html.includes("if(first)asFetchSearch(seq,key,asSearchPage)"));
assert.ok(html.includes("window.asRefreshAccountDashboard=schedule"));
const source=html.split('\n').find(l=>l.startsWith('async function asFetchSearch('));
let pending=[],draw=0;const context={asSearchSequence:1,asSearchController:null,asSearchReady:false,asSearchError:false,carsLoadingMore:false,AS_PAGE_SIZE:50,URLSearchParams,AbortController,renderLoadMore(){},asDrawSearch(){draw++},location:{pathname:'/'},api(path,{signal}){return new Promise((resolve,reject)=>{pending.push({resolve,signal});signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true})})}};
vm.createContext(context);vm.runInContext(source,context);
const old=context.asFetchSearch(1,'q=Golf');context.asSearchSequence=2;const current=context.asFetchSearch(2,'q=Audi');assert.equal(pending[0].signal.aborted,true);
pending[1].resolve({cars:[{id:'new'}],total:1,promotions:[],hasMore:false});await Promise.all([old,current]);assert.equal(context.asSearchRows[0].id,'new');assert.equal(context.asSearchError,false);assert.equal(draw,1);
console.log('PASS slim primary-photo queries, 4 warm D1 operations, 12-card home payload, original 50-item pagination, matching sponsor photos, and stale search cancellation');
