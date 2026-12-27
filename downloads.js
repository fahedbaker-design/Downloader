/* Moodle tools · «التنزيلات». A small download manager for any page, loaded by a Safari bookmark, or by downloads.html on our own site.
   Every part that arrives is kept on the device (IndexedDB of the site it runs on), so a cut connection, a closed page or a
   restarted iPad continues from the last byte instead of starting again. A big file comes in three sections at once. The site must answer byte ranges (HTTP 206) for that.
   It asks only for links the person picks, with their own open session. It does not read video players or get round protection. */
(function(){
'use strict';
if(window.__studioDownloads){window.__studioDownloads.close();}
const VER='downloads-1.0.0';
const D=document;
const PART=4*1048576;      /* bytes gathered before a part is written to the device */
const LINES=3;             /* connections for one file, each on its own section */
const SPLIT=8*1048576;     /* a section is halved for a free connection only when this much of it is left */
const STALL=30000;         /* no byte for this long = the connection is dead, ask again */
const WAITS=[1,2,5,10,30]; /* seconds between tries */
const KEEP_SAVED=864e5;    /* a saved file's parts are removed one day later, in case the save itself failed */
const size=n=>'\u2066'+(n<1024?n+' B':n<1048576?(n/1024).toFixed(0)+' KB':n<1073741824?(n/1048576).toFixed(1)+' MB':(n/1073741824).toFixed(2)+' GB')+'\u2069';

/* ---------- the parts on the device ---------- */
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
let dbP=null;
const db=()=>dbP||(dbP=(()=>{const r=indexedDB.open('studio-downloads',1);
  r.onupgradeneeded=()=>{r.result.createObjectStore('items',{keyPath:'id'});r.result.createObjectStore('parts',{keyPath:['id','at']})};
  return req(r)})());
const range=id=>IDBKeyRange.bound([id,0],[id,Infinity]);
/* resolves when the transaction is on the device, not only when the request is accepted */
async function write(fn){const t=(await db()).transaction(['items','parts'],'readwrite');
  const done=new Promise((ok,no)=>{t.oncomplete=()=>ok();t.onabort=t.onerror=()=>no(t.error||new Error('write'))});
  fn(t.objectStore('items'),t.objectStore('parts'));return done}
const plain=it=>({id:it.id,url:it.url,name:it.name,got:it.got,total:it.total,segs:it.segs.map(({from,to,got})=>({from,to,got})),etag:it.etag,mod:it.mod,ranges:it.ranges,state:it.state,note:it.note,savedAt:it.savedAt||0});
const keep=it=>write(i=>i.put(plain(it)));
/* the part and the new count go in one transaction, so the count never says more than what is there.
   segs: the sections of the file, each {from, to (0 = not known yet), got}; in memory also n (arrived, not written yet) and busy */
const addPart=(it,g,blob)=>write((i,p)=>{p.put({id:it.id,at:g.from+g.got,blob});g.got+=blob.size;g.n-=blob.size;it.got+=blob.size;i.put(plain(it))});
const fresh=()=>[{from:0,to:0,got:0}];
const wipe=it=>write((i,p)=>{p.delete(range(it.id));it.got=0;it.segs=fresh();i.put(plain(it))});
const drop=it=>write((i,p)=>{p.delete(range(it.id));i.delete(it.id)});
/* the kept parts in the file's order; null if one is missing */
async function parts(it){const all=await req((await db()).transaction('parts').objectStore('parts').getAll(range(it.id)));
  let at=0;for(const p of all){if(p.at!==at)return null;at+=p.blob.size}
  return at===it.got?all.map(p=>p.blob):null}

/* ---------- the card: the same Safari look as «سحب مودل» ---------- */
const box=D.createElement('div');
box.style.cssText='position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none';
const R=box.attachShadow({mode:'open'});
R.innerHTML=`<style>
:host{--bg:#fff;--edge:rgba(0,0,0,.08);--ink:#000;--ink2:rgba(60,60,67,.6);--sep:rgba(60,60,67,.18);--fill:#f2f2f7;--track:rgba(120,120,128,.24);
  --blue:#007aff;--red:#ff3b30}
@media (prefers-color-scheme:dark){:host{--bg:#1c1c1e;--edge:rgba(255,255,255,.1);--ink:#fff;--ink2:rgba(235,235,245,.6);--sep:rgba(84,84,88,.6);--fill:#2c2c2e;--track:rgba(120,120,128,.36);
  --blue:#0a84ff;--red:#ff453a}}
*{box-sizing:border-box}[hidden]{display:none!important}
.w{position:absolute;left:0;right:0;bottom:0;display:flex;justify-content:center;padding:0 16px max(20px,env(safe-area-inset-bottom));transform-origin:50% 100%}
.card{pointer-events:auto;width:min(480px,100%);max-height:min(620px,86vh);display:flex;flex-direction:column;border-radius:24px;overflow:hidden;
  background:var(--bg);border:.5px solid var(--edge);box-shadow:0 10px 36px rgba(0,0,0,.2);
  color:var(--ink);font:17px/1.3 -apple-system,BlinkMacSystemFont,system-ui,"SF Pro Text","Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;text-align:start}
.hd{flex:none;display:flex;align-items:center;gap:12px;padding:16px 16px 12px;padding-inline:20px 14px}
.hd .t{flex:1;font-weight:600}
button{flex:none;border:0;font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
.i{width:30px;height:30px;border-radius:50%;background:var(--track);color:var(--ink2);display:grid;place-items:center;padding:0}
.i.b{color:var(--blue)}
.i svg{width:12px;height:12px;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;fill:none}
.add{flex:none;display:flex;gap:8px;margin:0 16px 12px}
.add input{flex:1;min-width:0;height:44px;border:0;border-radius:12px;padding:0 12px;background:var(--fill);color:var(--ink);font:inherit;outline:none;-webkit-appearance:none}
.add input:placeholder-shown{direction:rtl}
.add input:focus{box-shadow:0 0 0 2px var(--blue)}
.s{height:44px;padding:0 16px;border-radius:12px;background:var(--blue);color:#fff;font-weight:600}
.s.sm{height:34px;padding:0 14px;border-radius:17px;font-size:15px}
.sc{overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:0 16px 16px}
.g{font-size:13px;color:var(--ink2);margin:4px 4px 6px}
ul{list-style:none;margin:0 0 12px;padding:0;border-radius:14px;background:var(--fill)}
ul:empty{display:none}
li{display:flex;align-items:center;gap:8px;min-height:52px;padding:10px 14px;position:relative}
li+li::before{content:"";position:absolute;top:0;inset-inline:14px 0;border-top:.5px solid var(--sep)}
li .tx{flex:1;min-width:0}
.n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:start}
.d{font-size:15px;color:var(--ink2)}.d:empty{display:none}
li.bad .d{color:var(--red)}
.bar{height:4px;border-radius:2px;background:var(--track);margin-top:6px;overflow:hidden}
.bar i{display:block;height:100%;width:0;background:var(--blue);border-radius:2px;transition:width .2s}
.h{font-size:13px;color:var(--ink2);text-align:center;margin:0}.h.bad{color:var(--red)}.h:empty{display:none}
</style><div class="w"><div class="card" dir="rtl" role="dialog" aria-label="التنزيلات">
<div class="hd"><div class="t">التنزيلات</div><button class="i x" aria-label="إغلاق"><svg viewBox="0 0 12 12"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9"/></svg></button></div>
<form class="add"><input type="text" inputmode="url" dir="auto" placeholder="الصق رابط الملف" aria-label="رابط الملف" autocomplete="off" autocapitalize="off" spellcheck="false"><button class="s">تنزيل</button></form>
<div class="sc"><ul class="items"></ul><div class="g" hidden>ملفات في هذه الصفحة</div><ul class="links"></ul><p class="h" role="status"></p></div></div></div>`;
D.body.appendChild(box);
const $=s=>R.querySelector(s);
/* one size on the screen whatever Safari's zoom is (see moodle-pull.js 4.78.2) */
const V=window.visualViewport;
function fit(){let k=V.scale;if(!(k>.2&&k<5))k=1;
  Object.assign(box.style,{left:V.offsetLeft+'px',top:V.offsetTop+'px',width:V.width+'px',height:V.height+'px'});
  const w=$('.w');w.style.transform=Math.abs(k-1)<.02?'':`scale(${1/k})`;w.style.width=(V.width*k)+'px';w.style.left=(V.width-V.width*k)/2+'px';w.style.right='auto';
  $('.card').style.maxHeight=Math.min(620,V.height*k*.86)+'px'}
if(V){V.addEventListener('resize',fit);V.addEventListener('scroll',fit);fit()}
const hint=(t,bad)=>{$('.h').textContent=t||'';$('.h').classList.toggle('bad',!!bad)};

const ICON={pause:'<svg viewBox="0 0 12 12"><path d="M4 2v8M8 2v8"/></svg>',play:'<svg viewBox="0 0 12 12"><path d="M10 6a4 4 0 1 1-1.2-2.8M10 1v2.6H7.4"/></svg>',
  del:'<svg viewBox="0 0 12 12"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9"/></svg>'};
/* states: wait (in the queue), run, pause, stop (needs the person), done */
let items=[],closed=false;
function row(it){
  if(it.li)return it.li;
  const li=it.li=D.createElement('li');
  li.innerHTML='<div class="tx"><div class="n"><bdi></bdi></div><div class="d"></div><div class="bar"><i></i></div></div><button class="s sm save">حفظ</button><button class="i b go"></button><button class="i del" aria-label="حذف"></button>';
  li.querySelector('.del').innerHTML=ICON.del;
  li.querySelector('.save').onclick=()=>save(it);
  li.querySelector('.go').onclick=()=>{if(it.state==='run'||it.state==='wait')pause(it);else resume(it)};
  li.querySelector('.del').onclick=()=>remove(it);
  return li}
function paint(it){const li=row(it),q=s=>li.querySelector(s),on=it.state==='run'||it.state==='wait',done=it.state==='done';
  li.classList.toggle('bad',it.state==='stop');
  q('bdi').textContent=it.name;
  const got=it.got+it.segs.reduce((a,g)=>a+(g.n||0),0),n=it.total?`${size(got)} من ${size(it.total)}`:size(got);
  q('.d').textContent=done?(it.savedAt?'تم الحفظ · ':'')+size(it.got)
    :it.state==='wait'?'في الانتظار'+(got?' · '+n:'')
    :it.state==='pause'?'متوقف مؤقتًا · '+n
    :[it.note,it.state==='run'&&it.speed&&!it.note?n+' · '+size(it.speed)+'/ث':n].filter(Boolean).join(' · ');
  q('.bar').hidden=done||!it.total;q('.bar i').style.width=(it.total?Math.min(100,got/it.total*100):0)+'%';
  q('.save').hidden=!done;q('.go').hidden=done;
  if(q('.go').dataset.i!==String(on)){q('.go').dataset.i=String(on);q('.go').innerHTML=on?ICON.pause:ICON.play;q('.go').setAttribute('aria-label',on?'إيقاف مؤقت':'متابعة')}}
function list(){const ul=$('.items');ul.replaceChildren(...items.map(row));items.forEach(paint)}

/* ---------- one download ---------- */
const stopError=note=>Object.assign(new Error(note),{stop:true});
const FULL='لا مساحة كافية على الجهاز. احفظ أو احذف ملفًا ثم تابع';
function nameOf(res,url){
  const cd=res&&res.headers.get('content-disposition')||'';let n='';
  const star=cd.match(/filename\*\s*=\s*UTF-8''([^;]+)/i),simple=cd.match(/filename\s*=\s*("([^"]*)"|[^;]+)/i);
  try{if(star)n=decodeURIComponent(star[1].trim())}catch(_){}
  if(!n&&simple)n=(simple[2]!==undefined?simple[2]:simple[1]).trim();
  if(!n){const last=new URL(url).pathname.split('/').filter(Boolean).pop()||'';try{n=decodeURIComponent(last)}catch(_){n=last}}
  return n.replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]+/g,' ').replace(/\s+/g,' ').trim().slice(0,120)||'download'}
