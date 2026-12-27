const H={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'strict-origin-when-cross-origin'};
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
const listingLabel=r=>str(r.title,100)||[r.brand,r.model].filter(Boolean).join(' ').trim();
const safeCar=r=>({id:r.id,public_path:r.public_path,title:str(r.title,100),brand:r.brand,model:r.model,year:r.year,km:r.km,price:r.price,city:r.city,fuel:r.fuel,gear:r.gear,description:r.description,phone:r.phone,photo_key:r.photo_key,photos:r.photos||[],created_at:r.created_at,seller:r.seller_role==='autosallon'&&!Number(r.seller_is_admin)?r.seller:'Person privat',seller_id:r.user_id,dealer_verified:r.seller_role==='autosallon'&&!Number(r.seller_is_admin)&&Number(r.dealer_verified)===1,category:r.category||"",customs:r.customs||"",status:r.status||"active",pinned:Number(r.pinned||0)===1});
// Email authentication. New accounts are immediately usable; email verification is optional.
// Pending registrations remain readable for compatibility with earlier signup links.
const MAIL_SCHEMA=[
 'CREATE TABLE IF NOT EXISTS as_pending_registration (email TEXT PRIMARY KEY,id TEXT UNIQUE NOT NULL,name TEXT NOT NULL,role TEXT NOT NULL,password_hash TEXT NOT NULL,salt TEXT NOT NULL,token_hash TEXT UNIQUE NOT NULL,expires_at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS as_verified_email (user_id TEXT PRIMARY KEY REFERENCES as_users(id) ON DELETE CASCADE,email TEXT NOT NULL,verified_at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS as_email_tokens (user_id TEXT NOT NULL REFERENCES as_users(id) ON DELETE CASCADE,purpose TEXT NOT NULL,email TEXT NOT NULL,token_hash TEXT UNIQUE NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(user_id,purpose))',
 'CREATE TABLE IF NOT EXISTS as_mail_limits (k TEXT PRIMARY KEY,n INTEGER NOT NULL,expires_at INTEGER NOT NULL)'
];
async function mailSchema(db){await db.batch(MAIL_SCHEMA.map(q=>db.prepare(q)))}
const mailAddress=v=>typeof v==='string'?v.trim().toLowerCase().slice(0,254):'';
const validMail=v=>/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(v);
const mailToken=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const mailConfigured=env=>typeof env.RESEND_API_KEY==='string'&&env.RESEND_API_KEY.startsWith('re_');
const mailUnavailable=()=>out({error:'Dërgimi i emailave përkohësisht nuk është i disponueshëm. Provo më vonë.'},503);
const invalidLink=()=>out({error:'Linku është i pavlefshëm, i përdorur ose ka skaduar. Kërko një link të ri.'},400);
const genericMail=()=>out({ok:true,message:'Nëse adresa ka një llogari ose regjistrim të përshtatshëm, do të marrësh një email. Kontrollo edhe Spam.'});
async function mailCounter(db,key,windowMs,max){const now=Date.now(),bucket=Math.floor(now/windowMs),expires=(bucket+1)*windowMs;const r=await db.prepare('INSERT INTO as_mail_limits(k,n,expires_at) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET n=n+1 RETURNING n').bind(await sha(key+'|'+bucket),expires).first();return Number(r?.n||0)<=max}
async function mailAllowed(req,db,email){await db.prepare('DELETE FROM as_mail_limits WHERE expires_at<=?').bind(Date.now()).run();const ip=req.headers.get('CF-Connecting-IP')||'unknown';if(!await mailCounter(db,'send-ip:'+ip,3600000,20))return false;if(!await mailCounter(db,'send-email:'+email,3600000,4))return false;return true}
async function sendAccountMail(env,email,kind,token){
 if(!await mailCounter(env.DB,'send-global',86400000,90))return false;
 const verify=kind!=='reset',subject=verify?'Konfirmo adresën e emailit | AutoShitje':'Rikthe fjalëkalimin | AutoShitje',heading=verify?'Konfirmo emailin tënd':'Vendos një fjalëkalim të ri',action=verify?'Konfirmo emailin':'Rikthe fjalëkalimin',expiry=verify?'24 orë':'30 minuta';
 const link='https://autoshitje.com'+(verify?'/verify-email.html':'/reset-password.html')+'#token='+token;
 const intro=verify?'Për të konfirmuar adresën e emailit, hape linkun dhe konfirmo fjalëkalimin që ke zgjedhur.':'Kemi marrë një kërkesë për rikuperimin e fjalëkalimit. Hape linkun për të zgjedhur një fjalëkalim të ri.';
 const note='Nëse nuk e ke kërkuar këtë veprim, mund ta injorosh këtë email. Mos e shpërnda linkun.';
 const text=['Përshëndetje!',heading,intro,link,'Linku vlen '+expiry+'.',note,'AutoShitje.com'].join('\n\n');
 const html=`<!doctype html><html lang="sq"><body style="margin:0;background:#f1f2f5;font-family:Arial,sans-serif;color:#161820"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f2f5"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border:1px solid #dddfe5;border-radius:16px;overflow:hidden"><tr><td style="padding:24px 30px;background:#101218;border-bottom:4px solid #df1738"><span style="font-size:29px;font-weight:bold;color:#fff;letter-spacing:-1px">Auto<span style="color:#ef2545">Shitje</span></span><br><span style="font-size:11px;color:#c3c6cf;letter-spacing:2px">KREJT VETURAT. NË NJË VEND.</span></td></tr><tr><td style="padding:30px"><div style="color:#b71933;font-size:11px;font-weight:bold;letter-spacing:1.4px">SIGURIA E LLOGARISË</div><h1 style="font-size:26px;line-height:1.2;margin:12px 0 16px">${heading}</h1><p style="font-size:15px;line-height:1.65;color:#444b58">Përshëndetje!</p><p style="font-size:15px;line-height:1.65;color:#444b58">${intro}</p><table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#cf1535" style="border-radius:9px"><a href="${link}" style="display:inline-block;padding:15px 22px;color:#fff;font-weight:bold;text-decoration:none;font-size:16px">${action} &rarr;</a></td></tr></table><p style="font-size:13px;color:#535967;margin:18px 0">Ky link është njëpërdorimësh dhe vlen <strong>${expiry}</strong>.</p><p style="font-size:13px;color:#535967">Nëse butoni nuk funksionon, kopjo këtë link:</p><p style="font-size:12px;line-height:1.5;word-break:break-all;overflow-wrap:anywhere"><a href="${link}" style="color:#b71933">${link}</a></p><hr style="border:0;border-top:1px solid #e5e7eb;margin:24px 0"><p style="font-size:13px;line-height:1.6;color:#535967">${note}</p></td></tr><tr><td style="padding:20px 30px;background:#f7f7f9;color:#616775;font-size:12px">AutoShitje.com · Email automatik i sigurisë.<br>Ju lutemi mos iu përgjigjni këtij emaili.</td></tr></table></td></tr></table></body></html>`;
 try{const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.MAIL_FROM||'AutoShitje <noreply@autoshitje.com>',to:[email],subject,text,html})});if(!r.ok)console.warn('Resend HTTP status',r.status);return r.ok}catch(e){console.warn('Resend connection failed');return false}
}
async function emailVerified(db,userId,email){const row=await db.prepare('SELECT verified_at FROM as_verified_email WHERE user_id=? AND email=?').bind(userId,email).first();return !!row}
async function issueExistingToken(env,row,purpose){const token=mailToken(),digest=await sha(token),expiry=Date.now()+(purpose==='reset'?1800000:86400000);await env.DB.prepare('INSERT INTO as_email_tokens(user_id,purpose,email,token_hash,expires_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,purpose) DO UPDATE SET email=excluded.email,token_hash=excluded.token_hash,expires_at=excluded.expires_at').bind(row.id,purpose,row.email,digest,expiry).run();const ok=await sendAccountMail(env,row.email,purpose,token);if(!ok)await env.DB.prepare('DELETE FROM as_email_tokens WHERE token_hash=?').bind(digest).run();return ok}
async function mailAction(req,env,p){const db=env.DB;await mailSchema(db);const b=await body(req);if(!b)return out({error:'Kërkesë e pavlefshme.'},400);
 if(p.endsWith('/forgot-password')){
  if(!mailConfigured(env))return mailUnavailable();const email=mailAddress(b.email);if(!validMail(email))return out({error:'Vendos një email të vlefshëm.'},400);if(!await mailAllowed(req,db,email))return genericMail();const row=await db.prepare('SELECT id,email,is_admin FROM as_users WHERE email=?').bind(email).first();
  if(row&&(!row.is_admin||await emailVerified(db,row.id,row.email)))await issueExistingToken(env,row,'reset');return genericMail();
 }
 if(p.endsWith('/resend-verification')){
  const u=await user(req,db);if(!u)return out({error:'Kyçu në llogarinë tënde për të verifikuar emailin.'},401);
  if(b.email&&mailAddress(b.email)!==u.email)return out({error:'Mund ta verifikosh vetëm emailin e llogarisë tënde.'},403);
  if(await emailVerified(db,u.id,u.email))return out({ok:true,message:'Emaili yt është tashmë i verifikuar.'});
  if(!mailConfigured(env))return mailUnavailable();if(!await mailAllowed(req,db,u.email))return out({error:'Shumë kërkesa. Provo më vonë.'},429);
  if(!await issueExistingToken(env,u,'verify'))return mailUnavailable();return out({ok:true,message:'Linku i verifikimit u dërgua. Kontrollo emailin dhe Spam.'});
 }
 const token=typeof b.token==='string'?b.token:'';if(!/^[a-f0-9]{64}$/.test(token))return invalidLink();const ip=req.headers.get('CF-Connecting-IP')||'unknown';if(!await mailCounter(db,'consume-ip:'+ip,3600000,40)||!await mailCounter(db,'consume-token:'+token,3600000,10))return out({error:'Shumë tentativa. Provo më vonë.'},429);const digest=await sha(token),pass=typeof b.password==='string'?b.password:'';if(pass.length<8||pass.length>128)return out({error:'Fjalëkalimi duhet të ketë 8–128 karaktere.'},400);
 if(p.endsWith('/verify-email')){
  const pending=await db.prepare('SELECT * FROM as_pending_registration WHERE token_hash=? AND expires_at>?').bind(digest,Date.now()).first();
  if(pending){if(await hash(pass,pending.salt)!==pending.password_hash)return out({error:'Fjalëkalimi i regjistrimit nuk përputhet.'},400);const now=Date.now();const r=await db.batch([db.prepare('INSERT OR IGNORE INTO as_users(id,name,email,password_hash,salt,role) SELECT id,name,email,password_hash,salt,role FROM as_pending_registration WHERE token_hash=? AND expires_at>? AND password_hash=?').bind(digest,now,pending.password_hash),db.prepare('INSERT OR IGNORE INTO as_verified_email(user_id,email,verified_at) SELECT u.id,u.email,? FROM as_users u JOIN as_pending_registration p ON p.id=u.id AND p.email=u.email WHERE p.token_hash=? AND p.expires_at>? AND p.password_hash=?').bind(now,digest,now,pending.password_hash),db.prepare('DELETE FROM as_pending_registration WHERE token_hash=? AND EXISTS(SELECT 1 FROM as_verified_email v WHERE v.user_id=as_pending_registration.id AND v.email=as_pending_registration.email)').bind(digest)]);return r[0].meta.changes===1?out({ok:true}):invalidLink()}
  const row=await db.prepare("SELECT u.id,u.email,u.password_hash,u.salt FROM as_email_tokens t JOIN as_users u ON u.id=t.user_id AND u.email=t.email WHERE t.token_hash=? AND t.purpose='verify' AND t.expires_at>?").bind(digest,Date.now()).first();if(!row)return invalidLink();if(await hash(pass,row.salt)!==row.password_hash)return out({error:'Fjalëkalimi aktual nuk përputhet.'},400);const now=Date.now();const r=await db.batch([db.prepare("INSERT INTO as_verified_email(user_id,email,verified_at) SELECT u.id,u.email,? FROM as_email_tokens t JOIN as_users u ON u.id=t.user_id AND u.email=t.email WHERE t.token_hash=? AND t.purpose='verify' AND t.expires_at>? AND u.password_hash=? ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,verified_at=excluded.verified_at").bind(now,digest,now,row.password_hash),db.prepare("DELETE FROM as_email_tokens WHERE token_hash=? AND purpose='verify' AND EXISTS(SELECT 1 FROM as_verified_email v WHERE v.user_id=as_email_tokens.user_id AND v.email=as_email_tokens.email)").bind(digest)]);return r[0].meta.changes===1?out({ok:true}):invalidLink();
 }
 if(p.endsWith('/reset-password')){
  const row=await db.prepare("SELECT u.id,u.email FROM as_email_tokens t JOIN as_users u ON u.id=t.user_id AND u.email=t.email WHERE t.token_hash=? AND t.purpose='reset' AND t.expires_at>?").bind(digest,Date.now()).first();if(!row)return invalidLink();const salt=hex(crypto.getRandomValues(new Uint8Array(16))),pw=await hash(pass,salt),now=Date.now();const valid="SELECT user_id FROM as_email_tokens WHERE token_hash=? AND purpose='reset' AND expires_at>? AND user_id=? AND email=?";const args=[digest,now,row.id,row.email];const r=await db.batch([db.prepare('UPDATE as_users SET password_hash=?,salt=? WHERE email=? AND id IN ('+valid+')').bind(pw,salt,row.email,...args),db.prepare('INSERT INTO as_verified_email(user_id,email,verified_at) SELECT id,email,? FROM as_users WHERE email=? AND id IN ('+valid+') ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,verified_at=excluded.verified_at').bind(now,row.email,...args),db.prepare('DELETE FROM as_sessions WHERE user_id IN ('+valid+')').bind(...args),db.prepare("DELETE FROM as_email_tokens WHERE user_id=? AND purpose='verify' AND user_id IN ("+valid+')').bind(row.id,...args),db.prepare("DELETE FROM as_email_tokens WHERE token_hash=? AND purpose='reset'").bind(digest)]);return r[0].meta.changes===1?out({ok:true},200,{'set-cookie':sessionCookie('',0)}):invalidLink();
 }
 return out({error:'Nuk u gjet.'},404);
}

