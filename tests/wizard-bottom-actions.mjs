import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const markup=html.match(/<form id="post-form">([\s\S]*?)<\/form>/)[1];
assert.ok(markup.indexOf('class="formgrid"')<markup.indexOf('class="form-actions"'));
assert.match(markup,/Detaje shtesë \(opsionale\)/);
assert.doesNotMatch(html,/Zgjedh marka\/modeli \(ose shkruaj/);
assert.match(html,/#as-wizard-actions button\[hidden\]/);
const script=html.match(/<script id="as-wizard-script">([\s\S]*?)<\/script>/)[1];
const helper=html.match(/( if\(brand&&model\)\{[\s\S]*?)\n const toolbar=/)[1];
class Node {
 constructor(id=''){this.id=id;this.children=[];this.hidden=false;this.events={};this.style={};this.flags=new Set();this.classList={toggle:(n,b)=>b?this.flags.add(n):this.flags.delete(n)};this.willValidate=true;this.value='';this.required=false;}
 set innerHTML(v){this.children=Array.from(v.matchAll(/id="([^"]+)"/g),m=>new Node(m[1]));}
 querySelector(q){return this.children.find(n=>'#'+n.id===q);}
 querySelectorAll(){return this.children;}
 appendChild(n){this.children.push(n);return n;}
 replaceChildren(...nodes){this.children=nodes;}
 insertAdjacentHTML(where,html){assert.equal(where,'afterbegin');this.children.unshift(...Array.from(html.matchAll(/<button[^>]*type="button"[^>]*id="([^"]+)"/g),m=>new Node(m[1])));}
 addEventListener(name,fn){(this.events[name]??=[]).push(fn);}
 fire(name,e={}){for(const fn of this.events[name]||[])fn(e);}
 scrollIntoView(){this.scrolled=true;}
 setAttribute(){}
 before(node){this.parent.children.splice(this.parent.children.indexOf(this),0,node);node.parent=this.parent;}
 checkValidity(){return this.disabled||(!(this.required&&!this.value)&&this.ok!==false);}
 reportValidity(){this.reported=true;}
}
const form=new Node('post-form'), grid=new Node(), actions=new Node(), submit=new Node();
const names=['brand','model','year','km','fuel','gear','price','city','category','customs','photos','phone','description'];
const controls=Object.fromEntries(names.map(n=>{const c=new Node();c.name=n;c.value='value';c.required=!['category','customs','photos','description'].includes(n);return [n,c];}));
function field(ns,tagName='DIV'){const f=new Node();f.tagName=tagName;f.children=ns.map(n=>controls[n]);for(const c of f.children)c.parent=f;f.querySelector=q=>f.children.find(c=>q==='[name="'+c.name+'"]');return f;}
const optional=field(['category','customs'],'DETAILS');
grid.children=[...names.slice(0,8).map(n=>field([n])),optional,...names.slice(10).map(n=>field([n]))];
grid.querySelector=q=>q==='.as-post-optional'?optional:null;
actions.children=[submit];form.children=[grid,actions];
form.querySelector=q=>({'.formgrid':grid,'.form-actions':actions,'button[type="submit"]':submit}[q]);
form.elements={namedItem:n=>controls[n]};
form.insertBefore=(n,anchor)=>form.children.splice(form.children.indexOf(anchor),0,n);
const document={getElementById:n=>n===form.id?form:null,createElement:()=>new Node()};
vm.runInNewContext(script,{document});
const [banner]=form.children;
const [back,next]=actions.children;
assert.equal(form.children[1],grid);assert.equal(form.children[2],actions);assert.equal(actions.children[2],submit);
const at=(n)=>{assert.equal(back.hidden,n===1);assert.equal(next.hidden,n===2);assert.equal(submit.hidden,n===1);assert.equal(banner.children[0].children[n-1].className,'active');};
at(1);
const selectNodes=()=>[grid.children[0].children[0],grid.children[1].children[0]];
vm.runInNewContext(helper,{document,form,brand:controls.brand,model:controls.model,brands:{BMW:['Seria 3'],Audi:['A6']},Option:class {constructor(label,value){this.label=label;this.value=value;}},queueMicrotask:fn=>fn()});
const [bs,ms]=selectNodes();
assert.equal(controls.brand.hidden,true);assert.equal(controls.model.hidden,true);
next.fire('click');at(1);assert.ok(bs.reported);
bs.value='BMW';bs.fire('change');assert.equal(controls.brand.value,'BMW');assert.ok(!ms.disabled);
next.fire('click');at(1);assert.ok(ms.reported);
ms.value='Seria 3';ms.fire('change');assert.equal(controls.model.value,'Seria 3');
assert.equal(controls.model.hidden,true);
controls.year.value='2018';next.fire('click');at(2);assert.ok(banner.scrolled);
assert.ok(grid.children[0].flags.has('as-wizard-hidden'));
assert.ok(optional.flags.has('as-wizard-hidden'));
assert.ok(!grid.children.at(-1).flags.has('as-wizard-hidden'));
back.fire('click');at(1);assert.equal(controls.year.value,'2018');assert.equal(controls.model.value,'Seria 3');
bs.value='__custom__';bs.fire('change');assert.equal(controls.brand.hidden,false);assert.equal(controls.model.hidden,false);assert.equal(ms.disabled,true);
next.fire('click');at(1);assert.ok(controls.brand.reported);
controls.brand.value='Custom car';controls.model.value='Custom model';
next.fire('click');at(2);
const event=()=>({preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;}});
controls.phone.value='';let e=event();form.fire('submit',e);assert.ok(e.prevented&&e.stopped);at(2);assert.ok(controls.phone.reported);
controls.phone.value='044123456';controls.year.ok=false;e=event();form.fire('submit',e);assert.ok(e.prevented&&e.stopped);at(1);assert.ok(controls.year.reported);
controls.year.ok=true;e=event();form.fire('submit',e);assert.ok(e.prevented&&e.stopped);at(2);
e=event();form.fire('submit',e);assert.ok(!e.prevented&&!e.stopped);
form.fire('reset');at(1);assert.equal(bs.value,'');assert.equal(controls.brand.hidden,true);
console.log('PASS: two steps, bottom navigation, optional details, native brand/model and custom values, submission validation and reset');