/* a refusal by the browser looks like a cut connection. A request that needs no permission tells them apart */
async function refused(url){if(!navigator.onLine||new URL(url).origin===location.origin)return false;
  try{await fetch(url,{method:'HEAD',mode:'no-cors',cache:'no-store'});return true}catch(_){return false}}

const left=g=>g.to?g.to-g.from-g.got-(g.n||0):Infinity;
/* a section for a free connection: one nobody is on, or the second half of the longest one */
function section(it){
  const idle=it.segs.find(g=>!g.busy&&left(g)>0);if(idle)return idle;
  if(!it.ranges||!it.total)return null;
  const g=it.segs.reduce((a,b)=>left(b)>left(a)?b:a);if(!(left(g)>=SPLIT))return null;
  const mid=g.to-Math.floor(left(g)/2),half={from:mid,to:g.to,got:0};g.to=mid;it.segs.push(half);return half}

/* asks for one section from its last kept byte and keeps what arrives. Returns when the section is complete, throws when it was cut */
async function pull(it,g,ready){
  const ctl=new AbortController();it.ctls.add(ctl);
  let timer,buf=[];const alive=()=>{clearTimeout(timer);timer=setTimeout(()=>ctl.abort(),STALL)};
  g.n=0;
  const flush=async()=>{if(!g.n)return;const b=new Blob(buf),was=g.got,sum=it.got;buf=[];
    try{await addPart(it,g,b)}catch(e){if(g.got!==was){g.got=was;it.got=sum}g.n=0;throw stopError(FULL)}};
  alive();
  try{
    const at=g.from+g.got;
    const res=await fetch(it.url,{headers:{Range:`bytes=${at}-${g.to?g.to-1:''}`},credentials:'same-origin',cache:'no-store',signal:ctl.signal});
    if(!res.ok){
      if(res.status===416)throw Object.assign(new Error('range'),{restart:true});
      const busy=res.status===429||res.status>=500;
      throw Object.assign(busy?new Error('busy'):stopError([401,403,404,410].includes(res.status)?'انتهى الرابط أو مُنع. الصق رابطًا جديدًا للملف نفسه ليكمل':'ردّ الموقع برمز '+res.status),{refuse:true})}
    if(/text\/html/i.test(res.headers.get('content-type')||'')&&!/\.html?$/i.test(new URL(it.url).pathname))throw Object.assign(stopError(it.got?'انتهى الرابط أو مُنع. الصق رابطًا جديدًا للملف نفسه ليكمل':'هذا الرابط يفتح صفحة وليس ملفًا'),{refuse:true});
    const cr=(res.headers.get('content-range')||'').match(/bytes (\d+)-\d+\/(\d+|\*)/),len=+(res.headers.get('content-length')||0);
    const etag=res.headers.get('etag')||'',mod=res.headers.get('last-modified')||'',part=res.status===206;
    const total=cr&&cr[2]!=='*'?+cr[2]:len&&!at&&!g.to&&!res.headers.get('content-encoding')?len:0;
    if(at||it.got){
      /* the rest must belong to the same file: same size and same mark, and it must start where it was asked */
      if(!part||total&&it.total&&total!==it.total||etag&&it.etag&&etag!==it.etag||mod&&it.mod&&mod!==it.mod||cr&&+cr[1]!==at)
        throw Object.assign(new Error('changed'),{restart:true,refuse:!part})}
    else{
      if(!it.named){it.name=nameOf(res,it.url);it.named=true}
      /* a new link for a file that was cut: the kept parts are used */
      const old=part&&total&&(etag||mod)&&items.find(o=>o!==it&&o.state!=='done'&&o.state!=='run'&&o.got&&o.name===it.name&&o.total===total&&(etag?o.etag===etag:o.mod===mod));
      if(old){old.url=it.url;throw Object.assign(new Error('same'),{same:old})}
      Object.assign(it,{total,etag,mod,ranges:part});g.to=total}
    it.note=it.ranges?'':'هذا الموقع لا يدعم الإكمال بعد الانقطاع';
    await keep(it).catch(()=>{throw stopError(FULL)});
    ready();
    const rd=res.body.getReader();
    for(;;){alive();const{done,value}=await rd.read();if(done)break;
      const room=left(g),v=value.length>room?value.subarray(0,room):value;
      buf.push(v);g.n+=v.length;
      if(g.n>=PART)await flush();
      if(!left(g))break}   /* its end, or the start of the section that was split from it */
    await flush();
    if(!g.to){it.total=g.to=g.from+g.got}
    if(left(g)>0)throw new Error('cut');
  }catch(e){
    /* what arrived before the cut is kept too, when the site can continue from it */
    if(it.ranges&&!e.stop&&!e.restart&&!it.gone)await flush();else g.n=0;
    throw e;
  }finally{clearTimeout(timer);it.ctls.delete(ctl);ctl.abort()}}

