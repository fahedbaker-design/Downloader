/* Moodle tools · «التنزيلات». A small download manager for any page, loaded by moodle-pull.js (the one Safari bookmark) on every page that is not a
   Moodle exercise, or by index.html on our own site.
   Every part that arrives is kept on the device (IndexedDB of the site it runs on), so a cut connection, a closed page or a
   restarted iPad continues from the last byte instead of starting again. A big file comes in three sections at once. The site must answer byte ranges (HTTP 206) for that.
   It asks only for links the person picks, with their own open session. It does not read video players or get round protection. */
(function(){
'use strict';
if(window.__studioDownloads){window.__studioDownloads.close();}
const VER='downloads-1.7.1';
const D=document;
/* the words follow the device's language, as Safari's own do */
const AR=/^ar/i.test(navigator.language||''),L=(ar,en)=>AR?ar:en;
const PART=4*1048576;      /* bytes gathered before a part is written to the device */
const LINES=3;             /* connections for one file, each on its own section */
const SPLIT=8*1048576;     /* a section is halved for a free connection only when this much of it is left */
const STALL=30000;         /* no byte for this long = the connection is dead, ask again */
const WAITS=[1,2,5,10,30]; /* seconds between tries */
const KEEP_SAVED=864e5;    /* a saved file's parts are removed one day later, in case the save itself failed */
const size=n=>'\u2066'+(n<1024?n+' B':n<1048576?(n/1024).toFixed(0)+' KB':n<1073741824?(n/1048576).toFixed(2)+' MB':(n/1073741824).toFixed(2)+' GB')+'\u2069';

/* the counter of a file on its way moves every 10 KB (user 2026-12-27): two decimals of a MB, also above 1 GB */
const STEP=10240,count=n=>n<1048576?size(n):'\u2066'+(n/1048576).toFixed(2)+' MB\u2069';

/* ---------- the parts on the device ---------- */
const req=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
/* Safari's storage fails in ways that have nothing to do with space (user 2026-12-27: «8 GB free and it says there is no space», «Resume doesn't
   resume»): it drops the connection while the page is in the background, sometimes without an answer, and Private Browsing refuses Blobs.
   So every read and write opens a new connection and tries again when it fails, and a part is stored as plain bytes where a Blob is refused. */
const TRIES=3,ANSWER=12000;
let dbP=null;
const db=()=>{if(dbP)return dbP;
  const p=dbP=(()=>{const r=indexedDB.open('studio-downloads',1);
    r.onupgradeneeded=()=>{r.result.createObjectStore('items',{keyPath:'id'});r.result.createObjectStore('parts',{keyPath:['id','at']})};
    return req(r)})();
  p.then(d=>{d.onclose=()=>{if(dbP===p)dbP=null}},()=>{if(dbP===p)dbP=null});return p};
const forget=()=>{const p=dbP;dbP=null;if(p)p.then(d=>d.close()).catch(()=>{})};
const inTime=p=>{let t;return Promise.race([p,new Promise((_,no)=>{t=setTimeout(()=>no(new DOMException('no answer','TimeoutError')),ANSWER)})]).finally(()=>clearTimeout(t))};
const isFull=e=>!!e&&e.name==='QuotaExceededError';
let bytes=false,noBlobs=false;   /* parts as plain bytes; and whether that is because Safari refused a Blob */
async function steady(job){for(let n=1;;n++){
  try{return await inTime(job())}catch(e){
    if(!bytes&&/blob|clone/i.test(e.name+' '+e.message)){bytes=noBlobs=true}else if(n>1)bytes=true;
    if(isFull(e)||n===TRIES)throw e;
    forget();await new Promise(ok=>setTimeout(ok,300*n))}}}
const range=id=>IDBKeyRange.bound([id,0],[id,Infinity]);
/* one write at a time. Resolves when the transaction is on the device, not only when the request is accepted; `then` changes the counts in memory,
   only after that and before the next write */
let last=Promise.resolve();
function write(fn,then){
  const p=last.then(()=>steady(async()=>{const f=await fn(),t=(await db()).transaction(['items','parts'],'readwrite');
    await new Promise((ok,no)=>{t.oncomplete=()=>ok();t.onerror=e=>no(e.target.error||t.error||new Error('write'));t.onabort=()=>no(t.error||new Error('write'));
      try{f(t.objectStore('items'),t.objectStore('parts'))}catch(e){no(e);try{t.abort()}catch(_){}}})})).then(()=>{if(then)then()});
  last=p.catch(()=>{});return p}
const read=(store,fn)=>steady(async()=>req(fn((await db()).transaction(store).objectStore(store))));
const plain=it=>({id:it.id,url:it.url,name:it.name,got:it.got,total:it.total,segs:it.segs.map(({from,to,got})=>({from,to,got})),etag:it.etag,mod:it.mod,ranges:it.ranges,state:it.state,note:it.note,savedAt:it.savedAt||0});
const keep=it=>write(()=>i=>i.put(plain(it)));
/* the part and the new count go in one transaction, so the count never says more than what is there.
   segs: the sections of the file, each {from, to (0 = not known yet), got}; in memory also n (arrived, not written yet) and busy */
const addPart=(it,g,blob)=>{const len=blob.size;
  return write(async()=>{const part={id:it.id,at:g.from+g.got};if(bytes)part.bytes=await blob.arrayBuffer();else part.blob=blob;
    return(i,p)=>{const now=plain(it);now.got+=len;now.segs[it.segs.indexOf(g)].got+=len;p.put(part);i.put(now)}},
  ()=>{g.got+=len;g.n-=len;it.got+=len})};
const fresh=()=>[{from:0,to:0,got:0}];
const wipe=it=>write(()=>(i,p)=>{p.delete(range(it.id));i.put({...plain(it),got:0,segs:fresh()})},()=>{it.got=0;it.segs=fresh()});
const drop=it=>write(()=>(i,p)=>{p.delete(range(it.id));i.delete(it.id)});
/* the kept parts in the file's order, read one by one; null if one is missing */
async function parts(it){const out=[];let at=0;
  for(const key of await read('parts',s=>s.getAllKeys(range(it.id)))){
    if(key[1]!==at)return null;
    const p=await read('parts',s=>s.get(key));if(!p)return null;
    const b=p.blob||new Blob([p.bytes]);out.push(b);at+=b.size}
  return at===it.got?out:null}

/* ---------- the window ----------
   User 2026-12-27: «these are not Apple's design rules: Apple doesn't colour file icons, and its buttons and fields are capsules». So, after
   Apple's guidelines (Buttons; Adopting Liquid Glass; WWDC25 «Get to know the new design system»):
   - every button and field is a capsule or a circle (radius = half the height), with a hit area of 44 px or more;
   - corners are concentric: card 40 = margin 16 + list 24, and 24 is also half of the 48 px button and field;
   - one accent, blue. One filled button at most, the big one; the buttons in the rows are quiet capsules; file icons have no colour;
   - tall rows, lines inset on both sides, section headers in normal case. Solid, no glass (user 2026-12-16).
   The same shell as moodle-pull.js. System font, light and dark. In a shadow root, so the page's styles never mix in ---------- */
const box=D.createElement('div');
box.style.cssText='position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none';
const R=box.attachShadow({mode:'open'});
/* the round button: the ring is the progress; inside, a square stops and an arrow goes on */
const RING='<svg viewBox="0 0 32 32"><circle class="tr" cx="16" cy="16" r="13.5"/><circle class="pr" cx="16" cy="16" r="13.5" pathLength="100"/>';
const ICON={stop:RING+'<rect class="sq" x="11.5" y="11.5" width="9" height="9" rx="2"/></svg>',
  again:RING+'<path class="ar" d="M16 10.5v10.6M11.6 17l4.4 4.3 4.4-4.3"/></svg>'};
const TICK='<svg viewBox="0 0 14 14"><path d="m3 7.5 2.6 2.6L11 4.5"/></svg>';
R.innerHTML=`<style>
:host{--bg:#fff;--edge:rgba(0,0,0,.08);--ink:#000;--ink2:rgba(60,60,67,.6);--sep:rgba(60,60,67,.18);--fill:#f2f2f7;--track:rgba(120,120,128,.24);--cap:#fff;--blue:#007aff;--red:#ff3b30}
@media (prefers-color-scheme:dark){:host{--bg:#1c1c1e;--edge:rgba(255,255,255,.1);--ink:#fff;--ink2:rgba(235,235,245,.6);--sep:rgba(84,84,88,.6);--fill:#2c2c2e;--track:rgba(120,120,128,.36);--cap:#1c1c1e;--blue:#0a84ff;--red:#ff453a}}
*{box-sizing:border-box}[hidden]{display:none!important}
.w{position:absolute;left:0;right:0;bottom:0;padding:0 16px max(20px,env(safe-area-inset-bottom));transform-origin:50% 100%;display:flex;justify-content:center;
  color:var(--ink);font:17px/1.3 -apple-system,BlinkMacSystemFont,system-ui,"SF Pro Text","Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;text-align:start}
.card{pointer-events:auto;width:min(480px,100%);display:flex;flex-direction:column;border-radius:40px;overflow:hidden;background:var(--bg);border:.5px solid var(--edge);box-shadow:0 10px 36px rgba(0,0,0,.2);transform-origin:50% 100%;animation:in .34s cubic-bezier(.2,.9,.3,1)}
@keyframes in{from{opacity:0;transform:translateY(24px) scale(.94)}}
button{flex:none;border:0;padding:0;background:none;color:var(--blue);font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
button:active{opacity:.6}
svg{display:block;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.hd{flex:none;display:flex;align-items:center;gap:8px;padding:16px 16px 12px;position:relative;cursor:grab}
.hd::after{content:"";flex:none;order:-1;width:44px}
.hd::before{content:"";position:absolute;top:6px;left:50%;width:36px;height:5px;margin-left:-18px;border-radius:3px;background:var(--track)}
.hd .tx{flex:1;min-width:0;text-align:center}.t{font-weight:600}
.c{font-size:15px;color:var(--ink2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.x{width:44px;height:44px;border-radius:50%;background:var(--fill);color:var(--ink);display:grid;place-items:center}.x svg{width:16px;height:16px;stroke-width:1.7}
.sc{overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:0 16px}
.g{padding:8px 16px;font-size:15px;font-weight:600;color:var(--ink2)}
.clear{display:block;height:44px;padding:0 20px;margin:4px auto -12px;border-radius:22px}
ul{list-style:none;margin:0 0 12px;padding:0;border-radius:24px;background:var(--fill)}ul:empty{display:none}
li{display:flex;align-items:center;gap:12px;min-height:68px;padding:12px 16px;position:relative}
li+li::before{content:"";position:absolute;top:0;inset-inline:68px 16px;border-top:.5px solid var(--sep)}
li[hidden]+li:not(li:not([hidden])~li)::before{display:none}
.f{flex:none;width:36px;height:44px;margin:0 2px;color:#8e8e93;filter:drop-shadow(0 .5px 1.2px rgba(0,0,0,.28))}
.f svg{width:36px;height:44px;stroke-width:1.7}.f text{stroke:none;font:700 8px -apple-system,BlinkMacSystemFont,system-ui,sans-serif;text-anchor:middle;direction:ltr}
li .tx{flex:1;min-width:0}
.n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.d{font-size:15px;color:var(--ink2);font-variant-numeric:tabular-nums}.d:empty{display:none}li.bad .d{color:var(--red)}
.b{min-width:44px;height:44px;margin:-6px 0;border-radius:22px;display:grid;place-items:center}
.b svg{width:32px;height:32px}.b .tr{stroke:var(--track);stroke-width:3}.b .pr{stroke-width:3;stroke-dasharray:0 100;transform:rotate(-90deg);transform-origin:50% 50%;transition:stroke-dasharray .3s}
.b .sq{fill:currentColor;stroke:none}.b .ar{stroke-width:2.2}
.b.sp svg{animation:sp 1s linear infinite}.b.sp .pr{stroke-dasharray:24 100}@keyframes sp{to{transform:rotate(360deg)}}
.b span{height:32px;min-width:68px;padding:0 16px;border-radius:16px;display:grid;place-items:center;font-size:15px;font-weight:600;background:var(--cap);color:var(--blue)}
.b.ok{color:var(--ink2)}.b.ok svg{width:22px;height:22px;stroke-width:1.5}
.ft{flex:none;padding:4px 16px 16px}
.url{width:100%;height:48px;border:0;border-radius:24px;padding:0 20px;background:var(--fill);color:var(--ink);font:inherit;outline:none;-webkit-appearance:none}
.url:focus{box-shadow:0 0 0 2px var(--blue)}
.url:placeholder-shown{direction:${AR?'rtl':'ltr'}}.url::placeholder{color:var(--ink2);opacity:1}
.go{width:100%;height:48px;border-radius:24px;background:var(--blue);color:#fff;font-weight:600;margin-top:12px}
.h{font-size:13px;color:var(--red);text-align:center;margin:10px 0 0}.h:empty{display:none}
.fold{pointer-events:auto;display:flex;align-items:center;gap:12px;height:48px;max-width:min(320px,100%);padding-inline:8px 20px;border-radius:24px;background:var(--bg);color:var(--ink);border:.5px solid var(--edge);box-shadow:0 8px 28px rgba(0,0,0,.24);animation:in .34s cubic-bezier(.2,.9,.3,1)}
.fold svg{flex:none;width:32px;height:32px;color:var(--blue)}.fold .tr{stroke:var(--track);stroke-width:3}.fold .pr{stroke-width:3;stroke-dasharray:0 100;transform:rotate(-90deg);transform-origin:50% 50%;transition:stroke-dasharray .3s}
.fold bdi{min-width:0;font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.fold b{font-size:15px;font-weight:600;color:var(--ink2);font-variant-numeric:tabular-nums}.fold b:empty{display:none}
@media (prefers-reduced-motion:reduce){.card,.fold{animation:none}}
</style><div class="w" dir="${AR?'rtl':'ltr'}"><div class="card" role="dialog" aria-label="${L('التنزيلات','Downloads')}">
<div class="hd"><div class="tx"><div class="t">${L('التنزيلات','Downloads')}</div><div class="c"></div></div><button class="x" aria-label="${L('طي','Minimize')}"><svg viewBox="0 0 12 12"><path d="m1.5 4 4.5 4.5L10.5 4"/></svg></button></div>
<div class="sc"><ul class="items"></ul><div class="g lk" hidden>${L('ملفات في هذه الصفحة','Files on This Page')}</div><ul class="links"></ul></div>
<div class="ft"><input class="url" dir="auto" inputmode="url" enterkeyhint="go" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${L('الصق رابط الملف','Paste a file link')}" aria-label="${L('رابط الملف','File link')}"><button class="go" hidden></button><p class="h" role="status"></p><div hidden><button class="clear">${L('مسح القائمة','Clear List')}</button></div></div></div>
<button class="fold" hidden>${ICON.again}<bdi></bdi><b></b></button></div>`;
D.body.appendChild(box);
const $=s=>R.querySelector(s),link=$('.url');
/* one size on the screen whatever Safari's zoom is (see moodle-pull.js 4.78.2) */
const V=window.visualViewport;
function fit(){let k=V.scale;if(!(k>.2&&k<5))k=1;
  Object.assign(box.style,{left:V.offsetLeft+'px',top:V.offsetTop+'px',width:V.width+'px',height:V.height+'px'});
  const w=$('.w');w.style.transform=Math.abs(k-1)<.02?'':`scale(${1/k})`;w.style.width=(V.width*k)+'px';w.style.left=(V.width-V.width*k)/2+'px';w.style.right='auto';
  $('.card').style.maxHeight=Math.min(620,V.height*k*.72)+'px'}
if(V){V.addEventListener('resize',fit);V.addEventListener('scroll',fit);fit()}
/* the window moves when it is dragged by `grip` (user 2026-12-27: «I want to move it and see what is under it»).
   The grip, with its buttons, always stays on the screen; a drag is not a press */
function movable(el,grip){let x=0,y=0,from=null,moved=false;grip.style.touchAction='none';grip.style.webkitUserSelect=grip.style.userSelect='none';
  const zoom=()=>{const k=window.visualViewport?visualViewport.scale:1;return k>.2&&k<5?k:1};
  const put=(nx,ny)=>{const k=zoom(),b=box.getBoundingClientRect();el.style.translate=nx+'px '+ny+'px';
    const g=grip.getBoundingClientRect();let dx=0,dy=0;
    if(g.left<b.left)dx=b.left-g.left;else if(g.right>b.right)dx=b.right-g.right;
    if(g.top<b.top)dy=b.top-g.top;else if(g.bottom>b.bottom)dy=b.bottom-g.bottom;
    x=nx+dx*k;y=ny+dy*k;el.style.translate=x+'px '+y+'px'};
  grip.addEventListener('pointerdown',e=>{moved=false;if(e.button||(grip!==el&&e.target.closest('button')))return;from={id:e.pointerId,px:e.clientX,py:e.clientY,x,y};grip.setPointerCapture(e.pointerId)});
  grip.addEventListener('pointermove',e=>{if(!from||e.pointerId!==from.id)return;const k=zoom(),dx=(e.clientX-from.px)*k,dy=(e.clientY-from.py)*k;
    if(!moved&&Math.hypot(dx,dy)<6)return;moved=true;put(from.x+dx,from.y+dy)});
  for(const t of ['pointerup','pointercancel'])grip.addEventListener(t,()=>{from=null});
  grip.addEventListener('click',e=>{if(moved){moved=false;e.stopImmediatePropagation();e.preventDefault()}},true);
  return()=>{if((x||y)&&el.offsetParent!==null)put(x,y)}}
const settle=[movable($('.card'),$('.hd')),movable($('.fold'),$('.fold'))],resettle=()=>settle.forEach(f=>f());
if(V)V.addEventListener('resize',resettle);
const hint=t=>{$('.h').textContent=t||''};

/* states: wait (in the queue), run, pause, stop (needs the person), done */
let items=[],closed=false;
const ext=n=>(n.match(/\.([a-z0-9]{1,5})$/i)||['',''])[1].toUpperCase();
/* a file icon like the ones in Apple's Files: a white page with a folded corner, the sign of its kind and the extension, all in one grey
   (user 2026-12-27: «proper file icons, not coloured squares», then «Apple doesn't colour file icons this way»). White in dark mode too, as in Files */
const KINDS=[
  [/^PDF$/,'<path d="M10 14h9M10 18.5h16M10 23h16M10 27.5h11"/>'],
  [/^(ZIP|RAR|7Z|TAR|GZ)$/,'<path stroke-width="2.4" stroke-linecap="butt" d="M16.5 2v18" stroke-dasharray="2 2"/><path stroke-width="2.4" stroke-linecap="butt" d="M19 4v16" stroke-dasharray="2 2"/><rect x="14.7" y="20.5" width="6.4" height="8" rx="1.6"/><path d="M17.9 24.6v1.4"/>'],
  [/^(MP4|M4V|MOV|WEBM|MKV|AVI)$/,'<rect x="8.5" y="14" width="19" height="14" rx="2.4"/><path fill="currentColor" d="m16 17.9 5.4 3.1-5.4 3.1z"/>'],
  [/^(MP3|M4A|WAV)$/,'<path d="M14.6 26V15.4l9-1.9v10.6"/><circle cx="12.4" cy="26" r="2.2" fill="currentColor"/><circle cx="21.4" cy="24.1" r="2.2" fill="currentColor"/>'],
  [/^(JPE?G|PNG|TIFF?|SVG|PSD|AI)$/,'<rect x="8.5" y="13.5" width="19" height="15" rx="2.4"/><circle cx="13.3" cy="18" r="1.5" fill="currentColor"/><path d="m9 26.4 5-4.4 3.4 2.9 4.3-4.6 5.4 5.4"/>'],
  [/^(XLSX?|CSV)$/,'<rect x="8.5" y="13.5" width="19" height="15" rx="1.8"/><path d="M8.5 18.5h19M8.5 23.5h19M15 13.5v15"/>'],
  [/^PPTX?$/,'<rect x="8.5" y="13.5" width="19" height="12" rx="1.8"/><path d="M18 25.5v3.5M14 29h8M13 21.8v-2.3M18 21.8v-4.8M23 21.8v-3.4"/>'],
  [/^EPUB$/,'<path d="M18 15.4c-2.4-1.9-5.6-2.2-9-1.6v13c3.4-.6 6.6-.3 9 1.6 2.4-1.9 5.6-2.2 9-1.6v-13c-3.4-.6-6.6-.3-9 1.6zv13"/>'],
  [/^(DWG|DXF|RVT|SKP|IFC|BLEND|OBJ|STL)$/,'<path d="m18 12.8 7.6 4.3v8.4L18 29.8l-7.6-4.3v-8.4zM10.6 17.2 18 21.4l7.4-4.2M18 21.4v8.2"/>'],
  [/^(ISO|DMG|APK|IPA)$/,'<circle cx="18" cy="21" r="7.6"/><circle cx="18" cy="21" r="2"/>'],
  [/^(DOCX?|TXT)$/,'<path d="M10 14h11M10 18.5h16M10 23h16M10 27.5h8"/>']];
const icon=(f,n)=>{const e=ext(n);if(f.dataset.e===e)return;f.dataset.e=e;
  const sign=(KINDS.find(k=>k[0].test(e))||[0,''])[1];
  f.innerHTML='<svg viewBox="0 0 36 44" aria-hidden="true"><path fill="#fff" stroke="rgba(0,0,0,.16)" stroke-width=".7" d="M5.5 1H24l10 10v28.5a3.5 3.5 0 0 1-3.5 3.5h-25A3.5 3.5 0 0 1 2 39.5v-35A3.5 3.5 0 0 1 5.5 1z"/>'+
    '<path fill="#e9e9ee" stroke="rgba(0,0,0,.16)" stroke-width=".7" d="M24 1v7a3 3 0 0 0 3 3h7z"/>'+sign+'<text x="18" y="'+(sign?38.5:27)+'" fill="#6c6c70"></text></svg>';
  f.querySelector('text').textContent=e.slice(0,5)};
const file=n=>{const f=D.createElement('div');f.className='f';icon(f,n);return f};
function row(it){if(it.li)return it.li;
  const li=it.li=D.createElement('li');
  li.innerHTML='<div class="tx"><div class="n"><bdi></bdi></div><div class="d"></div></div><button class="b"></button>';
  li.prepend(file(it.name));
  li.querySelector('.b').onclick=()=>{if(it.state==='done')save(it);else if(it.state==='run'||it.state==='wait')pause(it);else resume(it)};
  return li}
const arrived=it=>it.got+it.segs.reduce((a,g)=>a+(g.n||0),0);
function paint(){if(closed)return;
  const ul=$('.items'),rows=items.map(row);
  if(rows.length!==ul.children.length||rows.some((r,i)=>r!==ul.children[i]))ul.replaceChildren(...rows);
  let sum=0,all=0,lead=null,speed=0;
  for(const it of items){const li=it.li,q=s=>li.querySelector(s),on=it.state==='run'||it.state==='wait',done=it.state==='done';
    const got=arrived(it),seen=it.state==='run'&&!it.cut&&it.shown<got?it.shown:got,amount=it.total?`${count(seen)} ${L('من','of')} ${size(it.total)}`:count(seen);
    if(on&&it.total){sum+=got;all+=it.total}
    li.classList.toggle('bad',it.state==='stop');q('bdi').textContent=it.name;icon(q('.f'),it.name);
    q('.d').textContent=done?size(it.got)+' · '+(it.savedAt?L('تم الحفظ','Saved'):L('جاهز','Ready'))
      :it.state==='stop'?it.note
      :it.state==='pause'?`${amount} · ${L('متوقف مؤقتًا','Paused')}`
      :it.state==='wait'?[got?amount:'',L('في الانتظار','Waiting')].filter(Boolean).join(' · ')
      :it.cut?`${amount} · ${it.cut}`
      :!got&&!it.total?L('جارٍ الاتصال…','Connecting…')
      :amount+(it.ranges?'':' · '+L('الموقع لا يدعم الإكمال','This site can’t resume'));
    const b=q('.b'),k=done?(it.savedAt?'saved':'down'):on?'stop':'again',pct=it.total?Math.min(100,got/it.total*100):0;
    if(b.dataset.k!==k){b.dataset.k=k;b.className='b'+(k==='saved'?' ok':'');
      b.innerHTML=k==='down'?`<span>${L('حفظ','Save')}</span>`:k==='saved'?TICK:ICON[k];b.setAttribute('aria-label',done?L('حفظ','Save'):on?L('إيقاف','Stop'):L('متابعة','Resume'))}
    if(!done){b.classList.toggle('sp',it.state==='run'&&!got);if(got||!on)q('.pr').style.strokeDasharray=pct+' 100';else q('.pr').style.strokeDasharray=''}
    if(!done)q('.pr').style.opacity=pct||b.classList.contains('sp')?1:0;
    if(it.state==='run'){lead=it;speed=it.cut?0:it.speed}}
  /* a file already in the list above is not shown twice */
  let shown=0;for(const li of $('.links').children){li.hidden=items.some(o=>o.url===li.url);if(!li.hidden)shown++}
  $('.lk').hidden=!shown;
  $('.clear').parentNode.hidden=!items.some(o=>o.state!=='run'&&o.state!=='wait');
  const queue=items.filter(o=>o.state==='run'||o.state==='wait').length,ready=items.filter(o=>o.state==='done'&&!o.savedAt).length;
  $('.c').textContent=queue?`${L('قيد التنزيل','Downloading')} ${queue}${speed>1024?` · ${size(speed)}/${L('ث','s')}`:''}`:ready?`${L('جاهز للحفظ','Ready to save')} ${ready}`:location.host;
  /* the big button: the link in the field, or all the page's files */
  const typed=!!link.value.trim();$('.go').hidden=!typed&&shown<2;$('.go').textContent=typed?L('تنزيل','Download'):L(`تنزيل الكل (${shown})`,`Download All (${shown})`);
  const f=$('.fold');
  f.querySelector('.pr').style.strokeDasharray=(all?sum/all*100:!queue&&ready?100:0)+' 100';
  f.querySelector('.pr').style.opacity=all&&sum||!queue&&ready?1:0;
  f.querySelector('bdi').textContent=lead?lead.name:L('التنزيلات','Downloads');
  f.querySelector('b').textContent=all?Math.floor(sum/all*100)+'%':ready?String(ready):''}
/* Safari hands the data over in large batches, so the counter jumped by 0.1 MB and more (user 2026-12-28: «I want to see every 1% of a MB»).
   `shown` runs after what arrived at the download's own speed, frame by frame, and never passes it */
let due=0,at=0;
const beat=()=>{if(!due){at=performance.now();due=requestAnimationFrame(step)}};
function step(now){due=0;const it=items.find(o=>o.state==='run');if(closed||!it)return;
  const got=arrived(it),dt=Math.min(100,Math.max(0,now-at))/1000;at=now;
  if(!(it.shown<=got))it.shown=got;
  const before=Math.floor(it.shown/STEP);
  it.shown=Math.min(got,it.shown+Math.max(it.speed||0,(got-it.shown)/.8,STEP)*dt);
  if(Math.floor(it.shown/STEP)!==before||it.shown===got)paint();
  if(it.shown<got)due=requestAnimationFrame(step)}
/* a press outside folds it. It stays on the page even when empty, so the next download still comes here and not to Safari */
function open(on){$('.card').hidden=!on;$('.fold').hidden=on;resettle()}
$('.fold').onclick=()=>open(true);
$('.x').onclick=()=>open(false);
$('.go').onclick=()=>{if(link.value.trim())start();else[...$('.links').children].filter(li=>!li.hidden).forEach(li=>add(li.url))};

/* ---------- one download ---------- */
const stopError=note=>Object.assign(new Error(note),{stop:true});
/* the space is blamed only when Safari itself says so; any other failure shows its name */
const unkept=e=>isFull(e)?L('بلغ التخزين الحد الذي يسمح به Safari لهذا الموقع. احفظ ملفًا أو امسحه ثم تابع','Safari’s storage limit for this site is reached. Save or clear a file, then resume')
  :L('تعذّر الحفظ على الجهاز. اضغط متابعة','Couldn’t write to this device. Tap resume')+' ('+(e&&e.name||'Error')+')';
const PRIVATE=L('أنت في التصفح الخاص: يضيع التنزيل إن أغلقت الصفحة','Private Browsing: the download is lost if you close this page');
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
  const flush=async()=>{if(!g.n)return;const b=new Blob(buf);buf=[];
    try{await addPart(it,g,b)}catch(e){g.n=0;throw stopError(unkept(e))}
    if(noBlobs)hint(PRIVATE)};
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
    if(at||it.got||it.segs.length>1){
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
    await keep(it).catch(e=>{throw stopError(unkept(e))});
    ready();
    const rd=res.body.getReader();
    for(;;){alive();const{done,value}=await rd.read();if(done)break;
      const room=left(g),v=value.length>room?value.subarray(0,room):value;
      buf.push(v);g.n+=v.length;beat();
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
/* the sections must follow each other and add up to what is kept. Before 1.5.0, a write that failed at the very start left overlapping ones,
   and such a file could never be completed */
const sound=it=>{const a=[...it.segs].sort((x,y)=>x.from-y.from);let at=0,sum=0;
  for(const g of a){if(g.from!==at||g.to&&g.got>g.to-g.from)return false;at=g.to;sum+=g.got}
  return sum===it.got&&(at===it.total||a.length===1&&!at)};
async function run(it){Object.assign(it,{state:'run',speed:0,cut:'',shown:it.got,ctls:new Set(),naps:new Set()});paint();
  const now=()=>arrived(it);
  let b0=now(),t0=Date.now();
  const tick=setInterval(()=>{const b=now(),t=Date.now(),v=Math.max(0,b-b0)/(t-t0)*1000;it.speed=it.speed?it.speed*.6+v*.4:v;b0=b;t0=t;if(it.state==='run')paint()},700);
  let again=0;
  while(it.state==='run'&&!closed){
    try{
      if(!sound(it))await wipe(it).catch(e=>{throw stopError(unkept(e))});
      await share(it);
      if(it.state==='run'&&!closed){if(it.total===it.got&&!it.segs.some(g=>left(g)>0)){it.state='done';it.note=''}else throw Object.assign(new Error('sections'),{restart:true})}}
    catch(e){
      if(it.state!=='run'||closed)break;
      if(e.same){clearInterval(tick);items=items.filter(o=>o!==it);it.gone=true;await drop(it);e.same.state='wait';e.same.note='';paint();return}
      if(e.restart){try{await wipe(it)}catch(x){it.state='stop';it.note=unkept(x);break}if(again)await nap(it,WAITS[Math.min(again,WAITS.length-1)]);again++;continue}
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
  try{await keep(it)}catch(e){it.state='stop';it.note=unkept(e);paint();return}
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
  work()}
async function save(it){
  let blobs;
  try{blobs=await parts(it)}catch(e){hint(L('تعذّرت قراءة الملف من الجهاز. اضغط حفظ مرة أخرى','Couldn’t read the file from this device. Tap Save again')+' ('+e.name+')');return}
  if(!blobs){await wipe(it).catch(()=>{});it.state='stop';it.note=L('ضاعت أجزاء من الملف على الجهاز. اضغط متابعة لتنزيله من جديد','Parts of the file were lost. Tap resume to download it again');paint();await keep(it).catch(()=>{});return}
  const f=new Blob(blobs,{type:'application/octet-stream'});
  const a=D.createElement('a'),u=URL.createObjectURL(f);a.href=u;a.download=it.name;hint('');D.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(u),6e5);
  it.savedAt=Date.now();paint();await keep(it).catch(()=>{})}

/* ---------- the person's actions ---------- */
const bad=L('الصق رابطًا كاملًا يبدأ بـ https','Paste a full link that starts with https');
function start(){const text=link.value.trim();let u;if(!text)return;
  try{u=new URL(text)}catch(_){hint(bad);return}
  if(!/^https?:$/.test(u.protocol)){hint(bad);return}
  if(u.protocol==='http:'&&location.protocol==='https:'){hint(L('Safari يمنع روابط http داخل صفحة https','Safari blocks http links inside an https page'));return}
  link.value='';link.blur();u.hash='';add(u.href);paint()}
link.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();start()}};
link.oninput=()=>{hint('');paint()};
/* a pasted link starts by itself: no keyboard needed on the iPad */
link.onpaste=()=>setTimeout(()=>{if(/^https?:\/\/\S+$/.test(link.value.trim()))start()});
const FILE=/\.(pdf|epub|zip|rar|7z|tar|gz|docx?|pptx?|xlsx?|csv|txt|mp3|m4a|wav|mp4|m4v|mov|webm|mkv|avi|jpe?g|png|tiff?|psd|ai|svg|dwg|dxf|rvt|skp|ifc|blend|obj|stl|iso|dmg|apk|ipa)$/i;
function links(){const seen=new Set(),out=[];
  for(const a of D.querySelectorAll('a[href]')){let u;try{u=new URL(a.href)}catch(_){continue}
    if(!/^https?:$/.test(u.protocol)||!(FILE.test(u.pathname)||a.hasAttribute('download')))continue;
    u.hash='';if(seen.has(u.href))continue;seen.add(u.href);out.push(u.href);if(out.length===100)break}
  $('.links').replaceChildren(...out.map(h=>{const li=D.createElement('li'),n=nameOf(null,h);
    li.url=h;
    li.innerHTML='<div class="tx"><div class="n"><bdi></bdi></div></div><button class="b"><span>'+L('تنزيل','Get')+'</span></button>';li.prepend(file(n));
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
  if(V){V.removeEventListener('resize',fit);V.removeEventListener('scroll',fit);V.removeEventListener('resize',resettle)}
  box.remove();delete window.__studioDownloads}
window.__studioDownloads={close,VER};

(async()=>{links();paint();
  try{const all=await read('items',s=>s.getAll());
    for(const it of all){it.named=it.got>0;
      if(it.savedAt&&Date.now()-it.savedAt>KEEP_SAVED){await drop(it);continue}
      /* a download the page was closed on goes on by itself; a paused one stays paused */
      if(it.state==='run'){it.state='wait';it.note=''}
      items.push(it)}
    items.sort((a,b)=>parseInt(a.id)-parseInt(b.id));paint();work();
  }catch(_){hint(L('Safari لا يسمح بالحفظ هنا. جرّب خارج التصفح الخاص','Safari doesn’t allow saving here. Try outside Private Browsing'))}})();
})();
