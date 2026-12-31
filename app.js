const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const GROUPS=['Identidad','Salud','Vehículos','Deporte','Trabajo','Otros'];
const rid=()=>[...crypto.getRandomValues(new Uint8Array(12))].map(b=>b.toString(16).padStart(2,'0')).join('');
const MAXMB=40;

/* Fechas: siempre la fecha local */
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const day=s=>{const[y,m,d]=s.split('-').map(Number);return Date.UTC(y,m-1,d)/864e5};
const left=p=>p.never||!p.exp?null:day(p.exp)-day(iso(new Date()));
const nice=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString('es-ES',{day:'numeric',month:'short',year:'numeric'})};
const due=p=>{const n=left(p);return n!==null&&n<=90};
const status=p=>{const n=left(p),u=Math.abs(n)===1?' día':' días';return p.never?'No caduca':n===null?'Sin fecha':n<0?'Caducado hace '+-n+u:n===0?'Caduca hoy':n<=90?'Caduca en '+n+u:'Caduca el '+nice(p.exp)};

/* Base de datos del dispositivo: fichas y archivos en la misma transacción */
let dbp=null;
const openDb=()=>dbp??=new Promise((ok,no)=>{const r=indexedDB.open('mis-papeles',1);r.onupgradeneeded=()=>{r.result.createObjectStore('papers',{keyPath:'id'});r.result.createObjectStore('files');r.result.createObjectStore('meta')};r.onsuccess=()=>{r.result.onclose=()=>dbp=null;ok(r.result)};r.onerror=()=>no(r.error)}).catch(e=>{dbp=null;throw e});
const limit=(p,ms)=>Promise.race([p,new Promise((_,no)=>setTimeout(()=>no(new Error('tiempo')),ms))]);
async function rawTx(stores,mode,fn){const db=await openDb();return new Promise((ok,no)=>{const t=db.transaction(stores,mode);const r=fn(t);t.oncomplete=()=>ok(r?.result);t.onerror=t.onabort=()=>no(t.error)})}
/* iOS puede cerrar la base de datos con la app en segundo plano: se abre otra vez */
const tx=(...a)=>limit(rawTx(...a).catch(e=>{if(!['InvalidStateError','UnknownError'].includes(e?.name))throw e;dbp=null;return rawTx(...a)}),30000);

