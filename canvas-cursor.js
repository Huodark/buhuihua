// A screen-space cursor follows mouse and pen hover independently of drawing.
// It never captures input or becomes part of a layer, export or undo entry.
let canvasCursor=null;
function initCanvasCursor(){
  const element=document.createElement('div');
  element.id='canvasCursor';element.hidden=true;element.setAttribute('aria-hidden','true');
  document.body.append(element);
  canvasCursor={element,point:null,raf:0,shape:''};
  const track=e=>{
    if(e.pointerType==='touch'){
      if(!state.penActive){canvasCursor.point=null;hideCanvasCursor()}
      return;
    }
    if(!['mouse','pen'].includes(e.pointerType))return;
    if(e.pointerType==='mouse'&&state.penActive)return;
    canvasCursor.point={x:e.clientX,y:e.clientY,id:e.pointerId,type:e.pointerType};
    refreshCanvasCursor();
  };
  for(const type of ['pointerover','pointermove','pointerdown','pointerup'])
    window.addEventListener(type,track,{passive:true});
  window.addEventListener('pointerout',e=>{
    if(!e.relatedTarget&&e.pointerId===canvasCursor.point?.id){canvasCursor.point=null;hideCanvasCursor()}
  });
  window.addEventListener('pointercancel',e=>{
    if(e.pointerId===canvasCursor.point?.id){canvasCursor.point=null;hideCanvasCursor()}
  });
  window.addEventListener('blur',()=>{canvasCursor.point=null;hideCanvasCursor()});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){canvasCursor.point=null;hideCanvasCursor()}
  });
  window.addEventListener('resize',refreshCanvasCursor);
  window.addEventListener('scroll',refreshCanvasCursor,true);
  for(const dialog of document.querySelectorAll('dialog')){
    new MutationObserver(refreshCanvasCursor).observe(dialog,{attributes:true,attributeFilter:['open']});
  }
}
function hideCanvasCursor(){
  if(!canvasCursor)return;
  canvasCursor.element.hidden=true;
  $('#stage').classList.remove('custom-canvas-cursor');
}
function refreshCanvasCursor(){
  if(!canvasCursor||canvasCursor.raf)return;
  canvasCursor.raf=requestAnimationFrame(renderCanvasCursor);
}
function renderCanvasCursor(){
  canvasCursor.raf=0;
  const {point:p,element}=canvasCursor,stage=$('#stage');
  const hit=p&&document.elementFromPoint(p.x,p.y);
  if(!state.showCursor||!p||document.hidden||document.querySelector('dialog[open]')||
      !hit||!stage.contains(hit)||hit.closest('button,input,select,a,[contenteditable=true],.floating-tools')){
    hideCanvasCursor();return;
  }
  const z=Number($('#canvasWrap').dataset.scale)||1;
  const round=['brush','eraser','smudge','liquify'].includes(state.tool);
  const diameter=Math.max(2,(state.tool==='liquify'?Math.max(4,state.size)*2:state.size)*z),r=diameter/2;
  // Hover has zero pressure. Show the configured tip size so it stays visible.
  const q=state.tool==='liquify'?1:Math.max(.01,Math.min(1,state.brushPreset?.roundness??1));
  const angle=state.tool==='liquify'?0:((state.brushPreset?.angle||0)+state.rotation)*180/Math.PI;
  const cross='<path d="M-7 0h5m4 0h5M0-7v5m0 4v5"/>';
  const icons={
    eyedropper:cross+'<path d="M6-6l8-8 4 4-8 8-5 1zM12-12l4 4"/>',
    fill:cross+'<path d="M6-12l7-7 9 9-7 7zM7-18l8 8m7 1q-4 5 0 5t0-5"/>',
    ellipse:cross+'<ellipse cx="13" cy="-11" rx="7" ry="5"/>',
    move:'<path d="M-10 0h20M0-10v20M-10 0l3-3m-3 3l3 3M10 0L7-3m3 3L7 3M0-10l-3 3m3-3l3 3M0 10l-3-3m3 3l3-3"/>',
    crop:cross+'<path d="M7-20v13h14M4-17h14v14"/>',
    hand:'<path d="M-6 8l-6-8q-1-3 2-2l4 3V-9q1-3 3 0v6-10q2-3 3 0v10-9q2-3 3 0v9-6q2-3 3 0V4q0 5-4 8h-5z"/>'
  };
  const ring=round?`<ellipse rx="${r}" ry="${Math.max(1,r*q)}" transform="rotate(${angle})"/><path d="M-2 0h4M0-2v4"/>`:'';
  const shape=ring||(icons[state.tool]||cross),extent=round?Math.max(12,diameter+8):52;
  const key=state.tool+'|'+extent+'|'+shape;
  if(key!==canvasCursor.shape){
    element.innerHTML=`<svg xmlns="http://www.w3.org/2000/svg" width="${extent}" height="${extent}" viewBox="${-extent/2} ${-extent/2} ${extent} ${extent}"><g class="cursor-light">${shape}</g><g class="cursor-dark">${shape}</g></svg>`;
    canvasCursor.shape=key;
  }
  element.dataset.tool=state.tool;
  element.style.transform=`translate3d(${p.x}px,${p.y}px,0)`;
  element.hidden=false;stage.classList.add('custom-canvas-cursor');
}
