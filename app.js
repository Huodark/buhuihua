const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const state={toolSettings:{brush:null,eraser:null,smudge:null},multiSelected:[],collapsedGroups:new Set(),layerGesture:null,smudgePull:.45,settingsTool:'brush',showCursor:true,penActive:false,brushPreset:null,brushHardness:.78,w:1600,h:1100,name:'未命名作品',layers:[],selected:0,tool:'brush',color:'#303934',hue:155,sat:0.18,val:0.22,size:18,opacity:1,smooth:.3,symmetry:false,zoom:1,rotation:0,pan:{x:0,y:0},history:[],future:[],drawing:false,drawPointerId:null,strokeDistanceToNext:0,start:null,activePointers:new Map(),pinch:null,pendingStrokePoints:[],strokeRaf:0,strokeRaw:null,lastTimelapseFrame:0,timelapseFrames:[],timelapseGeneration:0,timelapseCaptureBusy:false,timelapseForcePending:false,brushTip:null,brushName:'柔边圆笔',pointerMode:'pen',crop:null};
const toast=(s)=>{const el=$('#toast');el.textContent=s;el.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove('show'),2600)};
function rgbHex(r,g,b){return '#'+[r,g,b].map(x=>Math.round(x).toString(16).padStart(2,'0')).join('')}
function hsvToRgb(h,s,v){
  const hue=((h%360)+360)%360/60,c=v*s,x=c*(1-Math.abs(hue%2-1)),m=v-c;
  const rgb=hue<1?[c,x,0]:hue<2?[x,c,0]:hue<3?[0,c,x]:hue<4?[0,x,c]:hue<5?[x,0,c]:[c,0,x];
  return rgb.map(channel=>(channel+m)*255);
}
function setColor(){
  state.color=rgbHex(...hsvToRgb(state.hue,state.sat,state.val));
  $('#currentSwatch').style.background=state.color;
  $('#phoneSwatch').style.background=state.color;
  $('#colorHex').textContent=state.color.toUpperCase();
  $('#hueRange').value=state.hue;
  drawSquare();
}
function chooseColor(hex){
  const n=parseInt(hex.slice(1),16),r=(n>>16)/255,g=((n>>8)&255)/255,b=(n&255)/255;
  const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min;
  if(delta)state.hue=((max===r?(g-b)/delta:max===g?(b-r)/delta+2:(r-g)/delta+4)*60+360)%360;
  state.sat=max?delta/max:0;state.val=max;setColor();
}
function drawSquare(){
  const c=$('#colorSquare'),ctx=c.getContext('2d');
  // Use the same HSV conversion for every displayed pixel and for pointer selection.
  if(drawSquare.hue!==state.hue){
    const image=ctx.createImageData(c.width,c.height);
    for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
      const rgb=hsvToRgb(state.hue,x/(c.width-1),1-y/(c.height-1)),i=(y*c.width+x)*4;
      image.data[i]=rgb[0];image.data[i+1]=rgb[1];image.data[i+2]=rgb[2];image.data[i+3]=255;
    }
    drawSquare.image=image;drawSquare.hue=state.hue;
  }
  ctx.putImageData(drawSquare.image,0,0);
  const x=state.sat*(c.width-1),y=(1-state.val)*(c.height-1);
  ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);ctx.strokeStyle='#000';ctx.lineWidth=3;ctx.stroke();
  ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.stroke();
}
let colorPointerId=null;
function updateColorAt(e){
  const c=$('#colorSquare'),r=c.getBoundingClientRect();
  // Use the displayed rectangle, including fractional CSS pixels.
  const {left,top,width:w,height:h}=r;
  if(!w||!h||!Number.isFinite(e.clientX)||!Number.isFinite(e.clientY))return;
  state.sat=Math.max(0,Math.min(1,(e.clientX-left)/w));
  state.val=1-Math.max(0,Math.min(1,(e.clientY-top)/h));
  setColor();
}
function startColorPick(e){
  if(colorPointerId!==null||(e.button!==undefined&&e.button!==0))return;
  e.preventDefault();colorPointerId=e.pointerId;
  try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}
  updateColorAt(e);
}
function moveColorPick(e){if(e.pointerId===colorPointerId){e.preventDefault();updateColorAt(e)}}
function endColorPick(e){
  if(e.pointerId!==colorPointerId)return;
  if(e.type!=='pointercancel'&&e.type!=='lostpointercapture')updateColorAt(e);
  const canvas=$('#colorSquare'),id=colorPointerId;colorPointerId=null;
  try{if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id)}catch{}
}
function mkLayer(name='图层',type='paint'){const c=document.createElement('canvas');c.width=state.w;c.height=state.h;c.className='layer-canvas';c.dataset.type=type;return {name,canvas:c,visible:true,opacity:1,blend:'source-over',alpha:false,reference:false,clip:false,type}}
function applyLayerAppearance(layer,refresh=true){
  layer.canvas.style.opacity=layer.opacity;
  layer.canvas.style.mixBlendMode=layer.blend==='source-over'?'normal':layer.blend==='lighter'?'plus-lighter':layer.blend;
  if(refresh)refreshClippingMasks();
}
function renderLayers(){const stack=$('#canvasStack');stack.innerHTML='';stack.style.width=state.w+'px';stack.style.height=state.h+'px';state.layers.forEach((l,i)=>{l.canvas.style.position='absolute';l.canvas.style.zIndex=i;l.canvas.style.display=l.visible?'block':'none';applyLayerAppearance(l,false);l.canvas.style.width=state.w+'px';l.canvas.style.height=state.h+'px';stack.append(l.canvas)});mountClippingSurfaces(stack);applyView();renderLayerList();syncLayerControls()}
const compactLayout=matchMedia('(max-width:760px), (max-height:540px) and (max-width:1000px)');
// Camera transforms are never baked into a layer or an export.
function rotateVector(x,y,angle){
  if(!angle)return {x,y};
  const c=Math.cos(angle),s=Math.sin(angle);
  return {x:x*c-y*s,y:x*s+y*c};
}
function resetView(){
  state.zoom=1;state.rotation=0;state.pan={x:0,y:0};state.pinch=null;
}
function applyView(){
  const stage=$('#stage'),wrap=$('#canvasWrap'),margin=compactLayout.matches?24:64;
  const fit=Math.min(Math.max(1,stage.clientWidth-margin)/state.w,Math.max(1,stage.clientHeight-margin)/state.h,1);
  const z=fit*state.zoom;
  wrap.style.width=state.w+'px';wrap.style.height=state.h+'px';
  const view=`translate(${state.pan.x}px,${state.pan.y}px) rotate(${state.rotation}rad)`;
  wrap.style.transform=`${view} scale(${z})`;
  wrap.dataset.scale=z;refreshCanvasCursor();
  const zoom=$('#zoomValue'),percent=Math.round(state.zoom*100)+'%';
  if(zoom.textContent!==percent)zoom.textContent=percent;
  const angle=$('#rotationValue'),degrees=Math.round(state.rotation*180/Math.PI);
  if(angle.textContent!==`↻ ${degrees}°`){
    angle.textContent=`↻ ${degrees}°`;
    $('#viewAngle').value=degrees;
    $('#viewAngleValue').textContent=degrees+'°';
  }
  const guide=$('#symmetryGuide');
  guide.style.height=state.h*z+'px';guide.style.transform=view;
}
function initViewControls(){
  const dialog=$('#rotationDialog');
  $('#viewRotation').onclick=()=>dialog.showModal();
  function turn(degrees){
    const angle=degrees*Math.PI/180;
    // Turning from the controls keeps the point at the viewport centre fixed.
    state.pan=rotateVector(state.pan.x,state.pan.y,angle-state.rotation);
    state.rotation=angle;applyView();rebaseTouchGesture();
  }
  $('#viewAngle').oninput=e=>turn(Number(e.target.value));
  $('#resetAngle').onclick=()=>turn(0);
  $('[data-action="fit"]').onclick=()=>{resetView();applyView();rebaseTouchGesture()};
}
function composite(){const canvas=document.createElement('canvas');canvas.width=state.w;canvas.height=state.h;drawCompositeLayers(canvas.getContext('2d'));return canvas}
function renderLayerList(){
  refreshClippingMasks(state.layers[state.selected]);
  const list=$('#layerList');list.replaceChildren();
  const visual=[...state.layers].reverse(),seenGroups=new Set();
  const syncRows=()=>list.querySelectorAll('.layer-item').forEach(row=>row.classList.toggle('multi-selected',state.multiSelected.includes(state.layers[+row.dataset.index])));
  for(const layer of visual){
    const index=state.layers.indexOf(layer);
    if(layer.groupId){
      const collapsed=state.collapsedGroups.has(layer.groupId);
      if(!seenGroups.has(layer.groupId)){
        seenGroups.add(layer.groupId);
        const members=visual.filter(item=>item.groupId===layer.groupId);
        const header=document.createElement('div');header.className='layer-group';header.dataset.groupId=layer.groupId;
        header.innerHTML=`<button class="group-collapse" type="button" aria-label="折叠或展开图层组">${collapsed?'›':'⌄'}</button><button class="group-eye" type="button" title="切换图层组可见性">${members.some(item=>item.visible)?'◉':'○'}</button><span class="group-title">${escapeHtml(layer.groupName||'新建组')}</span><span class="group-count">${members.length}</span>`;
        header.querySelector('.group-collapse').onclick=()=>{state.collapsedGroups.has(layer.groupId)?state.collapsedGroups.delete(layer.groupId):state.collapsedGroups.add(layer.groupId);renderLayerList()};
        header.querySelector('.group-eye').onclick=()=>{const show=members.some(item=>!item.visible);members.forEach(item=>item.visible=show);renderLayers()};
        list.append(header);
      }
      if(collapsed)continue;
    }
    const row=document.createElement('div');row.className='layer-item'+(index===state.selected?' selected':'')+(state.multiSelected.includes(layer)?' multi-selected':'');row.dataset.index=index;
    if(layer.groupId)row.classList.add('in-group');
    row.classList.toggle('is-clipped',!!layer.clip&&!!clippingBase(index));
    row.innerHTML=`<button type="button" class="layer-eye" title="显示或隐藏">${layer.visible?'◉':'○'}</button><canvas class="layer-thumb" width="78" height="58"></canvas><span class="layer-name" title="双击重命名">${escapeHtml(layer.name)}</span><span class="layer-lock">${layer.clip&&clippingBase(index)?'⌁':''}${layer.reference?'◎':''}${layer.alpha?'◧':''}</span><button type="button" class="layer-blend-badge" aria-haspopup="dialog" aria-controls="layerBlendDialog"></button>`;
    const badge=row.querySelector('.layer-blend-badge');updateBlendBadge(badge,layer);
    badge.onclick=e=>{e.stopPropagation();state.selected=index;state.multiSelected=[];syncRows();row.classList.add('selected');syncLayerControls();openLayerBlend(layer,badge)};
    row.querySelector('.layer-eye').onclick=e=>{e.stopPropagation();layer.visible=!layer.visible;renderLayers()};
    row.onclick=()=>{if(row.dataset.suppressClick){delete row.dataset.suppressClick;return}if(state.layerGesture?.handled)return;state.selected=index;state.multiSelected=[];syncLayerControls();syncRows();list.querySelectorAll('.layer-item').forEach(item=>item.classList.toggle('selected',item===row))};
    row.onpointerdown=e=>beginLayerListGesture(e,row);
    row.querySelector('canvas').getContext('2d').drawImage(layer.canvas,0,0,78,58);
    const nm=row.querySelector('.layer-name');
    nm.ondblclick=e=>{e.stopPropagation();nm.contentEditable=true;nm.focus()};
    nm.onblur=()=>{nm.contentEditable=false;layer.name=nm.textContent.trim()||'图层';nm.textContent=layer.name};
    nm.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();nm.blur()}};
    list.append(row);
  }
}
function beginLayerListGesture(e,row){
  if(e.button!==undefined&&e.button!==0||e.target.closest('button,.layer-name[contenteditable=true]'))return;
  clearTimeout(state.layerGesture?.timer);
  const g={pointerId:e.pointerId,pointerType:e.pointerType,row,index:+row.dataset.index,x:e.clientX,y:e.clientY,handled:false,dragging:false,timer:0};state.layerGesture=g;
  if(e.pointerType==='touch'||e.pointerType==='pen')g.timer=setTimeout(()=>{if(state.layerGesture===g){g.dragging=true;g.handled=true;row.classList.add('reordering')}},430);
}
function finishLayerListGesture(e){
  const g=state.layerGesture;if(!g||g.pointerId!==e.pointerId)return;
  clearTimeout(g.timer);
  if(g.handled){g.row.dataset.suppressClick='1';setTimeout(()=>delete g.row.dataset.suppressClick,400)}
  if(g.dragging){
    const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.layer-item');
    if(target){const source=state.layers[g.index],destination=state.layers[+target.dataset.index];if(source&&destination&&source!==destination&&(!source.groupId||source.groupId!==destination.groupId)){snapshot();let visual=[...state.layers].reverse();let block=source.groupId?visual.filter(item=>item.groupId===source.groupId):[source];visual=visual.filter(item=>!block.includes(item));let at=visual.indexOf(destination);if(e.clientY>target.getBoundingClientRect().top+target.getBoundingClientRect().height/2)at++;visual.splice(Math.max(0,at),0,...block);state.layers=visual.reverse();state.selected=state.layers.indexOf(source);renderLayers()}}
  }
  g.row.classList.remove('reordering','drop-target');state.layerGesture=null;
}
function handleLayerListPointerMove(e){
  const g=state.layerGesture;if(!g||g.pointerId!==e.pointerId)return;
  const dx=e.clientX-g.x,dy=e.clientY-g.y;
  if(!g.handled&&!g.dragging&&dx>34&&dx>Math.abs(dy)*1.25){
    clearTimeout(g.timer);g.handled=true;const layer=state.layers[g.index];
    state.multiSelected=state.multiSelected.includes(layer)?state.multiSelected.filter(item=>item!==layer):[...state.multiSelected,layer];
    g.row.classList.toggle('multi-selected',state.multiSelected.includes(layer));
    g.row.classList.toggle('selected',state.multiSelected.includes(layer));return;
  }
  if(g.pointerType==='mouse'&&!g.dragging&&Math.abs(dy)>5&&Math.abs(dy)>Math.abs(dx)){g.dragging=true;g.handled=true;g.row.classList.add('reordering')}
  if(g.dragging){const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('.layer-item');document.querySelectorAll('.layer-item.drop-target').forEach(el=>el.classList.remove('drop-target'));target?.classList.add('drop-target')}
}
function createLayerGroup(){
  const picked=state.multiSelected.filter(layer=>state.layers.includes(layer));
  if(picked.length<2)return toast('向右滑动至少两个图层以选择，再新建图层组');
  snapshot();const groupId='group-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,6),groupName='新建组';
  picked.forEach(layer=>{layer.groupId=groupId;layer.groupName=groupName});state.multiSelected=[];state.selected=state.layers.indexOf(picked[0]);renderLayers();syncLayerControls();toast('图层组已创建');
}
function escapeHtml(x){return x.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function syncLayerControls(){
  syncLiquifyScope();
  const layer=state.layers[state.selected];if(!layer)return;
  for(const [id,key] of [['alphaLock','alpha'],['referenceToggle','reference'],['clippingToggle','clip']]){
    const button=$('#'+id),active=key==='clip'?!!layer.clip&&!!clippingBase(state.selected):!!layer[key];
    button.classList.toggle('on',active);button.setAttribute('aria-pressed',String(active));
  }
  const button=$('#clippingToggle'),base=clippingBase(state.selected);
  button.disabled=!layer.clip&&!base;
  button.title=base?'按「'+base.name+'」的形状和透明度显示，关闭后保留全部笔画':'当前图层下方没有可用的基础图层';
}
function captureCanvas(){
  return {width:state.w,height:state.h,selected:state.selected,layers:state.layers.map(layer=>{
    syncLayerContent(layer);
    const {canvas,...metadata}=layer;
    return {...metadata,data:canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)};
  })};
}
// A stroke only needs the original pixels of tiles actually reached by a dab.
const tileSize=128, strokeHistoryLimit=48*1024*1024;
let strokePatch=null, strokeBytes=0;
function releaseEntry(entry){
  if(!entry?.pixels)return;
  for(const tile of entry.pixels.tiles.values()){
    strokeBytes-=tile.width*tile.height*4;
  }
  entry.pixels.tiles.clear();
}
function clearEntries(entries){for(const entry of entries)releaseEntry(entry);entries.length=0}
function resetHistory(){
  clearEntries(state.history);clearEntries(state.future);strokePatch=null;
}
function pushHistory(entry){
  // Preview tools read the top snapshot. Delay history eviction until we know
  // this contact did not turn into a pinch or a palm beside the stylus.
  if(isFingerStroke()&&fingerContact){fingerContact.entry=entry;state.history.push(entry);return}
  clearEntries(state.future);state.history.push(entry);
  if(state.history.length>35)releaseEntry(state.history.shift());
}
function snapshot(){if(state.drawing&&isInkTool())settleActiveStroke();pushHistory(captureCanvas())}
function saveStrokeTiles(ctx,x,y,radius){
  const patch=strokePatch;
  if(!patch||state.layers[patch.index]?.canvas!==ctx.canvas)return;
  invalidateClippingBase(state.layers[patch.index]);
  const x0=Math.max(0,Math.floor((x-radius)/tileSize)),y0=Math.max(0,Math.floor((y-radius)/tileSize));
  const x1=Math.min(state.w,x+radius),y1=Math.min(state.h,y+radius);
  for(let ty=y0*tileSize;ty<y1;ty+=tileSize)for(let tx=x0*tileSize;tx<x1;tx+=tileSize){
    const key=ty*state.w+tx;
    if(patch.tiles.has(key))continue;
    if(!patch.tiles.size)pushHistory({pixels:patch});
    const w=Math.min(tileSize,state.w-tx),h=Math.min(tileSize,state.h-ty),bytes=w*h*4;
    // Never evict part of a stroke. Keep the newest complete operation undoable.
    while(!isFingerStroke()&&strokeBytes+bytes>strokeHistoryLimit&&state.history.length>1)releaseEntry(state.history.shift());
    const tile=ctx.getImageData(tx,ty,w,h);
    patch.tiles.set(key,tile);strokeBytes+=bytes;
  }
}
function restore(entry){
  state.w=entry.width;state.h=entry.height;
  state.layers=entry.layers.map(({data,...metadata})=>{
    const layer=mkLayer(metadata.name,metadata.type);
    Object.assign(layer,metadata);
    layer.canvas.getContext('2d').putImageData(data,0,0);
    return layer;
  });
  state.selected=Math.min(entry.selected,state.layers.length-1);renderLayers();syncLayerControls();
}
function transferHistory(from,to){
  if(!from.length)return;
  const entry=from.pop();
  if(entry.pixels){
    const {index,tiles}=entry.pixels,ctx=state.layers[index].canvas.getContext('2d');
    // Swap only touched tiles in place. Undo and redo share the same memory budget.
    for(const [key,tile] of tiles){
      const x=key%state.w,y=Math.floor(key/state.w),w=tile.width,h=tile.height;
      const current=ctx.getImageData(x,y,w,h);
      ctx.putImageData(tile,x,y);
      tiles.set(key,current);
    }
    to.push(entry);
    state.selected=index;renderLayerList();syncLayerControls();
  }else if(entry.appearance){
    const {index,key,value}=entry.appearance, layer=state.layers[index];
    to.push({appearance:{index,key,value:layer[key]}});
    layer[key]=value;
    if(key==='clip')renderLayers();else{applyLayerAppearance(layer);renderLayerList()}syncLayerControls();
  }else{to.push(captureCanvas());restore(entry)}
}
function settleActiveStroke(){
  if(!state.drawing)return;
  if(isInkTool()){
    flushStrokePoints();finishRoundStroke();strokePatch=null;finishPointer();
  }else pointerUp({pointerId:state.drawPointerId,pointerType:state.penActive?'pen':'mouse',type:'interrupted',clientX:0,clientY:0});
}
function undo(){settleActiveStroke();transferHistory(state.history,state.future);scheduleStrokeRefresh()}
function redo(){settleActiveStroke();transferHistory(state.future,state.history);scheduleStrokeRefresh()}
const toolSettingKeys=['brushPreset','brushTip','brushHardness','brushName','size','opacity','smooth'];
function rememberToolSettings(){
  state.toolSettings[state.settingsTool]=Object.fromEntries(toolSettingKeys.map(key=>[key,state[key]]));
  state.toolSettings[state.settingsTool].source=brushSource;
}
function updateBrushControls(){
  syncSize(state.size);syncSmooth(Math.round(state.smooth*100));
  $('#opacityRange').value=Math.round(state.opacity*100);
  $('#opacityValue').textContent=Math.round(state.opacity*100)+'%';
  $('#brushName').textContent=state.brushName;
  const preset=state.brushPreset;
  $('#brushPreview').textContent=state.brushTip?'✦':state.brushHardness>=.9?'●':'◉';
  const dynamics=[preset?.pressureSize&&'大小',preset?.pressureOpacity&&'不透明度',preset?.pressureFlow&&'流量'].filter(Boolean);
  $('#brushDetails').textContent=dynamics.length?`压感随${dynamics.join('、')}变化`:'固定笔尖';
  const smudging=state.settingsTool==='smudge';
  $('#brushSettingsTitle').textContent=smudging?'涂抹参数':state.settingsTool==='eraser'?'橡皮参数':'笔刷参数';
  $('#opacityLabel').textContent=smudging?'涂抹强度':'不透明度';
  $('#smudgePullControl').hidden=!smudging;
  if(smudging)$('#brushDetails').textContent='轻压柔和混色，重压拖动颜色';
  if(preset?.compatibility)$('#brushDetails').textContent=(preset.compatibility==='original-tip'?'原始笔尖':'近似笔尖')+' · '+$('#brushDetails').textContent;
  renderBrushLibrary();
}
function updateCanvasCursor(){
  const cursor=state.showCursor?(['hand','move'].includes(state.tool)?'grab':'crosshair'):'none';
  $('#canvasStack').style.cursor=cursor;
  $('#stage').classList.toggle('hide-canvas-cursor',!state.showCursor);
  $('#showCursor').checked=state.showCursor;
  refreshCanvasCursor();
}
function setTool(t){
  if(state.drawing)pointerUp({pointerId:state.drawPointerId,pointerType:state.penActive?'pen':'mouse',type:'toolchange',clientX:0,clientY:0});
  const owner=isInkTool(t)?t:(state.settingsTool==='smudge'?'brush':state.settingsTool);
  if(owner!==state.settingsTool){
    rememberToolSettings();
    const settings=state.toolSettings[owner];
    state.settingsTool=owner;
    for(const key of toolSettingKeys)state[key]=settings[key];
    brushSource=settings.source;updateBrushControls();rememberToolSettings();
  }
  state.tool=t;
  $('.tool-options').classList.toggle('show-liquify',t==='liquify');
  $$('.tool[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===t));
  const names={brush:'画笔',eraser:'橡皮',eyedropper:'取色器',liquify:'液化 · 推',fill:'油漆桶',smudge:'涂抹工具',ellipse:'椭圆工具',move:'移动图层',crop:'裁剪画布',hand:'平移画布'};
  $('#activeName').textContent=names[t]||'画笔';
  $('#liquifyMode').style.display=t==='liquify'?'flex':'none';
  $('#activeGlyph').textContent=$(`[data-tool="${t}"] span`)?.textContent||'✎';updateCanvasCursor();
}
function point(e,rect=$('#canvasWrap').getBoundingClientRect(),z=Number($('#canvasWrap').dataset.scale)||1){
  // A rotated bounding box has a different top left but the same centre.
  const delta=rotateVector(e.clientX-rect.left-rect.width/2,e.clientY-rect.top-rect.height/2,-state.rotation);
  return {x:state.w/2+delta.x/z,y:state.h/2+delta.y/z,
    pressure:e.pointerType==='pen'?(Number.isFinite(e.pressure)?e.pressure:.45):.5};
}
function queueStrokeEvents(e){
  const wrap=$('#canvasWrap'),rect=wrap.getBoundingClientRect(),z=Number(wrap.dataset.scale)||1;
  const samples=e.getCoalescedEvents?.();
  for(const sample of samples?.length?samples:[e]){
    if(!Number.isFinite(sample.clientX)||!Number.isFinite(sample.clientY))continue;
    state.pendingStrokePoints.push(point({clientX:sample.clientX,clientY:sample.clientY,pressure:sample.pressure,pointerType:e.pointerType},rect,z));
  }
  if(!state.strokeRaf)state.strokeRaf=requestAnimationFrame(flushStrokePoints);
}
function flushStrokePoints(){
  if(state.strokeRaf){cancelAnimationFrame(state.strokeRaf);state.strokeRaf=0}
  if(!state.pendingStrokePoints.length||!state.drawing)return;
  const ctx=state.layers[state.selected].canvas.getContext('2d');
  const strength=Math.max(0,Math.min(1,state.smooth)),response=1-strength*.82;
  for(const raw of state.pendingStrokePoints){
    state.strokeRaw=raw;
    const p={x:state.last.x+(raw.x-state.last.x)*response,y:state.last.y+(raw.y-state.last.y)*response,
      pressure:state.last.pressure+(raw.pressure-state.last.pressure)*(1-strength*.65)};
    drawStrokeSegment(ctx,state.last,p,state.tool==='eraser',state.symmetry);
    state.last=p;
  }
  if(smudgeStroke)flushSmudge(ctx);
  flushRoundStroke();
  refreshClippingMasks();
  state.pendingStrokePoints.length=0;
  if(!isFingerStroke()&&!state.timelapseRaf)state.timelapseRaf=requestAnimationFrame(timelapseTick);
}
function timelapseTick(now){state.timelapseRaf=0;if(!state.drawing)return;if(now-state.lastTimelapseFrame>=300)captureTimelapseFrame();state.timelapseRaf=requestAnimationFrame(timelapseTick)}
function captureTimelapseFrame(force=false){if(isFingerStroke())return;if(state.timelapseCaptureBusy){if(force)state.timelapseForcePending=true;return}if(!force&&state.timelapseFrames.length>=1200)return;const now=performance.now(),generation=state.timelapseGeneration;if(!force&&now-state.lastTimelapseFrame<480)return;state.lastTimelapseFrame=now;const scale=Math.min(1,1280/state.w,1280/state.h),frame=document.createElement('canvas');frame.width=Math.max(1,Math.round(state.w*scale));frame.height=Math.max(1,Math.round(state.h*scale));const ctx=frame.getContext('2d');drawCompositeLayers(ctx,frame.width,frame.height);state.timelapseCaptureBusy=true;frame.toBlob(blob=>{frame.width=frame.height=0;state.timelapseCaptureBusy=false;if(blob&&generation===state.timelapseGeneration){state.timelapseFrames.push(blob);if(state.timelapseFrames.length>1200)state.timelapseFrames.shift()}if(state.timelapseForcePending){state.timelapseForcePending=false;captureTimelapseFrame(true)}},'image/jpeg',.76)}
function openTimelapse(){if(!state.timelapseFrames.length||state.strokeRefreshTimer)captureTimelapseFrame(true);$('#timelapseDialog').showModal()}
async function exportTimelapse(){const btn=$('#timelapseExport');if(state.timelapseFrames.length<2){toast('至少完成一笔绘画后再导出');return}if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream){toast('当前浏览器不支持视频导出，请使用最新版 Safari、Chrome 或 Edge');return}const mime=['video/mp4;codecs=h264','video/mp4','video/webm;codecs=vp9','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));if(!mime){toast('当前浏览器没有可用的视频编码格式');return}btn.disabled=true;btn.textContent='正在生成…';try{const first=await createImageBitmap(state.timelapseFrames[0]),canvas=document.createElement('canvas');canvas.width=first.width;canvas.height=first.height;const ctx=canvas.getContext('2d'),stream=canvas.captureStream(30),recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:5000000}),chunks=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};const stopped=new Promise(resolve=>recorder.onstop=resolve);recorder.start();for(const blob of state.timelapseFrames){const image=await createImageBitmap(blob);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0);image.close?.();if(stream.getVideoTracks()[0].requestFrame)stream.getVideoTracks()[0].requestFrame();await new Promise(resolve=>setTimeout(resolve,Math.max(40,1000/(+$('#timelapseSpeed').value||12))))}recorder.stop();await stopped;stream.getTracks().forEach(track=>track.stop());const ext=mime.includes('mp4')?'mp4':'webm',video=new Blob(chunks,{type:mime});download(video,(state.name||'绘画过程')+'-延时摄影.'+ext);toast('延时摄影视频已导出')}catch(err){console.error(err);toast('视频生成失败，请减少画布记录时长后重试')}finally{btn.disabled=false;btn.textContent='导出视频'}}

const tintCache=new WeakMap();function tintedTip(mask,color){let entry=tintCache.get(mask);if(!entry||entry.color!==color){let c=document.createElement('canvas');c.width=mask.width;c.height=mask.height;let x=c.getContext('2d');x.drawImage(mask,0,0);let d=x.getImageData(0,0,c.width,c.height),v=parseInt(color.slice(1),16),r=v>>16,g=(v>>8)&255,b=v&255;for(let i=0;i<d.data.length;i+=4){let a=mask.isAlphaMask?d.data[i+3]:(255-(d.data[i]+d.data[i+1]+d.data[i+2])/3)*d.data[i+3]/255;d.data[i]=r;d.data[i+1]=g;d.data[i+2]=b;d.data[i+3]=a}x.putImageData(d,0,0);entry={color,canvas:c};tintCache.set(mask,entry)}return entry.canvas}
function strokeSpacing(){
  if(state.tool==='smudge')return Math.max(.5,Math.min(6,state.size*.055));
  return Math.max(.5,state.size*(state.brushPreset?.spacing??.18));
}
function drawStrokeDab(ctx,x,y,pressure,erase,mirror,flow){
  if(smudgeStroke){smudgeStroke.points.push({x,y,pressure});return}
  if(flow===undefined)flow=1;
  stamp(ctx,x,y,pressure,erase,flow);
  if(mirror)stamp(ctx,state.w-x,y,pressure,erase,flow);
}
function drawStrokeSegment(ctx,a,b,erase=false,mirror=false){if(roundStroke){drawContinuousRoundSegment(a,b);return}const distance=Math.hypot(b.x-a.x,b.y-a.y);if(!distance)return;const step=strokeSpacing();let next=state.strokeDistanceToNext||step;for(;next<=distance;next+=step){const t=next/distance,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t,p=a.pressure+(b.pressure-a.pressure)*t;drawStrokeDab(ctx,x,y,p,erase,mirror)}state.strokeDistanceToNext=next-distance;while(state.strokeDistanceToNext<=0)state.strokeDistanceToNext+=step}
function stamp(ctx,x,y,p,erase,flow=1){
  const {scale,alpha}=brushPressure(state.brushPreset,p,ePressure);
  const size=Math.max(1,state.size*scale);
  // Include antialiasing and the corners of a rotated texture.
  const radius=Math.ceil(size*(state.brushTip?Math.SQRT1_2:.5))+2;
  if(x+radius<=0||y+radius<=0||x-radius>=state.w||y-radius>=state.h)return;
  saveStrokeTiles(ctx,x,y,radius);
  ctx.save();
  ctx.globalAlpha=state.opacity*alpha*flow;
  ctx.globalCompositeOperation=erase?'destination-out':state.layers[state.selected].alpha?'source-atop':'source-over';
  ctx.translate(x,y);
  const shape=state.brushPreset;
  if(shape){ctx.rotate(shape.angle);ctx.scale(shape.flipX?-1:1,(shape.flipY?-1:1)*shape.roundness)}
  if(state.brushTip){
    const tip=tintedTip(state.brushTip,state.color), factor=size/Math.max(tip.width,tip.height);
    ctx.drawImage(tip,-tip.width*factor/2,-tip.height*factor/2,tip.width*factor,tip.height*factor);
  }else{
    if(state.brushHardness<1){
      const radius=size/2,gradient=ctx.createRadialGradient(0,0,radius*state.brushHardness,0,0,radius);
      gradient.addColorStop(0,state.color);gradient.addColorStop(1,state.color+'00');
      ctx.fillStyle=gradient;ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);ctx.fill();
    }else{
      ctx.fillStyle=state.color;
      ctx.beginPath();ctx.arc(0,0,size/2,0,Math.PI*2);ctx.fill();
    }
  }
  ctx.restore();
}
let ePressure=false;
function floodFill(ctx,x,y){let ref=state.layers.find(l=>l.reference);let source=ref?ref.canvas:ctx.canvas;let src=source.getContext('2d').getImageData(0,0,state.w,state.h),dst=ctx.getImageData(0,0,state.w,state.h),ix=Math.floor(x),iy=Math.floor(y);if(ix<0||iy<0||ix>=state.w||iy>=state.h)return;let pos=(iy*state.w+ix)*4,target=[...src.data.slice(pos,pos+4)],col=parseInt(state.color.slice(1),16),fill=[col>>16,(col>>8)&255,col&255,Math.round(state.opacity*255)];if(target.every((v,i)=>Math.abs(v-fill[i])<4))return;let seen=new Uint8Array(state.w*state.h),stack=[[ix,iy]],tol=26;while(stack.length){let [px,py]=stack.pop(),p=py*state.w+px;if(seen[p])continue;seen[p]=1;let q=p*4;if(Math.abs(src.data[q]-target[0])+Math.abs(src.data[q+1]-target[1])+Math.abs(src.data[q+2]-target[2])+Math.abs(src.data[q+3]-target[3])>tol*4)continue;dst.data.set(fill,q);if(px)stack.push([px-1,py]);if(px<state.w-1)stack.push([px+1,py]);if(py)stack.push([px,py-1]);if(py<state.h-1)stack.push([px,py+1])}ctx.putImageData(dst,0,0)}
function isInkTool(tool=state.tool){return tool==='brush'||tool==='eraser'||tool==='smudge'}
function pointerDown(e){
  if(e.pointerType==='pen')noticePen();
  if(e.target?.closest('button,input,select,a,[contenteditable=true],.floating-tools'))return;
  if(e.pointerType==='touch'){
    e.preventDefault();
    if(state.penActive||nativeFingers)return;
    state.activePointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}
    if(state.activePointers.size===1)startFinger(e.pointerId,state.activePointers.get(e.pointerId),e.timeStamp);
    else if(state.activePointers.size===2){cancelFinger();rebaseTouchGesture()}
    return;
  }
  if(!['pen','mouse'].includes(e.pointerType)||e.button>0)return;
  if(e.pointerType==='mouse'&&state.penActive)return;
  if(nativeStylusDown(e)){e.preventDefault();return;}
  e.preventDefault();
  if(state.drawing)settleActiveStroke();
  state.penActive=e.pointerType==='pen';state.strokeStartTime=e.timeStamp;
  if(e.pointerId!==fingerPointerId){
    resetCanvasTouches();
    try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}
  }
  const p=point(e),layer=state.layers[state.selected],ctx=layer.canvas.getContext('2d');
  // Some devices report zero pressure at contact and only supply positive values on movement.
  if(state.penActive&&p.pressure===0)p.pressure=.2;
  state.drawing=true;state.drawPointerId=e.pointerId;
  queueClippingRefresh();
  state.start=p;state.last=p;state.strokeRaw=p;state.strokeDistanceToNext=strokeSpacing();
  ePressure=state.penActive;
  if(state.penActive){
    const status=$('#activeToolStatus'),label=e.pressure>0?'已识别触控笔 · 压感可用':'已识别触控笔 · 等待笔压';
    if(status.textContent!==label)status.textContent=label;
  }
  if(state.tool==='hand'||state.tool==='move'){
    if(state.tool==='move')snapshot();
    state.dragOrigin=state.tool==='move'?beginLayerMove(layer,e):{x:e.clientX,y:e.clientY,pan:{...state.pan}};return;
  }
  if(state.tool==='eyedropper'){
    const c=composite(),d=c.getContext('2d').getImageData(Math.max(0,Math.min(state.w-1,Math.floor(p.x))),Math.max(0,Math.min(state.h-1,Math.floor(p.y))),1,1).data;
    chooseColor(rgbHex(d[0],d[1],d[2]));return;
  }
  if(state.tool==='fill'){snapshot();floodFill(ctx,p.x,p.y);renderLayerList();return}
  if(state.tool==='crop'){snapshot();state.crop=p;return}
  if(isInkTool()){
    strokePatch={index:state.selected,tiles:new Map()};
    if(state.tool==='smudge')startSmudge(p);
    else if(!state.brushTip)beginRoundStroke(ctx,p);
    else drawStrokeDab(ctx,p.x,p.y,p.pressure,state.tool==='eraser',state.symmetry);
  }else if(state.tool==='liquify'){
    beginLiquify(layer,p);
  }else if(state.tool==='ellipse')snapshot();
}
function pointerMove(e){
  if(state.drawing)queueClippingRefresh();
  // Recover a missed down or lost capture only on positive pen-tip contact.
  // A hover, a finger, a barrel button or a drag from a UI control must not draw.
  if(!state.drawing&&isInkTool()&&e.pointerType==='pen'&&e.buttons===1&&e.pressure>0&&
     colorPointerId===null&&!outsidePen.has(e.pointerId)&&$('#canvasStack').contains(e.target)){
    pointerDown(e);return;
  }
  if(e.pointerType==='touch'){
    const finger=state.activePointers.get(e.pointerId);
    if(!finger||nativeFingers||state.penActive)return;
    if(e.cancelable)e.preventDefault();
    finger.x=e.clientX;finger.y=e.clientY;finger.moved=true;
    if(fingerContact?.id===e.pointerId)drawFinger(finger,e.timeStamp);
    else updateTouchGesture();
    return;
  }
  if(!state.drawing||e.pointerId!==state.drawPointerId||e.timeStamp<state.strokeStartTime)return;
  if(isInkTool()){
    // A hover after a missing up must end the previous stroke, not extend it.
    if(state.penActive&&e.buttons===0&&e.pressure===0){
      flushStrokePoints();finishRoundStroke();strokePatch=null;finishPointer();return;
    }
    queueStrokeEvents(e);return;
  }
  if(state.tool==='liquify'){
    if(state.penActive&&e.buttons===0&&e.pressure===0){finishLiquify({type:'interrupted'});finishPointer();return}
    queueLiquifyEvents(e);return;
  }
  let p=point(e),layer=state.layers[state.selected],ctx=layer.canvas.getContext('2d');if(state.tool==='hand'){state.pan={x:state.dragOrigin.pan.x+e.clientX-state.dragOrigin.x,y:state.dragOrigin.pan.y+e.clientY-state.dragOrigin.y};applyView()}else if(state.tool==='move'){updateLayerMove(layer,e)}else if(state.tool==='ellipse'){restorePreview();let tmp=document.createElement('canvas');tmp.width=state.w;tmp.height=state.h;let tx=tmp.getContext('2d');tx.strokeStyle=state.color;tx.lineWidth=state.size;tx.globalAlpha=state.opacity;tx.beginPath();tx.ellipse((state.start.x+p.x)/2,(state.start.y+p.y)/2,Math.abs(p.x-state.start.x)/2,Math.abs(p.y-state.start.y)/2,0,0,Math.PI*2);tx.stroke();ctx.clearRect(0,0,state.w,state.h);ctx.drawImage(tmp,0,0)}state.last=p;if(['liquify','ellipse'].includes(state.tool))renderLayerList()}
