(()=>{
function node(tag,text,cl){const e=document.createElement(tag);if(text)e.textContent=text;if(cl)e.className=cl;return e}
window.gpDupFields=v=>Object.fromEntries(['kind','title','publisher','city','description','deadline','email','phone','source'].map(k=>[k,String(v[k]||'')]));
const cities=new Set('Deçan,Drenas,Dragash,Ferizaj,Fushë Kosovë,Gjakovë,Gjilan,Graçanicë,Hani i Elezit,Istog,Junik,Kaçanik,Kamenicë,Klinë,Kllokot,Leposaviq,Lipjan,Malishevë,Mamushë,Mitrovicë e Jugut,Mitrovicë e Veriut,Novobërdë,Obiliq,Partesh,Pejë,Podujevë,Prishtinë,Prizren,Rahovec,Ranillug,Shtërpcë,Shtime,Skenderaj,Suharekë,Viti,Vushtrri,Zubin Potok,Zveçan'.split(','));const kinds=new Set(['job','worker','company']);
const GP_SERVICE_ALL='Gjithë Kosova';
function gpServiceCity(v){if(typeof v!=='string'||v.length>700)return '';const parts=[...new Set(v.split(',').map(t=>t.trim()).filter(Boolean))];if(parts.length===1&&parts[0]===GP_SERVICE_ALL)return GP_SERVICE_ALL;if(!parts.length||parts.some(c=>!cities.has(c)))return '';return parts.length===cities.size?GP_SERVICE_ALL:[...cities].filter(c=>parts.includes(c)).join(', ')}
function gpJobCity(v){if(typeof v!=='string'||v.length>700)return '';const parts=[...new Set(v.split(',').map(t=>t.trim()).filter(Boolean))];return parts.length&&parts.every(c=>cities.has(c))?[...cities].filter(c=>parts.includes(c)).join(', '):''}
function gpValidListingCity(kind,city){return kind==='service'?!!gpServiceCity(city):kind==='job'?!!gpJobCity(city):cities.has(city)}
function gpServiceOverlap(a,b){a=gpServiceCity(a);b=gpServiceCity(b);return !!a&&!!b&&(a===GP_SERVICE_ALL||b===GP_SERVICE_ALL||a.split(', ').some(c=>b.split(', ').includes(c)))}
function clean(v,n){return typeof v==='string'?v.trim().slice(0,n):''}
function gpDupNorm(v){return String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/ +/g,' ')}
function gpDupCompany(v){return gpDupNorm(v).replace(/(?:\s+(?:sh p k|shpk|sh a|sha|l l c|llc|ltd|inc|gmbh|b i|bi))+$/,'').trim()}
function gpDupTitle(v){return gpDupNorm(String(v||'').replace(/\b([a-zëç]+)\s*\/\s*(?:e|ja|i|a)\b/gi,'$1')).replace(/\b(?:kerkohet|kerkojme|shpallje|pune|pozita|per)\b/g,' ').replace(/ +/g,' ').trim()}
function gpDupSimilarity(a,b){if(!a||!b)return 0;if(a===b)return 1;const A=new Set(a.split(' ')),B=new Set(b.split(' ')),n=[...A].filter(x=>B.has(x)).length;return n/(A.size+B.size-n)}
function gpDupClose(a,b){if(!a||!b||Math.min(a.length,b.length)<5||Math.abs(a.length-b.length)>2)return false;let prev=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));prev=next}return prev[b.length]<=Math.min(2,Math.floor(Math.max(a.length,b.length)/5))}
function gpDupSource(v){try{const u=new URL(v);if(!['https:','http:'].includes(u.protocol))return '';for(const k of [...u.searchParams.keys()])if(/^utm_|^fbclid$|^gclid$/i.test(k))u.searchParams.delete(k);u.searchParams.sort();return u.hostname.toLowerCase().replace(/^www\./,'')+u.pathname.replace(/\/$/,'')+u.search}catch{return ''}}
function gpDupFields(v){return {...Object.fromEntries(Object.entries({title:100,publisher:100,city:700,description:3000,deadline:10,email:150,phone:30,source:700}).map(([k,n])=>[k,clean(v?.[k],n)])),kind:kinds.has(v?.kind)?v.kind:'job'}}
function gpDupCompare(a,b){
 if(a.kind==='service'&&b.kind==='service'){
  if(!gpServiceOverlap(a.city,b.city))return null;
  const ta=gpDupTitle(a.title),tb=gpDupTitle(b.title),ca=gpDupCompany(a.publisher),cb=gpDupCompany(b.publisher);
  const pa=String(a.phone||'').replace(/\D/g,'').slice(-9),pb=String(b.phone||'').replace(/\D/g,'').slice(-9),ea=gpDupNorm(a.email),eb=gpDupNorm(b.email),sa=gpDupSource(a.source),sb=gpDupSource(b.source);
  const sameContact=(pa.length>=7&&pa===pb)||!!ea&&ea===eb||!!sa&&sa===sb;
  const sameName=!!ca&&ca===cb;
  if(!ta||!tb||(!sameContact&&!sameName))return null;
  const exact=ta===tb&&(sameContact||sameName&&gpServiceCity(a.city)===gpServiceCity(b.city)&&!(pa&&pb&&pa!==pb)&&!(ea&&eb&&ea!==eb));
  if(!exact&&ta!==tb&&gpDupSimilarity(ta,tb)<0.55)return null;
  return {level:exact&&b.status!=='archived'?'exact':'possible',reason:'Shërbim i ngjashëm me të njëjtin kontakt ose emër në zonë të përbashkët.',id:b.id||'',title:b.title,publisher:b.publisher,city:b.city,deadline:b.deadline||'',status:b.status||'batch',created_at:b.created_at||null,...(Number.isInteger(b.batchIndex)?{batchIndex:b.batchIndex}:{})};
 }
 if((a.kind||'job')!==(b.kind||'job')||!a.title||!a.publisher||!gpValidListingCity(a.kind||'job',a.city)||((a.kind||'job')==='job'?!gpJobCity(b.city)||!a.city.split(', ').some(c=>b.city.split(', ').includes(c)):a.city!==b.city))return null;
 const ca=gpDupCompany(a.publisher),cb=gpDupCompany(b.publisher),ta=gpDupTitle(a.title),tb=gpDupTitle(b.title);
 if(!ca||!cb||!ta||!tb)return null;
 const sameCompany=ca===cb,sameTitle=ta===tb,roleScore=gpDupSimilarity(ta,tb),companyScore=gpDupSimilarity(ca,cb);
 const source=gpDupSource(a.source),sameSource=!!source&&source===gpDupSource(b.source);
 const email=gpDupNorm(a.email),phone=String(a.phone||'').replace(/\D/g,'').slice(-9),sameContact=(!!email&&email===gpDupNorm(b.email))||(phone.length>=7&&phone===String(b.phone||'').replace(/\D/g,'').slice(-9));
 const da=gpDupNorm(a.description),db=gpDupNorm(b.description),sameText=da.length>=45&&da===db;
 const differentDeadline=!!a.deadline&&!!b.deadline&&a.deadline!==b.deadline;
 let level='',reason='';
 if(a.kind==='company'&&sameCompany){level=b.status==='archived'?'possible':'exact';reason='Profil autosalloni me të njëjtin emër dhe komunë.'}else if(sameCompany&&sameTitle){level=(b.status==='archived'||differentDeadline||a.city!==b.city)?'possible':'exact';reason=differentDeadline?'E njëjta kompani dhe pozitë, por afati ndryshon.':'E njëjta kompani, pozitë dhe komunë.'}
 else if((sameCompany&&(roleScore>=0.55||gpDupClose(ta,tb)))||(sameCompany&&sameText&&roleScore>=0.25)||(sameTitle&&(companyScore>=0.5||gpDupClose(ca,cb)||sameSource||(sameContact&&companyScore>0)))||(sameSource&&roleScore>=0.55)){level='possible';reason=sameSource?'Burim i njëjtë dhe pozitë e ngjashme.':sameText?'Përshkrim i njëjtë dhe pozitë e ngjashme.':'Kompani ose pozitë e ngjashme.'}
 if(!level)return null;
 return {level,reason,id:b.id||'',title:b.title,publisher:b.publisher,city:b.city,deadline:b.deadline||'',status:b.status||'batch',created_at:b.created_at||null,...(Number.isInteger(b.batchIndex)?{batchIndex:b.batchIndex}:{})};
}
function gpDupSort(matches){return matches.sort((a,b)=>(a.level==='exact'?0:1)-(b.level==='exact'?0:1)||(a.status==='archived'?1:0)-(b.status==='archived'?1:0)||(b.created_at||0)-(a.created_at||0))}
// API batches keep D1/Worker work bounded; cross-batch checks use identical pure rules.
window.gpDupCheck=async function(items,key){
 const data=items.map(v=>gpDupFields(v)),out=[],size=25,previousByCity=new Map();
 for(let base=0;base<data.length;base+=size){const part=data.slice(base,base+size);const r=await fetch('/api/admin/duplicates',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify({items:part})});const j=await r.json();if(!r.ok||!Array.isArray(j.items)||j.items.length!==part.length)throw Error(j.error||'Kontrolli i dublikatave dështoi. Provo përsëri.');
  for(const result of j.items){if(!Number.isInteger(result.index)||result.index<0||result.index>=part.length||!Array.isArray(result.matches))throw Error('Përgjigje e pavlefshme e dublikatave.');const i=base+result.index,x=data[i],matches=result.matches.map(m=>m.status==='batch'?{...m,batchIndex:base+m.batchIndex}:m);for(const prior of previousByCity.get(['service','job'].includes(x.kind)?'__'+x.kind+'__':x.city)||[]){const m=gpDupCompare(x,prior);if(m)matches.push(m);}out[i]={...result,index:i,matches:gpDupSort(matches).slice(0,12)};}
  for(let i=base;i<base+part.length;i++){const x=data[i];const k=['service','job'].includes(x.kind)?'__'+x.kind+'__':x.city;if(!previousByCity.has(k))previousByCity.set(k,[]);previousByCity.get(k).push({...x,batchIndex:i,status:'batch'});}
 }return out;
};
window.gpDupShow=function(host,matches,allow,onChange,checked=false){host.replaceChildren();host.hidden=!matches?.length;if(!matches?.length)return;const exact=matches.some(m=>m.level==='exact');host.append(node('strong',exact?'Shpallje i dyfishtë — mos e publiko përsëri.':'Kujdes: shpallje i ngjashëm.','dup-heading'));for(const m of matches){const line=node('div','','dup-match');line.append(node('p',`${m.title} · ${m.publisher} · ${m.city}`),node('small',`${({active:'Aktiv',pending:'Në pritje',archived:'Arkivuar',batch:'Në këtë grup'})[m.status]||m.status}${m.deadline?' · Afati: '+m.deadline:''}${m.created_at?' · Krijuar: '+new Date(m.created_at).toLocaleDateString('sq-AL'):''}${m.status==='batch'&&Number.isInteger(m.batchIndex)?' · Rreshti '+(m.batchIndex+1):''} · ${m.reason}`));if(m.id&&m.status==='active'){const a=node('a','Hap shpalljen ekzistues');a.href='/shpallje/'+encodeURIComponent(m.id);a.target='_blank';a.rel='noopener';line.append(a)}host.append(line)}if(!exact&&allow){const label=node('label',' E kontrollova; ky është shpallje tjetër.','check'),input=node('input');input.type='checkbox';input.checked=checked;input.onchange=()=>onChange(input.checked);label.prepend(input);host.append(label)}};
})();
