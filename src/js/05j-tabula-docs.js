/* ============ Documentos enviados desde Tabula («Mostrar en Fori») ============ */
// Tabula (mismo dominio, /tabula/) deja el envío en su propia base IndexedDB «tabula-afori» (almacén «envio», clave «ultimo»)
// y abre Fori con ?tabula=docs:
//   {v:1, app:'tabula', ts, titulo, archivos:[{nombre, tipo, blob}]}
//   tipo 'application/pdf': cada página del PDF → una página de Fori con la ficha de fondo.
//   tipo 'image/…' (también SVG, así llegan las fichas HTML y las de Charta ya convertidas): una página con la imagen de fondo.
// Fori solo lee (regla 1 de ECOSISTEMA.md): Tabula borra el envío anterior al hacer uno nuevo. Si tiene más de 30 min, se ignora.
const TBD_DB='tabula-afori',TBD_TTL=30*60e3,TBD_MAX=60;
function tbdLeer(){
  return new Promise(res=>{
    let q;try{q=indexedDB.open(TBD_DB)}catch{return res(null)}
    q.onupgradeneeded=()=>{try{q.transaction.abort()}catch{}}; // la base no existe: no se crea (es de Tabula)
    q.onerror=q.onblocked=()=>res(null);
    q.onsuccess=()=>{
      const db=q.result,fin=v=>{db.close();res(v)};
      try{const g=db.transaction('envio','readonly').objectStore('envio').get('ultimo');g.onsuccess=()=>fin(g.result||null);g.onerror=()=>fin(null)}
      catch{fin(null)}
    };
  });
}
// Imagen → «data:» para el fondo de la página (máx. 2000 px, fondo blanco). Si el navegador no deja leer el lienzo
// (Safari con fichas en SVG), se usa la imagen tal cual.
function tbdImagen(blob){
  return new Promise(res=>{
    const url=URL.createObjectURL(blob),im=new Image();
    const fin=v=>{URL.revokeObjectURL(url);res(v)};
    const tal=()=>{const fr=new FileReader();fr.onload=()=>fin(fr.result);fr.onerror=()=>fin(null);fr.readAsDataURL(blob)};
    im.onload=()=>{
      try{
        const w=im.naturalWidth||im.width,hh=im.naturalHeight||im.height;if(!w||!hh)return tal();
        const k=Math.min(1,2000/Math.max(w,hh)),c=document.createElement('canvas');
        c.width=Math.max(1,Math.round(w*k));c.height=Math.max(1,Math.round(hh*k));
        const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);
        fin(c.toDataURL('image/jpeg',.88));
      }catch{tal()}
    };
    im.onerror=()=>fin(null);
    im.src=url;
  });
}
const tbdValido=(d,ahora=Date.now())=>!!d&&d.v===1&&d.app==='tabula'&&Array.isArray(d.archivos)&&typeof d.ts==='number'&&ahora-d.ts<TBD_TTL&&d.ts-ahora<60e3;
// Entrada desde Tabula (se llama al arrancar, después de cargar la pizarra)
async function tbdEntrada(){
  if(new URLSearchParams(location.search).get('tabula')!=='docs')return;
  history.replaceState(null,'',location.pathname);
  const d=await tbdLeer();
  const fs=tbdValido(d)?d.archivos.filter(a=>a&&a.blob instanceof Blob&&typeof a.tipo==='string').slice(0,TBD_MAX):[];
  if(!fs.length){toast('No ha llegado ningún documento de Tabula. Vuelve a pulsar «Mostrar en Fori» en Tabula.');return}
  commitEditor();
  const list=[];let fallos=0,sinRed=false;
  for(let i=0;i<fs.length;i++){
    const a=fs[i];
    if(fs.length>1)toast(`Preparando ${i+1} de ${fs.length}…`);
    if(a.tipo==='application/pdf'){
      try{list.push(...await pdfToPages(a.blob))}catch(e){fallos++;if(e.message==='red')sinRed=true}
    }else if(a.tipo.startsWith('image/')){
      const src=await tbdImagen(a.blob);
      if(src){const pg=newPage('plain');pg.img=src;list.push(pg)}else fallos++;
    }else fallos++;
  }
  if(!list.length){toast(sinRed?'Para abrir un PDF la primera vez hace falta conexión a internet':'No se pudo abrir lo que llegó de Tabula');return}
  const vacia=pages.length===1&&!pages[0].strokes.length&&!pages[0].img&&!(pages[0].objs&&pages[0].objs.length);
  const at=vacia?0:cur+1;
  if(vacia)pages=list;else pages.splice(at,0,...list);
  gotoPage(at);list.forEach(p=>persist(p));
  const t=typeof d.titulo==='string'&&d.titulo?d.titulo.slice(0,80):'Documento';
  toast(`«${t}»: ${list.length===1?'1 página':list.length+' páginas'}. Escribe encima.`+(fallos?` (${fallos} no se ${fallos===1?'pudo':'pudieron'} abrir${sinRed?': falta conexión para el PDF':''})`:''));
}
