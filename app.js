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

/* Base de datos del dispositivo: fichas y PDF en la misma transacción */
const opened=new Promise((ok,no)=>{const r=indexedDB.open('mis-papeles',1);r.onupgradeneeded=()=>{r.result.createObjectStore('papers',{keyPath:'id'});r.result.createObjectStore('files');r.result.createObjectStore('meta')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
async function tx(stores,mode,fn){const db=await opened;return new Promise((ok,no)=>{const t=db.transaction(stores,mode);const r=fn(t);t.oncomplete=()=>ok(r?.result);t.onerror=t.onabort=()=>no(t.error)})}

let papers=[],cur=null,draft=null,busy=false,viewRun=0;
const toast=t=>{const e=$('toast');e.textContent=t;e.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>e.hidden=true,2600)};

function render(){
  const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''),q=norm($('q').value.trim());
  const show=papers.filter(p=>norm([p.name,p.num,p.where,p.notes,p.country,p.group].join(' ')).includes(q)).sort((a,b)=>(due(b)-due(a))||(due(a)?left(a)-left(b):a.o-b.o));
  $('list').innerHTML=show.map(p=>`<button class="card g${Math.max(0,GROUPS.indexOf(p.group))}" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><span class="c">${esc(p.country)}</span><span class="${due(p)?'warn':''}">${esc(status(p))}</span><span>${p.files.length?p.files.length===1?'PDF':p.files.length+' PDF':'Sin PDF'}</span></button>`).join('');
  $('none').hidden=!!show.length;
}

let lib;
const pdfjs=()=>lib??=import('./pdf/pdf.min.mjs').then(m=>{m.GlobalWorkerOptions.workerSrc='./pdf/pdf.worker.min.mjs';return m}).catch(e=>{lib=null;throw e});
const getFile=id=>tx(['files'],'readonly',t=>t.objectStore('files').get(id));
async function openDoc(buf){return (await pdfjs()).getDocument({data:new Uint8Array(buf.slice(0)),wasmUrl:new URL('pdf/wasm/',location).href,standardFontDataUrl:new URL('pdf/standard_fonts/',location).href}).promise}
/* Solo se dibujan las páginas cercanas a la pantalla */
async function draw(box,buf,run){
  const doc=await openDoc(buf);if(run!==viewRun)return doc.loadingTask.destroy();
  const io=new IntersectionObserver(es=>es.forEach(async e=>{const c=e.target;
    if(!e.isIntersecting){if(c.done){c.width=c.height=0;c.done=false}return}
    if(c.done)return;c.done=true;
    const p=await doc.getPage(c.n),v=p.getViewport({scale:1}),s=Math.min(2600/Math.max(v.width,v.height),box.clientWidth*2.5*Math.min(devicePixelRatio,3)/v.width),w=p.getViewport({scale:s});
    if(!c.done)return;c.width=w.width;c.height=w.height;await p.render({canvas:c,viewport:w}).promise}),{root:$('view'),rootMargin:'800px'});
  for(let i=1;i<=doc.numPages;i++){const c=document.createElement('canvas'),v=(await doc.getPage(i)).getViewport({scale:1});if(run!==viewRun)break;c.n=i;c.style.aspectRatio=v.width+'/'+v.height;c.setAttribute('role','img');c.setAttribute('aria-label','Página '+i+' de '+doc.numPages);box.append(c);io.observe(c)}
  cleanup.push(()=>{io.disconnect();doc.loadingTask.destroy()});
}
let cleanup=[];
const closeView=()=>{viewRun++;cleanup.splice(0).forEach(f=>f());$('viewin').innerHTML=''};
async function openPaper(id){
  const p=papers.find(x=>x.id===id);if(!p)return;closeView();const run=viewRun;cur=id;
  const row=(t,v)=>v?`<div><dt>${t}</dt><dd>${esc(v)}</dd></div>`:'';
  $('viewin').innerHTML=`<div class="bar"><button data-a="back">Volver</button><button data-a="edit">Editar</button></div><h2>${esc(p.name)}</h2><p>${esc(status(p))}</p>
${p.files.map(f=>`<section class="pages" data-file="${esc(f.id)}"><div class="doc"><span>${esc(f.name)}</span><button class="quiet" data-share="${esc(f.id)}">Compartir</button></div></section>`).join('')||'<div class="empty"><p>Todavía no hay ningún PDF. En la app Archivos del iPhone puedes crear uno con Escanear documentos.</p><button class="main" data-a="edit">Añadir PDF</button></div>'}
<dl>${row('Número',p.num)}${row('País',p.country)}${row('Dónde está el original',p.where)}${row('Notas',p.notes)}</dl>`;
  if(!$('view').open)$('view').showModal();$('view').scrollTop=0;
  for(const box of $('viewin').querySelectorAll('[data-file]')){
    try{const b=await getFile(box.dataset.file);if(run!==viewRun)return;if(!b)throw 0;await draw(box,b,run)}
    catch{if(run!==viewRun)return;const e=document.createElement('p');e.className='err';e.textContent='No se puede mostrar este PDF. Prueba a abrirlo con Compartir.';box.append(e)}
  }
}
async function share(id){
  const p=papers.find(x=>x.id===cur),f=p?.files.find(x=>x.id===id);if(!f)return;
  try{const file=new File([await getFile(id)],f.name,{type:'application/pdf'});
    if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file]});
    else{const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6e4)}
  }catch(e){if(e?.name!=='AbortError')toast('No se ha podido compartir')}
}
function openEdit(p){
  draft=p?{...p,files:[...p.files]}:{id:rid(),name:'',group:'Otros',country:'',num:'',exp:'',never:false,where:'',notes:'',files:[],o:Date.now()};draft.added=new Map();
  $('edith').textContent=p?'Editar papel':'Añadir papel';
  for(const k of['name','group','country','num','exp','where','notes'])$('f-'+k).value=draft[k];
  $('more').open=!!(p&&(p.num||p.country||p.where||p.notes));$('f-never').checked=draft.never;$('f-exp').disabled=draft.never;$('del').hidden=!p;$('del').textContent='Borrar papel';delete $('del').dataset.sure;$('editerr').textContent='';files();
  $('edit').showModal();$('edit').scrollTop=0;
}
const files=()=>$('files').innerHTML=draft.files.map(f=>`<li class="f"><span>${esc(f.name)}</span><button type="button" data-rm="${esc(f.id)}">Quitar</button></li>`).join('');
async function run(btn,fn,msg){if(busy)return;busy=true;btn.disabled=$('cancel').disabled=true;$('editerr').textContent='';try{await fn()}catch(e){$('editerr').textContent=e?.name==='QuotaExceededError'?'No queda espacio en el móvil.':msg}finally{busy=false;btn.disabled=$('cancel').disabled=false}}
async function save(){
  const{added,id,o}=draft,p={id,o,files:draft.files,name:$('f-name').value.trim(),group:$('f-group').value,country:$('f-country').value,num:$('f-num').value.trim(),exp:$('f-never').checked?'':$('f-exp').value,never:$('f-never').checked,where:$('f-where').value.trim(),notes:$('f-notes').value.trim()};
  if(!p.name){$('editerr').textContent='Ponle un nombre.';return}
  const old=papers.find(x=>x.id===id),gone=(old?.files||[]).filter(f=>!p.files.some(g=>g.id===f.id));
  await tx(['papers','files'],'readwrite',t=>{for(const f of p.files)if(added.has(f.id))t.objectStore('files').put(added.get(f.id),f.id);for(const f of gone)t.objectStore('files').delete(f.id);t.objectStore('papers').put(p)});
  papers=old?papers.map(x=>x.id===id?p:x):[...papers,p];$('edit').close();render();openPaper(id);toast('Guardado');navigator.storage?.persist?.().catch(()=>{});
}
$('f-pdf').onchange=e=>{const list=[...e.target.files],d=draft;e.target.value='';run($('save'),async()=>{const bad=[];
  for(const f of list){try{if(f.size>MAXMB*1048576)throw 0;const b=await f.arrayBuffer(),doc=await openDoc(b);await doc.loadingTask.destroy();const id=rid();d.added.set(id,b);d.files.push({id,name:f.name})}catch{bad.push(f.name)}}
  files();if(bad.length)$('editerr').textContent=`No se puede usar: ${bad.join(', ')}. Tiene que ser un PDF sin contraseña y de menos de ${MAXMB} MB.`},'No se ha podido leer el PDF.')};