const nap=(it,s)=>new Promise(ok=>{const end=()=>{clearTimeout(t);removeEventListener('online',end);it.naps.delete(end);ok()};
  const t=setTimeout(end,s*1000);addEventListener('online',end);it.naps.add(end)});
const wake=it=>{if(it.naps)[...it.naps].forEach(f=>f())};
const cutAll=it=>{if(it.ctls)[...it.ctls].forEach(c=>c.abort());wake(it)};
/* up to LINES connections share the sections. A site that refuses an extra connection is left with the ones it accepted;
   only the last one's refusal is the file's. Returns when the sections are done, or throws what ended the download */
function share(it){return new Promise((ok,no)=>{
  let live=0,limit=LINES,over=null;const on=()=>it.state==='run'&&!closed&&!over;
  const end=e=>{if(!over){over=e;cutAll(it)}};
  const more=()=>{while(on()&&it.ranges&&live<limit){const g=section(it);if(!g)break;line(g)}};
  async function line(g){live++;let tries=0;
    while(on()&&g){g.busy=true;const before=g.got;let bad=null;
      try{await pull(it,g,more)}catch(e){bad=e}
      g.busy=false;
      if(!on())break;
      if(!bad){tries=0;g=section(it);continue}
      if(bad.refuse&&live>1){limit=live-1;break}
      if(bad.stop||bad.restart||bad.same){end(bad);break}
      if(!it.got&&!it.total&&await refused(it.url)){end(stopError('الموقع يمنع القراءة من هنا. افتح صفحة الملف واضغط الزر من المفضلة هناك'));break}
      if(!it.ranges&&it.got){end(Object.assign(new Error('cut'),{restart:true}));break}
      tries=g.got>before?0:tries+1;
      if(it.naps.size+1>=live)it.note=navigator.onLine?'انقطع الاتصال، يعيد المحاولة':'لا إنترنت، يكمل عند عودته';
      if(on())await nap(it,WAITS[Math.min(tries,WAITS.length-1)])}
    if(--live===0)over?no(over):ok()}
  const first=section(it);if(!first){ok();return}
  line(first);if(it.got)more()})}
