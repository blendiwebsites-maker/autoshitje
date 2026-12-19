import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const html=read('../public/index.html'),admin=read('../public/admin-car-import.js');
function extract(s,name,end){const i=s.indexOf('async function '+name+'(file)'),j=s.indexOf(end,i);assert.ok(i>=0&&j>i);return s.slice(i,j).trim().replace('async function '+name,'async function compress')}
const source=extract(html,'asCompressUpload',"$('#post-form').onsubmit");assert.equal(source,extract(admin,'compress','function showDuplicate'),'Admin and customer must use identical optimization');
assert.ok(read('../public/admin.html').includes('/admin-car-import.js?v=photo-webp-1'));
async function scenario({type='image/jpeg',size=900000,width=2400,height=1600,webp=true,decoder=true,encodeSize=()=>250000}={}){
 const file=new Blob([new Uint8Array(size)],{type});
 const calls=[];let closes=0;
 const canvas={width:1,height:1,getContext:()=>({fillRect(){},drawImage(){}}),toBlob(cb,mime,q){calls.push({mime,q,width:this.width,height:this.height});const format=!webp&&mime==='image/webp'?'image/png':mime;cb(new Blob([new Uint8Array(encodeSize(mime,q,this.width))],{type:format}))}};
 const context={Blob,createImageBitmap:async()=>{if(!decoder)throw Error('decoder unavailable');return {width,height,close(){closes++}}},document:{createElement:()=>canvas}};
 const compress=vm.runInNewContext(source+';compress',context);
 const out=await compress(file);
 return {out,original:out===file,calls,closes,canvas};
}
let r=await scenario();assert.equal(r.out.type,'image/webp');assert.equal(r.out.size,250000);assert.equal(r.calls[0].width,1800);assert.equal(r.calls[0].height,1200);assert.equal(r.closes,1);assert.equal(r.canvas.width,1);
r=await scenario({size:70000,width:1000,height:700});assert.ok(r.original);assert.equal(r.calls.length,0);
r=await scenario({size:200000,width:1000,height:700,encodeSize:()=>300000});assert.ok(r.original);
r=await scenario({webp:false});assert.equal(r.out.type,'image/jpeg');assert.equal(r.calls[1].mime,'image/jpeg');
r=await scenario({decoder:false,size:800000});assert.ok(r.original);
await assert.rejects(()=>scenario({decoder:false,size:1200000}));await assert.rejects(()=>scenario({type:'image/tiff'}));await assert.rejects(()=>scenario({size:30}));
r=await scenario({size:1500000,encodeSize:(mime,q,w)=>w>1440?600000:300000});assert.equal(r.out.size,300000);assert.ok(r.calls.length>1);assert.ok(r.calls.every(x=>x.width<=1800));
console.log('Photo optimizer: both upload paths, WebP, JPEG fallback, small originals, resize, validation and cleanup passed.');