$('files').onclick=e=>{const b=e.target.closest('[data-rm]');if(b&&!busy){draft.files=draft.files.filter(f=>f.id!==b.dataset.rm);draft.added.delete(b.dataset.rm);files()}};
$('editf').onsubmit=e=>{e.preventDefault();run($('save'),save,'No se ha podido guardar.')};
$('del').onclick=()=>{const b=$('del');if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Pulsa otra vez para borrarlo';return}
  run(b,async()=>{const p=papers.find(x=>x.id===draft.id);await tx(['papers','files'],'readwrite',t=>{t.objectStore('papers').delete(p.id);for(const f of p.files)t.objectStore('files').delete(f.id)});papers=papers.filter(x=>x!==p);$('edit').close();$('view').close();render();toast('Papel borrado')},'No se ha podido borrar.')};
$('cancel').onclick=()=>$('edit').close();$('edit').oncancel=e=>{if(busy)e.preventDefault()};
$('f-never').onchange=e=>$('f-exp').disabled=e.target.checked;
$('view').onclose=closeView;$('viewin').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.share)share(b.dataset.share);else if(b.dataset.a==='back')$('view').close();else openEdit(papers.find(p=>p.id===cur))};
$('list').onclick=e=>{const b=e.target.closest('[data-id]');if(b)openPaper(b.dataset.id)};
$('q').oninput=render;$('add').onclick=()=>openEdit();
$('f-group').innerHTML=GROUPS.map(g=>`<option>${g}</option>`).join('');
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('app').hidden)render()});

