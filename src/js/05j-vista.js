/* ============ Vista de la página: mover el lienzo y acercar o alejar ============
   Cada página puede llevar p.cam = {z,x,y}:
   - z: aumento respecto a «página entera» (1 = como siempre; de CAM_MIN a CAM_MAX).
   - x,y: cuánto se ha movido el centro de la vista respecto al centro de la página, en coordenadas lógicas.
   Sin cam la página se ve entera y centrada, igual que antes. La vista de la pantalla (p.v) sale de camView(p.size,p.cam)
   y se aplica con remapPage (ver 05-pizarra.js): lo dibujado, el historial, la pauta y la ficha se mueven juntos y nada
   cambia de sitio en la página. Como cam va en coordenadas de la página, al girar la pantalla o cambiar de modo se sigue
   viendo la misma parte con el mismo aumento.
   Se guarda en el registro de la página (05a-guardado.js); una versión antigua de Fori lo ignora y ve la página entera.
   Las lecciones y los .fori no lo llevan (se abren siempre con la página entera).
   Gestos:
   - Mano (botón de la esquina de la pizarra): un dedo arrastra la pizarra; dos dedos, además, acercan o alejan.
   - Con cualquier herramienta, dos dedos que se apoyan casi a la vez (menos de 0,2 s y sin haber movido el primero)
     mueven y acercan, sin dibujar. Si se apoyan por separado, siguen siendo dos trazos (varios alumnos a la vez).
     No se hace con la pizarra dividida en zonas ni con un lápiz apoyado.
   - Ratón: rueda = mover (Mayús: en horizontal); Ctrl + rueda o pellizco del panel táctil = acercar o alejar;
     botón central = arrastrar.
   - Botones − y + (acercan desde el centro) y el porcentaje, que vuelve a la página entera.
   En el modo capa (pintar encima de otras apps) no hay nada de esto. */
const CAM_MIN=.2,CAM_MAX=5,CAM_STEP=1.25;
function camOk(c){return !!c&&typeof c==='object'&&[c.z,c.x,c.y].every(n=>typeof n==='number'&&isFinite(n))&&c.z>0}
function camClean(c){return camOk(c)?{z:clamp(c.z,CAM_MIN,CAM_MAX),x:c.x,y:c.y}:null}
// Vista de la pantalla para una página de tamaño `size` con la cámara `cam` (sin cam: la página entera, como viewFor)
function camView(size,cam){
  const f=viewFor(size);if(!camOk(cam))return f;
  const W=stage.clientWidth,H=stage.clientHeight,k=f.k*cam.z,cx=size.w/2+cam.x,cy=size.h/2+cam.y;
  return{k,ox:W/2-k*cx,oy:H/2-k*cy};
}
// Al revés: la cámara que da la vista v (null si es la página entera)
function camOf(size,v){
  const f=viewFor(size),W=stage.clientWidth,H=stage.clientHeight;
  const z=v.k/f.k,x=(W/2-v.ox)/v.k-size.w/2,y=(H/2-v.oy)/v.k-size.h/2;
  return Math.abs(z-1)<1e-9&&Math.abs(x)<1e-6&&Math.abs(y)<1e-6?null:{z,x,y};
}
const camZ=p=>camOk(p.cam)?p.cam.z:1;
function viewLimits(p){const fk=viewFor(p.size).k;return[fk*CAM_MIN,fk*CAM_MAX]}
// Pone la vista nv en la página actual: pasa lo dibujado a la vista nueva y lo repinta
function viewSet(nv){
  const p=P();
  if(!p.size||!viewOk(p.v))fitPage(p);
  remapPage(p,viewOk(p.v)?p.v:viewId(),nv);
  p.v=nv;p.cam=camOf(p.size,nv);
  redraw();drawLive();placeSelbar();placeHandle();viewUI();persist(p);
}
// Acerca (f>1) o aleja (f<1) dejando quieto el punto c de la pizarra (por defecto, el centro)
function viewZoom(f,c){
  if(CAPA)return;
  commitEditor();
  const p=P();fitPage(p);
  const v=p.v,[a,b]=viewLimits(p),k=clamp(v.k*f,a,b);
  c=c||{x:stage.clientWidth/2,y:stage.clientHeight/2};
  if(Math.abs(k-v.k)<1e-12)return;
  viewSet({k,ox:c.x-(c.x-v.ox)*k/v.k,oy:c.y-(c.y-v.oy)*k/v.k});
}
function viewPan(dx,dy){
  if(CAPA||(!dx&&!dy))return;
  commitEditor();
  const p=P();fitPage(p);
  viewSet({k:p.v.k,ox:p.v.ox+dx,oy:p.v.oy+dy});
}
// Vuelve a la página entera
function viewReset(){
  commitEditor();
  const p=P();if(!p.cam){viewUI();return}
  p.cam=null;fitPage(p);persist(p);
  redraw();drawLive();placeSelbar();placeHandle();viewUI();
}

