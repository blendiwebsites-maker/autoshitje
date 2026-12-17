const H={'content-type':'application/json; charset=utf-8','x-robots-tag':'noindex','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'strict-origin-when-cross-origin'};
const out=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{...H,...extra}});
const str=(v,n=150)=>String(v??'').trim().slice(0,n);
const id=()=>crypto.randomUUID();
const hex=a=>[...new Uint8Array(a)].map(x=>x.toString(16).padStart(2,'0')).join('');
const unhex=s=>new Uint8Array((s.match(/.{2}/g)||[]).map(x=>parseInt(x,16)));
// Cloudflare Workers caps a single PBKDF2 call at 100,000 iterations.
// Six sequential domain-separated 100k rounds retain an expensive password check.
// Hash version prefix lets us migrate to a standard managed auth service later.
async function hash(password,salt){
 let material=new TextEncoder().encode(password);
 const saltBytes=unhex(salt);
 for(let round=0;round<6;round++){
  const key=await crypto.subtle.importKey('raw',material,'PBKDF2',false,['deriveBits']);
  const roundSalt=new Uint8Array(saltBytes.length+1);
  roundSalt.set(saltBytes);roundSalt[saltBytes.length]=round;
  material=new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt:roundSalt,iterations:100000,hash:'SHA-256'},key,256));
 }
 return 'v2$'+hex(material);
}
async function sha(s){return hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))}
const cookie=(request)=>Object.fromEntries((request.headers.get('cookie')||'').split(';').map(s=>s.trim().split('=').slice(0,2)).filter(x=>x.length===2));
async function user(req,db){const token=cookie(req).as_session;if(!token)return null;return await db.prepare('SELECT u.id,u.name,u.email,u.role,u.is_admin FROM as_sessions s JOIN as_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at > ? AND NOT EXISTS (SELECT 1 FROM as_admin_suspensions x WHERE x.user_id=u.id)').bind(await sha(token),Date.now()).first()}
const sessionCookie=(token,max=604800)=>`as_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${max}`;
async function body(req){if(Number(req.headers.get('content-length')||0)>150000)return null;try{return await req.json()}catch{return null}}
function sameOrigin(req){try{return new URL(req.headers.get('origin')).origin===new URL(req.url).origin}catch{return false}}
const safeCar=r=>({id:r.id,brand:r.brand,model:r.model,year:r.year,km:r.km,price:r.price,city:r.city,fuel:r.fuel,gear:r.gear,description:r.description,phone:r.phone,photo_key:r.photo_key,photos:r.photos||[],created_at:r.created_at,seller:r.seller,seller_id:r.user_id,category:r.category||"",customs:r.customs||"",status:r.status||"active",pinned:Number(r.pinned||0)===1});
const SEO_ORIGIN='https://autoshitje.com';
const seoBrands={'volkswagen':'Volkswagen','mercedes-benz':'Mercedes','bmw':'BMW','audi':'Audi','skoda':'Skoda','toyota':'Toyota','ford':'Ford','opel':'Opel','renault':'Renault','peugeot':'Peugeot','hyundai':'Hyundai','kia':'Kia','seat':'Seat','nissan':'Nissan','honda':'Honda','volvo':'Volvo','fiat':'Fiat','dacia':'Dacia','mazda':'Mazda','tesla':'Tesla','porsche':'Porsche','land-rover':'LandRover','jaguar':'Jaguar'};
const seoEsc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const seoJson=v=>JSON.stringify(v).replace(/</g,'\\u003c');
const seoCarPath=c=>'/vetura/'+encodeURIComponent(c.id);
const seoDealerPath=d=>'/autosallon/'+encodeURIComponent(d.slug||d.id);
const seoImage=c=>c.photo_key?SEO_ORIGIN+'/api/photos/'+encodeURIComponent(c.id):SEO_ORIGIN+'/logo.svg';
const seoPrice=c=>Number(c.price).toLocaleString('de-DE')+' €';
const seoRows=async(db,sql,...args)=>{const q=db.prepare(sql);const result=await (args.length?q.bind(...args):q).all();if(result.success===false||!Array.isArray(result.results))throw Error('SEO query failed');return result.results};
const seoCarCols='id,brand,model,year,km,price,city,fuel,gear,description,photo_key,category,customs';
const seoCards=rows=>rows.map(c=>`<article class="card"><a class="photo" href="${seoEsc(seoCarPath(c))}"><img src="${seoEsc(seoImage(c))}" alt="${seoEsc(c.brand+' '+c.model)}" loading="lazy"><span class="tag right">SHPALLJE</span></a><div class="card-body"><h3><a href="${seoEsc(seoCarPath(c))}" style="color:inherit;text-decoration:none">${seoEsc(c.brand+' '+c.model)}</a></h3><div class="as-car-specs"><span>◷ ${seoEsc(c.year)}</span><span>⛽ ${seoEsc(c.fuel)}</span><span>⚙ ${seoEsc(c.gear)}</span><span>◉ ${seoEsc(c.km)} km</span><span>📍 ${seoEsc(c.city)}</span></div><div class="price">${seoEsc(seoPrice(c))}</div></div></article>`).join('');
const seoDealers=rows=>rows.map(d=>`<article class="card"><div class="card-body"><h3><a href="${seoEsc(seoDealerPath(d))}" style="color:inherit;text-decoration:none">${seoEsc(d.name)}</a></h3><p class="muted">${seoEsc(d.city||'Kosovë')}</p></div></article>`).join('');
const seoError=(status,msg)=>new Response(msg,{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store',...(status===503?{'retry-after':'300'}:{})}});
async function seoSitemap(env,p,method){
 if(!env.DB)throw Error('DB missing');
 const db=env.DB, size=5000;
 const cars="SELECT 'car' AS kind,id AS key FROM as_cars WHERE status='active'";
 const dealers="SELECT 'dealer' AS kind,COALESCE(NULLIF(p.slug,''),u.id) AS key FROM as_users u LEFT JOIN as_dealer_profiles p ON p.user_id=u.id WHERE u.role='autosallon'";
 const base=['/','/veturat','/autosallonet'];
 const brands=await seoRows(db,"SELECT DISTINCT lower(brand) AS brand FROM as_cars WHERE status='active'");
 for(const [slug,brand] of Object.entries(seoBrands))if(brands.some(b=>b.brand===brand.toLowerCase()))base.push('/vetura/marka/'+slug);
 const counts=await seoRows(db,`SELECT COUNT(*) AS n FROM (${cars} UNION ALL ${dealers})`);
 const pages=Math.max(1,Math.ceil(Number(counts[0].n)/size));
 const part=p.match(/^\/sitemap-([1-9][0-9]*)\.xml$/);
 const prefix='<?xml version="1.0" encoding="UTF-8"?>\n';
 const ns='http://www.sitemaps.org/schemas/sitemap/0.9';
 let xml;
 if(!part&&pages>1){xml=prefix+`<sitemapindex xmlns="${ns}">\n`+Array.from({length:pages},(_,i)=>`<sitemap><loc>${SEO_ORIGIN}/sitemap-${i+1}.xml</loc></sitemap>`).join('\n')+'\n</sitemapindex>\n'}
 else{
  const page=part?Number(part[1]):1;if(page>pages)return seoError(404,'Sitemap not found');
  const rows=await seoRows(db,`${cars} UNION ALL ${dealers} ORDER BY kind,key LIMIT ? OFFSET ?`,size,(page-1)*size);
  const paths=[...(page===1?base:[]),...rows.map(r=>(r.kind==='car'?'/vetura/':'/autosallon/')+encodeURIComponent(r.key))];
  xml=prefix+`<urlset xmlns="${ns}">\n`+[...new Set(paths)].map(path=>`<url><loc>${seoEsc(SEO_ORIGIN+path)}</loc></url>`).join('\n')+'\n</urlset>\n';
 }
 return new Response(method==='HEAD'?null:xml,{headers:{'content-type':'application/xml; charset=utf-8','cache-control':'no-store, max-age=0','x-content-type-options':'nosniff'}});
}
async function seoPage(req,env,p){
 const db=env.DB;if(!db)throw Error('DB missing');
 let title='AutoShitje — Platforma e veturave',description='Kërko vetura në shitje, krahaso çmimet dhe kontakto shitësit e autosallonet në Kosovë.', view='ballina', canonical=p, structured=null, noindex=false;
 let slots={};
 const latest=async(where='',args=[],limit=48)=>seoRows(db,`SELECT ${seoCarCols} FROM as_cars WHERE status='active' ${where} ORDER BY created_at DESC,id DESC LIMIT ?`,...args,limit);
 const dealerList=async(limit)=>seoRows(db,"SELECT u.id,u.name,p.slug,p.city FROM as_users u LEFT JOIN as_dealer_profiles p ON p.user_id=u.id WHERE u.role='autosallon' ORDER BY u.name,u.id LIMIT ?",limit);
 const brandMatch=p.match(/^\/vetura\/marka\/([a-z0-9-]+)$/);
 if(brandMatch){const brand=seoBrands[brandMatch[1]];if(!brand)return seoError(404,'Marka nuk u gjet.');const rows=await latest('AND lower(brand)=lower(?)',[brand]);view='veturat';title=`${brand} në shitje në Kosovë | AutoShitje`;description=`Shiko veturat ${brand} në shitje në Kosovë. Krahaso çmimet, vitet dhe kilometrat.`;slots['all-cars']=seoCards(rows);noindex=!rows.length;}
 else if(p.startsWith('/vetura/')){
  const c=await db.prepare(`SELECT ${seoCarCols} FROM as_cars WHERE id=? AND status='active'`).bind(p.split('/')[2]).first();if(!c)return seoError(404,'Shpallja nuk u gjet.');
  view='vetura';title=`${c.brand} ${c.model} ${c.year} — AutoShitje`;description=`${c.brand} ${c.model}, viti ${c.year}, ${seoPrice(c)}, ${c.km} km, ${c.city}. ${String(c.description||'').slice(0,110)}`;canonical=seoCarPath(c);
  slots['car-content']=`<div class="detail"><div><img class="detail-image" src="${seoEsc(seoImage(c))}" alt="${seoEsc(c.brand+' '+c.model)}"><div class="subhero"><h2>Detajet e veturës</h2><div class="specgrid as-premium-specgrid">${[['Viti',c.year],['Kilometrat',c.km+' km'],['Karburanti',c.fuel],['Ndërruesi',c.gear],['Qyteti',c.city],['Kategoria',c.category],['Dogana',c.customs]].map(([k,v])=>`<div><span>${seoEsc(k)}</span>${seoEsc(v)}</div>`).join('')}</div><p>${seoEsc(c.description||'')}</p></div></div><div class="detail-panel"><div class="eyebrow">SHPALLJE REALE</div><h1>${seoEsc(c.brand+' '+c.model)}</h1><p class="muted">${seoEsc(c.year)} · ${seoEsc(c.city)}</p><div class="price">${seoEsc(seoPrice(c))}</div><p><a href="/veturat">Shiko veturat e tjera</a></p></div></div>`;
  structured={'@context':'https://schema.org','@type':'Car',name:`${c.brand} ${c.model} ${c.year}`,url:SEO_ORIGIN+canonical,description:description,brand:{'@type':'Brand',name:c.brand},model:c.model,vehicleModelDate:String(c.year),mileageFromOdometer:{'@type':'QuantitativeValue',value:Number(c.km),unitCode:'KMT'},fuelType:c.fuel,vehicleTransmission:c.gear,...(c.photo_key?{image:seoImage(c)}:{}),offers:{'@type':'Offer',url:SEO_ORIGIN+canonical,price:Number(c.price),priceCurrency:'EUR',availability:'https://schema.org/InStock'}};
 }else if(p.startsWith('/autosallon/')){
  const key=p.split('/')[2];const d=await db.prepare("SELECT u.id,u.name,p.slug,p.city,p.address FROM as_users u LEFT JOIN as_dealer_profiles p ON p.user_id=u.id WHERE u.role='autosallon' AND (lower(p.slug)=lower(?) OR u.id=?) LIMIT 1").bind(key,key).first();if(!d)return seoError(404,'Autosalloni nuk u gjet.');
  canonical=seoDealerPath(d);if(canonical!==p)return Response.redirect(SEO_ORIGIN+canonical,301);
  view='showroom';title=`${d.name} — AutoShitje`;description=`Shiko veturat e autosallonit ${d.name}, ${d.city||'Kosovë'}, në AutoShitje.`;slots['showroom-content']=`<div class="as-showroom-profile"><h1>${seoEsc(d.name)}</h1><p>${seoEsc([d.city,d.address].filter(Boolean).join(' · '))}</p><h2>Veturat</h2><div class="grid">${seoCards(await latest('AND user_id=?',[d.id],48))}</div></div>`;
 }else if(p==='/veturat'){view='veturat';title='Veturat në shitje në Kosovë | AutoShitje';slots['all-cars']=seoCards(await latest());}
 else if(p==='/autosallonet'){view='autosallonet';title='Autosallonet në Kosovë | AutoShitje';slots['dealer-list']=seoDealers(await dealerList(200));}
 else{const rows=await latest('',[],6);slots.featured=seoCards(rows);slots['recent-cars']=seoCards(rows);slots['home-dealers']=seoDealers(await dealerList(6));structured={'@context':'https://schema.org','@type':'WebSite',name:'AutoShitje',url:SEO_ORIGIN+'/'};}
 const asset=await env.ASSETS.fetch(new Request(new URL('/',req.url),{method:'GET'}));if(!asset.ok)throw Error('HTML asset unavailable');
 let html=await asset.text();
 html=html.replace(/<title>[^<]*<\/title>/,()=>`<title>${seoEsc(title)}</title>`).replace(/<meta name="description" content="[^"]*">/,()=>`<meta name="description" content="${seoEsc(description)}">`).replace(/<meta property="og:title" content="[^"]*">/,()=>`<meta property="og:title" content="${seoEsc(title)}">`).replace(/<meta property="og:description" content="[^"]*">/,()=>`<meta property="og:description" content="${seoEsc(description)}">`);
 html=html.replace('</head>',()=>`<link rel="canonical" href="${seoEsc(SEO_ORIGIN+canonical)}"><meta property="og:url" content="${seoEsc(SEO_ORIGIN+canonical)}">${structured?`<script type="application/ld+json">${seoJson(structured)}</script>`:''}</head>`);
 if(view!=='ballina')html=html.replace('<section id="ballina" class="view active">','<section id="ballina" class="view">').replace(`<section id="${view}" class="view">`,`<section id="${view}" class="view active">`);
 for(const [id,content] of Object.entries(slots))html=html.replace(new RegExp(`(<div[^>]*\\bid="${id}"[^>]*>)</div>`),(_,start)=>start+content+'</div>');
 return new Response(req.method==='HEAD'?null:html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store',...(noindex?{'x-robots-tag':'noindex, follow'}:{})}});
}


function asToday(){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Belgrade',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}
async function asLimit(req,env,action,max,subject=''){
 const db=env.DB,now=Date.now(),bucket=Math.floor(now/3600000);
 await db.prepare('CREATE TABLE IF NOT EXISTS as_rate_limits (key TEXT PRIMARY KEY,n INTEGER NOT NULL,expires_at INTEGER NOT NULL)').run();
 await db.prepare('DELETE FROM as_rate_limits WHERE expires_at<=?').bind(now).run();
 const ip=req.headers.get('CF-Connecting-IP')||'unknown';
 const k=await sha(action+'|'+(subject||ip)+'|'+bucket);
 const row=await db.prepare('INSERT INTO as_rate_limits(key,n,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n').bind(k,(bucket+1)*3600000).first();return row.n<=max;
}
const asCommonPasswords=new Set(['password','password1','password123','password1234','qwerty123','qwertyuiop','qwerty12345','abc12345','abc123456','12345678','123456789','1234567890','11111111','00000000','iloveyou','letmein123','admin123','admin1234','administrator','welcome123','welcome1','changeme','changeme123','passw0rd','p@ssw0rd','password!','fjalekalimi','fjalëkalimi','kosova123','gjejpun123','qwerty12','abcd1234','1234abcd','123456abc','asdfghjk','asdf1234','zaq12wsx','football','monkey123','sunshine','princess','qazwsxedc','123qweasd','1q2w3e4r','1qaz2wsx','qwertyui','test1234']);
function asPasswordOK(value){if(typeof value!=='string'||value.length<8||value.length>128||!value.trim())return false;const p=value.toLowerCase().trim();if(p.length<8||asCommonPasswords.has(p)||/^(.)\1+$/.test(p)||/^(.{1,3})\1+$/.test(p))return false;for(const sequence of ['01234567890123456789','98765432109876543210','abcdefghijklmnopqrstuvwxyz','zyxwvutsrqponmlkjihgfedcba','qwertyuiopasdfghjklzxcvbnm'])if(sequence.includes(p))return false;return true;}

async function asMailSchema(db){await db.prepare('CREATE TABLE IF NOT EXISTS as_reset_tokens (digest TEXT PRIMARY KEY,user_id TEXT NOT NULL UNIQUE,expires_at INTEGER NOT NULL,credential TEXT NOT NULL)').run()}
async function asReset(req,env,p){
 const db=env.DB;if(!env.RESEND_API_KEY||!env.MAIL_FROM)return out({error:'Rikuperimi me email nuk është aktivizuar ende.'},503);
 if(!await asLimit(req,env,'reset',12))return out({error:'Provo më vonë.'},429);
 const b=await body(req);if(!b)return out({error:'Kërkesë e pavlefshme.'},400);await asMailSchema(db);
 if(p.endsWith('forgot-password')){
  const email=str(b.email,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return out({error:'Vendos email të vlefshëm.'},400);
  const generic=out({ok:true,message:'Nëse emaili është i regjistruar, do të marrësh një link rikuperimi.'});
  if(!await asLimit(req,env,'reset-address',3,email)||!await asLimit(req,env,'reset-global',60,'global'))return generic;
  const target=await db.prepare('SELECT id,email,password_hash FROM as_users WHERE email=?').bind(email).first();if(!target)return generic;
  const token=hex(crypto.getRandomValues(new Uint8Array(32))),digest=await sha(token),now=Date.now();
  await db.prepare('DELETE FROM as_reset_tokens WHERE expires_at<=?').bind(now).run();
  await db.prepare('INSERT INTO as_reset_tokens(digest,user_id,expires_at,credential) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at,credential=excluded.credential').bind(digest,target.id,now+1800000,target.password_hash).run();
  try{const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.MAIL_FROM,to:[target.email],subject:'Rikupero fjalëkalimin – AutoShitje',text:'Hape linkun brenda 30 minutave: '+SEO_ORIGIN+'/reset-password.html#token='+token+'\nNëse nuk e kërkove, shpërfille mesazhin.'}),signal:AbortSignal.timeout(12000)});if(res.ok)return generic}catch{}
  await db.prepare('DELETE FROM as_reset_tokens WHERE digest=?').bind(digest).run();console.warn('AutoShitje reset mail delivery failed');return generic;
 }
 const token=String(b.token||'');if(!/^[a-f0-9]{64}$/.test(token)||!asPasswordOK(b.password)||b.password!==b.confirm_password)return out({error:'Link ose fjalëkalim i pavlefshëm; kontrollo konfirmimin.'},400);
 const digest=await sha(token),now=Date.now(),salt=hex(crypto.getRandomValues(new Uint8Array(16))),pw=await hash(b.password,salt);
 const target=await db.prepare('SELECT user_id,credential FROM as_reset_tokens WHERE digest=? AND expires_at>?').bind(digest,now).first();if(!target)return out({error:'Link i skaduar ose i përdorur.'},400);
 const result=await db.batch([db.prepare('UPDATE as_users SET password_hash=?,salt=? WHERE id=? AND password_hash=? AND EXISTS (SELECT 1 FROM as_reset_tokens WHERE digest=? AND user_id=as_users.id AND expires_at>?)').bind(pw,salt,target.user_id,target.credential,digest,now),db.prepare('DELETE FROM as_sessions WHERE user_id=? AND EXISTS (SELECT 1 FROM as_users WHERE id=? AND password_hash=?)').bind(target.user_id,target.user_id,pw),db.prepare('DELETE FROM as_reset_tokens WHERE digest=?').bind(digest)]);
 return result[0].meta?.changes?out({ok:true},200,{'set-cookie':sessionCookie('',0)}):out({error:'Link i skaduar ose i përdorur.'},400);
}
const AS_TRAFFIC_M=1024;
async function asTrafficSchema(db){await db.batch([
 db.prepare('CREATE TABLE IF NOT EXISTS as_traffic_config (id INTEGER PRIMARY KEY CHECK(id=1), salt TEXT NOT NULL, started TEXT NOT NULL)'),
 db.prepare('CREATE TABLE IF NOT EXISTS as_traffic_daily (day TEXT NOT NULL,country TEXT NOT NULL,city TEXT NOT NULL,bucket INTEGER NOT NULL,rank INTEGER NOT NULL,views INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(day,country,city,bucket)) WITHOUT ROWID'),
 db.prepare('CREATE TABLE IF NOT EXISTS as_traffic_active (id TEXT PRIMARY KEY, expires INTEGER NOT NULL) WITHOUT ROWID'),
 db.prepare('CREATE INDEX IF NOT EXISTS as_traffic_active_exp ON as_traffic_active(expires)')]);}
async function asTrafficConfig(db){let c=await db.prepare('SELECT salt,started FROM as_traffic_config WHERE id=1').first();if(!c){await db.prepare('INSERT OR IGNORE INTO as_traffic_config VALUES (1,?,?)').bind(hex(crypto.getRandomValues(new Uint8Array(32))),asToday()).run();c=await db.prepare('SELECT salt,started FROM as_traffic_config WHERE id=1').first()}return c}
function asTrafficPeriods(d){const dt=new Date(d+'T12:00:00Z');dt.setUTCDate(dt.getUTCDate()-(dt.getUTCDay()+6)%7);return {today:d,week:dt.toISOString().slice(0,10),month:d.slice(0,7)+'-01',year:d.slice(0,4)+'-01',all:'0000-00-00'}}
async function asTrafficHash(salt,ip,ua){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(salt),{name:'HMAC',hash:'SHA-256'},false,['sign']);return new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(JSON.stringify([ip,ua]))))}
function asTrafficEstimate(rows,field='rank'){const reg=new Uint8Array(AS_TRAFFIC_M);for(const r of rows){const k=Number(r.bucket),v=Number(r[field]);if(k>=0&&k<AS_TRAFFIC_M&&v>reg[k])reg[k]=v}let zeros=0,z=0;for(const n of reg){if(!n)zeros++;z+=2**(-n)}const m=AS_TRAFFIC_M,raw=(0.7213/(1+1.079/m))*m*m/z;return Math.max(0,Math.round(raw<=2.5*m&&zeros?m*Math.log(m/zeros):raw))}
function asTrafficGeo(cf){const country=String(cf?.country||'').toUpperCase();return {country:/^[A-Z]{2}$/.test(country)&&!['XX','T1'].includes(country)?country:'ZZ',city:str(cf?.city,80)||'—'}}
function asTrafficSkip(req,env,u){const ua=req.headers.get('User-Agent')||'';return u.origin!==SEO_ORIGIN||!ua||/bot|crawler|spider|headless|preview|curl|wget|facebookexternalhit|slurp|monitor|python-requests/i.test(ua)||req.cf?.botManagement?.verifiedBot===true||req.headers.get('DNT')==='1'||req.headers.get('Sec-GPC')==='1'||!req.headers.get('CF-Connecting-IP')}
async function asTrafficRoute(req,env,u){const p=u.pathname,m=req.method,db=env.DB;if(p!=='/api/traffic'&&!['/api/admin/traffic','/api/admin/traffic/active'].includes(p))return null;
 if(p==='/api/traffic'){
  if(m!=='POST')return out({error:'Metodë e palejuar.'},405);
  if(req.headers.get('Origin')!==u.origin||req.headers.get('Sec-Fetch-Site')==='cross-site')return out({error:'Origjinë e palejuar.'},403);
  if(asTrafficSkip(req,env,u))return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
  if(Number(req.headers.get('Content-Length')||0)>256)return out({error:'Kërkesë e pavlefshme.'},400);
  let v;try{v=await body(req)}catch{return out({error:'Kërkesë e pavlefshme.'},400)}if(!['view','active'].includes(v?.event))return out({error:'Kërkesë e pavlefshme.'},400);
  if(!await asLimit(req,env,'traffic',240))return out({ok:false},429);
  await asTrafficSchema(db);const cfg=await asTrafficConfig(db),now=Date.now(),d=asToday(),ip=req.headers.get('CF-Connecting-IP'),ua=(req.headers.get('User-Agent')||'').slice(0,512),h=await asTrafficHash(cfg.salt,ip,ua),bucket=((h[0]<<8)|h[1])&1023,rank=Math.clz32(new DataView(h.buffer).getUint32(2))+1,geo=asTrafficGeo(req.cf),activeID=await sha('active|'+hex(h));
  const ops=[db.prepare('DELETE FROM as_traffic_active WHERE expires<=?').bind(now),db.prepare('INSERT INTO as_traffic_active VALUES (?,?) ON CONFLICT(id) DO UPDATE SET expires=excluded.expires').bind(activeID,now+300000)];
  if(v.event==='view')ops.push(db.prepare('INSERT INTO as_traffic_daily VALUES (?,?,?,?,?,1) ON CONFLICT(day,country,city,bucket) DO UPDATE SET rank=max(rank,excluded.rank),views=views+1').bind(d,geo.country,geo.city,bucket,rank));
  await db.batch(ops);return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
 }
 if((await user(req,db))?.is_admin!==1)return out({error:'Pa autorizim.'},401);if(m!=='GET')return out({error:'Metodë e palejuar.'},405);
 await asTrafficSchema(db);const now=Date.now();await db.prepare('DELETE FROM as_traffic_active WHERE expires<=?').bind(now).run();const active=Number((await db.prepare('SELECT count(*) AS n FROM as_traffic_active WHERE expires>?').bind(now).first()).n);
 if(p.endsWith('/active'))return out({active});
 const cfg=await asTrafficConfig(db),d=asToday(),periods=asTrafficPeriods(d),selected=u.searchParams.get('period')||'today';if(!Object.hasOwn(periods,selected))return out({error:'Periudhë e pavlefshme.'},400);
 const keys=Object.keys(periods),cols=keys.map(k=>`MAX(CASE WHEN day>=? THEN rank ELSE 0 END) AS "${k}"`).join(','),viewCols=keys.map(k=>`SUM(CASE WHEN day>=? THEN views ELSE 0 END) AS "${k}"`).join(',');
 const [r,v,geo]=await db.batch([db.prepare('SELECT bucket,'+cols+' FROM as_traffic_daily GROUP BY bucket').bind(...Object.values(periods)),db.prepare('SELECT '+viewCols+' FROM as_traffic_daily').bind(...Object.values(periods)),db.prepare('SELECT country,city,bucket,MAX(rank) AS rank,SUM(views) AS views FROM as_traffic_daily WHERE day>=? GROUP BY country,city,bucket').bind(periods[selected])]);
 const totals={};for(const k of keys)totals[k]={visitors:asTrafficEstimate(r.results,k),views:Number(v.results[0]?.[k]||0)};
 const countries=new Map(),cities=new Map();function add(map,key,row){if(!map.has(key))map.set(key,[]);map.get(key).push(row)}for(const row of geo.results){add(countries,row.country,row);add(cities,row.country+'\n'+row.city,row)}
 const summarize=(map,isCity)=>[...map].map(([key,rows])=>({country:key.split('\n')[0],...(isCity?{city:key.split('\n')[1]}:{}),visitors:asTrafficEstimate(rows),views:rows.reduce((n,x)=>n+Number(x.views),0)})).sort((a,b)=>b.visitors-a.visitors||b.views-a.views).slice(0,50);
 return out({active,started:cfg.started,period:selected,totals,countries:summarize(countries,false),cities:summarize(cities,true)});
}
async function asListingStatsSchema(db){await db.prepare('CREATE TABLE IF NOT EXISTS as_listing_stats (car_id TEXT PRIMARY KEY REFERENCES as_cars(id) ON DELETE CASCADE,views INTEGER NOT NULL DEFAULT 0,contacts INTEGER NOT NULL DEFAULT 0)').run()}
async function asListingEvent(req,env,url){if(asTrafficSkip(req,env,url))return new Response(null,{status:204});const b=await body(req);if(!b||!['view','contact'].includes(b.event)||!/^\w{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(String(b.id||'')))return out({error:'Kërkesë e pavlefshme.'},400);if(!await asLimit(req,env,'listing-event',180))return out({error:'Provo më vonë.'},429);const db=env.DB;await asListingStatsSchema(db);const field=b.event==='view'?'views':'contacts';await db.prepare(`INSERT INTO as_listing_stats (car_id,${field}) SELECT id,1 FROM as_cars WHERE id=? AND status='active' ON CONFLICT(car_id) DO UPDATE SET ${field}=${field}+1`).bind(b.id).run();return new Response(null,{status:204});}

async function asExtraSchema(db){await db.batch([db.prepare("CREATE TABLE IF NOT EXISTS as_car_reports(id TEXT PRIMARY KEY,car_id TEXT NOT NULL,reason TEXT NOT NULL,details TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)"),db.prepare('CREATE INDEX IF NOT EXISTS as_car_reports_status ON as_car_reports(status,created_at)')]);}
export default {async fetch(req,env){const url=new URL(req.url),p=url.pathname,method=req.method;
if(p==='/api/health')return out({ok:true,project:'AutoShitje',database:!!env.DB,mode:'accounts-and-listings',photos:!!env.PHOTOS,build:'pbkdf2-worker-fix'});
// Public SEO routes. No account, listing or image writes are performed here.
if(method==='GET'||method==='HEAD'){
 try{
  if(url.hostname==='www.autoshitje.com')return Response.redirect(SEO_ORIGIN+url.pathname+url.search,301);
  if(p==='/sitemap.xml'||/^\/sitemap-[1-9][0-9]*\.xml$/.test(p))return await seoSitemap(env,p,method);
  const clean=p.length>1?p.replace(/\/+$/,''):p;
  if(clean==='/'||clean==='/veturat'||clean==='/autosallonet'||/^\/(?:vetura|autosallon)\/[a-z0-9-]+$/i.test(clean)||/^\/vetura\/marka\/[a-z0-9-]+$/i.test(clean)){
   if(clean!==p)return Response.redirect(SEO_ORIGIN+clean+url.search,301);
   return await seoPage(req,env,clean);
  }
  if(/^\/(?:vetura|autosallon)\//.test(p))return seoError(404,'Faqja nuk u gjet.');
 }catch(e){console.error('AutoShitje SEO:',e);return seoError(503,'Shërbimi përkohësisht nuk është në dispozicion.');}
}
if(!p.startsWith('/api/')){if(['GET','HEAD'].includes(method)&&['/admin','/admin/'].includes(p)){const response=await env.ASSETS.fetch(new Request(new URL('/admin',url),req));const h=new Headers(response.headers);h.set('x-robots-tag','noindex, nofollow');h.set('cache-control','no-store');return new Response(response.body,{status:response.status,headers:h});}if(req.method==='GET'&&/^\/(?:veturat|autosallonet|llogaria|paneli|shpall|favoritet)\/?$/.test(p)){return env.ASSETS.fetch(new Request(new URL('/',url),req));}return env.ASSETS.fetch(req);}
if(!env.DB)return out({error:'D1 binding DB missing'},503);
try{
if(['POST','DELETE','PUT','PATCH'].includes(method)&&!sameOrigin(req))return out({error:'Origin not allowed'},403);
// Vehicle reports: no automatic removal; administrator reviews each report.
if(p==='/api/account/email-verification'&&['GET','POST'].includes(method)){
 const db=env.DB,u=await user(req,db);if(!u)return out({error:'Kyçu së pari.'},401);
 await db.prepare('CREATE TABLE IF NOT EXISTS as_email_checks(user_id TEXT PRIMARY KEY,email TEXT NOT NULL,verified_at TEXT,digest TEXT,expires INTEGER)').run();
 const old=await db.prepare('SELECT * FROM as_email_checks WHERE user_id=? AND email=?').bind(u.id,u.email).first();const configured=!!(env.RESEND_API_KEY&&env.MAIL_FROM);
 if(method==='GET')return out({verified:!!old?.verified_at,configured});if(old?.verified_at)return out({ok:true,verified:true});
 const b=await body(req);if(!b)return out({error:'Kërkesë e pavlefshme.'},400);
 if(b.action==='confirm'){
  if(!/^\d{6}$/.test(String(b.code||''))||!await asLimit(req,env,'verify-attempt',8,u.id))return out({error:'Kodi nuk është valid ose ke provuar shumë herë.'},400);
  const digest=await sha(u.id+'|'+u.email+'|'+String(b.code));const result=await db.prepare("UPDATE as_email_checks SET verified_at=CURRENT_TIMESTAMP,digest=NULL,expires=NULL WHERE user_id=? AND email=? AND digest=? AND expires>? AND verified_at IS NULL").bind(u.id,u.email,digest,Date.now()).run();return result.meta?.changes?out({ok:true,verified:true}):out({error:'Kodi nuk është valid ose ka skaduar.'},400);
 }
 if(b.action!=='send')return out({error:'Veprim i pavlefshëm.'},400);if(!configured)return out({error:'Dërgimi me email nuk është aktivizuar.'},503);
 if(!await asLimit(req,env,'verify-send',3,u.id)||!await asLimit(req,env,'verify-global',60,'global'))return out({error:'Provo më vonë.'},429);
 const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0'),digest=await sha(u.id+'|'+u.email+'|'+code);
 await db.prepare('INSERT INTO as_email_checks(user_id,email,digest,expires) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,verified_at=NULL,digest=excluded.digest,expires=excluded.expires WHERE as_email_checks.verified_at IS NULL OR as_email_checks.email<>excluded.email').bind(u.id,u.email,digest,Date.now()+600000).run();
 try{const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.MAIL_FROM,to:[u.email],subject:'Verifiko emailin – AutoShitje',text:'Kodi i verifikimit: '+code+'. Vlen 10 minuta. Mos ia trego askujt.'}),signal:AbortSignal.timeout(12000)});if(r.ok)return out({ok:true});}catch{}await db.prepare('DELETE FROM as_email_checks WHERE user_id=? AND digest=? AND verified_at IS NULL').bind(u.id,digest).run();return out({error:'Emaili nuk u dërgua. Provo më vonë.'},503);
}
if(p==='/api/car-reports'&&method==='POST'){
 const b=await body(req);if(!b||!['Mashtrim','Të dhëna të pasakta','Dublikatë','Përmbajtje e papërshtatshme','Tjetër'].includes(b.reason)||!/^[-a-f0-9]{36}$/i.test(String(b.car_id)))return out({error:'Raport i pavlefshëm.'},400);
 if(!await asLimit(req,env,'car-report',5))return out({error:'Provo më vonë.'},429);
 const db=env.DB;await asExtraSchema(db);const target=await db.prepare("SELECT id FROM as_cars WHERE id=? AND status='active'").bind(b.car_id).first();if(!target)return out({error:'Vetura nuk u gjet.'},404);
 await db.prepare('INSERT INTO as_car_reports(id,car_id,reason,details) VALUES (?,?,?,?)').bind(id(),target.id,b.reason,str(b.details,600)).run();return out({ok:true},201);
}
const photoManage=p.match(/^\/api\/(admin\/listings|cars)\/([0-9a-f-]{36})\/photos-manage$/);
if(photoManage&&['GET','POST'].includes(method)){
 const db=env.DB,u=await user(req,db),admin=photoManage[1]==='admin/listings',cid=photoManage[2];if(!u||admin&&u.is_admin!==1)return out({error:'Nuk ke qasje.'},403);
 const car=await db.prepare("SELECT id,user_id,photo_key FROM as_cars WHERE id=? AND status IN ('active','sold')").bind(cid).first();if(!car||!admin&&car.user_id!==u.id)return out({error:'Vetura nuk u gjet.'},404);
 let rows=(await db.prepare('SELECT id,photo_key FROM as_car_photos WHERE car_id=? ORDER BY position,created_at,id').bind(cid).all()).results;
 if(!rows.length&&car.photo_key){if(method==='GET')return out({photos:[{id:'legacy',url:'/api/photos/'+cid}]});const newID=id();await db.prepare('INSERT INTO as_car_photos(id,car_id,photo_key,position) VALUES (?,?,?,0)').bind(newID,cid,car.photo_key).run();rows=[{id:newID,photo_key:car.photo_key}];}
 if(method==='GET')return out({photos:rows.map((x,i)=>({id:x.id,url:'/api/photos/'+cid+(i?'/'+i:'')}))});
 const b=await body(req);if(!b||!['remove','first','up','down'].includes(b.action))return out({error:'Veprim i pavlefshëm.'},400);
 const index=rows.findIndex(x=>x.id===b.photo_id||b.photo_id==='legacy'&&rows.length===1);if(index<0)return out({error:'Fotografia nuk u gjet.'},404);
 const selected=rows[index],ordered=rows.slice();ordered.splice(index,1);if(b.action!=='remove')ordered.splice(b.action==='first'?0:b.action==='up'?Math.max(0,index-1):Math.min(ordered.length,index+1),0,selected);
 const writes=ordered.map((x,i)=>db.prepare('UPDATE as_car_photos SET position=? WHERE car_id=? AND id=?').bind(i,cid,x.id));if(b.action==='remove'){await db.prepare('CREATE TABLE IF NOT EXISTS as_removed_car_photos(id TEXT PRIMARY KEY,car_id TEXT NOT NULL,photo_key TEXT NOT NULL,removed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();writes.push(db.prepare('INSERT OR IGNORE INTO as_removed_car_photos(id,car_id,photo_key) VALUES (?,?,?)').bind(selected.id,cid,selected.photo_key),db.prepare('DELETE FROM as_car_photos WHERE car_id=? AND id=?').bind(cid,selected.id));}writes.push(db.prepare('UPDATE as_cars SET photo_key=? WHERE id=?').bind(ordered[0]?.photo_key||null,cid));if(admin)writes.push(db.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'photo_'+b.action,'car',cid,selected.id));await db.batch(writes);return out({ok:true}); // R2 object retained for recovery.
}
if(p==='/api/listing-event'&&method==='POST')return await asListingEvent(req,env,url);
if(p==='/api/traffic'||p.startsWith('/api/admin/traffic')){const response=await asTrafficRoute(req,env,url);if(response)return response;}
if(p==='/api/auth/register'&&method==='POST'){
 if(!await asLimit(req,env,'register',8))return out({error:'Shumë tentativa. Provo më vonë.'},429);
 const b=await body(req);if(!b)return out({error:'Invalid request'},400);const name=str(b.name,80),email=str(b.email,254).toLowerCase(),pass=String(b.password||''),role=b.role==='autosallon'?'autosallon':'privat';
 if(name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!asPasswordOK(pass))return out({error:'Emri, emaili ose fjalëkalimi nuk është valid (minimumi 8 karaktere).'},400);
 const salt=hex(crypto.getRandomValues(new Uint8Array(16)));const pw=await hash(pass,salt);const uid=id();
 try{await env.DB.prepare('INSERT INTO as_users (id,name,email,password_hash,salt,role) VALUES (?,?,?,?,?,?)').bind(uid,name,email,pw,salt,role).run()}catch(e){console.error('AutoShitje registration insert failed:',e);if(String(e?.message||'').includes('UNIQUE constraint failed: as_users.email'))return out({error:'Ky email është i regjistruar.'},409);throw e}
 if(b.manual_login===true)return out({ok:true},201);
 const token=id()+id();await env.DB.prepare('INSERT INTO as_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').bind(await sha(token),uid,Date.now()+604800000).run();return out({ok:true,user:{id:uid,name,email,role}},201,{'set-cookie':sessionCookie(token)});
}
if(p==='/api/auth/login'&&method==='POST'){
 if(!await asLimit(req,env,'login',15))return out({error:'Shumë tentativa. Provo më vonë.'},429);
 const b=await body(req);if(!b)return out({error:'Invalid request'},400);const email=str(b.email,254).toLowerCase();if(String(b.password||'').length>128)return out({error:'Email ose fjalëkalim i gabuar.'},401);const r=await env.DB.prepare('SELECT * FROM as_users WHERE email=?').bind(email).first();if(!r||await hash(String(b.password||''),r.salt)!==r.password_hash)return out({error:'Email ose fjalëkalim i gabuar.'},401);
 const blocked=await env.DB.prepare('SELECT user_id FROM as_admin_suspensions WHERE user_id=?').bind(r.id).first();if(blocked)return out({error:'Kjo llogari është pezulluar. Kontakto administratorin.'},403);
 const token=id()+id();await env.DB.prepare('INSERT INTO as_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').bind(await sha(token),r.id,Date.now()+604800000).run();return out({ok:true,user:{id:r.id,name:r.name,email:r.email,role:r.role}},200,{'set-cookie':sessionCookie(token)});
}
if(p==='/api/auth/me'&&method==='GET')return out({user:await user(req,env.DB)});
if(p==='/api/auth/logout'&&method==='POST'){const t=cookie(req).as_session;if(t)await env.DB.prepare('DELETE FROM as_sessions WHERE token_hash=?').bind(await sha(t)).run();return out({ok:true},200,{'set-cookie':sessionCookie('',0)})}
// Account security and owner-only administration.
if(p==='/api/auth/change-password'&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 const b=await body(req);if(!b)return out({error:'Kërkesë e pavlefshme.'},400);
 const next=String(b.newPassword||'');if(!asPasswordOK(next))return out({error:'Fjalëkalimi i ri duhet të ketë 8–128 karaktere.'},400);
 const r=await env.DB.prepare('SELECT password_hash,salt FROM as_users WHERE id=?').bind(u.id).first();
 if(!r||await hash(String(b.currentPassword||''),r.salt)!==r.password_hash)return out({error:'Fjalëkalimi aktual është gabim.'},403);
 const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
 await env.DB.batch([env.DB.prepare('UPDATE as_users SET password_hash=?,salt=? WHERE id=?').bind(await hash(next,salt),salt,u.id),env.DB.prepare('DELETE FROM as_sessions WHERE user_id=?').bind(u.id)]);
 return out({ok:true,message:'Fjalëkalimi u ndryshua. Kyçu përsëri.'},200,{'set-cookie':sessionCookie('',0)});
}
if((p==='/api/auth/forgot-password'||p==='/api/auth/reset-password')&&method==='POST')return await asReset(req,env,p);
if(p.startsWith('/api/admin/')){
 const u=await user(req,env.DB);if(!u||u.is_admin!==1)return out({error:'Vetëm administratori.'},403);

 // Manual promotion orders: never charges a card or activates a promotion automatically.
 if(p==='/api/admin/promotion-orders'&&['GET','POST'].includes(method)){
  const db=env.DB;await db.prepare("CREATE TABLE IF NOT EXISTS as_promotion_orders(id TEXT PRIMARY KEY,target_type TEXT NOT NULL,target_id TEXT NOT NULL,amount_cents INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending',note TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  if(method==='GET'){const r=await db.prepare('SELECT * FROM as_promotion_orders ORDER BY created_at DESC LIMIT 200').all();const t=await db.prepare("SELECT count(*) AS total,coalesce(sum(CASE WHEN status='paid' THEN amount_cents ELSE 0 END),0) AS paid_cents,coalesce(sum(CASE WHEN status='pending' THEN amount_cents ELSE 0 END),0) AS pending_cents FROM as_promotion_orders").first();return out({orders:r.results,totals:t});}
  const b=await body(req);if(!b)return out({error:'Kërkesë e pavlefshme.'},400);const status=b.status;if(!['pending','paid','cancelled','refunded'].includes(status))return out({error:'Status i pavlefshëm.'},400);
  if(b.id){const key=str(b.id,36);const old=await db.prepare('SELECT id FROM as_promotion_orders WHERE id=?').bind(key).first();if(!old)return out({error:'Porosia nuk u gjet.'},404);await db.batch([db.prepare('UPDATE as_promotion_orders SET status=?,note=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(status,str(b.note,500),key),db.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'promotion_order_status','order',key,status)]);return out({ok:true});}
  const type=b.target_type,target=str(b.target_id,36),amount=Number(b.amount);if(!['car','dealer'].includes(type)||!Number.isFinite(amount)||amount<0||amount>100000||Math.abs(amount*100-Math.round(amount*100))>0.00001)return out({error:'Kontrollo objektin dhe shumën.'},400);
  const exists=await db.prepare(type==='car'?"SELECT id FROM as_cars WHERE id=? AND status='active'":"SELECT id FROM as_users WHERE id=? AND role='autosallon'").bind(target).first();if(!exists)return out({error:'Vetura ose autosalloni nuk u gjet.'},404);const key=id();await db.batch([db.prepare('INSERT INTO as_promotion_orders(id,target_type,target_id,amount_cents,status,note) VALUES (?,?,?,?,?,?)').bind(key,type,target,Math.round(amount*100),status,str(b.note,500)),db.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'promotion_order_create','order',key,status)]);return out({ok:true,id:key},201);
 }
 if(p==='/api/admin/car-reports'&&method==='GET'){await asExtraSchema(env.DB);const status=url.searchParams.get('status')==='closed'?'closed':'open';const r=await env.DB.prepare('SELECT r.*,c.brand,c.model,c.status AS car_status FROM as_car_reports r LEFT JOIN as_cars c ON c.id=r.car_id WHERE r.status=? ORDER BY r.created_at DESC LIMIT 100').bind(status).all();return out({reports:r.results});}
 const reportAction=p.match(/^\/api\/admin\/car-reports\/([a-f0-9-]{36})$/);if(reportAction&&method==='POST'){await asExtraSchema(env.DB);const b=await body(req);if(!['open','closed'].includes(b?.status))return out({error:'Status i pavlefshëm.'},400);const r=await env.DB.prepare('UPDATE as_car_reports SET status=? WHERE id=?').bind(b.status,reportAction[1]).run();if(!r.meta?.changes)return out({error:'Raporti nuk u gjet.'},404);return out({ok:true});}
 if(p==='/api/admin/listings/search'&&method==='GET'){
 const q='%'+str(url.searchParams.get('q'),100)+'%',status=str(url.searchParams.get('status'),20),offset=Math.max(0,Math.min(100000,Math.trunc(Number(url.searchParams.get('offset'))||0)));
 await asListingStatsSchema(env.DB);const rows=await env.DB.prepare("SELECT c.*,u.email,coalesce(st.views,0) AS views,coalesce(st.contacts,0) AS contacts FROM as_cars c JOIN as_users u ON u.id=c.user_id LEFT JOIN as_listing_stats st ON st.car_id=c.id WHERE (c.brand||' '||c.model||' '||u.email||' '||c.city) LIKE ? AND (?='' OR c.status=?) ORDER BY c.created_at DESC,c.id DESC LIMIT 51 OFFSET ?").bind(q,status,status,offset).all();return out({cars:(rows.results||[]).slice(0,50),hasMore:rows.results.length>50});}
if(p==='/api/admin/listings/create'&&method==='POST'){
 const actor=u;const b=await body(req);if(!b)return out({error:'Invalid request'},400);
 const owner=await env.DB.prepare('SELECT id FROM as_users WHERE lower(email)=? AND NOT EXISTS (SELECT 1 FROM as_admin_suspensions WHERE user_id=as_users.id)').bind(str(b.owner_email,254).toLowerCase()).first();if(!owner)return out({error:'Llogaria e pronarit nuk u gjet ose është pezulluar.'},404);const brand=str(b.brand,70),model=str(b.model,70),city=str(b.city,70),year=Number(b.year),km=Number(b.km),price=Number(b.price),phone=str(b.phone,35),fuel=str(b.fuel,40),gear=str(b.gear,40),description=str(b.description,2500);
 if(!brand||!model||!city||!phone||!Number.isInteger(year)||year<1950||year>new Date().getFullYear()+1||!Number.isInteger(km)||km<0||km>3000000||!Number.isFinite(price)||price<=0||price>10000000)return out({error:'Kontrollo të dhënat e veturës.'},400);
 const category=str(b.category,35),customs=str(b.customs,45);
 if(!['','SUV','Sedan','Hatchback','Coupe','Karavan','Pickup','Minivan','Cabrio','Tjetër'].includes(category)||!['','Me doganë të paguar','Pa doganë','Me regjistrim RKS'].includes(customs))return out({error:'Kategori ose status dogane i pavlefshëm.'},400);
 const dup=await env.DB.prepare("SELECT id FROM as_cars WHERE user_id=? AND lower(brand)=lower(?) AND lower(model)=lower(?) AND year=? AND km=? AND price=? AND status='active' LIMIT 1").bind(owner.id,brand,model,year,km,price).first();if(dup)return out({error:'Kjo veturë duket se është publikuar tashmë në llogarinë tënde.'},409);
 const cid=id();await env.DB.batch([env.DB.prepare('INSERT INTO as_cars (id,user_id,brand,model,year,km,price,city,fuel,gear,phone,description,category,customs) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(cid,owner.id,brand,model,year,km,price,city,fuel,gear,phone,description,category,customs),env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(actor.id,'car_create','car',cid,'')]);return out({ok:true,id:cid},201)
}
const adminEdit=p.match(/^\/api\/admin\/listings\/([0-9a-f-]{36})\/edit$/);
if(adminEdit&&method==='POST'){
 
 const b=await body(req);if(!b||typeof b!=='object'||Array.isArray(b))return out({error:'Kërkesë e pavlefshme.'},400);
 const fields=[],values=[];
 if(Object.prototype.hasOwnProperty.call(b,'price')){const price=Number(b.price);if(!Number.isFinite(price)||price<=0||price>10000000)return out({error:'Çmimi nuk është valid.'},400);fields.push('price=?');values.push(price)}
 for(const [key,max] of [['description',2500],['phone',35],['brand',70],['model',70],['city',70],['fuel',40],['gear',40],['category',35],['customs',45]])if(Object.prototype.hasOwnProperty.call(b,key)){const value=str(b[key],max);if((['brand','model','city'].includes(key)&&!value)||(key==='phone'&&value.length<5))return out({error:'Numri i telefonit nuk është valid.'},400);fields.push(key+'=?');values.push(value)}
 for(const key of ['year','km'])if(Object.prototype.hasOwnProperty.call(b,key)){const n=Number(b[key]);if(!Number.isInteger(n)||(key==='year'&&(n<1950||n>new Date().getFullYear()+1))||(key==='km'&&(n<0||n>3000000)))return out({error:'Viti ose kilometrat nuk janë validë.'},400);fields.push(key+'=?');values.push(n)}
 if(Object.prototype.hasOwnProperty.call(b,'customs')&&!['','Me doganë të paguar','Pa doganë','Me regjistrim RKS'].includes(b.customs))return out({error:'Statusi i doganës nuk është valid.'},400);
 if(Object.prototype.hasOwnProperty.call(b,'category')&&!['','SUV','Sedan','Hatchback','Coupe','Karavan','Pickup','Minivan','Cabrio','Tjetër'].includes(b.category))return out({error:'Kategoria nuk është valide.'},400);
 if(!fields.length)return out({error:'Nuk ka ndryshime.'},400);
 const result=await env.DB.prepare('UPDATE as_cars SET '+fields.join(',')+" WHERE id=?").bind(...values,adminEdit[1]).run();
 if(result.meta?.changes)await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'car_edit','car',adminEdit[1],'').run();return result.meta?.changes?out({ok:true}):out({error:'Shpallja nuk u gjet.'},404);
}
const adminPhoto=p.match(/^\/api\/admin\/listings\/([0-9a-f-]{36})\/photo$/);
if(adminPhoto&&method==='POST'){
 if(!env.PHOTOS)return out({error:'Cloudflare R2 nuk është lidhur ende.'},503);
 const car=await env.DB.prepare('SELECT id,photo_key FROM as_cars WHERE id=? AND status=\'active\'').bind(adminPhoto[1]).first();if(!car)return out({error:'Shpallja nuk u gjet.'},404);
 const type=req.headers.get('content-type')||'';if(!['image/jpeg','image/png','image/webp'].includes(type))return out({error:'Përdor JPG, PNG ose WebP.'},415);
 const data=await req.arrayBuffer();if(data.byteLength>4*1024*1024||data.byteLength<100)return out({error:'Fotografia duhet të jetë deri në 4 MB.'},413);
 const bytes=new Uint8Array(data);const valid=type==='image/jpeg'?bytes[0]===255&&bytes[1]===216:type==='image/png'?bytes[0]===137&&bytes[1]===80:bytes[0]===82&&bytes[1]===73&&bytes[8]===87;
 if(!valid)return out({error:'Format i pavlefshëm.'},415);
 if(car.photo_key)await env.DB.prepare('INSERT INTO as_car_photos(id,car_id,photo_key,position) SELECT ?,?,?,0 WHERE NOT EXISTS (SELECT 1 FROM as_car_photos WHERE car_id=?)').bind(id(),car.id,car.photo_key,car.id).run();
 const count=await env.DB.prepare('SELECT COUNT(*) AS n,coalesce(MAX(position),-1)+1 AS next_position FROM as_car_photos WHERE car_id=?').bind(adminPhoto[1]).first();if(count.n>=10)return out({error:'Maksimumi është 10 fotografi.'},409);
 const key=`cars/${adminPhoto[1]}/${id()}`;await env.PHOTOS.put(key,data,{httpMetadata:{contentType:type}});
 try{await env.DB.prepare('INSERT INTO as_car_photos (id,car_id,photo_key,position) VALUES (?,?,?,?)').bind(id(),adminPhoto[1],key,count.next_position).run();if(count.n===0)await env.DB.prepare('UPDATE as_cars SET photo_key=? WHERE id=?').bind(key,adminPhoto[1]).run()}catch(e){await env.PHOTOS.delete(key);throw e}return out({ok:true,key,count:count.n+1});
}

 if(p==='/api/admin/system'&&method==='GET'){
 const check=await env.DB.prepare('SELECT 1 AS ok').first();return out({database:check?.ok===1,photos:!!env.PHOTOS,email:!!(env.RESEND_API_KEY&&env.MAIL_FROM),build:'seo-admin-account-2026-12-17'});}
 if(p==='/api/admin/export'&&method==='GET'){
 const kind=url.searchParams.get('kind'),offset=Math.max(0,Math.min(1000000,Math.trunc(Number(url.searchParams.get('offset'))||0)));const queries={cars:'SELECT id,user_id,brand,model,year,km,price,city,fuel,gear,category,customs,status,created_at FROM as_cars ORDER BY created_at,id LIMIT 501 OFFSET ?',users:'SELECT id,name,email,role,created_at FROM as_users ORDER BY created_at,id LIMIT 501 OFFSET ?'};if(!Object.hasOwn(queries,kind))return out({error:'Lloj eksporti i pavlefshëm.'},400);const result=await env.DB.prepare(queries[kind]).bind(offset).all();return out({rows:result.results.slice(0,500),hasMore:result.results.length>500});}
 if(p==='/api/admin/summary'&&method==='GET'){
  const [users,cars,dealers,active,sold]=await Promise.all([env.DB.prepare('SELECT COUNT(*) AS n FROM as_users').first(),env.DB.prepare('SELECT COUNT(*) AS n FROM as_cars').first(),env.DB.prepare("SELECT COUNT(*) AS n FROM as_users WHERE role='autosallon'").first(),env.DB.prepare("SELECT COUNT(*) AS n FROM as_cars WHERE status='active'").first(),env.DB.prepare("SELECT COUNT(*) AS n FROM as_cars WHERE status='sold'").first()]);return out({users:users.n,cars:cars.n,dealers:dealers.n,active:active.n,sold:sold.n});
 }
 if(p==='/api/admin/growth'&&method==='GET'){
  const [registrations,listings,roles,suspended]=await Promise.all([
   env.DB.prepare("SELECT substr(created_at,1,10) AS day,COUNT(*) AS n FROM as_users WHERE created_at >= datetime('now','-30 days') GROUP BY substr(created_at,1,10) ORDER BY day").all(),
   env.DB.prepare("SELECT substr(created_at,1,10) AS day,COUNT(*) AS n FROM as_cars WHERE created_at >= datetime('now','-30 days') GROUP BY substr(created_at,1,10) ORDER BY day").all(),
   env.DB.prepare('SELECT role,COUNT(*) AS n FROM as_users GROUP BY role').all(),
   env.DB.prepare('SELECT COUNT(*) AS n FROM as_admin_suspensions').first()
  ]);
  return out({registrations:registrations.results||[],listings:listings.results||[],roles:roles.results||[],suspended:Number(suspended?.n||0),period:'30 ditët e fundit'});
 }
 if(p==='/api/admin/users/preview'&&method==='GET'){
  const uid=url.searchParams.get('id');if(!/^[0-9a-f-]{36}$/.test(uid||''))return out({error:'ID e pavlefshme.'},400);
  const target=await env.DB.prepare('SELECT id,name,email,is_admin FROM as_users WHERE id=?').bind(uid).first();if(!target)return out({error:'Përdoruesi nuk ekziston.'},404);
  const c=await env.DB.prepare('SELECT COUNT(*) AS n FROM as_cars WHERE user_id=?').bind(uid).first();
  const photos=await env.DB.prepare('SELECT COUNT(*) AS n FROM as_car_photos p JOIN as_cars c ON c.id=p.car_id WHERE c.user_id=?').bind(uid).first();
  return out({user:{id:target.id,name:target.name,email:target.email,protected:!!target.is_admin||target.id===u.id},cars:Number(c?.n||0),photos:Number(photos?.n||0),note:'Vetëm parapamje. Asgjë nuk fshihet.'});
 }
 if(p==='/api/admin/audit'&&method==='GET'){
  const r=await env.DB.prepare('SELECT action,target_type,target_id,details,created_at FROM as_admin_audit ORDER BY id DESC LIMIT 100').all();return out({events:r.results||[]});
 }
 if(p==='/api/admin/users/delete'&&method==='POST'){
  const b=await body(req),id=String(b?.id||'');if(!/^[0-9a-f-]{36}$/.test(id)||b?.confirmation!=='FSHI')return out({error:'Shkruaj FSHI për konfirmim.'},400);
  const target=await env.DB.prepare('SELECT id,is_admin,email FROM as_users WHERE id=?').bind(id).first();if(!target)return out({error:'Përdoruesi nuk u gjet.'},404);
  if(target.is_admin||target.id===u.id)return out({error:'Administratori nuk mund të fshihet.'},403);
  const cars=await env.DB.prepare('SELECT id FROM as_cars WHERE user_id=?').bind(id).all();
  const carIds=(cars.results||[]).map(x=>x.id);
  const operations=[];
  for(const carId of carIds){operations.push(env.DB.prepare('DELETE FROM as_car_photos WHERE car_id=?').bind(carId));operations.push(env.DB.prepare('DELETE FROM as_favorites WHERE car_id=?').bind(carId));}
  operations.push(env.DB.prepare('DELETE FROM as_favorites WHERE user_id=?').bind(id));
  operations.push(env.DB.prepare('DELETE FROM as_sessions WHERE user_id=?').bind(id));
  operations.push(env.DB.prepare('DELETE FROM as_deletion_requests WHERE user_id=?').bind(id));
  operations.push(env.DB.prepare('DELETE FROM as_admin_suspensions WHERE user_id=?').bind(id));
  operations.push(env.DB.prepare('DELETE FROM as_dealer_order WHERE user_id=?').bind(id));
  operations.push(env.DB.prepare('DELETE FROM as_dealer_profiles WHERE user_id=?').bind(id));
  operations.push(env.DB.prepare('DELETE FROM as_cars WHERE user_id=?').bind(id));
  operations.push(env.DB.prepare('DELETE FROM as_users WHERE id=? AND is_admin=0').bind(id));
  operations.push(env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'user_delete','user',id,JSON.stringify({email:target.email,cars:carIds.length,photos:'R2 files preserved for safety'})));
  await env.DB.batch(operations);return out({ok:true,cars:carIds.length,note:'Fotografitë në R2 ruhen për siguri; pastrimi i tyre bëhet veçmas.'});
 }
 if(p==='/api/admin/promotions'&&method==='GET'){
  const r=await env.DB.prepare('SELECT * FROM as_admin_promotions ORDER BY position ASC,created_at DESC').all();return out({promotions:r.results||[]});
 }
 if(p==='/api/admin/promotions'&&method==='POST'){
  const b=await body(req),type=String(b?.type||''),id=String(b?.target_id||'');
  if(!['car','dealer'].includes(type)||!/^[0-9a-f-]{36}$/.test(id))return out({error:'Objektivi nuk është valid.'},400);
  const days=Number(b?.days),position=Number(b?.position);if(!Number.isInteger(days)||days<1||days>365||!Number.isInteger(position)||position<1||position>100)return out({error:'Afati ose pozicioni i pavlefshëm.'},400);
  const exists=type==='car'?await env.DB.prepare("SELECT id FROM as_cars WHERE id=? AND status='active'").bind(id).first():await env.DB.prepare("SELECT id FROM as_users WHERE id=? AND role='autosallon'").bind(id).first();if(!exists)return out({error:'Objektivi nuk ekziston ose nuk është aktiv.'},404);
  await env.DB.prepare("INSERT INTO as_admin_promotions(type,target_id,position,starts_at,ends_at,enabled) VALUES (?,?,?,datetime('now'),datetime('now',? || ' days'),1) ON CONFLICT(type,target_id) DO UPDATE SET position=excluded.position,starts_at=excluded.starts_at,ends_at=excluded.ends_at,enabled=1").bind(type,id,position,'+'+days).run();
  await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'promotion_set',type,id,JSON.stringify({days,position})).run();return out({ok:true});
 }
 if(p==='/api/admin/promotions/remove'&&method==='POST'){
  const b=await body(req);if(!['car','dealer'].includes(b?.type)||!/^[0-9a-f-]{36}$/.test(String(b?.target_id||'')))return out({error:'Të dhëna të pavlefshme.'},400);
  await env.DB.prepare('DELETE FROM as_admin_promotions WHERE type=? AND target_id=?').bind(b.type,b.target_id).run();
  await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'promotion_remove',b.type,b.target_id,'').run();return out({ok:true});
 }
 if(p==='/api/admin/banners'&&method==='GET'){
  const r=await env.DB.prepare('SELECT * FROM as_admin_banners ORDER BY position,created_at DESC').all();return out({banners:r.results||[]});
 }
 if(p==='/api/admin/banners'&&method==='POST'){
  const b=await body(req),title=str(b?.title,100),image=str(b?.image_url,500),link=str(b?.link_url,500),position=Number(b?.position||1);
  if(!title||!/^https:\/\//.test(image)||!/^https:\/\//.test(link)||!Number.isInteger(position)||position<1||position>20)return out({error:'Titulli, fotografia HTTPS, linku HTTPS dhe pozicioni janë të detyrueshme.'},400);
  const id=crypto.randomUUID();await env.DB.prepare('INSERT INTO as_admin_banners(id,title,image_url,link_url,position,enabled) VALUES (?,?,?,?,?,1)').bind(id,title,image,link,position).run();
  await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'banner_create','banner',id,title).run();return out({ok:true,id});
 }
 if(p==='/api/admin/banners/remove'&&method==='POST'){
  const b=await body(req);if(!/^[0-9a-f-]{36}$/.test(String(b?.id||'')))return out({error:'ID e pavlefshme.'},400);
  await env.DB.prepare('DELETE FROM as_admin_banners WHERE id=?').bind(b.id).run();await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'banner_remove','banner',b.id,'').run();return out({ok:true});
 }
 if(p==='/api/admin/users/search'&&method==='GET'){const q='%'+str(url.searchParams.get('q'),100)+'%',role=str(url.searchParams.get('role'),30),offset=Math.max(0,Math.min(100000,Math.trunc(Number(url.searchParams.get('offset'))||0)));const r=await env.DB.prepare("SELECT u.id,u.name,u.email,u.role,u.is_admin,u.created_at,CASE WHEN x.user_id IS NULL THEN 0 ELSE 1 END AS suspended FROM as_users u LEFT JOIN as_admin_suspensions x ON x.user_id=u.id WHERE (u.name||' '||u.email) LIKE ? AND (?='' OR u.role=?) ORDER BY u.created_at DESC,u.id DESC LIMIT 51 OFFSET ?").bind(q,role,role,offset).all();return out({users:r.results.slice(0,50),hasMore:r.results.length>50});}
 if(p==='/api/admin/users'&&method==='GET'){
  const r=await env.DB.prepare('SELECT u.id,u.name,u.email,u.role,u.is_admin,u.created_at,CASE WHEN x.user_id IS NULL THEN 0 ELSE 1 END AS suspended FROM as_users u LEFT JOIN as_admin_suspensions x ON x.user_id=u.id ORDER BY u.created_at DESC LIMIT 200').all();return out({users:r.results||[]});
 }
 if(p==='/api/admin/cars'&&method==='GET'){
  const r=await env.DB.prepare('SELECT c.id,c.brand,c.model,c.status,c.created_at,u.email FROM as_cars c JOIN as_users u ON u.id=c.user_id ORDER BY c.created_at DESC LIMIT 200').all();return out({cars:r.results||[]});
 }
 const userAction=p.match(/^\/api\/admin\/users\/([0-9a-f-]{36})\/suspension$/);
 if(userAction&&method==='POST'){
  const b=await body(req),uid=userAction[1];if(typeof b?.suspended!=='boolean')return out({error:'Vlerë e pavlefshme.'},400);
  const target=await env.DB.prepare('SELECT id,is_admin FROM as_users WHERE id=?').bind(uid).first();if(!target)return out({error:'Përdoruesi nuk ekziston.'},404);
  if(target.is_admin||uid===u.id)return out({error:'Llogaritë administratore janë të mbrojtura.'},403);
  if(b.suspended){await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO as_admin_suspensions(user_id) VALUES (?)').bind(uid),env.DB.prepare('DELETE FROM as_sessions WHERE user_id=?').bind(uid)]);}else await env.DB.prepare('DELETE FROM as_admin_suspensions WHERE user_id=?').bind(uid).run();
  await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,b.suspended?'user_suspend':'user_restore','user',uid,'').run();return out({ok:true});
 }
 const carMatch=p.match(/^\/api\/admin\/cars\/([0-9a-f-]{36})\/status$/);
 if(carMatch&&method==='POST'){
  const b=await body(req);if(!['active','deleted'].includes(b?.status))return out({error:'Status i pavlefshëm.'},400);
  const r=await env.DB.prepare('UPDATE as_cars SET status=? WHERE id=?').bind(b.status,carMatch[1]).run();await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'car_status','car',carMatch[1],b.status).run();return out({ok:true,changed:r.meta.changes});
 }
if(p==='/api/admin/dealers/order'&&method==='POST'){
 const b=await body(req);const ids=b?.ids;
 if(!Array.isArray(ids)||ids.length>200||new Set(ids).size!==ids.length||ids.some(x=>typeof x!=='string'||!/^[0-9a-f-]{36}$/.test(x)))return out({error:'Renditje e pavlefshme.'},400);
 const known=await env.DB.prepare("SELECT id FROM as_users WHERE role='autosallon'").all();const valid=new Set((known.results||[]).map(x=>x.id));if(ids.some(x=>!valid.has(x)))return out({error:'Autosallon i panjohur.'},400);
 await env.DB.batch(ids.map((id,i)=>env.DB.prepare('INSERT INTO as_dealer_order (user_id,position) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET position=excluded.position').bind(id,i+1)));
 await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'dealer_order','dealers','all',JSON.stringify(ids)).run();return out({ok:true});
}
if(p==='/api/admin/dealers'&&method==='GET'){
 const u=await user(req,env.DB);if(!u||u.is_admin!==1)return out({error:'Vetëm administratori.'},403);
 const r=await env.DB.prepare("SELECT u.id,u.name,COALESCE(p.featured,0) featured,ord.position FROM as_users u LEFT JOIN as_dealer_profiles p ON p.user_id=u.id LEFT JOIN as_dealer_order ord ON ord.user_id=u.id WHERE u.role='autosallon' ORDER BY CASE WHEN ord.position IS NULL THEN 1 ELSE 0 END,ord.position,u.name").all();return out({dealers:r.results||[]});
}
if(p==='/api/admin/dealers/featured'&&method==='POST'){
 const u=await user(req,env.DB);if(!u||u.is_admin!==1)return out({error:'Vetëm administratori.'},403);const b=await body(req);
 if(!/^[0-9a-f-]{36}$/.test(String(b?.id||'')))return out({error:'ID i pavlefshëm'},400);
 await env.DB.prepare("INSERT INTO as_dealer_profiles (user_id,slug,featured) SELECT id,lower(replace(name,' ','-'))||'-'||substr(id,1,6),? FROM as_users WHERE id=? AND role='autosallon' ON CONFLICT(user_id) DO UPDATE SET featured=excluded.featured").bind(b.featured?1:0,b.id).run();await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'dealer_featured','dealer',b.id,String(!!b.featured)).run();return out({ok:true});
}
if(p==='/api/admin/delete-requests'&&method==='GET'){
 const u=await user(req,env.DB);if(!u||u.is_admin!==1)return out({error:'Vetëm administratori.'},403);
 const r=await env.DB.prepare('SELECT r.user_id,r.created_at,u.name,u.email FROM as_deletion_requests r JOIN as_users u ON u.id=r.user_id ORDER BY r.created_at DESC').all();return out({requests:r.results||[]});
}
 return out({error:'Endpoint not found'},404);
}

if(p==='/api/account/profile'&&method==='POST'){const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);const b=await body(req),name=str(b?.name,80);if(name.length<2)return out({error:'Emri duhet të ketë të paktën 2 karaktere.'},400);await env.DB.prepare('UPDATE as_users SET name=? WHERE id=?').bind(name,u.id).run();return out({ok:true,user:{...u,name}});}
if(p==='/api/account/delete-request'&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 await env.DB.prepare('INSERT OR IGNORE INTO as_deletion_requests (user_id) VALUES (?)').bind(u.id).run();return out({ok:true,message:'Kërkesa u regjistrua.'});
}
if(p==='/api/favorites'&&method==='GET'){
 const u=await user(req,env.DB);if(!u)return out({ids:[]});
 const r=await env.DB.prepare('SELECT car_id FROM as_favorites WHERE user_id=?').bind(u.id).all();return out({ids:(r.results||[]).map(x=>x.car_id)});
}
if(p==='/api/favorites'&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);const b=await body(req);
 if(!/^[0-9a-f-]{36}$/.test(String(b?.carId||'')))return out({error:'Vetura nuk është valide.'},400);
 if(b.saved)await env.DB.prepare("INSERT OR IGNORE INTO as_favorites (user_id,car_id) SELECT ?,id FROM as_cars WHERE id=? AND status='active'").bind(u.id,b.carId).run();
 else await env.DB.prepare('DELETE FROM as_favorites WHERE user_id=? AND car_id=?').bind(u.id,b.carId).run();return out({ok:true});
}
// Buyer follows: stored per account; no private buyer information exposed to dealers.
if(p==='/api/dealer/followers'&&method==='GET'){
 const u=await user(req,env.DB);if(!u||u.role!=='autosallon')return out({error:'Vetëm autosallonet.'},403);
 const result=await env.DB.prepare('SELECT COUNT(*) AS count FROM as_dealer_follows WHERE dealer_id=?').bind(u.id).first();
 return out({count:Number(result?.count||0)});
}
if(p==='/api/follows'&&method==='GET'){
 const u=await user(req,env.DB);if(!u)return out({dealerIds:[],cars:[]});
 const r=await env.DB.prepare('SELECT dealer_id FROM as_dealer_follows WHERE user_id=? ORDER BY created_at DESC').bind(u.id).all();
 const ids=(r.results||[]).map(x=>x.dealer_id);
 const followed=await env.DB.prepare("SELECT u.id,u.name,p.slug,p.city,p.logo_url,(SELECT COUNT(*) FROM as_cars c WHERE c.user_id=u.id AND c.status='active') AS active_cars FROM as_dealer_follows f JOIN as_users u ON u.id=f.dealer_id LEFT JOIN as_dealer_profiles p ON p.user_id=u.id WHERE f.user_id=? ORDER BY f.created_at DESC").bind(u.id).all();
 const feed=await env.DB.prepare("SELECT c.id,c.brand,c.model,c.year,c.price,c.city,c.created_at,c.user_id AS dealer_id,u.name AS dealer_name FROM as_cars c JOIN as_dealer_follows f ON f.dealer_id=c.user_id JOIN as_users u ON u.id=c.user_id WHERE f.user_id=? AND c.status='active' ORDER BY c.created_at DESC,c.id DESC LIMIT 60").bind(u.id).all();
 return out({dealerIds:ids,dealers:followed.results||[],cars:feed.results||[]});
}
if(p==='/api/follows'&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 const b=await body(req);const dealerId=String(b?.dealerId||'');
 if(!/^[0-9a-f-]{36}$/.test(dealerId))return out({error:'Autosallon i pavlefshëm.'},400);
 if(b.follow===true){
  const r=await env.DB.prepare("INSERT OR IGNORE INTO as_dealer_follows (user_id,dealer_id) SELECT ?,id FROM as_users WHERE id=? AND role='autosallon' AND id<>?").bind(u.id,dealerId,u.id).run();
  const check=await env.DB.prepare('SELECT 1 AS ok FROM as_dealer_follows WHERE user_id=? AND dealer_id=?').bind(u.id,dealerId).first();
  if(!check)return out({error:'Autosalloni nuk u gjet.'},404);
 }else if(b.follow===false){await env.DB.prepare('DELETE FROM as_dealer_follows WHERE user_id=? AND dealer_id=?').bind(u.id,dealerId).run()}
 else return out({error:'Vlera follow duhet të jetë true ose false.'},400);
 return out({ok:true});
}
if(p==='/api/dealer/profile'&&method==='GET'){
 const u=await user(req,env.DB);if(!u||u.role!=='autosallon')return out({error:'Vetëm autosallonet.'},403);
 const profile=await env.DB.prepare('SELECT * FROM as_dealer_profiles WHERE user_id=?').bind(u.id).first();return out({profile:profile||{}});
}
// Autosallon branding: upload directly to R2, never trust arbitrary object keys from clients.
const brandingUpload=p.match(/^\/api\/dealer\/media\/(logo|cover)$/);
if(brandingUpload&&method==='POST'){
 const u=await user(req,env.DB);if(!u||u.role!=='autosallon')return out({error:'Vetëm autosallonet e kyçura.'},403);
 if(!env.PHOTOS)return out({error:'Cloudflare R2 nuk është lidhur.'},503);
 const kind=brandingUpload[1],type=(req.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
 if(!['image/jpeg','image/png','image/webp'].includes(type))return out({error:'Lejohen vetëm JPG, PNG ose WebP.'},415);
 const data=await req.arrayBuffer();if(data.byteLength<100||data.byteLength>4*1024*1024)return out({error:'Fotografia duhet të jetë 100 B deri 4 MB.'},413);
 const bytes=new Uint8Array(data);
 const valid=type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:type==='image/png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10:type==='image/webp'?bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80:false;
 if(!valid)return out({error:'Përmbajtja nuk përputhet me formatin e fotografisë.'},415);
 const previous=await env.DB.prepare(`SELECT ${kind}_url AS url FROM as_dealer_profiles WHERE user_id=?`).bind(u.id).first();
 const key=`dealers/${u.id}/${kind}/${id()}`;
 await env.PHOTOS.put(key,data,{httpMetadata:{contentType:type}});
 const mediaUrl=`/api/dealer/media/${u.id}/${kind}/${key.split('/').pop()}`;
 try{
  await env.DB.prepare(`INSERT INTO as_dealer_profiles (user_id,${kind}_url) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET ${kind}_url=excluded.${kind}_url`).bind(u.id,mediaUrl).run();
 }catch(e){await env.PHOTOS.delete(key);throw e}
 // Delete only the previous object belonging to this dealer and image type.
 // Never delete external URLs or objects owned by another account.
 const oldPrefix=`/api/dealer/media/${u.id}/${kind}/`;
 if(previous?.url?.startsWith(oldPrefix)){
  const oldId=previous.url.slice(oldPrefix.length);
  if(/^[0-9a-f-]{36}$/.test(oldId)){
   try{await env.PHOTOS.delete(`dealers/${u.id}/${kind}/${oldId}`)}catch(e){console.warn('Old branding cleanup failed',e)}
  }
 }
 return out({ok:true,url:mediaUrl});
}
const brandingGet=p.match(/^\/api\/dealer\/media\/([0-9a-f-]{36})\/(logo|cover)\/([0-9a-f-]{36})$/);
if(brandingGet&&method==='GET'){
 if(!env.PHOTOS)return out({error:'Fotografia nuk është e disponueshme.'},503);
 const [all,dealerId,kind,mediaId]=brandingGet;
 const expected=`/api/dealer/media/${dealerId}/${kind}/${mediaId}`;
 const row=await env.DB.prepare(`SELECT ${kind}_url AS url FROM as_dealer_profiles WHERE user_id=?`).bind(dealerId).first();
 if(row?.url!==expected)return out({error:'Fotografia nuk u gjet.'},404);
 const obj=await env.PHOTOS.get(`dealers/${dealerId}/${kind}/${mediaId}`);if(!obj)return out({error:'Fotografia nuk u gjet.'},404);
 return new Response(obj.body,{headers:{'content-type':obj.httpMetadata?.contentType||'image/jpeg','cache-control':'public, max-age=60','x-content-type-options':'nosniff'}});
}
if(p==='/api/dealer/profile'&&method==='POST'){
 const u=await user(req,env.DB);if(!u||u.role!=='autosallon')return out({error:'Vetëm autosallonet.'},403);const b=await body(req);if(!b)return out({error:'Kërkesë e pavlefshme.'},400);
 const slug=str(b.slug,65).toLowerCase();if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return out({error:'Linku lejon vetëm shkronja a-z, numra dhe vizë.'},400);
 const previous=await env.DB.prepare('SELECT logo_url,cover_url FROM as_dealer_profiles WHERE user_id=?').bind(u.id).first();const vals=[str(b.address,200),str(b.city,70),str(b.phone,35),str(b.whatsapp,35),str(b.hours,160),str(b.instagram,220),str(b.facebook,220),str(previous?.logo_url||'',300),str(previous?.cover_url||'',300)];
 for(const [index,x] of vals.slice(7).entries()){
  const kind=index===0?'logo':'cover';
  const ownR2=new RegExp('^/api/dealer/media/'+u.id+'/'+kind+'/[0-9a-f-]{36}$','i');
  if(x&&!/^https:\/\/[^\s]+$/i.test(x)&&!ownR2.test(x))return out({error:'Fotot duhet të jenë HTTPS ose fotografi të ngarkuara nga ky autosallon.'},400);
 }
 try{await env.DB.prepare(`INSERT INTO as_dealer_profiles (user_id,slug,address,city,phone,whatsapp,hours,instagram,facebook,logo_url,cover_url) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET slug=excluded.slug,address=excluded.address,city=excluded.city,phone=excluded.phone,whatsapp=excluded.whatsapp,hours=excluded.hours,instagram=excluded.instagram,facebook=excluded.facebook,logo_url=excluded.logo_url,cover_url=excluded.cover_url`).bind(u.id,slug,...vals).run()}
 catch(e){if(String(e).includes('UNIQUE'))return out({error:'Ky link përdoret nga një autosallon tjetër.'},409);throw e}return out({ok:true,slug});
}
// Public showroom lookup for shared links.
const dealerSlugMatch=p.match(/^\/api\/dealers\/slug\/([a-z0-9-]+)\/?$/i);
if(dealerSlugMatch&&method==='GET'){
 const key=dealerSlugMatch[1];
 const r=await env.DB.prepare("SELECT u.id,u.name,COUNT(c.id) AS car_count,p.slug,p.address,p.city,p.phone,p.whatsapp,p.hours,p.instagram,p.facebook,p.logo_url,p.cover_url,COALESCE(p.featured,0) featured FROM as_users u LEFT JOIN as_dealer_profiles p ON p.user_id=u.id LEFT JOIN as_cars c ON c.user_id=u.id AND c.status='active' WHERE u.role='autosallon' AND (lower(p.slug)=lower(?) OR u.id=?) GROUP BY u.id,u.name LIMIT 1").bind(key,key).first();
 if(!r)return out({error:'Autosalloni nuk u gjet.'},404);
 return out({dealer:r});
}
if(p==='/api/home/promotions'&&method==='GET'){
 const [promotions,banners]=await Promise.all([
  env.DB.prepare("SELECT p.type,p.target_id,p.position,p.ends_at,CASE WHEN p.type='car' THEN c.brand || ' ' || c.model ELSE u.name END AS title FROM as_admin_promotions p LEFT JOIN as_cars c ON p.type='car' AND c.id=p.target_id AND c.status='active' LEFT JOIN as_users u ON p.type='dealer' AND u.id=p.target_id AND u.role='autosallon' WHERE p.enabled=1 AND p.starts_at<=datetime('now') AND p.ends_at>datetime('now') AND ((p.type='car' AND c.id IS NOT NULL) OR (p.type='dealer' AND u.id IS NOT NULL)) ORDER BY p.position LIMIT 20").all(),
  env.DB.prepare('SELECT id,title,image_url,link_url,position FROM as_admin_banners WHERE enabled=1 ORDER BY position LIMIT 10').all()
 ]);return out({promotions:promotions.results||[],banners:banners.results||[]});
}
if(p==='/api/dealers'&&method==='GET'){
 // Parameterized search: matches partial names and cities, including mixed case.
 const q=str(url.searchParams.get('q'),80).trim();
 const city=str(url.searchParams.get('city'),70).trim();
 const sql="SELECT u.id,u.name,COUNT(c.id) AS car_count,p.slug,p.address,p.city,p.phone,p.whatsapp,p.hours,p.instagram,p.facebook,p.logo_url,p.cover_url,COALESCE(p.featured,0) featured FROM as_users u LEFT JOIN as_cars c ON c.user_id=u.id AND c.status='active' LEFT JOIN as_dealer_profiles p ON p.user_id=u.id LEFT JOIN as_dealer_order ord ON ord.user_id=u.id WHERE u.role='autosallon' AND (?='' OR instr(lower(u.name),lower(?))>0 OR instr(lower(COALESCE(p.city,'')),lower(?))>0) AND (?='' OR lower(COALESCE(p.city,''))=lower(?)) GROUP BY u.id,u.name ORDER BY CASE WHEN ord.position IS NULL THEN 1 ELSE 0 END,ord.position,featured DESC,car_count DESC,u.name ASC LIMIT 200";
 const r=await env.DB.prepare(sql).bind(q,q,q,city,city).all();return out({dealers:r.results||[]});
}
async function attachPhotos(rows){if(!rows.length)return rows;const ids=rows.map(x=>x.id);const marks=ids.map(()=>'?').join(',');const found=await env.DB.prepare(`SELECT car_id,photo_key FROM as_car_photos WHERE car_id IN (${marks}) ORDER BY position ASC,created_at ASC,id ASC`).bind(...ids).all();const by=new Map();for(const x of found.results||[]){if(!by.has(x.car_id))by.set(x.car_id,[]);by.get(x.car_id).push(x.photo_key)}return rows.map(r=>({...r,photos:by.get(r.id)|| (r.photo_key?[r.photo_key]:[])}))}
if(method==='GET'&&/^\/api\/cars\/[0-9a-f-]{36}$/.test(p)){
 const carId=p.split('/')[3];
 const r=await env.DB.prepare("SELECT c.*,u.name AS seller FROM as_cars c JOIN as_users u ON u.id=c.user_id WHERE c.id=? AND c.status='active'").bind(carId).first();
 if(!r)return out({error:'Vetura nuk u gjet.'},404);
 return out({car:safeCar((await attachPhotos([r]))[0])});
}
if(p==='/api/cars'&&method==='GET'){
 const rawLimit=Number(url.searchParams.get('limit'));const rawOffset=Number(url.searchParams.get('offset'));const limit=Number.isFinite(rawLimit)&&rawLimit>0?Math.min(500,Math.max(1,Math.trunc(rawLimit))):48;const offset=Number.isFinite(rawOffset)&&rawOffset>=0?Math.min(100000,Math.trunc(rawOffset)):0;let sql='SELECT c.*,u.name AS seller FROM as_cars c JOIN as_users u ON c.user_id=u.id WHERE c.status=\'active\'';const args=[];
 const dealer=str(url.searchParams.get('dealer'),36);if(dealer&&/^[0-9a-f-]{36}$/.test(dealer)){sql+=' AND c.user_id=?';args.push(dealer)}for(const k of ['brand','model','city','fuel','gear','category','customs']){const v=str(url.searchParams.get(k),70);if(v){sql+=` AND c.${k}=?`;args.push(v)}}for(const [key,op] of [['minPrice','>='],['maxPrice','<='],['minYear','>='],['maxYear','<='],['minKm','>='],['maxKm','<=']]){const val=url.searchParams.get(key);if(val!==null&&val!==''&&Number.isFinite(Number(val))){sql+=' AND c.'+({minPrice:'price',maxPrice:'price',minYear:'year',maxYear:'year',minKm:'km',maxKm:'km'}[key])+op+'?';args.push(Number(val))}}const sortMap={newest:'c.created_at DESC',price_asc:'c.price ASC, c.created_at DESC',price_desc:'c.price DESC, c.created_at DESC',year_desc:'c.year DESC, c.created_at DESC',year_asc:'c.year ASC, c.created_at DESC',km_asc:'c.km ASC, c.created_at DESC',km_desc:'c.km DESC, c.created_at DESC'};const sort=url.searchParams.get('sort')||'newest';sql+=' ORDER BY '+(dealer?'c.pinned DESC, ':'')+(sortMap[sort]||sortMap.newest)+', c.id DESC LIMIT ? OFFSET ?';args.push(limit+1,offset);
 const result=await env.DB.prepare(sql).bind(...args).all();const rows=result.results||[];const hasMore=rows.length>limit;return out({cars:(await attachPhotos(rows.slice(0,limit))).map(safeCar),hasMore,nextOffset:offset+Math.min(rows.length,limit)});
}
// Showroom owners can pin at most three active cars.
const pinMatch=p.match(/^\/api\/cars\/([0-9a-f-]{36})\/pin$/);
if(pinMatch&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 if(u.role!=='autosallon')return out({error:'Vetëm autosallonet mund të fiksojnë vetura.'},403);
 const b=await body(req);if(!b||typeof b.pinned!=='boolean')return out({error:'Zgjedh pinned true ose false.'},400);
 const car=await env.DB.prepare("SELECT id,status FROM as_cars WHERE id=? AND user_id=?").bind(pinMatch[1],u.id).first();
 if(!car)return out({error:'Vetura nuk u gjet.'},404);
 if(b.pinned&&car.status!=='active')return out({error:'Vetëm veturat aktive mund të fiksohen.'},409);
 if(b.pinned){
  const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM as_cars WHERE user_id=? AND pinned=1 AND status='active' AND id<>?").bind(u.id,car.id).first();
  if(Number(count?.n||0)>=3)return out({error:'Mund të fiksosh maksimumi 3 vetura.'},409);
 }
 await env.DB.prepare('UPDATE as_cars SET pinned=? WHERE id=? AND user_id=?').bind(b.pinned?1:0,car.id,u.id).run();
 return out({ok:true,pinned:b.pinned});
}
if(p==='/api/cars/mine'&&method==='GET'){const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);await asListingStatsSchema(env.DB);const r=await env.DB.prepare("SELECT c.*,u.name AS seller,coalesce(st.views,0) AS views,coalesce(st.contacts,0) AS contacts FROM as_cars c JOIN as_users u ON u.id=c.user_id LEFT JOIN as_listing_stats st ON st.car_id=c.id WHERE c.user_id=? AND c.status IN ('active','sold') ORDER BY c.created_at DESC").bind(u.id).all();return out({cars:(await attachPhotos(r.results||[])).map(x=>({...safeCar(x),views:Number(x.views||0),contacts:Number(x.contacts||0)}))})}
if(p==='/api/cars'&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);const b=await body(req);if(!b)return out({error:'Invalid request'},400);
 const brand=str(b.brand,70),model=str(b.model,70),city=str(b.city,70),year=Number(b.year),km=Number(b.km),price=Number(b.price),phone=str(b.phone,35),fuel=str(b.fuel,40),gear=str(b.gear,40),description=str(b.description,2500);
 if(!brand||!model||!city||!phone||!Number.isInteger(year)||year<1950||year>new Date().getFullYear()+1||!Number.isInteger(km)||km<0||km>3000000||!Number.isFinite(price)||price<=0||price>10000000)return out({error:'Kontrollo të dhënat e veturës.'},400);
 const category=str(b.category,35),customs=str(b.customs,45);
 if(!['','SUV','Sedan','Hatchback','Coupe','Karavan','Pickup','Minivan','Cabrio','Tjetër'].includes(category)||!['','Me doganë të paguar','Pa doganë','Me regjistrim RKS'].includes(customs))return out({error:'Kategori ose status dogane i pavlefshëm.'},400);
 const dup=await env.DB.prepare("SELECT id FROM as_cars WHERE user_id=? AND lower(brand)=lower(?) AND lower(model)=lower(?) AND year=? AND km=? AND price=? AND status='active' LIMIT 1").bind(u.id,brand,model,year,km,price).first();if(dup)return out({error:'Kjo veturë duket se është publikuar tashmë në llogarinë tënde.'},409);
 const cid=id();await env.DB.prepare('INSERT INTO as_cars (id,user_id,brand,model,year,km,price,city,fuel,gear,phone,description,category,customs) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(cid,u.id,brand,model,year,km,price,city,fuel,gear,phone,description,category,customs).run();return out({ok:true,id:cid},201)
}
// Owner-controlled sale status. Never deletes a listing or its photos.
const ownStatus=p.match(/^\/api\/cars\/([0-9a-f-]{36})\/status$/);
if(ownStatus&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 const b=await body(req);if(!b||!['active','sold'].includes(b.status))return out({error:'Status i pavlefshëm.'},400);
 const result=await env.DB.prepare("UPDATE as_cars SET status=? WHERE id=? AND user_id=? AND status IN ('active','sold')").bind(b.status,ownStatus[1],u.id).run();
 return result.meta?.changes?out({ok:true,status:b.status}):out({error:'Shpallja nuk u gjet.'},404);
}
// Owner-only quick edit, with strict price validation and bounded text.
const ownEdit=p.match(/^\/api\/cars\/([0-9a-f-]{36})\/edit$/);
if(ownEdit&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 const b=await body(req);if(!b||typeof b!=='object'||Array.isArray(b))return out({error:'Kërkesë e pavlefshme.'},400);
 const fields=[],values=[];
 if(Object.prototype.hasOwnProperty.call(b,'price')){const price=Number(b.price);if(!Number.isFinite(price)||price<=0||price>10000000)return out({error:'Çmimi nuk është valid.'},400);fields.push('price=?');values.push(price)}
 for(const [key,max] of [['description',2500],['phone',35],['brand',70],['model',70],['city',70],['fuel',40],['gear',40],['category',35],['customs',45]])if(Object.prototype.hasOwnProperty.call(b,key)){const value=str(b[key],max);if(key==='phone'&&value.length<5)return out({error:'Numri i telefonit nuk është valid.'},400);fields.push(key+'=?');values.push(value)}
 for(const key of ['year','km'])if(Object.prototype.hasOwnProperty.call(b,key)){const n=Number(b[key]);if(!Number.isInteger(n)||(key==='year'&&(n<1950||n>new Date().getFullYear()+1))||(key==='km'&&(n<0||n>3000000)))return out({error:'Viti ose kilometrat nuk janë validë.'},400);fields.push(key+'=?');values.push(n)}
 if(Object.prototype.hasOwnProperty.call(b,'customs')&&!['','Me doganë të paguar','Pa doganë','Me regjistrim RKS'].includes(b.customs))return out({error:'Statusi i doganës nuk është valid.'},400);
 if(Object.prototype.hasOwnProperty.call(b,'category')&&!['','SUV','Sedan','Hatchback','Coupe','Karavan','Pickup','Minivan','Cabrio','Tjetër'].includes(b.category))return out({error:'Kategoria nuk është valide.'},400);
 if(!fields.length)return out({error:'Nuk ka ndryshime.'},400);
 const result=await env.DB.prepare('UPDATE as_cars SET '+fields.join(',')+" WHERE id=? AND user_id=? AND status IN ('active','sold')").bind(...values,ownEdit[1],u.id).run();
 return result.meta?.changes?out({ok:true}):out({error:'Shpallja nuk u gjet.'},404);
}
const m=p.match(/^\/api\/cars\/([0-9a-f-]{36})$/);if(m&&method==='DELETE'){const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);const r=await env.DB.prepare('UPDATE as_cars SET status=\'deleted\' WHERE id=? AND user_id=?').bind(m[1],u.id).run();return out({ok:true,changed:r.meta.changes})}
const mainPhoto=p.match(/^\/api\/cars\/([0-9a-f-]{36})\/main-photo$/);
if(mainPhoto&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 const b=await body(req),position=Number(b?.position);if(!Number.isInteger(position)||position<0||position>9)return out({error:'Fotografi e pavlefshme.'},400);
 const own=await env.DB.prepare("SELECT id FROM as_cars WHERE id=? AND user_id=? AND status='active'").bind(mainPhoto[1],u.id).first();if(!own)return out({error:'Shpallja nuk u gjet.'},404);
 const pics=await env.DB.prepare('SELECT photo_key FROM as_car_photos WHERE car_id=? ORDER BY position ASC,created_at ASC,id ASC').bind(mainPhoto[1]).all();const keys=(pics.results||[]).map(x=>x.photo_key);if(!keys[position])return out({error:'Fotografia nuk u gjet.'},404);
 // Reorder positions so the selected photo becomes first, including the image used by cards.
 const updates=keys.map((key,i)=>env.DB.prepare('UPDATE as_car_photos SET position=? WHERE car_id=? AND photo_key=?').bind(i===position?-1:i+1,mainPhoto[1],key));
 await env.DB.batch(updates);await env.DB.prepare('UPDATE as_cars SET photo_key=? WHERE id=?').bind(keys[position],mainPhoto[1]).run();return out({ok:true});
}
const pm=p.match(/^\/api\/cars\/([0-9a-f-]{36})\/photo$/);
if(pm&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);if(!env.PHOTOS)return out({error:'Cloudflare R2 nuk është lidhur ende.'},503);
 const car=await env.DB.prepare('SELECT id,photo_key FROM as_cars WHERE id=? AND user_id=? AND status=\'active\'').bind(pm[1],u.id).first();if(!car)return out({error:'Shpallja nuk u gjet.'},404);
 const type=req.headers.get('content-type')||'';if(!['image/jpeg','image/png','image/webp'].includes(type))return out({error:'Përdor JPG, PNG ose WebP.'},415);
 const data=await req.arrayBuffer();if(data.byteLength>4*1024*1024||data.byteLength<100)return out({error:'Fotografia duhet të jetë deri në 4 MB.'},413);
 const bytes=new Uint8Array(data);const valid=type==='image/jpeg'?bytes[0]===255&&bytes[1]===216:type==='image/png'?bytes[0]===137&&bytes[1]===80:bytes[0]===82&&bytes[1]===73&&bytes[8]===87;
 if(!valid)return out({error:'Format i pavlefshëm.'},415);
 if(car.photo_key)await env.DB.prepare('INSERT INTO as_car_photos(id,car_id,photo_key,position) SELECT ?,?,?,0 WHERE NOT EXISTS (SELECT 1 FROM as_car_photos WHERE car_id=?)').bind(id(),car.id,car.photo_key,car.id).run();
 const count=await env.DB.prepare('SELECT COUNT(*) AS n,coalesce(MAX(position),-1)+1 AS next_position FROM as_car_photos WHERE car_id=?').bind(pm[1]).first();if(count.n>=10)return out({error:'Maksimumi është 10 fotografi.'},409);
 const key=`cars/${pm[1]}/${id()}`;await env.PHOTOS.put(key,data,{httpMetadata:{contentType:type}});
 try{await env.DB.prepare('INSERT INTO as_car_photos (id,car_id,photo_key,position) VALUES (?,?,?,?)').bind(id(),pm[1],key,count.next_position).run();if(count.n===0)await env.DB.prepare('UPDATE as_cars SET photo_key=? WHERE id=?').bind(key,pm[1]).run()}catch(e){await env.PHOTOS.delete(key);throw e}return out({ok:true,key,count:count.n+1});
}
const photo=p.match(/^\/api\/photos\/([0-9a-f-]{36})(?:\/([0-9]))?$/);if(photo&&method==='GET'){
 if(!env.PHOTOS)return out({error:'Photos unavailable'},503);const car=await env.DB.prepare("SELECT id,photo_key FROM as_cars WHERE id=? AND status IN ('active','sold')").bind(photo[1]).first();if(!car)return out({error:'Photo missing'},404);
 const index=Number(photo[2]||0);const pic=await env.DB.prepare('SELECT photo_key FROM as_car_photos WHERE car_id=? ORDER BY position ASC,created_at ASC,id ASC LIMIT 1 OFFSET ?').bind(photo[1],index).first();const key=pic?.photo_key||(index===0?car.photo_key:null);if(!key)return out({error:'Photo missing'},404);const obj=await env.PHOTOS.get(key);if(!obj)return out({error:'Photo missing'},404);return new Response(obj.body,{headers:{'content-type':obj.httpMetadata?.contentType||'image/jpeg','cache-control':'public, max-age=60','x-content-type-options':'nosniff','referrer-policy':'strict-origin-when-cross-origin'}})
}
return out({error:'Endpoint not found'},404);
}catch(e){console.error('AutoShitje API error:',e);return out({error:'Server error. Kontrollo log-et.'},500)}
}};