async function run(it){Object.assign(it,{state:'run',speed:0,ctls:new Set(),naps:new Set()});paint(it);
  const now=()=>it.got+it.segs.reduce((a,g)=>a+(g.n||0),0);
  let b0=now(),t0=Date.now();
  const tick=setInterval(()=>{const b=now(),t=Date.now(),v=Math.max(0,b-b0)/(t-t0)*1000;it.speed=it.speed?it.speed*.6+v*.4:v;b0=b;t0=t;if(it.state==='run')paint(it)},700);
  let again=0;
  while(it.state==='run'&&!closed){
    try{await share(it);if(it.state==='run'&&!closed&&it.total===it.got&&!it.segs.some(g=>left(g)>0)){it.state='done';it.note=''}}
    catch(e){
      if(it.state!=='run'||closed)break;
      if(e.same){clearInterval(tick);items=items.filter(o=>o!==it);it.gone=true;await drop(it);e.same.state='wait';e.same.note='';list();return}
      if(e.restart){await wipe(it).catch(()=>{});if(again)await nap(it,WAITS[Math.min(again,WAITS.length-1)]);again++;continue}
      it.state='stop';it.note=e.message||String(e)}}
  clearInterval(tick);it.speed=0;if(!it.gone){paint(it);await keep(it).catch(()=>{})}}