/* --- Botones de la esquina: Mano, −, porcentaje (página entera) y + --- */
let panPrev='pen'; // herramienta a la que vuelve al soltar la Mano
function panToggle(){
  commitEditor();
  if(T.tool==='pan')T.tool=panPrev==='pan'?'pen':panPrev;else{panPrev=T.tool;T.tool='pan'}
  refreshTools();closePop();
}
const viewCtl=h('div',{id:'viewCtl'},
  h('button',{class:'vc-pan','data-tool':'pan','aria-label':'Mano: mover la pizarra',title:'Mano: arrastra para mover la pizarra; con dos dedos, acerca o aleja',onclick:panToggle},ico('hand')),
  h('button',{class:'vc-out','aria-label':'Alejar',title:'Alejar',onclick:()=>viewZoom(1/CAM_STEP)},ico('minus')),
  h('button',{class:'vc-z','aria-label':'Ver la página entera',title:'Ver la página entera'},'100%'),
  h('button',{class:'vc-in','aria-label':'Acercar',title:'Acercar',onclick:()=>viewZoom(CAM_STEP)},ico('plus')));
$('.vc-z',viewCtl).addEventListener('click',viewReset);
stage.append(viewCtl);
function viewUI(){
  const p=P();if(!p)return;
  const z=camZ(p),b=$('.vc-z',viewCtl);
  b.textContent=Math.round(z*100)+'%';
  viewCtl.classList.toggle('moved',!!p.cam);
  $('.vc-out',viewCtl).disabled=z<=CAM_MIN+1e-6;$('.vc-in',viewCtl).disabled=z>=CAM_MAX-1e-6;
}
REG.pageUI.push(viewUI);