let papers=[],cur=null,draft=null,busy=false,viewRun=0,side=null,cleanup=[];
const toast=t=>{const e=$('toast');e.textContent=t;e.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>e.hidden=true,2600)};
const SVG={up:'<path d="M6 15l6-6 6 6"/>',down:'<path d="M6 9l6 6 6-6"/>',grip:'<path d="M5 8h14M5 12h14M5 16h14"/>',sort:'<path d="M8 19V5M4.5 8.5L8 5l3.5 3.5M16 5v14M12.5 15.5L16 19l3.5-3.5"/>',cam:'<path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.6"/>',img:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.7"/><path d="M3.5 18l5.5-5 4 3.5 3-2.5 4.5 4"/>',pdf:'<path d="M6 2.5h8l5 5v14H6z"/><path d="M14 2.5v5h5M9.5 13h6M9.5 17h6"/>',id:'<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><circle cx="8" cy="11" r="2"/><path d="M5 16a3 3 0 0 1 6 0M14 10h4.5M14 14h4.5"/>',car:'<path d="M3 16v-4l2-5.5h14l2 5.5v4zM3 12h18"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/>',moto:'<circle cx="5.5" cy="16" r="3.5"/><circle cx="18.5" cy="16" r="3.5"/><path d="M5.5 16l4-5h5l4 5M14.5 11l-1.5-4h3M8 11H5"/>',bike:'<circle cx="5.5" cy="16" r="3.8"/><circle cx="18.5" cy="16" r="3.8"/><path d="M5.5 16L9 8.5h6l3.5 7.5M9 8.5L12 16H5.5M12 16l3-7.5M8 7h2.5M15 8.5L14.5 6H17"/>',heart:'<path d="M12 20S3.5 15 3.5 9A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8.5 2c0 6-8.5 11-8.5 11z"/>',plus:'<path d="M12 5v14M5 12h14"/>',find:'<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',back:'<path d="M15 5l-7 7 7 7"/>',turn:'<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20.5 2.5v5h-5"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>'};
const icon=n=>`<svg viewBox="0 0 24 24" aria-hidden="true">${SVG[n]}</svg>`;
const plain=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const iconOf=p=>{const n=plain(p.name);return /moto/.test(n)?'moto':/coche|auto/.test(n)||p.group==='Vehículos'?'car':/cicl|bici/.test(n)||p.group==='Deporte'?'bike':/sanitar|vitale|salud|mutua/.test(n)||p.group==='Salud'?'heart':/dni|carnet|pasaporte|nie/.test(n)||p.group==='Identidad'?'id':'pdf'};
const PAL=[['#3970dc','#1c3fae','Azul'],['#ca3e76','#8e1d5c','Rosa'],['#c64f26','#a8300f','Naranja'],['#0f8078','#07515c','Verde azulado'],['#21844b','#0f5a34','Verde'],['#9e6808','#744900','Ocre'],['#5c6470','#2c3038','Gris'],['#7a4fd0','#48258f','Violeta'],['#1f7da5','#0f4f70','Celeste'],['#8a5a3c','#573420','Marrón'],['#c2332f','#861a18','Rojo'],['#3a3a40','#17171a','Negro']];
/* c es el color elegido; auto, el que tenía la tarjeta antes de poder elegirlo */
const auto=p=>p.o<8&&p.o>=0?p.o:[...p.id].reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,7)%8;
const colour=p=>{const[a,b]=PAL[p.c]||PAL[auto(p)];return`--a:${a};--b:${b}`};
const leastUsed=()=>{const n=PAL.map((_,i)=>papers.filter(p=>p.c===i).length);return n.indexOf(Math.min(...n))};
const brief=p=>{const n=left(p);return n===null?p.never?'No caduca':p.files.length?'':'Vacío':n<0?'Caducado':n===0?'Hoy':n<=90?n+(n===1?' día':' días'):p.exp.slice(0,4)};
const head=p=>`<span class="t">${icon(iconOf(p))}<b>${esc(p.name)}</b><small class="${due(p)?'pill':''}">${esc(brief(p))}</small></span>`;
let sorting=false;
const byOrder=()=>[...papers].sort((a,b)=>a.o-b.o);
function render(){
  $('list').classList.toggle('sort',sorting);$('sort').hidden=papers.length<2;$('sort').innerHTML=sorting?'Listo':icon('sort');$('sort').className=sorting?'done':'rnd';$('sort').setAttribute('aria-label',sorting?'Terminar de ordenar':'Ordenar tarjetas');$('find').hidden=$('add').hidden=sorting;$('sorthelp').hidden=!sorting;$('foot').hidden=sorting;
  if(sorting){const all=byOrder();$('none').hidden=true;
    $('list').innerHTML=all.map((p,i)=>`<div class="card row" style="${colour(p)}" data-row="${esc(p.id)}">${icon(iconOf(p))}<b>${esc(p.name)}</b><button data-move="-1" aria-label="Subir ${esc(p.name)}" ${i?'':'disabled'}>${icon('up')}</button><button data-move="1" aria-label="Bajar ${esc(p.name)}" ${i<all.length-1?'':'disabled'}>${icon('down')}</button><span class="grip">${icon('grip')}</span></div>`).join('');
    /* Si todo cabe en la pantalla se arrastra desde cualquier parte de la tarjeta; si no, desde el asa, para poder desplazarse */
    $('list').classList.toggle('whole',document.documentElement.scrollHeight<=innerHeight+1);$('sorthelp').textContent=$('list').classList.contains('whole')?'Arrastra las tarjetas o usa las flechas.':'Arrastra desde las tres rayas o usa las flechas.';return}
  const q=plain($('q').value.trim());
  const show=byOrder().filter(p=>plain([p.name,p.num,p.where,p.notes,p.country,p.group].join(' ')).includes(q));
  $('list').innerHTML=show.map(p=>`<button class="card" style="${colour(p)}" data-id="${esc(p.id)}">${head(p)}<span class="n"><small>${p.num?'Número':esc(status(p))}</small>${esc(p.num)}</span></button>`).join('');
  $('none').hidden=!!show.length;
}
/* Coloca un papel en la posición to y guarda el orden de todos */
async function place(id,to){
  const all=byOrder(),from=all.findIndex(p=>p.id===id);if(from<0)return;to=Math.max(0,Math.min(all.length-1,to));if(to===from)return render();
  const prev=papers;all.splice(to,0,...all.splice(from,1));papers=all.map((p,o)=>({...p,o}));const now=papers;render();
  try{await tx(['papers'],'readwrite',t=>{for(const p of now)t.objectStore('papers').put(p)})}catch{if(papers===now)papers=prev;render();toast('No se ha podido guardar el orden')}
}
const setSort=v=>{sorting=v;if(v&&!$('q').hidden){$('q').hidden=true;$('q').value='';$('find').setAttribute('aria-expanded','false')}render()};
let grab=null;
function dragTo(){
  const g=grab,top=Math.min(g.max,Math.max(g.min,g.y+scrollY-g.start));g.to=g.from+Math.round(top/g.pitch);
  g.rows.forEach((r,i)=>{r.style.transform=i===g.from?`translateY(${top}px) scale(1.03)`:i>g.from&&i<=g.to?`translateY(${-g.pitch}px)`:i<g.from&&i>=g.to?`translateY(${g.pitch}px)`:''});
}
function dragScroll(){if(!grab)return;const d=grab.y<110?-7:grab.y>innerHeight-90?7:0;if(d&&!$('list').classList.contains('whole')){scrollBy(0,d);dragTo()}grab.raf=requestAnimationFrame(dragScroll)}
$('list').onpointerdown=e=>{
  const row=e.target.closest('[data-row]');if(!row||grab||e.button||e.target.closest('button')||!($('list').classList.contains('whole')||e.target.closest('.grip')))return;
  const rows=[...$('list').children],from=rows.indexOf(row),pitch=rows[1].offsetTop-rows[0].offsetTop;e.preventDefault();try{$('list').setPointerCapture(e.pointerId)}catch{}
  grab={id:row.dataset.row,p:e.pointerId,rows,from,to:from,pitch,y:e.clientY,start:e.clientY+scrollY,min:-from*pitch,max:(rows.length-1-from)*pitch};row.classList.add('lift');$('list').classList.add('drag');dragScroll()};
