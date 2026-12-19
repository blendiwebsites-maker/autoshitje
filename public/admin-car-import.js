/* OCR assists the administrator; nothing is published without review. */
(()=>{
'use strict';
const $=id=>document.getElementById(id), form=$('as-import-form');if(!form)return;
const fields=form.elements, photos=[], urls=[];let main=0,busy=false,ocr=null,cropSource=null,cropSelection=null,start=null;
const brandNames=['Mercedes-Benz','Land Rover','Volkswagen','Alfa Romeo','Range Rover','Mercedes','Citroën','Chevrolet','Mitsubishi','Renault','Peugeot','Hyundai','Škoda','Skoda','Toyota','Nissan','Porsche','Suzuki','Mazda','Subaru','Dacia','Honda','Volvo','Tesla','Ford','Fiat','Opel','Seat','Audi','BMW','Kia','VW','Mini','Jeep','Smart','Jaguar'];
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function numbers(v){if(!v)return '';const raw=String(v).trim().replace(/\s/g,'');if(/^\d+$/.test(raw))return raw;if(/^\d{1,3}(?:[.,]\d{3})+$/.test(raw))return raw.replace(/[.,]/g,'');return ''}
function asDescriptionLines(raw){
 let s=String(raw||'').replace(/\r\n?/g,'\n').trim();
 if(!s)return [];
 s=s.replace(/[ \t]+(?=\n)/g,'').replace(/\n[ \t]+/g,'\n')
 .replace(/[ \t]*\*[ \t]+(?=\S)/g,'\n• ')
 .replace(/[ \t]+(?=[✅✔☑🔴🟢🔵💳📞☎📱])/gu,'\n')
 .replace(/[ \t]+(?=(?:Dritat automatike|Vetura (?:është|eshte)|E garantuar|I sapo ardhun|I sapo ardhur|Mund[eë]si kontrollimi|Mund[eë]si (?:BLERJE|blerje) ME LIZING|NR\.?\s*KONTAKT|NUMRI I KONTAKTIT|Viber\s+Whats?ch?ap)\b)/gi,'\n');
 return s.split('\n').map(x=>x.trim()).filter(Boolean);
}
function asTransmission(n){
 const values=new Set();
 const collect=v=>{if(v)values.add(/^manual/i.test(v)?'Manual':'Automatik')};
 for(const m of n.matchAll(/\b(?:kambio(?:ja)?|nd[eë]rruesi|nderrues|menyra e nderrimit|transmisioni|transmetuesi|transmetues|transmetimi|transmission|gearbox|marsh(?:et)?|menjac)\s*[:=–-]?\s*(manual(?:e)?|automatik(?:e)?|automatic)\b/g))collect(m[1]);
 for(const m of n.matchAll(/(?:^|\n)\s*(manual(?:e)?|automatik(?:e)?|automatic)\s*(?=\n|$)/g))collect(m[1]);
 if(values.size===1)return [...values][0];if(values.size>1)return '';
 const clean=n.replace(/\b(?:dritat?|klima|xhamat?|frenat?|fshir[eë]set)\s+(?:automatike?|automatic)\b/g,'');const manual=/\bmanual(?:e)?\b/.test(clean),auto=/\b(?:automatik|automatic)\b/.test(clean);
 return manual===auto?'':manual?'Manual':'Automatik';
}
function asPhoneFromText(text){
 const found=[];const add=v=>{const digits=v.replace(/\D/g,'');if(digits.length>=8&&digits.length<=15&&!found.some(x=>x.replace(/\D/g,'')===digits))found.push(v.trim())};
 const rx=/(?:\+383|00383|0[234][0-9])[ \t-]*\d{2,3}[ \t-]*\d{3}[ \t-]*\d{0,3}(?!\d)/g;
 for(const line of text.split(/\n/)){if(!/(?:tel(?:efoni)?|kontakt|whats?ch?ap|viber|nr\.?)/i.test(line))continue;for(const m of line.matchAll(rx))add(m[0]);if(!found.length){const m=line.match(/(?:tel(?:efoni)?|kontakt(?:i)?|whats?ch?ap|viber)\s*[:=–-]?\s*(\+[1-9]\d{7,14})(?!\d)/i);if(m)add(m[1])}}
 if(!found.length)for(const m of text.matchAll(rx))add(m[0]);return found[0]||'';
}
function parseCarText(raw){const text=String(raw||'').slice(0,20000),n=norm(text),out={};const put=(k,v)=>{if(v!==undefined&&v!==null&&v!=='')out[k]=String(v).trim()};const labeled=(name)=>text.match(new RegExp('(?:^|\\n)\\s*(?:'+name+')\\s*[:=–-]\\s*([^\\n]{1,70})','i'))?.[1]?.trim();const escaped=x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 let brand=labeled('marka|brand');if(brand){brand=brandNames.find(x=>norm(x)===norm(brand))||brand;put('brand',brand==='VW'?'Volkswagen':brand==='Mercedes-Benz'?'Mercedes':brand==='Škoda'?'Skoda':brand)}else{for(const x of brandNames){if(new RegExp('(?:^|[^a-z0-9])'+escaped(norm(x))+'(?=$|[^a-z0-9])','i').test(n)){put('brand',x==='VW'?'Volkswagen':x==='Mercedes-Benz'?'Mercedes':x==='Škoda'?'Skoda':x);brand=x;break}}}
 const model=labeled('modeli|model');if(model)put('model',model);else if(brand){for(const line of text.split(/\n/)){const idx=norm(line).indexOf(norm(brand));if(idx<0)continue;const tail=line.slice(idx+brand.length).replace(/^\s*[-:–]?\s*/,'').split(/\b(?:19[5-9]\d|20[0-2]\d|km|dizel|diesel|benzin[ëe]?|automatik|manual)\b|[€|,;•]/i)[0].trim();if(tail&&tail.length<=40&&/^[\p{L}\p{N}][\p{L}\p{N} .+-]*$/u.test(tail)&&!/(?:shitet|shes|n[eë] shitje|kontakt|çmim|price)/i.test(tail)){put('model',tail);break}}}
 const year=n.match(/(?:viti(?: i prodhimit)?|year)\s*[:=–-]?\s*(19[5-9]\d|20[0-2]\d)\b/)?.[1]||n.match(/\b(19[5-9]\d|20[0-2]\d)\s*(?:viti|vjet|year)\b/)?.[1]||(brand?text.split(/\n/).find(line=>norm(line).includes(norm(brand)))?.match(/\b(19[5-9]\d|20[0-2]\d)\b/)?.[1]:undefined)||text.match(/^\s*(19[5-9]\d|20[0-2]\d)\s*$/m)?.[1];if(year&&+year<=new Date().getFullYear()+1)put('year',year);
 const km=n.match(/\b(?:kilometr(?:a[tz]?|azhi)?|kilometrazhi)\b[ \t]*[:=–-]?[ \t]*(\d[\d., ]{0,12})/)?.[1]||n.match(/(?:^|\n)[ \t]*km[ \t]*[:=–-]?[ \t]*(\d[\d., ]{0,12})/)?.[1]||n.match(/\b(\d[\d., ]{0,12})[ \t]*km\b/)?.[1];put('km',numbers(km));
 const price=n.match(/\b(?:cmimi|cmim|price)\b[ \t]*[:=–-]?[ \t]*(?:€[ \t]*)?(\d[\d., ]{0,12})/)?.[1]||n.match(/\b(\d[\d., ]{0,12})[ \t]*(?:€|eur\b|euro\b)/)?.[1]||n.match(/€[ \t]*(\d[\d., ]{0,12})/)?.[1];put('price',numbers(price));
 put('phone',asPhoneFromText(text));
 const fuel=/\b(?:elektrik|electric)\b/.test(n)?'Elektrik':/\b(?:hibrid|hybrid)\b/.test(n)?'Hibrid':/\b(?:benzin[ae]?|petrol)\b.*\b(?:gaz|lpg)\b/.test(n)?'Benzinë + Gaz':/\b(?:dizel|diesel|nafte)\b/.test(n)?'Dizel':/\b(?:benzine|benzina|petrol)\b/.test(n)?'Benzinë':'';put('fuel',fuel);put('gear',asTransmission(n));put('customs',/\bpa dogan[e]?\b/.test(n)?'Pa doganë':/\b(?:me dogane te paguar|dogana e paguar|doganuar)\b/.test(n)?'Me doganë të paguar':/\b(?:regjistrim rks|targa rks)\b/.test(n)?'Me regjistrim RKS':'');
 const cities=Array.from(fields.city.options).map(x=>x.value).filter(Boolean).sort((a,b)=>b.length-a.length);const city=labeled('qyteti|komuna|lokacioni|location');if(city){put('city',cities.find(x=>norm(x)===norm(city)))}else for(const c of cities){const name=escaped(norm(c));if(new RegExp('(?:^|\\n)\\s*'+name+'\\s*(?=$|\\n)','i').test(n)||new RegExp('(?:^|[^a-z0-9])(?:ne|lokacioni|komuna|qyteti)\\s*[:–-]?\\s*'+name+'(?=$|[^a-z0-9])','i').test(n)){put('city',c);break}}
 const cat=labeled('kategoria|category');if(cat)put('category',Array.from(fields.category.options).find(x=>norm(x.value)===norm(cat))?.value);
 const description=text.match(/(?:^|\n)\s*(?:përshkrimi|pershkrimi|description)\s*[:=–-]\s*([\s\S]{1,2500})/i)?.[1];const source=description||(out.brand&&(out.year||out.km)?text.split(/\n/).filter(line=>!/^\s*(?:like|comment|share|p[eë]lqe|komento|shp[eë]rndaj|see more|shiko m[eë] shum[eë])\s*$/i.test(line)).join('\n'):'');if(source)put('description',asDescriptionLines(source).join('\n').slice(0,2500));return out;
}
window.asParseCarText=parseCarText;
const autoFilled=new Map();function fill(){const data=parseCarText($('as-ocr-text').value);let count=0;const conflicts=[];for(const [k,old] of autoFilled){const el=fields[k];if(el&&el.value===old&&!data[k]){el.value='';autoFilled.delete(k)}}for(const [k,v] of Object.entries(data)){const el=fields[k];if(!el||!v)continue;if(el.value&&el.value!==v&&el.value!==autoFilled.get(k)){conflicts.push(k);continue}el.value=v;if(el.value){autoFilled.set(k,el.value);count++}}const names={brand:'Marka',model:'Modeli',year:'Viti',km:'Kilometrat',price:'Çmimi',city:'Qyteti',phone:'Telefoni',gear:'Ndërruesi',fuel:'Karburanti',customs:'Dogana',description:'Përshkrimi',category:'Kategoria'};const missing=['brand','model','year','km','price','city','phone'].filter(x=>!fields[x].value);$('as-ocr-status').textContent=count+' fusha të lexuara. '+(missing.length?'Plotëso: '+missing.map(x=>names[x]).join(', ')+'. ':'')+(conflicts.length?'Kontrollo mospërputhjet: '+conflicts.map(x=>names[x]||x).join(', ')+'. ':'')+'Kontrollo të gjitha të dhënat para publikimit.';}
$('as-parse-text').onclick=fill;
window.asRefreshImportOwners=(dealers)=>{const el=$('as-import-owner'),old=el.value;el.replaceChildren(new Option('Llogaria ime (admin)','self'));for(const d of dealers||[])el.add(new Option(d.name,d.id));if([...el.options].some(x=>x.value===old))el.value=old};if(typeof state!=='undefined')window.asRefreshImportOwners(state.dealers);
function showPhotos(){for(const url of urls.splice(0))URL.revokeObjectURL(url);const host=$('as-import-previews');host.replaceChildren();photos.forEach((f,i)=>{const div=document.createElement('div');div.className='as-import-photo'+(i===main?' selected':'');const img=document.createElement('img');img.alt='Foto '+(i+1);img.src=URL.createObjectURL(f);urls.push(img.src);const pick=document.createElement('button');pick.type='button';pick.textContent=i===main?'✓ Kryesore':'Bëje kryesore';pick.setAttribute('aria-pressed',String(i===main));pick.onclick=()=>{main=i;showPhotos()};const remove=document.createElement('button');remove.type='button';remove.textContent='Hiqe';remove.onclick=()=>{photos.splice(i,1);if(i<main)main--;if(main>=photos.length)main=Math.max(0,photos.length-1);showPhotos()};div.append(img,pick,remove);host.append(div)});$('as-import-count').textContent=photos.length+' / 10 fotografi';}
function addFiles(files){for(const f of files){if(photos.length>=10){$('as-import-status').textContent='Maksimumi 10 fotografi.';break}if(!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>20*1024*1024){$('as-import-status').textContent='Përdor JPG, PNG ose WebP deri 20 MB secila.';continue}photos.push(f)}showPhotos()}
$('as-import-photos').onchange=e=>{addFiles(Array.from(e.target.files||[]));e.target.value=''};
function closeOCR(){if(ocr){clearTimeout(ocr.timeout);ocr.frame.remove();ocr=null}$('as-ocr-start').disabled=false}
window.addEventListener('message',e=>{if(!ocr||e.source!==ocr.frame.contentWindow||e.origin!=='null'||e.data?.channel!=='as-car-ocr')return;const d=e.data;if(d.type==='ready'&&!ocr.sent){ocr.sent=true;ocr.frame.contentWindow.postMessage({channel:'as-car-ocr',type:'read',buffers:ocr.buffers},'*',ocr.buffers)}else if(d.type==='progress')$('as-ocr-status').textContent=String(d.text||'').slice(0,250);else if(d.type==='result'){if(Array.isArray(d.texts)){$('as-ocr-text').value=d.texts.map(x=>String(x)).join('\n\n').slice(0,20000);fill()}closeOCR()}else if(d.type==='error'){$('as-ocr-status').textContent='Leximi automatik dështoi. Provo përsëri ose plotëso fushat manualisht.';closeOCR()}});
$('as-ocr-start').onclick=async()=>{if(ocr)return;const files=Array.from($('as-ocr-files').files||[]);if(!files.length||files.length>3||files.some(x=>x.size>15*1024*1024||!['image/jpeg','image/png','image/webp'].includes(x.type))){$('as-ocr-status').textContent='Zgjedh 1–3 screenshot-e JPG, PNG ose WebP, deri 15 MB.';return}const btn=$('as-ocr-start');btn.disabled=true;$('as-ocr-status').textContent='Po ngarkohet lexuesi i tekstit…';try{const buffers=await Promise.all(files.map(f=>f.arrayBuffer()));const frame=document.createElement('iframe');frame.hidden=true;frame.setAttribute('sandbox','allow-scripts');frame.src='/car-ocr.html';ocr={frame,buffers,sent:false,timeout:setTimeout(()=>{$('as-ocr-status').textContent='Leximi zgjati shumë. Provo me një screenshot ose plotëso manualisht.';closeOCR()},150000)};document.body.append(frame)}catch(e){$('as-ocr-status').textContent='Screenshot-i nuk u lexua.';closeOCR()}};
const canvas=$('as-crop-canvas'),ctx=canvas.getContext('2d');function redraw(){if(!cropSource)return;ctx.drawImage(cropSource,0,0,canvas.width,canvas.height);if(cropSelection){ctx.strokeStyle='#ff304c';ctx.lineWidth=3;ctx.strokeRect(cropSelection.x,cropSelection.y,cropSelection.w,cropSelection.h)}}function point(e){const r=canvas.getBoundingClientRect();return {x:Math.min(canvas.width,Math.max(0,(e.clientX-r.left)*canvas.width/r.width)),y:Math.min(canvas.height,Math.max(0,(e.clientY-r.top)*canvas.height/r.height))}}
$('as-crop-start').onclick=async()=>{const file=$('as-ocr-files').files[0];if(!file||file.size>15*1024*1024){$('as-ocr-status').textContent='Zgjedh një screenshot deri 15 MB.';return}try{cropSource?.close?.();cropSource=await createImageBitmap(file);const scale=Math.min(1,1100/Math.max(cropSource.width,cropSource.height));canvas.width=Math.round(cropSource.width*scale);canvas.height=Math.round(cropSource.height*scale);cropSelection=null;$('as-crop-add').disabled=true;$('as-crop-box').hidden=false;redraw()}catch{$('as-ocr-status').textContent='Screenshot-i nuk u hap për prerje.'}};
canvas.onpointerdown=e=>{if(!cropSource)return;start=point(e);cropSelection=null;canvas.setPointerCapture(e.pointerId);redraw()};canvas.onpointermove=e=>{if(!start)return;const p=point(e);cropSelection={x:Math.min(p.x,start.x),y:Math.min(p.y,start.y),w:Math.abs(p.x-start.x),h:Math.abs(p.y-start.y)};redraw()};canvas.onpointerup=()=>{start=null;$('as-crop-add').disabled=!(cropSelection?.w>30&&cropSelection?.h>30)};canvas.onpointercancel=()=>{start=null};
function closeCrop(){cropSource?.close?.();cropSource=null;cropSelection=null;start=null;$('as-crop-box').hidden=true;$('as-crop-add').disabled=true;canvas.width=1;canvas.height=1}
$('as-crop-close').onclick=closeCrop;$('as-crop-add').onclick=()=>{if(!cropSource||!cropSelection||photos.length>=10)return;const r=cropSelection,scale=cropSource.width/canvas.width,scaley=cropSource.height/canvas.height;const c=document.createElement('canvas');c.width=Math.max(1,Math.round(r.w*scale));c.height=Math.max(1,Math.round(r.h*scaley));c.getContext('2d').drawImage(cropSource,r.x*scale,r.y*scaley,r.w*scale,r.h*scaley,0,0,c.width,c.height);c.toBlob(b=>{if(b){addFiles([new File([b],'foto-nga-screenshot.jpg',{type:'image/jpeg'})]);closeCrop()}},'image/jpeg',.9)};
async function compress(file){
 const allowed=['image/jpeg','image/png','image/webp'],MAX_BYTES=1100000,TARGET_BYTES=350000,SMALL_BYTES=140000;
 if(!allowed.includes(file.type)||file.size<100||file.size>20*1024*1024)throw Error('Përdor JPG, PNG ose WebP deri 20 MB.');
 let bitmap,canvas,best=null;
 try{
  bitmap=await createImageBitmap(file);
  const longest=Math.max(bitmap.width,bitmap.height);
  if(longest<=1800&&file.size<=SMALL_BYTES)return file;
  if(longest<=1800&&file.size<=MAX_BYTES)best=file;
  canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable');
  let webp=true;
  for(const [side,quality] of [[1800,.86],[1800,.78],[1600,.78],[1440,.74],[1152,.68],[921,.60]]){
   const scale=Math.min(1,side/longest);
   canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   let blob=webp?await new Promise(r=>canvas.toBlob(r,'image/webp',quality)):null;
   if(!blob||blob.type!=='image/webp'){webp=false;blob=await new Promise(r=>canvas.toBlob(r,'image/jpeg',quality));}
   if(blob&&allowed.includes(blob.type)&&blob.size>=100&&blob.size<=MAX_BYTES){
    if(!best||blob.size<best.size)best=blob;
    if(best.size<=TARGET_BYTES)return best;
   }
  }
  if(best)return best;
 }catch(e){if(best)return best;if(file.size<=MAX_BYTES)return file;throw Error('Fotografia nuk u përpunua. Provo një tjetër.');}
 finally{bitmap?.close();if(canvas){canvas.width=1;canvas.height=1;}}
 throw Error('Fotografia nuk u kompresua.');
}
function showDuplicate(err,status,host){
 status.setAttribute('data-duplicate','');status.textContent='⚠ Shpallja ekziston tashmë. Nuk u publikua përsëri.';
 host.replaceChildren();
 const car=err.duplicate;if(!car)return;
 const card=document.createElement('div');card.className='duplicate-card';
 const title=document.createElement('strong');title.textContent=[car.brand,car.model].filter(Boolean).join(' ');
 const facts=document.createElement('p');facts.className='sub';
 const fmt=n=>Number(n).toLocaleString('de-DE',{maximumFractionDigits:2});
 facts.textContent=[car.year,fmt(car.km)+' km',fmt(car.price)+' €',car.city,car.status==='sold'?'E shitur':'Aktive'].filter(Boolean).join(' · ');
 const actions=document.createElement('div');actions.className='tools';
 if(typeof car.public_path==='string'&&/^\/vetura\/[a-z0-9-]+$/i.test(car.public_path)&&car.status==='active'){
  const link=document.createElement('a');link.className='button';link.href=car.public_path;link.target='_blank';link.rel='noopener';link.textContent='Shiko shpalljen ekzistuese';actions.append(link);
 }
 if(/^[0-9a-f-]{36}$/.test(String(car.id||''))){
  const edit=document.createElement('button');edit.type='button';edit.dataset.editCar=car.id;edit.textContent='Ndrysho shpalljen';actions.append(edit);
 }
 card.append(title,facts,actions);host.append(card);
}
form.onsubmit=async e=>{
 e.preventDefault();if(busy)return;
 const status=$('as-import-status'),button=$('as-import-submit'),host=$('as-import-link');
 host.replaceChildren();status.removeAttribute('data-duplicate');
 if(!photos.length){status.textContent='Shto të paktën një foto të veturës.';return}
 const data=Object.fromEntries(new FormData(form));data.permission=fields.permission.checked;data.main_photo=main;if(data.owner_id==='self')delete data.owner_id;
 // Snapshot the selected files for this submission while the duplicate check runs.
 const selectedPhotos=photos.slice();busy=true;button.disabled=true;
 try{
  status.textContent='Po kontrollohen shpalljet ekzistuese…';
  await api('/api/admin/import-car/check-duplicate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
  if(!confirm('Publiko '+data.brand+' '+data.model+' me '+selectedPhotos.length+' fotografi?')){status.textContent='Publikimi u anulua.';return}
  const payload=new FormData();payload.append('data',JSON.stringify(data));
  for(let i=0;i<selectedPhotos.length;i++){status.textContent='Po përpunohet foto '+(i+1)+'/'+selectedPhotos.length+'…';const img=await compress(selectedPhotos[i]);payload.append('photos',img,'vetura-'+i+(img.type==='image/png'?'.png':img.type==='image/webp'?'.webp':'.jpg'))}
  status.textContent='Po kontrollohen fotografitë dhe publikohet vetura…';
  const result=await api('/api/admin/import-car',{method:'POST',body:payload});
  if(!result.id)throw Error('Publikimi nuk u konfirmua.');
  status.textContent='✓ Vetura u publikua me '+result.photos+' fotografi.';
  const link=document.createElement('a');link.href=result.public_path||'/vetura/'+encodeURIComponent(result.id);link.target='_blank';link.rel='noopener';link.textContent='Shiko veturën e publikuar ↗';host.append(link);
  form.reset();autoFilled.clear();photos.length=0;main=0;showPhotos();$('as-ocr-files').value='';$('as-ocr-text').value='';$('as-ocr-status').textContent='';closeCrop();await load();
 }catch(err){if(err.code==='DUPLICATE_LISTING')showDuplicate(err,status,host);else status.textContent=err.message||'Publikimi dështoi. Provo përsëri.'}
 finally{busy=false;button.disabled=false}
};
})();
