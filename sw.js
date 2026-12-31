/* Sube la versión en cada cambio para que el móvil lo reciba */
const V='papeles-4';
const FILES=[
"./",
"app.css",
"app.js",
"icon-180.png",
"icon-192.png",
"icon-512.png",
"manifest.webmanifest",
"pdf/pdf.min.mjs",
"pdf/pdf.worker.min.mjs",
"pdf/standard_fonts/FoxitDingbats.pfb",
"pdf/standard_fonts/FoxitFixed.pfb",
"pdf/standard_fonts/FoxitFixedBold.pfb",
"pdf/standard_fonts/FoxitFixedBoldItalic.pfb",
"pdf/standard_fonts/FoxitFixedItalic.pfb",
"pdf/standard_fonts/FoxitSerif.pfb",
"pdf/standard_fonts/FoxitSerifBold.pfb",
"pdf/standard_fonts/FoxitSerifBoldItalic.pfb",
"pdf/standard_fonts/FoxitSerifItalic.pfb",
"pdf/standard_fonts/FoxitSymbol.pfb",
"pdf/standard_fonts/LiberationSans-Bold.ttf",
"pdf/standard_fonts/LiberationSans-BoldItalic.ttf",
"pdf/standard_fonts/LiberationSans-Italic.ttf",
"pdf/standard_fonts/LiberationSans-Regular.ttf",
"pdf/wasm/jbig2.wasm",
"pdf/wasm/jbig2_nowasm_fallback.js",
"pdf/wasm/openjpeg.wasm",
"pdf/wasm/openjpeg_nowasm_fallback.js",
"pdf/wasm/qcms_bg.wasm",
"pdf/wasm/quickjs-eval.js",
"pdf/wasm/quickjs-eval.wasm"
];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('papeles-')&&x!==V).map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
e.respondWith(caches.open(V).then(async c=>await c.match(e.request.mode==='navigate'?'./':e.request,{ignoreSearch:true})||fetch(e.request)))});
