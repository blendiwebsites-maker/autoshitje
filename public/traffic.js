(()=>{'use strict';
if(location.hostname!=='autoshitje.com'||navigator.globalPrivacyControl===true||navigator.doNotTrack==='1'||window.doNotTrack==='1')return;
let sentDay='',busy=false,last=0;
const date=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Belgrade'});
async function ping(){if(document.visibilityState!=='visible'||busy||Date.now()-last<60000)return;busy=true;last=Date.now();const day=date(),event=sentDay===day?'active':'view';try{const r=await fetch('/api/traffic',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({event}),referrerPolicy:'no-referrer',cache:'no-store',keepalive:true});if(r.ok)sentDay=day;}catch{}finally{busy=false}}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ping,{once:true});else ping();
document.addEventListener('visibilitychange',ping);window.addEventListener('pageshow',ping);setInterval(ping,120000);
})();