// Enhanced duplicate detection is used only by the admin import endpoint.
const duplicateText=v=>String(v??'').trim().toLowerCase().replace(/š/g,'s').replace(/[\s.\-]/g,'');
const duplicateTextSQL=col=>[' ','-','.',"char(9)","char(10)","char(13)"].reduce((expr,x)=>"replace("+expr+","+(x.startsWith('char(')?x:"'"+x+"'")+",'')","lower(replace(replace(COALESCE("+col+",''),'Š','s'),'š','s'))");
const duplicateBrand=v=>{const n=duplicateText(v);return n==='vw'?'volkswagen':n==='mercedesbenz'?'mercedes':n};
const duplicateBrandSQL=col=>{const n=duplicateTextSQL(col);return "(CASE "+n+" WHEN 'vw' THEN 'volkswagen' WHEN 'mercedesbenz' THEN 'mercedes' ELSE "+n+" END)"};
// Search-only normalization. Never rewrite stored vehicle titles or duplicate checks.
const filterBrandAliases={vw:'Volkswagen',volkswagen:'Volkswagen',mercedes:'Mercedes',mercedesbenz:'Mercedes',benz:'Mercedes',landrover:'Land Rover',rangerover:'Land Rover',skoda:'Skoda',citroen:'Citroën',bmw:'BMW',audi:'Audi'};
const filterWords=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/ +/g,' ');
const filterBrandKey=v=>filterWords(v).replace(/ /g,'');
const filterBrandLabel=v=>Object.hasOwn(filterBrandAliases,filterBrandKey(v))?filterBrandAliases[filterBrandKey(v)]:String(v??'').trim();
const filterBrandValue=v=>filterBrandKey(filterBrandLabel(v));
const filterNormalizedSQL=col=>[['Š','s'],['š','s'],['Ë','e'],['ë','e'],['É','e'],['é','e'],['Ç','c'],['ç','c']].reduce((expr,[from,to])=>"replace("+expr+",'"+from+"','"+to+"')","lower(COALESCE("+col+",''))");
const filterModelSQL=col=>['-','/','_','.',',','(',')',"'","char(9)","char(10)","char(13)"].reduce((expr,x)=>"replace("+expr+","+(x.startsWith('char(')?x:x==="'"?"char(39)":"'"+x+"'")+",' ')"," "+filterNormalizedSQL(col));
const filterBrandSQL=col=>{const n=[' ','-','.',"char(9)"].reduce((expr,x)=>"replace("+expr+","+(x.startsWith('char(')?x:"'"+x+"'")+",'')",filterNormalizedSQL(col));return "(CASE "+n+" WHEN 'vw' THEN 'volkswagen' WHEN 'mercedesbenz' THEN 'mercedes' WHEN 'benz' THEN 'mercedes' WHEN 'rangerover' THEN 'landrover' ELSE "+n+" END)"};
function filterModelCondition(value,brand){
 const v=filterWords(value);if(!v)return {sql:'1=0',args:[]};
 const raw=filterModelSQL('c.model');const model="(' '||trim(replace(replace(replace("+raw+",'  ',' '),'  ',' '),'  ',' '))||' ')";
 const phrases=[v];const compact=v.replace(/ /g,'');if(compact!==v)phrases.push(compact);
 // The common family code can be followed by a trim/engine suffix, but not another digit.
 const conditions=[],args=[];
 for(const phrase of [...new Set(phrases)]){conditions.push("instr("+model+",?)>0");args.push(' '+phrase+' ');if(/^[a-z]+[0-9]+$/.test(phrase)){conditions.push(model+" GLOB ?");args.push('* '+phrase+'[a-z]*')}}
 const series=v.match(/^(?:seria|series) ([1-7])$/);
 if(filterBrandValue(brand)==='bmw'&&series){conditions.push(model+" GLOB ?",model+" GLOB ?");args.push('* '+series[1]+'[0-9][0-9]*','* m'+series[1]+' *')}
 if(filterBrandValue(brand)==='mercedes'&&/^[abces] class$/.test(v)){const letter=v[0];conditions.push(model+" GLOB ?",model+" GLOB ?");args.push('* '+letter+'[0-9][0-9][0-9]*','* '+letter+' clas *')}
 return {sql:'('+conditions.join(' OR ')+')',args};
}
const phoneDigitsSQL=col=>[' ','+','-','(',')','.',"char(9)"].reduce((expr,x)=>"replace("+expr+","+(x.startsWith('char(')?x:"'"+x+"'")+",'')","COALESCE("+col+",'')");
const localPhone=n=>n.startsWith('00383')?n.slice(5).replace(/^0/,''):n.startsWith('383')&&n.length>=11?n.slice(3).replace(/^0/,''):n.startsWith('0')&&n.length===9?n.slice(1):n;
const duplicatePhone=v=>localPhone(String(v??'').replace(/\D/g,''));
const duplicatePhoneSQL=col=>{const n=phoneDigitsSQL(col);const local=x=>"CASE WHEN substr("+x+",1,1)='0' THEN substr("+x+",2) ELSE "+x+" END";return "(CASE WHEN substr("+n+",1,5)='00383' THEN "+local("substr("+n+",6)")+" WHEN substr("+n+",1,3)='383' AND length("+n+")>=11 THEN "+local("substr("+n+",4)")+" WHEN substr("+n+",1,1)='0' AND length("+n+")=9 THEN substr("+n+",2) ELSE "+n+" END)"};
async function fingerprintSchema(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS as_listing_photo_fingerprints (photo_key TEXT PRIMARY KEY,car_id TEXT NOT NULL REFERENCES as_cars(id) ON DELETE CASCADE,digest TEXT NOT NULL)').run();
 await db.prepare('CREATE INDEX IF NOT EXISTS as_listing_photo_digest ON as_listing_photo_fingerprints(digest,car_id)').run();
}
function duplicateFilter(data,hashes=[]){
 const n=duplicatePhone(data.phone),desc=String(data.description??'').trim().toLowerCase();
 const ownerOrPhone="(c.user_id=? OR (?<>'' AND "+duplicatePhoneSQL('c.phone')+"=?))";
 let sql="c.status IN ('active','sold') AND "+duplicateBrandSQL('c.brand')+"=? AND "+duplicateTextSQL('c.model')+"=? AND c.year=? AND c.km=? AND (("+ownerOrPhone+" AND (c.price=? OR c.km>0))";
 const args=[duplicateBrand(data.brand),duplicateText(data.model),data.year,data.km,data.owner,n,n,data.price];
 // A long identical description plus the same price and city is another strong repost signal, even between accounts.
 if(desc.length>=35){sql+=" OR (c.status='active' AND c.price=? AND lower(trim(COALESCE(c.city,'')))=lower(?) AND lower(trim(COALESCE(c.description,'')))=?)";args.push(data.price,data.city,desc)}
 // Exact same photo content, where the main vehicle specifications also match.
 if(hashes.length){sql+=" OR (c.status='active' AND EXISTS(SELECT 1 FROM as_listing_photo_fingerprints f WHERE f.car_id=c.id AND f.digest IN ("+hashes.map(()=>'?').join(',')+")))";args.push(...hashes)}
 return {sql:sql+')',args};
}
async function findDuplicate(db,filter){
 return await db.prepare("SELECT c.id,c.brand,c.model,c.year,c.km,c.price,c.city,c.status FROM as_cars c WHERE "+filter.sql+" ORDER BY CASE WHEN c.status='active' THEN 0 ELSE 1 END,c.created_at DESC,c.id LIMIT 1").bind(...filter.args).first();
}
async function duplicateResponse(db,match){
 const duplicate=match?{...match,public_path:match.status==='active'?await publishedCarPath(db,match):null}:null;
 return out({error:'Shpallja ekziston tashmë. Publikimi u ndalua për të mos krijuar dublikatë.',code:'DUPLICATE_LISTING',duplicate},409);
}
async function adminDuplicateCheck(req,env,u){
 const b=await body(req);if(!b||typeof b!=='object'||b.permission!==true)return out({error:'Konfirmo të drejtën për publikimin e materialit.'},400);
 const data={owner:str(b.owner_id,36)||u.id,brand:str(b.brand,70),model:str(b.model,70),city:str(b.city,70),year:Number(b.year),km:Number(b.km),price:Number(b.price),phone:str(b.phone,35),description:str(b.description,2500)};
 if(!/^[0-9a-f-]{36}$/.test(data.owner)||!data.brand||!data.model||!data.city||!String(b.km??'').trim()||!/^\+?[0-9 ()-]{8,35}$/.test(data.phone)||data.phone.replace(/\D/g,'').length<8||data.phone.replace(/\D/g,'').length>15||!Number.isInteger(data.year)||data.year<1950||data.year>new Date().getFullYear()+1||!Number.isInteger(data.km)||data.km<0||data.km>3000000||!Number.isFinite(data.price)||data.price<=0||data.price>10000000)return out({error:'Kontrollo markën, modelin, vitin, kilometrat, çmimin, qytetin dhe telefonin.'},400);
 const target=await env.DB.prepare("SELECT id FROM as_users WHERE id=? AND (role='autosallon' OR id=?) AND NOT EXISTS(SELECT 1 FROM as_admin_suspensions WHERE user_id=as_users.id)").bind(data.owner,u.id).first();
 if(!target)return out({error:'Autosalloni nuk ekziston ose është pezulluar.'},400);
 const match=await findDuplicate(env.DB,duplicateFilter(data));
 return match?duplicateResponse(env.DB,match):out({ok:true});
}
async function publishWithPhotos(req,env,u,isAdmin=false){
  if(!env.PHOTOS)return out({error:'Ruajtja e fotografive nuk është lidhur.'},503);
  if(!/^multipart\/form-data;/.test(req.headers.get('content-type')||'')||Number(req.headers.get('content-length')||0)>16*1024*1024)return out({error:'Ngarkimi nuk është i vlefshëm ose është tepër i madh.'},413);
  let form,b;try{form=await req.formData();b=JSON.parse(String(form.get('data')||''))}catch{return out({error:'Të dhëna të pavlefshme.'},400)}
  if(!b||typeof b!=='object'||(isAdmin&&b.permission!==true))return out({error:'Konfirmo të drejtën për publikimin e materialit.'},400);
  const owner=isAdmin?(str(b.owner_id,36)||u.id):u.id;if(!/^[0-9a-f-]{36}$/.test(owner))return out({error:'Pronari i pavlefshëm.'},400);
  const target=await env.DB.prepare("SELECT id FROM as_users WHERE id=? AND (role='autosallon' OR id=?) AND NOT EXISTS(SELECT 1 FROM as_admin_suspensions WHERE user_id=as_users.id)").bind(owner,u.id).first();if(!target)return out({error:'Autosalloni nuk ekziston ose është pezulluar.'},400);
  const title=str(b.title,100),brand=str(b.brand,70),model=str(b.model,70),city=str(b.city,70),year=Number(b.year),km=Number(b.km),price=Number(b.price),phone=str(b.phone,35),fuel=str(b.fuel,40),gear=str(b.gear,40),description=str(b.description,2500),category=str(b.category,35),customs=str(b.customs,45);
  if(!brand||!model||!city||!String(b.km??'').trim()||!/^\+?[0-9 ()-]{8,35}$/.test(phone)||phone.replace(/\D/g,'').length<8||phone.replace(/\D/g,'').length>15||!Number.isInteger(year)||year<1950||year>new Date().getFullYear()+1||!Number.isInteger(km)||km<0||km>3000000||!Number.isFinite(price)||price<=0||price>10000000)return out({error:'Kontrollo markën, modelin, vitin, kilometrat, çmimin, qytetin dhe telefonin.'},400);
  if(!['','SUV','Sedan','Hatchback','Coupe','Karavan','Pickup','Minivan','Cabrio','Tjetër'].includes(category)||!['','Me doganë të paguar','Pa doganë','Me regjistrim RKS'].includes(customs))return out({error:'Kategori ose status dogane i pavlefshëm.'},400);
  const photos=form.getAll('photos');if(photos.length<1||photos.length>10||photos.some(f=>typeof f==='string'||!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size<100||f.size>4*1024*1024)||photos.reduce((n,f)=>n+f.size,0)>12*1024*1024)return out({error:'Zgjedh 1–10 fotografi JPG, PNG ose WebP, deri 12 MB gjithsej.'},400);
  const main=Number(b.main_photo);if(!Number.isInteger(main)||main<0||main>=photos.length)return out({error:'Zgjedh fotografinë kryesore.'},400);
  if(!isAdmin){
  const dup=await env.DB.prepare("SELECT id FROM as_cars WHERE user_id=? AND lower(brand)=lower(?) AND lower(model)=lower(?) AND year=? AND km=? AND price=? AND status IN ('active','sold') LIMIT 1").bind(owner,brand,model,year,km,price).first();if(dup)return out({error:'Vetura duket se është publikuar më parë në këtë llogari.',id:dup.id},409);
  const ordered=[photos[main],...photos.filter((_,i)=>i!==main)],cid=id(),stored=[];
  try{for(const f of ordered){const bytes=new Uint8Array(await f.arrayBuffer());const valid=f.type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:f.type==='image/png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80;if(!valid){for(const k of stored)await env.PHOTOS.delete(k).catch(()=>{});return out({error:'Një fotografi ka format të pavlefshëm.'},415)}const key=`cars/${cid}/${id()}`;await env.PHOTOS.put(key,bytes,{httpMetadata:{contentType:f.type}});stored.push(key)}
   await env.DB.batch([env.DB.prepare('INSERT INTO as_cars(id,user_id,brand,model,year,km,price,city,fuel,gear,phone,description,category,customs,photo_key,title) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(cid,owner,brand,model,year,km,price,city,fuel,gear,phone,description,category,customs,stored[0],title),...stored.map((key,i)=>env.DB.prepare('INSERT INTO as_car_photos(id,car_id,photo_key,position) VALUES (?,?,?,?)').bind(id(),cid,key,i)),...(isAdmin?[env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'car_import','car',cid,JSON.stringify({owner,photos:stored.length}))]:[])]);
  }catch(e){for(const k of stored)await env.PHOTOS.delete(k).catch(()=>{});throw e}
  return out({ok:true,id:cid,public_path:await publishedCarPath(env.DB,{id:cid,brand,model,year}),photos:stored.length},201);
  }
  const data={owner,brand,model,year,km,price,phone,description,city};
  const initialFilter=duplicateFilter(data),initialMatch=await findDuplicate(env.DB,initialFilter);if(initialMatch)return duplicateResponse(env.DB,initialMatch);
  const ordered=[photos[main],...photos.filter((_,i)=>i!==main)],cid=id(),stored=[],validated=[];
  // Validate and fingerprint before writing anything to R2.
  for(const f of ordered){
   const bytes=new Uint8Array(await f.arrayBuffer());const valid=f.type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:f.type==='image/png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80;
   if(!valid)return out({error:'Një fotografi ka format të pavlefshëm.'},415);
   validated.push({bytes,type:f.type,digest:hex(await crypto.subtle.digest('SHA-256',bytes))});
  }
  await fingerprintSchema(env.DB);
  const filter=duplicateFilter(data,[...new Set(validated.map(x=>x.digest))]),photoMatch=await findDuplicate(env.DB,filter);if(photoMatch)return duplicateResponse(env.DB,photoMatch);
  try{
   for(const f of validated){const key=`cars/${cid}/${id()}`;await env.PHOTOS.put(key,f.bytes,{httpMetadata:{contentType:f.type}});stored.push(key)}
   // The final INSERT is conditional inside the transaction, so simultaneous submissions cannot both succeed.
   const result=await env.DB.batch([
    env.DB.prepare('INSERT INTO as_cars(id,user_id,brand,model,year,km,price,city,fuel,gear,phone,description,category,customs,photo_key,title) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM as_cars c WHERE '+filter.sql+')').bind(cid,owner,brand,model,year,km,price,city,fuel,gear,phone,description,category,customs,stored[0],title,...filter.args),
    ...stored.flatMap((key,i)=>[
      env.DB.prepare('INSERT INTO as_car_photos(id,car_id,photo_key,position) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM as_cars WHERE id=?)').bind(id(),cid,key,i,cid),
      env.DB.prepare('INSERT INTO as_listing_photo_fingerprints(photo_key,car_id,digest) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM as_cars WHERE id=?)').bind(key,cid,validated[i].digest,cid)
    ]),
    ...(isAdmin?[env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM as_cars WHERE id=?)').bind(u.id,'car_import','car',cid,JSON.stringify({owner,photos:stored.length}),cid)]:[])
   ]);
   if(!result[0]?.meta?.changes){for(const k of stored)await env.PHOTOS.delete(k).catch(()=>{});return duplicateResponse(env.DB,await findDuplicate(env.DB,filter))}
  }catch(e){for(const k of stored)await env.PHOTOS.delete(k).catch(()=>{});throw e}
  return out({ok:true,id:cid,public_path:await publishedCarPath(env.DB,{id:cid,brand,model,year}),photos:stored.length},201);
 }

// Stable public URLs are independent of internal UUIDs and listing edits.
// The numeric suffix is assigned atomically by SQLite; identical titles cannot collide.
const publicSchemaReady=new WeakMap();
async function ensurePublicSchema(db,key,setup){
 // Cache only a successful flag, never a pending request's I/O promise.
 let ready=publicSchemaReady.get(db);if(!ready){ready=new Set();publicSchemaReady.set(db,ready)}
 if(!ready.has(key)){await setup();ready.add(key)}
}
// Additive, idempotent migration: old listings keep their original label and URL.
async function listingTitleSchema(db){
 await ensurePublicSchema(db,'listing-title',async()=>{
  const hasTitle=async()=>((await db.prepare('PRAGMA table_info(as_cars)').all()).results||[]).some(x=>x.name==='title');
  if(await hasTitle())return;
  try{await db.prepare("ALTER TABLE as_cars ADD COLUMN title TEXT NOT NULL DEFAULT ''").run()}
  catch(e){if(!await hasTitle())throw e}
 });
}
async function carUrlSchema(db){
 await ensurePublicSchema(db,'car-urls',()=>db.prepare('CREATE TABLE IF NOT EXISTS as_car_public_urls (public_id INTEGER PRIMARY KEY AUTOINCREMENT, car_id TEXT NOT NULL UNIQUE REFERENCES as_cars(id) ON DELETE CASCADE, label TEXT NOT NULL)').run());
}
const slugText=value=>String(value??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
function carSlugLabel(c){
 const brand=slugText(c.brand),model=slugText(c.model),year=slugText(c.year);
 const label=[brand,model===brand||model.startsWith(brand+'-')?model.slice(brand.length).replace(/^-/,''):model].filter(Boolean).join('-');
 return ([label,label.split('-').includes(year)?'':year].filter(Boolean).join('-').slice(0,100).replace(/-+$/,'')||'veture');
}
const mappedCarPath=r=>'/vetura/'+r.label+'-'+(Number(r.public_id)+1000);
const legacyCarPath=id=>'/vetura/'+encodeURIComponent(id);
const carUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const publicCarKey=/^[a-z0-9-]{1,100}-([1-9]\d{3,14})$/i;
async function withCarPaths(db,rows){
 if(!rows.length)return rows;
 await carUrlSchema(db);
 const unique=[...new Map(rows.map(r=>[r.id,r])).values()],paths=new Map();
 const read=async ids=>{
  const r=await db.prepare('SELECT car_id,public_id,label FROM as_car_public_urls WHERE car_id IN ('+ids.map(()=>'?').join(',')+')').bind(...ids).all();
  for(const x of r.results||[])paths.set(x.car_id,mappedCarPath(x));
 };
 for(let i=0;i<unique.length;i+=80){
  const group=unique.slice(i,i+80);await read(group.map(x=>x.id));
  const missing=group.filter(x=>!paths.has(x.id));
  for(let j=0;j<missing.length;j+=40){
   const part=missing.slice(j,j+40);
   await db.prepare('INSERT OR IGNORE INTO as_car_public_urls(car_id,label) VALUES '+part.map(()=>'(?,?)').join(',')).bind(...part.flatMap(x=>[x.id,carSlugLabel(x)])).run();
  }
  if(missing.length)await read(missing.map(x=>x.id));
 }
 return rows.map(r=>{const public_path=paths.get(r.id);if(!public_path)throw Error('Missing public car URL');return {...r,public_path}});
}
async function carIdFromKey(db,key){
 if(carUuid.test(key))return key.toLowerCase();
 const match=key.match(publicCarKey);if(!match||Number(match[1])<=1000)return null;
 await carUrlSchema(db);
 const row=await db.prepare('SELECT car_id FROM as_car_public_urls WHERE public_id=?').bind(Number(match[1])-1000).first();
 return row?.car_id||null;
}
async function publishedCarPath(db,car){
 try{return (await withCarPaths(db,[car]))[0].public_path}catch(e){console.warn('Public link creation deferred');return legacyCarPath(car.id)}
}

// Shared public detail/asset payload, also embedded on a canonical direct URL.
async function attachPublicPhotos(db,rows){if(!rows.length)return rows;const ids=rows.map(x=>x.id);const photos=async()=>{const by=new Map();for(let i=0;i<ids.length;i+=80){const group=ids.slice(i,i+80),marks=group.map(()=>'?').join(',');const found=await db.prepare('SELECT car_id,photo_key FROM as_car_photos WHERE car_id IN ('+marks+') ORDER BY position ASC,created_at ASC').bind(...group).all();for(const x of found.results||[]){if(!by.has(x.car_id))by.set(x.car_id,[]);by.get(x.car_id).push(x.photo_key)}}return by};const [by,linked]=await Promise.all([photos(),withCarPaths(db,rows)]);return linked.map(r=>({...r,photos:by.get(r.id)||(r.photo_key?[r.photo_key]:[])}))}
async function publicCarDetail(db,key){
 const [carId]=await Promise.all([carIdFromKey(db,key),dealerVerificationSchema(db),listingTitleSchema(db)]);if(!carId)return null;
 const row=await db.prepare("SELECT c.*,u.name AS seller,u.role AS seller_role,u.is_admin AS seller_is_admin,"+dealerVerifiedSQL+" AS dealer_verified FROM as_cars c JOIN as_users u ON u.id=c.user_id WHERE c.id=? AND c.status='active'").bind(carId).first();
 return row?safeCar((await attachPublicPhotos(db,[row]))[0]):null;
}
const compactCar=r=>{const c=safeCar(r);delete c.description;delete c.phone;c.photos=c.photos.slice(0,1);return c};
const jsonForHTML=data=>JSON.stringify(data).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
const seoOrigin='https://autoshitje.com';
const seoEsc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function seoHTML(html,title,description,path,image='/social-preview.png'){
 const canonical=seoOrigin+path;
 html=html.replace(/<title>[^<]*<\/title>/i,()=>'<title>'+seoEsc(title)+'</title>');
 for(const [attribute,key,value] of [['name','description',description],['property','og:title',title],['property','og:description',description],['property','og:image',image.startsWith('/')?seoOrigin+image:image],['property','og:url',canonical]]){
  const re=new RegExp('<meta\\s+'+attribute+'="'+key+'"\\s+content="[^"]*"\\s*\\/?>','i'),tag='<meta '+attribute+'="'+key+'" content="'+seoEsc(value)+'">';
  html=re.test(html)?html.replace(re,()=>tag):html.replace('</head>',()=>tag+'</head>');
 }
 const active=path==='/'?'ballina':path==='/veturat'||path.startsWith('/vetura/marka/')?'veturat':path==='/autosallonet'?'autosallonet':path.startsWith('/vetura/')?'vetura':path.startsWith('/autosallon/')?'showroom':'ballina';
 html=html.replace(/<section id="([^"]+)" class="view(?: active)?">/g,(_,id)=>'<section id="'+id+'" class="view'+(id===active?' active':'')+'"'+(id===active?'':' data-nosnippet')+'>');
 return html.replace(/<link\b[^>]*\brel=["']canonical["'][^>]*>/gi,'').replace('</head>',()=>'<link rel="canonical" href="'+seoEsc(canonical)+'"></head>');
}
const seoHeaders={'content-type':'text/html; charset=utf-8','cache-control':'public, max-age=60'};
const seoMissing=()=>new Response('<!doctype html><html lang="sq"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Nuk u gjet – AutoShitje</title><body style="font:16px system-ui;background:#101217;color:white;padding:28px"><h1>Faqja nuk u gjet</h1><p>Shpallja mund të jetë shitur ose hequr.</p><a style="color:#ff6378" href="/veturat">Shiko veturat e tjera</a></body></html>',{status:404,headers:{...seoHeaders,'x-robots-tag':'noindex'}});
const seoUnavailable=()=>new Response('Përkohësisht nuk mund të ngarkohet faqja.',{status:503,headers:{'cache-control':'no-store','retry-after':'60'}});

async function reportSchema(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS as_listing_reports (id TEXT PRIMARY KEY,car_id TEXT NOT NULL,reporter_id TEXT NOT NULL,reason TEXT NOT NULL,details TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'pending',created_at INTEGER NOT NULL,resolved_at INTEGER,resolved_by TEXT,UNIQUE(car_id,reporter_id))").run();
}
async function dealerVerificationSchema(db){
 await ensurePublicSchema(db,'dealer-verification',()=>db.prepare('CREATE TABLE IF NOT EXISTS as_dealer_verifications (user_id TEXT PRIMARY KEY, verified_at INTEGER NOT NULL, verified_by TEXT NOT NULL)').run());
}
const dealerVerifiedSQL="CASE WHEN u.role='autosallon' AND COALESCE(u.is_admin,0)=0 AND EXISTS(SELECT 1 FROM as_dealer_verifications v WHERE v.user_id=u.id) AND NOT EXISTS(SELECT 1 FROM as_admin_suspensions x WHERE x.user_id=u.id) THEN 1 ELSE 0 END";
async function favoritesSchema(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS as_favorites (user_id TEXT NOT NULL REFERENCES as_users(id) ON DELETE CASCADE,car_id TEXT NOT NULL REFERENCES as_cars(id) ON DELETE CASCADE,PRIMARY KEY(user_id,car_id))').run();
}
// Private price catalog. There is deliberately no public purchase or payment route.
const PROMOTION_PACKAGES=[
 {id:'car_7',label:'VIP veturë',days:7,cars:1,dealer:false,default_price_cents:300},
 {id:'car_14',label:'VIP veturë',days:14,cars:1,dealer:false,default_price_cents:500},
 {id:'car_30',label:'VIP veturë',days:30,cars:1,dealer:false,default_price_cents:900},
 {id:'dealer_30',label:'Autosallon VIP',days:30,cars:0,dealer:true,default_price_cents:1500},
 {id:'dealer_5_30',label:'Autosallon + 5 vetura VIP',days:30,cars:5,dealer:true,default_price_cents:3000},
 {id:'dealer_10_30',label:'Autosallon + 10 vetura VIP',days:30,cars:10,dealer:true,default_price_cents:5000}
];
async function promotionCatalog(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS as_promotion_catalog (id INTEGER PRIMARY KEY CHECK(id=1),prices_json TEXT NOT NULL,revision INTEGER NOT NULL,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_by TEXT,update_nonce TEXT)').run();
 await db.prepare('INSERT OR IGNORE INTO as_promotion_catalog(id,prices_json,revision) VALUES(1,?,1)').bind(JSON.stringify(Object.fromEntries(PROMOTION_PACKAGES.map(p=>[p.id,p.default_price_cents])))).run();
 return await db.prepare('SELECT prices_json,revision FROM as_promotion_catalog WHERE id=1').first();
}
function promotionCatalogResponse(row){
 const prices=JSON.parse(row.prices_json);
 return {packages:PROMOTION_PACKAGES.map(({default_price_cents,...p})=>({...p,price_cents:prices[p.id]??default_price_cents})),revision:Number(row.revision),purchasing_enabled:false,payment_status:'disabled'};
}
const reportReasons=['fake','sold','incorrect','duplicate','other'];
export default {async fetch(req,env){const url=new URL(req.url),p=url.pathname,method=req.method;
if(p==='/api/health')return out({ok:true,project:'AutoShitje',database:!!env.DB,mode:'accounts-and-listings',photos:!!env.PHOTOS,build:'photo-webp-2026-12-19'});
// Public SEO brand landing pages; only a curated, finite list is indexable.
const brandPages={'volkswagen':'Volkswagen','mercedes-benz':'Mercedes','bmw':'BMW','audi':'Audi','skoda':'Skoda','toyota':'Toyota','ford':'Ford','opel':'Opel','renault':'Renault','peugeot':'Peugeot','hyundai':'Hyundai','kia':'Kia','seat':'Seat','nissan':'Nissan','honda':'Honda','volvo':'Volvo','fiat':'Fiat','dacia':'Dacia','mazda':'Mazda','tesla':'Tesla','porsche':'Porsche','land-rover':'LandRover','jaguar':'Jaguar'};
const brandSlug=p.match(/^\/vetura\/marka\/([a-z0-9-]+)$/);
if(brandSlug){
 const brand=Object.hasOwn(brandPages,brandSlug[1])?brandPages[brandSlug[1]]:null;if(!brand)return seoMissing();if(!env.DB)return seoUnavailable();
 try{const r=await env.DB.prepare("SELECT COUNT(*) AS n FROM as_cars WHERE status='active' AND lower(brand)=lower(?)").bind(brand).first();const page=await env.ASSETS.fetch(new Request(new URL('/',url),req));if(!page.ok)return page;
 return new Response(seoHTML(await page.text(),brand+' në shitje në Kosovë | AutoShitje','Shiko '+brand+' në shitje në Kosovë. Krahaso çmimet, vitet dhe kilometrat.',p),{headers:{...seoHeaders,...(Number(r?.n)>0?{}:{'x-robots-tag':'noindex, follow'})}})}catch(e){return seoUnavailable()}
}
const sitemapPart=p.match(/^\/sitemap-(cars|dealers)-([1-9]\d{0,5})\.xml$/);
if(p==='/sitemap.xml'||p==='/sitemap-pages.xml'||sitemapPart){
 if(!env.DB)return seoUnavailable();const ns='http://www.sitemaps.org/schemas/sitemap/0.9',size=400;
 const xml=body=>new Response('<?xml version="1.0" encoding="UTF-8"?>'+body,{headers:{'content-type':'application/xml; charset=utf-8','cache-control':'public, max-age=300'}});
 const urlset=paths=>'<urlset xmlns="'+ns+'">'+paths.map(x=>'<url><loc>'+seoEsc(seoOrigin+x)+'</loc></url>').join('')+'</urlset>';
 const cw=" FROM as_cars WHERE status='active'",dw=" FROM as_users u LEFT JOIN as_dealer_profiles p ON p.user_id=u.id WHERE u.role='autosallon' AND COALESCE(u.is_admin,0)=0";
 const list=async(type,offset)=>{const cars=type==='cars';const r=await env.DB.prepare((cars?'SELECT id,brand,model,year'+cw:'SELECT u.id,p.slug'+dw)+' ORDER BY '+(cars?'id':'u.id')+' LIMIT ? OFFSET ?').bind(size,offset).all();return cars?(await withCarPaths(env.DB,r.results||[])).map(x=>x.public_path):(r.results||[]).map(x=>'/autosallon/'+encodeURIComponent(x.slug||x.id))};
 try{
  if(sitemapPart){const paths=await list(sitemapPart[1],(Number(sitemapPart[2])-1)*size);return paths.length?xml(urlset(paths)):new Response('Not found',{status:404})}
  const b=await env.DB.prepare("SELECT DISTINCT lower(brand) AS brand FROM as_cars WHERE status='active'").all();const pages=['/','/veturat','/autosallonet',...Object.entries(brandPages).filter(([,name])=>(b.results||[]).some(x=>x.brand===name.toLowerCase())).map(([slug])=>'/vetura/marka/'+slug)];
  if(p==='/sitemap-pages.xml')return xml(urlset(pages));
  const [c,d]=await Promise.all([env.DB.prepare('SELECT COUNT(*) AS n'+cw).first(),env.DB.prepare('SELECT COUNT(*) AS n'+dw).first()]);const nc=Number(c?.n||0),nd=Number(d?.n||0);
  if(nc<=size&&nd<=size){const [cars,dealers]=await Promise.all([list('cars',0),list('dealers',0)]);return xml(urlset([...pages,...cars,...dealers]))}
  const maps=['/sitemap-pages.xml'];for(let i=1;i<=Math.ceil(nc/size);i++)maps.push('/sitemap-cars-'+i+'.xml');for(let i=1;i<=Math.ceil(nd/size);i++)maps.push('/sitemap-dealers-'+i+'.xml');return xml('<sitemapindex xmlns="'+ns+'">'+maps.map(x=>'<sitemap><loc>'+seoEsc(seoOrigin+x)+'</loc></sitemap>').join('')+'</sitemapindex>');
 }catch(e){console.error('sitemap',e);return seoUnavailable()}
}
const detailPath=p.match(/^\/(vetura|autosallon)\/([a-z0-9-]+)\/?$/i);
if(detailPath){
 if(!env.DB)return seoUnavailable();
 try{let title,description,canonical,image='/social-preview.png',initialCar=null;const key=detailPath[2];
 if(detailPath[1].toLowerCase()==='vetura'){
 const c=await publicCarDetail(env.DB,key);if(!c)return seoMissing();initialCar=c;canonical=c.public_path;if(p!==canonical)return new Response(null,{status:301,headers:{location:seoOrigin+canonical+url.search,'cache-control':'public, max-age=300'}});const carLabel=listingLabel(c),year=String(c.year??'').trim(),hasYear=year&&carLabel.split(/[^\p{L}\p{N}]+/u).includes(year);title=[carLabel,hasYear?'':year].filter(Boolean).join(' ')+' — AutoShitje';description=[carLabel,year&&!hasYear?'viti '+year:'',c.price+' €',c.city].filter(Boolean).join(', ')+'. Shiko shpalljen në AutoShitje.';if(c.photo_key)image='/api/photos/'+encodeURIComponent(c.id);
 }else{
 const d=await env.DB.prepare("SELECT u.id,u.name,p.city,p.slug FROM as_users u LEFT JOIN as_dealer_profiles p ON p.user_id=u.id WHERE u.role='autosallon' AND COALESCE(u.is_admin,0)=0 AND (lower(p.slug)=lower(?) OR u.id=?) LIMIT 1").bind(key,key).first();if(!d)return seoMissing();canonical='/autosallon/'+encodeURIComponent(d.slug||d.id);title=d.name+' — AutoShitje';description='Shiko veturat e autosallonit '+d.name+', '+(d.city||'Kosovë')+', në AutoShitje.';
 }
 const page=await env.ASSETS.fetch(new Request(new URL('/',url),req));if(!page.ok)return page;let html=seoHTML(await page.text(),title,description,canonical,image);
 // Preload the main photo and deliver the public detail once, without a second API round trip.
 if(initialCar){const photoKey=initialCar.photos?.[0]||initialCar.photo_key;const preload=photoKey?'<link rel="preload" as="image" fetchpriority="high" href="'+seoEsc('/api/photos/'+encodeURIComponent(initialCar.id)+'?v='+encodeURIComponent(photoKey))+'">':'';html=html.replace('</head>',()=>preload+'<script type="application/json" id="as-initial-car">'+jsonForHTML(initialCar)+'</script></head>');}
 return new Response(html,{headers:initialCar?{...seoHeaders,'cache-control':'public, max-age=0, must-revalidate'}:seoHeaders});
 }catch(e){console.error('detail SEO',e);return seoUnavailable()}
}
if(p==='/'||p==='/veturat'||p==='/autosallonet'){
 const page=await env.ASSETS.fetch(new Request(new URL('/',url),req));if(!page.ok)return page;const titles={'/':'AutoShitje — Vetura në shitje në Kosovë','/veturat':'Vetura në shitje në Kosovë | AutoShitje','/autosallonet':'Autosallonet në Kosovë | AutoShitje'};const descriptions={'/':'Blej dhe shit vetura në Kosovë me AutoShitje. Shfleto shpallje nga persona privatë dhe autosallone, krahaso çmimet dhe kontakto shitësit drejtpërdrejt.','/veturat':'Shfleto veturat në shitje në Kosovë. Filtro sipas markës, modelit, çmimit, vitit, kilometrave dhe qytetit. Kontakto shitësit direkt.','/autosallonet':'Zbulo autosallonet në Kosovë, shfleto veturat e tyre në shitje dhe kontakto autosallonet drejtpërdrejt.'};return new Response(seoHTML(await page.text(),titles[p],descriptions[p],p),{headers:seoHeaders});
}
if(/^\/(?:llogaria|paneli|shpall|favoritet)\/?$/.test(p)||/^\/(?:admin|verify-email|reset-password|car-ocr)(?:\.html)?\/?$/.test(p)){
 const page=await env.ASSETS.fetch(/^\/(?:llogaria|paneli|shpall|favoritet)\/?$/.test(p)?new Request(new URL('/',url),req):req);const headers=new Headers(page.headers);headers.set('x-robots-tag','noindex, nofollow');headers.set('cache-control','no-store');return new Response(page.body,{status:page.status,headers});
}
if(!p.startsWith('/api/')){if(req.method==='GET'&&/^\/(?:veturat|autosallonet|llogaria|paneli|shpall|favoritet)\/?$/.test(p)){return env.ASSETS.fetch(new Request(new URL('/',url),req));}return env.ASSETS.fetch(req);}
if(!env.DB)return out({error:'D1 binding DB missing'},503);
try{
if(['POST','PUT','PATCH','DELETE'].includes(method)&&!sameOrigin(req))return out({error:'Origin not allowed'},403);
if(p==='/api/cars'||p.startsWith('/api/cars/')||p==='/api/admin/cars'||p.startsWith('/api/admin/cars/')||p==='/api/admin/import-car'||p==='/api/admin/promotions'||p==='/api/home/promotions'||p==='/api/follows')await listingTitleSchema(env.DB);
if(p==='/api/auth/register'&&method==='POST'){
 const b=await body(req);if(!b)return out({error:'Kërkesë e pavlefshme.'},400);const name=str(b.name,80),email=mailAddress(b.email),pass=typeof b.password==='string'?b.password:'',role=b.role==='autosallon'?'autosallon':'privat';
 if(name.length<2||!validMail(email)||pass.length<8||pass.length>128)return out({error:'Emri, emaili ose fjalëkalimi nuk është valid (minimumi 8 karaktere).'},400);
 await mailSchema(env.DB);const ip=req.headers.get('CF-Connecting-IP')||'unknown',now=Date.now();await env.DB.prepare('DELETE FROM as_mail_limits WHERE expires_at<=?').bind(now).run();
 if(!await mailCounter(env.DB,'register-ip:'+ip,3600000,20)||!await mailCounter(env.DB,'register-email:'+email,3600000,4))return out({error:'Shumë kërkesa. Provo më vonë.'},429);
 const taken=()=>out({error:'Ky email është i regjistruar. Kyçu ose rikthe fjalëkalimin.'},409);
 if(await env.DB.prepare('SELECT id FROM as_users WHERE email=?').bind(email).first()||await env.DB.prepare('SELECT id FROM as_pending_registration WHERE email=? AND expires_at>?').bind(email,now).first())return taken();
 const uid=id(),salt=hex(crypto.getRandomValues(new Uint8Array(16))),pw=await hash(pass,salt),token=id()+id(),digest=await sha(token);
 // Create the user and its session atomically, independent of mail delivery. Never overwrite an existing account.
 const result=await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO as_users(id,name,email,password_hash,salt,role) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM as_pending_registration WHERE email=? AND expires_at>?)').bind(uid,name,email,pw,salt,role,email,now),env.DB.prepare('INSERT INTO as_sessions(token_hash,user_id,expires_at) SELECT ?,id,? FROM as_users WHERE id=? AND email=?').bind(digest,now+604800000,uid,email),env.DB.prepare('DELETE FROM as_pending_registration WHERE email=? AND EXISTS(SELECT 1 FROM as_users WHERE id=? AND email=?)').bind(email,uid,email)]);
 if(result[0].meta.changes!==1)return taken();return out({ok:true,user:{id:uid,name,email,role,is_admin:0,email_verified:false}},201,{'set-cookie':sessionCookie(token)});
}
if(p==='/api/auth/login'&&method==='POST'){
 const b=await body(req);if(!b)return out({error:'Kërkesë e pavlefshme.'},400);const email=str(b.email,254).toLowerCase(),ip=req.headers.get('CF-Connecting-IP')||'unknown';await mailSchema(env.DB);if(!await mailCounter(env.DB,'login-ip:'+ip,600000,50)||!await mailCounter(env.DB,'login-pair:'+ip+'|'+email,600000,15))return out({error:'Shumë tentativa kyçjeje. Provo më vonë.'},429);const wrong=()=>out({error:'Email ose fjalëkalim i gabuar.'},401);if(typeof b.password!=='string'||b.password.length>128)return wrong();let r=await env.DB.prepare('SELECT * FROM as_users WHERE email=?').bind(email).first();
 if(!r){
  // An older unconfirmed registration can be activated by its original password, without verifying email.
  // Keep any still-valid verification link and original identity; never adopt another user's account.
  const pending=await env.DB.prepare('SELECT * FROM as_pending_registration WHERE email=?').bind(email).first();if(!pending||await hash(b.password,pending.salt)!==pending.password_hash)return wrong();const now=Date.now();
  await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO as_users(id,name,email,password_hash,salt,role) SELECT id,name,email,password_hash,salt,role FROM as_pending_registration WHERE id=? AND email=? AND password_hash=?').bind(pending.id,email,pending.password_hash),env.DB.prepare("INSERT OR IGNORE INTO as_email_tokens(user_id,purpose,email,token_hash,expires_at) SELECT p.id,'verify',p.email,p.token_hash,p.expires_at FROM as_pending_registration p JOIN as_users u ON u.id=p.id AND u.email=p.email AND u.password_hash=p.password_hash WHERE p.id=? AND p.email=? AND p.password_hash=? AND p.expires_at>?").bind(pending.id,email,pending.password_hash,now),env.DB.prepare('DELETE FROM as_pending_registration WHERE id=? AND email=? AND password_hash=? AND EXISTS(SELECT 1 FROM as_users u WHERE u.id=as_pending_registration.id AND u.email=as_pending_registration.email AND u.password_hash=as_pending_registration.password_hash)').bind(pending.id,email,pending.password_hash)]);
  r=await env.DB.prepare('SELECT * FROM as_users WHERE id=? AND email=?').bind(pending.id,email).first();if(!r)return wrong();
 }
 if(await hash(b.password,r.salt)!==r.password_hash)return wrong();
 const blocked=await env.DB.prepare('SELECT user_id FROM as_admin_suspensions WHERE user_id=?').bind(r.id).first();if(blocked)return out({error:'Kjo llogari është pezulluar. Kontakto administratorin.'},403);
 const verified=await emailVerified(env.DB,r.id,r.email);const token=id()+id();await env.DB.prepare('INSERT INTO as_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').bind(await sha(token),r.id,Date.now()+604800000).run();return out({ok:true,user:{id:r.id,name:r.name,email:r.email,role:r.role,is_admin:r.is_admin,email_verified:verified}},200,{'set-cookie':sessionCookie(token)});
}
if(p==='/api/auth/me'&&method==='GET'){const u=await user(req,env.DB);if(u){await mailSchema(env.DB);u.email_verified=await emailVerified(env.DB,u.id,u.email)}return out({user:u})}
if(p==='/api/auth/logout'&&method==='POST'){const t=cookie(req).as_session;if(t)await env.DB.prepare('DELETE FROM as_sessions WHERE token_hash=?').bind(await sha(t)).run();return out({ok:true},200,{'set-cookie':sessionCookie('',0)})}
// Account security and owner-only administration.
if(p==='/api/auth/change-password'&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 const b=await body(req);if(!b)return out({error:'Kërkesë e pavlefshme.'},400);
 const next=String(b.newPassword||'');if(next.length<8||next.length>128)return out({error:'Fjalëkalimi i ri duhet të ketë 8–128 karaktere.'},400);
 const r=await env.DB.prepare('SELECT password_hash,salt FROM as_users WHERE id=?').bind(u.id).first();
 if(!r||await hash(String(b.currentPassword||''),r.salt)!==r.password_hash)return out({error:'Fjalëkalimi aktual është gabim.'},403);
 const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
 await mailSchema(env.DB);await env.DB.batch([env.DB.prepare('UPDATE as_users SET password_hash=?,salt=? WHERE id=?').bind(await hash(next,salt),salt,u.id),env.DB.prepare('DELETE FROM as_sessions WHERE user_id=?').bind(u.id),env.DB.prepare('DELETE FROM as_email_tokens WHERE user_id=?').bind(u.id)]);
 return out({ok:true,message:'Fjalëkalimi u ndryshua. Kyçu përsëri.'},200,{'set-cookie':sessionCookie('',0)});
}
if(['/api/auth/forgot-password','/api/auth/reset-password','/api/auth/resend-verification','/api/auth/verify-email'].includes(p)&&method==='POST')return await mailAction(req,env,p);
if(p==='/api/reports'&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu për të raportuar shpalljen.'},401);
 const b=await body(req);const carId=String(b?.carId||''),reason=String(b?.reason||''),details=String(b?.details||'').trim();
 if(!/^[0-9a-f-]{36}$/.test(carId)||!reportReasons.includes(reason)||details.length>500||(reason==='other'&&!details))return out({error:'Plotëso arsyen e raportimit.'},400);
 const car=await env.DB.prepare("SELECT id,user_id FROM as_cars WHERE id=? AND status='active'").bind(carId).first();if(!car)return out({error:'Shpallja nuk është më aktive.'},404);if(car.user_id===u.id)return out({error:'Nuk mund të raportosh shpalljen tënde.'},400);
 await reportSchema(env.DB);const existing=await env.DB.prepare('SELECT id FROM as_listing_reports WHERE car_id=? AND reporter_id=?').bind(carId,u.id).first();if(existing)return out({ok:true,already:true});
 await mailSchema(env.DB);if(!await mailCounter(env.DB,'report-user:'+u.id,86400000,10))return out({error:'Ke arritur kufirin ditor të raportimeve.'},429);
 await env.DB.prepare('INSERT OR IGNORE INTO as_listing_reports(id,car_id,reporter_id,reason,details,created_at) VALUES(?,?,?,?,?,?)').bind(id(),carId,u.id,reason,details,Date.now()).run();return out({ok:true},201);
}
if(p.startsWith('/api/admin/')){
 const u=await user(req,env.DB);if(!u||u.is_admin!==1)return out({error:'Vetëm administratori.'},403);
 if(p==='/api/admin/reports'&&method==='GET'){
  await reportSchema(env.DB);const status=url.searchParams.get('status')||'pending';if(!['pending','resolved','dismissed','all'].includes(status))return out({error:'Status i pavlefshëm.'},400);
  const offset=Math.max(0,Math.min(100000,Math.trunc(Number(url.searchParams.get('offset'))||0)));const where=" FROM as_listing_reports r LEFT JOIN as_cars c ON c.id=r.car_id WHERE (?='all' OR r.status=?)";const [rows,total]=await Promise.all([env.DB.prepare('SELECT r.id,r.car_id,r.reason,r.details,r.status,r.created_at,r.resolved_at,c.brand,c.model,c.status AS car_status'+where+' ORDER BY r.created_at DESC,r.id DESC LIMIT 50 OFFSET ?').bind(status,status,offset).all(),env.DB.prepare('SELECT COUNT(*) AS n'+where).bind(status,status).first()]);return out({reports:rows.results||[],total:Number(total?.n||0)});
 }
 const reportAction=p.match(/^\/api\/admin\/reports\/([0-9a-f-]{36})$/);
 if(reportAction&&method==='POST'){
  const b=await body(req);if(!['resolved','dismissed'].includes(b?.status))return out({error:'Veprim i pavlefshëm.'},400);await reportSchema(env.DB);
  const r=await env.DB.prepare("UPDATE as_listing_reports SET status=?,resolved_at=?,resolved_by=? WHERE id=? AND status='pending'").bind(b.status,Date.now(),u.id,reportAction[1]).run();return r.meta?.changes?out({ok:true}):out({error:'Raportimi nuk është më në pritje.'},404);
 }
 if(p==='/api/admin/summary'&&method==='GET'){
  const [users,cars,dealers,active,sold]=await Promise.all([env.DB.prepare('SELECT COUNT(*) AS n FROM as_users').first(),env.DB.prepare('SELECT COUNT(*) AS n FROM as_cars').first(),env.DB.prepare("SELECT COUNT(*) AS n FROM as_users WHERE role='autosallon' AND COALESCE(is_admin,0)=0").first(),env.DB.prepare("SELECT COUNT(*) AS n FROM as_cars WHERE status='active'").first(),env.DB.prepare("SELECT COUNT(*) AS n FROM as_cars WHERE status='sold'").first()]);await mailSchema(env.DB);const [verified,livePromos]=await Promise.all([env.DB.prepare('SELECT COUNT(*) AS n FROM as_verified_email v JOIN as_users u ON u.id=v.user_id AND u.email=v.email').first(),env.DB.prepare("SELECT COUNT(*) AS n FROM as_admin_promotions p LEFT JOIN as_cars c ON p.type='car' AND c.id=p.target_id LEFT JOIN as_users u ON p.type='dealer' AND u.id=p.target_id WHERE p.enabled=1 AND p.starts_at<=datetime('now') AND p.ends_at>datetime('now') AND ((p.type='car' AND c.status='active') OR (p.type='dealer' AND u.role='autosallon'))").first()]);return out({users:users.n,cars:cars.n,dealers:dealers.n,active:active.n,sold:sold.n,deleted:Math.max(0,Number(cars.n)-Number(active.n)-Number(sold.n)),verified:verified.n,pending:Math.max(0,Number(users.n)-Number(verified.n)),livePromos:livePromos.n});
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
  await dealerVerificationSchema(env.DB);
  operations.push(env.DB.prepare('DELETE FROM as_dealer_verifications WHERE user_id=?').bind(id));
  operations.push(env.DB.prepare('DELETE FROM as_dealer_profiles WHERE user_id=?').bind(id));
  operations.push(env.DB.prepare('DELETE FROM as_cars WHERE user_id=?').bind(id));
  operations.push(env.DB.prepare('DELETE FROM as_users WHERE id=? AND is_admin=0').bind(id));
  operations.push(env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'user_delete','user',id,JSON.stringify({email:target.email,cars:carIds.length,photos:'R2 files preserved for safety'})));
  await env.DB.batch(operations);return out({ok:true,cars:carIds.length,note:'Fotografitë në R2 ruhen për siguri; pastrimi i tyre bëhet veçmas.'});
 }
 if(p==='/api/admin/promotion-packages'&&method==='GET'){
  return out(promotionCatalogResponse(await promotionCatalog(env.DB)));
 }
 if(p==='/api/admin/promotion-packages'&&method==='POST'){
  const b=await body(req),prices=b?.prices;
  if(!b||Object.keys(b).some(k=>!['revision','prices'].includes(k))||!Number.isSafeInteger(b.revision)||b.revision<1||!prices||typeof prices!=='object'||Array.isArray(prices)||Object.keys(prices).length!==PROMOTION_PACKAGES.length||!PROMOTION_PACKAGES.every(p=>Object.hasOwn(prices,p.id)&&Number.isSafeInteger(prices[p.id])&&prices[p.id]>=1&&prices[p.id]<=1000000))return out({error:'Çmimet ose versioni nuk janë validë.'},400);
  await promotionCatalog(env.DB);
  const nonce=id(),json=JSON.stringify(Object.fromEntries(PROMOTION_PACKAGES.map(p=>[p.id,prices[p.id]])));
  const result=await env.DB.batch([
   env.DB.prepare("UPDATE as_promotion_catalog SET prices_json=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP,updated_by=?,update_nonce=? WHERE id=1 AND revision=?").bind(json,u.id,nonce,b.revision),
   env.DB.prepare("INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) SELECT ?,'promotion_prices_update','promotion_catalog','1',? WHERE EXISTS(SELECT 1 FROM as_promotion_catalog WHERE id=1 AND update_nonce=?)").bind(u.id,json,nonce)
  ]);
  if(!result[0].meta?.changes)return out({error:'Çmimet janë ndryshuar ndërkohë. Ringarko paketat para ruajtjes.'},409);
  return out(promotionCatalogResponse({prices_json:json,revision:b.revision+1}));
 }
 if(p==='/api/admin/promotions'&&method==='GET'){
  const r=await env.DB.prepare("SELECT p.*,CASE WHEN p.type='car' THEN COALESCE(NULLIF(TRIM(c.title),''),c.brand||' '||c.model) ELSE u.name END AS title,CASE WHEN p.enabled=1 AND p.starts_at<=datetime('now') AND p.ends_at>datetime('now') AND ((p.type='car' AND c.status='active') OR (p.type='dealer' AND u.role='autosallon')) THEN 1 ELSE 0 END AS live FROM as_admin_promotions p LEFT JOIN as_cars c ON p.type='car' AND c.id=p.target_id LEFT JOIN as_users u ON p.type='dealer' AND u.id=p.target_id ORDER BY p.position ASC,p.created_at DESC").all();return out({promotions:r.results||[]});
 }
 if(p==='/api/admin/promotions'&&method==='POST'){
  const b=await body(req),type=String(b?.type||''),id=String(b?.target_id||'');
  if(!['car','dealer'].includes(type)||!/^[0-9a-f-]{36}$/.test(id))return out({error:'Objektivi nuk është valid.'},400);
  const days=Number(b?.days),position=Number(b?.position);if(!Number.isInteger(days)||days<1||days>365||!Number.isInteger(position)||position<1||position>100)return out({error:'Afati ose pozicioni i pavlefshëm.'},400);
  const exists=type==='car'?await env.DB.prepare("SELECT id FROM as_cars WHERE id=? AND status='active'").bind(id).first():await env.DB.prepare("SELECT id FROM as_users WHERE id=? AND role='autosallon' AND COALESCE(is_admin,0)=0").bind(id).first();if(!exists)return out({error:'Objektivi nuk ekziston ose nuk është aktiv.'},404);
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
 if(p==='/api/admin/users'&&method==='GET'){
  await mailSchema(env.DB);const r=await env.DB.prepare('SELECT u.id,u.name,u.email,u.role,u.is_admin,u.created_at,CASE WHEN x.user_id IS NULL THEN 0 ELSE 1 END AS suspended,CASE WHEN v.user_id IS NULL THEN 0 ELSE 1 END AS email_verified FROM as_users u LEFT JOIN as_admin_suspensions x ON x.user_id=u.id LEFT JOIN as_verified_email v ON v.user_id=u.id AND v.email=u.email ORDER BY u.created_at DESC LIMIT 200').all();return out({users:r.results||[]});
 }
 if(p==='/api/admin/import-car/check-duplicate'&&method==='POST')return await adminDuplicateCheck(req,env,u);
 if(p==='/api/admin/import-car'&&method==='POST')return await publishWithPhotos(req,env,u,true);
 if(p==='/api/admin/cars'&&method==='GET'){
  const q=str(url.searchParams.get('q'),120),status=str(url.searchParams.get('status'),15),offset=Math.max(0,Math.min(100000,Math.trunc(Number(url.searchParams.get('offset'))||0))),limit=Math.max(1,Math.min(200,Math.trunc(Number(url.searchParams.get('limit'))||50)));if(status&&!['active','sold','deleted'].includes(status))return out({error:'Status i pavlefshëm.'},400);
  const where=" FROM as_cars c JOIN as_users u ON u.id=c.user_id WHERE (?='' OR c.status=?) AND (?='' OR instr(lower(c.brand||' '||c.model||' '||u.email||' '||u.name||' '||COALESCE(c.title,'')),lower(?))>0)";const args=[status,status,q,q];const [r,n]=await Promise.all([env.DB.prepare('SELECT c.id,c.brand,c.model,c.title,c.year,c.status,c.created_at,c.price,u.email,u.name AS seller'+where+' ORDER BY c.created_at DESC,c.id DESC LIMIT ? OFFSET ?').bind(...args,limit,offset).all(),env.DB.prepare('SELECT COUNT(*) AS n'+where).bind(...args).first()]);return out({cars:await withCarPaths(env.DB,r.results||[]),total:Number(n?.n||0)});
 }
 // Admin editor: existing listing fields only; never change its owner, ID or photos.
 const adminEdit=p.match(/^\/api\/admin\/cars\/([0-9a-f-]{36})\/edit$/);
 if(adminEdit&&(method==='GET'||method==='POST')){
  const cid=adminEdit[1],keys=['title','brand','model','year','km','price','city','fuel','gear','category','customs','phone','description','status'];
  const old=await env.DB.prepare('SELECT '+keys.join(',')+' FROM as_cars WHERE id=?').bind(cid).first();
  if(!old)return out({error:'Shpallja nuk u gjet.'},404);
  const snapshot=keys.map(k=>old[k]),revision=await sha(JSON.stringify(snapshot));
  if(method==='GET')return out({car:{id:cid,...old},revision});
  const b=await body(req);
  if(!b||typeof b!=='object'||Array.isArray(b)||typeof b.revision!=='string'||!b.changes||typeof b.changes!=='object'||Array.isArray(b.changes)||Object.keys(b.changes).some(k=>!keys.includes(k)))return out({error:'Kërkesë e pavlefshme.'},400);
  if(b.revision!==revision)return out({error:'Shpallja ka ndryshuar ndërkohë. Mbylle dhe hape përsëri.'},409);
  const changed={};const limits={title:100,brand:70,model:70,city:70,fuel:40,gear:40,category:35,customs:45,phone:35,description:2500,status:15};
  for(const [k,v] of Object.entries(b.changes)){
   let value;
   if(['price','year','km'].includes(k)){
    if(typeof v!=='number'||!Number.isFinite(v)||k==='price'&&(v<=0||v>10000000)||k==='year'&&(!Number.isInteger(v)||v<1950||v>new Date().getFullYear()+1)||k==='km'&&(!Number.isInteger(v)||v<0||v>3000000))return out({error:'Kontrollo çmimin, vitin dhe kilometrat.'},400);
    value=v;
   }else{
    if(typeof v!=='string'||v.trim().length>limits[k])return out({error:'Vlerë e pavlefshme: '+k},400);value=v.trim();
    if(['brand','model','city'].includes(k)&&!value)return out({error:'Marka, modeli dhe qyteti nuk mund të jenë bosh.'},400);
    if(k==='phone'&&(!/^\+?[0-9 ()-]{8,35}$/.test(value)||value.replace(/\D/g,'').length<8||value.replace(/\D/g,'').length>15))return out({error:'Numri i telefonit nuk është valid.'},400);
    if(k==='status'&&!['active','sold','deleted'].includes(value))return out({error:'Statusi nuk është valid.'},400);
    if(k==='category'&&!['','SUV','Sedan','Hatchback','Coupe','Karavan','Pickup','Minivan','Cabrio','Tjetër'].includes(value))return out({error:'Kategoria nuk është valide.'},400);
    if(k==='customs'&&!['','Me doganë të paguar','Pa doganë','Me regjistrim RKS'].includes(value))return out({error:'Statusi i doganës nuk është valid.'},400);
   }
   if(value!==old[k])changed[k]=value;
  }
  const fields=Object.keys(changed);
  if(!fields.length)return out({ok:true,changed:0});
  const guard='id=? AND '+keys.map(k=>k+' IS ?').join(' AND ');
  const fieldsSQL=fields.map(k=>k+'=?').join(',')+(Object.hasOwn(changed,'status')&&changed.status!=='active'?',pinned=0':'');
  // Both statements use the same comparison guard and run in one database transaction.
  const result=await env.DB.batch([
   env.DB.prepare("INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM as_cars WHERE "+guard+")").bind(u.id,'car_edit','car',cid,JSON.stringify({fields}),cid,...snapshot),
   env.DB.prepare('UPDATE as_cars SET '+fieldsSQL+' WHERE '+guard).bind(...fields.map(k=>changed[k]),cid,...snapshot)
  ]);
  if(!result[1]?.meta?.changes)return out({error:'Shpallja ka ndryshuar ndërkohë. Mbylle dhe hape përsëri.'},409);
  return out({ok:true,changed:fields.length});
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
  const r=await env.DB.prepare("UPDATE as_cars SET status=?,pinned=CASE WHEN ?='active' THEN pinned ELSE 0 END WHERE id=?").bind(b.status,b.status,carMatch[1]).run();if(!r.meta.changes)return out({error:'Vetura nuk u gjet.'},404);await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'car_status','car',carMatch[1],b.status).run();return out({ok:true,changed:r.meta.changes});
 }
if(p==='/api/admin/dealers/order'&&method==='POST'){
 const b=await body(req);const ids=b?.ids;
 if(!Array.isArray(ids)||ids.length>200||new Set(ids).size!==ids.length||ids.some(x=>typeof x!=='string'||!/^[0-9a-f-]{36}$/.test(x)))return out({error:'Renditje e pavlefshme.'},400);
 const known=await env.DB.prepare("SELECT id FROM as_users WHERE role='autosallon' AND COALESCE(is_admin,0)=0").all();const valid=new Set((known.results||[]).map(x=>x.id));if(ids.some(x=>!valid.has(x)))return out({error:'Autosallon i panjohur.'},400);
 await env.DB.batch(ids.map((id,i)=>env.DB.prepare('INSERT INTO as_dealer_order (user_id,position) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET position=excluded.position').bind(id,i+1)));
 await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'dealer_order','dealers','all',JSON.stringify(ids)).run();return out({ok:true});
}
if(p==='/api/admin/dealers'&&method==='GET'){
 const u=await user(req,env.DB);if(!u||u.is_admin!==1)return out({error:'Vetëm administratori.'},403);
 await dealerVerificationSchema(env.DB);
 const r=await env.DB.prepare("SELECT u.id,u.name,COALESCE(p.featured,0) featured,ord.position,u.is_admin,CASE WHEN v.user_id IS NULL THEN 0 ELSE 1 END AS dealer_verified,v.verified_at,CASE WHEN x.user_id IS NULL THEN 0 ELSE 1 END AS suspended FROM as_users u LEFT JOIN as_dealer_profiles p ON p.user_id=u.id LEFT JOIN as_dealer_order ord ON ord.user_id=u.id LEFT JOIN as_dealer_verifications v ON v.user_id=u.id LEFT JOIN as_admin_suspensions x ON x.user_id=u.id WHERE u.role='autosallon' AND COALESCE(u.is_admin,0)=0 ORDER BY CASE WHEN ord.position IS NULL THEN 1 ELSE 0 END,ord.position,u.name").all();return out({dealers:r.results||[]});
}
const verifyDealer=p.match(/^\/api\/admin\/dealers\/([0-9a-f-]{36})\/verification$/);
if(verifyDealer&&method==='POST'){
 const b=await body(req),uid=verifyDealer[1];
 if(typeof b?.verified!=='boolean')return out({error:'Status i pavlefshëm verifikimi.'},400);
 const d=await env.DB.prepare("SELECT u.id,CASE WHEN x.user_id IS NULL THEN 0 ELSE 1 END AS suspended FROM as_users u LEFT JOIN as_admin_suspensions x ON x.user_id=u.id WHERE u.id=? AND u.role='autosallon' AND COALESCE(u.is_admin,0)=0").bind(uid).first();
 if(!d)return out({error:'Autosalloni nuk ekziston.'},404);
 if(b.verified&&d.suspended)return out({error:'Riaktivizo autosallonin para verifikimit.'},409);
 await dealerVerificationSchema(env.DB);
 const old=await env.DB.prepare('SELECT verified_at FROM as_dealer_verifications WHERE user_id=?').bind(uid).first();
 if(!!old===b.verified)return out({ok:true,verified:b.verified,verified_at:old?.verified_at||null});
 const now=Date.now(),change=b.verified?env.DB.prepare('INSERT INTO as_dealer_verifications(user_id,verified_at,verified_by) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET verified_at=excluded.verified_at,verified_by=excluded.verified_by').bind(uid,now,u.id):env.DB.prepare('DELETE FROM as_dealer_verifications WHERE user_id=?').bind(uid);
 await env.DB.batch([change,env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,b.verified?'dealer_verify':'dealer_unverify','dealer',uid,'')]);
 return out({ok:true,verified:b.verified,verified_at:b.verified?now:null});
}
if(p==='/api/admin/dealers/featured'&&method==='POST'){
 const u=await user(req,env.DB);if(!u||u.is_admin!==1)return out({error:'Vetëm administratori.'},403);const b=await body(req);
 if(!/^[0-9a-f-]{36}$/.test(String(b?.id||''))||typeof b?.featured!=='boolean')return out({error:'Kërkesë e pavlefshme.'},400);
 const result=await env.DB.prepare("INSERT INTO as_dealer_profiles (user_id,slug,featured) SELECT id,lower(replace(name,' ','-'))||'-'||substr(id,1,6),? FROM as_users WHERE id=? AND role='autosallon' AND COALESCE(is_admin,0)=0 ON CONFLICT(user_id) DO UPDATE SET featured=excluded.featured").bind(b.featured?1:0,b.id).run();if(!result.meta?.changes)return out({error:'Autosalloni nuk u gjet.'},404);await env.DB.prepare('INSERT INTO as_admin_audit(actor_id,action,target_type,target_id,details) VALUES (?,?,?,?,?)').bind(u.id,'dealer_featured','dealer',b.id,String(!!b.featured)).run();return out({ok:true});
}
if(p==='/api/admin/delete-requests'&&method==='GET'){
 const u=await user(req,env.DB);if(!u||u.is_admin!==1)return out({error:'Vetëm administratori.'},403);
 const r=await env.DB.prepare('SELECT r.user_id,r.created_at,u.name,u.email FROM as_deletion_requests r JOIN as_users u ON u.id=r.user_id ORDER BY r.created_at DESC').all();return out({requests:r.results||[]});
}
 return out({error:'Endpoint not found'},404);
}

if(p==='/api/account/delete-request'&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 await env.DB.prepare('INSERT OR IGNORE INTO as_deletion_requests (user_id) VALUES (?)').bind(u.id).run();return out({ok:true,message:'Kërkesa u regjistrua.'});
}
if(p==='/api/favorites'&&method==='GET'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 await favoritesSchema(env.DB);
 if(url.searchParams.get('idsOnly')==='1'){const r=await env.DB.prepare("SELECT c.id FROM as_favorites f JOIN as_cars c ON c.id=f.car_id WHERE f.user_id=? AND c.status='active'").bind(u.id).all();return out({ids:(r.results||[]).map(x=>x.id)})}
 await dealerVerificationSchema(env.DB);
 const r=await env.DB.prepare("SELECT c.*,u.name AS seller,u.role AS seller_role,u.is_admin AS seller_is_admin,"+dealerVerifiedSQL+" AS dealer_verified FROM as_favorites f JOIN as_cars c ON c.id=f.car_id JOIN as_users u ON u.id=c.user_id WHERE f.user_id=? AND c.status='active' ORDER BY c.created_at DESC,c.id DESC").bind(u.id).all();const cars=(await attachPhotos(r.results||[])).map(safeCar);return out({ids:cars.map(x=>x.id),cars});
}
if(p==='/api/favorites'&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);const b=await body(req);
 if(!/^[0-9a-f-]{36}$/.test(String(b?.carId||'')))return out({error:'Vetura nuk është valide.'},400);
 if(typeof b.saved!=='boolean')return out({error:'Veprim i pavlefshëm.'},400);await favoritesSchema(env.DB);if(b.saved){const active=await env.DB.prepare("SELECT id FROM as_cars WHERE id=? AND status='active'").bind(b.carId).first();if(!active)return out({error:'Vetura nuk është më aktive.'},404);await env.DB.prepare("INSERT OR IGNORE INTO as_favorites (user_id,car_id) SELECT ?,id FROM as_cars WHERE id=? AND status='active'").bind(u.id,b.carId).run();}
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
 const feed=await env.DB.prepare("SELECT c.id,c.brand,c.model,c.title,c.year,c.price,c.city,c.created_at,c.user_id AS dealer_id,u.name AS dealer_name FROM as_cars c JOIN as_dealer_follows f ON f.dealer_id=c.user_id JOIN as_users u ON u.id=c.user_id WHERE f.user_id=? AND c.status='active' ORDER BY c.created_at DESC,c.id DESC LIMIT 60").bind(u.id).all();
 return out({dealerIds:ids,dealers:followed.results||[],cars:feed.results||[]});
}
if(p==='/api/follows'&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 const b=await body(req);const dealerId=String(b?.dealerId||'');
 if(!/^[0-9a-f-]{36}$/.test(dealerId))return out({error:'Autosallon i pavlefshëm.'},400);
 if(b.follow===true){
  const r=await env.DB.prepare("INSERT OR IGNORE INTO as_dealer_follows (user_id,dealer_id) SELECT ?,id FROM as_users WHERE id=? AND role='autosallon' AND COALESCE(is_admin,0)=0 AND id<>?").bind(u.id,dealerId,u.id).run();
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
 return new Response(obj.body,{headers:{'content-type':obj.httpMetadata?.contentType||'image/jpeg','cache-control':'public, max-age=3600','x-content-type-options':'nosniff'}});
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
 const key=dealerSlugMatch[1];await dealerVerificationSchema(env.DB);
 const r=await env.DB.prepare("SELECT u.id,u.name,COUNT(c.id) AS car_count,p.slug,p.address,p.city,p.phone,p.whatsapp,p.hours,p.instagram,p.facebook,p.logo_url,p.cover_url,COALESCE(p.featured,0) featured,"+dealerVerifiedSQL+" AS dealer_verified FROM as_users u LEFT JOIN as_dealer_profiles p ON p.user_id=u.id LEFT JOIN as_cars c ON c.user_id=u.id AND c.status='active' WHERE u.role='autosallon' AND COALESCE(u.is_admin,0)=0 AND (lower(p.slug)=lower(?) OR u.id=?) GROUP BY u.id,u.name LIMIT 1").bind(key,key).first();
 if(!r)return out({error:'Autosalloni nuk u gjet.'},404);
 return out({dealer:r});
}
if(p==='/api/home/promotions'&&method==='GET'){
 // Independently rank each paid placement type so banners and dealers cannot crowd out sponsored cars.
 const promotionQuery="SELECT p.type,p.target_id,p.position,p.ends_at,CASE WHEN p.type='car' THEN COALESCE(NULLIF(TRIM(c.title),''),c.brand||' '||c.model) ELSE u.name END AS title,c.brand,c.model,c.price,c.year,c.km,c.fuel,COALESCE((SELECT photo_key FROM as_car_photos WHERE car_id=c.id ORDER BY position ASC,created_at ASC LIMIT 1),c.photo_key) AS photo_key,CASE WHEN p.type='car' THEN c.city ELSE dp.city END AS city,dp.cover_url,dp.slug FROM as_admin_promotions p LEFT JOIN as_cars c ON p.type='car' AND c.id=p.target_id AND c.status='active' LEFT JOIN as_users u ON p.type='dealer' AND u.id=p.target_id AND u.role='autosallon' AND COALESCE(u.is_admin,0)=0 LEFT JOIN as_dealer_profiles dp ON dp.user_id=u.id WHERE p.type=? AND p.enabled=1 AND p.starts_at<=datetime('now') AND p.ends_at>datetime('now') AND ((p.type='car' AND c.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM as_admin_suspensions x WHERE x.user_id=c.user_id)) OR (p.type='dealer' AND u.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM as_admin_suspensions x WHERE x.user_id=u.id))) ORDER BY p.position,p.created_at DESC,p.target_id LIMIT 20";
 const [cars,dealers,banners]=await Promise.all([env.DB.prepare(promotionQuery).bind('car').all(),env.DB.prepare(promotionQuery).bind('dealer').all(),env.DB.prepare('SELECT id,title,image_url,link_url,position FROM as_admin_banners WHERE enabled=1 ORDER BY position,id LIMIT 10').all()]);
 const linkedCars=await withCarPaths(env.DB,(cars.results||[]).map(x=>({...x,id:x.target_id})));return out({promotions:[...linkedCars,...(dealers.results||[])],banners:banners.results||[]});
}
if(p==='/api/dealers'&&method==='GET'){
 // Parameterized search: matches partial names and cities, including mixed case.
 const q=str(url.searchParams.get('q'),80).trim();
 const city=str(url.searchParams.get('city'),70).trim();
 await dealerVerificationSchema(env.DB);
 const sql="SELECT u.id,u.name,COUNT(c.id) AS car_count,p.slug,p.address,p.city,p.phone,p.whatsapp,p.hours,p.instagram,p.facebook,p.logo_url,p.cover_url,COALESCE(p.featured,0) featured,"+dealerVerifiedSQL+" AS dealer_verified FROM as_users u LEFT JOIN as_cars c ON c.user_id=u.id AND c.status='active' LEFT JOIN as_dealer_profiles p ON p.user_id=u.id LEFT JOIN as_dealer_order ord ON ord.user_id=u.id WHERE u.role='autosallon' AND COALESCE(u.is_admin,0)=0 AND (?='' OR instr(lower(u.name),lower(?))>0 OR instr(lower(COALESCE(p.city,'')),lower(?))>0) AND (?='' OR lower(COALESCE(p.city,''))=lower(?)) GROUP BY u.id,u.name ORDER BY CASE WHEN ord.position IS NULL THEN 1 ELSE 0 END,ord.position,featured DESC,car_count DESC,u.name ASC LIMIT 200";
 const r=await env.DB.prepare(sql).bind(q,q,q,city,city).all();return out({dealers:r.results||[]});
}
function attachPhotos(rows){return attachPublicPhotos(env.DB,rows)}
// Inventory filter options: only distinct public active makes/model labels, no private data.
if(p==='/api/car-filters'&&method==='GET'){
 const result=await env.DB.prepare("SELECT DISTINCT brand,model FROM as_cars WHERE status='active' ORDER BY brand COLLATE NOCASE,model COLLATE NOCASE").all();
 const groups=new Map();
 for(const row of result.results||[]){const brand=filterBrandLabel(row.brand),key=filterBrandValue(brand),model=String(row.model||'').trim();if(!key)continue;if(!groups.has(key))groups.set(key,{brand,models:new Set()});if(model)groups.get(key).models.add(model)}
 return out({brands:[...groups.values()].map(({brand,models})=>({brand,models:[...models]}))});
}
const similarMatch=p.match(/^\/api\/cars\/([0-9a-f-]{36})\/similar$/);
if(similarMatch&&method==='GET'){
 const car=await env.DB.prepare("SELECT id,brand,model,price,year FROM as_cars WHERE id=? AND status IN ('active','sold')").bind(similarMatch[1]).first();if(!car)return out({cars:[]});
 const words=filterWords(car.model).split(' '),family=words[0]==='golf'&&/^[2-8]$/.test(words[1]||'')?words.slice(0,2).join(' '):words[0];
 const model=filterModelCondition(family,car.brand);
 await dealerVerificationSchema(env.DB);
 const query="SELECT c.id,c.brand,c.model,c.title,c.year,c.km,c.price,c.city,c.fuel,c.gear,c.category,c.customs,c.photo_key,c.created_at,c.status,c.pinned,u.name AS seller,u.role AS seller_role,u.is_admin AS seller_is_admin,"+dealerVerifiedSQL+" AS dealer_verified,(SELECT photo_key FROM as_car_photos WHERE car_id=c.id ORDER BY position,created_at LIMIT 1) AS first_photo FROM as_cars c JOIN as_users u ON c.user_id=u.id WHERE c.status='active' AND c.id<>? AND "+filterBrandSQL('c.brand')+"=? ORDER BY CASE WHEN "+model.sql+" THEN 0 ELSE 1 END,abs(c.price-?),abs(c.year-?),c.created_at DESC,c.id DESC LIMIT 4";
 const rows=(await env.DB.prepare(query).bind(car.id,filterBrandValue(car.brand),...model.args,car.price,car.year).all()).results||[];
 return out({cars:(await withCarPaths(env.DB,rows)).map(r=>compactCar({...r,photos:r.first_photo?[r.first_photo]:r.photo_key?[r.photo_key]:[]}))});
}
if(method==='GET'&&p.startsWith('/api/cars/')&&(carUuid.test(p.split('/')[3]||'')||publicCarKey.test(p.split('/')[3]||''))&&p.split('/').length===4){
 const car=await publicCarDetail(env.DB,p.split('/')[3]);if(!car)return out({error:'Vetura nuk u gjet.'},404);
 return out({car});
}
if(p==='/api/cars'&&method==='GET'){
 await dealerVerificationSchema(env.DB);
 const compact=url.searchParams.get('compact')==='1';const rawLimit=Number(url.searchParams.get('limit'));const rawOffset=Number(url.searchParams.get('offset'));const limit=Number.isFinite(rawLimit)&&rawLimit>0?Math.min(500,Math.max(1,Math.trunc(rawLimit))):50;const offset=Number.isFinite(rawOffset)&&rawOffset>=0?Math.min(100000,Math.trunc(rawOffset)):0;const columns=compact?'c.id,c.user_id,c.brand,c.model,c.title,c.year,c.km,c.price,c.city,c.fuel,c.gear,c.category,c.customs,c.photo_key,c.created_at,c.status,c.pinned,(SELECT photo_key FROM as_car_photos WHERE car_id=c.id ORDER BY position ASC,created_at ASC LIMIT 1) AS first_photo':'c.*';let sql='SELECT '+columns+',u.name AS seller,u.role AS seller_role,u.is_admin AS seller_is_admin,'+dealerVerifiedSQL+' AS dealer_verified FROM as_cars c JOIN as_users u ON c.user_id=u.id WHERE c.status=\'active\'';const args=[];
 const seller=str(url.searchParams.get('seller'),20);if(seller==='autosallon')sql+=" AND u.role='autosallon' AND COALESCE(u.is_admin,0)=0";else if(seller==='privat')sql+=" AND (COALESCE(u.role,'')<>'autosallon' OR COALESCE(u.is_admin,0)<>0)";else if(seller)return out({error:'Lloji i shitësit nuk është i vlefshëm.'},400);
 const dealer=str(url.searchParams.get('dealer'),80);if(dealer){if(!/^[0-9a-f-]{36}$/.test(dealer))return out({error:'Autosallon i pavlefshëm.'},400);sql+=' AND c.user_id=?';args.push(dealer)}const rawIds=url.searchParams.get('ids');if(rawIds!==null){const ids=[...new Set(rawIds.split(',').filter(x=>/^[0-9a-f-]{36}$/.test(x)))].slice(0,48);if(!ids.length)return out({cars:[],hasMore:false,nextOffset:0,total:0});sql+=' AND c.id IN ('+ids.map(()=>'?').join(',')+')';args.push(...ids)}const brand=str(url.searchParams.get('brand'),70),model=str(url.searchParams.get('model'),70);if(brand){sql+=' AND '+filterBrandSQL('c.brand')+'=?';args.push(filterBrandValue(brand))}if(model){const filter=filterModelCondition(model,brand);sql+=' AND '+filter.sql;args.push(...filter.args)}for(const k of ['city','fuel','gear','category','customs']){const v=str(url.searchParams.get(k),70);if(v){sql+=` AND lower(c.${k})=lower(?)`;args.push(v)}}const q=str(url.searchParams.get('q'),120);if(q){sql+=" AND instr(lower(c.brand||' '||c.model||' '||c.city||' '||COALESCE(c.title,'')),lower(?))>0";args.push(q)}for(const [key,op] of [['minPrice','>='],['maxPrice','<='],['minYear','>='],['maxYear','<='],['minKm','>='],['maxKm','<=']]){const val=url.searchParams.get(key);if(val!==null&&val!==''&&Number.isFinite(Number(val))){sql+=' AND c.'+({minPrice:'price',maxPrice:'price',minYear:'year',maxYear:'year',minKm:'km',maxKm:'km'}[key])+op+'?';args.push(Number(val))}}// Run independent listing queries together; count has no photo/verification projections.
 const filters=sql,argsForFilters=args.slice();const countQuery=env.DB.prepare('SELECT COUNT(*) AS n '+filters.slice(filters.indexOf(' FROM as_cars c JOIN as_users u'))).bind(...argsForFilters);
 const wantPromos=url.searchParams.get('promotions')==='1'&&offset===0&&!dealer&&rawIds===null;
 const promoWork=wantPromos?Promise.resolve().then(()=>env.DB.prepare("SELECT matching.*,p.position AS promotion_position,p.ends_at AS promotion_ends_at FROM ("+filters+") matching JOIN as_admin_promotions p ON p.type='car' AND p.target_id=matching.id WHERE p.enabled=1 AND p.starts_at<=datetime('now') AND p.ends_at>datetime('now') AND NOT EXISTS(SELECT 1 FROM as_admin_suspensions x WHERE x.user_id=matching.user_id) ORDER BY p.position,p.created_at DESC,p.target_id LIMIT 20").bind(...argsForFilters).all()).catch(()=>{console.warn('Sponsored listings unavailable');return {results:[]}}):Promise.resolve({results:[]});
 const sortMap={newest:'c.created_at DESC',price_asc:'c.price ASC, c.created_at DESC',price_desc:'c.price DESC, c.created_at DESC',year_desc:'c.year DESC, c.created_at DESC',year_asc:'c.year ASC, c.created_at DESC',km_asc:'c.km ASC, c.created_at DESC',km_desc:'c.km DESC, c.created_at DESC'};const sort=url.searchParams.get('sort')||'newest';sql+=' ORDER BY '+(dealer?'c.pinned DESC, ':'')+(Object.hasOwn(sortMap,sort)?sortMap[sort]:sortMap.newest)+', c.id DESC LIMIT ? OFFSET ?';args.push(limit+1,offset);
 const [count,result,promoted]=await Promise.all([countQuery.first(),env.DB.prepare(sql).bind(...args).all(),promoWork]);const total=Number(count?.n||0),rows=result.results||[],organic=rows.slice(0,limit),sponsored=promoted.results||[],hasMore=rows.length>limit;
 // One shared URL mapping lookup; compact results include only the real primary photo.
 const linked=compact?(await withCarPaths(env.DB,[...organic,...sponsored])).map(r=>({...r,photos:r.first_photo?[r.first_photo]:r.photo_key?[r.photo_key]:[]})):await attachPhotos([...organic,...sponsored]);
 const serialize=compact?compactCar:safeCar;
 const promotions=linked.slice(organic.length).map(r=>({...serialize(r),type:'car',target_id:r.id,title:listingLabel(r),position:r.promotion_position,ends_at:r.promotion_ends_at}));
 return out({cars:linked.slice(0,organic.length).map(serialize),hasMore,nextOffset:offset+Math.min(rows.length,limit),total,promotions});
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
if(p==='/api/cars/mine'&&method==='GET'){const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);const r=await env.DB.prepare("SELECT c.*,u.name AS seller,u.role AS seller_role,u.is_admin AS seller_is_admin FROM as_cars c JOIN as_users u ON u.id=c.user_id WHERE c.user_id=? AND c.status IN ('active','sold') ORDER BY c.created_at DESC").bind(u.id).all();return out({cars:(await attachPhotos(r.results||[])).map(safeCar)})}
if(p==='/api/cars/with-photos'&&method==='POST'){const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);return await publishWithPhotos(req,env,u,false)}
if(p==='/api/cars'&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);const b=await body(req);if(!b)return out({error:'Invalid request'},400);
 const title=str(b.title,100),brand=str(b.brand,70),model=str(b.model,70),city=str(b.city,70),year=Number(b.year),km=Number(b.km),price=Number(b.price),phone=str(b.phone,35),fuel=str(b.fuel,40),gear=str(b.gear,40),description=str(b.description,2500);
 if(!brand||!model||!city||!phone||!Number.isInteger(year)||year<1950||year>new Date().getFullYear()+1||!Number.isInteger(km)||km<0||km>3000000||!Number.isFinite(price)||price<=0||price>10000000)return out({error:'Kontrollo të dhënat e veturës.'},400);
 const category=str(b.category,35),customs=str(b.customs,45);
 if(!['','SUV','Sedan','Hatchback','Coupe','Karavan','Pickup','Minivan','Cabrio','Tjetër'].includes(category)||!['','Me doganë të paguar','Pa doganë','Me regjistrim RKS'].includes(customs))return out({error:'Kategori ose status dogane i pavlefshëm.'},400);
 const dup=await env.DB.prepare("SELECT id FROM as_cars WHERE user_id=? AND lower(brand)=lower(?) AND lower(model)=lower(?) AND year=? AND km=? AND price=? AND status='active' LIMIT 1").bind(u.id,brand,model,year,km,price).first();if(dup)return out({error:'Kjo veturë duket se është publikuar tashmë në llogarinë tënde.'},409);
 const cid=id();await env.DB.prepare('INSERT INTO as_cars (id,user_id,brand,model,year,km,price,city,fuel,gear,phone,description,category,customs,title) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(cid,u.id,brand,model,year,km,price,city,fuel,gear,phone,description,category,customs,title).run();return out({ok:true,id:cid,public_path:await publishedCarPath(env.DB,{id:cid,brand,model,year})},201)
}
// Owner-controlled sale status. Never deletes a listing or its photos.
const ownStatus=p.match(/^\/api\/cars\/([0-9a-f-]{36})\/status$/);
if(ownStatus&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 const b=await body(req);if(!b||!['active','sold'].includes(b.status))return out({error:'Status i pavlefshëm.'},400);
 const result=await env.DB.prepare("UPDATE as_cars SET status=?,pinned=CASE WHEN ?='sold' THEN 0 ELSE pinned END WHERE id=? AND user_id=? AND status IN ('active','sold')").bind(b.status,b.status,ownStatus[1],u.id).run();
 return result.meta?.changes?out({ok:true,status:b.status}):out({error:'Shpallja nuk u gjet.'},404);
}
// Owner-only quick edit, with strict price validation and bounded text.
const ownEdit=p.match(/^\/api\/cars\/([0-9a-f-]{36})\/edit$/);
if(ownEdit&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 const multipart=/^multipart\/form-data;/i.test(req.headers.get('content-type')||'');let b,files=[];
 if(multipart){if(Number(req.headers.get('content-length')||0)>16*1024*1024)return out({error:'Ngarkimi është tepër i madh.'},413);try{const form=await req.formData();b=JSON.parse(String(form.get('data')||''));files=form.getAll('photos')}catch{return out({error:'Të dhëna të pavlefshme.'},400)}}else b=await body(req);
 if(!b||typeof b!=='object'||Array.isArray(b))return out({error:'Kërkesë e pavlefshme.'},400);
 const fields=[],values=[];
 if(Object.prototype.hasOwnProperty.call(b,'price')){const price=Number(b.price);if(!Number.isFinite(price)||price<=0||price>10000000)return out({error:'Çmimi nuk është valid.'},400);fields.push('price=?');values.push(price)}
 for(const [key,max] of [['title',100],['description',2500],['phone',35],['brand',70],['model',70],['city',70],['fuel',40],['gear',40],['category',35],['customs',45]])if(Object.prototype.hasOwnProperty.call(b,key)){const value=str(b[key],max);if(['brand','model','city'].includes(key)&&!value)return out({error:'Plotëso markën, modelin dhe qytetin.'},400);if(key==='phone'&&(value.replace(/\D/g,'').length<8||value.replace(/\D/g,'').length>15))return out({error:'Numri i telefonit nuk është valid.'},400);fields.push(key+'=?');values.push(value)}
 for(const key of ['year','km'])if(Object.prototype.hasOwnProperty.call(b,key)){const n=Number(b[key]);if(!Number.isInteger(n)||(key==='year'&&(n<1950||n>new Date().getFullYear()+1))||(key==='km'&&(n<0||n>3000000)))return out({error:'Viti ose kilometrat nuk janë validë.'},400);fields.push(key+'=?');values.push(n)}
 if(Object.prototype.hasOwnProperty.call(b,'customs')&&!['','Me doganë të paguar','Pa doganë','Me regjistrim RKS'].includes(b.customs))return out({error:'Statusi i doganës nuk është valid.'},400);
 if(Object.prototype.hasOwnProperty.call(b,'category')&&!['','SUV','Sedan','Hatchback','Coupe','Karavan','Pickup','Minivan','Cabrio','Tjetër'].includes(b.category))return out({error:'Kategoria nuk është valide.'},400);
 if(!fields.length)return out({error:'Nuk ka ndryshime.'},400);
 if(multipart){
  const cid=ownEdit[1],car=await env.DB.prepare("SELECT id,photo_key FROM as_cars WHERE id=? AND user_id=? AND status IN ('active','sold')").bind(cid,u.id).first();
  if(!car)return out({error:'Shpallja nuk u gjet.'},404);
  const rows=(await env.DB.prepare('SELECT photo_key FROM as_car_photos WHERE car_id=? ORDER BY position ASC,created_at ASC').bind(cid).all()).results||[];
  const existing=rows.length?rows.map(x=>x.photo_key):car.photo_key?[car.photo_key]:[];
  if(!Array.isArray(b.expected_photos)||JSON.stringify(b.expected_photos)!==JSON.stringify(existing))return out({error:'Fotografitë kanë ndryshuar. Mbylle dhe hape sërish editimin.'},409);
  if(files.length+existing.length>10||files.some(f=>typeof f==='string'||!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size<100||f.size>4*1024*1024)||files.reduce((n,f)=>n+f.size,0)>12*1024*1024)return out({error:'Maksimumi 10 fotografi gjithsej; JPG, PNG ose WebP deri 4 MB për foto dhe 12 MB për ngarkim.'},400);
  const selected=b.main_photo_key;
  if((existing.length&&!existing.includes(selected))||(!existing.length&&selected!=null&&selected!==''))return out({error:'Zgjedh një fotografi kryesore të vlefshme.'},400);
  if(files.length&&!env.PHOTOS)return out({error:'Ruajtja e fotografive nuk është lidhur.'},503);
  const validated=[];
  for(const f of files){const bytes=new Uint8Array(await f.arrayBuffer());const valid=f.type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:f.type==='image/png'?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80;if(!valid)return out({error:'Një fotografi ka format të pavlefshëm.'},415);validated.push({bytes,type:f.type})}
  const stored=[];
  try{
   for(const f of validated){const key=`cars/${cid}/${id()}`;await env.PHOTOS.put(key,f.bytes,{httpMetadata:{contentType:f.type}});stored.push(key)}
   const ordered=[...(selected?[selected,...existing.filter(k=>k!==selected)]:existing),...stored];
   const stmts=[env.DB.prepare('UPDATE as_cars SET '+fields.join(',')+",photo_key=? WHERE id=? AND user_id=? AND status IN ('active','sold')").bind(...values,ordered[0]||car.photo_key||'',cid,u.id)];
   for(let i=0;i<ordered.length;i++){const key=ordered[i];if(rows.some(r=>r.photo_key===key))stmts.push(env.DB.prepare('UPDATE as_car_photos SET position=? WHERE car_id=? AND photo_key=?').bind(i,cid,key));else stmts.push(env.DB.prepare('INSERT INTO as_car_photos (id,car_id,photo_key,position) VALUES (?,?,?,?)').bind(id(),cid,key,i))}
   await env.DB.batch(stmts);return out({ok:true,photos:ordered});
  }catch(e){for(const key of stored)await env.PHOTOS.delete(key).catch(()=>{});throw e}
 }
 const result=await env.DB.prepare('UPDATE as_cars SET '+fields.join(',')+" WHERE id=? AND user_id=? AND status IN ('active','sold')").bind(...values,ownEdit[1],u.id).run();
 return result.meta?.changes?out({ok:true}):out({error:'Shpallja nuk u gjet.'},404);
}
const m=p.match(/^\/api\/cars\/([0-9a-f-]{36})$/);if(m&&method==='DELETE'){const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);const r=await env.DB.prepare('UPDATE as_cars SET status=\'deleted\' WHERE id=? AND user_id=?').bind(m[1],u.id).run();return out({ok:true,changed:r.meta.changes})}
const mainPhoto=p.match(/^\/api\/cars\/([0-9a-f-]{36})\/main-photo$/);
if(mainPhoto&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);
 const b=await body(req),position=Number(b?.position);if(!Number.isInteger(position)||position<0||position>9)return out({error:'Fotografi e pavlefshme.'},400);
 const own=await env.DB.prepare("SELECT id FROM as_cars WHERE id=? AND user_id=? AND status='active'").bind(mainPhoto[1],u.id).first();if(!own)return out({error:'Shpallja nuk u gjet.'},404);
 const pics=await env.DB.prepare('SELECT photo_key FROM as_car_photos WHERE car_id=? ORDER BY position ASC,created_at ASC').bind(mainPhoto[1]).all();const keys=(pics.results||[]).map(x=>x.photo_key);if(!keys[position])return out({error:'Fotografia nuk u gjet.'},404);
 // Reorder positions so the selected photo becomes first, including the image used by cards.
 const ordered=[keys[position],...keys.filter((_,i)=>i!==position)];
 const updates=ordered.map((key,i)=>env.DB.prepare('UPDATE as_car_photos SET position=? WHERE car_id=? AND photo_key=?').bind(i,mainPhoto[1],key));
 await env.DB.batch([...updates,env.DB.prepare('UPDATE as_cars SET photo_key=? WHERE id=?').bind(keys[position],mainPhoto[1])]);return out({ok:true,photos:ordered});
}
const pm=p.match(/^\/api\/cars\/([0-9a-f-]{36})\/photo$/);
if(pm&&method==='POST'){
 const u=await user(req,env.DB);if(!u)return out({error:'Kyçu së pari.'},401);if(!env.PHOTOS)return out({error:'Cloudflare R2 nuk është lidhur ende.'},503);
 const car=await env.DB.prepare('SELECT id FROM as_cars WHERE id=? AND user_id=? AND status=\'active\'').bind(pm[1],u.id).first();if(!car)return out({error:'Shpallja nuk u gjet.'},404);
 const type=req.headers.get('content-type')||'';if(!['image/jpeg','image/png','image/webp'].includes(type))return out({error:'Përdor JPG, PNG ose WebP.'},415);
 const data=await req.arrayBuffer();if(data.byteLength>4*1024*1024||data.byteLength<100)return out({error:'Fotografia duhet të jetë deri në 4 MB.'},413);
 const bytes=new Uint8Array(data);const valid=type==='image/jpeg'?bytes[0]===255&&bytes[1]===216:type==='image/png'?bytes[0]===137&&bytes[1]===80:bytes[0]===82&&bytes[1]===73&&bytes[8]===87;
 if(!valid)return out({error:'Format i pavlefshëm.'},415);
 const count=await env.DB.prepare('SELECT COUNT(*) AS n FROM as_car_photos WHERE car_id=?').bind(pm[1]).first();if(count.n>=10)return out({error:'Maksimumi është 10 fotografi.'},409);
 const key=`cars/${pm[1]}/${id()}`;await env.PHOTOS.put(key,data,{httpMetadata:{contentType:type}});
 try{await env.DB.prepare('INSERT INTO as_car_photos (id,car_id,photo_key,position) VALUES (?,?,?,?)').bind(id(),pm[1],key,count.n).run();if(count.n===0)await env.DB.prepare('UPDATE as_cars SET photo_key=? WHERE id=?').bind(key,pm[1]).run()}catch(e){await env.PHOTOS.delete(key);throw e}return out({ok:true,key,count:count.n+1});
}
const photo=p.match(/^\/api\/photos\/([0-9a-f-]{36})(?:\/([0-9]))?$/);if(photo&&method==='GET'){
 if(!env.PHOTOS)return out({error:'Photos unavailable'},503);
 const index=Number(photo[2]||0),version=url.searchParams.get('v');
 const row=version?await env.DB.prepare("SELECT COALESCE((SELECT photo_key FROM as_car_photos WHERE car_id=c.id AND photo_key=? LIMIT 1),CASE WHEN c.photo_key=? THEN c.photo_key END) AS photo_key FROM as_cars c WHERE c.id=? AND c.status IN ('active','sold')").bind(version,version,photo[1]).first():await env.DB.prepare("SELECT COALESCE((SELECT photo_key FROM as_car_photos WHERE car_id=c.id ORDER BY position ASC,created_at ASC LIMIT 1 OFFSET ?),CASE WHEN ?=0 THEN c.photo_key END) AS photo_key FROM as_cars c WHERE c.id=? AND c.status IN ('active','sold')").bind(index,index,photo[1]).first();
 const key=row?.photo_key;if(!key)return out({error:'Photo missing'},404);
 const etag='"'+encodeURIComponent(key)+'"',headers={'etag':etag,'cache-control':'public, max-age=60, must-revalidate','x-content-type-options':'nosniff','referrer-policy':'strict-origin-when-cross-origin'};
 if((req.headers.get('if-none-match')||'').split(',').some(x=>x.trim().replace(/^W\//,'')===etag))return new Response(null,{status:304,headers});
 const obj=await env.PHOTOS.get(key);if(!obj)return out({error:'Photo missing'},404);return new Response(obj.body,{headers:{...headers,'content-type':obj.httpMetadata?.contentType||'image/jpeg'}})
}
return out({error:'Endpoint not found'},404);
}catch(e){console.error('AutoShitje API error:',e);return out({error:'Server error. Kontrollo log-et.'},500)}
}};

// Production release: tested filter and route speed improvements (2026-12-19).
