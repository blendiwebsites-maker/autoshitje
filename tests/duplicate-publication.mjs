import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import worker from '../src/index.js';
const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
for(const file of ['schema-real.sql','schema-admin.sql','schema-features.sql','schema-final-additions.sql','schema-follows.sql','schema-pinned.sql','schema-admin-order.sql','schema-superadmin-phase1.sql','schema-superadmin-phase2.sql'])db.exec(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'));
class Stmt{
 constructor(q,a=[]){this.q=q;this.a=a}
 bind(...a){assert.ok(a.length<=100);return new Stmt(this.q,a)}
 first(){return db.prepare(this.q).get(...this.a)??null}
 all(){return {results:db.prepare(this.q).all(...this.a)}}
 run(){return {meta:{changes:Number(db.prepare(this.q).run(...this.a).changes)}}}
}
const files=new Map();
const env={DB:{prepare:q=>new Stmt(q),batch:async xs=>{db.exec('BEGIN');try{const r=xs.map(x=>x.run());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}},PHOTOS:{put:async(k,b)=>files.set(k,b),delete:async k=>files.delete(k)}};
const uid=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
for(let i=1;i<=4;i++){db.prepare('INSERT INTO as_users(id,name,email,password_hash,salt,role,is_admin) VALUES(?,?,?,?,?,?,?)').run(uid(i),'User '+i,'u'+i+'@example.test','x','x',i===2?'autosallon':'privat',i===1?1:0);db.prepare('INSERT INTO as_sessions VALUES(?,?,?)').run(createHash('sha256').update('session'+i).digest('hex'),uid(i),Date.now()+1e6)}
const input={brand:'Volkswagen',model:'Golf 7',year:2016,km:125413,price:8900,city:'Gjilan',phone:'044 123 456',fuel:'Dizel',gear:'Manual',description:'Veturë e ruajtur',category:'Hatchback',customs:'Me doganë të paguar'};
const photo=n=>Buffer.from([255,216,255,...Array(128).fill(n)]);
function payload(changes={},pic=photo(1)){const f=new FormData();f.set('data',JSON.stringify({...input,...changes,permission:true,main_photo:0}));f.set('photos',new Blob([pic],{type:'image/jpeg'}),'car.jpg');return f}
async function post(path,user,body){const multi=body instanceof FormData;const r=await worker.fetch(new Request('https://autoshitje.com/api/'+path,{method:'POST',headers:{origin:'https://autoshitje.com',cookie:'as_session=session'+user,...(multi?{}:{'content-type':'application/json'})},body:multi?body:JSON.stringify(body)}),env);return {status:r.status,...await r.json()}}
const preflight='admin/import-car/check-duplicate';
assert.equal((await post(preflight,3,{...input,permission:true})).status,403);
assert.equal((await post(preflight,1,{...input,permission:false})).status,400);
assert.equal((await post(preflight,1,{...input,permission:true,owner_id:uid(3)})).status,400);
assert.equal((await post(preflight,1,{...input,permission:true,owner_id:uid(2)})).status,200);
assert.equal(db.prepare('SELECT COUNT(*) n FROM as_cars').get().n,0);assert.equal(files.size,0);
let first=await post('admin/import-car',1,payload({owner_id:uid(2)}));assert.equal(first.status,201,JSON.stringify(first));assert.equal(files.size,1);
const checked=await post(preflight,1,{...input,permission:true,brand:'VW',model:'Golf-7',price:9200,phone:'+38344123456'});
assert.equal(checked.status,409);assert.equal(checked.code,'DUPLICATE_LISTING');
assert.equal(checked.duplicate.id,first.id);assert.equal(checked.duplicate.price,8900);assert.equal(checked.duplicate.km,125413);
assert.equal(checked.duplicate.public_path,first.public_path);assert.equal(checked.duplicate.phone,undefined);
assert.equal(checked.duplicate.status,'active');assert.equal(files.size,1);
assert.equal((await post(preflight,1,{...input,permission:true,model:'Golf 8'})).status,200);
for(const body of [
 payload({owner_id:uid(2),brand:'VW',model:' GOLF-7 ',price:9200},photo(2)),
 payload({brand:'vw',model:'golf7',price:9300,phone:'+383 (44) 123-456'},photo(2)),
 payload({phone:'049999999',price:9800}),
 payload({phone:'00383 44 123 456',owner_id:uid(1)},photo(9))
]){const d=await post('admin/import-car',1,body);assert.equal(d.status,409,JSON.stringify(d));assert.equal(d.code,'DUPLICATE_LISTING');assert.equal(d.duplicate.id,first.id);assert.equal(d.duplicate.public_path,first.public_path);assert.equal(files.size,1)}
// Public publishing is unchanged, including the old same-account check. The new cross-account rule is admin-only.
let regular=await post('cars/with-photos',3,payload({phone:'044123456'},photo(1)));assert.equal(regular.status,201,JSON.stringify(regular));
let legacy=await post('cars/with-photos',3,payload({phone:'044123456'},photo(1)));assert.equal(legacy.status,409);assert.notEqual(legacy.code,'DUPLICATE_LISTING');
assert.equal((await post('cars',4,{...input,brand:'vw',model:'golf7',price:9200,phone:'+38344123456'})).status,201);
// Different seller and phone, different images, same generic specifications: admin may publish.
let different=await post('admin/import-car',1,payload({owner_id:uid(1),phone:'049999999'},photo(3)));assert.equal(different.status,201,JSON.stringify(different));
assert.equal((await post('admin/import-car',1,payload({model:'Golf 8'},photo(1)))).status,201);
const desc='Full service history, new timing belt and a specific long description of this vehicle.';
assert.equal((await post('cars',4,{...input,model:'Passat',description:desc,phone:'045123456'})).status,201);
assert.equal((await post('admin/import-car',1,payload({model:'Passat',description:desc,phone:'046123456'},photo(7)))).status,409);
assert.equal((await post('cars',3,{...input,model:'Passat',description:desc,phone:'046123456'})).status,201);
// Two simultaneous admin submissions: only one successful new listing and photo.
const before=files.size;
const unique={model:'Tiguan',km:30101,phone:'047123456'};
const results=await Promise.all([post('admin/import-car',1,payload(unique,photo(5))),post('admin/import-car',1,payload(unique,photo(5)))]);
assert.deepEqual(results.map(x=>x.status).sort(),[201,409]);assert.equal(files.size,before+1);
const stored=db.prepare('SELECT photo_key FROM as_listing_photo_fingerprints').all();
assert.equal(stored.length,files.size-1);assert.ok(stored.every(x=>files.has(x.photo_key)));
db.prepare("UPDATE as_cars SET status='sold' WHERE id=?").run(first.id);
db.prepare("UPDATE as_cars SET status='deleted' WHERE id<>?").run(first.id);
const sold=await post('admin/import-car',1,payload({owner_id:uid(2)},photo(8)));
assert.equal(sold.status,409);assert.equal(sold.duplicate.id,first.id);assert.equal(sold.duplicate.status,'sold');assert.equal(sold.duplicate.public_path,null);
assert.equal(db.prepare("SELECT count(*) n FROM as_admin_audit WHERE action='car_import'").get().n,4);
const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');assert.ok(!html.includes('as-publish-error'));
console.log('PASS enhanced duplicate protection ONLY for admin import: normalized details, phone, changed price, fingerprints, description, atomic race protection, no orphan photos, unchanged regular publication');