/* one file at a time, in the order they were added. The lock keeps two open tabs of one site from writing the same file */
let working=false,screenLock=null;
const awake=async()=>{try{if(working&&!D.hidden&&navigator.wakeLock)screenLock=await navigator.wakeLock.request('screen')}catch(_){}};
async function work(){if(working||closed)return;
  const go=async lock=>{if(lock===null){hint('التنزيل يعمل في صفحة أخرى مفتوحة من هذا الموقع');return}
    let it;awake();while(!closed&&(it=items.find(o=>o.state==='wait')))await run(it)};
  working=true;
  try{if(navigator.locks)await navigator.locks.request('studio-downloads',{ifAvailable:true},go);else await go()}
  finally{working=false;if(screenLock){screenLock.release().catch(()=>{});screenLock=null}}}
const halt=cutAll;
function pause(it){it.state='pause';it.note='';halt(it);paint(it);keep(it).catch(()=>{})}
function resume(it){hint('');it.state='wait';it.note='';paint(it);work()}
async function remove(it){it.gone=true;it.state='pause';halt(it);items=items.filter(o=>o!==it);list();await drop(it).catch(()=>{})}
async function add(url,name){hint('');
  const had=items.find(o=>o.url===url);
  if(had){if(had.state!=='done'&&had.state!=='run')resume(had);return}
  const it={id:Date.now()+'-'+Math.random().toString(36).slice(2,8),url,name:name||nameOf(null,url),got:0,total:0,segs:fresh(),etag:'',mod:'',ranges:false,state:'wait',note:''};
  items.push(it);list();
  try{await keep(it)}catch(_){it.state='stop';it.note=FULL;paint(it);return}
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
  work()}