$('list').onpointermove=e=>{if(grab?.p===e.pointerId){grab.y=e.clientY;dragTo()}};
const drop2=(e,ok)=>{const g=grab;if(g?.p!==e.pointerId)return;grab=null;cancelAnimationFrame(g.raf);$('list').classList.remove('drag');place(g.id,ok?g.to:g.from)};
$('list').onpointerup=e=>drop2(e,true);$('list').onpointercancel=e=>drop2(e,false);
let lib;
/* PDF.js en la propia página, sin Worker */
const pdfjs=()=>lib??=Promise.all([import('./pdf/pdf.min.mjs'),import('./pdf/pdf.worker.min.mjs')]).then(([m,w])=>{globalThis.pdfjsWorker=w;return m}).catch(e=>{lib=null;throw e});
const getFile=id=>tx(['files'],'readonly',t=>t.objectStore('files').get(id));
async function openDoc(buf){return (await pdfjs()).getDocument({data:new Uint8Array(buf.slice(0)),wasmUrl:new URL('pdf/wasm/',location).href,standardFontDataUrl:new URL('pdf/standard_fonts/',location).href}).promise}
/* Solo se dibujan las páginas cercanas a la pantalla */
async function draw(box,buf,run,rot=0){
  const vp=(p,scale)=>p.getViewport({scale,rotation:(p.rotate+rot)%360});
  const doc=await limit(openDoc(buf),25000);if(run!==viewRun)return doc.loadingTask.destroy();
  const io=new IntersectionObserver(es=>es.forEach(async e=>{const c=e.target;
    if(!e.isIntersecting){if(c.done){c.width=c.height=0;c.done=false}return}
    if(c.done)return;c.done=true;
    const p=await doc.getPage(c.n),v=vp(p,1),s=Math.min(2600/Math.max(v.width,v.height),box.clientWidth*2.5*Math.min(devicePixelRatio,3)/v.width),w=vp(p,s);
    if(!c.done)return;c.width=w.width;c.height=w.height;await p.render({canvas:c,viewport:w}).promise}),{root:$('view'),rootMargin:'800px'});
  for(let i=1;i<=doc.numPages;i++){const c=document.createElement('canvas'),v=vp(await doc.getPage(i),1);if(run!==viewRun)break;c.n=i;c.style.aspectRatio=v.width+'/'+v.height;c.setAttribute('role','img');c.setAttribute('aria-label','Página '+i+' de '+doc.numPages);box.append(c);io.observe(c)}
  cleanup.push(()=>{io.disconnect();doc.loadingTask.destroy()});
}
const url=buf=>{const u=URL.createObjectURL(new Blob([buf],{type:'image/jpeg'}));return u};
const closeView=()=>{viewRun++;cleanup.splice(0).forEach(f=>f());$('viewin').innerHTML=''};
const order=f=>f.kind==='img'?f.side==='back'?1:0:2;
async function openPaper(id){
  const p=papers.find(x=>x.id===id);if(!p)return;closeView();const run=viewRun;cur=id;
  const row=(t,v)=>v?`<div><dt>${t}</dt><dd>${esc(v)}</dd></div>`:'',fs=[...p.files].sort((a,b)=>order(a)-order(b));
  $('viewin').innerHTML=`<div class="bar"><button class="rnd" data-a="back" aria-label="Volver">${icon('back')}</button><button class="txt" data-a="edit">Editar</button></div><div class="card top" style="${colour(p)}">${head(p)}<span class="n"><small>${p.never||!p.exp?'Caducidad':left(p)<0?'Caducó':'Caduca'}</small>${p.never?'No caduca':p.exp?esc(nice(p.exp)):'Sin fecha'}</span></div>
${fs.map(f=>f.kind==='img'?`<div class="photo"><button class="shot" data-img="${esc(f.id)}" aria-label="Ampliar ${f.side==='back'?'detrás':'delante'}"></button><div class="tools"><button class="link" data-share="${esc(f.id)}">Compartir</button><button class="turn" data-turnf="${esc(f.id)}">${icon('turn')}Girar</button></div></div>`:`<section class="pdf" data-file="${esc(f.id)}"><div class="tools"><p class="soft">${esc(f.name)}</p><button class="link" data-share="${esc(f.id)}">Compartir</button><button class="turn" data-turnf="${esc(f.id)}">${icon('turn')}Girar</button></div></section>`).join('')||`<div class="empty"><p>Todavía no hay ninguna foto ni PDF.</p><button class="cta" data-a="edit">Añadir foto o PDF</button></div>`}
<dl>${row('Número',p.num)}${row('País',p.country)}${row('Original',p.where)}${row('Notas',p.notes)}</dl>`;
  if(!$('view').open)$('view').showModal();$('view').scrollTop=0;
  for(const box of $('viewin').querySelectorAll('[data-img],[data-file]')){
    const w=document.createElement('p');w.className='soft';w.textContent='Abriendo…';box.append(w);
    try{const b=await getFile(box.dataset.img||box.dataset.file);if(run!==viewRun)return;if(!b)throw new Error('no está guardado');
      if(box.dataset.img)await showPhoto(box,box.dataset.img);
      else{await draw(box,b,run,p.files.find(f=>f.id===box.dataset.file)?.rot);w.remove()}}
    catch(x){if(run!==viewRun)return;w.className='err';w.textContent=`No se puede mostrar (${x?.message||x||'error'}).`}
  }
}
async function share(id){
  const p=papers.find(x=>x.id===cur),f=p?.files.find(x=>x.id===id);if(!f)return;
  try{const img=f.kind==='img',file=new File([await getFile(id)],img?`${p.name} ${f.name.toLowerCase()}.jpg`:f.name,{type:img?'image/jpeg':'application/pdf'});
    if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file]});
    else{const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6e4)}
  }catch(e){if(e?.name!=='AbortError')toast('No se ha podido compartir')}
}
function openEdit(p){
  draft=p?{...p,files:[...p.files]}:{id:rid(),name:'',group:'Otros',country:'',num:'',exp:'',never:false,where:'',notes:'',files:[],o:Date.now(),c:leastUsed()};draft.added=new Map();draft.urls=new Map();side=null;
  $('edith').textContent=p?'Editar papel':'Nuevo papel';
  for(const k of['name','group','country','num','exp','where','notes'])$('f-'+k).value=draft[k];
  $('colours').innerHTML=PAL.map(([a,b,n],i)=>`<label style="--a:${a};--b:${b}"><input type="radio" name="c" value="${i}" aria-label="${n}" ${i===(draft.c??auto(draft))?'checked':''}></label>`).join('');
  $('more').open=!!(p&&(p.num||p.country||p.where||p.notes));$('f-never').checked=draft.never;$('f-exp').disabled=draft.never;$('del').hidden=!p;$('del').textContent='Borrar papel';delete $('del').dataset.sure;$('editerr').textContent=$('fileerr').textContent='';files();
  $('edit').showModal();$('edit').scrollTop=0;
}
const sideOf=s=>draft.files.find(f=>f.kind==='img'&&f.side===s);
function files(){
  $('sides').innerHTML=[['front','Delante'],['back','Detrás']].map(([s,t])=>{const f=sideOf(s);return`<div><button type="button" class="slot ${f?'on':''}" data-side="${s}" aria-label="${f?'Encuadrar':'Añadir'} foto: ${t}">${f?'<img alt="">':icon('plus')}</button><p>${t}</p>${f?`<button type="button" class="wide" data-side="${s}">Encuadrar</button><div class="two"><button type="button" data-turn="${s}">Girar</button><button type="button" data-rm="${esc(f.id)}">Quitar</button></div>`:''}</div>`}).join('');
  for(const s of['front','back']){const f=sideOf(s);if(f){const im=$('sides').querySelector(`[data-side=${s}] img`),d=draft;thumb(f.id).then(u=>{if(d===draft)im.src=u},()=>{})}}
  $('files').innerHTML=draft.files.filter(f=>f.kind!=='img').map(f=>`<li><span>${esc(f.name)}</span><button type="button" data-rm="${esc(f.id)}">Quitar</button></li>`).join('');
}
const bytes=async id=>draft.added.get(id)||getFile(id);
async function thumb(id){const d=draft;if(!d.urls.has(id)){const b=await bytes(id);if(!b)throw 0;d.urls.set(id,url(b))}return d.urls.get(id)}
/* Reduce la foto y la guarda en JPEG, con el giro ya aplicado */
async function shrink(blob,turns=0){
  const u=URL.createObjectURL(blob);turns=(turns%4+4)%4;
  try{const im=new Image;im.src=u;await limit(im.decode(),20000);
    const r=Math.min(1,2600/Math.max(im.naturalWidth,im.naturalHeight)),w=Math.max(1,Math.round(im.naturalWidth*r)),h=Math.max(1,Math.round(im.naturalHeight*r)),c=document.createElement('canvas'),odd=turns%2;
    c.width=odd?h:w;c.height=odd?w:h;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.translate(c.width/2,c.height/2);x.rotate(turns*Math.PI/2);x.drawImage(im,-w/2,-h/2,w,h);
    const b=await limit(new Promise(ok=>c.toBlob(ok,'image/jpeg',.9)),20000);c.width=c.height=0;if(!b)throw new Error('sin imagen');return await b.arrayBuffer()
  }finally{URL.revokeObjectURL(u)}
}
const jpg=b=>new Blob([b],{type:'image/jpeg'});
/* Una foto encuadrada guarda también la original (src) y sus esquinas (quad), para poder repetirlo */
const refs=f=>f.src?[f.id,f.src]:[f.id];
const forget=f=>{for(const i of refs(f))draft.added.delete(i)};
function setSide(s,buf,extra){
  const old=sideOf(s),id=rid(),f={id,name:s==='front'?'Delante':'Detrás',kind:'img',side:s};draft.added.set(id,buf);
  if(extra){f.quad=extra.quad;if(extra.srcId)f.src=extra.srcId;else{f.src=rid();draft.added.set(f.src,extra.srcBuf)}}
  if(old){draft.files=draft.files.filter(x=>x!==old);for(const i of refs(old))if(i!==f.src)draft.added.delete(i)}
  draft.files.push(f);
}
/* Homografía: del rectángulo unidad a las cuatro esquinas */
function homography([a,b,c,d]){
  const sx=a.x-b.x+c.x-d.x,sy=a.y-b.y+c.y-d.y,x1=b.x-c.x,x2=d.x-c.x,y1=b.y-c.y,y2=d.y-c.y,D=x1*y2-x2*y1,g=(sx*y2-x2*sy)/D,h=(x1*sy-sx*y1)/D;
  return[b.x-a.x+g*b.x,d.x-a.x+h*d.x,a.x,b.y-a.y+g*b.y,d.y-a.y+h*d.y,a.y,g,h];
}
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
async function warp(im,quad){
  const W=im.naturalWidth,H=im.naturalHeight,q=quad.map(p=>({x:p.x*(W-1),y:p.y*(H-1)}));
  let w=Math.max(dist(q[0],q[1]),dist(q[3],q[2])),h=Math.max(dist(q[0],q[3]),dist(q[1],q[2]));
  const card=1.586;if(Math.abs(w/h/card-1)<.1)h=w/card;else if(Math.abs(h/w/card-1)<.1)w=h/card; /* tarjeta estándar */
  const r=Math.min(1,2000/Math.max(w,h));w=Math.max(2,Math.round(w*r));h=Math.max(2,Math.round(h*r));
  const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0);const src=x.getImageData(0,0,W,H).data;
  const out=new ImageData(w,h),o=out.data,[A,B,C,D,E,F,G,I]=homography(q);let k=0;
  for(let v=0;v<h;v++){const t=v/(h-1);for(let u=0;u<w;u++,k+=4){
    const s=u/(w-1),z=G*s+I*t+1,fx=Math.min(W-1.001,Math.max(0,(A*s+B*t+C)/z)),fy=Math.min(H-1.001,Math.max(0,(D*s+E*t+F)/z)),x0=fx|0,y0=fy|0,dx=fx-x0,dy=fy-y0,p=(y0*W+x0)*4,n=p+W*4;
    for(let m=0;m<3;m++)o[k+m]=(src[p+m]*(1-dx)+src[p+4+m]*dx)*(1-dy)+(src[n+m]*(1-dx)+src[n+4+m]*dx)*dy;o[k+3]=255}}
  c.width=w;c.height=h;c.getContext('2d').putImageData(out,0,0);
  const b=await limit(new Promise(ok=>c.toBlob(ok,'image/jpeg',.88)),20000);c.width=c.height=0;if(!b)throw new Error('sin imagen');return b.arrayBuffer();
}
const convex=q=>{const s=q.map((p,i)=>{const a=q[(i+1)%4],b=q[(i+2)%4];return(a.x-p.x)*(b.y-a.y)-(a.y-p.y)*(b.x-a.x)});return s.every(v=>v>.002)};
/* Devuelve {buf,quad,src} si se encuadra, {src} si se deja entera o nada si se cancela; src es la foto con los giros hechos aquí */
async function cropper(buf,start){
  let u=url(buf),src=buf,turns=0;const im=$('cropi'),pic=$('pic'),st=$('stage'),lp=$('loupe');im.src=u;$('croperr').textContent='';$('cropok').textContent='Encuadrar';$('cropok').disabled=$('whole').disabled=false;
  try{await limit(im.decode(),15000)}catch(e){URL.revokeObjectURL(u);throw e}
  let q=(start||[[.08,.08],[.92,.08],[.92,.92],[.08,.92]].map(([x,y])=>({x,y}))).map(p=>({...p})),w=0,h=0;
  pic.querySelectorAll('.hd').forEach(e=>e.remove());
  const hs=['arriba a la izquierda','arriba a la derecha','abajo a la derecha','abajo a la izquierda'].map((t,i)=>{const b=document.createElement('button');b.type='button';b.className='hd';b.setAttribute('aria-label','Esquina '+t);pic.append(b);return b});
  const paint=()=>{const P=q.map(p=>`${p.x*w},${p.y*h}`);$('line').setAttribute('points',P.join(' '));$('dark').setAttribute('d',`M0,0H${w}V${h}H0ZM${P.join('L')}Z`);hs.forEach((b,i)=>{b.style.left=q[i].x*w+'px';b.style.top=q[i].y*h+'px'})};
  const fit=()=>{const r=Math.min((st.clientWidth-16)/im.naturalWidth,(st.clientHeight-16)/im.naturalHeight);w=im.naturalWidth*r;h=im.naturalHeight*r;pic.style.width=w+'px';pic.style.height=h+'px';paint()};
  const move=(i,x,y)=>{const n=q.map((p,k)=>k===i?{x:Math.min(1,Math.max(0,x)),y:Math.min(1,Math.max(0,y))}:p);if(convex(n)){q=n;paint()}};
  const look=i=>{const x=lp.getContext('2d'),z=2.6*2,s=im.naturalWidth/w,R=240/z*s;x.fillStyle='#000';x.fillRect(0,0,240,240);x.drawImage(im,q[i].x*im.naturalWidth-R/2,q[i].y*im.naturalHeight-R/2,R,R,0,0,240,240);x.strokeStyle='#3f7cf4';x.lineWidth=3;x.beginPath();x.moveTo(120,90);x.lineTo(120,150);x.moveTo(90,120);x.lineTo(150,120);x.stroke();lp.hidden=false;const right=q[i].x<.5;lp.style.left=right?'auto':'0';lp.style.right=right?'0':'auto'};
  hs.forEach((b,i)=>{let g=null;
    b.onpointerdown=e=>{e.preventDefault();try{b.setPointerCapture(e.pointerId)}catch{}g={dx:q[i].x*w-e.clientX,dy:q[i].y*h-e.clientY};look(i)};
    b.onpointermove=e=>{if(g){move(i,(e.clientX+g.dx)/w,(e.clientY+g.dy)/h);look(i)}};
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=()=>{g=null;lp.hidden=true};
    b.onkeydown=e=>{const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(d){e.preventDefault();move(i,q[i].x+d[0]*.005,q[i].y+d[1]*.005)}}});
  $('crop').showModal();fit();addEventListener('resize',fit);
  try{return await new Promise(ok=>{
    $('whole').onclick=()=>ok({src,turned:turns%4>0});
    $('cropturn').onclick=async()=>{const bs=[$('cropturn'),$('cropok'),$('whole')];if(bs.some(b=>b.disabled))return;bs.forEach(b=>b.disabled=true);$('croperr').textContent='';
      try{const t=turns+1,n=t%4?await shrink(jpg(buf),t):buf,v=url(n),old=u;im.src=v;u=v;await limit(im.decode(),15000);URL.revokeObjectURL(old);src=n;turns=t;q=spin(q);fit()}catch{$('croperr').textContent='No se ha podido girar la foto.'}bs.forEach(b=>b.disabled=false)};$('crop').oncancel=e=>{e.preventDefault();if(!$('whole').disabled)ok()};$('crop').onclose=()=>ok();
    $('cropok').onclick=async()=>{$('cropok').disabled=$('whole').disabled=true;$('cropok').textContent='Recortando…';await new Promise(r=>setTimeout(r,40));
      try{ok({buf:await warp(im,q),quad:q,src,turned:turns%4>0})}catch{$('croperr').textContent='No se ha podido encuadrar. Prueba otra vez o déjala entera.';$('cropok').disabled=$('whole').disabled=false;$('cropok').textContent='Encuadrar'}}})
  }finally{removeEventListener('resize',fit);$('crop').onclose=null;if($('crop').open)$('crop').close();lp.hidden=true;im.removeAttribute('src');URL.revokeObjectURL(u)}
}
async function reframe(s){
  const d=draft,f=sideOf(s),srcId=f.src||f.id,b=await bytes(srcId);if(!b)throw 0;
  const r=await cropper(b,f.quad);if(d!==draft||r===undefined)return;
  if(r.quad)setSide(s,r.buf,r.turned?{quad:r.quad,srcBuf:r.src}:{quad:r.quad,srcId});
  else if(r.turned)setSide(s,r.src);
  else if(f.src){draft.files=draft.files.map(x=>x===f?{id:f.src,name:f.name,kind:'img',side:s}:x);draft.added.delete(f.id)}
  files();
}
const spin=q=>[q[3],q[0],q[1],q[2]].map(p=>({x:1-p.y,y:p.x}));
async function turn(s){
  const d=draft,f=sideOf(s),b=await shrink(jpg(await bytes(f.id)),1),o=f.src?await shrink(jpg(await bytes(f.src)),1):null;
  if(d!==draft)return;setSide(s,b,o&&{quad:spin(f.quad),srcBuf:o});files();
}
/* Gira y guarda un archivo de un papel ya guardado */
async function turnSaved(fid){
  const p=papers.find(x=>x.id===cur),f=p.files.find(x=>x.id===fid),put=new Map();let n;
  if(f.kind!=='img')n={...f,rot:((f.rot||0)+90)%360};
  else{n={...f,id:rid()};put.set(n.id,await shrink(jpg(await getFile(f.id)),1));if(f.src){n.src=rid();n.quad=spin(f.quad);put.set(n.src,await shrink(jpg(await getFile(f.src)),1))}}
  const np={...p,files:p.files.map(x=>x===f?n:x)};
  await tx(['papers','files'],'readwrite',t=>{for(const[k,v]of put)t.objectStore('files').put(v,k);if(put.size)for(const k of refs(f))t.objectStore('files').delete(k);t.objectStore('papers').put(np)});
  papers=papers.map(x=>x===p?np:x);return n;
}
const showPhoto=async(box,fid)=>{const im=new Image,u=url(await getFile(fid));cleanup.push(()=>URL.revokeObjectURL(u));im.src=u;im.alt=box.getAttribute('aria-label').replace('Ampliar','Foto de');await limit(im.decode(),15000);box.dataset.img=fid;box.replaceChildren(im);return u};
let turning=false;
async function turnShown(btn,fid){
  if(turning)return;turning=true;btn.disabled=true;const run=viewRun,box=$('viewin').querySelector(`[data-img="${fid}"]`);
  try{const n=await turnSaved(fid);if(run!==viewRun)return;
    if(box){const u=await showPhoto(box,n.id);const t=box.parentNode;t.querySelector('[data-turnf]').dataset.turnf=t.querySelector('[data-share]').dataset.share=n.id;if($('zoom').open)await zoomer.show(u,n.id)}
    else{const i=[...$('viewin').querySelectorAll('[data-file]')].findIndex(x=>x.dataset.file===fid);openPaper(cur);$('viewin').querySelectorAll('[data-file]')[i]?.scrollIntoView({block:'center'})}
  }catch{toast('No se ha podido girar')}finally{turning=false;btn.disabled=false}
}
/* Visor: abre ajustado a la pantalla; dos dedos o doble toque para acercar, arrastrar para mover */
const zoomer=(()=>{
  const im=$('zoomi'),bx=$('zoomb'),pt=new Map();let w=0,h=0,s=1,x=0,y=0,g=null,tap=null,moved=false;
  const put=()=>{const mx=Math.max(0,(w*s-bx.clientWidth)/2),my=Math.max(0,(h*s-bx.clientHeight)/2);x=Math.min(mx,Math.max(-mx,x));y=Math.min(my,Math.max(-my,y));im.style.transform=`translate(-50%,-50%) translate(${x}px,${y}px) scale(${s})`};
  const fit=()=>{if(!im.naturalWidth)return;const r=Math.min(bx.clientWidth/im.naturalWidth,bx.clientHeight/im.naturalHeight);w=im.naturalWidth*r;h=im.naturalHeight*r;im.style.width=w+'px';im.style.height=h+'px';s=1;x=y=0;put()};
  const at=(cx,cy)=>{const r=bx.getBoundingClientRect();return[cx-r.left-r.width/2,cy-r.top-r.height/2]};
  const scale=(n,px,py)=>{n=Math.min(6,Math.max(1,n));x=px-(px-x)*n/s;y=py-(py-y)*n/s;s=n;put()};
  const mid=()=>{const[a,b]=[...pt.values()];return{d:Math.hypot(a.x-b.x,a.y-b.y)||1,c:at((a.x+b.x)/2,(a.y+b.y)/2)}};
  bx.onpointerdown=e=>{try{bx.setPointerCapture(e.pointerId)}catch{}pt.set(e.pointerId,{x:e.clientX,y:e.clientY});if(pt.size===1)moved=false;if(pt.size===2){moved=true;g=mid()}};
  bx.onpointermove=e=>{const p=pt.get(e.pointerId);if(!p)return;const dx=e.clientX-p.x,dy=e.clientY-p.y;if(pt.size===1&&!moved&&Math.hypot(dx,dy)<8)return;moved=true;p.x=e.clientX;p.y=e.clientY;
    if(pt.size===2&&g){const n=mid();x+=n.c[0]-g.c[0];y+=n.c[1]-g.c[1];scale(s*n.d/g.d,...n.c);g=n}else if(pt.size===1&&s>1){x+=dx;y+=dy;put()}};
  bx.onpointerup=bx.onpointercancel=e=>{if(!pt.delete(e.pointerId))return;g=null;if(pt.size||moved||e.type!=='pointerup'){if(!pt.size)tap=null;return}
    if(tap&&e.timeStamp-tap.t<350&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<40){tap=null;const c=at(e.clientX,e.clientY);if(s>1.05)fit();else scale(2.5,...c)}else tap={t:e.timeStamp,x:e.clientX,y:e.clientY}};
  bx.addEventListener('wheel',e=>{e.preventDefault();scale(s*Math.exp(-e.deltaY/300),...at(e.clientX,e.clientY))},{passive:false});
  for(const t of['gesturestart','gesturechange'])bx.addEventListener(t,e=>e.preventDefault());
  addEventListener('resize',()=>$('zoom').open&&fit());
  $('zoom').onclose=()=>{im.removeAttribute('src');pt.clear();tap=null};$('zoomx').onclick=()=>$('zoom').close();
  $('zoom').onkeydown=e=>{if(e.key==='+')scale(s*1.4,0,0);if(e.key==='-')scale(s/1.4,0,0)};
  const o={async show(u,fid){o.id=fid;$('zoomturn').hidden=!fid;im.style.visibility='hidden';im.src=u;if(!$('zoom').open)$('zoom').showModal();await im.decode();im.style.visibility='';fit()}};return o;
})();
$('zoomturn').onclick=()=>turnShown($('zoomturn'),zoomer.id);
const isPdf=b=>new TextDecoder('latin1').decode(b.slice(0,1024)).includes('%PDF-');
function take(list,where){
  const d=draft;$('fileerr').textContent='';
  run($('save'),async()=>{const msg=[];$('save').textContent='Leyendo…';
    try{for(const f of list){
      if(f.size>MAXMB*1048576){msg.push(`${f.name} pasa de ${MAXMB} MB.`);continue}
      try{const b=await limit(f.arrayBuffer(),30000);if(d!==draft)return;
        if(isPdf(b)){const id=rid();d.added.set(id,b);d.files.push({id,name:f.name});continue}
        const s=where||(!sideOf('front')?'front':!sideOf('back')?'back':null);
        if(!s){msg.push('Ya tienes las dos caras. Quita una para cambiarla.');break}
        let j;try{j=await shrink(f)}catch{msg.push(`Solo fotos o PDF. No se ha podido leer ${f.name}.`);continue}
        if(d!==draft)return;const r=await cropper(j);if(d!==draft)return;if(r?.quad)setSide(s,r.buf,{quad:r.quad,srcBuf:r.src});else setSide(s,r?r.src:j);files()
      }catch{msg.push(`No se ha podido leer ${f.name}.`)}}
    }finally{$('save').textContent='Guardar'}
    if(d!==draft)return;files();$('fileerr').textContent=msg.join(' ')},'No se ha podido leer el archivo.');
}
async function run(btn,fn,msg){if(busy)return;busy=true;btn.disabled=true;$('editerr').textContent='';try{await fn()}catch(e){$('editerr').textContent=e?.name==='QuotaExceededError'?'No queda espacio en el móvil.':msg}finally{busy=false;btn.disabled=false}}
async function save(){
  const d=draft,{added,id,o}=d,p={id,o,c:+(document.querySelector('#colours input:checked')?.value??d.c??auto(d)),files:d.files,name:$('f-name').value.trim(),group:$('f-group').value,country:$('f-country').value,num:$('f-num').value.trim(),exp:$('f-never').checked?'':$('f-exp').value,never:$('f-never').checked,where:$('f-where').value.trim(),notes:$('f-notes').value.trim()};
  if(!p.name){$('editerr').textContent='Ponle un nombre.';return}
  const old=papers.find(x=>x.id===id),keep=p.files.flatMap(refs),gone=(old?.files||[]).flatMap(refs).filter(i=>!keep.includes(i));
  await tx(['papers','files'],'readwrite',t=>{for(const i of keep)if(added.has(i))t.objectStore('files').put(added.get(i),i);for(const i of gone)t.objectStore('files').delete(i);t.objectStore('papers').put(p)});
  papers=old?papers.map(x=>x.id===id?p:x):[...papers,p];render();toast('Guardado');navigator.storage?.persist?.().catch(()=>{});if(d===draft){$('edit').close();openPaper(id)}
}
for(const[i,n]of[['find','find'],['add','plus'],['cancel','x'],['zoomx','x']])$(i).innerHTML=icon(n);
for(const i of['cropturn','zoomturn'])$(i).innerHTML=icon('turn')+'Girar';
for(const[i,n]of[['l-cam','cam'],['l-img','img'],['l-pdf','pdf']])$(i).insertAdjacentHTML('afterbegin',icon(n));
for(const i of['f-cam','f-img','f-pdf','f-side'])$(i).onchange=e=>{const l=[...e.target.files];e.target.value='';if(l.length&&draft)take(l,i==='f-side'?side:null)};
$('sides').onclick=e=>{const b=e.target.closest('button');if(!b||busy)return;
  if(b.dataset.side){side=b.dataset.side;if(sideOf(side))run($('save'),()=>reframe(b.dataset.side),'No se ha podido abrir la foto.');else $('f-side').click()}
  else if(b.dataset.rm)drop(b.dataset.rm);
  else if(b.dataset.turn)run($('save'),()=>turn(b.dataset.turn),'No se ha podido girar la foto.')};
