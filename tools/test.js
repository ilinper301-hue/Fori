#!/usr/bin/env node
/* Prueba rápida de Fori: arranca la app, dibuja, abre todas las herramientas y comprueba que no hay errores.
   Uso: node tools/test.js (FORI_SOLO=fondos, FORI_SOLO=formas, FORI_SOLO=copia, FORI_SOLO=android, FORI_SOLO=capa, FORI_SOLO=paginas o FORI_SOLO=vista para correr solo esas pruebas)   (necesita Playwright; primero genera index.html con python3 tools/build.py) */
const http=require('http'),fs=require('fs'),path=require('path');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'..');
const TYPES={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff':'font/woff','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{
  let f=path.join(ROOT,decodeURIComponent(req.url.split('?')[0]));
  if(f.endsWith('/'))f+='index.html';
  fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);res.end();return}res.writeHead(200,{'Content-Type':TYPES[path.extname(f)]||'application/octet-stream'});res.end(d)});
});
// Lee la pizarra guardada (índice 'board2' + un registro por página) con la forma {cur,ids,old,pages}
const readBoard=p=>p.evaluate(()=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{
  const st=q.result.transaction('kv').objectStore('kv'),g=st.get('board2');
  g.onsuccess=()=>{const d=g.result;if(!d||!d.ids.length)return r(null);const out={cur:d.cur,ids:d.ids,old:d.old,w:d.w,n:d.n,pages:[]};let n=d.ids.length;
    d.ids.forEach((id,i)=>{const pg=st.get('page:'+id);pg.onsuccess=()=>{out.pages[i]=pg.result||null;if(!--n)r(out)}})}}}));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fails=[];const ok=(c,m)=>{if(!c)fails.push(m);console.log((c?'  ✓ ':'  ✗ ')+m)};
