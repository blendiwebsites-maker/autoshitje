// Select a cover from uploaded photographs. Keep the original files intact.
(function(){
  function ordered(files,index){const list=Array.from(files||[]);if(Number.isInteger(index)&&index>0&&index<list.length)list.unshift(...list.splice(index,1));return list}
  function picker(anchor,getFiles,onChange){
    const wrap=document.createElement('div'),label=document.createElement('label'),select=document.createElement('select'),preview=document.createElement('img');
    wrap.hidden=true;label.textContent='Fotografia kryesore (në katror)';label.append(select);preview.alt='Parapamje e fotografisë kryesore';preview.style.cssText='display:block;width:88px;height:88px;object-fit:contain;border-radius:8px;margin:6px 0';wrap.append(label,preview);anchor.after(wrap);
    let index=0,url='';
    function clear(){if(url)URL.revokeObjectURL(url);url='';preview.removeAttribute('src')}
    function show(){clear();const f=getFiles()[index];if(f){url=URL.createObjectURL(f);preview.src=url}}
    function refresh(){index=0;select.replaceChildren();const files=getFiles();files.forEach((f,i)=>select.add(new Option('Foto '+(i+1)+' — '+f.name,String(i))));wrap.hidden=files.length<2;if(wrap.hidden)clear();else show()}
    select.addEventListener('change',()=>{index=Number(select.value)||0;show();onChange?.()});
    return {refresh,clear,selected:()=>getFiles()[index],ordered:()=>ordered(getFiles(),index),wrap};
  }
  window.gpCoverPicker=picker;
  window.gpBindCover=function(input,anchor=input.parentElement){const p=picker(anchor,()=>Array.from(input.files));input.addEventListener('change',p.refresh);input.form?.addEventListener('reset',()=>queueMicrotask(p.refresh));return p};
  window.gpCoverOrder=ordered;
})();