/* --- Gestos sobre la pizarra --- */
const GV={pts:new Map(),v0:null,c0:null,d0:0,raf:0,touch:new Map()};
// GV.touch: dedos apoyados en la pizarra {t0, p0, p}, para reconocer dos dedos que llegan a la vez
dr.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'){const q=pt(e);GV.touch.set(e.pointerId,{t0:performance.now(),p0:q,p:q})}},true);
dr.addEventListener('pointermove',e=>{const t=GV.touch.get(e.pointerId);if(t)t.p=pt(e)},true);
for(const ev of ['pointerup','pointercancel'])dr.addEventListener(ev,e=>GV.touch.delete(e.pointerId),true);
function gvMid(){
  const ps=[...GV.pts.values()].slice(0,2);
  return ps.length>1?{x:(ps[0].x+ps[1].x)/2,y:(ps[0].y+ps[1].y)/2,d:Math.hypot(ps[0].x-ps[1].x,ps[0].y-ps[1].y)}:{x:ps[0].x,y:ps[0].y,d:0};
}
function gvBase(){ // cada vez que se apoya o se levanta un dedo, el gesto vuelve a contar desde aquí
  if(!GV.pts.size)return;
  fitPage(P());GV.v0={...P().v};GV.c0=gvMid();GV.d0=GV.c0.d;
}
function gvApply(){
  if(GV.raf){cancelAnimationFrame(GV.raf);GV.raf=0}
  if(!GV.pts.size||!GV.v0)return;
  const m=gvMid(),v0=GV.v0,[a,b]=viewLimits(P());
  const k=GV.pts.size>1&&GV.d0>20&&m.d>0?clamp(v0.k*m.d/GV.d0,a,b):v0.k;
  const nv={k,ox:m.x-(GV.c0.x-v0.ox)*k/v0.k,oy:m.y-(GV.c0.y-v0.oy)*k/v0.k},v=P().v;
  if(Math.abs(nv.k-v.k)>1e-12||Math.abs(nv.ox-v.ox)>.01||Math.abs(nv.oy-v.oy)>.01)viewSet(nv);
}
function gvAdd(id,q){GV.pts.set(id,q);gvBase();dr.style.cursor='grabbing'}
// Lo llama el pointerdown de la pizarra (05-pizarra.js) antes que nada: true = este dedo es para mover la vista
function viewDown(e){
  if(CAPA)return false;
  const mid=e.pointerType==='mouse'&&e.button===1;
  if(e.pointerType==='mouse'&&e.button!==0&&!mid)return false;
  if(T.tool==='pan'||mid||GV.pts.size){ // con la Mano, o un dedo más en un gesto que ya está en marcha
    e.preventDefault();commitEditor();closePop();
    try{dr.setPointerCapture(e.pointerId)}catch{}
    gvAdd(e.pointerId,pt(e));return true;
  }
  // dos dedos casi a la vez con cualquier herramienta: el primero deja de dibujar y los dos mueven la vista
  if(e.pointerType!=='touch'||pensDown||ZN.n>=2||active.size!==1)return false;
  const [id,s]=[...active][0],t=GV.touch.get(id);
  if(!t||id===e.pointerId||!s||s.pen||s.lasso||s.sel!==undefined||s.grpDrag||s.zone)return false;
  if(performance.now()-t.t0>200||Math.hypot(t.p.x-t.p0.x,t.p.y-t.p0.y)>16)return false;
  e.preventDefault();
  if(s.lp)clearTimeout(s.lp);
  active.delete(id);redraw();drawLive(); // lo poco que hubiera pintado el primer dedo desaparece
  try{dr.setPointerCapture(e.pointerId)}catch{}
  GV.pts.set(id,t.p);gvAdd(e.pointerId,pt(e));
  return true;
}
dr.addEventListener('pointermove',e=>{
  if(!GV.pts.has(e.pointerId))return;
  GV.pts.set(e.pointerId,pt(e));
  if(!GV.raf)GV.raf=requestAnimationFrame(()=>{GV.raf=0;gvApply()});
});
function gvEnd(e){
  if(!GV.pts.has(e.pointerId))return;
  GV.pts.set(e.pointerId,pt(e));gvApply();
  GV.pts.delete(e.pointerId);
  if(GV.pts.size)gvBase();
  else{GV.v0=null;refreshTools()}
}
dr.addEventListener('pointerup',gvEnd);
dr.addEventListener('pointercancel',gvEnd);
dr.addEventListener('wheel',e=>{
  if(CAPA)return;
  e.preventDefault();
  const m=e.deltaMode===1?40:e.deltaMode===2?stage.clientHeight:1;
  if(e.ctrlKey||e.metaKey){viewZoom(Math.exp(-e.deltaY*m*.0025),pt(e));return} // Ctrl+rueda, y el pellizco del panel táctil
  let dx=e.deltaX*m,dy=e.deltaY*m;
  if(e.shiftKey&&!dx){dx=dy;dy=0}
  viewPan(-dx,-dy);
},{passive:false});

/* --- Lo que ocupa una página: la página y, si algo se sale bastante de ella (se escribió tras mover la vista),
   también eso. Lo usa renderPage (imagen, PDF y miniaturas) para que no se pierda lo escrito fuera. --- */
function pageBox(p,v,L){
  const B={x:0,y:0,w:L.w,h:L.h};
  let x0=0,y0=0,x1=L.w,y1=L.h;
  for(const s of p.strokes){
    if(!s||s.tool==='eraser')continue;
    let b;try{b=bbox(s)}catch{continue}
    if(![b.x,b.y,b.w,b.h].every(isFinite))continue;
    x0=Math.min(x0,(b.x-v.ox)/v.k);y0=Math.min(y0,(b.y-v.oy)/v.k);
    x1=Math.max(x1,(b.x+b.w-v.ox)/v.k);y1=Math.max(y1,(b.y+b.h-v.oy)/v.k);
  }
  const M=24; // lo que se sale menos que esto (el grosor de un trazo junto al borde…) no cambia nada
  if(-x0>M||-y0>M||x1-L.w>M||y1-L.h>M){B.x=x0-12;B.y=y0-12;B.w=x1-x0+24;B.h=y1-y0+24}
  return B;
}
