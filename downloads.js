/* Moodle tools · «التنزيلات». A small download manager for any page, loaded by moodle-pull.js (the one Safari bookmark) on every page that is not a
   Moodle exercise, or by index.html on our own site.
   Every part that arrives is kept on the device (IndexedDB of the site it runs on), so a cut connection, a closed page or a
   restarted iPad continues from the last byte instead of starting again. A big file comes in three sections at once. The site must answer byte ranges (HTTP 206) for that.
   It asks only for links the person picks, with their own open session. It does not read video players or get round protection. */
(function(){
'use strict';
if(window.__studioDownloads){window.__studioDownloads.close();}
const VER='downloads-1.1.0';
const D=document;
/* the words follow the device's language, as Safari's own do */
const AR=/^ar/i.test(navigator.language||''),L=(ar,en)=>AR?ar:en;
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

/* ---------- the window: Safari's own Downloads list on the iPad (user 2026-12-27: «Safari's icons and design exactly, so I don't feel
   I'm outside the app»): a popover under the toolbar, «Downloads» in the middle and «Clear» beside it, a row per file with its icon,
   name, size, blue bar and one round button. A press outside folds it into a round toolbar button that shows the progress.
   System font, sizes and colours; follows light and dark. In a shadow root, so the page's styles never mix in ---------- */
const box=D.createElement('div');
box.style.cssText='position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none';
const R=box.attachShadow({mode:'open'});
const disc='<circle cx="12" cy="12" r="10.2"/>';
const ICON={
  stop:`<svg viewBox="0 0 24 24">${disc}<path d="m8.6 8.6 6.8 6.8M15.4 8.6l-6.8 6.8"/></svg>`,
  again:`<svg viewBox="0 0 24 24">${disc}<path d="M16.3 12a4.3 4.3 0 1 1-1.5-3.3M15.2 6.3v2.7h-2.7"/></svg>`,
  down:`<svg viewBox="0 0 24 24">${disc}<path d="M12 7v9.4M8.2 12.8l3.8 3.7 3.8-3.7"/></svg>`};
R.innerHTML=`<style>
:host{--bg:#fff;--edge:rgba(0,0,0,.08);--ink:#000;--ink2:rgba(60,60,67,.6);--sep:rgba(60,60,67,.18);--fill:#f2f2f7;--track:rgba(120,120,128,.24);--blue:#007aff;--red:#ff3b30}
@media (prefers-color-scheme:dark){:host{--bg:#1c1c1e;--edge:rgba(255,255,255,.1);--ink:#fff;--ink2:rgba(235,235,245,.6);--sep:rgba(84,84,88,.6);--fill:#2c2c2e;--track:rgba(120,120,128,.36);--blue:#0a84ff;--red:#ff453a}}
*{box-sizing:border-box}[hidden]{display:none!important}
.w{position:absolute;top:0;left:0;right:0;padding:12px 12px 0;transform-origin:50% 0;display:flex;justify-content:flex-end;
  color:var(--ink);font:17px/1.3 -apple-system,BlinkMacSystemFont,system-ui,"SF Pro Text","Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;text-align:start}
.card{pointer-events:auto;width:min(375px,100%);display:flex;flex-direction:column;border-radius:26px;overflow:hidden;background:var(--bg);border:.5px solid var(--edge);box-shadow:0 10px 36px rgba(0,0,0,.2)}
button{flex:none;border:0;padding:0;background:none;color:var(--blue);font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
svg{display:block;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.hd{flex:none;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;height:52px;padding:0 18px;border-bottom:.5px solid var(--sep)}
.hd .t{grid-column:2;font-weight:600}.hd .clear{justify-self:end;height:44px}.hd .clear:disabled{color:var(--ink2);cursor:default}
.sc{overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
ul{list-style:none;margin:0;padding:0}
li{display:flex;align-items:center;gap:12px;min-height:64px;padding:9px 18px;position:relative}
li+li::before{content:"";position:absolute;top:0;inset-inline:64px 0;border-top:.5px solid var(--sep)}
.f{flex:none;width:34px;height:42px;position:relative;color:var(--ink2)}
.f svg{width:34px;height:42px;stroke-width:1.2}
.f span{position:absolute;inset:auto 0 7px;text-align:center;font-size:9px;font-weight:600;line-height:1;direction:ltr}
li .tx{flex:1;min-width:0}
.n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.d{font-size:13px;color:var(--ink2);font-variant-numeric:tabular-nums}li.bad .d{color:var(--red)}
.bar{height:4px;border-radius:2px;background:var(--track);margin:5px 0;overflow:hidden}
.bar i{display:block;height:100%;width:0;background:var(--blue);border-radius:2px;transition:width .2s}
.b{width:44px;height:44px;margin-inline-end:-10px;display:grid;place-items:center}.b svg{width:26px;height:26px}
.b.x{color:var(--ink2)}
.g{font-size:13px;color:var(--ink2);padding:14px 18px 4px;border-top:.5px solid var(--sep)}ul:empty+.g{border-top:0}
.links li{min-height:52px}
.none{color:var(--ink2);text-align:center;padding:26px 18px}
.ad{flex:none;padding:10px 14px 14px;border-top:.5px solid var(--sep)}
.url{width:100%;height:40px;border:0;border-radius:20px;padding:0 16px;background:var(--fill);color:var(--ink);font:inherit;outline:none;text-align:center;-webkit-appearance:none}
.url:placeholder-shown{direction:${AR?'rtl':'ltr'}}
.h{font-size:13px;color:var(--red);text-align:center;margin:8px 0 0}.h:empty{display:none}
.fold{pointer-events:auto;position:relative;width:44px;height:44px;border-radius:50%;background:var(--bg);border:.5px solid var(--edge);box-shadow:0 4px 16px rgba(0,0,0,.18);display:grid;place-items:center}
.fold svg{width:26px;height:26px}.fold .bar{position:absolute;bottom:5px;left:13px;right:13px;height:3px;margin:0}
</style><div class="w" dir="${AR?'rtl':'ltr'}"><div class="card" role="dialog" aria-label="${L('التنزيلات','Downloads')}">
<div class="hd"><div class="t">${L('التنزيلات','Downloads')}</div><button class="clear">${L('مسح','Clear')}</button></div>
<div class="sc"><ul class="items"></ul><div class="g" hidden>${L('ملفات في هذه الصفحة','Files on This Page')}</div><ul class="links"></ul><div class="none" hidden>${L('لا توجد تنزيلات','No Downloads')}</div></div>
<div class="ad"><input class="url" dir="auto" inputmode="url" enterkeyhint="go" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${L('الصق رابط الملف','Paste a file link')}" aria-label="${L('رابط الملف','File link')}"><p class="h" role="status"></p></div></div>
<button class="fold" hidden aria-label="${L('التنزيلات','Downloads')}">${ICON.down}<span class="bar"><i></i></span></button></div>`;
D.body.appendChild(box);
const $=s=>R.querySelector(s),link=$('.url');
/* one size on the screen whatever Safari's zoom is (see moodle-pull.js 4.78.2) */
const V=window.visualViewport;
function fit(){let k=V.scale;if(!(k>.2&&k<5))k=1;
  Object.assign(box.style,{left:V.offsetLeft+'px',top:V.offsetTop+'px',width:V.width+'px',height:V.height+'px'});
  const w=$('.w');w.style.transform=Math.abs(k-1)<.02?'':`scale(${1/k})`;w.style.width=(V.width*k)+'px';w.style.left=(V.width-V.width*k)/2+'px';w.style.right='auto';
  $('.card').style.maxHeight=Math.min(560,V.height*k-24)+'px'}
if(V){V.addEventListener('resize',fit);V.addEventListener('scroll',fit);fit()}
const hint=t=>{$('.h').textContent=t||''};

/* states: wait (in the queue), run, pause, stop (needs the person), done */
let items=[],closed=false;
const ext=n=>(n.match(/\.([a-z0-9]{1,5})$/i)||['',''])[1].toUpperCase();
const file=n=>{const f=D.createElement('div');f.className='f';
  f.innerHTML='<svg viewBox="0 0 34 42"><path d="M6.5 1.5h15L30 10v28a2.5 2.5 0 0 1-2.5 2.5h-21A2.5 2.5 0 0 1 4 38V4a2.5 2.5 0 0 1 2.5-2.5zM21 1.7V8a2.5 2.5 0 0 0 2.5 2.5h6.3"/></svg><span></span>';
  f.lastChild.textContent=ext(n);return f};
function row(it){if(it.li)return it.li;
  const li=it.li=D.createElement('li');
  li.innerHTML='<div class="tx"><div class="n"><bdi></bdi></div><div class="bar"><i></i></div><div class="d"></div></div><button class="b"></button>';
  li.prepend(file(it.name));
  li.querySelector('.b').onclick=()=>{if(it.state==='done')save(it);else if(it.state==='run'||it.state==='wait')pause(it);else resume(it)};
  return li}
function paint(){if(closed)return;
  const ul=$('.items'),rows=items.map(row);
  if(rows.length!==ul.children.length||rows.some((r,i)=>r!==ul.children[i]))ul.replaceChildren(...rows);
  let sum=0,all=0;
  for(const it of items){const li=it.li,q=s=>li.querySelector(s),on=it.state==='run'||it.state==='wait',done=it.state==='done';
    const got=it.got+it.segs.reduce((a,g)=>a+(g.n||0),0),amount=it.total?`${size(got)} ${L('من','of')} ${size(it.total)}`:size(got);
    if(on&&it.total){sum+=got;all+=it.total}
    li.classList.toggle('bad',it.state==='stop');q('bdi').textContent=it.name;q('.f span').textContent=ext(it.name);
    q('.d').textContent=done?size(it.got)+' · '+(it.savedAt?L('تم الحفظ','Saved'):L('اضغط السهم للحفظ','Tap the arrow to save'))
      :it.state==='stop'?it.note
      :it.state==='pause'?`${amount} · ${L('متوقف مؤقتًا','Paused')}`
      :it.state==='wait'?[got?amount:'',L('في الانتظار','Waiting')].filter(Boolean).join(' · ')
      :it.cut?`${amount} · ${it.cut}`
      :!got&&!it.total?L('جارٍ الاتصال…','Connecting…')
      :amount+(it.speed>1024?` (${size(it.speed)}/${L('ث','s')})`:'')+(it.ranges?'':' · '+L('الموقع لا يدعم الإكمال','This site can’t resume'));
    q('.bar').hidden=done||!it.total;q('.bar i').style.width=(it.total?Math.min(100,got/it.total*100):0)+'%';
    const b=q('.b'),k=done?'down':on?'stop':'again';
    if(b.dataset.k!==k){b.dataset.k=k;b.innerHTML=ICON[k];b.classList.toggle('x',k==='stop');b.setAttribute('aria-label',done?L('حفظ','Save'):on?L('إيقاف','Stop'):L('متابعة','Resume'))}}
  /* a file already in the list above is not shown twice */
  let shown=0;for(const li of $('.links').children){li.hidden=items.some(o=>o.url===li.url);if(!li.hidden)shown++}
  $('.g').hidden=!shown;
  $('.clear').disabled=!items.some(o=>o.state!=='run'&&o.state!=='wait');
  $('.none').hidden=!!items.length||!!shown;
  $('.fold .bar').hidden=!all;$('.fold i').style.width=(all?sum/all*100:0)+'%'}
/* a press outside folds it. It stays on the page even when empty, so the next download still comes here and not to Safari */
function open(on){$('.card').hidden=!on;$('.fold').hidden=on}
$('.fold').onclick=()=>open(true);

/* ---------- one download ---------- */
const stopError=note=>Object.assign(new Error(note),{stop:true});
const FULL=L('لا مساحة كافية على الجهاز. احفظ أو احذف ملفًا ثم تابع','Not enough space on this device. Save or clear a file, then resume');
function nameOf(res,url){
  const cd=res&&res.headers.get('content-disposition')||'';let n='';
  const star=cd.match(/filename\*\s*=\s*UTF-8''([^;]+)/i),simple=cd.match(/filename\s*=\s*("([^"]*)"|[^;]+)/i);
  try{if(star)n=decodeURIComponent(star[1].trim())}catch(_){}
  if(!n&&simple)n=(simple[2]!==undefined?simple[2]:simple[1]).trim();
  if(!n){const last=new URL(url).pathname.split('/').filter(Boolean).pop()||'';try{n=decodeURIComponent(last)}catch(_){n=last}}
  n=clean(n)||'download';
  /* an address like get.php?id=5: the kind comes from the site's answer */
  const kind={'application/pdf':'pdf','application/zip':'zip','application/epub+zip':'epub','video/mp4':'mp4','audio/mpeg':'mp3','image/jpeg':'jpg','image/png':'png'}[(res&&res.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()];
  return kind&&(!/\.[a-z0-9]{1,5}$/i.test(n)||/\.(php|aspx?|jsp|cgi)$/i.test(n))?n.replace(/\.(php|aspx?|jsp|cgi)$/i,'')+'.'+kind:n}
const clean=n=>n.replace(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]+/g,' ').replace(/\s+/g,' ').trim().slice(0,120);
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
      throw Object.assign(busy?new Error('busy'):stopError([401,403,404,410].includes(res.status)?L('انتهى الرابط أو مُنع. الصق رابطًا جديدًا للملف نفسه ليكمل','The link expired or was refused. Paste a new link to the same file to continue'):L('ردّ الموقع برمز ','The site answered ')+res.status),{refuse:true})}
    if(/text\/html/i.test(res.headers.get('content-type')||'')&&!/\.html?$/i.test(new URL(it.url).pathname))throw Object.assign(stopError(it.got?L('انتهى الرابط أو مُنع. الصق رابطًا جديدًا للملف نفسه ليكمل','The link expired or was refused. Paste a new link to the same file to continue'):L('هذا الرابط يفتح صفحة وليس ملفًا','This link opens a page, not a file')),{refuse:true});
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
    it.cut='';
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
      if(!it.got&&!it.total&&await refused(it.url)){end(stopError(L('الموقع يمنع القراءة من هنا. افتح صفحة الملف واضغط الزر من المفضلة هناك','This site can’t be read from here. Open the file’s own page and use the bookmark there')));break}
      if(!it.ranges&&it.got){end(Object.assign(new Error('cut'),{restart:true}));break}
      tries=g.got>before?0:tries+1;
      if(it.naps.size+1>=live)it.cut=navigator.onLine?L('انقطع الاتصال، يعيد المحاولة','Connection lost, trying again'):L('لا إنترنت، يكمل عند عودته','Offline, continues when you’re back online');
      if(on())await nap(it,WAITS[Math.min(tries,WAITS.length-1)])}
    if(--live===0)over?no(over):ok()}
  const first=section(it);if(!first){ok();return}
  line(first);if(it.got)more()})}
