import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
const worker=(await import('data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('./src/index.js',import.meta.url))).toString('base64'))).default;
const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON;');sql.exec(readFileSync(new URL('./schema-autoshitje.sql',import.meta.url),'utf8'));
const DB={prepare(query){const wrap=(args=[])=>({bind(...vals){return wrap(vals)},_execute(){const st=sql.prepare(query);if(/^\s*(SELECT|WITH)\b/i.test(query)||/\bRETURNING\b/i.test(query))return {success:true,results:st.all(...args)};const v=st.run(...args);return {success:true,meta:{changes:v.changes,last_row_id:v.lastInsertRowid}}},async all(){return this._execute()},async run(){return this._execute()},async first(col){const r=sql.prepare(query).get(...args);return col?r?.[col]??null:r??null}});return wrap()},async batch(stmts){sql.exec('BEGIN');try{const r=stmts.map(s=>s._execute());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}};
const objects=new Map();const PHOTOS={put:async(k,b,meta)=>{objects.set(k,{b,meta});return {size:b.byteLength}},get:async k=>{const x=objects.get(k);return x?{body:x.b,size:x.b.byteLength,httpMetadata:x.meta.httpMetadata,arrayBuffer:async()=>x.b.buffer}:null},list:async()=>({objects:[],truncated:false}),delete:async k=>objects.delete(k)};
const env={DB,PHOTOS,ADMIN_TOKEN:'mock-secret-for-test-only-1234567',ADMIN_USERNAME:'localadmin',ADMIN_PASSWORD:'Mock-test-only-Password-123',SEO_LIVE:'1',ASSETS:{fetch:async req=>{const p=new URL(req.url).pathname;let f='./public'+(p==='/'?'/index.html':p);if(!existsSync(f)&&existsSync(f+'.html'))f+='.html';return existsSync(f)?new Response(readFileSync(f),{headers:{'content-type':f.endsWith('.html')?'text/html':'text/plain'}}):new Response('Not found',{status:404})}}};
const origin='https://autoshitje.com';const authHeader='Bearer gp-cookie-12345678-1234-1234-1234-123456789abc';
const call=(path,method='GET',data,cookie='',admin=false)=>worker.fetch(new Request(origin+path,{method,headers:{Origin:origin,'CF-Connecting-IP':'192.0.2.22','User-Agent':'Mozilla/5.0 test browser',...(cookie?{Cookie:cookie}:{}),...(admin?{Authorization:authHeader}:{}),...(data!==undefined?{'Content-Type':'application/json'}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})}),env);
async function expect(path,status,method='GET',data,cookie='',admin=false){const r=await call(path,method,data,cookie,admin);const text=await r.text();assert.equal(r.status,status,path+' '+text.slice(0,600));let j;try{j=JSON.parse(text)}catch{j=text}return {r,j}}
let a=await expect('/api/account/register',201,'POST',{name:'Test Autosallon',email:'owner@example.test',password:'Strong-Mock-Password!1',type:'company',city:'Gjilan',consent:true,manual_login:true});
a=await expect('/api/account/login',200,'POST',{email:'owner@example.test',password:'Strong-Mock-Password!1'});const cookie=a.r.headers.get('set-cookie').split(';')[0];
console.log('account cookie',cookie.split('=')[0]);await expect('/api/account/me',200,'GET',undefined,cookie);
const car={kind:'job',title:'BMW 320d',publisher:'Test Autosallon',city:'Gjilan',description:'BMW 320d, gjendje e mirë',price:'12000',group:'BMW',year:'2020',km:'150000',education:'Naftë',experience:'Automatik',contract:'Me doganë të paguar',phone:'044123456',consent:true,photos:[]};
await expect('/api/list?kind=service',400);
await expect('/api/submit',400,'POST',{...car,kind:'service'},cookie);
a=await expect('/api/submit',201,'POST',car,cookie);const id=a.j.id;
a=await expect('/api/list?kind=job&pageSize=40&group=BMW&minPrice=10000&maxPrice=13000&minYear=2019&maxKm=160000',200);assert.equal(a.j.items.length,1);assert.equal(a.j.items[0].details.year,2020);assert.equal(a.j.items[0].details.km,150000);const path=a.j.items[0].public_path;
assert.equal((await expect('/api/list?kind=job&pageSize=40&maxPrice=10000',200)).j.items.length,0);
a=await expect(path,200);assert.ok(a.j.includes('"@type":"Car"'));assert.ok(!a.j.includes('JobPosting'));assert.ok(a.j.includes('BMW 320d'));a=await expect('/sitemap.xml',200);assert.ok(a.j.includes(path));
await expect('/api/admin/list',401);a=await expect('/api/admin/session/login',200,'POST',{username:'localadmin',password:env.ADMIN_PASSWORD});const adminCookie=a.r.headers.get('set-cookie').split(';')[0];console.log('admin cookie',adminCookie.split('=')[0]);
for(const path of ['/api/admin/list?status=all','/api/admin/dashboard','/api/admin/pro/health','/api/admin/studio/settings','/api/admin/media/status','/api/admin/traffic','/api/admin/ledger','/api/admin/ads']){a=await expect(path,200,'GET',undefined,adminCookie,true);console.log('PASS',path)}
await expect('/api/admin/edit',200,'POST',{id,price:'11000',year:'2021',km:'145000'},adminCookie,true);a=await expect('/api/list?kind=job&pageSize=40',200);assert.equal(a.j.items[0].price,'11000 €');assert.equal(a.j.items[0].details.year,2021);
await expect('/api/admin/edit',404,'POST',{id:'unknown-service-id',kind:'service'},adminCookie,true);
assert.equal(sql.prepare("SELECT count(*) n FROM asgp_listings WHERE kind='service'").get().n,0);
await expect('/api/account/archive',200,'POST',{id},cookie);a=await expect('/sitemap.xml',200);assert.ok(!a.j.includes(path));await expect(path,404);
console.log('PASS register, login, admin session, admin endpoints, publish/edit, filters, sitemap, Car schema, archive/404');
