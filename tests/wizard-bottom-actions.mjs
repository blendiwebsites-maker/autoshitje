import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const markup=html.match(/<form id="post-form">([\s\S]*?)<\/form>/)[1];
assert.ok(markup.indexOf('class="formgrid"')<markup.indexOf('class="notice"'));
assert.ok(markup.indexOf('class="notice"')<markup.indexOf('class="form-actions"'));
assert.match(html,/#as-wizard-actions button\[hidden\]\{display:none!important\}/);
const script=html.match(/<script id="as-wizard-script">([\s\S]*?)<\/script>/)[1];
class Node {
  constructor(id=''){this.id=id;this.children=[];this.hidden=false;this.events={};this.style={};this.flags=new Set();this.classList={add:n=>this.flags.add(n),remove:n=>this.flags.delete(n)};}
  set innerHTML(v){this.children=[...v.matchAll(/id="([^"]+)"/g)].map(m=>new Node(m[1]));}
  querySelector(q){return this.children.find(n=>'#'+n.id===q);}
  appendChild(n){this.children.push(n);return n;}
  replaceChildren(...nodes){this.children=nodes;}
  insertAdjacentHTML(where,html){assert.equal(where,'afterbegin');this.children.unshift(...[...html.matchAll(/<button[^>]*type="button"[^>]*id="([^"]+)"/g)].map(m=>new Node(m[1])));}
  addEventListener(name,fn){this.events[name]=fn;}
  scrollIntoView(){this.scrolled=true;}
  setAttribute(){}
}
const form=new Node('post-form'), grid=new Node(), notice=new Node(), actions=new Node(), submit=new Node();
const names=['brand','model','category','customs','year','km','fuel','gear','price','oldPrice','city','seller','photos','phone','description'];
const controls=Object.fromEntries(names.map(n=>[n,{value:n==='brand'?'BMW':'value',files:n==='photos'?[{}]:undefined,willValidate:true,ok:true,checkValidity(){return this.ok;},reportValidity(){this.reported=true;}}]));
grid.children=names.map(n=>{const field=new Node();field.querySelector=q=>q==='[name="'+n+'"]'?controls[n]:undefined;return field;});
actions.children=[submit];form.children=[grid,notice,actions];
form.querySelector=q=>({'.formgrid':grid,'.form-actions':actions,'button[type="submit"]':submit}[q]);
form.elements={namedItem:n=>controls[n]};
form.insertBefore=(n,anchor)=>form.children.splice(form.children.indexOf(anchor),0,n);
vm.runInNewContext(script,{document:{getElementById:n=>n===form.id?form:null,createElement:()=>new Node()},FormData:class {get(name){return controls[name]?.value;}}});
const [banner]=form.children;
assert.equal(form.children[1],grid);assert.equal(form.children[2],notice);assert.equal(form.children[3],actions);
assert.equal(banner.children.length,3);
assert.deepEqual(actions.children.map(n=>n.id),['as-wizard-back','as-wizard-next','']);
assert.equal(actions.children[2],submit);
const [back,next]=actions.children;
const hint=banner.querySelector('#as-wizard-hint'),summary=banner.querySelector('#as-wizard-summary');
const at=(n,b,nx,s)=>{assert.equal(back.hidden,b);assert.equal(next.hidden,nx);assert.equal(submit.hidden,s);assert.equal(summary.hidden,n!==4);assert.ok(n===4?hint.textContent.startsWith('Kontrollo'):hint.textContent==='Hapi '+n+' nga 4');};
at(1,true,false,true);
controls.brand.ok=false;
next.events.click();at(1,true,false,true);assert.ok(controls.brand.reported);
controls.brand.ok=true;
next.events.click();at(2,false,false,true);assert.ok(banner.scrolled);
assert.ok(!grid.children[names.indexOf('year')].flags.has('as-wizard-hidden'));
controls.year.value='2018';
back.events.click();at(1,true,false,true);
next.events.click();at(2,false,false,true);assert.equal(controls.year.value,'2018');
next.events.click();at(3,false,false,true);
next.events.click();at(4,false,true,false);assert.equal(summary.children.length,4);
back.events.click();at(3,false,false,true);
const event=()=>({preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}});
let e=event();form.events.submit(e);assert.ok(e.prevented&&e.stopped);at(4,false,true,false);
controls.year.ok=false;e=event();form.events.submit(e);assert.ok(e.prevented&&e.stopped);at(2,false,false,true);
controls.year.ok=true;next.events.click();next.events.click();at(4,false,true,false);
e=event();form.events.submit(e);assert.ok(!e.prevented&&!e.stopped);
console.log('PASS: navigation after fields, all four steps, validation, back, and final submission');
