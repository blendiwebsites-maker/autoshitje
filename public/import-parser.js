const GP_IMPORT_CITIES='Deçan,Drenas,Dragash,Ferizaj,Fushë Kosovë,Gjakovë,Gjilan,Graçanicë,Hani i Elezit,Istog,Junik,Kaçanik,Kamenicë,Klinë,Kllokot,Leposaviq,Lipjan,Malishevë,Mamushë,Mitrovicë e Jugut,Mitrovicë e Veriut,Novobërdë,Obiliq,Partesh,Pejë,Podujevë,Prishtinë,Prizren,Rahovec,Ranillug,Shtërpcë,Shtime,Skenderaj,Suharekë,Viti,Vushtrri,Zubin Potok,Zveçan'.split(',');
function gpNorm(s){return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');}
const GP_CITY_ALIASES={'Prishtinë':['Prishtina','Pristina','Pristinës','Prishtinës','Prishtine','Prishtin','Prishtinë'],'Gjilan':['Gjilani','Gjilanit','Gnjilane'],'Pejë':['Peja','Pejës','Pec'],'Ferizaj':['Ferizaji','Ferizajt','Urosevac'],'Gjakovë':['Gjakova','Gjakovës','Djakovica'],'Drenas':['Drenasi','Gllogoc','Gllogovc'],'Fushë Kosovë':['Fushë-Kosovë','Fushë Kosova','Fushë Kosovës','Fushe Kosove'],'Suharekë':['Suhareka','Therandë','Theranda'],'Mitrovicë e Jugut':['Mitrovica e Jugut','Mitrovicë Jugore','Mitrovica Jugore'],'Mitrovicë e Veriut':['Mitrovica e Veriut','Mitrovicë Veriore','Mitrovica Veriore'],'Skenderaj':['Skënderaj','Skenderaji'],'Viti':['Vitia','Vitina'],'Obiliq':['Obiliqi'],'Podujevë':['Podujeva','Besianë','Besiana'],'Novobërdë':['Novobërda','Artanë','Artana'],'Hani i Elezit':['Han i Elezit','Hani Elezit'],'Kamenicë':['Kamenica','Dardanë','Dardana']};
function gpCityHits(text){
 const n=gpNorm(String(text)).replace(/[‐‑–—-]/g,' ').replace(/\s+/g,' '), hits=[];
 for(const c of GP_IMPORT_CITIES){const base=gpNorm(c),forms=[c,...(GP_CITY_ALIASES[c]||[])];if(base.endsWith('e'))forms.push(base.slice(0,-1)+'a',base+'s');
 for(const a of forms){const z=gpNorm(a).replace(/[-–—]/g,' ').replace(/\s+/g,' ').trim();if(!z)continue;const esc=z.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');if(new RegExp('(?:^|[^a-z0-9])'+esc+'(?=$|[^a-z0-9])').test(n)){hits.push(c);break;}}}
 return [...new Set(hits)];
}
function gpCity(text){const h=gpCityHits(text);return h.length===1?h[0]:'';}
function gpEmails(text){
 const found=new Set();const lines=String(text).replace(/[＠]/g,'@').replace(/[．。]/g,'.').replace(/[‐‑–—−]/g,'-').split(/\r?\n/);
 const add=s=>{for(const m of s.matchAll(/(?<![A-Z0-9._%+\-])[A-Z0-9_%+\-]+(?:\.[A-Z0-9_%+\-]+)*@[A-Z0-9](?:[A-Z0-9\-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9\-]*[A-Z0-9])?)*\.[A-Z]{2,24}(?![A-Z0-9_\-])/gi))found.add(m[0].toLowerCase());};
 for(let i=0;i<lines.length;i++){
  let line=lines[i].trim();const labeled=line.match(/^(?:e[ -]?mail(?:i)?|e[ -]?ma[il1]l|apliko(?:ni)?\s+(?:ne|në)\s+e[ -]?mail)\s*[:：]?\s*(.*)$/i);
  if(labeled){line=labeled[1];if(!line||!line.includes('@')||/@\s*$/.test(line)||/\.\s*$/.test(line)){const next=(lines[i+1]||'').trim();if(/^[a-z0-9._%+@\- ]+$/i.test(next)&&!/^vendi|^lokacioni|^telefon|^afati/i.test(next))line+=' '+next;}}
  const repaired=line.replace(/\s*@\s*/g,'@').replace(/([a-z0-9])\s*\.\s*(?=[a-z0-9])/gi,'$1.').replace(/([a-z0-9])\s*-\s*(?=[a-z0-9])/gi,'$1-');
  add(repaired);
  // Only join whitespace inside a labeled address, and only when the whole value resembles one address.
  if(labeled&&found.size===0&&/^[A-Z0-9._%+@\-\s]+$/i.test(repaired)&&repaired.includes('@')){const joined=repaired.replace(/\s+/g,'');add(joined);}
 }
 return [...found];
}
function gpCleanDescription(text){
 const lines=String(text||'').replace(/\r/g,'').split('\n');const blocks=[];let current=null;
 const heading=/^(?:kërkesat|kerkesat|kualifikimet|detyrat(?: kryesore)?|përgjegjësitë|pergjegjesite|ne ofrojmë|ne ofrojme|ofrojmë|ofrojme|kushtet|përshkrimi(?: i punës)?|pershkrimi(?: i punes)?)\s*:?$/i;
 const bullet=/^(?:[•●▪◦*–—-]\s*|[eoO]\s+(?=[A-ZÇË]))/u;
 for(let raw of lines){let line=raw.trim().replace(/\s+/g,' ');if(!line){if(current&&!current.bullet)current=null;continue;}
  if(heading.test(line)){blocks.push({heading:true,text:line.replace(/:$/,'')+':'});current=null;continue;}
  if(bullet.test(line)){current={bullet:true,text:line.replace(bullet,'').trim()};if(current.text)blocks.push(current);continue;}
  if(current){current.text+=' '+line;}else{current={bullet:false,text:line};blocks.push(current);}
 }
 const seen=new Set();return blocks.filter(b=>{let k=gpNorm(b.text).replace(/[\s;,.!:]+$/,'');if(!k||seen.has(k))return false;seen.add(k);return true;}).map(b=>{let text=b.text.replace(/(komunikimi dhe )organizmi\b/gi,'$1organizimi').replace(/(shërbimet, )i kostot\b/gi,'$1kostot');if(b.bullet)text=text.replace(/[;,]+$/,'').replace(/:$/,'') .replace(/([^.!?])$/,'$1.');return (b.bullet?'• ':'')+text;}).join('\n');
}
function gpImportBody(text,parsed){
 let lines=String(text||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const meta=/^(?:kompania|shitësi|punedhenesi|biznesi|institucioni|pozita|titulli|qyteti|komuna|lokacioni|adresa|vendi i pun[eë]s|vendpunimi|emaili?|telefon(?:i)?|tel\.?|whatsapp|afati(?: i aplikimit)?|data e mbylljes|paga|rroga|orari)\s*[:：–-]/i;
 const mark=lines.findIndex(x=>/^(?:shpallje|shpallje|njoftim)(?:\s+pun[eë])?\s*[:!]?$/i.test(x));
 if(mark>=0&&parsed.title){let a=mark+1;while(a<lines.length&&/^(?:pun[eë]|shpallje)$/i.test(lines[a]))a++;let accum='';while(a<lines.length){let candidate=(accum+' '+lines[a]).trim();if(!gpNorm(parsed.title).startsWith(gpNorm(candidate)))break;accum=candidate;a++;}if(accum)lines=lines.slice(a);}
 let skipAddress=false;let keep=[];
 for(const line of lines){if(meta.test(line)){skipAddress=/^(?:vendi i pun[eë]s|vendpunimi|adresa|lokacioni)\s*[:：–-]\s*$/i.test(line);continue;}
  if(skipAddress){if(/^(?:[•●▪*–-]|[eoO]\s+[A-ZÇË])/.test(line)){skipAddress=false;}else if(/\b(?:rr\.|rruga|nr\.)/i.test(line)||gpCity(line)){continue;}else{skipAddress=false;}}
  if(parsed.publisher&&gpNorm(line)===gpNorm(parsed.publisher))continue;
  if(parsed.title&&gpNorm(line)===gpNorm(parsed.title))continue;
  if(/^(?:shpallje|shpallje|njoftim)(?:\s+pun[eë])?\s*[:!]?$/i.test(line))continue;
  keep.push(line);
 }
 return gpCleanDescription(keep.join('\n'));
}

function gpParseImport(raw){const text=String(raw||'').trim(),lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),out={kind:'job',title:'',publisher:'',city:'',area:'',group:'',price:'',deadline:'',email:'',phone:'',language:'',experience:'',schedule:'',education:'',contract:'',year:'',km:'',description:text.slice(0,3000)};const get=(r)=>lines.map(l=>l.match(r)).find(Boolean)?.[1]?.trim()||'';out.publisher=get(/^(?:shit[eë]si|autosalloni|emri|publikuesi)\s*[:–-]\s*(.+)$/i);out.city=gpCity(get(/^(?:lokacioni|komuna|qyteti)\s*[:–-]\s*(.+)$/i)||text);const brands=typeof GP_CATALOG!=='undefined'?Object.keys(GP_CATALOG.job):["Volkswagen","Mercedes-Benz","BMW","Audi","Škoda","Toyota","Ford","Opel","Renault","Peugeot","Hyundai","Kia","Seat","Nissan","Honda","Volvo","Fiat","Dacia","Mazda","Tesla","Porsche","Land Rover","Jaguar","Citroën","Suzuki","Mitsubishi","Jeep","Cupra","Lexus","Mini","Tjetër"];for(const b of brands){if(b!=='Tjetër'&&new RegExp('(?:^|[^a-z0-9])'+gpNorm(b).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?=$|[^a-z0-9])','i').test(gpNorm(text))){out.group=b;break}}if(out.group){const hit=lines.find(l=>gpNorm(l).includes(gpNorm(out.group))&&l.length<100);if(hit)out.title=hit.replace(/^(?:marka dhe modeli|marka|vetura)\s*:\s*/i,'').slice(0,100)}const year=get(/^(?:viti|vitprodhimi|prodhimi)\s*[:–-]?\s*((?:19|20)\d{2})/i)||text.match(/\b(?:19|20)\d{2}\b/)?.[0]||'';out.year=year;const km=get(/^(?:km|kilometra(?:zhi)?)\s*[:–-]?\s*([\d., ]+)/i)||text.match(/([\d.,]+)\s*km\b/i)?.[1]||'';out.km=km.replace(/\D/g,'');const price=get(/^(?:çmimi|cmimi|price)\s*[:–-]?\s*([\d., ]+)/i)||text.match(/([\d.,]+)\s*(?:€|EUR)/i)?.[1]||'';out.price=price.trim();out.email=gpEmails(text).length===1?gpEmails(text)[0]:'';out.phone=get(/^(?:tel(?:efon)?|kontakt|whatsapp)\s*[:–-]?\s*(\+?[\d ()-]{6,30})/i);const n=gpNorm(text);out.education=/\bnafte\b|diesel/.test(n)?'Naftë':/\bbenzine\b/.test(n)?'Benzinë':/\bhibrid/.test(n)?'Hibrid':/\belektrik/.test(n)?'Elektrik':'';out.experience=/\bautomatik/.test(n)?'Automatik':/\bmanual/.test(n)?'Manual':'';out.contract=/pa dogan/.test(n)?'Pa doganë':/dogan[ae] te paguar/.test(n)?'Me doganë të paguar':/regjistrim rks/.test(n)?'Me regjistrim RKS':'';return out}
function gpMergeImport(first,extra){const a=gpParseImport(first),b=gpParseImport(extra),both=gpParseImport(first+'\n'+extra),fields={},conflicts=[];for(const k of Object.keys(both)){fields[k]=a[k]||b[k]||both[k];if(!['description','kind'].includes(k)&&a[k]&&b[k]&&a[k]!==b[k]){conflicts.push(k);fields[k]=''}}fields.description=both.description;return {fields,conflicts}}
if(typeof module!=='undefined')module.exports={gpParseImport,gpMergeImport,GP_IMPORT_CITIES,gpEmails,gpCity,gpCleanDescription};