/* Primera vez: fichas vacías y un documento inventado */
async function seed(){
  const base=[['DNI',0],['Carnet de conducir',0],['Licencia de ciclismo',3],['Tarjeta Sanitaria Europea',1],['Carte Vitale',1],['Papeles de la moto',2],['Papeles del coche',2]].map(([name,g],i)=>({id:rid(),name,group:GROUPS[g],country:'',num:'',exp:'',never:false,where:'',notes:'',files:[],o:i}));
  const r=await fetch('ejemplo.pdf');if(!r.ok)throw 0;const buf=await r.arrayBuffer(),d=new Date();d.setDate(d.getDate()+45);const fid=rid();
  base.push({id:rid(),name:'Documento de ejemplo',group:'Otros',country:'',num:'EJ-000000',exp:iso(d),never:false,where:'Es inventado, puedes borrarlo',notes:'',files:[{id:fid,name:'ejemplo.pdf'}],o:-1});
  await tx(['papers','files','meta'],'readwrite',t=>{t.objectStore('files').put(buf,fid);for(const p of base)t.objectStore('papers').put(p);t.objectStore('meta').put(1,'seeded')});
}
async function start(){
  if('standalone' in navigator&&!navigator.standalone){$('install').hidden=false;return}
  $('app').hidden=false;
  try{if(!await tx(['meta'],'readonly',t=>t.objectStore('meta').get('seeded')))await seed();papers=await tx(['papers'],'readonly',t=>t.objectStore('papers').getAll());render()}
  catch{$('none').textContent='No se han podido abrir tus papeles. Cierra la app y vuelve a abrirla con internet.';$('none').hidden=false}
  if(!('serviceWorker' in navigator)){$('net').textContent='Este navegador no permite usarla sin internet.';return}
  try{await navigator.serviceWorker.register('sw.js');await navigator.serviceWorker.ready;$('net').textContent='Lista para usar sin internet.'}catch{$('net').textContent=navigator.serviceWorker.controller?'Lista para usar sin internet.':'Aún no funciona sin internet. Ábrela otra vez con conexión.'}
}
start();