async function run(it){Object.assign(it,{state:'run',speed:0,cut:'',ctls:new Set(),naps:new Set()});paint();
  const now=()=>it.got+it.segs.reduce((a,g)=>a+(g.n||0),0);
  let b0=now(),t0=Date.now();
  const tick=setInterval(()=>{const b=now(),t=Date.now(),v=Math.max(0,b-b0)/(t-t0)*1000;it.speed=it.speed?it.speed*.6+v*.4:v;b0=b;t0=t;if(it.state==='run')paint()},700);
  let again=0;
  while(it.state==='run'&&!closed){
    try{await share(it);if(it.state==='run'&&!closed&&it.total===it.got&&!it.segs.some(g=>left(g)>0)){it.state='done';it.note=''}}
    catch(e){
      if(it.state!=='run'||closed)break;
      if(e.same){clearInterval(tick);items=items.filter(o=>o!==it);it.gone=true;await drop(it);e.same.state='wait';e.same.note='';paint();return}
      if(e.restart){await wipe(it).catch(()=>{});if(again)await nap(it,WAITS[Math.min(again,WAITS.length-1)]);again++;continue}
      it.state='stop';it.note=e.message||String(e)}}
  clearInterval(tick);it.speed=0;if(!it.gone){paint();await keep(it).catch(()=>{})}}

