import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import worker from '../src/index.js';

const db = new DatabaseSync(':memory:');
db.exec(`
CREATE TABLE as_users(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,is_admin INTEGER);
CREATE TABLE as_sessions(token_hash TEXT PRIMARY KEY,user_id TEXT,expires_at INTEGER);
CREATE TABLE as_admin_suspensions(user_id TEXT PRIMARY KEY);
CREATE TABLE as_cars(id TEXT PRIMARY KEY,user_id TEXT,brand TEXT,model TEXT,year INTEGER,km INTEGER,price REAL,city TEXT,fuel TEXT,gear TEXT,phone TEXT,description TEXT,category TEXT,customs TEXT,photo_key TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,status TEXT DEFAULT 'active',pinned INTEGER DEFAULT 0);
CREATE TABLE as_car_photos(id TEXT PRIMARY KEY,car_id TEXT,photo_key TEXT,position INTEGER,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE as_admin_audit(id INTEGER PRIMARY KEY,actor_id TEXT,action TEXT,target_type TEXT,target_id TEXT,details TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE as_admin_promotions(type TEXT,target_id TEXT,position INTEGER,starts_at TEXT,ends_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,enabled INTEGER);
`);
const owner = '00000000-0000-4000-8000-000000000002', admin = '00000000-0000-4000-8000-000000000003', legacy = '00000000-0000-4000-8000-000000000001';
for (const [id, token, isAdmin] of [[owner,'owner',0],[admin,'admin',1]]) {
  db.prepare('INSERT INTO as_users VALUES(?,?,?,?,?)').run(id,token,token+'@example.invalid','privat',isAdmin);
  db.prepare('INSERT INTO as_sessions VALUES(?,?,?)').run(createHash('sha256').update(token).digest('hex'),id,Date.now()+1e7);
}
db.prepare("INSERT INTO as_cars(id,user_id,brand,model,year,km,price,city,fuel,gear,phone,description,category,customs) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(legacy,owner,'Opel','Astra',2018,55000,9000,'Gjilan','Dizel','Automatik','044123456','','','');
const D1 = {
  prepare(sql) {
    let args = [];
    return {
      bind(...a){args=a;return this},
      async first(){return db.prepare(sql).get(...args) ?? null},
      async all(){return {results:db.prepare(sql).all(...args)}},
      async run(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}
    };
  },
  async batch(statements){
    db.exec('BEGIN');
    try{const result=[];for(const s of statements) result.push(await s.run());db.exec('COMMIT');return result}
    catch(e){db.exec('ROLLBACK');throw e}
  }
};
const html = readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const r2 = new Map();
const env = {DB:D1,ASSETS:{fetch:async()=>new Response(html)},PHOTOS:{put:async(k,v)=>r2.set(k,v),delete:async k=>r2.delete(k)}};
async function call(path, {method='GET',token,data,expected=200}={}) {
  const headers={origin:'https://autoshitje.com'};
  if(token)headers.cookie='as_session='+token;
  let body;
  if(data instanceof FormData)body=data;
  else if(data!==undefined){headers['content-type']='application/json';body=JSON.stringify(data)}
  const res=await worker.fetch(new Request('https://autoshitje.com'+path,{method,headers,body}),env);
  const raw=await res.text();
  assert.equal(res.status,expected,raw.slice(0,300));
  return res.headers.get('content-type')?.includes('json')?JSON.parse(raw):raw;
}
const old=await call('/api/cars?compact=1');
assert.equal(old.cars[0].title,'');
assert.equal(old.cars[0].brand,'Opel');
const legacyPath=old.cars[0].public_path;
const formData={brand:'Volkswagen',model:'Golf 7',year:2018,km:10000,price:12000,city:'Gjilan',phone:'044123456',fuel:'Dizel',gear:'Automatik',description:'',category:'',customs:'',title:' Volkswagen Golf 7 2.0 TDI R-Line '};
const created=await call('/api/cars',{method:'POST',token:'owner',data:formData,expected:201});
const carId=created.id, path=created.public_path, title=formData.title.trim();
assert.equal((await call('/api/cars/'+carId)).car.title,title);
assert.equal((await call('/api/cars?compact=1&q=R-Line')).cars[0].id,carId);
assert.equal((await call('/api/cars?compact=1&brand=Volkswagen')).cars.length,1);
assert.ok((await call(path)).includes('<title>'+title+' 2018 — AutoShitje</title>'));
await call('/api/cars/'+carId+'/edit',{method:'POST',data:{title:'Forbidden'},expected:401});
await call('/api/cars/'+carId+'/edit',{method:'POST',token:'owner',data:{title:'Golf 7 <R-Line>'}});
const edited=(await call('/api/cars/'+carId)).car;
assert.equal(edited.title,'Golf 7 <R-Line>');
assert.equal(edited.public_path,path);
assert.ok((await call(path)).includes('Golf 7 &lt;R-Line&gt;'));
const editor=await call('/api/admin/cars/'+carId+'/edit',{token:'admin'});
assert.equal(editor.car.title,edited.title);
await call('/api/admin/cars/'+carId+'/edit',{method:'POST',token:'admin',data:{revision:editor.revision,changes:{title:'Golf 7 Highline'}}});
assert.equal((await call('/api/admin/cars?q=Highline',{token:'admin'})).cars[0].id,carId);
db.prepare("INSERT INTO as_admin_promotions(type,target_id,position,starts_at,ends_at,enabled) VALUES('car',?,1,datetime('now','-1 day'),datetime('now','+1 day'),1)").run(carId);
assert.equal((await call('/api/cars?compact=1&promotions=1')).promotions[0].title,'Golf 7 Highline');
await call('/api/cars/'+carId+'/edit',{method:'POST',token:'owner',data:{title:''}});
assert.equal((await call('/api/cars/'+carId)).car.title,'');
assert.equal((await call('/api/cars/'+legacy)).car.public_path,legacyPath);

function photoForm(data, byte=0) {
  const fd=new FormData();
  fd.set('data',JSON.stringify({...data,main_photo:0}));
  const image=new Uint8Array(128).fill(byte);image.set([255,216,255]);
  fd.append('photos',new Blob([image],{type:'image/jpeg'}),'test.jpg');
  return fd;
}
const photo=await call('/api/cars/with-photos',{method:'POST',token:'owner',data:photoForm({...formData,km:20000,title:'Golf 7 me foto'}),expected:201});
assert.equal((await call('/api/cars/'+photo.id)).car.title,'Golf 7 me foto');
assert.equal(r2.size,1);
const imported=await call('/api/admin/import-car',{method:'POST',token:'admin',data:photoForm({...formData,brand:'Audi',model:'A6',km:30000,price:23000,title:'Audi A6 S-Line',permission:true},1),expected:201});
assert.equal((await call('/api/cars/'+imported.id)).car.title,'Audi A6 S-Line');
const dup=await call('/api/admin/import-car',{method:'POST',token:'admin',data:photoForm({...formData,brand:'Audi',model:'A6',km:30000,price:23000,title:'Another title',permission:true},1),expected:409});
assert.equal(r2.size,2);
const labelFunction=html.match(/function asListingLabel\(c\)\{[^\n]+\}/)?.[0];
assert.ok(labelFunction);
const label=vm.runInNewContext('('+labelFunction+')');
assert.equal(label({title:'',brand:'Opel',model:'Astra'}),'Opel Astra');
assert.equal(label({title:'Audi A6 S-Line',brand:'Audi',model:'A6'}),'Audi A6 S-Line');
assert.match(html,/Titulli i shpalljes/);
assert.match(html,/name="title"/);
console.log('PASS: listing title migration, publication, photo import, duplicate protection, search, promotions, owner and admin edits, SEO, legacy links and fallback');