function restorePreview(){let l=state.layers[state.selected];if(state.tool==='ellipse'&&state.history.length){let snap=state.history[state.history.length-1]?.layers?.[state.selected];if(snap)l.canvas.getContext('2d').putImageData(snap.data,0,0)}}
const outsidePen=new Set();
function trackPenOrigin(e){
  if(e.pointerType!=='pen')return;
  noticePen();
  if(!$('#stage').contains(e.target)&&state.drawing)settleActiveStroke();
  if($('#stage').contains(e.target))outsidePen.delete(e.pointerId);
  else outsidePen.add(e.pointerId);
}
function pointerUp(e){
  if(!e.stylusFallback&&e.pointerType==='pen'&&lastNativeContact?.id===e.pointerId&&e.timeStamp>=lastNativeContact.time)lastNativeContact.ended=true;
  if(e.type==='pointerup'||e.type==='pointercancel')outsidePen.delete(e.pointerId);
  if(e.pointerType==='touch'){
    if(!nativeFingers&&state.activePointers.delete(e.pointerId)){
      if(fingerContact?.id===e.pointerId){
        if(e.type==='pointerup')drawFinger({x:e.clientX,y:e.clientY},e.timeStamp,true);
        else cancelFinger();
      }
      rebaseTouchGesture();
    }
    return;
  }
  if(!state.drawing||e.pointerId!==state.drawPointerId||e.timeStamp<state.strokeStartTime)return;
  if(isInkTool()){
    // A quick stroke may have down/up coordinates with no intervening move event.
    // Use the last drawing pressure, never the zero pressure of a lift event.
    if(e.type==='pointerup'){
      const end=point(e),last=state.pendingStrokePoints[state.pendingStrokePoints.length-1]||state.strokeRaw||state.last;
      if(Math.hypot(end.x-last.x,end.y-last.y)>.1){
        end.pressure=last.pressure;state.pendingStrokePoints.push(end);
      }
    }
    flushStrokePoints();
    finishRoundStroke();strokePatch=null;
    finishPointer();return;
  }
  if(state.tool==='liquify'){finishLiquify(e);finishPointer();return}
  let p=point(e),layer=state.layers[state.selected],ctx=layer.canvas.getContext('2d');if(state.tool==='ellipse'){let snap=state.history[state.history.length-1]?.layers?.[state.selected];if(snap)ctx.putImageData(snap.data,0,0);ctx.strokeStyle=state.color;ctx.globalAlpha=state.opacity;ctx.lineWidth=state.size;ctx.beginPath();ctx.ellipse((state.start.x+p.x)/2,(state.start.y+p.y)/2,Math.max(1,Math.abs(p.x-state.start.x)/2),Math.max(1,Math.abs(p.y-state.start.y)/2),0,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1}else if(state.tool==='crop'){let sx=Math.max(0,Math.floor(Math.min(state.start.x,p.x))),sy=Math.max(0,Math.floor(Math.min(state.start.y,p.y))),nw=Math.max(64,Math.min(state.w-sx,Math.round(Math.abs(p.x-state.start.x)))),nh=Math.max(64,Math.min(state.h-sy,Math.round(Math.abs(p.y-state.start.y))));state.layers.forEach(l=>{let c=document.createElement('canvas');c.width=nw;c.height=nh;c.getContext('2d').drawImage(l.canvas,sx,sy,nw,nh,0,0,nw,nh);l.canvas.width=nw;l.canvas.height=nh;l.canvas.getContext('2d').drawImage(c,0,0);delete l.content});state.w=nw;state.h=nh}else if(state.tool==='move'){if(e.type==='pointerup')updateLayerMove(layer,e);renderLayerContent(layer)}
  finishPointer();
}
function finishPointer(cancelled=false){
  if(isFingerStroke()&&!cancelled)commitFinger();
  clearLiquify();
  refreshClippingMasks(state.layers[state.selected]);
  const finishedId=state.drawPointerId;
  state.drawing=false;state.drawPointerId=null;state.penActive=false;ePressure=false;
  smudgeStroke=null;roundStroke=null;
  state.strokeBefore=null;state.strokeRaw=null;state.strokeDistanceToNext=0;state.pendingStrokePoints=[];
  const stage=$('#stage');
  if(cancelled)return;
  try{if(finishedId!==fingerPointerId&&stage.hasPointerCapture(finishedId))stage.releasePointerCapture(finishedId)}catch{}
  if(state.tool==='crop')renderLayers();
  scheduleStrokeRefresh()}
function scheduleStrokeRefresh(){
  clearTimeout(state.strokeRefreshTimer);
  state.strokeRefreshTimer=setTimeout(()=>{
    state.strokeRefreshTimer=0;
    if(state.drawing){scheduleStrokeRefresh();return}
    renderLayerList();captureTimelapseFrame(true);
  },100);
}
function lostCanvasCapture(e){
  const stage=$('#stage');
  if(e.target!==stage||stage.hasPointerCapture(e.pointerId)||e.pointerId!==state.drawPointerId)return;
  // Release notifications can arrive after the next Pencil contact with the same ID.
  // Keep the contact alive until its up/cancel, hover, or a fresh down arrives.
  if(isInkTool())flushStrokePoints();
}
// A contact is tentative until it lifts. The second finger or a pen can reclaim
// the gesture without an undo operation, a lost redo stack or a timelapse mark.
const fingerPointerId=-2;
let fingerContact=null,allowFinger=true;
function isFingerStroke(){return state.drawPointerId===fingerPointerId}
function setFingerMode(enabled,detected=false){
  if(!enabled)cancelFinger();
  allowFinger=enabled;
  $('#fingerDrawing').checked=enabled;
  $('#phoneFinger').setAttribute('aria-pressed',String(enabled));
  $('#phoneFinger').textContent=enabled?'指绘：开':'指绘：关';
  $('#fingerStatus').textContent=enabled?'识别到笔后自动关闭':detected?'已识别到笔，停用笔后可手动开启':'仅用笔绘画，双指手势可用';
  $('.stage-hint').textContent=enabled&&!$('.finger-setting').hidden?'单指绘画 · 双指缩放、旋转与平移':'触控笔绘画 · 双指缩放、旋转与平移';
}
function noticePen(){
  if(allowFinger)setFingerMode(false,true);
}
function initFingerDrawing(){
  const control=$('#fingerDrawing');
  const touchDevice=navigator.maxTouchPoints>0||'ontouchstart' in window||matchMedia('(any-pointer:coarse)').matches;
  let enabled=true;
  try{enabled=localStorage.getItem('sai-mini-finger-drawing')!=='off'}catch{}
  // Capability hints can be absent until the first touch. Never use them to
  // reject an actual contact, or to override the user's preference / pen lock.
  const setting=control.closest('label');
  setting.hidden=!touchDevice&&!compactLayout.matches;
  setFingerMode(enabled);
  function showTouchSetting(){
    if(!setting.hidden)return;
    setting.hidden=false;
    if(allowFinger)setFingerMode(true);
  }
  $('#phoneFinger').onclick=()=>control.click();
  control.onchange=()=>{
    setFingerMode(control.checked&&!state.penActive);
    try{localStorage.setItem('sai-mini-finger-drawing',allowFinger?'auto':'off')}catch{}
  };
  // On hover-capable hardware protect the page before the first pen down.
  for(const type of ['pointerover','pointerdown','pointermove'])window.addEventListener(type,e=>{
    if(type==='pointerdown'&&e.pointerType==='touch')showTouchSetting();
    if(e.pointerType==='pen'&&allowFinger)noticePen();
    if(type==='pointerdown'&&fingerContact&&!$('#stage').contains(e.target))cancelFinger();
  },true);
  window.addEventListener('touchstart',e=>{
    showTouchSetting();
    for(const t of Array.from(e.changedTouches))if(t.touchType==='stylus'){noticePen();break}
  },{capture:true,passive:true});
}
function startFinger(id,point,time){
  if(!allowFinger||state.drawing||state.activePointers.size!==1)return;
  fingerContact={id,origin:{...point},time,pan:{...state.pan},tool:state.tool};
}
function fingerEvent(type,p,time){
  // Use the unpressured drawing path. Never manufacture a pen or deliver DOM
  // mouse events, and keep this id separate from real pointers and Safari pens.
  return {type,pointerType:'mouse',pointerId:fingerPointerId,button:0,buttons:type==='pointerup'?0:1,
    clientX:p.x,clientY:p.y,timeStamp:time,target:$('#canvasStack'),preventDefault(){}};
}
function drawFinger(p,time,end=false){
  const contact=fingerContact;
  if(!contact||state.penActive)return;
  if(contact.tool!==state.tool){cancelFinger();return}
  if(!isFingerStroke()){
    const tap=Math.hypot(p.x-contact.origin.x,p.y-contact.origin.y)<3;
    const onRelease=state.tool==='fill'||state.tool==='eyedropper';
    if(!end&&(tap||onRelease))return;
    if(tap&&!isInkTool()&&!onRelease){fingerContact=null;return}
    pointerDown(fingerEvent('pointerdown',onRelease?p:contact.origin,contact.time));
  }
  if(end)pointerUp(fingerEvent('pointerup',p,time));
  else pointerMove(fingerEvent('pointermove',p,time));
}
function commitFinger(){
  const entry=fingerContact?.entry;
  fingerContact=null;
  if(!entry)return;
  clearEntries(state.future);
  if(state.history.length>35)releaseEntry(state.history.shift());
  while(strokeBytes>strokeHistoryLimit&&state.history.length>1)releaseEntry(state.history.shift());
}
function cancelFinger(){
  const contact=fingerContact;
  fingerContact=null;
  if(!contact||!isFingerStroke())return;
  if(state.strokeRaf){cancelAnimationFrame(state.strokeRaf);state.strokeRaf=0}
  const entry=contact.entry;
  if(entry&&entry===state.history[state.history.length-1]){
    state.history.pop();
    if(entry.pixels){
      const ctx=state.layers[entry.pixels.index].canvas.getContext('2d');
      for(const [key,tile] of entry.pixels.tiles)ctx.putImageData(tile,key%state.w,Math.floor(key/state.w));
      releaseEntry(entry);
    }else{
      // Keep the canvases mounted: the active touch targets must survive a pinch.
      const targets=liquifyStroke?.layers||[state.layers[entry.selected]];
      for(const layer of targets){
        const original=entry.layers[state.layers.indexOf(layer)];
        layer.canvas.getContext('2d').putImageData(original.data,0,0);
        layer.content=original.content;invalidateClippingBase(layer);
      }
    }
  }
  if(contact.tool==='hand'){state.pan=contact.pan;applyView()}
  strokePatch=null;state.crop=null;
  finishPointer(true);
}

// Prefer captured pointers for single strokes. For pinches, take the whole
// native touch list when available, so both coordinates belong to one frame.
let nativeFingers=false;
function resetCanvasTouches(){
  cancelFinger();
  nativeFingers=false;state.activePointers.clear();state.pinch=null;
}
function fingerPair(ids){
  const a=state.activePointers.get(ids[0]),b=state.activePointers.get(ids[1]);
  const dx=b.x-a.x,dy=b.y-a.y;
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,dist:Math.hypot(dx,dy),angle:Math.atan2(dy,dx)};
}
function rebaseTouchGesture(){
  state.pinch=null;
  if(state.penActive||state.activePointers.size<2)return;
  const ids=[...state.activePointers.keys()].slice(0,2),mid=fingerPair(ids);
  if(mid.dist<6)return;
  const rect=$('#stage').getBoundingClientRect();
  state.pinch={ids,zoom:state.zoom,rotation:state.rotation,mid,
    anchorX:mid.x-rect.left-rect.width/2-state.pan.x,
    anchorY:mid.y-rect.top-rect.height/2-state.pan.y,pan:{...state.pan}};
}
function updateTouchGesture(){
  const start=state.pinch;
  if(!start||!start.ids.every(id=>state.activePointers.has(id))){rebaseTouchGesture();return}
  const mid=fingerPair(start.ids);
  // Ignore the unstable angle when fingers meet, then re-anchor as they part.
  if(mid.dist<6){state.pinch=null;return}
  state.zoom=Math.max(.2,Math.min(4,start.zoom*mid.dist/start.mid.dist));
  const ratio=state.zoom/start.zoom,turn=mid.angle-start.mid.angle;
  const angle=start.rotation+turn;
  state.rotation=Math.atan2(Math.sin(angle),Math.cos(angle));
  // Rotate and scale the initial centre-to-contact vector, not the pan itself.
  // The same document point stays under the moving midpoint even at zoom limits.
  const anchor=rotateVector(start.anchorX,start.anchorY,turn);
  state.pan={x:start.pan.x+mid.x-start.mid.x+start.anchorX-ratio*anchor.x,
             y:start.pan.y+mid.y-start.mid.y+start.anchorY-ratio*anchor.y};
  applyView();
}
function initCanvasTouches(){
  const stage=$('#stage');
  function fingers(e){
    if(!e.touches)return;
    if(state.penActive){if(e.cancelable&&!e.target.closest('button,.floating-tools'))e.preventDefault();return}
    // A WebView can send touchstart alongside pointerdown and then only
    // pointer events. Pair the two IDs without replacing the live pointer.
    // Touch-only browsers continue through the full-list path below.
    if(!nativeFingers&&e.type!=='touchstart'){
      if(state.activePointers.size!==1)return;
      const [id,p]=state.activePointers.entries().next().value;
      if(p.touchId==null)return;
      const t=Array.from(e.changedTouches).find(t=>t.identifier===p.touchId);
      if(!t)return;
      if(e.cancelable)e.preventDefault();
      if(e.type==='touchmove'){
        if(!p.moved&&fingerContact?.id===id)drawFinger({x:t.clientX,y:t.clientY},e.timeStamp);
      }else{
        // Fallback for missing pointerup. Whichever ends first clears the ID.
        if(e.type==='touchend'&&fingerContact?.id===id)drawFinger({x:t.clientX,y:t.clientY},e.timeStamp,true);
        resetCanvasTouches();
      }
      return;
    }
    const points=new Map();
    for(const t of Array.from(e.touches)){
      if(t.touchType==='stylus'||!stage.contains(t.target)||t.target.closest?.('button,input,select,a,.floating-tools'))continue;
      points.set(t.identifier,{x:t.clientX,y:t.clientY});
    }
    if(!nativeFingers&&!points.size)return;
    if(e.cancelable)e.preventDefault();
    if(!points.size){
      const last=Array.from(e.changedTouches).find(t=>t.identifier===fingerContact?.id);
      if(last&&e.type==='touchend')drawFinger({x:last.clientX,y:last.clientY},e.timeStamp,true);
      resetCanvasTouches();return;
    }
    if(!nativeFingers&&points.size===1&&state.activePointers.size===1){
      state.activePointers.values().next().value.touchId=points.keys().next().value;
      return;
    }
    const first=!nativeFingers;
    if(first){state.pinch=null;cancelFinger()}
    nativeFingers=true;state.activePointers=points;
    if(points.size>1||e.type==='touchcancel')cancelFinger();
    else if(first){
      const [id,p]=points.entries().next().value;startFinger(id,p,e.timeStamp);
    }else if(e.type==='touchmove'&&fingerContact&&points.has(fingerContact.id)){
      drawFinger(points.get(fingerContact.id),e.timeStamp);
    }
    updateTouchGesture();
  }
  for(const type of ['touchstart','touchmove','touchend','touchcancel'])stage.addEventListener(type,fingers,{passive:false});
  for(const type of ['gesturestart','gesturechange','gestureend'])stage.addEventListener(type,e=>e.preventDefault(),{passive:false});
  window.addEventListener('blur',resetCanvasTouches);
  document.addEventListener('visibilitychange',resetCanvasTouches);
  function resizeView(){applyView();rebaseTouchGesture()}
  window.addEventListener('resize',resizeView);
  if(window.ResizeObserver)new ResizeObserver(resizeView).observe(stage);
}
function initPhoneControls(){
  const toolbar=$('.tool-options'),panel=$('#settingsPanel'),files=$('#phoneFile'),options=$('#phoneOptions');
  const zoom=$('.zoom-tools'),floating=$('.floating-tools'),hint=$('.stage-hint');
  const widePhone=matchMedia('(min-width:550px)');
  function popup(button,open){
    button.setAttribute('aria-expanded',String(open));
    button.parentElement.classList.toggle('expanded',open);
  }
  function closeMenus(){popup(files,false);popup(options,false)}
  function setSheet(tab){
    closeMenus();panel.classList.toggle('open',!!tab);
    $('.sheet-backdrop').classList.toggle('shown',!!tab);
    panel.dataset.sheet=tab||'';panel.scrollTop=0;
    for(const button of $$('[data-sheet]'))button.setAttribute('aria-pressed',String(button.dataset.sheet===tab));
  }
  for(const button of $$('[data-sheet]'))button.onclick=()=>setSheet(button.dataset.sheet);
  $('#closeSheet').onclick=$('.sheet-backdrop').onclick=()=>setSheet(null);
  for(const button of [files,options])button.onclick=()=>{
    const open=button.getAttribute('aria-expanded')!=='true';closeMenus();popup(button,open);
  };
  $('#fileActions').addEventListener('click',closeMenus);
  document.addEventListener('pointerdown',e=>{
    if(!compactLayout.matches)return;
    if(!e.target.closest('.menu'))popup(files,false);
    if(!e.target.closest('.phone-more,#phoneOptions'))popup(options,false);
  },true);
  function layout(){
    setSheet(null);
    if(compactLayout.matches){
      floating.prepend(hint,zoom);
      if(widePhone.matches)$('.top-actions').before(floating);
      else $('.left-rail').after(floating);
    }else{
      toolbar.append(zoom);$('#stage').append(hint,floating);
    }
    applyView();rebaseTouchGesture();
  }
  for(const query of [compactLayout,widePhone]){
    if(query.addEventListener)query.addEventListener('change',layout);
    else query.addListener(layout);
  }
  layout();
}