/* one file at a time, in the order they were added. The lock keeps two open tabs of one site from writing the same file */
let working=false,screenLock=null;
const awake=async()=>{try{if(working&&!D.hidden&&navigator.wakeLock)screenLock=await navigator.wakeLock.request('screen')}catch(_){}};
async function work(){if(working||closed)return;
  const go=async lock=>{if(lock===null){hint(L('التنزيل يعمل في صفحة أخرى مفتوحة من هذا الموقع','Downloads are running in another open page of this site'));return}
    let it;awake();while(!closed&&(it=items.find(o=>o.state==='wait')))await run(it)};
  working=true;
  try{if(navigator.locks)await navigator.locks.request('studio-downloads',{ifAvailable:true},go);else await go()}
  finally{working=false;if(screenLock){screenLock.release().catch(()=>{});screenLock=null}}}
const halt=cutAll;
function pause(it){it.state='pause';it.note='';halt(it);paint();keep(it).catch(()=>{})}
function resume(it){hint('');it.state='wait';it.note='';paint();work()}
/* «Clear», as in Safari: the finished and the stopped files. A file that was not saved, or not completed, is asked about first */
let sure=0;
$('.clear').onclick=()=>{const old=items.filter(o=>o.state!=='run'&&o.state!=='wait'),lost=old.filter(o=>!o.savedAt).length;
  if(lost&&Date.now()-sure>6000){sure=Date.now();hint(L('فيها ملفات لم تُحفظ. اضغط «مسح» مرة أخرى لحذفها','Some files are not saved. Tap Clear again to delete them'));return}
  sure=0;hint('');old.forEach(remove)};
