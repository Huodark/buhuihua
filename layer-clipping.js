// Source pixels stay editable. Only display and export surfaces apply clipping.
const clippingPreviews=new WeakMap();
let mountedClippingRuns=[],clippingRefreshFrame=0;
function clippingRuns(){
  const runs=[];
  for(const layer of state.layers){
    const prior=runs[runs.length-1];
    if(layer.clip&&prior&&(prior.base.groupId||null)===(layer.groupId||null))prior.masks.push(layer);
    else runs.push({base:layer,masks:[]});
  }
  return runs;
}
function clippingBase(index){
  if(index<1)return null;
  const layer=state.layers[index];
  let i=index-1;
  if((state.layers[i].groupId||null)!==(layer.groupId||null))return null;
  while(i>0&&state.layers[i].clip&&(state.layers[i-1].groupId||null)===(layer.groupId||null))i--;
  return state.layers[i];
}
function newClippingSurface(){
  const canvas=document.createElement('canvas'),opaque=document.createElement('canvas');
  canvas.className='layer-canvas clipping-surface';
  return {canvas,opaque,baseDirty:true};
}
function renderClippingRun(run,surface,preview=false){
  const {base,masks}=run,{canvas,opaque}=surface,w=base.canvas.width,h=base.canvas.height;
  if(canvas.width!==w||canvas.height!==h){canvas.width=opaque.width=w;canvas.height=opaque.height=h;surface.baseDirty=true}
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,w,h);
  if(!base.visible||base.opacity<=0)return canvas;
  // Blend color on an opaque working copy, then restore the original base alpha
  // exactly once. This avoids dark seams and alpha buildup on soft base edges.
  if(surface.baseDirty){
    const ox=opaque.getContext('2d');ox.clearRect(0,0,w,h);
    ox.filter=preview?(base.canvas.style.filter||'none'):'none';ox.drawImage(base.canvas,0,0);ox.filter='none';
    const image=ox.getImageData(0,0,w,h);
    for(let i=3;i<image.data.length;i+=4)image.data[i]=255;
    ox.putImageData(image,0,0);surface.baseDirty=false;
  }
  ctx.drawImage(opaque,0,0);
  for(const mask of masks){
    if(!mask.visible||mask.opacity<=0)continue;
    ctx.globalAlpha=mask.opacity;ctx.globalCompositeOperation=validBlend(mask.blend);
    ctx.filter=preview?(mask.canvas.style.filter||'none'):'none';ctx.drawImage(mask.canvas,0,0);
  }
  ctx.filter=preview?(base.canvas.style.filter||'none'):'none';
  ctx.globalAlpha=1;ctx.globalCompositeOperation='destination-in';ctx.drawImage(base.canvas,0,0);
  ctx.filter='none';ctx.globalCompositeOperation='source-over';
  return canvas;
}
function mountClippingSurfaces(stack){
  if(clippingRefreshFrame){cancelAnimationFrame(clippingRefreshFrame);clippingRefreshFrame=0}
  mountedClippingRuns=clippingRuns().filter(run=>run.masks.length);
  for(const run of mountedClippingRuns){
    let surface=clippingPreviews.get(run.base);
    if(!surface){surface=newClippingSurface();clippingPreviews.set(run.base,surface)}
    surface.baseDirty=true;
    for(const layer of [run.base,...run.masks])layer.canvas.style.display='none';
    Object.assign(surface.canvas.style,{position:'absolute',zIndex:String(state.layers.indexOf(run.base)),width:state.w+'px',height:state.h+'px'});
    stack.append(surface.canvas);
  }
}
function invalidateClippingBase(layer){const surface=clippingPreviews.get(layer);if(surface)surface.baseDirty=true}
function refreshClippingMasks(changed=null){
  for(const run of mountedClippingRuns){
    const surface=clippingPreviews.get(run.base);
    if(changed===true||changed===run.base)surface.baseDirty=true;
    renderClippingRun(run,surface,true);
    surface.canvas.style.display=run.base.visible?'block':'none';
    surface.canvas.style.opacity=run.base.opacity;
    surface.canvas.style.mixBlendMode=run.base.blend==='source-over'?'normal':run.base.blend==='lighter'?'plus-lighter':run.base.blend;
  }
}
function queueClippingRefresh(){
  if(!mountedClippingRuns.length||clippingRefreshFrame)return;
  clippingRefreshFrame=requestAnimationFrame(()=>{clippingRefreshFrame=0;refreshClippingMasks(state.layers[state.selected])});
}
function drawCompositeLayers(ctx,width=state.w,height=state.h){
  let scratch=null;
  for(const run of clippingRuns()){
    const {base,masks}=run;
    if(!base.visible||base.opacity<=0)continue;
    let canvas=base.canvas;
    if(masks.length){
      if(!scratch)scratch=newClippingSurface();
      scratch.baseDirty=true;canvas=renderClippingRun(run,scratch);
    }
    ctx.globalAlpha=base.opacity;ctx.globalCompositeOperation=validBlend(base.blend);
    ctx.drawImage(canvas,0,0,width,height);
  }
  ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
}
function toggleLayerClipping(){
  settleActiveStroke();
  const index=state.selected,layer=state.layers[index];
  if(!layer.clip&&!clippingBase(index)){toast('当前图层下方没有可用的基础图层');return}
  pushHistory({appearance:{index,key:'clip',value:layer.clip}});
  layer.clip=!layer.clip;renderLayers();syncLayerControls();captureTimelapseFrame(true);
}