/* Pruebas de la pizarra: lienzo lógico (nada se encoge ni se mueve al cambiar de tamaño) y borrado real */
async function pizarra(b,url){
  console.log('\nPizarra');
  const ctx=await b.newContext({viewport:{width:1920,height:1080}});
  const p=await ctx.newPage();
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.goto(url);await p.waitForTimeout(800);
  const kv=k=>p.evaluate(k=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{const g=q.result.transaction('kv').objectStore('kv').get(k);g.onsuccess=()=>r(g.result)}}),k);
  const board=async()=>{await p.waitForTimeout(900);return readBoard(p)};
  const ends=s=>s.pts?[s.pts[0],s.pts[s.pts.length-1]]:[s.a,s.b];
  const near=(a,b,tol=.05)=>Math.abs(a.x-b.x)<=tol&&Math.abs(a.y-b.y)<=tol;
  const logical=(q,v)=>({x:(q.x-v.ox)/v.k,y:(q.y-v.oy)/v.k});
  const drag=async(x0,y0,x1,y1,steps=12)=>{await p.mouse.move(x0,y0);await p.mouse.down();await p.mouse.move(x1,y1,{steps});await p.mouse.up()};
  const tool=t=>p.click(`#left [data-tool=${t}]`);
  const view=async name=>{await p.click((await p.isVisible('#btnView'))?'#btnView':'#mini [data-pop=view]');await p.click(`#pop >> text=${name}`);await p.waitForTimeout(250)};
  const ink=(x,y)=>p.evaluate(([x,y])=>{const c=document.querySelector('#draw'),r=c.getBoundingClientRect(),d=window.devicePixelRatio||1;return c.getContext('2d').getImageData(Math.round((x-r.left)*d),Math.round((y-r.top)*d),1,1).data[3]},[x,y]);

  // 1. Cambiar de modo de pantalla muchas veces no encoge ni mueve lo dibujado
  await drag(1000,600,1400,800);
  let d=await board();const s0=d.pages[0].strokes[0],e0=ends(s0),L0=d.pages[0].size;
  await view('Mínima');
  d=await board();let pg=d.pages[0];
  ok(pg.size.w===L0.w&&pg.size.h===L0.h,'la página conserva su tamaño lógico al cambiar de modo');
  ok(near(logical(ends(pg.strokes[0])[0],pg.v),e0[0])&&near(logical(ends(pg.strokes[0])[1],pg.v),e0[1]),'en modo Mínima el trazo sigue en el mismo punto de la página');
  await view('Completa');
  for(let i=0;i<5;i++){await view('Mínima');await view('Completa')}
  d=await board();pg=d.pages[0];const e1=ends(pg.strokes[0]);
  ok(near(e1[0],e0[0])&&near(e1[1],e0[1])&&Math.abs(pg.strokes[0].size-s0.size)<.001,`tras 6 idas y vueltas el trazo está igual (${e1[0].x.toFixed(2)},${e1[0].y.toFixed(2)})`);
  // deshacer después de cambiar de tamaño devuelve las cosas a su sitio
  await tool('select');await drag(1200,700,1300,760,6);
  await view('Mínima');await p.click('#mini [aria-label=Deshacer]');await view('Completa');
  d=await board();ok(near(ends(d.pages[0].strokes[0])[0],e0[0],.1),'deshacer un movimiento después de cambiar de modo lo deja en su sitio');

  // 2. Borrado real: corta el trazo y no deja trazos «borrador»
  await p.click('#pageLbl');await p.click('#pop >> text=Página nueva');
  await tool('pen');await drag(600,300,1200,300,20);
  await tool('eraser');await drag(900,200,900,400,10);
  d=await board();let st=d.pages[1].strokes;
  ok(st.length===2&&st.every(s=>s.tool==='pen'),'el borrador parte el trazo en dos y no añade nada');
  const xs=st.map(s=>s.pts.map(q=>q.x)),izq=Math.max(...(Math.min(...xs[0])<Math.min(...xs[1])?xs[0]:xs[1])),der=Math.min(...(Math.min(...xs[0])<Math.min(...xs[1])?xs[1]:xs[0]));
  ok(der-izq>20&&der-izq<50,`el hueco mide lo que el borrador (${(der-izq).toFixed(1)} px)`);
  ok(await ink(900,300)===0&&await ink(700,300)>0&&await ink(1100,300)>0,'en pantalla falta justo el trozo borrado');
  await p.click('#btnUndo');d=await board();ok(d.pages[1].strokes.length===1,'deshacer recupera el trazo entero');
  await p.click('#btnRedo');d=await board();ok(d.pages[1].strokes.length===2,'rehacer vuelve a borrarlo');
  // mover uno de los trozos: lo borrado no se queda atrás tapando
  await tool('select');await drag(700,300,700,500,6);
  ok(await ink(700,500)>0&&await ink(700,300)===0,'al mover un trozo, se mueve entero');
  // pasar el borrador por un sitio vacío no cambia nada
  await tool('eraser');await drag(300,800,500,800,5);
  d=await board();ok(d.pages[1].strokes.length===2,'borrar en vacío no cambia la página');
  // formas: sin relleno se cortan; con relleno se borran enteras
  await p.click('#left [data-tool=shape]');await p.click('#pop [aria-label=Rectángulo]');await drag(1300,500,1600,700,6);
  await tool('eraser');await drag(1450,450,1450,560,8);
  d=await board();st=d.pages[1].strokes;
  ok(st.length===3&&st.every(s=>s.type==='free'),'una forma sin relleno se corta por donde pasa el borrador');
  ok(await ink(1450,500)===0&&await ink(1450,700)>0&&await ink(1300,600)>0,'el resto del rectángulo sigue dibujado');
  await p.click('#left [data-tool=shape]');await p.click('#pop >> text=Sin relleno');await p.click('#pop [aria-label=Círculo]');await drag(300,500,500,700,6);
  d=await board();ok(d.pages[1].strokes.length===4,'se dibuja un círculo con relleno');
  await tool('eraser');await drag(380,590,420,610,4);
  d=await board();ok(d.pages[1].strokes.length===3,'una forma con relleno se borra entera');
  await p.click('#left [data-tool=shape]');await p.click('#pop >> text=Con relleno');await p.mouse.click(1000,900);
  // texto: se borra entero
  await tool('text');await p.mouse.click(300,850);await p.keyboard.type('Hola');await tool('pen');
  d=await board();ok(d.pages[1].strokes.some(s=>s.type==='text'),'se escribe un texto');
  await tool('eraser');await drag(310,870,360,870,4);
  d=await board();ok(!d.pages[1].strokes.some(s=>s.type==='text'),'el texto se borra entero');

  // 3. Lección guardada en otro modo de pantalla: coordenadas lógicas, y al abrirla todo está en su sitio
  await p.click('#dock [aria-label="Página anterior"]');await view('Mínima');
  await p.click('#mini [data-pop=view]');await p.click('#pop >> text=Libre');await p.waitForTimeout(250);
  await p.keyboard.press('Escape');await p.waitForTimeout(250); // Escape en modo Libre vuelve a Completa
  await view('Mínima');
  // se guarda estando en Mínima (la vista no es 1:1): el menú Página no está, se usa el atajo del panel de lecciones al volver
  await view('Completa');
  await p.click('#pageLbl');await p.click('#pop >> text=Guardar como lección');await p.waitForTimeout(600);
  const les=await kv('lessons');const lp=les&&les[0]&&await kv('lesson:'+les[0].id);
  ok(!!lp&&lp.length===2&&near(ends(lp[0].strokes[0])[0],e0[0],.1)&&lp[0].v===undefined,'la lección guarda las coordenadas de la página, sin vista');

  // 4. Datos del formato anterior (sin vista), hechos en otra pantalla: se ven enteros, centrados y sin deformar
  await p.evaluate(()=>new Promise(r=>{__fori.BD.ready=false;const q=indexedDB.open('fori',1);q.onsuccess=()=>{const t=q.result.transaction('kv','readwrite');
    t.objectStore('kv').clear();t.objectStore('kv').put({cur:0,pages:[{bg:'grid',img:null,size:{w:1000,h:500},strokes:[{type:'free',tool:'pen',color:'ink',size:6,pts:[{x:100,y:100},{x:900,y:400}]}]}]},'board');t.oncomplete=()=>r()}}));
  await p.reload();await p.waitForTimeout(900);
  d=await board();pg=d.pages[0];
  const W=await p.evaluate(()=>document.querySelector('#stage').clientWidth),H=await p.evaluate(()=>document.querySelector('#stage').clientHeight),k=Math.min(W/1000,H/500);
  ok(pg.size.w===1000&&Math.abs(pg.v.k-k)<1e-6&&near(ends(pg.strokes[0])[0],{x:100*k+(W-1000*k)/2,y:100*k+(H-500*k)/2},.01),'una página hecha en otra pantalla se adapta centrada');
  ok(Math.abs(pg.strokes[0].size-6*k)<.01,'el grosor acompaña a la escala');
  await p.reload();await p.waitForTimeout(900);
  const d2=await board();
  ok(near(ends(d2.pages[0].strokes[0])[1],ends(pg.strokes[0])[1],.001),'recargar no mueve nada');

  // 5. Dos dedos a la vez: terminar un trazo no hace desaparecer el que otro sigue dibujando
  const cdp=await ctx.newCDPSession(p);
  const touch=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([id,x,y])=>({id,x,y}))});
  await p.click('#pageLbl');await p.click('#pop >> text=Página nueva');await tool('pen');
  await touch('touchStart',[[1,400,300]]);await touch('touchMove',[[1,500,300]]);await touch('touchMove',[[1,600,300]]);
  await touch('touchStart',[[1,600,300],[2,1200,600]]);await touch('touchMove',[[1,600,300],[2,1300,600]]);
  await touch('touchEnd',[[1,600,300]]);await p.waitForTimeout(100);
  ok(await ink(1250,600)>0,'el trazo del otro dedo sigue en pantalla');
  await touch('touchEnd',[]);
  ok(errs.length===0,'sin errores en la pizarra'+(errs.length?': '+errs.join(' | '):''));
  await ctx.close();
}
/* Pruebas del guardado: una página por registro, imágenes aparte, paso desde el formato anterior sin perder nada */
async function guardado(b,url){
  console.log('\nGuardado por página');
  const ctx=await b.newContext({viewport:{width:1920,height:1080}});
  const p=await ctx.newPage();
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.goto(url);await p.waitForTimeout(800);
  const drag=async(x0,y0,x1,y1,steps=8,pg=p)=>{await pg.mouse.move(x0,y0);await pg.mouse.down();await pg.mouse.move(x1,y1,{steps});await pg.mouse.up()};
  const board=async(pg=p)=>{await pg.waitForTimeout(900);return readBoard(pg)};
  const menu=async t=>{await p.click('#pageLbl');await p.click(`#pop >> text=${t}`);await p.waitForTimeout(150)};
  // lo que hay en el almacén: clave -> tipo ('blob:image/png', 'text', 'obj')
  const store=(pg=p)=>pg.evaluate(()=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{const st=q.result.transaction('kv').objectStore('kv'),a=st.getAllKeys(),v=st.getAll();
    v.onsuccess=()=>r(Object.fromEntries(a.result.map((k,i)=>[k,v.result[i] instanceof Blob?'blob:'+v.result[i].type:typeof v.result[i]==='string'?'text':'obj'])))}}));
  const put=(k,v,pg=p)=>pg.evaluate(([k,v])=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{const t=q.result.transaction('kv','readwrite');v===null?t.objectStore('kv').delete(k):t.objectStore('kv').put(v,k);t.oncomplete=()=>r()}}),[k,v]);
  const mem=(pg=p)=>pg.evaluate(()=>({cur:__fori.cur,pages:__fori.pages.map(q=>({id:q.id,strokes:q.strokes,bg:q.bg,img:q.img,size:q.size,v:q.v,ch:q.ch}))}));
  const imgs=o=>Object.keys(o).filter(k=>k.startsWith('img:'));
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  // imágenes de prueba (con ruido, para que pesen): PNG y JPEG
  const pic=type=>p.evaluate(type=>{const c=document.createElement('canvas');c.width=c.height=160;const x=c.getContext('2d'),d=x.createImageData(160,160);
    for(let i=0;i<d.data.length;i++)d.data[i]=i%4===3?255:Math.random()*256;x.putImageData(d,0,0);return c.toDataURL(type,.8)},type);
  const png=await pic('image/png'),jpg=await pic('image/jpeg');

  // 1. Cada página en su registro y la imagen aparte, como Blob
  await drag(600,400,900,500);
  await p.setInputFiles('input[type=file][accept="image/*"]:not([capture]):not(#bgFile)',{name:'foto.png',mimeType:'image/png',buffer:Buffer.from(png.split(',')[1],'base64')});
  await p.waitForTimeout(400);
  await menu('Página nueva');await p.click('#left [data-tool=pen]');await drag(500,300,700,350);
  let d=await board(),s=await store(),m0=await mem();
  const cmp=m=>m.pages.map(q=>[q.strokes,q.bg,q.img,q.size]);
  ok(d&&d.ids.length===2&&d.pages.every(Boolean)&&d.cur===1,'el índice tiene dos páginas, cada una con su registro');
  const im=d.pages[0].strokes.find(q=>q.type==='img');
  ok(!!im&&/^img:/.test(im.src)&&s[im.src]==='blob:image/png'&&imgs(s).length===1,'la imagen se guarda aparte, como Blob, y la página solo lleva la referencia');
  ok(!('board' in s),'no se escribe la clave del formato anterior');
  ok(m0.pages[0].strokes.find(q=>q.type==='img').src.startsWith('data:image/png;base64,'),'en memoria la imagen sigue siendo la de siempre');
  // escribir en la página 2 no reescribe la 1 ni la imagen
  await put('page:'+d.ids[0],{...d.pages[0],marca:1});
  await drag(500,500,700,550);
  d=await board();s=await store();
  ok(d.pages[0].marca===1&&d.pages[1].strokes.length===2&&imgs(s).length===1,'escribir en una página no reescribe las demás ni las imágenes');
  // recargar: todo vuelve igual, y la imagen es exactamente la misma
  m0=await mem();
  await p.reload();await p.waitForTimeout(900);
  const m1=await mem();
  ok(same(cmp(m1),cmp(m0))&&m1.pages[0].strokes.some(q=>q.type==='img'&&q.src.startsWith('data:image/png;base64,'))&&m1.cur===1,'al recargar la pizarra vuelve igual (páginas, trazos, imagen y página en la que se estaba)');
  // duplicar la página de la imagen no guarda la imagen otra vez
  await p.click('#dock [aria-label="Página anterior"]');await menu('Duplicar esta página');
  d=await board();s=await store();
  ok(d.ids.length===3&&imgs(s).length===1&&d.pages[1].strokes.some(q=>q.type==='img'&&q.src===im.src),'una imagen repetida se guarda una sola vez');
  // borrar la página quita su registro; deshacer lo vuelve a poner
  const gone=d.ids[1];
  await menu('Borrar esta página');d=await board();s=await store();
  ok(d.ids.length===2&&!('page:'+gone in s),'borrar una página borra su registro');
  await p.click('#toast button');d=await board();s=await store();
  ok(d.ids.length===3&&('page:'+gone in s)&&d.pages[1].strokes.some(q=>q.type==='img'),'deshacer el borrado la vuelve a guardar');
  // borrar todas las páginas a la vez: queda una vacía con el mismo fondo; deshacer devuelve las tres
  const antes=d.ids.slice(),cur0=(await mem()).cur;
  await menu('Borrar todas las páginas');d=await board();s=await store();
  ok(d.ids.length===1&&d.pages[0].strokes.length===0&&antes.every(i=>!('page:'+i in s)),'borrar todas deja una página vacía y quita los registros de las demás');
  await p.click('#toast button');d=await board();s=await store();
  ok(same(d.ids,antes)&&(await mem()).cur===cur0&&antes.every(i=>'page:'+i in s)&&d.pages[1].strokes.some(q=>q.type==='img'),'deshacer devuelve todas las páginas, en su sitio y guardadas');

  // 2. Lecciones: mismo formato de siempre (imagen dentro), y al abrirlas la pizarra se guarda bien
  await menu('Guardar como lección');await p.waitForTimeout(600);
  const kv=k=>p.evaluate(k=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{const g=q.result.transaction('kv').objectStore('kv').get(k);g.onsuccess=()=>r(g.result)}}),k);
  const les=await kv('lessons'),lp=les&&les[0]&&await kv('lesson:'+les[0].id);
  ok(!!lp&&lp.length===3&&lp[0].strokes.find(q=>q.type==='img').src===m0.pages[0].strokes.find(q=>q.type==='img').src&&lp[0].id===undefined,'la lección se guarda como antes, con la imagen dentro');

  // abrir la lección: páginas nuevas, la misma imagen (no se guarda otra vez) y al recargar sigue todo
  await menu('Mis lecciones');await p.click('.les-item >> text=Abrir');
  d=await board();s=await store();
  ok(d.ids.length===3&&!d.ids.includes(gone)&&imgs(s).length===1&&d.pages[0].strokes.some(q=>q.type==='img'&&q.src===im.src),'abrir una lección guarda sus páginas sin repetir la imagen');
  await p.reload();await p.waitForTimeout(900);
  ok(same(cmp(await mem()).map(q=>q[0].length),lp.map(q=>q.strokes.length)),'y al recargar la lección abierta sigue ahí');

  // 3. Paso desde el formato anterior: imagen de fondo, imagen insertada, ficha de Charta e imagen que no es base64
  const [W,H]=await p.evaluate(()=>[document.querySelector('#stage').clientWidth,document.querySelector('#stage').clientHeight]);
  const chCss=(k,n)=>k>=n?'':'.cs{visibility:hidden}'+(k>0?Array.from({length:k},(_,i)=>'.p'+i).join(',')+'{visibility:visible}':'');
  const chImg=ch=>'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(ch.svg.replace('/*PASOS*/',chCss(ch.k,ch.n))).replace(/[()']/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
  const ch={svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><style>/*PASOS*/</style><text x="10" y="40">2 + 3 =</text><text class="cs p0" x="150" y="40">5</text><text class="cs p1" x="10" y="90">(bien)</text>'+'<!--'+'x'.repeat(3000)+'-->'+'</svg>',n:2,k:1};
  const svgBg='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="red"/><!--'+'y'.repeat(3000)+'--></svg>');
  const trazo={type:'free',tool:'pen',color:'#e03131',size:6,pts:[{x:100,y:100},{x:400,y:300}]};
  const foto={type:'img',src:png,x:500,y:200,w:160,h:160};
  const viejo={cur:1,pages:[
    {bg:'grid',img:jpg,size:{w:W,h:H},v:{k:1,ox:0,oy:0},ch:null,strokes:[foto,trazo]},
    {bg:'plain',img:chImg(ch),size:{w:W,h:H},v:{k:1,ox:0,oy:0},ch,strokes:[trazo]},
    {bg:'dots',img:svgBg,size:{w:W,h:H},v:{k:1,ox:0,oy:0},ch:null,strokes:[{...foto,x:50},{type:'text',x:300,y:300,text:'Hola',fs:48,color:'ink'}]}]};
  const limpio=m=>m.pages.map(q=>({bg:q.bg,img:q.img,size:q.size,v:q.v,ch:q.ch,strokes:q.strokes}));
  await p.evaluate(v=>new Promise(r=>{__fori.BD.ready=false;const q=indexedDB.open('fori',1);q.onsuccess=()=>{const t=q.result.transaction('kv','readwrite');
    t.objectStore('kv').clear();t.objectStore('kv').put(v,'board');t.oncomplete=()=>r()}}),viejo);
  await p.reload();await p.waitForTimeout(900);
  let m=await mem();
  ok(same(limpio(m),viejo.pages)&&m.cur===1,'la pizarra del formato anterior se abre igual, sin perder nada');
  d=await board();s=await store();
  ok(d&&d.ids.length===3&&d.pages.every(Boolean)&&typeof d.old==='number','se pasa al formato nuevo en el primer guardado');
  ok(s.board==='obj','la pizarra antigua se conserva de momento como copia de seguridad');
  ok(/^img:/.test(d.pages[0].img)&&s[d.pages[0].img]==='blob:image/jpeg'&&imgs(s).length===2&&d.pages[0].strokes[0].src===d.pages[2].strokes[0].src,'el fondo y la imagen pasan a Blob (la imagen repetida, una sola vez)');
  ok(d.pages[1].img==='ch:'&&d.pages[1].ch.k===1,'la ficha de Charta no se guarda dos veces: se regenera a partir de sus datos');
  ok(d.pages[2].img===svgBg,'una imagen que no es base64 se queda tal cual dentro de la página');
  await p.reload();await p.waitForTimeout(900);m=await mem();
  ok(same(limpio(m),viejo.pages)&&m.cur===1,'al recargar ya desde el formato nuevo todo sigue igual');
  // la barra Solución sigue funcionando y se guarda el paso
  await p.click('#chbar [aria-label="Mostrar el paso siguiente"]');
  d=await board();ok(d.pages[1].ch.k===2&&d.pages[1].img==='ch:','el paso de la solución se guarda');
  await p.reload();await p.waitForTimeout(900);m=await mem();
  ok(m.pages[1].img===chImg({...ch,k:2})&&same(limpio(m)[0],viejo.pages[0]),'y al recargar la ficha sale con ese paso');

  // 4. Limpieza al arrancar: lo que ya no usa nadie se borra; lo demás, no. La copia antigua se borra pasada una semana
  d=await board();
  await p.evaluate(()=>{__fori.BD.ready=false});
  await put('page:huerfana',{strokes:[],bg:'plain'});await put('img:huerfana','data:image/png;base64,AAAA');
  await p.reload();await p.waitForTimeout(6500);s=await store();
  ok(!('page:huerfana' in s)&&!('img:huerfana' in s)&&imgs(s).length===2&&d.ids.every(id=>'page:'+id in s)&&s.board==='obj','la limpieza borra solo lo que no se usa');
  await p.evaluate(()=>{__fori.BD.ready=false});
  d=await board();
  await p.evaluate(()=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{const t=q.result.transaction('kv','readwrite'),st=t.objectStore('kv'),g=st.get('board2');
    g.onsuccess=()=>st.put({...g.result,old:Date.now()-8*864e5},'board2');t.oncomplete=()=>r()}}));
  await p.reload();await p.waitForTimeout(6500);s=await store();d=await board();
  ok(!('board' in s)&&d.old===null&&d.ids.length===3&&imgs(s).length===2,'pasada una semana se borra la copia antigua y nada más');
  await p.reload();await p.waitForTimeout(900);m=await mem();
  ok(same(limpio(m)[0],viejo.pages[0])&&same(limpio(m)[2],viejo.pages[2]),'después de la limpieza la pizarra sigue entera');

  // 5. Dos ventanas de Fori a la vez: vale lo de la última que guarda, entero (páginas e imágenes)
  const p2=await ctx.newPage();p2.on('pageerror',e=>errs.push(e.message));
  await p2.goto(url);await p2.waitForTimeout(900);
  await p2.click('#pageLbl');await p2.click('#pop >> text=Borrar esta página');await p2.waitForTimeout(1000); // la otra ventana borra la ficha
  const d2=await board(p2);
  await put(d.pages[0].img,null); // como si la otra ventana hubiera limpiado una imagen que esta todavía usa
  await p.bringToFront();await p.click('#dock [aria-label="Página siguiente"]');await p.click('#left [data-tool=pen]');await drag(900,600,1100,700);
  d=await board();s=await store();
  ok(d2.ids.length===2&&d.ids.length===3&&d.pages.every(Boolean)&&d.pages[0].img in s&&d.pages[0].strokes[0].src in s,'si otra ventana ha guardado, esta lo vuelve a escribir todo');
  await p2.close();
  await p.reload();await p.waitForTimeout(900);m=await mem();
  ok(same(limpio(m)[0],viejo.pages[0])&&m.pages.length===3&&m.pages[2].strokes.length===3,'y al recargar está todo, con la imagen');

  // 6. Si un guardado falla, no se pierde nada: lo guardado queda como estaba y se reintenta
  d=await board();
  await p.evaluate(()=>{const o=IDBObjectStore.prototype.put;let n=0;IDBObjectStore.prototype.put=function(...a){if(n++<1)throw new DOMException('lleno','QuotaExceededError');return o.apply(this,a)}});
  await drag(900,800,1100,850);
  let mid=await board();
  ok(same(mid,d),'tras un guardado fallido, lo guardado sigue como estaba');
  await p.waitForTimeout(3500);d=await board();
  ok(d.pages[2].strokes.length===4&&await p.evaluate(()=>__fori.BD.fails===0&&!__fori.BD.pend),'el reintento lo guarda');
  // fallo al terminar la transacción (por ejemplo, almacenamiento lleno): se cancela entera y el reintento lo escribe todo
  await p.evaluate(()=>{const o=IDBDatabase.prototype.transaction;let n=0;IDBDatabase.prototype.transaction=function(...a){const t=o.apply(this,a);
    if(a[1]==='readwrite'&&n++<1){const q=t.objectStore('kv').get('nada');q.onsuccess=()=>t.abort()}return t}});
  await drag(900,900,1100,950);
  mid=await board();
  ok(same(mid,d),'si la transacción se cancela, no queda nada a medias');
  await p.waitForTimeout(3500);d=await board();s=await store();
  ok(d.pages[2].strokes.length===5&&d.pages.every(Boolean)&&await p.evaluate(()=>__fori.BD.fails===0&&!__fori.BD.pend),'el reintento lo vuelve a escribir todo');
  ok(s[d.pages[0].img]==='text','en ese reintento las imágenes van como texto, por si el navegador no admite Blob');
  await p.reload();await p.waitForTimeout(900);m=await mem();
  ok(same(limpio(m)[0],viejo.pages[0])&&m.pages[2].strokes.length===5,'y se leen igual de bien');
  ok(errs.length===0,'sin errores en el guardado'+(errs.length?': '+errs.join(' | '):''));
  await ctx.close();
}
/* Registro de herramientas: la barra derecha, el menú Matemáticas, la bandeja y «Reiniciar» salen del registro (REG.tools) */
async function registro(b,url){
  console.log('\nRegistro de herramientas');
  const ctx=await b.newContext({viewport:{width:1920,height:1080}});
  const p=await ctx.newPage();
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(url);await p.waitForTimeout(800);
  const MATES={'Regla':'ruler','Transportador':'prot','Base 10':'b10','Reloj':'clock'};
  const mates=async l=>{await p.click('#btnTools');await p.click(`#pop [data-tid=${MATES[l]}]`);await p.waitForTimeout(80)};
  const wc=()=>p.evaluate(()=>[...document.querySelectorAll('.win')].pop().style.getPropertyValue('--wc'));
  const n=sel=>p.locator(sel).count();

  // 1. Lo que hay apuntado está completo
  const reg=await p.evaluate(()=>__fori.REG.tools.map(t=>({id:t.id,group:t.group,icon:t.icon,label:t.label,hidden:!!t.hidden,hace:typeof(t.build||t.run),ico:!!t.hidden||!!document.querySelector('#i-'+t.icon)})));
  ok(reg.length>=24&&new Set(reg.map(t=>t.id)).size===reg.length,`hay ${reg.length} herramientas apuntadas y ninguna repetida`);
  ok(reg.every(t=>t.id&&['aula','apoyo','mates'].includes(t.group)&&t.hace==='function'&&(t.hidden||(t.icon&&t.label))),'cada una tiene id, grupo, icono, texto y algo que hacer');
  ok(reg.every(t=>t.ico),'todos sus iconos existen'+(reg.every(t=>t.ico)?'':': '+reg.filter(t=>!t.ico).map(t=>t.id).join()));

  // 2. Quien usa la pizarra ve lo de siempre: mismos botones, mismo orden
  const rail=await p.$$eval('#right > *',es=>es.map(e=>e.className==='sep'?'|':(e.dataset.win||'-')+':'+e.textContent.trim()).join(' '));
  ok(rail==='picker:Elegir groups:Grupos roles:Encargados sched:Horario asam:Asamblea sema:Semáforo timer:Tiempo noise:Ruido score:Puntos | spot:Foco -:Nota -:Herramientas','la barra derecha tiene los botones de siempre, en su orden, y al final el del cajón');
  await p.click('#btnTools');
  const menu=await p.$$eval('#pop .popsep.grp, #pop .tile',es=>es.map(e=>e.classList.contains('tile')?e.textContent.trim():'['+e.textContent.trim()+']').join(', '));await p.mouse.click(600,600);
  ok(menu==='[Aula], Elegir, Grupos, Encargados, Horario, Asamblea, Semáforo, Tiempo, Ruido, Puntos, [Apoyo], Foco, Nota, [Matemáticas], Base 10, Reloj, Regla, Dinero, Regletas, Tangram, Transportador, Recta numérica, Fracciones, Tabla del 100, Dados, Geoplano','el cajón tiene todas las herramientas por grupos, en su orden');

  // 3. El color de la ventana sale del grupo
  await p.click('#right [data-win=timer]');const cAula=await wc();await p.click('#right [data-win=timer]');
  await mates('Reloj');const cMates=await wc();await mates('Reloj');
  await p.click('#pageLbl');await p.click('#pop >> text=Mis lecciones');const cOtra=await wc();await p.click('.win .x[aria-label=Cerrar]');
  ok(cAula==='var(--yellow)'&&cMates==='var(--coral)'&&cOtra==='var(--teal)','ventanas del aula en amarillo, de matemáticas en coral y el resto en verde');

  // 4. Los pictogramas sustituyen a encargados y horario sin duplicar el botón
  await p.click('#right [data-win=roles]');const conP=await n('.win .rrow.p');await p.click('#right [data-win=roles]');
  ok(conP>0&&reg.filter(t=>t.id==='roles'||t.id==='sched').length===2,'encargados se abre en su versión con pictogramas');

  // 5. Bandeja: regla y transportador se esconden y vuelven; una ventana se minimiza
  await mates('Regla');await mates('Transportador');await mates('Base 10');
  ok(await n('#tray button')===3&&await n('.ruler')===1&&await n('.prot')===1,'la bandeja muestra las tres herramientas de matemáticas abiertas');
  ok((await p.$$eval('#tray button',bs=>bs.map(b=>b.textContent.trim()).join())==='Base 10,Regla,Transportador'),'en el orden del menú');
  await p.locator('#tray button',{hasText:'Regla'}).click();
  ok(await p.isHidden('.ruler')&&await p.isVisible('.prot'),'un toque en la bandeja esconde la regla');
  await p.locator('#tray button',{hasText:'Regla'}).click();
  await p.locator('#tray button',{hasText:'Base 10'}).click();
  ok(await p.isVisible('.ruler')&&await p.isHidden('.win'),'otro toque la devuelve; y la ventana de Base 10 se minimiza');
  await p.locator('#tray button',{hasText:'Base 10'}).click();
  await p.click('.ruler [aria-label="Ajustes de la regla"]');
  ok(await wc()==='var(--coral)'&&await n('#tray button')===3,'los ajustes de la regla son una ventana de matemáticas sin botón propio');

  // 6. «Reiniciar» quita todo lo que cada herramienta ha puesto
  await p.locator('#right button',{hasText:'Nota'}).click();await p.locator('#right button',{hasText:'Nota'}).click();
  await p.click('#right [data-win=picker]');await p.click('#right [data-win=spot]');
  ok(await n('.note')===2&&await p.isVisible('#spot')&&await p.evaluate(()=>document.querySelector('#right [data-win=spot]').classList.contains('on')),'notas y foco puestos (el botón del foco queda marcado)');
  await p.locator('#dock button',{hasText:'Reiniciar'}).dispatchEvent('click');await p.waitForTimeout(150);
  ok(await n('.win')===0&&await n('.ruler')===0&&await n('.prot')===0&&await n('.note')===0&&await p.isHidden('#spot')&&await p.isHidden('#tray')&&await n('[data-win].on')===0,'«Reiniciar» lo quita todo: ventanas, regla, transportador, notas y foco');

  // 7. Lo que depende de la página se actualiza al cambiar de página (sin parchear updatePageUI)
  await p.click('#dock [data-pop=bg]');await p.click('#pop >> text=Cuadrícula');
  await p.click('#pageLbl');await p.click('#pop >> text=Página nueva');
  await p.click('#dock [data-pop=bg]');await p.click('#pop >> text=Puntos');
  const b2=await p.textContent('#bgBtn');
  await p.click('#dock [aria-label="Página anterior"]');
  ok(/Puntos/.test(b2)&&/Cuadrícula/.test(await p.textContent('#bgBtn'))&&(await p.textContent('#pageLbl')).includes('1/2'),'la etiqueta del fondo sigue a la página');
  ok(await p.isHidden('#chbar'),'la barra Solución no aparece en páginas que no son de Charta');
  // cambiar de clase vuelve a abrir las ventanas que dependen de los alumnos
  await p.evaluate(()=>{const k='fori-v1',s=JSON.parse(localStorage.getItem(k));s.classes=[{name:'A',students:['Ana','Luis'],roles:['Luz'],offset:0},{name:'B',students:['Eva','Hugo'],roles:['Agua'],offset:0}];s.cls=0;s.students=s.classes[0].students;s.roles=s.classes[0].roles;localStorage.setItem(k,JSON.stringify(s))});
  await p.reload();await p.waitForTimeout(800);
  await p.click('#right [data-win=roles]');await p.click('#clsChip');await p.click('#pop >> text=B');await p.waitForTimeout(100);
  ok(await n('.win')===1&&(await p.textContent('.win .body')).includes('Agua')&&(await p.textContent('.win .body')).includes('Eva'),'al cambiar de clase, la ventana de encargados se vuelve a abrir con la clase nueva');
  ok(errs.length===0,'sin errores en el registro'+(errs.length?': '+errs.join(' | '):''));
  await ctx.close();
}
/* Pantallas pequeñas y cajón de herramientas: en ningún tamaño se corta nada, y las favoritas se eligen con pulsación larga */
async function pantallas(b,url){
  console.log('\nPantallas pequeñas y cajón');
  const errs=[];
  // abre Fori en una pantalla de w×h; «ini» son ajustes guardados de antes (solo se ponen la primera vez, no al recargar)
  const abrir=async(w,h,ini)=>{
    const ctx=await b.newContext({viewport:{width:w,height:h}});const p=await ctx.newPage();p.on('pageerror',e=>errs.push(`${w}x${h}: ${e.message}`));
    if(ini)await p.addInitScript(x=>{if(!sessionStorage.getItem('ini')){sessionStorage.setItem('ini','1');localStorage.setItem('fori-v1',JSON.stringify(x))}},ini);
    await p.goto(url);await p.waitForTimeout(700);return p};
  // cómo ha quedado colocada la interfaz: qué botones se salen de su barra o de la pantalla, favoritas a la vista, tamaño de la pizarra
  const est=p=>p.evaluate(()=>{const q=s=>document.querySelector(s),R=e=>e.getBoundingClientRect(),st=R(q('#stage'));const sj=q('#subject');sj.style.display='inline-block';sj.textContent='Ahora: Conocimiento del Medio'; /* peor caso: con clase en curso la barra de arriba lleva también la asignatura */
    const cut=sel=>{const c=q(sel);if(getComputedStyle(c).display==='none')return null;const cr=R(c);
      return [...c.querySelectorAll('button,.sw')].filter(e=>{const r=R(e);return r.width&&r.height&&(r.right>Math.min(innerWidth,cr.right)+1||r.bottom>Math.min(innerHeight,cr.bottom)+1||r.left<cr.left-1||r.top<cr.top-1)}).map(e=>e.textContent.trim()||e.getAttribute('aria-label')||e.title||e.className)};
    const vis=s=>[...document.querySelectorAll(s)].filter(e=>e.getBoundingClientRect().width>0);
    return {lay:document.body.dataset.lay,w:Math.round(st.width),h:Math.round(st.height),izq:cut('#left'),der:cut('#right'),abajo:cut('#dock'),arriba:cut('#top'),
      favs:vis('#right [data-fav]').map(e=>e.dataset.fav),sz:vis('#left .sz').length,szc:vis('#left .szc').length,rec:vis('#recent .sw').length,rot:vis('#left .tool small').length,
      stage:[st.left,st.top,st.right,st.bottom].map(Math.round),leftTop:Math.round(R(q('#left')).top)}});
  const entero=e=>['izq','der','abajo','arriba'].every(k=>e[k]===null||e[k].length===0);
  const cortes=e=>['izq','der','abajo','arriba'].filter(k=>e[k]&&e[k].length).map(k=>k+': '+e[k].join(', ')).join(' · ');
  const cajon=async p=>{if(await p.isHidden('#pop'))await p.locator('[data-pop=tools]:visible').first().click();await p.waitForTimeout(120)};
  const dentro=(p,sel)=>p.evaluate(s=>{const r=document.querySelector(s).getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5},sel);
  const larga=async(p,id)=>{await cajon(p);await p.hover(`#pop [data-tid=${id}]`);await p.mouse.down();await p.waitForTimeout(800);await p.mouse.up();await p.waitForTimeout(120)};
  const guardadas=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('fori-v1')||'{}').favs);
  const aviso=p=>p.textContent('#toast');
  const DE_SIEMPRE=['picker','groups','roles','sched','asam','sema','timer','noise','score','spot','note'];

  // 1. PDI (1920×1080): todo como estaba, salvo que Matemáticas ya no está abajo y hay un botón «Herramientas»
  let p=await abrir(1920,1080),e=await est(p);
  ok(e.lay==='d0'&&entero(e)&&e.sz===3&&e.szc===0&&e.rec===6,'PDI: las barras salen enteras, con los tres grosores y los seis colores recientes');
  ok(e.favs.join()===DE_SIEMPRE.join(),'PDI: sin tocar nada, en la barra derecha están las once herramientas de siempre');
  ok(await p.locator('[data-pop=math]').count()===0&&await p.isVisible('#btnTools')&&await p.isHidden('#dock .d-tools'),'PDI: «Matemáticas» ya no está abajo; el cajón se abre desde la barra derecha');
  // accesos a las otras apps, arriba: Lectori, Barri, Calculi y Lexi (con su icono, que se carga y está en la caché sin conexión)
  const apps=await p.$$eval('#top a.appbtn',as=>as.map(a=>[a.title,a.href,a.querySelector('img').naturalWidth]));
  ok(apps.map(x=>x[0]).join()==='Abrir Lectori,Abrir Barri,Abrir Calculi,Abrir Lexi'&&/\/Calculi\/$/.test(apps[2][1])&&/\/Lexi\/$/.test(apps[3][1])&&apps.every(x=>x[2]>0),'arriba están los accesos a Lectori, Barri, Calculi y Lexi, con su icono');
  ok(['calculi','lexi'].every(n=>require('fs').readFileSync(ROOT+'/sw.js','utf8').includes("'./apps/"+n+".png'")),'los iconos de Calculi y Lexi están en la caché sin conexión');
  await cajon(p);
  ok(await p.locator('#pop .tile').count()===23&&await p.locator('#pop .tile.fav').count()===11&&await dentro(p,'#pop'),'el cajón enseña las 23 herramientas y marca con estrella las once de la barra');
  // un toque abre la herramienta y cierra el cajón; al volver a abrirlo, sale marcada
  await p.click('#pop [data-tid=ruler]');
  ok(await p.locator('.ruler').count()===1&&await p.isHidden('#pop'),'un toque en el cajón pone la regla y lo cierra');
  await cajon(p);ok(await p.locator('#pop [data-tid=ruler].on').count()===1&&(await guardadas(p))===undefined,'en el cajón la regla sale como puesta, y un toque no cambia las favoritas');
  await p.click('#pop [data-tid=ruler]');ok(await p.locator('.ruler').count()===0,'otro toque la quita');
  // pulsación larga: pasa a la barra (sin abrirse), se guarda y sigue ahí al recargar
  await larga(p,'ruler');e=await est(p);
  ok(e.favs.join()===[...DE_SIEMPRE,'ruler'].join()&&await p.locator('.ruler').count()===0&&await p.isVisible('#pop')&&await p.locator('#pop [data-tid=ruler].fav').count()===1,'pulsación larga: la regla pasa a la barra derecha (y no se abre)');
  ok(/puesta en la barra/.test(await aviso(p))&&(await guardadas(p)).join()===[...DE_SIEMPRE,'ruler'].join(),'se avisa y queda guardado en los ajustes');
  ok(await p.$$eval('#right > *',es=>es.map(x=>x.className==='sep'?'|':x.dataset.fav||'·').join(''))==='pickergroupsrolesschedasamsematimernoisescore|spotnote|ruler·','en la barra, cada grupo va tras su raya');
  await p.mouse.click(600,600);await p.click('#right [data-fav=ruler]');
  ok(await p.locator('.ruler').count()===1&&await p.locator('#right [data-fav=ruler].on').count()===1,'el botón nuevo de la barra pone la regla y queda marcado');
  await p.click('#right [data-fav=ruler]');
  await p.reload();await p.waitForTimeout(700);e=await est(p);
  ok(e.favs.includes('ruler')&&e.favs.length===12&&entero(e),'al recargar, la regla sigue en la barra');
  await larga(p,'noise');e=await est(p);
  ok(!e.favs.includes('noise')&&/quitada de la barra/.test(await aviso(p))&&!(await guardadas(p)).includes('noise')&&await p.locator('#pop [data-tid=noise].fav').count()===0,'otra pulsación larga quita una herramienta de la barra');
  await p.context().close();
  // con el dedo (pantalla táctil): la pulsación larga marca favorita y el toque corto abre
  {const ctx=await b.newContext({viewport:{width:1920,height:1080},hasTouch:true});p=await ctx.newPage();p.on('pageerror',x=>errs.push('táctil: '+x.message));
    await p.goto(url);await p.waitForTimeout(700);
    const cdp=await ctx.newCDPSession(p),bb=await (async()=>{await p.tap('#btnTools');await p.waitForTimeout(150);return p.locator('#pop [data-tid=geo]').boundingBox()})();
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:bb.x+bb.width/2,y:bb.y+bb.height/2}]});await p.waitForTimeout(900);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.waitForTimeout(200);
    ok(await p.locator('#right [data-fav=geo]').count()===1&&await p.locator('.win').count()===0&&await p.isVisible('#pop'),'con el dedo: mantener pulsado pone la herramienta en la barra y no la abre');
    await p.tap('#pop [data-tid=clock]');await p.waitForTimeout(150);
    ok(await p.locator('.win').count()===1&&(await guardadas(p)).length===12,'con el dedo: un toque corto la abre y no toca las favoritas');
    await ctx.close()}
  // favoritas guardadas con una herramienta que ya no existe: se ignora
  p=await abrir(1920,1080,{favs:['timer','ya-no-existe','geo']});e=await est(p);
  ok(e.favs.join()==='timer,geo'&&entero(e),'una favorita guardada que ya no existe se ignora sin romper nada');
  await p.context().close();

  // 2. Resolución de portátil (1366×768): antes se cortaban grosores, Foco y Nota
  p=await abrir(1366,768);e=await est(p);
  ok(/^d[123]$/.test(e.lay)&&entero(e),'1366×768: no se corta nada'+(entero(e)?'':' → '+cortes(e)));
  ok(e.sz===0&&e.szc===1&&e.rot>0,'1366×768: los grosores van en un solo botón y los rótulos se mantienen');
  const gros=()=>p.evaluate(()=>document.querySelector('#left .sz.on').dataset.s);
  const g0=await gros();await p.click('#left .szc');const g1=await gros();await p.click('#left .szc');const g2=await gros();await p.click('#left .szc');
  ok(g0==='6'&&g1==='12'&&g2==='3'&&await gros()==='6','ese botón recorre fino, medio y grueso');
  ok(e.favs.length<11&&e.favs.length>=6&&e.favs.join()===DE_SIEMPRE.slice(0,e.favs.length).join(),`en la barra derecha salen las ${e.favs.length} que caben, y el cajón sigue a la vista`);
  await cajon(p);ok(await dentro(p,'#pop')&&await p.locator('#pop .tile.fav').count()===e.favs.length,'el cajón cabe en la pantalla y solo marca las que se ven en la barra');
  await p.click('#pop [data-tid=note]');ok(await p.locator('.note').count()===1,'lo que no cabe en la barra (Nota) se abre desde el cajón');
  // barra llena: no deja añadir hasta quitar una
  await larga(p,'geo');
  ok(/No caben más/.test(await aviso(p))&&(await guardadas(p))===undefined&&(await est(p)).favs.join()===e.favs.join(),'con la barra llena, avisa de que no caben más y no cambia nada');
  await larga(p,e.favs[0]);await larga(p,'geo');const e2=await est(p);
  ok(e2.favs.join()===[...e.favs.slice(1),'geo'].join()&&(await guardadas(p)).join()===e2.favs.join()&&entero(e2),'al quitar una, ya cabe la nueva; se guarda justo lo que se ve');
  await p.context().close();

  // 3. 1024×768: antes «Limpiar» salía cortado, también con herramientas en la bandeja
  p=await abrir(1024,768);e=await est(p);
  ok(/^d[123]$/.test(e.lay)&&entero(e)&&await dentro(p,'#dock .danger'),'1024×768: no se corta nada y «Limpiar» se ve entero'+(entero(e)?'':' → '+cortes(e)));
  for(const id of ['b10','clock','eur','frac']){await cajon(p);await p.click(`#pop [data-tid=${id}]`)}
  await p.waitForTimeout(150);e=await est(p);
  ok(await p.locator('#tray button').count()===4&&entero(e)&&await dentro(p,'#dock .danger'),'con cuatro herramientas en la bandeja, la barra de abajo se aprieta y «Limpiar» sigue entero'+(entero(e)?'':' → '+cortes(e)));
  await cajon(p);await p.click('#pop >> text=Reiniciar herramientas');await p.waitForTimeout(150);
  ok(await p.locator('.win').count()===0&&await p.isHidden('#tray')&&await p.isVisible('#dock .d-reset .lbl-t'),'«Reiniciar herramientas» del cajón lo quita todo, y la barra de abajo recupera sus textos');
  await p.context().close();
  p=await abrir(1280,720);e=await est(p);
  ok(/^d[123]$/.test(e.lay)&&entero(e),'1280×720: no se corta nada'+(entero(e)?'':' → '+cortes(e)));
  await p.context().close();

  // 4. Tableta en vertical (768×1024): barra compacta
  p=await abrir(768,1024);e=await est(p);
  ok(e.lay==='c'&&e.der===null&&entero(e)&&e.w>=700,`768×1024: barra compacta, sin barra derecha; la pizarra mide ${e.w} px de ancho (antes 576)`+(entero(e)?'':' → '+cortes(e)));
  ok(await p.isVisible('#dock .d-tools')&&await p.isHidden('#dock .d-tools .lbl-t')&&e.rot===0,'el cajón pasa a la barra de abajo, que va solo con iconos');
  await cajon(p);
  ok(await dentro(p,'#pop')&&await p.locator('#pop .tile').count()===23&&await p.locator('#pop .tile.fav').count()===0&&await p.locator('#pop .pophint').count()===0,'el cajón cabe y, como no hay barra derecha, no ofrece favoritas');
  await larga(p,'geo');ok((await guardadas(p))===undefined,'sin barra derecha, la pulsación larga no cambia las favoritas');
  await p.mouse.up();await p.mouse.click(400,300);
  await p.context().close();

  // 5. Móvil en vertical (390×844): la pizarra ocupa todo el ancho (antes 198 px) y las herramientas van abajo
  p=await abrir(390,844);e=await est(p);
  ok(e.lay==='p'&&e.w===390&&e.leftTop>=e.stage[3]&&entero(e),`móvil vertical: la pizarra mide ${e.w}×${e.h} y las herramientas de dibujo van debajo`+(entero(e)?'':' → '+cortes(e)));
  ok(await p.evaluate(()=>{const d=document.querySelector('#dock');return d.scrollWidth<=d.clientWidth+1})&&await dentro(p,'#dock .danger')&&await p.isHidden('#dock .d-reset'),'la barra de abajo cabe sin deslizar («Reiniciar» está en el cajón)');
  await p.mouse.move(80,200);await p.mouse.down();await p.mouse.move(300,400,{steps:6});await p.mouse.up();
  ok(await p.evaluate(()=>__fori.pages[0].strokes.length)===1,'se puede dibujar');
  await p.click('#left [data-tool=eraser]');ok(await p.locator('#left [data-tool=eraser].on').count()===1,'se puede cambiar de herramienta');
  await p.click('#btnUndo');ok(await p.evaluate(()=>__fori.pages[0].strokes.length)===0,'y deshacer');
  // los menús de la barra de dibujo se abren hacia arriba y caben
  await p.click('#left [data-pop=shape]');const mf=await dentro(p,'#pop');await p.mouse.click(195,100);
  await p.click('#left [data-pop=color]');await p.waitForTimeout(100);const mc=await dentro(p,'#pop');await p.mouse.click(195,100);
  ok(mf&&mc&&await p.isHidden('#pop')&&await p.evaluate(()=>__fori.pages[0].strokes.length)===0,'los menús de formas y de colores caben en el móvil');
  await cajon(p);ok(await dentro(p,'#pop')&&await p.locator('#pop .tile').count()===23,'el cajón cabe en el móvil');
  await p.click('#pop [data-tid=picker]');await p.waitForTimeout(100);
  ok(await dentro(p,'.win'),'una ventana (Alumno al azar) nace dentro de la pantalla');
  await cajon(p);await p.click('#pop >> text=Reiniciar herramientas');
  ok(await p.locator('.win').count()===0,'«Reiniciar» funciona desde el cajón');
  await p.click('#pageLbl');await p.click('#pop >> text=Página nueva');
  ok((await p.textContent('#pageLbl')).includes('2/2')&&await p.isHidden('#pageLbl .lbl-t'),'el menú de página funciona y la etiqueta se queda en «2/2»');
  await p.context().close();
  for(const [w,h] of [[360,740],[320,640]]){
    p=await abrir(w,h);e=await est(p);
    ok(e.lay==='p'&&e.w===w&&entero(e),`móvil ${w}×${h}: no se corta nada`+(entero(e)?'':' → '+cortes(e)));
    await cajon(p);ok(await dentro(p,'#pop'),`móvil ${w}×${h}: el cajón cabe`);
    await p.context().close();
  }
  // móvil apaisado: la barra izquierda se reparte en columnas
  p=await abrir(844,390);e=await est(p);
  ok(e.lay==='c'&&entero(e)&&e.w>=700,`móvil apaisado: no se corta nada y la pizarra mide ${e.w}×${e.h} (antes 652×258)`+(entero(e)?'':' → '+cortes(e)));
  await p.context().close();

  // 6. Con «Tamaño de botones» Muy grande cabe menos: se adapta igual
  for(const [w,h] of [[1920,1080],[1366,768],[390,844]]){
    p=await abrir(w,h,{ui:1.3});e=await est(p);
    ok(entero(e),`${w}×${h} con botones muy grandes (${e.lay}): no se corta nada`+(entero(e)?'':' → '+cortes(e)));
    await p.context().close();
  }

  // 7. Cambiar de tamaño con algo dibujado: la interfaz se recoloca y el dibujo no se mueve de su sitio en la página
  p=await abrir(1920,1080);
  await p.mouse.move(500,400);await p.mouse.down();await p.mouse.move(900,600,{steps:6});await p.mouse.up();
  const pag=()=>p.evaluate(()=>{const g=__fori.pages[0],s=g.strokes[0],a=s.pts[0],z=s.pts[s.pts.length-1],L=q=>[(q.x-g.v.ox)/g.v.k,(q.y-g.v.oy)/g.v.k];return {size:g.size,a:L(a),z:L(z),px:[a.x,a.y,z.x,z.y]}});
  const cerca=(a,b,t=.05)=>a.every((v,i)=>Math.abs(v-b[i])<=t);
  const d0=await pag();
  await p.setViewportSize({width:390,height:844});await p.waitForTimeout(300);
  let d1=await pag();e=await est(p);
  ok(e.lay==='p'&&entero(e)&&d1.size.w===d0.size.w&&d1.size.h===d0.size.h&&cerca(d1.a,d0.a)&&cerca(d1.z,d0.z),'al pasar a tamaño de móvil, la página y el trazo siguen en su sitio');
  await p.setViewportSize({width:1024,height:768});await p.waitForTimeout(300);e=await est(p);
  ok(/^d[123]$/.test(e.lay)&&entero(e)&&e.favs.length>0,'al agrandar a 1024×768 vuelve la barra derecha');
  await p.setViewportSize({width:1920,height:1080});await p.waitForTimeout(300);
  d1=await pag();e=await est(p);
  ok(e.lay==='d0'&&e.favs.length===11&&cerca(d1.px,d0.px,.1),'y al volver al tamaño de la PDI todo queda exactamente como estaba');
  // modos de pantalla: en Mínima no hay barras; al volver a Completa se recolocan
  await p.click('#btnView');await p.click('#pop >> text=Mínima');await p.waitForTimeout(200);
  const enMini=await p.evaluate(()=>[document.body.dataset.lay===undefined,document.querySelector('#stage').clientWidth===innerWidth]);
  await p.click('#mini [data-pop=view]');await p.click('#pop >> text=Completa');await p.waitForTimeout(200);e=await est(p);
  ok(enMini.every(Boolean)&&e.lay==='d0'&&entero(e)&&cerca((await pag()).px,d0.px,.1),'el modo Mínima sigue a pantalla entera, y al volver a Completa todo está en su sitio');
  await p.context().close();
  ok(errs.length===0,'sin errores en ningún tamaño'+(errs.length?': '+errs.join(' | '):''));
}
/* Pruebas de los fondos: registro, tamaño por página (p.bgo), menú con vistas previas y pulsación larga */
async function fondos(b,url){
  console.log('\nFondos y tamaño por página');
  const ctx=await b.newContext({viewport:{width:1920,height:1080},acceptDownloads:true});
  const p=await ctx.newPage();
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.goto(url);await p.waitForTimeout(800);
  const pg=()=>p.evaluate(()=>__fori.pages.map(q=>[q.bg,q.bgo]));
  const abre=async()=>{await p.click('#dock [data-pop=bg]');await p.waitForTimeout(100)};
  const corto=async id=>{await abre();await p.click(`#pop [data-bg=${id}]`);await p.waitForTimeout(100)};
  const sostener=async id=>{await abre();await p.hover(`#pop [data-bg=${id}]`);await p.mouse.down();await p.waitForTimeout(800);await p.mouse.up();await p.waitForTimeout(500)};
  const larga=async(id,op)=>{await sostener(id);await p.click(`#pop >> text="${op}"`);await p.waitForTimeout(100)};
  const hash=()=>p.evaluate(()=>{const c=document.querySelector('#bg'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let h=0,n=0;for(let i=0;i<d.length;i+=4){n+=d[i+3];h=(h*31+d[i+3]+d[i]*7+d[i+1]*13)|0}return [h,n]});
  const dentro=sel=>p.evaluate(s=>{const r=document.querySelector(s).getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5},sel);
  const ajustes=async x=>{await p.evaluate(x=>{const k='fori-v1',s=JSON.parse(localStorage.getItem(k)||'{}');for(const n in x)x[n]===null?delete s[n]:s[n]=x[n];localStorage.setItem(k,JSON.stringify(s))},x)};
  const recarga=async()=>{await p.waitForTimeout(1000);await p.reload();await p.waitForTimeout(800)};
  const idb=f=>p.evaluate(f=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=async()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=k=>new Promise(o=>{const x=st.get(k);x.onsuccess=()=>o(x.result)});const ids=(await g('board2')).ids;const rec=await g('page:'+ids[0]);(new Function('rec',f))(rec);st.put(rec,'page:'+ids[0]).onsuccess=()=>r(true)}}),f);

  // 1. El menú enseña los seis fondos con vista previa, en un solo apartado
  await abre();
  const tiles=await p.locator('#pop .tile.bgt').count(),seps=await p.locator('#pop .popsep.grp').allTextContents();
  const pintada=id=>p.evaluate(id=>{const c=document.querySelector(`#pop [data-bg=${id}] canvas`),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)n+=d[i];return n},id);
  ok(tiles===22&&seps.length===2&&/Pautas/i.test(seps[0])&&/Plantillas/i.test(seps[1]),'el menú enseña los 22 fondos: 9 pautas y 13 plantillas, en dos apartados');
  ok(await pintada('grid')>0&&await pintada('montessori')>0&&await pintada('plain')===0,'cada tesela lleva su vista previa pintada (Liso, vacía)');
  ok(/Mantén pulsado un fondo/.test(await p.textContent('#pop')),'el menú avisa de la pulsación larga');
  ok(await dentro('#pop'),'el menú cabe en 1920×1080');
  await p.keyboard.press('Escape');

  // 2. Toque corto, pulsación larga y tamaño solo en esa página
  await corto('grid');
  ok(same(await pg(),[['grid',undefined]])&&/Cuadrícula/.test(await p.textContent('#bgBtn')),'toque corto: cambia el fondo y la página sigue el tamaño de Ajustes');
  await sostener('grid');
  const vista=await p.locator('#pop .wide').allTextContents();
  ok(/Volver · Cuadrícula/.test(vista[0])&&vista.slice(1,6).map(t=>t.trim()).join()==='Extra pequeña,Pequeña,Mediana,Grande,Extra grande'&&(await p.textContent('#pop .wide.on')).trim()==='Pequeña','pulsación larga: «‹ Volver · Cuadrícula» y los cinco tamaños, con el actual marcado');
  ok(await dentro('#pop'),'la vista de opciones cabe');
  await p.click('#pop >> text="Grande"');await p.waitForTimeout(100);
  ok(same(await pg(),[['grid',1.8]])&&await p.isHidden('#pop'),'elegir «Grande» deja bg y bgo=1.8 en la página y cierra el menú');
  await sostener('grid');await p.click('#pop >> text="Extra grande"');await p.waitForTimeout(100);
  ok(same(await pg(),[['grid',2.4]]),'«Extra grande» deja bgo=2.4 en la página');
  await sostener('grid');await p.click('#pop >> text="Grande"');await p.waitForTimeout(100);
  await sostener('grid');await p.click('#pop >> text=Volver');await p.waitForTimeout(100);
  ok(await p.locator('#pop .tile.bgt').count()===22,'«Volver» regresa al menú de fondos');
  await p.keyboard.press('Escape');

  // 3. Página nueva y duplicada heredan fondo y tamaño; otras páginas no cambian
  const menu=async t=>{await p.click('#pageLbl');await p.click(`#pop >> text=${t}`);await p.waitForTimeout(150)};
  await menu('Página nueva');
  ok(same(await pg(),[['grid',1.8],['grid',1.8]]),'una página nueva hereda fondo y tamaño');
  await larga('dots','Extra pequeña');
  ok(same(await pg(),[['grid',1.8],['dots',.75]]),'pulsación larga + «Extra pequeña» solo afecta a esa página');
  await menu('Duplicar esta página');
  ok(same(await pg(),[['grid',1.8],['dots',.75],['dots',.75]]),'duplicar hereda fondo y tamaño');
  ok((await p.evaluate(()=>JSON.parse(localStorage.getItem('fori-v1')).bgLast)).grid===1.8,'el último tamaño usado por fondo queda en los ajustes (bgLast)');
  await corto('grid');
  ok(same((await pg())[2],['grid',1.8]),'toque corto: pone el fondo con el último tamaño usado para él');
  await corto('plain');
  ok(same((await pg())[2],['plain',undefined]),'Liso no lleva tamaño');

  // 4. Recargar conserva bgo
  const antes=await pg();await recarga();
  ok(same(await pg(),antes)&&same(antes.map(x=>x[1]),[1.8,.75,undefined]),'al recargar, cada página conserva su fondo y su tamaño');

  // 5. Una página sin bgo usa el tamaño de Ajustes (se ve igual que con ese bgo)
  await ajustes({pautaSize:1.8,bgLast:null});await recarga();
  await corto('plain');await corto('grid');
  const hA=await hash(),sinA=(await pg())[(await p.evaluate(()=>__fori.cur))];
  await ajustes({pautaSize:1,bgLast:null});await recarga();
  const hC=await hash();
  await larga('grid','Grande');const hB=await hash();
  ok(sinA[1]===undefined&&hA[1]>0&&same(hA,hB),'una página sin bgo usa el tamaño de Ajustes: se pinta igual que con bgo=1.8');
  ok(!same(hA,hC),'y con otro tamaño de Ajustes se pinta distinto');

  // 6. Un fondo desconocido no rompe nada, se ve y se rotula como Liso y el dato no se toca
  await idb("rec.bg='xyz';rec.bgo=99");await recarga();
  for(let i=0;i<2;i++){await p.click('#dock [aria-label="Página anterior"]');await p.waitForTimeout(100)} // la página 1 es la del fondo desconocido
  ok((await p.textContent('#bgBtn')).includes('Liso')&&(await hash())[1]===0,'bg desconocido: se rotula y se pinta como Liso');
  ok((await p.evaluate(()=>__fori.pages[0].bg))==='xyz'&&(await p.evaluate(()=>__fori.pages[0].bgo))===undefined,'el dato se conserva y un bgo fuera de rango se descarta');
  await abre();ok(await p.locator('#pop .tile.bgt').count()===22,'el menú abre con un fondo desconocido');await p.keyboard.press('Escape');
  await corto('dots');

  // 7. Lecciones: guardar, exportar e importar conservan bgo; un bgo no válido se descarta
  await larga('dots','Mediana');
  const kv=k=>p.evaluate(k=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{const g=q.result.transaction('kv').objectStore('kv').get(k);g.onsuccess=()=>r(g.result)}}),k);
  await menu('Guardar como lección');await p.waitForTimeout(600);
  const les=await kv('lessons'),lp=await kv('lesson:'+les[0].id);
  ok(lp[0].bg==='dots'&&lp[0].bgo===1.35,'la lección guardada lleva bgo');
  await menu('Mis lecciones');
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('.les-item [aria-label=Exportar]')]);
  const txt=require('fs').readFileSync(await dl.path(),'utf8'),d=JSON.parse(txt);
  ok(d.pages[0].bgo===1.35,'el archivo .fori exportado lleva bgo');
  await p.click('#pop,body',{position:{x:5,y:5},force:true}).catch(()=>{});
  await corto('plain');
  const imp=async t=>{const [fc]=await Promise.all([p.waitForEvent('filechooser'),p.click('text=Importar lección')]);await fc.setFiles({name:'a.fori',mimeType:'application/json',buffer:Buffer.from(t)});await p.waitForTimeout(900)};
  await imp(txt);
  ok(same((await pg())[0],['dots',1.35]),'importar la lección conserva el fondo y el tamaño');
  d.pages[0].bgo='x'.repeat(30);d.name='mala';await imp(JSON.stringify(d));
  ok((await pg())[0][1]===undefined,'al importar, un bgo de texto demasiado largo se descarta');
  d.pages[0].bgo=99;d.name='mala2';await imp(JSON.stringify(d));
  ok((await pg())[0][1]===undefined,'al importar, un bgo numérico fuera de rango se descarta');

  // 8. El menú cabe en móvil (vertical y horizontal)
  for(const [w,h2] of [[390,844],[844,390]]){
    await p.setViewportSize({width:w,height:h2});await p.waitForTimeout(400);
    await p.evaluate(()=>{document.querySelectorAll('.win').forEach(x=>x.remove())});
    await abre();
    const ok1=await dentro('#pop'),cols=await p.locator('#pop .tile.bgt').count();
    await p.keyboard.press('Escape');
    await sostener('grid');const ok2=await dentro('#pop');await p.keyboard.press('Escape');
    ok(ok1&&ok2&&cols===22,`a ${w}×${h2} el menú de fondos y sus opciones caben`);
  }
  await ctx.close();
  ok(errs.length===0,'sin errores en las pruebas de fondos'+(errs.length?': '+errs.join(' | '):''));
}
/* Pruebas de la fase B: plantillas (se dibujan una vez, encajadas en la página) y pautas nuevas */
async function plantillas(b,url){
  console.log('\nPlantillas y pautas nuevas');
  const ctx=await b.newContext({viewport:{width:1920,height:1080},acceptDownloads:true});
  const p=await ctx.newPage();
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.goto(url);await p.waitForTimeout(800);
  const abre=async()=>{await p.click('#dock [data-pop=bg]');await p.waitForTimeout(100)};
  const corto=async id=>{await abre();await p.click(`#pop [data-bg=${id}]`);await p.waitForTimeout(150)};
  const larga=async(id,op)=>{await abre();await p.hover(`#pop [data-bg=${id}]`);await p.mouse.down();await p.waitForTimeout(800);await p.mouse.up();await p.waitForTimeout(500);await p.click(`#pop >> text=${op}`);await p.waitForTimeout(150)};
  const hash=()=>p.evaluate(()=>{const c=document.querySelector('#bg'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let h=0,n=0;for(let i=0;i<d.length;i+=4){n+=d[i+3];h=(h*31+d[i+3]+d[i]*7+d[i+1]*13)|0}return [h,n]});
  const pag=()=>p.evaluate(()=>{const q=__fori.pages[__fori.cur];return{bg:q.bg,bgo:q.bgo,size:q.size,v:q.v}});
  const nudge=async()=>{const v=p.viewportSize();await p.setViewportSize({width:v.width-1,height:v.height});await p.waitForTimeout(150);await p.setViewportSize(v);await p.waitForTimeout(250)};
  const recarga=async()=>{await p.waitForTimeout(1000);await p.reload();await p.waitForTimeout(800)};
  const dentro=sel=>p.evaluate(s=>{const r=document.querySelector(s).getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5},sel);

  // 1. El registro: 9 pautas y 13 plantillas, en el orden previsto
  const reg=await p.evaluate(()=>__fori.REG.fondos.map(f=>({id:f.id,g:f.group,o:f.order,op:(f.opts||[]).map(x=>x[0])})));
  const ids=g=>reg.filter(f=>f.g===g).sort((a,c)=>a.o-c.o).map(f=>f.id).join();
  ok(ids('pauta')==='plain,grid,dots,lines,montessori,cuadrovia,renglones,isometrico,milimetrado','pautas: las seis de siempre y Renglones, Papel isométrico y Milimetrado');
  ok(ids('plantilla')==='venn,ajedrez,tabla100,marco10,ppt,valorpos,ejes,grafbarras,tablacol,vinetas,dibescr,calendario,mapa','plantillas: las 13, en el orden del plan');
  ok(same(reg.find(f=>f.id==='ajedrez').op,['coord','8','damas'])&&same(reg.find(f=>f.id==='valorpos').op,['du','cdu','umcdu'])&&same(reg.find(f=>f.id==='vinetas').op,['3','4','6'])&&reg.find(f=>f.id==='calendario').op.length===0,'las variantes son las del plan (y Calendario no tiene)');

  // 2. Cada fondo y cada variante se pinta sin errores en claro y oscuro (las plantillas dejan algo pintado)
  let vacios=[],n=0;
  for(const tema of ['light','dark']){
    await p.evaluate(t=>{document.documentElement.dataset.theme=t},tema);
    for(const f of reg){
      for(const op of (f.op.length?f.op:[undefined])){
        await p.evaluate(([id,o])=>{const q=__fori.pages[__fori.cur];q.bg=id;if(o===undefined)delete q.bgo;else q.bgo=o},[f.id,op]);
        await nudge();n++;
        const h=await hash();if(f.id!=='plain'&&!(h[1]>0))vacios.push(tema+':'+f.id+':'+op);
      }
    }
  }
  await p.evaluate(()=>{document.documentElement.dataset.theme='light'});
  ok(vacios.length===0&&n>40,`${n} combinaciones (fondo × variante × claro/oscuro) se pintan sin dejar la página vacía`+(vacios.length?': '+vacios.join(' '):''));
  ok(errs.length===0,'sin errores al pintarlas todas'+(errs.length?': '+errs.join(' | '):''));

  // 3. Distintas variantes se ven distintas
  const dist=async(id,a,c)=>{await p.evaluate(([id,o])=>{const q=__fori.pages[__fori.cur];q.bg=id;q.bgo=o},[id,a]);await nudge();const h1=await hash();
    await p.evaluate(([id,o])=>{const q=__fori.pages[__fori.cur];q.bg=id;q.bgo=o},[id,c]);await nudge();const h2=await hash();return !same(h1,h2)};
  ok(await dist('venn','2','3')&&await dist('ajedrez','coord','8')&&await dist('ajedrez','8','damas')&&await dist('tabla100','vacia','fila')&&await dist('marco10','1','2')&&await dist('ppt','circ','barras')&&await dist('valorpos','du','umcdu')&&await dist('ejes','q1','q4')&&await dist('tablacol','2','3')&&await dist('vinetas','3','6'),'cada variante se pinta distinta de la otra');

  // 4. El menú: tres apartados, vistas previas de las plantillas y todo cabe
  await p.evaluate(()=>{const q=__fori.pages[__fori.cur];q.bg='plain';delete q.bgo});await nudge();
  await abre();
  const seps=await p.locator('#pop .popsep.grp').allTextContents(),tiles=await p.locator('#pop .tile.bgt').count();
  const pintada=id=>p.evaluate(id=>{const c=document.querySelector(`#pop [data-bg=${id}] canvas`),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)n+=d[i];return n},id);
  const todasPintadas=[];for(const f of reg.filter(f=>f.g==='plantilla'||['renglones','isometrico','milimetrado'].includes(f.id)))if(!(await pintada(f.id)>0))todasPintadas.push(f.id);
  ok(seps.length===2&&/Pautas/.test(seps[0])&&/Plantillas/.test(seps[1])&&tiles===22,'el menú tiene los apartados «Pautas» y «Plantillas» con 22 teselas');
  ok(todasPintadas.length===0,'la vista previa de cada plantilla y pauta nueva está pintada'+(todasPintadas.length?': '+todasPintadas.join():''));
  await p.keyboard.press('Escape');

  // 5. Elegir una plantilla en una página vacía fija su tamaño; al cambiar el tamaño de la ventana no se mueve ni se deforma
  await corto('plain');
  await corto('ajedrez');
  const a0=await pag();
  ok(a0.bg==='ajedrez'&&a0.bgo===undefined&&a0.size&&a0.size.w>0&&a0.size.h>0&&same(a0.v,{k:1,ox:0,oy:0}),'toque corto en «Tablero de ajedrez»: pone la plantilla con la variante por defecto y fija el tamaño de la página');
  // el centro de una casilla oscura (b8) tiene tinta y el de una clara (a8), no
  const casillas=()=>p.evaluate(()=>{
    const q=__fori.pages[__fori.cur],L=q.size,v=q.v,m=.06*Math.min(L.w,L.h),s=Math.min((L.w-2*m)/9.3,(L.h-2*m)/9.3),x0=(L.w-8*s)/2,y0=(L.h-8*s)/2;
    const c=document.querySelector('#bg'),dpr=c.width/c.clientWidth,x=c.getContext('2d');
    const al=(lx,ly)=>x.getImageData(Math.round((v.ox+lx*v.k)*dpr),Math.round((v.oy+ly*v.k)*dpr),1,1).data[3];
    return [al(x0+1.5*s,y0+.5*s),al(x0+.5*s,y0+.5*s),al(x0+6.5*s,y0+7.5*s),al(x0+7.5*s,y0+7.5*s)];
  });
  const c0=await casillas();
  ok(c0[0]>0&&c0[1]===0&&c0[2]>0&&c0[3]===0,'las casillas oscuras están pintadas y las claras no');
  await p.setViewportSize({width:1280,height:720});await p.waitForTimeout(400);
  const a1=await pag(),c1=await casillas();
  ok(same(a1.size,a0.size)&&a1.v.k<1&&same(c1.map(x=>x>0),c0.map(x=>x>0)),'tras reducir la ventana a 1280×720 la plantilla sigue entera y en su sitio (misma página lógica, vista a escala)');
  await p.setViewportSize({width:700,height:1000});await p.waitForTimeout(400);
  const a2=await pag(),c2=await casillas();
  ok(same(a2.size,a0.size)&&same(c2.map(x=>x>0),c0.map(x=>x>0)),'y al girar la ventana a vertical (700×1000) tampoco se mueve ni se deforma');
  await p.setViewportSize({width:1920,height:1080});await p.waitForTimeout(400);

  // 6. Escribir encima: el trazo acompaña a la plantilla
  await p.mouse.move(900,500);await p.mouse.down();await p.mouse.move(1100,560,{steps:6});await p.mouse.up();
  const t0=await p.evaluate(()=>__fori.pages[__fori.cur].strokes.length);
  await p.setViewportSize({width:1280,height:720});await p.waitForTimeout(400);
  const a3=await pag(),c3=await casillas();
  ok(t0===1&&same(a3.size,a0.size)&&same(c3.map(x=>x>0),c0.map(x=>x>0)),'con un trazo encima, la página conserva su tamaño y la plantilla sigue alineada tras cambiar el tamaño de la ventana');
  await p.setViewportSize({width:1920,height:1080});await p.waitForTimeout(400);

  // 7. Pulsación larga: variante guardada solo en esa página, y recargar la conserva
  await p.click('#pageLbl');await p.click('#pop >> text=Página nueva');await p.waitForTimeout(150);
  await larga('ajedrez','Damas');
  const a4=await pag();
  ok(a4.bg==='ajedrez'&&a4.bgo==='damas'&&a4.size&&same(a4.v,{k:1,ox:0,oy:0}),'pulsación larga + «Damas 10×10» deja bgo=damas en esa página');
  ok(same((await p.evaluate(()=>__fori.pages.map(q=>[q.bg,q.bgo]))),[['ajedrez',undefined],['ajedrez','damas']]),'la otra página no cambia');
  const hD=await hash();
  await recarga();
  ok(same(await p.evaluate(()=>__fori.pages.map(q=>[q.bg,q.bgo])),[['ajedrez',undefined],['ajedrez','damas']])&&same(await hash(),hD),'al recargar se conservan la plantilla y su variante y se ven igual');
  ok((await p.evaluate(()=>__fori.pages[__fori.cur].size)).w>0,'y la página vacía con plantilla conserva su tamaño');

  // 8. Cambiar de una plantilla a una pauta en una página vacía: vuelve a tomar el tamaño de la pizarra
  await p.setViewportSize({width:1280,height:720});await p.waitForTimeout(400);
  await corto('grid');
  const a5=await pag(),st=await p.evaluate(()=>[document.querySelector('#stage').clientWidth,document.querySelector('#stage').clientHeight]);
  ok(a5.bg==='grid'&&a5.size.w===st[0]&&a5.size.h===st[1]&&same(a5.v,{k:1,ox:0,oy:0}),'plantilla → pauta en una página vacía: la página vuelve a seguir el tamaño de la pizarra');
  await p.setViewportSize({width:1920,height:1080});await p.waitForTimeout(400);

  // 9. Exportar: el PNG y la miniatura de la lección llevan la plantilla
  await corto('plain');await corto('venn');
  const png=async()=>{const [dl]=await Promise.all([p.waitForEvent('download'),(async()=>{await p.click('#pageLbl');await p.click('#pop >> text=Guardar página como imagen')})()]);
    const buf=require('fs').readFileSync(await dl.path());
    return p.evaluate(async b64=>{const im=new Image();await new Promise(r=>{im.onload=r;im.src='data:image/png;base64,'+b64});const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const x=c.getContext('2d');x.drawImage(im,0,0);
      const d=x.getImageData(0,0,c.width,c.height).data,o=new Set();for(let i=0;i<d.length;i+=4*97)o.add(d[i]+','+d[i+1]+','+d[i+2]);return o.size},buf.toString('base64'))};
  const colVenn=await png();
  await corto('plain');const colLiso=await png();
  ok(colVenn>colLiso&&colLiso<=2,'«Guardar página como imagen» incluye la plantilla (el PNG de una página lisa tiene un solo color; el del Venn, varios)');
  await corto('venn');
  await p.click('#pageLbl');await p.click('#pop >> text=Guardar como lección');await p.waitForTimeout(700);
  const kv=k=>p.evaluate(k=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{const g=q.result.transaction('kv').objectStore('kv').get(k);g.onsuccess=()=>r(g.result)}}),k);
  const les=await kv('lessons'),lp=await kv('lesson:'+les[0].id);
  ok(lp[1].bg==='venn'&&lp[1].size&&lp[1].size.w>0,'la lección guardada lleva la plantilla y el tamaño de la página');
  const thumbVenn=les[0].thumb;
  ok(typeof thumbVenn==='string'&&thumbVenn.length>1500,'la miniatura de la lección existe y no está vacía');

  // 10. Una lección con una plantilla desconocida o con una variante no válida se abre sin romper nada
  await p.evaluate(()=>{const q=__fori.pages[__fori.cur];q.bg='plantilla-futura';q.bgo='x'.repeat(30)});await nudge();await p.click('#dock [aria-label="Página anterior"]');await p.click('#dock [aria-label="Página siguiente"]');await p.waitForTimeout(150);
  ok((await p.textContent('#bgBtn')).includes('Liso')&&errs.length===0,'una plantilla desconocida se rotula y se pinta como Liso y no da errores');

  // 11. El menú largo cabe y se puede recorrer hasta el final en móvil
  for(const [w,h2] of [[390,844],[844,390]]){
    await p.setViewportSize({width:w,height:h2});await p.waitForTimeout(400);
    await p.evaluate(()=>{document.querySelectorAll('.win').forEach(x=>x.remove())});
    await abre();
    const e=await p.evaluate(()=>{const pop=document.querySelector('#pop'),r=pop.getBoundingClientRect();pop.scrollTop=pop.scrollHeight;
      const tm=document.querySelector('#pop [data-bg=mapa]');tm.scrollIntoView({block:'nearest'});const t=tm.getBoundingClientRect(),pr=pop.getBoundingClientRect();
      return{dentro:r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5,desliza:pop.scrollHeight>pop.clientHeight,alcanza:t.top>=pr.top-1&&t.bottom<=pr.bottom+1}});
    await p.keyboard.press('Escape');
    ok(e.dentro&&e.desliza&&e.alcanza,`a ${w}×${h2} el menú cabe en pantalla, se desliza y se llega a la última plantilla`);
    await abre();await p.hover('#pop [data-bg=venn]').catch(()=>{});await p.evaluate(()=>{document.querySelector('#pop').scrollTop=0});
    await p.mouse.down();await p.waitForTimeout(800);await p.mouse.up();await p.waitForTimeout(400);
    ok(await dentro('#pop'),`a ${w}×${h2} las opciones de una plantilla caben`);await p.keyboard.press('Escape');
  }
  await ctx.close();
  ok(errs.length===0,'sin errores en las pruebas de plantillas'+(errs.length?': '+errs.join(' | '):''));
}
/* Formas: registro, menú con iconos, dibujo, borrador, mover, guardar y lecciones */
async function formas(b,url){
  console.log('\nFormas matemáticas');
  const ctx=await b.newContext({viewport:{width:1280,height:720},acceptDownloads:true});
  const p=await ctx.newPage();
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.goto(url);await p.waitForTimeout(800);
  const drag=async(x0,y0,x1,y1,steps=8)=>{await p.mouse.move(x0,y0);await p.mouse.down();await p.mouse.move(x1,y1,{steps});await p.mouse.up();await p.waitForTimeout(40)};
  const sts=()=>p.evaluate(()=>__fori.pages[__fori.cur].strokes.map(s=>({...s})));
  const inkN=()=>p.evaluate(()=>{const c=document.querySelector('#draw'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i])n++;return n});
  const dentro=sel=>p.evaluate(s=>{const r=document.querySelector(s).getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5},sel);
  const limpia=()=>p.evaluate(()=>{__fori.pages[__fori.cur].strokes.length=0});
  const tool=t=>p.click(`#left [data-tool=${t}]`);
  const elige=async id=>{await tool('shape');await p.click(`#pop [data-shape=${id}]`)};
  const relleno=async v=>{await tool('shape');const l=await p.textContent('#pop .wide');if(/Con relleno/.test(l)!==v)await p.click('#pop .wide');await p.keyboard.press('Escape')};
  const kv=k=>p.evaluate(k=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{const g=q.result.transaction('kv').objectStore('kv').get(k);g.onsuccess=()=>r(g.result)}}),k);

  // 1. Registro: las ocho de siempre con sus ids y las nuevas, por grupos
  const reg=await p.evaluate(()=>__fori.REG.formas.map(f=>[f.id,f.group,!!f.keep]));
  const ids=reg.map(f=>f[0]),viejas=['line','rect','square','circle','ellipse','triangle','pentagon','hexagon'];
  ok(viejas.every(i=>ids.includes(i)),'las ocho formas de siempre conservan su id');
  ok(reg.filter(f=>f[1]==='linea').length===4&&reg.filter(f=>f[1]==='plana').length===14&&reg.filter(f=>f[1]==='cuerpo').length===6,'hay 4 líneas, 14 planas y 6 cuerpos');
  ok(same(reg.filter(f=>f[2]).map(f=>f[0]).sort(),['circle','cubo','esfera','estrella','hexagon','octogono','pentagon','square']),'se mantienen proporcionadas: cuadrado, círculo, polígonos regulares, estrella, cubo y esfera');

  // 2. Menú: tres apartados, un icono dibujado por forma y el botón de relleno al final
  await tool('shape');
  const seps=await p.locator('#pop .popsep.grp').allTextContents();
  ok(same(seps.map(s=>s.toLowerCase()),['líneas','planas','cuerpos']),'el menú tiene los apartados Líneas, Planas y Cuerpos');
  ok(await p.locator('#pop button[data-shape]').count()===24&&await p.locator('#pop button[data-shape] svg.fi polygon,#pop button[data-shape] svg.fi polyline,#pop button[data-shape] svg.fi ellipse').count()>=24,'24 botones, cada uno con su icono dibujado');
  ok(await p.evaluate(()=>[...document.querySelectorAll('#pop button[data-shape]')].every(b=>b.getAttribute('aria-label')&&b.title)),'todos los botones tienen nombre');
  ok(await p.evaluate(()=>document.querySelector('#pop').lastElementChild.classList.contains('wide')),'el botón de relleno queda al final');
  ok(await dentro('#pop'),'el menú cabe en 1280×720');
  await p.keyboard.press('Escape');

  // 3. Cada forma se dibuja (sin y con relleno) y se guarda con su id
  for(const fill of [false,true]){
    await relleno(fill);
    for(const id of ids){
      await limpia();await elige(id);await drag(300,200,560,420);
      const s=await sts();
      ok(s.length===1&&s[0].type==='shape'&&s[0].shape===id&&s[0].fill===fill&&await inkN()>50,`${id}${fill?' (con relleno)':''} se dibuja y se guarda como forma`);
    }
  }
  await relleno(false);

  // 4. Proporción fija: un cubo arrastrado en horizontal queda cúbico (caja cuadrada)
  await limpia();await elige('cubo');await drag(300,200,600,300);
  const lado=await p.evaluate(()=>{const s=__fori.pages[__fori.cur].strokes[0];return[Math.abs(s.b.x-s.a.x),Math.abs(s.b.y-s.a.y)]});
  ok(lado[0]>250&&await inkN()>50,'el cubo se dibuja arrastrando en horizontal (su caja se fuerza cuadrada al pintar)');

  // 5. Borrador: corta una forma sin relleno por donde pasa y borra entera la que tiene relleno
  await limpia();await elige('cubo');await drag(300,200,500,400);
  await tool('eraser');await drag(250,330,350,330,6);
  let s=await sts();
  ok(s.length>1&&s.every(q=>q.type==='free'),'el borrador corta un cubo sin relleno en trozos de trazo libre');
  await p.click('#btnUndo');s=await sts();
  ok(s.length===1&&s[0].shape==='cubo','deshacer recupera el cubo entero');
  await limpia();await relleno(true);await elige('cubo');await drag(300,200,500,400);
  await tool('eraser');await drag(250,330,350,330,6);
  s=await sts();ok(s.length===0,'el borrador borra entero un cubo con relleno');
  await p.click('#btnUndo');s=await sts();ok(s.length===1&&s[0].shape==='cubo'&&s[0].fill,'y deshacer lo devuelve con su relleno');
  await limpia();await relleno(false);
  await elige('arrow');await drag(300,300,700,300);
  await tool('eraser');await drag(500,250,500,350,6);
  s=await sts();ok(s.length>=2&&s.every(q=>q.type==='free'),'el borrador corta una flecha');
  await limpia();

  // 6. Mover: una forma nueva y una línea nueva se mueven enteras
  await elige('piramide');await drag(300,200,520,400);
  await tool('select');
  const a0=(await sts())[0].a;await drag(410,330,470,360,6);
  const a1=(await sts())[0].a;
  ok(Math.abs(a1.x-a0.x-60)<1&&Math.abs(a1.y-a0.y-30)<1,'la pirámide se mueve entera al arrastrarla');
  await limpia();await elige('darrow');await drag(300,300,700,360);
  await tool('select');const b0=(await sts())[0];await drag(500,330,500,450,6);
  const b1=(await sts())[0];
  ok(Math.abs(b1.a.y-b0.a.y-120)<1&&Math.abs(b1.b.y-b0.b.y-120)<1,'la flecha doble se coge por la línea y se mueve');
  await limpia();

  // 7. Guardar, recargar y guardar como lección conservan los ids
  const dib=[['cono',200,150,380,350],['arrow',500,150,800,200],['esfera',500,300,700,500],['semicirculo',850,200,1050,320]];
  for(const [id,...c] of dib){await elige(id);await drag(...c)}
  const antes=(await sts()).map(q=>q.shape);
  await p.waitForTimeout(1200);await p.reload();await p.waitForTimeout(900);
  s=await sts();
  ok(same(s.map(q=>q.shape),antes)&&antes.length===4,'al recargar, las formas siguen con su id: '+antes.join(', '));
  ok(await inkN()>200,'y se vuelven a dibujar');
  const menu=async t=>{await p.click('#pageLbl');await p.click(`#pop >> text=${t}`);await p.waitForTimeout(150)};
  await menu('Guardar como lección');await p.waitForTimeout(600);
  const les=await kv('lessons'),lp=await kv('lesson:'+les[0].id);
  ok(same(lp[0].strokes.map(q=>q.shape),antes),'la lección guardada lleva los ids de las formas');
  await menu('Mis lecciones');
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('.les-item [aria-label=Exportar]')]);
  const txt=require('fs').readFileSync(await dl.path(),'utf8'),d=JSON.parse(txt);
  ok(same(d.pages[0].strokes.map(q=>q.shape),antes),'el archivo .fori exportado lleva los ids de las formas');

  // 8. Un id que esta versión no conoce no rompe nada: no se dibuja, ni se corta, y el dato se conserva
  await p.click('#pop,body',{position:{x:5,y:5},force:true}).catch(()=>{});
  d.pages[0].strokes.push({type:'shape',shape:'zzz',fill:true,color:'ink',size:6,a:{x:700,y:400},b:{x:900,y:560}});d.name='futura';
  const imp=async t=>{const [fc]=await Promise.all([p.waitForEvent('filechooser'),p.click('text=Importar lección')]);await fc.setFiles({name:'a.fori',mimeType:'application/json',buffer:Buffer.from(t)});await p.waitForTimeout(900)};
  await imp(JSON.stringify(d));
  s=await sts();
  ok(s.length===5&&s[4].shape==='zzz','una lección con una forma desconocida se abre y la conserva');
  await tool('eraser');await drag(650,480,950,480,8);
  await tool('select');await drag(800,480,850,500,4);
  s=await sts();
  ok(s.some(q=>q.shape==='zzz')&&errs.length===0,'el borrador y Mover pasan por encima de una forma desconocida sin errores'+(errs.length?': '+errs.join(' | '):''));

  // 9. El menú cabe en móvil (vertical y horizontal) y se llega al botón de relleno
  for(const [w,h2] of [[390,844],[844,390]]){
    await p.setViewportSize({width:w,height:h2});await p.waitForTimeout(400);
    await p.evaluate(()=>{document.querySelectorAll('.win').forEach(x=>x.remove())});
    await tool('shape');
    const dentroPop=await dentro('#pop');
    await p.evaluate(()=>{const q=document.querySelector('#pop');q.scrollTop=q.scrollHeight});
    const fin=await dentro('#pop');
    const rb=await p.evaluate(()=>{const r=document.querySelector('#pop .wide').getBoundingClientRect(),q=document.querySelector('#pop').getBoundingClientRect();return r.bottom<=q.bottom+1&&r.top>=q.top-1&&r.bottom<=innerHeight+.5});
    await p.keyboard.press('Escape');
    ok(dentroPop&&fin&&rb,`a ${w}×${h2} el menú de formas cabe y se llega al botón de relleno`);
  }
  await ctx.close();
  ok(errs.length===0,'sin errores en las pruebas de formas'+(errs.length?': '+errs.join(' | '):''));
}
/* Copia completa (Ajustes → Copia de seguridad): todo en un archivo y de vuelta en un navegador limpio */
async function copia(b,url){
  console.log('\nCopia completa');
  const os=require('os');
  const ctx=await b.newContext({viewport:{width:1280,height:800},acceptDownloads:true});
  const p=await ctx.newPage();
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.goto(url);await p.waitForTimeout(800);
  const drag=async(pg,x0,y0,x1,y1)=>{await pg.mouse.move(x0,y0);await pg.mouse.down();await pg.mouse.move(x1,y1,{steps:6});await pg.mouse.up()};
  const store=pg=>pg.evaluate(()=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{const st=q.result.transaction('kv').objectStore('kv'),a=st.getAllKeys(),v=st.getAll();
    v.onsuccess=async()=>{const o={};for(let i=0;i<a.result.length;i++){const x=v.result[i];o[a.result[i]]=x instanceof Blob?'blob:'+x.type+':'+x.size+':'+(await x.text()).length:JSON.stringify(x)}r(o)}}}));
  const mem=pg=>pg.evaluate(()=>({cur:__fori.cur,pages:__fori.pages.map(q=>[q.strokes,q.bg,q.img,q.size])}));
  // pizarra con dos páginas, una imagen (Blob) y una lección; alumnos propios y un PIN
  await drag(p,500,300,800,380);
  const png=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=120;const x=c.getContext('2d'),d=x.createImageData(120,120);for(let i=0;i<d.data.length;i++)d.data[i]=i%4===3?255:Math.random()*256;x.putImageData(d,0,0);return c.toDataURL('image/png')});
  await p.setInputFiles('input[type=file][accept="image/*"]:not([capture]):not(#bgFile)',{name:'foto.png',mimeType:'image/png',buffer:Buffer.from(png.split(',')[1],'base64')});
  await p.waitForTimeout(400);
  await p.click('#pageLbl');await p.click('#pop >> text=Página nueva');await p.waitForTimeout(150);
  await p.click('#left [data-tool=pen]');await drag(p,400,400,700,450);
  await p.evaluate(()=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{const t=q.result.transaction('kv','readwrite'),st=t.objectStore('kv');
    st.put([{id:'L1',name:'Sumas',date:'2026-11-20T10:00:00.000Z',n:1,thumb:''}],'lessons');st.put([{strokes:[],bg:'grid',img:null,size:{w:800,h:600}}],'lesson:L1');t.oncomplete=()=>r()}}));
  await p.evaluate(()=>{const s=JSON.parse(localStorage.getItem('fori-v1')||'{}');s.students=['Lucía','Mario','Noa'];s.pinHash='abc';localStorage.setItem('fori-v1',JSON.stringify(s))});
  await p.waitForTimeout(900); // que se guarde antes de recargar
  await p.reload();await p.waitForTimeout(900);
  await drag(p,450,500,650,520); // un trazo recién hecho, aún sin guardar, también entra
  const m0=await mem(p);
  const [dl]=await Promise.all([p.waitForEvent('download'),p.evaluate(()=>document.querySelector('#sAllExport').click())]);
  const name=dl.suggestedFilename(),file=path.join(os.tmpdir(),'fori-prueba-'+Date.now()+'.foricopia');await dl.saveAs(file);
  await p.waitForTimeout(300);
  const s0=await store(p);
  const d=JSON.parse(fs.readFileSync(file,'utf8'));
  ok(/^fori-copia-\d{4}-\d\d-\d\d\.foricopia$/.test(name)&&d.app==='fori'&&d.type==='copia'&&d.version===1,'«Copia completa» descarga un archivo .foricopia');
  const keys=d.kv.map(e=>e[0]);
  ok(keys.includes('board2')&&keys.filter(k=>k.startsWith('page:')).length===2&&keys.includes('lessons')&&keys.includes('lesson:L1'),'lleva la pizarra (índice y páginas) y las lecciones');
  const im=d.kv.find(e=>e[0].startsWith('img:'));
  ok(!!im&&im[1].$blob==='image/png'&&im[1].b64.length>1000,'las imágenes guardadas como Blob van dentro');
  const st=JSON.parse(d.ls['fori-v1']);
  ok(same(st.students,['Lucía','Mario','Noa'])&&!('pinHash' in st),'lleva alumnos y ajustes, pero no el PIN');
  ok(d.kv.find(e=>e[0]==='board2')[1].ids.length===2&&d.kv.filter(e=>e[0].startsWith('page:')).some(e=>e[1].strokes.length===2),'el último trazo, aún sin guardar, entra en la copia');

  // navegador limpio: abrir la copia lo deja todo igual
  const ctx2=await b.newContext({viewport:{width:1280,height:800}});
  const q=await ctx2.newPage();const errs2=[];q.on('pageerror',e=>errs2.push(e.message));
  let asked='';q.on('dialog',x=>{asked=x.message();x.accept()});
  await q.goto(url);await q.waitForTimeout(800);
  await q.evaluate(()=>{const s=JSON.parse(localStorage.getItem('fori-v1')||'{}');s.pinHash='xyz';localStorage.setItem('fori-v1',JSON.stringify(s))});
  await q.reload();await q.waitForTimeout(800);
  await q.setInputFiles('#sAllFile',file);
  await q.waitForEvent('load',{timeout:8000}).catch(()=>{});await q.waitForTimeout(900);
  ok(/sustituirán/.test(asked),'pregunta antes de sustituir nada');
  const s1=await store(q),m1=await mem(q);
  ok(same(Object.keys(s1).sort(),Object.keys(s0).sort())&&Object.keys(s0).every(k=>k==='board2'||s1[k]===s0[k]),'en el otro navegador el almacén queda igual (páginas, imágenes como Blob y lecciones)');
  ok(same(m1,m0),'y la pizarra se ve igual: mismas páginas, trazos e imagen, en la misma página');
  const st1=await q.evaluate(()=>JSON.parse(localStorage.getItem('fori-v1')));
  ok(same(st1.students,['Lucía','Mario','Noa'])&&st1.pinHash==='xyz','recupera los alumnos y conserva el PIN de este equipo');
  await q.click('#pageLbl');await q.click('#pop >> text=Página nueva');await q.click('#left [data-tool=pen]');await drag(q,300,300,500,320);await q.waitForTimeout(900);
  ok((await q.evaluate(()=>new Promise(r=>{const o=indexedDB.open('fori',1);o.onsuccess=()=>{const g=o.result.transaction('kv').objectStore('kv').get('board2');g.onsuccess=()=>r(g.result.ids.length)}})))===3,'después se sigue guardando con normalidad');

  // archivos que no son una copia, o decir que no: no cambia nada
  const before=await store(q);
  const toast=async()=>{await q.waitForTimeout(250);return q.evaluate(()=>[...document.querySelectorAll('.toast,#toast')].map(x=>x.textContent).join(' '))};
  await q.setInputFiles('#sAllFile',{name:'x.fori',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({app:'fori',type:'lesson',version:1,name:'a',pages:[]}))});
  const t1=await toast();
  await q.setInputFiles('#sAllFile',{name:'x.foricopia',mimeType:'application/json',buffer:Buffer.from('no es json')});
  const t2=await toast();
  await q.setInputFiles('#sAllFile',{name:'x.foricopia',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...d,version:9}))});
  const t3=await toast();
  q.removeAllListeners('dialog');q.on('dialog',x=>x.dismiss());
  await q.setInputFiles('#sAllFile',file);await q.waitForTimeout(600);
  ok(/lección/.test(t1)&&/no válido/.test(t2)&&/más nueva/.test(t3),'avisa si es una lección, si no es un archivo válido o si es de una versión más nueva');
  ok(same(await store(q),before),'ni esos archivos ni decir «Cancelar» cambian nada');
  fs.unlinkSync(file);
  await ctx2.close();await ctx.close();
  ok(!errs.length&&!errs2.length,'sin errores en las pruebas de la copia completa'+(errs.length+errs2.length?': '+errs.concat(errs2).join(' | '):''));
}
/* Puente de Android (android/app/src/main/assets/fori-android.js, lo inyecta la APK): con un window.ForiAndroid
   simulado, las descargas y el PDF llegan enteros a la app y no se descarga nada por el navegador */