async function remove(it){it.gone=true;it.state='pause';halt(it);items=items.filter(o=>o!==it);paint();await drop(it).catch(()=>{})}
async function add(url,name){hint('');
  const had=items.find(o=>o.url===url);
  if(had){if(had.state!=='done'&&had.state!=='run')resume(had);return}
  const it={id:Date.now()+'-'+Math.random().toString(36).slice(2,8),url,name:name||nameOf(null,url),got:0,total:0,segs:fresh(),etag:'',mod:'',ranges:false,state:'wait',note:''};
  items.push(it);paint();
  try{await keep(it)}catch(_){it.state='stop';it.note=FULL;paint();return}
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
  work()}
async function save(it){
  const blobs=await parts(it).catch(()=>null);
  if(!blobs){await wipe(it);it.state='stop';it.note=L('ضاعت أجزاء من الملف على الجهاز. اضغط متابعة لتنزيله من جديد','Parts of the file were lost. Tap resume to download it again');paint();await keep(it);return}
  const f=new Blob(blobs,{type:'application/octet-stream'});
  const a=D.createElement('a'),u=URL.createObjectURL(f);a.href=u;a.download=it.name;hint('');D.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(u),6e5);
  it.savedAt=Date.now();paint();await keep(it)}

/* ---------- the person's actions ---------- */
const bad=L('الصق رابطًا كاملًا يبدأ بـ https','Paste a full link that starts with https');
function start(){const text=link.value.trim();let u;if(!text)return;
  try{u=new URL(text)}catch(_){hint(bad);return}
  if(!/^https?:$/.test(u.protocol)){hint(bad);return}
  if(u.protocol==='http:'&&location.protocol==='https:'){hint(L('Safari يمنع روابط http داخل صفحة https','Safari blocks http links inside an https page'));return}
  link.value='';link.blur();u.hash='';add(u.href)}