function newCanvas(w=1600,h=1100,name='未命名作品'){clearLiquify();roundStroke=null;smudgeStroke=null;clearTimeout(state.strokeRefreshTimer);state.drawing=false;state.drawPointerId=null;state.penActive=false;resetCanvasTouches();state.pendingStrokePoints=[];state.layers=[];state.multiSelected=[];state.collapsedGroups=new Set();state.w=w;state.h=h;state.name=name;let bg=mkLayer('纸张','background');bg.canvas.getContext('2d').fillStyle='#fff';bg.canvas.getContext('2d').fillRect(0,0,w,h);state.layers.push(bg);state.layers.push(mkLayer('图层 1'));state.selected=1;resetHistory();resetView();state.timelapseGeneration++;state.timelapseFrames=[];state.timelapseForcePending=false;state.lastTimelapseFrame=0;renderLayers();syncLayerControls();captureTimelapseFrame(true)}
function download(blob,name){let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)}
function saveProject(){settleActiveStroke();let payload={format:'MOYU',version:2,width:state.w,height:state.h,name:state.name,layers:state.layers.map(projectLayerData)};download(new Blob([JSON.stringify(payload)],{type:'application/json'}),state.name+'.moyu');toast('工程文件已保存')}
function exportImage(type,dialog){
  if(state.drawing&&isInkTool())flushStrokePoints();
  const name=state.name||'未命名作品';
  const jpeg=type==='jpg'||type==='jpeg',canvas=composite();
  if(jpeg){
    const context=canvas.getContext('2d');
    context.save();context.globalCompositeOperation='destination-over';
    context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);context.restore();
  }
  const mime=jpeg?'image/jpeg':'image/png',extension=jpeg?'jpeg':'png';
  try{
    canvas.toBlob(blob=>{
      canvas.width=canvas.height=0;
      if(!blob||blob.type!==mime){toast('图片生成失败，请减少画布尺寸后重试');return}
      download(blob,name+'.'+extension);
      dialog?.close();
      toast(jpeg?'JPEG 图片已导出':'PNG 图片已导出');
    },mime,.94);
  }catch(error){console.error(error);toast('图片导出失败，原工程已保留')}
}
function addImage(file){let url=URL.createObjectURL(file),img=new Image();img.onload=()=>{snapshot();let l=mkLayer(file.name.replace(/\.[^.]+$/,''));l.canvas.getContext('2d').drawImage(img,0,0,state.w,state.h);state.layers.splice(state.selected+1,0,l);state.selected++;renderLayers();syncLayerControls();URL.revokeObjectURL(url);toast('已作为新图层导入')};img.src=url}
function importFile(file){let ext=file.name.split('.').pop().toLowerCase();if(ext==='abr'){importBrushFile(file);return}if(ext==='psd'){readPsdFile(file);return}if(ext==='moyu'||(ext==='json'&&file.name.endsWith('.moyu'))){let r=new FileReader();r.onload=async()=>{try{await loadProjectDocument(JSON.parse(r.result));toast('工程已打开')}catch(e){console.error(e);toast('工程文件无法读取')}};r.readAsText(file);return}if(file.type.startsWith('image/'))addImage(file)}
function readPsdFile(file){if(!window.agPsd){toast('PSD 解析器未加载');return}let r=new FileReader();r.onload=()=>{try{let psd=agPsd.readPsd(r.result,{skipThumbnail:true,skipCompositeImageData:false});let leaves=[];function walk(nodes){for(const n of nodes||[]){if(n.children)walk(n.children);else if(n.canvas)leaves.push(n)}}walk(psd.children);if(!leaves.length&&psd.canvas)leaves=[{name:'合并图像',canvas:psd.canvas}];state.w=psd.width;state.h=psd.height;state.name=file.name.replace(/\.psd$/i,'');state.layers=[];for(const n of leaves){let l=mkLayer(n.name||'PSD 图层');if(n.canvas)l.canvas.getContext('2d').drawImage(n.canvas,n.left||0,n.top||0);l.visible=n.hidden!==true;l.opacity=n.opacity??1;l.blend=psdLayerBlend(n.blendMode);state.layers.push(l)}if(!state.layers.length)state.layers.push(mkLayer('空白图层'));state.selected=state.layers.length-1;resetHistory();resetView();renderLayers();syncLayerControls();toast(`已导入 PSD：${state.layers.length} 个图层`)}catch(err){console.error(err);toast('PSD 文件无法解析，请确认文件未损坏')}};r.readAsArrayBuffer(file)}
function initBrushes(){initBrushLibrary();let sw=['#303934','#a85d4a','#d9a16f','#e6c45d','#718f73','#63839b','#87759d'];let s=$('#swatches');sw.forEach(c=>{let b=document.createElement('button');b.style.background=c;b.onclick=()=>chooseColor(c);s.append(b)})}
function syncSize(v){state.size=+v;refreshCanvasCursor();$('#sizeRange').value=v;$('#panelSizeRange').value=v;$('#sizeValue').textContent=v+' px';$('#panelSize').textContent=v+' px';rememberToolSettings()}function syncSmooth(v){state.smooth=Number(v)/100;$('#smoothRange').value=v;$('#panelSmoothRange').value=v;$('#smoothValue').textContent=v+'%';$('#panelSmooth').textContent=v+'%';rememberToolSettings()}
function handleUndoShortcut(e){
  // Preserve the existing keyboard path on iPad and mobile devices.
  const mobile=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||
    (/Mac/i.test(navigator.platform)&&navigator.maxTouchPoints>1);
  if(mobile){
    if($('#layerBlendDialog').open)return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){
      e.preventDefault();e.shiftKey?redo():undo();
    }
    return;
  }
  if(e.defaultPrevented||e.isComposing||e.altKey||!(e.ctrlKey||e.metaKey)||
      !(e.code==='KeyZ'||e.key.toLowerCase()==='z'))return;
  const target=e.target instanceof Element?e.target:document.activeElement;
  if(document.querySelector('dialog[open]')||target?.isContentEditable||
      target?.closest('textarea,[role="textbox"]')||
      (target?.tagName==='INPUT'&&!['range','checkbox','radio','button','submit','reset','color'].includes(target.type)))return;
  e.preventDefault();
  // One physical press performs one operation even when the key is held down.
  if(!e.repeat){e.shiftKey?redo():undo()}
}
function init(){
  try{state.showCursor=localStorage.getItem('sai-mini-show-cursor')!=='false'}catch{}
  initCanvasCursor();newCanvas();chooseColor(state.color);updateCanvasCursor();rememberToolSettings();
  state.toolSettings.eraser={...state.toolSettings.brush};
  state.toolSettings.smudge={brushPreset:softSmudgeBrush,brushTip:null,brushHardness:softSmudgeBrush.hardness,
    brushName:softSmudgeBrush.name,size:64,opacity:.42,smooth:.15,source:'photoshop'};
  $('#smudgePull').oninput=e=>{
    state.smudgePull=Number(e.target.value)/100;
    $('#smudgePullValue').textContent=e.target.value+'%';
  };
  initBrushes();
  $('#showCursor').onchange=e=>{state.showCursor=e.target.checked;updateCanvasCursor();try{localStorage.setItem('sai-mini-show-cursor',String(state.showCursor))}catch{}};
  $('#colorSquare').addEventListener('pointerdown',startColorPick);window.addEventListener('pointermove',moveColorPick,{passive:false});window.addEventListener('pointerup',endColorPick);window.addEventListener('pointercancel',endColorPick);$('#colorSquare').addEventListener('lostpointercapture',endColorPick);$('#hueRange').oninput=e=>{state.hue=+e.target.value;setColor()};$('#sizeRange').oninput=e=>syncSize(e.target.value);$('#panelSizeRange').oninput=e=>syncSize(e.target.value);$('#smoothRange').oninput=e=>syncSmooth(e.target.value);$('#panelSmoothRange').oninput=e=>syncSmooth(e.target.value);$('#opacityRange').oninput=e=>{state.opacity=e.target.value/100;$('#opacityValue').textContent=e.target.value+'%';rememberToolSettings()};$('#blurRange').oninput=e=>{let v=+e.target.value;$('#blurValue').textContent=v+' px';state.layers[state.selected].canvas.style.filter=v?`blur(${v}px)`:'';refreshClippingMasks(true)};$('#blurRange').onchange=e=>{let v=+e.target.value,l=state.layers[state.selected],c=l.canvas;if(!v){c.style.filter='';return}snapshot();let temp=document.createElement('canvas');temp.width=state.w;temp.height=state.h;let x=temp.getContext('2d');x.filter=`blur(${v}px)`;x.drawImage(c,0,0);c.getContext('2d').clearRect(0,0,state.w,state.h);c.getContext('2d').drawImage(temp,0,0);c.style.filter='';renderLayerList()};initLayerBlend();$$('.tool[data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));$('#symmetryBtn').onclick=()=>{state.symmetry=!state.symmetry;$('#symmetryBtn').classList.toggle('on',state.symmetry);$('#symmetryGuide').classList.toggle('on',state.symmetry)};window.addEventListener('pointerdown',trackPenOrigin,true);initStylusFallback();$('#stage').addEventListener('pointerdown',pointerDown);window.addEventListener('pointermove',pointerMove);window.addEventListener('pointerup',pointerUp);window.addEventListener('pointercancel',pointerUp);$('#stage').addEventListener('lostpointercapture',lostCanvasCapture);$('#stage').addEventListener('wheel',e=>{e.preventDefault();state.zoom=Math.max(.2,Math.min(4,state.zoom*(e.deltaY<0?1.08:.92)));applyView()},{passive:false});document.addEventListener('keydown',handleUndoShortcut);$$('[data-action="undo"]').forEach(b=>b.onclick=undo);$$('[data-action="redo"]').forEach(b=>b.onclick=redo);$$('[data-action="new"]').forEach(b=>b.onclick=()=>$('#newDialog').showModal());$$('[data-action="open"]').forEach(b=>b.onclick=()=>$('#fileInput').click());$$('[data-action="save"]').forEach(b=>b.onclick=()=>$('#saveDialog').showModal());$('#saveLayeredProject').onclick=()=>{saveProject();$('#saveDialog').close()};$$('[data-action="export"]').forEach(b=>b.onclick=()=>$('#exportDialog').showModal());$('#timelapseOpen').onclick=openTimelapse;$('#timelapseExport').onclick=exportTimelapse;$('#fileInput').onchange=e=>[...e.target.files].forEach(importFile);$('#brushImport').onclick=()=>$('#brushInput').click();$('#brushInput').onchange=async e=>{const files=[...e.target.files];e.target.value='';for(const file of files)await importBrushFile(file)};$('#createCanvas').onclick=()=>{let w=+$('#widthInput').value,h=+$('#heightInput').value;if(w>=64&&h>=64){newCanvas(w,h,$('#docNameInput').value||'未命名作品');toast('画布已创建')}};$$('.presets button').forEach(b=>b.onclick=()=>{let [w,h]=b.dataset.size.split(',');$('#widthInput').value=w;$('#heightInput').value=h});$$('[data-export]').forEach(b=>b.onclick=()=>exportImage(b.dataset.export,b.closest('dialog')));$('#addLayer').onclick=()=>{snapshot();state.layers.push(mkLayer(`图层 ${state.layers.length}`));state.selected=state.layers.length-1;renderLayers();syncLayerControls()};$('#addGroup').onclick=createLayerGroup;window.addEventListener('pointermove',handleLayerListPointerMove);window.addEventListener('pointerup',finishLayerListGesture);window.addEventListener('pointercancel',finishLayerListGesture);$('#duplicateLayer').onclick=()=>{let src=state.layers[state.selected];snapshot();let l=mkLayer(src.name+' 副本');Object.assign(l,{visible:src.visible,opacity:src.opacity,blend:src.blend,clip:src.clip,alpha:src.alpha,reference:src.reference,groupId:src.groupId,groupName:src.groupName});l.canvas.getContext('2d').drawImage(src.canvas,0,0);if(src.content)l.content=src.content;state.layers.splice(state.selected+1,0,l);state.selected++;renderLayers()};$('#deleteLayer').onclick=()=>{if(state.layers.length<=1)return toast('至少保留一个图层');snapshot();state.layers.splice(state.selected,1);state.selected=Math.max(0,state.selected-1);renderLayers();syncLayerControls()};[['alphaLock','alpha'],['referenceToggle','reference']].forEach(([id,k])=>$('#'+id).onclick=()=>{let l=state.layers[state.selected];l[k]=!l[k];syncLayerControls();renderLayerList()});$('#clippingToggle').onclick=toggleLayerClipping;$('#randomColor').onclick=()=>{state.hue=Math.random()*360;state.sat=.8;state.val=.9;$('#hueRange').value=state.hue;setColor()};$('#swapColor').onclick=()=>toast('背景色切换：当前为单色绘画模式');$$('[data-action="zoom-in"]').forEach(b=>b.onclick=()=>{state.zoom=Math.min(4,state.zoom*1.15);applyView()});$$('[data-action="zoom-out"]').forEach(b=>b.onclick=()=>{state.zoom=Math.max(.2,state.zoom/1.15);applyView()});initViewControls();$$('[data-action="help"]').forEach(b=>b.onclick=()=>toast(compactLayout.matches?'双指缩放、旋转或平移。点角度可回正，识别到笔后可在「笔刷」恢复指绘。':'双指缩放、旋转或平移。点角度可回正。工程保存在本机。'));initPhoneControls();initFingerDrawing();initCanvasTouches();}
init();
