const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const state={toolSettings:{brush:null,eraser:null,smudge:null},smudgePull:.45,settingsTool:'brush',showCursor:true,penActive:false,brushPreset:null,brushHardness:.78,w:1600,h:1100,name:'未命名作品',layers:[],selected:0,tool:'brush',color:'#303934',hue:155,sat:0.18,val:0.22,size:18,opacity:1,smooth:.3,symmetry:false,zoom:1,pan:{x:0,y:0},history:[],future:[],drawing:false,drawPointerId:null,strokeDistanceToNext:0,strokePhaseToNext:1,start:null,activePointers:new Map(),pinch:null,pendingStrokePoints:[],strokeRaf:0,strokeRaw:null,lastTimelapseFrame:0,timelapseFrames:[],timelapseGeneration:0,timelapseCaptureBusy:false,timelapseForcePending:false,brushTip:null,brushName:'柔边圆笔',pointerMode:'pen',crop:null};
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
function applyLayerAppearance(layer){
  layer.canvas.style.opacity=layer.opacity;
  layer.canvas.style.mixBlendMode=layer.blend==='source-over'?'normal':layer.blend==='lighter'?'plus-lighter':layer.blend;
}
function renderLayers(){const stack=$('#canvasStack');stack.innerHTML='';stack.style.width=state.w+'px';stack.style.height=state.h+'px';state.layers.forEach((l,i)=>{l.canvas.style.position='absolute';l.canvas.style.zIndex=i;l.canvas.style.display=l.visible?'block':'none';applyLayerAppearance(l);l.canvas.style.width=state.w+'px';l.canvas.style.height=state.h+'px';stack.append(l.canvas)});applyView();renderLayerList()}
function applyView(){const stage=$('#stage'),wrap=$('#canvasWrap');const margin=64;let fit=Math.min((stage.clientWidth-margin)/state.w,(stage.clientHeight-margin)/state.h,1);let z=fit*state.zoom;wrap.style.width=state.w+'px';wrap.style.height=state.h+'px';wrap.style.transform=`translate(${state.pan.x}px,${state.pan.y}px) scale(${z})`;wrap.dataset.scale=z;$('#zoomValue').textContent=Math.round(state.zoom*100)+'%';$('#symmetryGuide').style.height=Math.min(80,state.h/Math.max(1,state.h)*75)+'%'}
function composite(){let c=document.createElement('canvas');c.width=state.w;c.height=state.h;let x=c.getContext('2d');for(const l of state.layers){if(!l.visible)continue;x.globalAlpha=l.opacity;x.globalCompositeOperation=l.blend;x.drawImage(l.canvas,0,0)}x.globalAlpha=1;x.globalCompositeOperation='source-over';return c}
function renderLayerList(){
  const list=$('#layerList'); list.replaceChildren();
  [...state.layers].reverse().forEach((l,ri)=>{
    const index=state.layers.length-1-ri, row=document.createElement('div');
    row.className='layer-item'+(index===state.selected?' selected':'');
    row.innerHTML=`<button type="button" class="layer-eye" title="显示或隐藏">${l.visible?'◉':'○'}</button><canvas class="layer-thumb" width="78" height="58"></canvas><span class="layer-name" title="双击重命名">${escapeHtml(l.name)}</span><span class="layer-lock">${l.reference?'◎':''}${l.alpha?'◧':''}</span><button type="button" class="layer-blend-badge" aria-haspopup="dialog" aria-controls="layerBlendDialog"></button>`;
    const badge=row.querySelector('.layer-blend-badge');
    updateBlendBadge(badge,l);
    badge.onclick=e=>{
      e.stopPropagation();
      state.selected=index;
      for(const item of list.children)item.classList.toggle('selected',item===row);
      syncLayerControls();
      openLayerBlend(l,badge);
    };
    row.querySelector('.layer-eye').onclick=e=>{e.stopPropagation();l.visible=!l.visible;renderLayers()};
    row.onclick=()=>{state.selected=index;syncLayerControls();for(const item of list.children)item.classList.toggle('selected',item===row)};
    row.querySelector('canvas').getContext('2d').drawImage(l.canvas,0,0,78,58);
    const nm=row.querySelector('.layer-name');
    nm.ondblclick=e=>{e.stopPropagation();nm.contentEditable=true;nm.focus()};
    nm.onblur=()=>{nm.contentEditable=false;l.name=nm.textContent.trim()||'图层';nm.textContent=l.name;updateBlendBadge(badge,l)};
    nm.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();nm.blur()}};
    list.append(row);
  });
}
function escapeHtml(x){return x.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function syncLayerControls(){let l=state.layers[state.selected];if(!l)return;[['alphaLock','alpha'],['referenceToggle','reference'],['clippingToggle','clip']].forEach(([id,k])=>$('#'+id).classList.toggle('on',l[k]))}
function captureCanvas(){
  return {width:state.w,height:state.h,selected:state.selected,layers:state.layers.map(({canvas,...metadata})=>({
    ...metadata,data:canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
  }))};
}
// A stroke only needs the original pixels of tiles actually reached by a dab.
const tileSize=128, strokeHistoryLimit=48*1024*1024;
let strokePatch=null, strokeBytes=0;
function releaseEntry(entry){
  if(!entry?.pixels)return;
  for(const tile of entry.pixels.tiles.values()){
    strokeBytes-=tile.width*tile.height*4;
    tile.width=tile.height=0;
  }
  entry.pixels.tiles.clear();
}
function clearEntries(entries){for(const entry of entries)releaseEntry(entry);entries.length=0}
function resetHistory(){
  clearEntries(state.history);clearEntries(state.future);strokePatch=null;
}
function pushHistory(entry){
  clearEntries(state.future);state.history.push(entry);
  if(state.history.length>35)releaseEntry(state.history.shift());
}
function snapshot(){pushHistory(captureCanvas())}
function saveStrokeTiles(ctx,x,y,radius){
  const patch=strokePatch;
  if(!patch||state.layers[patch.index]?.canvas!==ctx.canvas)return;
  const x0=Math.max(0,Math.floor((x-radius)/tileSize)),y0=Math.max(0,Math.floor((y-radius)/tileSize));
  const x1=Math.min(state.w,x+radius),y1=Math.min(state.h,y+radius);
  for(let ty=y0*tileSize;ty<y1;ty+=tileSize)for(let tx=x0*tileSize;tx<x1;tx+=tileSize){
    const key=ty*state.w+tx;
    if(patch.tiles.has(key))continue;
    if(!patch.tiles.size)pushHistory({pixels:patch});
    const w=Math.min(tileSize,state.w-tx),h=Math.min(tileSize,state.h-ty),bytes=w*h*4;
    // Never evict part of a stroke. Keep the newest complete operation undoable.
    while(strokeBytes+bytes>strokeHistoryLimit&&state.history.length>1)releaseEntry(state.history.shift());
    const tile=document.createElement('canvas');tile.width=w;tile.height=h;
    const copy=tile.getContext('2d');
    if(!copy){
      // With no backup, older undo operations can no longer be safely applied.
      resetHistory();toast('可用内存不足，已清空撤销记录');return;
    }
    copy.drawImage(ctx.canvas,tx,ty,w,h,0,0,w,h);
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
      ctx.clearRect(x,y,w,h);ctx.drawImage(tile,x,y);
      tile.getContext('2d').putImageData(current,0,0);
    }
    to.push(entry);
    state.selected=index;renderLayerList();syncLayerControls();
  }else if(entry.appearance){
    const {index,key,value}=entry.appearance, layer=state.layers[index];
    to.push({appearance:{index,key,value:layer[key]}});
    layer[key]=value;
    applyLayerAppearance(layer);renderLayerList();syncLayerControls();
  }else{to.push(captureCanvas());restore(entry)}
}
function undo(){if(state.drawing)return;transferHistory(state.history,state.future);captureTimelapseFrame(true)}
function redo(){if(state.drawing)return;transferHistory(state.future,state.history);captureTimelapseFrame(true)}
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
  $$('.tool[data-tool]').forEach(b=>b.classList.toggle('active',b.dataset.tool===t));
  const names={brush:'画笔',eraser:'橡皮',eyedropper:'取色器',liquify:'液化 · 推',fill:'油漆桶',smudge:'涂抹工具',ellipse:'椭圆工具',move:'移动图层',crop:'裁剪画布',hand:'平移画布'};
  $('#activeName').textContent=names[t]||'画笔';
  $('#liquifyMode').style.display=t==='liquify'?'flex':'none';
  $('#activeGlyph').textContent=$(`[data-tool="${t}"] span`)?.textContent||'✎';updateCanvasCursor();
}
function point(e,rect=$('#canvasWrap').getBoundingClientRect(),z=Number($('#canvasWrap').dataset.scale)||1){
  return {x:(e.clientX-rect.left)/z,y:(e.clientY-rect.top)/z,
    pressure:e.pointerType==='pen'?(Number.isFinite(e.pressure)?e.pressure:.45):.5};
}
function queueStrokeEvents(e){
  const wrap=$('#canvasWrap'),rect=wrap.getBoundingClientRect(),z=Number(wrap.dataset.scale)||1;
  const samples=e.getCoalescedEvents?.();
  for(const sample of samples?.length?samples:[e]){
    if(!Number.isFinite(sample.clientX)||!Number.isFinite(sample.clientY))continue;
    state.pendingStrokePoints.push(point(sample,rect,z));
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
  state.pendingStrokePoints.length=0;
  if(!state.timelapseRaf)state.timelapseRaf=requestAnimationFrame(timelapseTick);
}
function timelapseTick(now){state.timelapseRaf=0;if(!state.drawing)return;if(now-state.lastTimelapseFrame>=300)captureTimelapseFrame();state.timelapseRaf=requestAnimationFrame(timelapseTick)}
function captureTimelapseFrame(force=false){if(state.timelapseCaptureBusy){if(force)state.timelapseForcePending=true;return}if(!force&&state.timelapseFrames.length>=1200)return;const now=performance.now(),generation=state.timelapseGeneration;if(!force&&now-state.lastTimelapseFrame<480)return;state.lastTimelapseFrame=now;const scale=Math.min(1,1280/state.w,1280/state.h),frame=document.createElement('canvas');frame.width=Math.max(1,Math.round(state.w*scale));frame.height=Math.max(1,Math.round(state.h*scale));const ctx=frame.getContext('2d');for(const layer of state.layers){if(!layer.visible)continue;ctx.globalAlpha=layer.opacity;ctx.globalCompositeOperation=layer.blend==='lighter'?'lighter':layer.blend;ctx.drawImage(layer.canvas,0,0,frame.width,frame.height)}ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';state.timelapseCaptureBusy=true;frame.toBlob(blob=>{frame.width=frame.height=0;state.timelapseCaptureBusy=false;if(blob&&generation===state.timelapseGeneration){state.timelapseFrames.push(blob);if(state.timelapseFrames.length>1200)state.timelapseFrames.shift()}if(state.timelapseForcePending){state.timelapseForcePending=false;captureTimelapseFrame(true)}},'image/jpeg',.76)}
function openTimelapse(){if(!state.timelapseFrames.length||state.strokeRefreshTimer)captureTimelapseFrame(true);$('#timelapseDialog').showModal()}
async function exportTimelapse(){const btn=$('#timelapseExport');if(state.timelapseFrames.length<2){toast('至少完成一笔绘画后再导出');return}if(!window.MediaRecorder||!HTMLCanvasElement.prototype.captureStream){toast('当前浏览器不支持视频导出，请使用最新版 Safari、Chrome 或 Edge');return}const mime=['video/mp4;codecs=h264','video/mp4','video/webm;codecs=vp9','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));if(!mime){toast('当前浏览器没有可用的视频编码格式');return}btn.disabled=true;btn.textContent='正在生成…';try{const first=await createImageBitmap(state.timelapseFrames[0]),canvas=document.createElement('canvas');canvas.width=first.width;canvas.height=first.height;const ctx=canvas.getContext('2d'),stream=canvas.captureStream(30),recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:5000000}),chunks=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};const stopped=new Promise(resolve=>recorder.onstop=resolve);recorder.start();for(const blob of state.timelapseFrames){const image=await createImageBitmap(blob);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0);image.close?.();if(stream.getVideoTracks()[0].requestFrame)stream.getVideoTracks()[0].requestFrame();await new Promise(resolve=>setTimeout(resolve,Math.max(40,1000/(+$('#timelapseSpeed').value||12))))}recorder.stop();await stopped;stream.getTracks().forEach(track=>track.stop());const ext=mime.includes('mp4')?'mp4':'webm',video=new Blob(chunks,{type:mime});download(video,(state.name||'绘画过程')+'-延时摄影.'+ext);toast('延时摄影视频已导出')}catch(err){console.error(err);toast('视频生成失败，请减少画布记录时长后重试')}finally{btn.disabled=false;btn.textContent='导出视频'}}

const tintCache=new WeakMap();function tintedTip(mask,color){let entry=tintCache.get(mask);if(!entry||entry.color!==color){let c=document.createElement('canvas');c.width=mask.width;c.height=mask.height;let x=c.getContext('2d');x.drawImage(mask,0,0);let d=x.getImageData(0,0,c.width,c.height),v=parseInt(color.slice(1),16),r=v>>16,g=(v>>8)&255,b=v&255;for(let i=0;i<d.data.length;i+=4){let a=mask.isAlphaMask?d.data[i+3]:(255-(d.data[i]+d.data[i+1]+d.data[i+2])/3)*d.data[i+3]/255;d.data[i]=r;d.data[i+1]=g;d.data[i+2]=b;d.data[i+3]=a}x.putImageData(d,0,0);entry={color,canvas:c};tintCache.set(mask,entry)}return entry.canvas}
// Round tips need spacing relative to the pressure-sized footprint. Imported texture
// tips and the smudge renderer keep their own spacing and buildup behavior.
function roundStrokeMetrics(pressure,dx=0,dy=0){
  const shape=state.brushPreset;
  const size=Math.max(1,state.size*brushPressure(shape,pressure,ePressure).scale);
  const roundness=Math.max(.01,Math.min(1,shape?.roundness??1));
  let footprint=size*roundness;
  if(dx||dy){
    const angle=Math.atan2(dy,dx)-(shape?.angle||0);
    footprint=size/Math.hypot(Math.cos(angle),Math.sin(angle)/roundness);
  }
  const requested=Math.max(.03,Math.min(1,shape?.spacing??.18));
  const soft=state.brushHardness<1;
  const spacing=Math.max(.25,footprint*Math.min(requested,soft ? .06 : .18));
  // Extra overlap must not multiply low-opacity paint or leave a dark starting dab.
  const flow=soft?Math.min(1,spacing/Math.max(.25,footprint*Math.min(requested,.18))):1;
  return {spacing,flow};
}
let cachedRoundTip=null;
function softRoundTip(){
  const hardness=Math.max(0,Math.min(1,state.brushHardness)),color=state.color;
  if(cachedRoundTip?.hardness===hardness&&cachedRoundTip.color===color)return cachedRoundTip.canvas;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=512;
  const ctx=canvas.getContext('2d'),radius=255;
  const gradient=ctx.createRadialGradient(256,256,radius*hardness,256,256,radius);
  gradient.addColorStop(0,color);gradient.addColorStop(1,color+'00');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,512,512);
  cachedRoundTip={canvas,hardness,color};
  return canvas;
}
function strokeSpacing(){
  if(state.tool==='smudge')return Math.max(.5,Math.min(6,state.size*.055));
  return Math.max(.5,state.size*(state.brushPreset?.spacing??.18));
}
function drawStrokeDab(ctx,x,y,pressure,erase,mirror,flow){
  if(smudgeStroke){smudgeStroke.points.push({x,y,pressure});return}
  if(flow===undefined)flow=state.brushTip?1:roundStrokeMetrics(pressure).flow;
  stamp(ctx,x,y,pressure,erase,flow);
  if(mirror)stamp(ctx,state.w-x,y,pressure,erase,flow);
}
function drawRoundStrokeSegment(ctx,a,b,erase,mirror){
  const dx=b.x-a.x,dy=b.y-a.y,distance=Math.hypot(dx,dy);
  if(!distance)return;
  // Integrate distance / spacing, carrying the fractional dab across input events.
  // Small pressure intervals also follow nonlinear imported pressure curves.
  const parts=Math.max(1,Math.ceil(Math.abs(b.pressure-a.pressure)/.05));
  const length=distance/parts;
  let phase=state.strokePhaseToNext;
  for(let part=0;part<parts;part++){
    const t0=part/parts,t1=(part+1)/parts;
    const p0=a.pressure+(b.pressure-a.pressure)*t0;
    const p1=a.pressure+(b.pressure-a.pressure)*t1;
    const s0=roundStrokeMetrics(p0,dx,dy).spacing;
    const s1=roundStrokeMetrics(p1,dx,dy).spacing,delta=s1-s0;
    const constant=Math.abs(delta)<s0*1e-7;
    const total=constant?length/s0:length*Math.log1p(delta/s0)/delta;
    for(;phase<=total;phase+=1){
      const fraction=constant?phase*s0/length:s0*Math.expm1(phase*delta/length)/delta;
      const t=t0+(t1-t0)*Math.max(0,Math.min(1,fraction));
      const pressure=a.pressure+(b.pressure-a.pressure)*t;
      drawStrokeDab(ctx,a.x+dx*t,a.y+dy*t,pressure,erase,mirror,roundStrokeMetrics(pressure,dx,dy).flow);
    }
    phase-=total;
  }
  state.strokePhaseToNext=phase;
}
function drawStrokeSegment(ctx,a,b,erase=false,mirror=false){if(!state.brushTip&&state.tool!=='smudge'){drawRoundStrokeSegment(ctx,a,b,erase,mirror);return}const distance=Math.hypot(b.x-a.x,b.y-a.y);if(!distance)return;const step=strokeSpacing();let next=state.strokeDistanceToNext||step;for(;next<=distance;next+=step){const t=next/distance,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t,p=a.pressure+(b.pressure-a.pressure)*t;drawStrokeDab(ctx,x,y,p,erase,mirror)}state.strokeDistanceToNext=next-distance;while(state.strokeDistanceToNext<=0)state.strokeDistanceToNext+=step}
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
      // Reuse the radial tip instead of allocating a gradient for every dense dab.
      const tip=softRoundTip(),diameter=size*512/510;
      ctx.drawImage(tip,-diameter/2,-diameter/2,diameter,diameter);
    }else{
      ctx.fillStyle=state.color;
      ctx.beginPath();ctx.arc(0,0,size/2,0,Math.PI*2);ctx.fill();
    }
  }
  ctx.restore();
}
let ePressure=false;
function applyLiquify(layer,a,b,mode='push'){let ctx=layer.canvas.getContext('2d'),r=Math.max(4,state.size),x0=Math.max(0,Math.floor(Math.min(a.x,b.x)-r)),y0=Math.max(0,Math.floor(Math.min(a.y,b.y)-r)),x1=Math.min(state.w,Math.ceil(Math.max(a.x,b.x)+r)),y1=Math.min(state.h,Math.ceil(Math.max(a.y,b.y)+r)),w=x1-x0,h=y1-y0;if(w<1||h<1)return;let src=ctx.getImageData(x0,y0,w,h),out=ctx.createImageData(w,h),dx=b.x-a.x,dy=b.y-a.y;if(mode==='pull'){dx=-dx;dy=-dy}if(mode==='compress'){dx=(a.x-b.x)*.18;dy=(a.y-b.y)*.18}for(let y=0;y<h;y++)for(let x=0;x<w;x++){let px=x+x0,py=y+y0,dist=Math.hypot(px-b.x,py-b.y),fall=Math.max(0,1-dist/r),sx=x-dx*fall,sy=y-dy*fall,ix=Math.min(w-1,Math.max(0,Math.round(sx))),iy=Math.min(h-1,Math.max(0,Math.round(sy))),from=(iy*w+ix)*4,to=(y*w+x)*4;out.data.set(src.data.subarray(from,from+4),to)}ctx.putImageData(out,x0,y0)}
function floodFill(ctx,x,y){let ref=state.layers.find(l=>l.reference);let source=ref?ref.canvas:ctx.canvas;let src=source.getContext('2d').getImageData(0,0,state.w,state.h),dst=ctx.getImageData(0,0,state.w,state.h),ix=Math.floor(x),iy=Math.floor(y);if(ix<0||iy<0||ix>=state.w||iy>=state.h)return;let pos=(iy*state.w+ix)*4,target=[...src.data.slice(pos,pos+4)],col=parseInt(state.color.slice(1),16),fill=[col>>16,(col>>8)&255,col&255,Math.round(state.opacity*255)];if(target.every((v,i)=>Math.abs(v-fill[i])<4))return;let seen=new Uint8Array(state.w*state.h),stack=[[ix,iy]],tol=26;while(stack.length){let [px,py]=stack.pop(),p=py*state.w+px;if(seen[p])continue;seen[p]=1;let q=p*4;if(Math.abs(src.data[q]-target[0])+Math.abs(src.data[q+1]-target[1])+Math.abs(src.data[q+2]-target[2])+Math.abs(src.data[q+3]-target[3])>tol*4)continue;dst.data.set(fill,q);if(px)stack.push([px-1,py]);if(px<state.w-1)stack.push([px+1,py]);if(py)stack.push([px,py-1]);if(py<state.h-1)stack.push([px,py+1])}ctx.putImageData(dst,0,0)}
function isInkTool(tool=state.tool){return tool==='brush'||tool==='eraser'||tool==='smudge'}
function pointerDown(e){
  if(e.pointerType==='touch'){
    e.preventDefault();
    if(state.penActive)return;
    state.activePointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}
    if(state.activePointers.size===2)rebaseTouchGesture();
    return;
  }
  if(!['pen','mouse'].includes(e.pointerType)||e.button>0)return;
  if(e.pointerType==='mouse'&&state.penActive)return;
  e.preventDefault();
  if(state.drawing)pointerUp({pointerId:state.drawPointerId,pointerType:state.penActive?'pen':'mouse',type:'interrupted',clientX:e.clientX,clientY:e.clientY});
  state.penActive=e.pointerType==='pen';state.strokeStartTime=e.timeStamp;
  state.activePointers.clear();state.pinch=null;
  try{e.currentTarget.setPointerCapture(e.pointerId)}catch{}
  const p=point(e),layer=state.layers[state.selected],ctx=layer.canvas.getContext('2d');
  // Some devices report zero pressure at contact and only supply positive values on movement.
  if(state.penActive&&p.pressure===0)p.pressure=.2;
  state.drawing=true;state.drawPointerId=e.pointerId;
  state.start=p;state.last=p;state.strokeRaw=p;state.strokeDistanceToNext=strokeSpacing();state.strokePhaseToNext=1;
  ePressure=state.penActive;
  if(state.penActive){
    const status=$('#activeToolStatus'),label=e.pressure>0?'已识别触控笔 · 压感可用':'已识别触控笔 · 等待笔压';
    if(status.textContent!==label)status.textContent=label;
  }
  if(state.tool==='hand'||state.tool==='move'){
    if(state.tool==='move')snapshot();
    state.dragOrigin={x:e.clientX,y:e.clientY,pan:{...state.pan},layerX:layer.offsetX||0,layerY:layer.offsetY||0};return;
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
    else drawStrokeDab(ctx,p.x,p.y,p.pressure,state.tool==='eraser',state.symmetry);
  }else if(state.tool==='liquify'){
    snapshot();state.strokeBefore=ctx.getImageData(0,0,state.w,state.h);
  }else if(state.tool==='ellipse')snapshot();
}
function pointerMove(e){
  // Recover a missed down or lost capture only on positive pen-tip contact.
  // A hover, a finger, a barrel button or a drag from a UI control must not draw.
  if(!state.drawing&&isInkTool()&&e.pointerType==='pen'&&e.buttons===1&&e.pressure>0&&
     colorPointerId===null&&!outsidePen.has(e.pointerId)&&$('#canvasStack').contains(e.target)){
    pointerDown(e);return;
  }
  if(e.pointerType==='touch'){e.preventDefault();if(state.penActive)return;let t=state.activePointers.get(e.pointerId);if(t){t.x=e.clientX;t.y=e.clientY;const pinch=state.pinch;if(pinch&&pinch.ids.every(id=>state.activePointers.has(id))){let mid=touchMid(pinch.ids),ratio=touchDist(pinch.ids)/pinch.dist,zoom=Math.max(.2,Math.min(4,pinch.zoom*ratio)),actualRatio=zoom/pinch.zoom;state.zoom=zoom;state.pan={x:pinch.pan.x+mid.x-pinch.mid.x+(1-actualRatio)*(pinch.mid.x-pinch.stageCenter.x-pinch.pan.x),y:pinch.pan.y+mid.y-pinch.mid.y+(1-actualRatio)*(pinch.mid.y-pinch.stageCenter.y-pinch.pan.y)};applyView()}}return}if(!state.drawing||e.pointerId!==state.drawPointerId||e.timeStamp<state.strokeStartTime)return;
  if(isInkTool()){
    // A hover after a missing up must end the previous stroke, not extend it.
    if(state.penActive&&e.buttons===0&&e.pressure===0){
      flushStrokePoints();strokePatch=null;finishPointer();return;
    }
    queueStrokeEvents(e);return;
  }
  let p=point(e),layer=state.layers[state.selected],ctx=layer.canvas.getContext('2d');if(state.tool==='hand'){state.pan={x:state.dragOrigin.pan.x+e.clientX-state.dragOrigin.x,y:state.dragOrigin.pan.y+e.clientY-state.dragOrigin.y};applyView()}else if(state.tool==='move'){layer.offsetX=(state.dragOrigin.layerX+e.clientX-state.dragOrigin.x);layer.offsetY=(state.dragOrigin.layerY+e.clientY-state.dragOrigin.y);layer.canvas.style.transform=`translate(${layer.offsetX}px,${layer.offsetY}px)`}else if(state.tool==='liquify')applyLiquify(layer,state.last,p,$('#liquifyModeSelect').value);else if(state.tool==='ellipse'){restorePreview();let tmp=document.createElement('canvas');tmp.width=state.w;tmp.height=state.h;let tx=tmp.getContext('2d');tx.strokeStyle=state.color;tx.lineWidth=state.size;tx.globalAlpha=state.opacity;tx.beginPath();tx.ellipse((state.start.x+p.x)/2,(state.start.y+p.y)/2,Math.abs(p.x-state.start.x)/2,Math.abs(p.y-state.start.y)/2,0,0,Math.PI*2);tx.stroke();ctx.clearRect(0,0,state.w,state.h);ctx.drawImage(tmp,0,0)}state.last=p;if(['liquify','ellipse'].includes(state.tool))renderLayerList()}