async function android(b,url){
  console.log('\nPuente de Android');
  const shim=fs.readFileSync(path.join(ROOT,'android/app/src/main/assets/fori-android.js'),'utf8');
  const ctx=await b.newContext({viewport:{width:1280,height:800},acceptDownloads:true});
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  p.on('dialog',d=>d.accept());
  let descargas=0;p.on('download',()=>descargas++);
  await p.addInitScript(()=>{window.__env=[];const E={};let n=0;
    window.ForiAndroid={inicio(nm,mime,dest){const id=++n;E[id]={nm,mime,dest,parts:[]};return id},trozo(id,x){E[id].parts.push(x)},
      fin(id){const e=E[id];window.__env.push({nm:e.nm,mime:e.mime,dest:e.dest,parts:e.parts})},error(id){window.__env.push({err:id})},aviso(t){window.__env.push({aviso:t})}}});
  await p.goto(url);await p.waitForTimeout(800);
  await p.evaluate(shim);await p.evaluate(shim); // la app lo inyecta en cada carga: dos veces no hace nada distinto
  const bytes=e=>Buffer.concat(e.parts.map(x=>Buffer.from(x,'base64')));
  const llega=async(f,ms=4000)=>{for(let t=0;t<ms;t+=100){const l=await p.evaluate(()=>__env.length);if(l>=f)break;await p.waitForTimeout(100)}return p.evaluate(()=>__env)};
  ok(await p.evaluate(()=>document.documentElement.classList.contains('fori-android')&&getComputedStyle(document.querySelector('#btnFs')).display==='none'),'en la APK se quita el botón de pantalla completa');
  await p.mouse.move(500,300);await p.mouse.down();await p.mouse.move(800,380,{steps:6});await p.mouse.up();
  // 1. Guardar página como imagen
  await p.click('#pageLbl');await p.click('#pop >> text=Guardar página como imagen');
  let env=await llega(1);
  ok(env.length===1&&env[0].nm==='fori-pagina-1.png'&&env[0].dest==='descargar'&&bytes(env[0]).slice(1,4).toString()==='PNG','«Guardar página como imagen» llega a la app como PNG');
  // 2. Archivo grande: va en trozos y llega igual
  const big=await p.evaluate(()=>{const u=new Uint8Array(7*1024*1024+5);for(let i=0;i<u.length;i++)u[i]=(i*7+3)%251;__foriEnviar(new Blob([u]),'grande.bin','descargar');let h=0;for(const x of u)h=(h*31+x)|0;return h});
  env=await llega(2);
  const g=bytes(env[1]);let hg=0;for(const x of g)hg=(hg*31+x)|0;
  ok(env[1].parts.length===3&&g.length===7*1024*1024+5&&hg===big,'un archivo de 7 MB va en 3 trozos y llega idéntico');
  // 3. Copia completa
  await p.evaluate(()=>document.querySelector('#sAllExport').click());
  env=await llega(3);
  let cp=null;try{cp=JSON.parse(bytes(env[2]).toString('utf8'))}catch{}
  ok(/\.foricopia$/.test(env[2].nm)&&cp&&cp.type==='copia'&&cp.kv.some(e=>e[0]==='board2'),'«Copia completa» llega a la app entera');
  // 4. Un enlace de descarga tocado de verdad
  await p.evaluate(()=>{const a=document.createElement('a');a.id='dlx';a.download='prueba.fori';a.href=URL.createObjectURL(new Blob(['{"a":1}'],{type:'application/json'}));a.textContent='x';a.style='position:fixed;left:10px;top:10px;z-index:99999';document.body.append(a)});
  await p.click('#dlx');env=await llega(4);
  ok(env[3]&&env[3].nm==='prueba.fori'&&bytes(env[3]).toString()==='{"a":1}','tocar un enlace de descarga también llega a la app');
  // 5. Guardar todas en PDF: la página que se imprimiría llega a la app
  await p.evaluate(()=>document.querySelector('#dlx').remove());
  await p.click('#pageLbl');await p.click('#pop >> text=Guardar todas en PDF');
  env=await llega(5,8000);
  const pdf=env[4]&&bytes(env[4]).toString('utf8');
  ok(!!pdf&&env[4].dest==='imprimir'&&/@page/.test(pdf)&&(pdf.match(/<img src="data:image\/jpeg/g)||[]).length===1,'«Guardar todas en PDF» manda a la app la página para imprimir');
  ok(descargas===0&&!env.some(e=>e.err||e.aviso),'nada se descarga por el navegador ni da error');
  await ctx.close();
  // en Chrome (sin la APK) no hay window.ForiAndroid: aunque se cargara, no cambia nada
  const c2=await b.newContext({acceptDownloads:true});const q=await c2.newPage();await q.goto(url);await q.waitForTimeout(600);
  await q.evaluate(shim);
  const [dl]=await Promise.all([q.waitForEvent('download',{timeout:5000}).catch(()=>null),q.evaluate(()=>document.querySelector('#sExport').click())]);
  ok(!!dl&&await q.evaluate(()=>!document.documentElement.classList.contains('fori-android')&&getComputedStyle(document.querySelector('#btnFs')).display!=='none'),'sin la APK el puente no hace nada y las descargas son las de siempre');
  await c2.close();
  ok(!errs.length,'sin errores en las pruebas del puente de Android'+(errs.length?': '+errs.join(' | '):''));
}
/* Pintar encima (38b-modo-capa.js): ?capa=1 es una hoja transparente que no lee ni guarda nada, con su barra y sus órdenes
   para la APK; el botón «Pintar encima» solo sale en Android */
async function capa(b,url){
  console.log('\nPintar encima (modo capa)');
  const drag=async(pg,x0,y0,x1,y1)=>{await pg.mouse.move(x0,y0);await pg.mouse.down();await pg.mouse.move(x1,y1,{steps:6});await pg.mouse.up()};
  const keys=pg=>pg.evaluate(()=>new Promise(r=>{const q=indexedDB.open('fori',1);q.onsuccess=()=>{try{const st=q.result.transaction('kv').objectStore('kv'),a=st.getAllKeys();a.onsuccess=()=>r(a.result.map(String).sort())}catch{r([])}}}));
  const ctx=await b.newContext({viewport:{width:1920,height:1080}});
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  // 1. Fori normal con algo pintado y ajustes propios
  await p.goto(url);await p.waitForTimeout(800);
  await drag(p,500,300,800,380);await p.waitForTimeout(900);
  await p.evaluate(()=>{const s=JSON.parse(localStorage.getItem('fori-v1')||'{}');s.students=['Lucía','Mario'];s.view='clean';localStorage.setItem('fori-v1',JSON.stringify(s))});
  const k0=await keys(p),ls0=await p.evaluate(()=>localStorage.getItem('fori-v1'));
  ok(k0.includes('board2')&&k0.length>=2,'(preparación) la pizarra normal está guardada');
  // 2. La capa, con un ForiAndroid simulado que apunta las órdenes
  await p.addInitScript(()=>{window.__ord=[];window.ForiAndroid={capa(o){window.__ord.push(o)},aviso(){},version(){return 'prueba'}}});
  await p.goto(url+'?capa=1');await p.waitForTimeout(800);
  ok(await p.evaluate(()=>window.__foriOK===true&&document.documentElement.classList.contains('capa')),'?capa=1 arranca en modo capa');
  ok(await p.evaluate(()=>__fori.pages.length===1&&__fori.pages[0].strokes.length===0),'la capa empieza vacía (no carga la pizarra guardada)');
  ok(await p.evaluate(()=>['#top','#left','#right','#dock','#bg'].every(s=>getComputedStyle(document.querySelector(s)).display==='none')&&getComputedStyle(document.querySelector('#capaBar')).display!=='none'),'solo se ve la barra de la capa');
  ok(await p.evaluate(()=>!document.querySelector('#toast')||getComputedStyle(document.querySelector('#toast')).display==='none'),'no sale ningún aviso al abrir (aunque Fori estuviera en modo limpio)');
  await drag(p,300,200,600,300);await drag(p,300,500,700,520);
  ok(await p.evaluate(()=>__fori.pages[0].strokes.length===2&&__fori.pages[0].strokes[0].color==='#e03131'),'se pinta en la capa (rojo por defecto)');
  const shot=await p.screenshot({omitBackground:true,clip:{x:1000,y:100,width:20,height:20}});
  ok(await p.evaluate(b64=>new Promise(r=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=c.height=20;const x=c.getContext('2d');x.drawImage(i,0,0);r(x.getImageData(10,10,1,1).data[3]===0)};i.src='data:image/png;base64,'+b64}),shot.toString('base64')),'el fondo de la capa es transparente');
  // barra: color, grosor, fluorescente, borrador, deshacer, borrar todo
  await p.click('#capaBar [data-cc="#1e6fe0"]');await p.click('#capaBar [data-cs="12"]');await drag(p,300,700,600,720);
  ok(await p.evaluate(()=>{const s=__fori.pages[0].strokes.at(-1);return s.color==='#1e6fe0'&&s.size===12}),'la barra cambia color y grosor');
  await p.click('#capaBar [data-ct=marker]');await drag(p,800,700,1000,720);
  ok(await p.evaluate(()=>__fori.pages[0].strokes.at(-1).tool==='marker'),'fluorescente');
  await p.click('#capaBar [data-ct=eraser]');await drag(p,450,150,450,350);
  ok(await p.evaluate(()=>!__fori.pages[0].strokes.some(s=>s.points&&s.points.some(q=>Math.abs(q.x-450)<5&&Math.abs(q.y-250)<5))),'el borrador corta lo pintado');
  ok(await p.evaluate(()=>document.querySelector('#capaBar [data-ct=eraser]').classList.contains('on')&&!document.querySelector('#capaBar .cb-c.on')),'con el borrador no se marca ningún color');
  const n=await p.evaluate(()=>__fori.pages[0].strokes.length);
  await p.click('#capaClear');
  ok(await p.evaluate(()=>__fori.pages[0].strokes.length===0),'«Borrar todo» limpia la capa');
  await p.click('#capaUndo');
  ok(await p.evaluate(n=>__fori.pages[0].strokes.length===n,n),'«Deshacer» lo devuelve');
  // órdenes para la app
  await p.click('#capaUnder');
  ok(await p.evaluate(()=>__ord.at(-1)==='debajo'&&getComputedStyle(document.querySelector('#capaBar')).display==='none'),'«Tocar debajo» avisa a la app y esconde la barra (lo pintado se queda)');
  await p.evaluate(()=>__foriCapa('pintar'));
  ok(await p.evaluate(()=>getComputedStyle(document.querySelector('#capaBar')).display!=='none'),'la burbuja trae de vuelta la barra');
  await p.click('#capaHide');ok(await p.evaluate(()=>__ord.at(-1)==='ocultar'),'«Ocultar» avisa a la app');
  await p.click('#capaClose');
  ok(await p.evaluate(()=>__ord.at(-1)!=='cerrar'&&/otra vez/.test(document.querySelector('#toast').textContent)),'con algo pintado, cerrar pide un segundo toque');
  await p.click('#capaClose');ok(await p.evaluate(()=>__ord.at(-1)==='cerrar'),'el segundo toque cierra');
  await p.click('#capaUnder');await p.evaluate(()=>__foriCapa('pintar'));
  // el sitio de la barra se recuerda (en su propia clave, no en los ajustes de Fori)
  await p.click('#capaBar .cb-grip');
  ok(await p.evaluate(()=>{const r=document.querySelector('#capaBar').getBoundingClientRect();return r.top<40}),'la barra se puede poner arriba');
  await p.waitForTimeout(1200);
  // 3. Nada de lo guardado ha cambiado
  ok(JSON.stringify(await keys(p))===JSON.stringify(k0),'la capa no escribe nada en IndexedDB');
  ok(await p.evaluate(()=>localStorage.getItem('fori-v1'))===ls0,'la capa no cambia los ajustes de Fori');
  await p.reload();await p.waitForTimeout(700);
  ok(await p.evaluate(()=>__fori.pages[0].strokes.length===0&&document.querySelector('#capaBar').getBoundingClientRect().top<40&&!!document.querySelector('#capaBar [data-ct=pen].on')),'al volver a abrirla empieza vacía, con la barra donde se dejó y con el lápiz (no con el borrador)');
  // barra dentro de la pantalla en varios tamaños
  for(const [w,hh] of [[1920,1080],[1280,720],[390,844],[844,390]]){
    await p.setViewportSize({width:w,height:hh});await p.waitForTimeout(150);
    ok(await p.evaluate(()=>[...document.querySelectorAll('#capaBar button')].every(e=>{const r=e.getBoundingClientRect();return r.width>=30&&r.left>=0&&r.top>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5})),`la barra de la capa cabe entera a ${w}×${hh}`);
  }
  // con el dedo en un móvil, en vertical y en horizontal (en vertical, data-lay=p dejaba la pizarra con 0 de ancho)
  for(const [w,hh] of [[390,844],[844,390]]){
    const cm=await b.newContext({viewport:{width:w,height:hh},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36 ForiAndroid/1.0.9 ForiCapa'});
    const pm=await cm.newPage();pm.on('pageerror',e=>errs.push(e.message));await pm.goto(url+'?capa=1');await pm.waitForTimeout(700);
    const cdp=await cm.newCDPSession(pm),tp=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,radiusX:5,radiusY:5}]});
    await tp('touchStart',100,120);for(let i=1;i<=8;i++){await tp('touchMove',100+i*20,120+i*15);await pm.waitForTimeout(16)}await tp('touchEnd');await pm.waitForTimeout(150);
    ok(await pm.evaluate(()=>{const r=document.querySelector('#stage').getBoundingClientRect();return __fori.pages[0].strokes.length===1&&r.width===innerWidth&&r.height===innerHeight}),`en un móvil a ${w}×${hh} la capa ocupa toda la pantalla y pinta con el dedo`);
    await cm.close();
  }
  // 4. Fori normal sigue con lo suyo
  await ctx.clearCookies();
  const q=await ctx.newPage();await q.goto(url);await q.waitForTimeout(900);
  ok(await q.evaluate(()=>__fori.pages.length===1&&__fori.pages[0].strokes.length===1&&!document.querySelector('#capaBar')),'después, Fori normal abre su pizarra como estaba');
  ok(await q.evaluate(()=>!document.querySelector('#btnCapa')),'sin Android no aparece «Pintar encima»');
  await ctx.close();
  // 5. Botón «Pintar encima» en Android
  const UA='Mozilla/5.0 (Linux; Android 13; PDI) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
  const c2=await b.newContext({viewport:{width:1280,height:800},userAgent:UA+' ForiAndroid/1.0.9'});
  const a=await c2.newPage();a.on('pageerror',e=>errs.push(e.message));
  await a.addInitScript(()=>{window.__abre=0;window.ForiAndroid={abrirCapa(){window.__abre++},aviso(){},version(){return '1'}}});
  await a.goto(url);await a.waitForTimeout(700);
  ok(await a.isVisible('#btnCapa'),'en la APK aparece «Pintar encima»');
  await a.click('#btnCapa');await a.waitForTimeout(100);
  ok(await a.evaluate(()=>__abre===0&&/Mantén pulsado/.test(document.querySelector('#toast').textContent)),'un toque corto no abre la capa (pide mantener pulsado)');
  await a.hover('#btnCapa');await a.mouse.down();await a.waitForTimeout(700);await a.mouse.up();await a.waitForTimeout(100);
  ok(await a.evaluate(()=>__abre===1),'mantener pulsado abre la capa de la APK');
  await a.evaluate(()=>{delete window.ForiAndroid.abrirCapa});
  await a.hover('#btnCapa');await a.mouse.down();await a.waitForTimeout(700);await a.mouse.up();await a.waitForTimeout(100);
  ok(await a.evaluate(()=>!!document.querySelector('dialog.capadlg[open]')&&/versión anterior/.test(document.querySelector('dialog.capadlg').textContent)),'con una APK antigua explica que hay que actualizarla');
  await c2.close();
  const c3=await b.newContext({viewport:{width:390,height:844},userAgent:UA+' Mobile'});
  const m=await c3.newPage();m.on('pageerror',e=>errs.push(e.message));
  await m.goto(url);await m.waitForTimeout(700);
  ok(await m.isVisible('#btnCapa'),'en Chrome de Android también aparece');
  ok(await m.evaluate(()=>{const t=document.querySelector('#top').getBoundingClientRect();return [...document.querySelectorAll('#top button')].filter(e=>e.getBoundingClientRect().width).every(e=>{const r=e.getBoundingClientRect();return r.left>=t.left-1&&r.right<=Math.min(innerWidth,t.right)+1})}),'la barra de arriba sigue cabiendo en un móvil Android en vertical');
  await m.hover('#btnCapa');await m.mouse.down();await m.waitForTimeout(700);await m.mouse.up();await m.waitForTimeout(200);
  const it=await m.evaluate(()=>__fori.capa.intent);
  ok(!!it&&it.startsWith('intent://capa#Intent;scheme=fori;package=es.fori.pizarra;')&&decodeURIComponent(it).includes('?sinapk=1'),'en Chrome abre la APK con fori://capa (y si no está, vuelve con ?sinapk=1)');
  await m.goto(url+'?sinapk=1');await m.waitForTimeout(700);
  ok(await m.evaluate(()=>!!document.querySelector('dialog.capadlg[open] a[href$="Fori.apk"]')&&location.search===''),'sin la APK explica cómo descargarla');
  await c3.close();
  ok(!errs.length,'sin errores en las pruebas de la capa'+(errs.length?': '+errs.join(' | '):''));
}
/* Barra de grosor (pulsación larga en los botones de grosor) y vista de todas las páginas */
async function paginas(b,url){
  console.log('\nGrosor y vista de páginas');
  const ctx=await b.newContext({viewport:{width:1920,height:1080}});
  const p=await ctx.newPage();
  const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(url);await p.waitForTimeout(800);
  const drag=async(x0,y0,x1,y1,n=6)=>{await p.mouse.move(x0,y0);await p.mouse.down();await p.mouse.move(x1,y1,{steps:n});await p.mouse.up()};
  const hold=async(sel,ms=750)=>{const r=await p.locator(sel).first().boundingBox();await p.mouse.move(r.x+r.width/2,r.y+r.height/2);await p.mouse.down();await p.waitForTimeout(ms);await p.mouse.up();await p.waitForTimeout(150)};
  const size=()=>p.evaluate(()=>__fori.T.size);
  const board=async()=>{await p.waitForTimeout(900);return readBoard(p)};
  // grosor
  await p.click('#left .sz[data-s="12"]');ok(await size()===12&&await p.isHidden('#pop'),'toque corto en Grueso: grosor 12, sin panel');
  await hold('#left .sz[data-s="6"]');
  ok(await p.isVisible('#pop .szp')&&await size()===12,'pulsación larga en Medio: abre la barra sin cambiar el grosor');
  ok(await p.$eval('#pop .szp-r',r=>r.value)==='12'&&await p.$eval('#pop .szp-n',n=>n.textContent)==='12','la barra empieza en el grosor actual');
  await p.$eval('#pop .szp-r',r=>{r.value='20';r.dispatchEvent(new Event('input',{bubbles:true}))});
  ok(await size()===20&&await p.$eval('#pop .szp-n',n=>n.textContent)==='20','mover la barra cambia el grosor (20)');
  await p.click('#pop [aria-label="Más grueso"]');ok(await size()===21,'botón + sube uno');
  await p.click('#pop [aria-label="Más fino"]');await p.click('#pop [aria-label="Más fino"]');ok(await size()===19,'botón − baja uno');
  for(let i=0;i<40;i++)await p.click('#pop [aria-label="Más grueso"]');ok(await size()===30,'no pasa de 30');
  await p.click('#pop .szp-q[data-q="3"]');ok(await size()===3&&await p.$eval('#pop .szp-q[data-q="3"]',b=>b.classList.contains('on')),'atajo Fino dentro del panel');
  await p.$eval('#pop .szp-r',r=>{r.value='17';r.dispatchEvent(new Event('input',{bubbles:true}))});
  ok(await p.$$eval('#left .sz.on',x=>x.length)===0,'con un grosor propio no se marca ninguno de los tres');
  await p.mouse.click(1000,900);ok(await p.isHidden('#pop'),'tocar la pizarra cierra el panel');
  await drag(400,300,900,300);let d=await board();
  ok(d.pages[0].strokes.at(-1).size===17,'el trazo se guarda con el grosor elegido (17)');
  await p.click('#left [data-tool=marker]');await hold('#left .sz[data-s="3"]');ok(await size()===17&&await p.isVisible('#pop .szp'),'también con el fluorescente');
  await p.keyboard.press('Escape');
  await p.click('#left [data-tool=text]');await p.mouse.click(400,600);
  ok(await p.$eval('#stage textarea, textarea',t=>t.style.fontSize)==='87px','texto con grosor 17: letra de 87 px');
  await p.keyboard.press('Escape');await p.click('#left [data-tool=pen]');
  for(const [s,f] of [[3,'32px'],[6,'48px'],[12,'72px']]){await p.click(`#left .sz[data-s="${s}"]`);await p.click('#left [data-tool=text]');await p.mouse.click(400,700);
    ok(await p.$eval('textarea',t=>t.style.fontSize)===f,`texto con grosor ${s}: letra de ${f}, como antes`);await p.keyboard.press('Escape');await p.click('#left [data-tool=pen]')}
  // barra Mínima
  await p.click('#top [data-pop=view], [data-pop=view]');await p.click('#pop >> text=Mínima');await p.waitForTimeout(200);
  await hold('#mini [aria-label=Grosor]');ok(await p.isVisible('#pop .szp'),'barra Mínima: pulsación larga abre la barra de grosor');
  await p.$eval('#pop .szp-r',r=>{r.value='9';r.dispatchEvent(new Event('input',{bubbles:true}))});
  ok(await size()===9&&await p.$eval('#mini .mdot',i=>i.style.width)==='18px','barra Mínima: el punto muestra el grosor');
  await p.click('#mini [aria-label=Grosor]');ok(await size()===12,'barra Mínima: toque corto pasa al grosor siguiente');
  await p.keyboard.press('Escape');await p.click('#mini [data-pop=view]');await p.click('#pop >> text=Completa');await p.waitForTimeout(200);
  // vista de páginas
  for(let i=0;i<4;i++){await p.click('#pageLbl');await p.click('#pop >> text=Página nueva');await drag(300+i*80,200,600,500)}
  await board();const ids=await p.evaluate(()=>__fori.pages.map(x=>x.id||null));
  await p.click('#pageLbl');await p.click('#pop >> text=Ver todas las páginas');await p.waitForTimeout(600);
  ok(await p.locator('#pagesView .pv-t').count()===5,'la vista muestra las 5 páginas');
  ok(await p.locator('#pagesView .pv-c').count()===5,'con su miniatura');
  ok(await p.$eval('#pagesView .pv-t.on',t=>t.dataset.i)==='4','marca la página en la que se está');
  const dark=await p.$eval('#pagesView .pv-t[data-i="2"] canvas',c=>{const x=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<x.length;i+=4)if(x[i]<100)n++;return n});
  ok(dark>20,'la miniatura enseña lo dibujado');
  const p3=await p.evaluate(()=>__fori.pages[2]),p5=await p.evaluate(()=>__fori.pages[4].strokes.length);
  await p.click('#pagesView .pv-t[data-i="2"] .pv-del');await p.waitForTimeout(300);
  ok(await p.locator('#pagesView .pv-t').count()===4&&await p.evaluate(()=>__fori.pages.length)===4,'la papelera borra esa página y la vista se actualiza');
  ok(await p.evaluate(()=>__fori.cur)===3&&await p.$eval('#pagesView .pv-t.on',t=>t.dataset.i)==='3','se sigue en la misma página');
  d=await board();ok(d.ids.length===4,'el borrado se guarda');
  await p.click('#toast button');await p.waitForTimeout(300);
  ok(await p.locator('#pagesView .pv-t').count()===5&&same(await p.evaluate(()=>__fori.pages.map(x=>x.id||null)),ids),'Deshacer la devuelve a su sitio');
  ok(await p.evaluate(()=>__fori.cur)===4,'y se sigue en la misma página');
  d=await board();ok(d.ids.length===5&&d.pages.every(Boolean),'deshacer se guarda');
  await p.click('#pagesView .pv-t[data-i="4"] .pv-del');await p.waitForTimeout(300);
  ok(await p.evaluate(()=>__fori.pages.length===4&&__fori.cur===3),'borrar la página actual lleva a la anterior');
  await p.click('#pagesView .pv-t[data-i="1"] .pv-go');await p.waitForTimeout(200);
  ok(await p.isHidden('#pagesView')&&await p.evaluate(()=>__fori.cur)===1,'tocar una miniatura lleva a esa página y cierra la vista');
  await p.click('#pageLbl');await p.click('#pop >> text=Ver todas las páginas');await p.waitForTimeout(300);
  await p.keyboard.press('Escape');ok(await p.isHidden('#pagesView'),'Escape cierra la vista');
  await p.click('#pageLbl');await p.click('#pop >> text=Ver todas las páginas');await p.waitForTimeout(300);
  for(let i=0;i<4;i++){await p.click('#pagesView .pv-t[data-i="0"] .pv-del');await p.waitForTimeout(150)}
  ok(await p.evaluate(()=>__fori.pages.length===1&&!__fori.pages[0].strokes.length),'borrarlas todas deja una página vacía');
  await p.click('#toast button');await p.waitForTimeout(200);
  ok(await p.evaluate(()=>__fori.pages.length===1&&__fori.pages[0].strokes.length>0),'Deshacer devuelve la última borrada');
  await p.click('#pagesView .pv-new');await p.waitForTimeout(200);
  ok(await p.isHidden('#pagesView')&&await p.evaluate(()=>__fori.pages.length===2&&__fori.cur===1),'«Página nueva» añade una al final y va a ella');
  await ctx.close();
  // móvil: botón único de grosor y vista de páginas
  const c2=await b.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  const m=await c2.newPage();m.on('pageerror',e=>errs.push(e.message));
  await m.goto(url);await m.waitForTimeout(800);
  const r=await m.locator('.szc').boundingBox();await m.mouse.move(r.x+r.width/2,r.y+r.height/2);await m.mouse.down();await m.waitForTimeout(750);await m.mouse.up();await m.waitForTimeout(150);
  const pb=await m.locator('#pop').boundingBox();
  ok(await m.isVisible('#pop .szp')&&pb.x>=0&&pb.y>=0&&pb.x+pb.width<=390&&pb.y+pb.height<=844,'390×844: la barra de grosor sale entera en pantalla');
  await m.keyboard.press('Escape');
  await m.click('#pageLbl');await m.click('#pop >> text=Ver todas las páginas');await m.waitForTimeout(300);
  const xb=await m.locator('#pagesView .pv-x').boundingBox(),db=await m.locator('#pagesView .pv-del').first().boundingBox();
  ok(xb.x+xb.width<=390&&db.x+db.width<=390,'390×844: la vista de páginas cabe (cerrar y papelera a la vista)');
  await c2.close();
  ok(!errs.length,'sin errores en las pruebas de grosor y páginas'+(errs.length?': '+errs.join(' | '):''));
}
/* Mover la pizarra y acercar o alejar (05j-vista.js) */
async function vista(b,url){
  console.log('\nMover la vista y zoom');
  const ctx=await b.newContext({viewport:{width:1920,height:1080}});
  const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
  await p.goto(url);await p.waitForTimeout(800);
  const drag=async(x0,y0,x1,y1,steps=10)=>{await p.mouse.move(x0,y0);await p.mouse.down();await p.mouse.move(x1,y1,{steps});await p.mouse.up()};
  const st=()=>p.evaluate(()=>{const g=__fori.pages[__fori.cur];return{v:g.v,cam:g.cam||null,size:g.size,n:g.strokes.length,strokes:g.strokes,undo:g.undo.length,lbl:document.querySelector('#viewCtl .vc-z').textContent,tool:__fori.T.tool}});
  const lg=(q,v)=>({x:(q.x-v.ox)/v.k,y:(q.y-v.oy)/v.k});
  const near=(a,b,t=.05)=>Math.abs(a.x-b.x)<=t&&Math.abs(a.y-b.y)<=t;
  const sb=await p.locator('#stage').boundingBox();
  ok(await p.isVisible('#viewCtl')&&await p.locator('#viewCtl button').count()===4,'abajo a la izquierda de la pizarra: Mano, −, porcentaje y +');
  ok((await st()).lbl==='100%','al empezar se ve la página entera (100%)');
  // 1. Mano: arrastrar sube lo escrito y no lo cambia de sitio en la página
  await drag(700,400,1100,500);
  let a=await st();const L1=a.strokes[0].pts.map(q=>lg(q,a.v)),y0=a.strokes[0].pts[0].y;
  await p.click('#viewCtl .vc-pan');ok((await st()).tool==='pan'&&await p.evaluate(()=>document.querySelector('#viewCtl .vc-pan').classList.contains('on')),'la Mano queda marcada');
  await drag(900,800,900,500);
  a=await st();
  ok(a.n===1,'con la Mano no se dibuja');
  ok(Math.abs(a.strokes[0].pts[0].y-(y0-300))<.5,'arrastrar 300 px sube lo escrito 300 px');
  ok(a.strokes[0].pts.every((q,i)=>near(lg(q,a.v),L1[i])),'en la página, el trazo sigue en el mismo sitio');
  ok(a.cam&&Math.abs(a.cam.y-300)<.5&&Math.abs(a.cam.z-1)<1e-9,'la vista guarda cuánto se ha movido');
  // 2. Volver a otra herramienta y escribir en el sitio nuevo (fuera de la página)
  await p.click('#viewCtl .vc-pan');ok((await st()).tool==='pen','pulsar otra vez la Mano vuelve al lápiz');
  await drag(700,sb.y+sb.height-80,1100,sb.y+sb.height-60);
  a=await st();const n2=a.strokes[1].pts.map(q=>lg(q,a.v));
  ok(a.n===2&&Math.min(...n2.map(q=>q.y))>a.size.h,'se escribe debajo de donde acababa la página');
  ok(await p.evaluate(()=>{const g=__fori.pages[__fori.cur],B=__fori.vista.pageBox(g,g.v,g.size);return B.y<=0&&B.y+B.h>g.size.h&&B.x<=0&&B.x+B.w>=g.size.w}),'la imagen, el PDF y las miniaturas incluyen lo escrito fuera de la página');
  // 3. Acercar y alejar con los botones
  await p.click('#viewCtl .vc-in');a=await st();
  ok(a.lbl==='125%'&&Math.abs(a.cam.z-1.25)<1e-9,'+ acerca (125%)');
  ok(a.strokes[0].pts.every((q,i)=>near(lg(q,a.v),L1[i]))&&near(lg(a.strokes[1].pts[0],a.v),n2[0]),'al acercar, lo escrito no cambia de sitio en la página');
  ok(Math.abs(a.strokes[0].size-6*1.25)<.01,'al acercar, el trazo se ve más grueso');
  for(let i=0;i<12;i++)await p.click('#viewCtl .vc-in',{force:true});
  a=await st();ok(a.lbl==='500%'&&await p.isDisabled('#viewCtl .vc-in'),'el aumento llega hasta 500% y + se apaga');
  for(let i=0;i<20;i++)await p.click('#viewCtl .vc-out',{force:true});
  a=await st();ok(a.lbl==='20%'&&await p.isDisabled('#viewCtl .vc-out'),'se aleja hasta 20% y − se apaga');
  ok(a.strokes[0].pts.every((q,i)=>near(lg(q,a.v),L1[i],.1)),'tras muchas idas y vueltas el trazo sigue en su sitio');
  await p.click('#viewCtl .vc-z');a=await st();
  ok(a.lbl==='100%'&&!a.cam,'el porcentaje vuelve a la página entera');
  ok(await p.evaluate(()=>{const g=__fori.pages[__fori.cur],f=__fori.vista.camView(g.size,null);return Math.abs(f.k-g.v.k)<1e-9&&Math.abs(f.ox-g.v.ox)<1e-6&&Math.abs(f.oy-g.v.oy)<1e-6}),'con la página entera la vista es la de siempre');
  ok(Math.abs(a.strokes[0].pts[0].y-y0)<.05,'lo escrito vuelve a su sitio de la pantalla');
  // 4. Rueda del ratón: mueve; Ctrl+rueda: acerca dejando quieto lo que está bajo el puntero
  await p.mouse.move(900,500);await p.mouse.wheel(0,200);await p.waitForTimeout(150);
  a=await st();ok(Math.abs(a.strokes[0].pts[0].y-(y0-200))<.5,'la rueda mueve la pizarra');
  const v0=a.v,q0=lg({x:900-sb.x,y:500-sb.y},v0);
  await p.keyboard.down('Control');await p.mouse.wheel(0,-200);await p.keyboard.up('Control');await p.waitForTimeout(150);
  a=await st();
  ok(a.cam.z>1.3&&near(lg({x:900-sb.x,y:500-sb.y},a.v),q0,.01),`Ctrl+rueda acerca (${Math.round(a.cam.z*100)}%) hacia el puntero`);
  // 5. Deshacer y rehacer con la vista cambiada
  await drag(800,300,1000,320);a=await st();const n3=a.strokes[2].pts.map(q=>lg(q,a.v));
  await p.click('#viewCtl .vc-out');await p.click('#btnUndo');a=await st();ok(a.n===2,'deshacer después de alejar quita el trazo');
  await p.click('#viewCtl .vc-out');await p.click('#btnRedo');a=await st();
  ok(a.n===3&&a.strokes[2].pts.every((q,i)=>near(lg(q,a.v),n3[i])),'rehacer lo devuelve a su sitio de la página');
  // 6. Se guarda y se conserva al recargar y al cambiar el tamaño de la pantalla
  await p.waitForTimeout(900);
  const rec=(await readBoard(p)).pages[0];
  ok(rec.cam&&Math.abs(rec.cam.z-a.cam.z)<1e-9&&Math.abs(rec.cam.y-a.cam.y)<1e-6,'la vista se guarda con la página');
  const scr=a.strokes[0].pts[0];
  await p.reload();await p.waitForTimeout(900);
  a=await st();ok(a.cam&&a.lbl===Math.round(rec.cam.z*100)+'%'&&near(a.strokes[0].pts[0],scr,.05),'al recargar se ve lo mismo y en el mismo sitio');
  await p.setViewportSize({width:1280,height:720});await p.waitForTimeout(400);
  a=await st();ok(a.cam&&Math.abs(a.cam.z-rec.cam.z)<1e-9&&Math.abs(a.cam.x-rec.cam.x)<1e-6&&Math.abs(a.cam.y-rec.cam.y)<1e-6&&a.strokes[0].pts.every((q,i)=>near(lg(q,a.v),L1[i])),'en una pantalla más pequeña se ve la misma parte con el mismo aumento');
  await p.setViewportSize({width:1920,height:1080});await p.waitForTimeout(400);
  // 7. Cada página tiene su vista; página nueva empieza entera
  await p.click('#pageLbl');await p.click('#pop >> text=Página nueva');a=await st();
  ok(a.lbl==='100%'&&!a.cam,'una página nueva se ve entera');
  await p.click('#pageLbl');await p.click('#pop >> text=Ver todas las páginas');await p.waitForTimeout(600);
  ok(await p.locator('#pagesView .pv-t').count()===2,'la vista de páginas funciona con una página movida');
  await p.keyboard.press('Escape');
  await p.click('[aria-label="Página anterior"]');
  await p.waitForTimeout(200);a=await st();ok(!!a.cam,'al volver a la primera página conserva su vista');
  // 8. Elegir un color con la Mano vuelve al lápiz
  await p.click('#viewCtl .vc-pan');await p.click('#recent .sw >> nth=1');ok((await st()).tool==='pen','elegir un color con la Mano pasa al lápiz');
  ok(!errs.length,'sin errores al mover y acercar'+(errs.length?': '+errs.join(' | '):''));
  await ctx.close();
  // 9. Con los dedos
  const tc=await b.newContext({viewport:{width:1280,height:800},hasTouch:true});
  const t=await tc.newPage();const e2=[];t.on('pageerror',e=>e2.push(e.message));
  await t.goto(url);await t.waitForTimeout(800);
  const cdp=await tc.newCDPSession(t),touch=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([id,x,y])=>({id,x,y,radiusX:4,radiusY:4}))});
  const ts=()=>t.evaluate(()=>{const g=__fori.pages[__fori.cur];return{n:g.strokes.length,z:g.cam?g.cam.z:1,cam:g.cam||null}});
  await touch('touchStart',[[1,500,400]]);await touch('touchStart',[[1,500,400],[2,700,400]]);
  for(let i=1;i<=6;i++){await touch('touchMove',[[1,500-i*17,400],[2,700+i*17,400]]);await t.waitForTimeout(20)}
  await touch('touchEnd',[[2,802,400]]);await touch('touchEnd',[]);await t.waitForTimeout(150);
  let r=await ts();ok(r.n>=1&&!r.cam,'sin la Mano, dos dedos a la vez dibujan y no mueven la vista');
  await t.evaluate(()=>__fori.pages[__fori.cur].strokes.length=0);
  await touch('touchStart',[[1,400,300]]);await t.waitForTimeout(60);await touch('touchMove',[[1,500,300]]);await touch('touchMove',[[1,600,300]]);
  await touch('touchStart',[[1,600,300],[2,900,500]]);await touch('touchMove',[[1,650,300],[2,1000,500]]);
  await touch('touchEnd',[[1,650,300]]);await touch('touchEnd',[]);await t.waitForTimeout(150);
  r=await ts();ok(r.n===2&&!r.cam,'dos dedos que llegan por separado siguen dibujando (dos trazos)');
  await t.tap('#viewCtl .vc-pan');
  await touch('touchStart',[[1,600,500]]);for(let i=1;i<=5;i++){await touch('touchMove',[[1,600,500-i*40]]);await t.waitForTimeout(20)}await touch('touchEnd',[]);await t.waitForTimeout(150);
  r=await ts();ok(r.n===2&&r.cam&&Math.abs(r.cam.y-200)<1,'con la Mano, un dedo mueve la pizarra');
  await t.click('#viewCtl .vc-z');
  await touch('touchStart',[[1,500,400]]);await touch('touchStart',[[1,500,400],[2,700,400]]);
  for(let i=1;i<=6;i++){await touch('touchMove',[[1,500-i*17,400],[2,700+i*17,400]]);await t.waitForTimeout(20)}
  await touch('touchEnd',[[2,802,400]]);await touch('touchEnd',[]);await t.waitForTimeout(150);
  r=await ts();ok(r.n===2&&Math.abs(r.z-2.02)<.05,`con la Mano, dos dedos acercan (${Math.round(r.z*100)}%) sin dibujar`);
  // tres dedos juntos sin la Mano: borran (05e-borrar-puno.js) y no mueven la vista
  await t.click('#viewCtl .vc-z');await t.tap('#viewCtl .vc-pan');
  await t.evaluate(()=>{const g=__fori.pages[__fori.cur];g.strokes.length=0});
  await touch('touchStart',[[1,300,600]]);for(let i=1;i<=8;i++)await touch('touchMove',[[1,300+i*60,600]]);await touch('touchEnd',[]);await t.waitForTimeout(100);
  const n0=(await ts()).n;
  await touch('touchStart',[[1,560,560]]);await touch('touchStart',[[1,560,560],[2,600,560]]);await touch('touchStart',[[1,560,560],[2,600,560],[3,580,600]]);
  for(let i=1;i<=6;i++){await touch('touchMove',[[1,560,560+i*15],[2,600,560+i*15],[3,580,600+i*15]]);await t.waitForTimeout(20)}
  await touch('touchEnd',[]);await t.waitForTimeout(200);
  r=await ts();ok(!r.cam&&n0===1,'sin la Mano, tres dedos juntos no mueven la vista'+(r.cam?' (se movió)':''));
  ok(!e2.length,'sin errores con los dedos'+(e2.length?': '+e2.join(' | '):''));
  await tc.close();
  // 10. En el modo capa y en el modo Libre no salen los botones; en el móvil caben dentro de la pizarra
  const c3=await b.newContext({viewport:{width:1280,height:800}});const q=await c3.newPage();
  await q.goto(url+'?capa=1');await q.waitForTimeout(700);ok(await q.isHidden('#viewCtl'),'en el modo capa no hay botones de vista');
  await q.goto(url);await q.waitForTimeout(700);
  await q.evaluate(()=>{const s=JSON.parse(localStorage.getItem('fori-v1')||'{}');s.view='clean';localStorage.setItem('fori-v1',JSON.stringify(s))});
  await q.reload();await q.waitForTimeout(700);ok(await q.isHidden('#viewCtl'),'en el modo Libre tampoco');
  await c3.close();
  const c4=await b.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});const m=await c4.newPage();
  await m.goto(url);await m.waitForTimeout(800);
  const vb=await m.locator('#viewCtl').boundingBox(),mb=await m.locator('#stage').boundingBox();
  ok(vb&&vb.x>=mb.x&&vb.y>=mb.y&&vb.x+vb.width<=mb.x+mb.width&&vb.y+vb.height<=mb.y+mb.height&&vb.width<mb.width*.7,`390×844: los botones caben dentro de la pizarra (${Math.round(vb.width)}×${Math.round(vb.height)})`);
  await c4.close();
}
server.listen(0,async()=>{
  const url=`http://localhost:${server.address().port}/`;
  // FORI_CHROME=1 usa el Chrome instalado en el equipo en vez del navegador de Playwright
  const b=await chromium.launch(process.env.FORI_CHROME?{channel:'chrome',args:['--no-sandbox']}:{});
  try{
    if(process.env.FORI_SOLO==='fondos'){await fondos(b,url);await plantillas(b,url);await b.close();server.close();console.log(fails.length?`\n${fails.length} fallo(s)`:'\nTodo correcto');process.exit(fails.length?1:0)}
    if(process.env.FORI_SOLO==='capa'){await capa(b,url);await b.close();server.close();console.log(fails.length?`\n${fails.length} fallo(s)`:'\nTodo correcto');process.exit(fails.length?1:0)}
    if(process.env.FORI_SOLO==='android'){await android(b,url);await b.close();server.close();console.log(fails.length?`\n${fails.length} fallo(s)`:'\nTodo correcto');process.exit(fails.length?1:0)}
    if(process.env.FORI_SOLO==='copia'){await copia(b,url);await b.close();server.close();console.log(fails.length?`\n${fails.length} fallo(s)`:'\nTodo correcto');process.exit(fails.length?1:0)}
    if(process.env.FORI_SOLO==='vista'){await vista(b,url);await b.close();server.close();console.log(fails.length?`\n${fails.length} fallo(s)`:'\nTodo correcto');process.exit(fails.length?1:0)}
    if(process.env.FORI_SOLO==='paginas'){await paginas(b,url);await b.close();server.close();console.log(fails.length?`\n${fails.length} fallo(s)`:'\nTodo correcto');process.exit(fails.length?1:0)}
    if(process.env.FORI_SOLO==='formas'){await formas(b,url);await b.close();server.close();console.log(fails.length?`\n${fails.length} fallo(s)`:'\nTodo correcto');process.exit(fails.length?1:0)}
    const p=await b.newPage({viewport:{width:1920,height:1080}});
    const errs=[];p.on('pageerror',e=>errs.push(e.message));
    p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|ERR_/.test(m.text()))errs.push(m.text())});
    await p.goto(url);await p.waitForTimeout(800);
    ok(await p.evaluate(()=>window.__foriOK===true),'la app arranca');
    // dibujar un trazo
    await p.mouse.move(500,400);await p.mouse.down();await p.mouse.move(800,450,{steps:5});await p.mouse.up();
    // herramientas de la barra derecha
    for(const id of await p.$$eval('#right [data-win]',bs=>bs.map(b=>b.dataset.win).filter(i=>i!=='spot'&&i!=='noise'))){
      await p.click(`#right [data-win="${id}"]`);await p.waitForTimeout(80);
      ok(await p.locator('.win').count()>0,`abre «${id}»`);
      await p.click(`#right [data-win="${id}"]`);
    }
    // herramientas de matemáticas
    for(const id of await p.evaluate(()=>__fori.REG.tools.filter(t=>t.group==='mates'&&!t.hidden).map(t=>t.id))){
      await p.click('#btnTools');await p.click(`#pop [data-tid="${id}"]`);await p.waitForTimeout(80);ok(await p.isHidden('#pop'),`abre «${id}» desde el cajón`)}
    await p.click('#dock >> text=Reiniciar');
    // páginas
    await p.click('#pageLbl');await p.click('#pop >> text=Página nueva');
    ok((await p.textContent('#pageLbl')).includes('2/2'),'crea una página nueva');
    ok(errs.length===0,'sin errores en la consola'+(errs.length?': '+errs.join(' | '):''));
    // arrancar con ajustes guardados poco habituales (zonas, modo mínimo, ruleta, tema oscuro…)
    for(const extra of [{zoneN:4},{zoneN:2,view:'mini'},{view:'clean',theme:'dark',pickerMode:'wheel'},{ui:1.3,pautaSize:1.35},{pautaSize:1.8},{pautaSize:2.4}]){
      await p.evaluate(x=>{const k='fori-v1',s=JSON.parse(localStorage.getItem(k)||'{}');localStorage.setItem(k,JSON.stringify({...s,...x}))},extra);
      const e2=[];const h=e=>e2.push(e.message);p.on('pageerror',h);
      await p.reload();await p.waitForTimeout(700);p.off('pageerror',h);
      ok(await p.evaluate(()=>window.__foriOK===true)&&!e2.length,'arranca con '+JSON.stringify(extra)+(e2.length?': '+e2.join(' | '):''));
    }
    ok(await p.evaluate(()=>[...document.querySelectorAll('#sPauta option')].map(o=>o.value+':'+o.textContent).join()==='0.75:Extra pequeña,1:Pequeña,1.35:Mediana,1.8:Grande,2.4:Extra grande'),'el tamaño de pauta tiene cinco opciones, hasta «Extra grande»');
    await registro(b,url);
    await pantallas(b,url);
    // versión de caché: la genera build.py y coincide con lo publicado; repetir la construcción no la cambia
    {console.log('\nVersión de caché');const {execSync}=require('child_process'),sw=()=>fs.readFileSync(path.join(ROOT,'sw.js'),'utf8'),ix=()=>fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
      const s0=sw(),i0=ix();execSync('python3 tools/build.py',{cwd:ROOT});
      ok(/const CACHE = 'fori-[0-9a-f]{8}';/.test(s0),'sw.js lleva una versión de caché generada');
      ok(sw()===s0&&ix()===i0,'index.html y sw.js están al día: construir otra vez no cambia nada')}
    await pizarra(b,url);
    await guardado(b,url);
    await copia(b,url);
    await android(b,url);
    await capa(b,url);
    await fondos(b,url);
    await plantillas(b,url);
    await formas(b,url);
    await paginas(b,url);
    await vista(b,url);
  }catch(e){fails.push(String(e));console.log(e)}
  await b.close();server.close();
  console.log(fails.length?`\n${fails.length} fallo(s)`:'\nTodo correcto');process.exit(fails.length?1:0);
});