async function save(it){
  const blobs=await parts(it).catch(()=>null);
  if(!blobs){await wipe(it);it.state='stop';it.note='ضاعت أجزاء من الملف على الجهاز. اضغط متابعة لتنزيله من جديد';paint(it);await keep(it);return}
  const f=new Blob(blobs,{type:'application/octet-stream'});
  const a=D.createElement('a'),u=URL.createObjectURL(f);a.href=u;a.download=it.name;D.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(u),6e5);
  it.savedAt=Date.now();paint(it);await keep(it)}

/* ---------- the person's actions ---------- */
$('.add').onsubmit=e=>{e.preventDefault();const inp=$('.add input');let u;
  try{u=new URL(inp.value.trim())}catch(_){hint('الصق رابطًا كاملًا يبدأ بـ https',true);return}
  if(!/^https?:$/.test(u.protocol)){hint('الصق رابطًا كاملًا يبدأ بـ https',true);return}
  if(u.protocol==='http:'&&location.protocol==='https:'){hint('Safari يمنع روابط http داخل صفحة https',true);return}
  inp.value='';inp.blur();u.hash='';add(u.href)};
const FILE=/\.(pdf|epub|zip|rar|7z|tar|gz|docx?|pptx?|xlsx?|csv|txt|mp3|m4a|wav|mp4|m4v|mov|webm|mkv|avi|jpe?g|png|tiff?|psd|ai|svg|dwg|dxf|rvt|skp|ifc|blend|obj|stl|iso|dmg|apk|ipa)$/i;
function links(){const seen=new Set(),out=[];
  for(const a of D.querySelectorAll('a[href]')){let u;try{u=new URL(a.href)}catch(_){continue}
    if(!/^https?:$/.test(u.protocol)||!(FILE.test(u.pathname)||a.hasAttribute('download')))continue;
    u.hash='';if(seen.has(u.href))continue;seen.add(u.href);out.push(u.href);if(out.length===100)break}
  $('.g').hidden=!out.length;
  $('.links').replaceChildren(...out.map(h=>{const li=D.createElement('li');
    li.innerHTML='<div class="tx"><div class="n"><bdi></bdi></div></div><button class="s sm">تنزيل</button>';
    li.querySelector('bdi').textContent=nameOf(null,h);li.querySelector('button').onclick=()=>{add(h);$('.sc').scrollTop=0};return li}))}
const back=()=>{if(D.hidden)return;awake();items.forEach(wake);work()};
D.addEventListener('visibilitychange',back);
function close(){closed=true;items.forEach(halt);D.removeEventListener('visibilitychange',back);
  if(V){V.removeEventListener('resize',fit);V.removeEventListener('scroll',fit)}
  box.remove();delete window.__studioDownloads}
$('.x').onclick=close;
window.__studioDownloads={close,VER};

(async()=>{links();
  try{const all=await req((await db()).transaction('items').objectStore('items').getAll());
    for(const it of all){it.named=it.got>0;
      if(it.savedAt&&Date.now()-it.savedAt>KEEP_SAVED){await drop(it);continue}
      /* a download the page was closed on goes on by itself; a paused one stays paused */
      if(it.state==='run'){it.state='wait';it.note=''}
      items.push(it)}
    items.sort((a,b)=>parseInt(a.id)-parseInt(b.id));list();work();
  }catch(_){hint('Safari لا يسمح بالحفظ هنا. جرّب خارج التصفح الخاص',true)}})();
})();