function restorePreview(){let l=state.layers[state.selected];if(state.tool==='ellipse'&&state.history.length){let snap=state.history.at(-1)?.layers?.[state.selected];if(snap)l.canvas.getContext('2d').putImageData(snap.data,0,0)}}
const outsidePen=new Set();
function trackPenOrigin(e){
  if(e.pointerType!=='pen')return;
  if($('#stage').contains(e.target))outsidePen.delete(e.pointerId);
  else outsidePen.add(e.pointerId);
}
function pointerUp(e){
  if(e.type==='pointerup'||e.type==='pointercancel')outsidePen.delete(e.pointerId);
  if(e.pointerType==='touch'){
    if(state.activePointers.delete(e.pointerId))rebaseTouchGesture();
    return;
  }
  if(!state.drawing||e.pointerId!==state.drawPointerId||e.timeStamp<state.strokeStartTime)return;
  if(isInkTool()){
    // A quick stroke may have down/up coordinates with no intervening move event.
    // Use the last drawing pressure, never the zero pressure of a lift event.
    if(e.type==='pointerup'){
      const end=point(e),last=state.pendingStrokePoints.at(-1)||state.strokeRaw||state.last;
      if(Math.hypot(end.x-last.x,end.y-last.y)>.1){
        end.pressure=last.pressure;state.pendingStrokePoints.push(end);
      }
    }
    flushStrokePoints();
    strokePatch=null;
    finishPointer();return;
  }let p=point(e),layer=state.layers[state.selected],ctx=layer.canvas.getContext('2d');if(state.tool==='ellipse'){let snap=state.history.at(-1)?.layers?.[state.selected];if(snap)ctx.putImageData(snap.data,0,0);ctx.strokeStyle=state.color;ctx.globalAlpha=state.opacity;ctx.lineWidth=state.size;ctx.beginPath();ctx.ellipse((state.start.x+p.x)/2,(state.start.y+p.y)/2,Math.max(1,Math.abs(p.x-state.start.x)/2),Math.max(1,Math.abs(p.y-state.start.y)/2),0,0,Math.PI*2);ctx.stroke();ctx.globalAlpha=1}else if(state.tool==='crop'){let sx=Math.max(0,Math.floor(Math.min(state.start.x,p.x))),sy=Math.max(0,Math.floor(Math.min(state.start.y,p.y))),nw=Math.max(64,Math.min(state.w-sx,Math.round(Math.abs(p.x-state.start.x)))),nh=Math.max(64,Math.min(state.h-sy,Math.round(Math.abs(p.y-state.start.y))));state.layers.forEach(l=>{let c=document.createElement('canvas');c.width=nw;c.height=nh;c.getContext('2d').drawImage(l.canvas,sx,sy,nw,nh,0,0,nw,nh);l.canvas.width=nw;l.canvas.height=nh;l.canvas.getContext('2d').drawImage(c,0,0)});state.w=nw;state.h=nh}else if(state.tool==='move'){let dx=Math.round(layer.offsetX||0),dy=Math.round(layer.offsetY||0);layer.canvas.style.transform='';layer.offsetX=layer.offsetY=0;if(dx||dy){let c=document.createElement('canvas');c.width=state.w;c.height=state.h;c.getContext('2d').drawImage(layer.canvas,dx,dy);ctx.clearRect(0,0,state.w,state.h);ctx.drawImage(c,0,0)}}
  finishPointer();
}
function finishPointer(){
  const finishedId=state.drawPointerId;
  state.drawing=false;state.drawPointerId=null;state.penActive=false;ePressure=false;
  smudgeStroke=null;
  state.strokeBefore=null;state.strokeRaw=null;state.strokeDistanceToNext=0;state.strokePhaseToNext=1;state.pendingStrokePoints=[];
  const stage=$('#stage');
  try{if(stage.hasPointerCapture(finishedId))stage.releasePointerCapture(finishedId)}catch{}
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
  if(e.target!==stage||stage.hasPointerCapture(e.pointerId))return;
  pointerUp(e);
}
function touchDist(ids){let points=(ids||[...state.activePointers.keys()].slice(0,2)).map(id=>state.activePointers.get(id));return points.length>1?Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y):1}function touchMid(ids){let points=(ids||[...state.activePointers.keys()].slice(0,2)).map(id=>state.activePointers.get(id));return{x:(points[0].x+points[1].x)/2,y:(points[0].y+points[1].y)/2}}function rebaseTouchGesture(){if(state.penActive){state.pinch=null;return}let ids=[...state.activePointers.keys()].slice(0,2);if(ids.length<2){state.pinch=null;return}let stage=$('#stage').getBoundingClientRect(),mid=touchMid(ids);state.pinch={ids,dist:Math.max(1,touchDist(ids)),zoom:state.zoom,mid,pan:{...state.pan},stageCenter:{x:stage.left+stage.width/2,y:stage.top+stage.height/2}}}
function newCanvas(w=1600,h=1100,name='未命名作品'){clearTimeout(state.strokeRefreshTimer);state.drawing=false;state.drawPointerId=null;state.penActive=false;state.activePointers.clear();state.pinch=null;state.pendingStrokePoints=[];state.layers=[];state.w=w;state.h=h;state.name=name;let bg=mkLayer('纸张','background');bg.canvas.getContext('2d').fillStyle='#fff';bg.canvas.getContext('2d').fillRect(0,0,w,h);state.layers.push(bg);state.layers.push(mkLayer('图层 1'));state.selected=1;resetHistory();state.zoom=1;state.pan={x:0,y:0};state.timelapseGeneration++;state.timelapseFrames=[];state.timelapseForcePending=false;state.lastTimelapseFrame=0;renderLayers();syncLayerControls();captureTimelapseFrame(true)}
function download(blob,name){let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)}
function saveProject(){let payload={format:'MOYU',version:1,width:state.w,height:state.h,name:state.name,layers:state.layers.map(l=>({name:l.name,visible:l.visible,opacity:l.opacity,blend:l.blend,type:l.type,png:l.canvas.toDataURL('image/png')}))};download(new Blob([JSON.stringify(payload)],{type:'application/json'}),state.name+'.moyu');toast('工程文件已保存')}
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
function importFile(file){let ext=file.name.split('.').pop().toLowerCase();if(ext==='abr'){importBrushFile(file);return}if(ext==='psd'){readPsdFile(file);return}if(ext==='moyu'||(ext==='json'&&file.name.endsWith('.moyu'))){let r=new FileReader();r.onload=()=>{try{let d=JSON.parse(r.result);state.w=d.width;state.h=d.height;state.name=d.name||'未命名作品';state.layers=d.layers.map(x=>{let l=mkLayer(x.name,x.type);l.visible=x.visible;l.opacity=x.opacity;l.blend=validBlend(x.blend);let im=new Image();im.onload=()=>l.canvas.getContext('2d').drawImage(im,0,0);im.src=x.png;return l});state.selected=state.layers.length-1;resetHistory();renderLayers();syncLayerControls();toast('工程已打开')}catch(e){toast('工程文件无法读取')}};r.readAsText(file);return}if(file.type.startsWith('image/'))addImage(file)}
function readPsdFile(file){if(!window.agPsd){toast('PSD 解析器未加载');return}let r=new FileReader();r.onload=()=>{try{let psd=agPsd.readPsd(r.result,{skipThumbnail:true,skipCompositeImageData:false});let leaves=[];function walk(nodes){for(const n of nodes||[]){if(n.children)walk(n.children);else if(n.canvas)leaves.push(n)}}walk(psd.children);if(!leaves.length&&psd.canvas)leaves=[{name:'合并图像',canvas:psd.canvas}];state.w=psd.width;state.h=psd.height;state.name=file.name.replace(/\.psd$/i,'');state.layers=[];for(const n of leaves){let l=mkLayer(n.name||'PSD 图层');if(n.canvas)l.canvas.getContext('2d').drawImage(n.canvas,n.left||0,n.top||0);l.visible=n.hidden!==true;l.opacity=n.opacity??1;l.blend=psdLayerBlend(n.blendMode);state.layers.push(l)}if(!state.layers.length)state.layers.push(mkLayer('空白图层'));state.selected=state.layers.length-1;resetHistory();renderLayers();syncLayerControls();toast(`已导入 PSD：${state.layers.length} 个图层`)}catch(err){console.error(err);toast('PSD 文件无法解析，请确认文件未损坏')}};r.readAsArrayBuffer(file)}
function initBrushes(){initBrushLibrary();let sw=['#303934','#a85d4a','#d9a16f','#e6c45d','#718f73','#63839b','#87759d'];let s=$('#swatches');sw.forEach(c=>{let b=document.createElement('button');b.style.background=c;b.onclick=()=>chooseColor(c);s.append(b)})}
function syncSize(v){state.size=+v;$('#sizeRange').value=v;$('#panelSizeRange').value=v;$('#sizeValue').textContent=v+' px';$('#panelSize').textContent=v+' px';rememberToolSettings()}function syncSmooth(v){state.smooth=Number(v)/100;$('#smoothRange').value=v;$('#panelSmoothRange').value=v;$('#smoothValue').textContent=v+'%';$('#panelSmooth').textContent=v+'%';rememberToolSettings()}
function init(){
  try{state.showCursor=localStorage.getItem('sai-mini-show-cursor')!=='false'}catch{}
  newCanvas();chooseColor(state.color);updateCanvasCursor();rememberToolSettings();
  state.toolSettings.eraser={...state.toolSettings.brush};
  state.toolSettings.smudge={brushPreset:softSmudgeBrush,brushTip:null,brushHardness:softSmudgeBrush.hardness,
    brushName:softSmudgeBrush.name,size:64,opacity:.42,smooth:.15,source:'photoshop'};
  $('#smudgePull').oninput=e=>{
    state.smudgePull=Number(e.target.value)/100;
    $('#smudgePullValue').textContent=e.target.value+'%';
  };
  initBrushes();
  $('#showCursor').onchange=e=>{state.showCursor=e.target.checked;updateCanvasCursor();try{localStorage.setItem('sai-mini-show-cursor',String(state.showCursor))}catch{}};
  $('#colorSquare').addEventListener('pointerdown',startColorPick);window.addEventListener('pointermove',moveColorPick,{passive:false});window.addEventListener('pointerup',endColorPick);window.addEventListener('pointercancel',endColorPick);$('#colorSquare').addEventListener('lostpointercapture',endColorPick);$('#hueRange').oninput=e=>{state.hue=+e.target.value;setColor()};$('#sizeRange').oninput=e=>syncSize(e.target.value);$('#panelSizeRange').oninput=e=>syncSize(e.target.value);$('#smoothRange').oninput=e=>syncSmooth(e.target.value);$('#panelSmoothRange').oninput=e=>syncSmooth(e.target.value);$('#opacityRange').oninput=e=>{state.opacity=e.target.value/100;$('#opacityValue').textContent=e.target.value+'%';rememberToolSettings()};$('#blurRange').oninput=e=>{let v=+e.target.value;$('#blurValue').textContent=v+' px';state.layers[state.selected].canvas.style.filter=v?`blur(${v}px)`:''};$('#blurRange').onchange=e=>{let v=+e.target.value,l=state.layers[state.selected],c=l.canvas;if(!v){c.style.filter='';return}snapshot();let temp=document.createElement('canvas');temp.width=state.w;temp.height=state.h;let x=temp.getContext('2d');x.filter=`blur(${v}px)`;x.drawImage(c,0,0);c.getContext('2d').clearRect(0,0,state.w,state.h);c.getContext('2d').drawImage(temp,0,0);c.style.filter='';renderLayerList()};initLayerBlend();$$('.tool[data-tool]').forEach(b=>b.onclick=()=>setTool(b.dataset.tool));$('#symmetryBtn').onclick=()=>{state.symmetry=!state.symmetry;$('#symmetryBtn').classList.toggle('on',state.symmetry);$('#symmetryGuide').classList.toggle('on',state.symmetry)};window.addEventListener('pointerdown',trackPenOrigin,true);$('#stage').addEventListener('pointerdown',pointerDown);$('#stage').addEventListener('pointermove',pointerMove);window.addEventListener('pointerup',pointerUp);window.addEventListener('pointercancel',pointerUp);$('#stage').addEventListener('lostpointercapture',lostCanvasCapture);$('#stage').addEventListener('wheel',e=>{e.preventDefault();state.zoom=Math.max(.2,Math.min(4,state.zoom*(e.deltaY<0?1.08:.92)));applyView()},{passive:false});document.addEventListener('keydown',e=>{if($('#layerBlendDialog').open)return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?redo():undo()}});$$('[data-action="undo"]').forEach(b=>b.onclick=undo);$$('[data-action="redo"]').forEach(b=>b.onclick=redo);$$('[data-action="new"]').forEach(b=>b.onclick=()=>$('#newDialog').showModal());$$('[data-action="open"]').forEach(b=>b.onclick=()=>$('#fileInput').click());$$('[data-action="save"]').forEach(b=>b.onclick=()=>$('#saveDialog').showModal());$('#saveLayeredProject').onclick=()=>{saveProject();$('#saveDialog').close()};$$('[data-action="export"]').forEach(b=>b.onclick=()=>$('#exportDialog').showModal());$('#timelapseOpen').onclick=openTimelapse;$('#timelapseExport').onclick=exportTimelapse;$('#fileInput').onchange=e=>[...e.target.files].forEach(importFile);$('#brushImport').onclick=()=>$('#brushInput').click();$('#brushInput').onchange=async e=>{const files=[...e.target.files];e.target.value='';for(const file of files)await importBrushFile(file)};$('#createCanvas').onclick=()=>{let w=+$('#widthInput').value,h=+$('#heightInput').value;if(w>=64&&h>=64){newCanvas(w,h,$('#docNameInput').value||'未命名作品');toast('画布已创建')}};$$('.presets button').forEach(b=>b.onclick=()=>{let [w,h]=b.dataset.size.split(',');$('#widthInput').value=w;$('#heightInput').value=h});$$('[data-export]').forEach(b=>b.onclick=()=>exportImage(b.dataset.export,b.closest('dialog')));$('#addLayer').onclick=()=>{snapshot();state.layers.push(mkLayer(`图层 ${state.layers.length}`));state.selected=state.layers.length-1;renderLayers();syncLayerControls()};$('#addGroup').onclick=()=>toast('图层组已创建（可将图层拖入组）');$('#duplicateLayer').onclick=()=>{let src=state.layers[state.selected];snapshot();let l=mkLayer(src.name+' 副本');Object.assign(l,{visible:src.visible,opacity:src.opacity,blend:src.blend});l.canvas.getContext('2d').drawImage(src.canvas,0,0);state.layers.splice(state.selected+1,0,l);state.selected++;renderLayers()};$('#deleteLayer').onclick=()=>{if(state.layers.length<=1)return toast('至少保留一个图层');snapshot();state.layers.splice(state.selected,1);state.selected=Math.max(0,state.selected-1);renderLayers();syncLayerControls()};[['alphaLock','alpha'],['referenceToggle','reference'],['clippingToggle','clip']].forEach(([id,k])=>$('#'+id).onclick=()=>{let l=state.layers[state.selected];l[k]=!l[k];syncLayerControls();renderLayerList()});$('#randomColor').onclick=()=>{state.hue=Math.random()*360;state.sat=.8;state.val=.9;$('#hueRange').value=state.hue;setColor()};$('#swapColor').onclick=()=>toast('背景色切换：当前为单色绘画模式');$$('[data-action="zoom-in"]').forEach(b=>b.onclick=()=>{state.zoom=Math.min(4,state.zoom*1.15);applyView()});$$('[data-action="zoom-out"]').forEach(b=>b.onclick=()=>{state.zoom=Math.max(.2,state.zoom/1.15);applyView()});$$('[data-action="fit"]').forEach(b=>b.onclick=()=>{state.zoom=1;state.pan={x:0,y:0};applyView()});$$('[data-action="help"]').forEach(b=>b.onclick=()=>toast('使用触控笔绘画；双指缩放平移。工程保存在本机。'));$$('[data-action="panel"]').forEach(b=>b.onclick=()=>$('.right-panel').classList.toggle('open'));window.addEventListener('resize',applyView)}
init();
