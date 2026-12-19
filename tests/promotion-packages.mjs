import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
const root=new URL('../',import.meta.url);
const source=fs.readFileSync(new URL('src/index.js',root),'utf8');
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const admin=fs.readFileSync(new URL('public/admin.html',root),'utf8');
const publicHtml=fs.readFileSync(new URL('public/index.html',root),'utf8');
const db=new DatabaseSync(':memory:');
for(const file of ['schema-real.sql','schema-superadmin-phase1.sql','schema-superadmin-phase2.sql'])db.exec(fs.readFileSync(new URL(file,root),'utf8'));
for(const [id,isAdmin] of [['admin',1],['buyer',0]]){
 db.prepare('INSERT INTO as_users(id,name,email,password_hash,salt,is_admin) VALUES(?,?,?,?,?,?)').run(id,id,id+'@example.test','x','x',isAdmin);
 db.prepare('INSERT INTO as_sessions VALUES(?,?,?)').run(createHash('sha256').update(id).digest('hex'),id,Date.now()+100000);
}
class Stmt{constructor(q,a=[]){this.q=q;this.a=a}bind(...a){return new Stmt(this.q,a)}first(){return db.prepare(this.q).get(...this.a)??null}all(){return {results:db.prepare(this.q).all(...this.a)}}run(){return {meta:{changes:db.prepare(this.q).run(...this.a).changes}}}}
const env={DB:{prepare:q=>new Stmt(q),batch(stmts){db.exec('BEGIN');try{const result=stmts.map(s=>s.run());db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}}};
const endpoint='/api/admin/promotion-packages';
const req=(token,data,path=endpoint,origin='https://autoshitje.com')=>worker.fetch(new Request('https://autoshitje.com'+path,{method:data===undefined?'GET':'POST',headers:{origin,...(token?{cookie:'as_session='+token}:{}),...(data!==undefined?{'content-type':'application/json'}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})}),env);
assert.equal((await req(null)).status,403);
assert.equal((await req('buyer')).status,403);
assert.equal((await req('buyer',{})).status,403);
assert.equal((await req('admin',{},endpoint,'https://other.test')).status,403);
assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='as_promotion_catalog'").get(),undefined);
const res=await req('admin');
assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
const defaults=await res.json();
assert.deepEqual(defaults.packages.map(p=>[p.days,p.cars,p.dealer,p.price_cents]),[[7,1,false,300],[14,1,false,500],[30,1,false,900],[30,0,true,1500],[30,5,true,3000],[30,10,true,5000]]);
assert.equal(defaults.purchasing_enabled,false);assert.equal(defaults.payment_status,'disabled');assert.equal(defaults.revision,1);
const prices=Object.fromEntries(defaults.packages.map(p=>[p.id,p.price_cents+25]));
for(const bad of [{revision:1,prices,purchasing_enabled:true},{revision:1,prices:{...prices,car_7:-1}},{revision:1,prices:{...prices,car_7:3.2}},{revision:1,prices:{...prices,car_7:'300'}},{revision:1,prices:{...prices,other:5}},{revision:1,prices:{car_7:1}},{revision:0,prices}])assert.equal((await req('admin',bad)).status,400);
let saved=await req('admin',{revision:1,prices});assert.equal(saved.status,200);saved=await saved.json();assert.equal(saved.revision,2);assert.equal(saved.purchasing_enabled,false);
assert.deepEqual(saved.packages.map(p=>p.price_cents),Object.values(prices));
assert.deepEqual(await (await req('admin')).json(),saved);
assert.equal((await req('admin',{revision:1,prices})).status,409);
const audit=db.prepare("SELECT action,details FROM as_admin_audit").all();
assert.equal(audit.length,1);assert.equal(audit[0].action,'promotion_prices_update');assert.deepEqual(JSON.parse(audit[0].details),prices);
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM as_admin_promotions').get().n,0);
assert.equal((await req('buyer',undefined,'/api/promotion-packages')).status,404);
assert.equal((await req('buyer',{package:'car_7'},'/api/promotions/purchase')).status,404);
// Parse every admin script and ensure the price editor isn't on the public app.
for(const script of admin.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)){if(script[1].trim())new vm.Script(script[1]);}
assert.match(admin,/id="app" hidden/);assert.match(admin,/id="promotionCatalog"/);assert.match(admin,/id="promoCatalogSave" disabled/);assert.match(admin,/Pagesat të çaktivizuara/);
assert.doesNotMatch(publicHtml,/promotion-packages|promoCatalog|promotions\/purchase/);
console.log('PASS private package prices, admin authorization, origin protection, persistence, validation, concurrent edits, audit, disabled checkout, existing VIP unaffected and admin script syntax');