const drop=id=>{const f=draft.files.find(x=>x.id===id);if(f)forget(f);draft.files=draft.files.filter(x=>x!==f);files()};
$('files').onclick=e=>{const b=e.target.closest('[data-rm]');if(b&&!busy)drop(b.dataset.rm)};
$('editf').onsubmit=e=>{e.preventDefault();if(busy)return;$('save').textContent='Guardando…';run($('save'),save,'No se ha podido guardar.').finally(()=>$('save').textContent='Guardar')};
$('edit').onclose=()=>{for(const u of draft?.urls.values()||[])URL.revokeObjectURL(u);draft=null;$('sides').innerHTML=''};
$('del').onclick=()=>{const b=$('del');if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Pulsa otra vez para borrarlo';return}
  run(b,async()=>{const p=papers.find(x=>x.id===draft.id);await tx(['papers','files'],'readwrite',t=>{t.objectStore('papers').delete(p.id);for(const i of p.files.flatMap(refs))t.objectStore('files').delete(i)});papers=papers.filter(x=>x!==p);$('edit').close();$('view').close();render();toast('Papel borrado')},'No se ha podido borrar.')};
$('cancel').onclick=()=>$('edit').close();
$('f-never').onchange=e=>$('f-exp').disabled=e.target.checked;
$('view').onclose=closeView;
$('viewin').onclick=e=>{const k=e.target.closest('.pdf canvas');if(k){if(k.width)k.toBlob(q=>{if(!q)return;const u=URL.createObjectURL(q);cleanup.push(()=>URL.revokeObjectURL(u));zoomer.show(u,null)},'image/png');return}const b=e.target.closest('button');if(!b)return;if(b.dataset.img){const s=b.querySelector('img')?.src;if(s)zoomer.show(s,b.dataset.img)}else if(b.dataset.share)share(b.dataset.share);else if(b.dataset.turnf)turnShown(b,b.dataset.turnf);else if(b.dataset.a==='back')$('view').close();else openEdit(papers.find(p=>p.id===cur))};
$('sort').onclick=()=>setSort(!sorting);
$('list').onclick=e=>{const m=e.target.closest('[data-move]');if(m){const id=m.closest('[data-row]').dataset.row,d=+m.dataset.move;place(id,byOrder().findIndex(p=>p.id===id)+d);const r=$('list').querySelector(`[data-row="${id}"]`),k=r.querySelector(`[data-move="${d}"]`);(k.disabled?r.querySelector('[data-move]:not(:disabled)'):k)?.focus({preventScroll:true});return}const b=e.target.closest('[data-id]');if(b)openPaper(b.dataset.id)};
$('find').onclick=()=>{const q=$('q');q.hidden=!q.hidden;$('find').setAttribute('aria-expanded',!q.hidden);if(q.hidden){q.value='';render()}else q.focus()};
$('q').oninput=render;$('add').onclick=()=>openEdit();
$('f-group').innerHTML=GROUPS.map(g=>`<option>${g}</option>`).join('');
document.addEventListener('visibilitychange',()=>{if(document.hidden||$('app').hidden)return;if(!grab)render();navigator.serviceWorker?.getRegistration().then(r=>r?.update()).catch(()=>{})});
/* Primera vez: fichas vacías */
async function seed(){
  const base=[['DNI',0],['Carnet de conducir',0],['Licencia de ciclismo',3],['Tarjeta Sanitaria Europea',1],['Carte Vitale',1],['Papeles de la moto',2],['Papeles del coche',2]].map(([name,g],i)=>({id:rid(),name,group:GROUPS[g],country:'',num:'',exp:'',never:false,where:'',notes:'',files:[],o:i,c:i}));
  await tx(['papers','meta'],'readwrite',t=>{for(const p of base)t.objectStore('papers').put(p);t.objectStore('meta').put(1,'seeded')});
}
async function start(){
  if('standalone' in navigator&&!navigator.standalone){$('install').hidden=false;return}
  $('app').hidden=false;
  try{if(!await tx(['meta'],'readonly',t=>t.objectStore('meta').get('seeded')))await seed();papers=await tx(['papers'],'readonly',t=>t.objectStore('papers').getAll());
    /* Viene de la versión 3: fija el orden y el color que ya se veían */
    if(papers.some(p=>!PAL[p.c])){const seen=[...papers].sort((a,b)=>(due(b)-due(a))||(due(a)?left(a)-left(b):a.o-b.o));papers=seen.map((p,o)=>({...p,o,c:PAL[p.c]?p.c:auto(p)}));await tx(['papers'],'readwrite',t=>{for(const p of papers)t.objectStore('papers').put(p)}).catch(()=>{})}
    render()}
  catch{$('none').textContent='No se han podido abrir tus papeles. Cierra la app y vuelve a abrirla con internet.';$('none').hidden=false}
  if(!('serviceWorker' in navigator)){$('net').textContent='Este navegador no permite usarla sin internet.';return}
  /* Versión nueva: se recarga sola si no hay nada abierto */
  if(navigator.serviceWorker.controller)navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!document.querySelector('dialog[open]')&&!sorting)location.reload()});
  try{await navigator.serviceWorker.register('sw.js');await navigator.serviceWorker.ready;const v=(await caches.keys()).find(k=>k.startsWith('papeles-'));$('net').textContent=`Lista para usar sin internet. Versión ${v?.slice(8)}.`}catch{$('net').textContent=navigator.serviceWorker.controller?'Lista para usar sin internet.':'Aún no funciona sin internet. Ábrela otra vez con conexión.'}
}
start();