link.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();start()}};
/* a pasted link starts by itself: no keyboard needed on the iPad */
link.onpaste=()=>setTimeout(()=>{if(/^https?:\/\/\S+$/.test(link.value.trim()))start()});
const FILE=/\.(pdf|epub|zip|rar|7z|tar|gz|docx?|pptx?|xlsx?|csv|txt|mp3|m4a|wav|mp4|m4v|mov|webm|mkv|avi|jpe?g|png|tiff?|psd|ai|svg|dwg|dxf|rvt|skp|ifc|blend|obj|stl|iso|dmg|apk|ipa)$/i;
function links(){const seen=new Set(),out=[];
  for(const a of D.querySelectorAll('a[href]')){let u;try{u=new URL(a.href)}catch(_){continue}
    if(!/^https?:$/.test(u.protocol)||!(FILE.test(u.pathname)||a.hasAttribute('download')))continue;
    u.hash='';if(seen.has(u.href))continue;seen.add(u.href);out.push(u.href);if(out.length===100)break}
  $('.links').replaceChildren(...out.map(h=>{const li=D.createElement('li'),n=nameOf(null,h);
    li.url=h;
    li.innerHTML='<div class="tx"><div class="n"><bdi></bdi></div></div><button class="b">'+ICON.down+'</button>';li.prepend(file(n));
    li.querySelector('bdi').textContent=n;const b=li.querySelector('.b');b.setAttribute('aria-label',L('تنزيل','Download'));
    b.onclick=()=>{add(h);$('.sc').scrollTop=0};return li}))}
/* while the window is open or folded, a press on the page's own download link comes here instead of Safari's download window
   (user 2026-12-27: «when I press download on the site, it should enter here by itself»). A link whose address does not say it is a file
   is asked first (HEAD); a page, or a file this page may not read, opens as usual. A download started by the site's own script,
   without a link, can't be caught. */
const alone=e=>e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey;
async function isFile(u,sure){const c=new AbortController(),t=setTimeout(()=>c.abort(),5000);
  try{const r=await fetch(u.href,{method:'HEAD',credentials:'same-origin',cache:'no-store',signal:c.signal}),type=r.headers.get('content-type')||'';
    if(!r.ok)return sure&&u.origin===location.origin;
    return /attachment/i.test(r.headers.get('content-disposition')||'')||(type?!/^(text\/html|application\/xhtml)/i.test(type):sure)}
  catch(_){return sure&&u.origin===location.origin}finally{clearTimeout(t)}}
async function press(e){
  const a=e.target instanceof Element&&e.target.closest('a[href]');if(!a||!alone(e)||e.defaultPrevented)return;
  let u;try{u=new URL(a.href)}catch(_){return}
  if(!/^https?:$/.test(u.protocol)||u.protocol==='http:'&&location.protocol==='https:')return;
  const sure=FILE.test(u.pathname)||a.hasAttribute('download');
  if(u.href.split('#')[0]===location.href.split('#')[0]||!sure&&u.origin!==location.origin)return;
  e.preventDefault();if(sure)e.stopImmediatePropagation();
  const hash=u.hash;u.hash='';
  if(await isFile(u,sure)){if(closed)return;open(true);add(u.href);return}
  location.href=u.href+hash}
/* a file goes to one place only, here or Safari, never both (user 2026-12-27). So a link that is surely a file is taken first, before the
   page's own handlers; any other link is looked at after them and left alone if the page handled it */
const sureLink=e=>{const a=e.target instanceof Element&&e.target.closest('a[href]');if(!a)return false;
  try{return a.hasAttribute('download')||FILE.test(new URL(a.href).pathname)}catch(_){return false}};
const mine=e=>!e.isTrusted||e.composedPath().includes(box);
const first=e=>{if(!mine(e)&&sureLink(e))press(e)};
const onPress=e=>{if(mine(e)||sureLink(e))return;if(e.target instanceof Element&&e.target.closest('a[href]'))press(e);else open(false)};
addEventListener('click',first,true);
addEventListener('click',onPress);
const back=()=>{if(D.hidden)return;awake();items.forEach(wake);work()};
D.addEventListener('visibilitychange',back);
function close(){closed=true;items.forEach(halt);D.removeEventListener('visibilitychange',back);removeEventListener('click',onPress);removeEventListener('click',first,true);
  if(V){V.removeEventListener('resize',fit);V.removeEventListener('scroll',fit)}
  box.remove();delete window.__studioDownloads}
window.__studioDownloads={close,VER};

(async()=>{links();paint();
  try{const all=await req((await db()).transaction('items').objectStore('items').getAll());
    for(const it of all){it.named=it.got>0;
      if(it.savedAt&&Date.now()-it.savedAt>KEEP_SAVED){await drop(it);continue}
      /* a download the page was closed on goes on by itself; a paused one stays paused */
      if(it.state==='run'){it.state='wait';it.note=''}
      items.push(it)}
    items.sort((a,b)=>parseInt(a.id)-parseInt(b.id));paint();work();
  }catch(_){hint(L('Safari لا يسمح بالحفظ هنا. جرّب خارج التصفح الخاص','Safari doesn’t allow saving here. Try outside Private Browsing'))}})();
})();
