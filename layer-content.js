// Keep full layer pixels in immutable sparse tiles once a layer is moved.
// layer.canvas remains the editable document-sized view used by existing tools.
const layerContentTileSize=128;
function syncLayerContent(layer,create=false){
  if(!layer.content&&!create)return;
  const size=layerContentTileSize,old=layer.content||{x:0,y:0,tiles:new Map()};
  const tiles=new Map(old.tiles),view=layer.canvas;
  const left=Math.floor(-old.x/size)*size,top=Math.floor(-old.y/size)*size;
  for(let y=top;y<view.height-old.y;y+=size)for(let x=left;x<view.width-old.x;x+=size){
    const key=x+','+y,prior=old.tiles.get(key);
    const sx=Math.max(0,x+old.x),sy=Math.max(0,y+old.y);
    const w=Math.min(view.width,x+old.x+size)-sx,h=Math.min(view.height,y+old.y+size)-sy;
    const tile=document.createElement('canvas');tile.width=tile.height=size;
    const ctx=tile.getContext('2d');
    if(prior)ctx.drawImage(prior.canvas,0,0);
    const dx=sx-old.x-x,dy=sy-old.y-y;
    ctx.clearRect(dx,dy,w,h);ctx.drawImage(view,sx,sy,w,h,dx,dy,w,h);
    const pixels=ctx.getImageData(0,0,size,size).data;
    let occupied=false;
    for(let i=3;i<pixels.length;i+=4)if(pixels[i]){occupied=true;break}
    if(!occupied){tiles.delete(key);continue}
    // Reuse unchanged tiles across history snapshots. Published tiles never mutate.
    if(prior){
      const before=prior.canvas.getContext('2d').getImageData(0,0,size,size).data;
      const currentWords=new Uint32Array(pixels.buffer,pixels.byteOffset,pixels.byteLength/4);
      const previousWords=new Uint32Array(before.buffer,before.byteOffset,before.byteLength/4);
      let equal=true;
      for(let i=0;i<currentWords.length;i++)if(currentWords[i]!==previousWords[i]){equal=false;break}
      if(equal)continue;
    }
    tiles.set(key,{x,y,canvas:tile});
  }
  layer.content={x:old.x,y:old.y,tiles};
}
function renderLayerContent(layer){
  if(!layer.content)return;
  const {x,y,tiles}=layer.content,ctx=layer.canvas.getContext('2d'),size=layerContentTileSize;
  ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;
  ctx.globalCompositeOperation='source-over';ctx.filter='none';
  ctx.clearRect(0,0,layer.canvas.width,layer.canvas.height);
  for(const tile of tiles.values()){
    const dx=tile.x+x,dy=tile.y+y;
    if(dx+size<=0||dy+size<=0||dx>=layer.canvas.width||dy>=layer.canvas.height)continue;
    ctx.drawImage(tile.canvas,dx,dy);
  }
  ctx.restore();
}
function beginLayerMove(layer,e){
  // snapshot() has already synchronized previously moved layers.
  if(!layer.content)syncLayerContent(layer,true);
  return {x:e.clientX,y:e.clientY,layerX:layer.content.x,layerY:layer.content.y,
    scale:Number($('#canvasWrap').dataset.scale)||1,rotation:state.rotation};
}
function updateLayerMove(layer,e){
  const origin=state.dragOrigin;
  const delta=rotateVector(e.clientX-origin.x,e.clientY-origin.y,-origin.rotation);
  const x=origin.layerX+Math.round(delta.x/origin.scale);
  const y=origin.layerY+Math.round(delta.y/origin.scale);
  if(x===layer.content.x&&y===layer.content.y)return;
  layer.content={...layer.content,x,y};renderLayerContent(layer);
}
function projectLayerData(layer){
  syncLayerContent(layer);
  const {name,visible,opacity,blend,type,alpha,reference,clip,groupId,groupName}=layer;
  const result={name,visible,opacity,blend,type,alpha,reference,clip,groupId,groupName,png:layer.canvas.toDataURL('image/png')};
  if(layer.content){
    const {x,y,tiles}=layer.content;
    result.content={tileSize:layerContentTileSize,x,y,tiles:[...tiles.values()].map(tile=>(
      {x:tile.x,y:tile.y,png:tile.canvas.toDataURL('image/png')}
    ))};
  }
  return result;
}
async function decodeProjectPng(png){
  if(typeof png!=='string'||!png.startsWith('data:image/png'))throw new Error('Invalid project image');
  const image=new Image();image.src=png;await image.decode();return image;
}
async function loadProjectDocument(data){
  const validDimension=value=>Number.isInteger(value)&&value>0&&value<=32768;
  if(!validDimension(data.width)||!validDimension(data.height)||!Array.isArray(data.layers)||!data.layers.length)
    throw new Error('Invalid document');
  const layers=[];
  for(const item of data.layers){
    const layer=mkLayer(item.name,item.type);
    layer.canvas.width=data.width;layer.canvas.height=data.height;
    layer.visible=item.visible!==false;layer.opacity=item.opacity??1;layer.blend=validBlend(item.blend);
    layer.alpha=!!item.alpha;layer.reference=!!item.reference;layer.clip=!!item.clip;layer.groupId=item.groupId||null;layer.groupName=item.groupName||null;
    if(item.content){
      const content=item.content,size=layerContentTileSize;
      if(content.tileSize!==size||!Number.isSafeInteger(content.x)||!Number.isSafeInteger(content.y)||!Array.isArray(content.tiles))
        throw new Error('Invalid layer content');
      const tiles=new Map();
      for(const stored of content.tiles){
        if(!Number.isSafeInteger(stored.x)||!Number.isSafeInteger(stored.y)||stored.x%size||stored.y%size)
          throw new Error('Invalid layer tile');
        const image=await decodeProjectPng(stored.png);
        if(image.width!==size||image.height!==size)throw new Error('Invalid layer tile size');
        const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
        canvas.getContext('2d').drawImage(image,0,0);
        tiles.set(stored.x+','+stored.y,{x:stored.x,y:stored.y,canvas});
      }
      layer.content={x:content.x,y:content.y,tiles};renderLayerContent(layer);
    }else{
      const image=await decodeProjectPng(item.png);
      layer.canvas.getContext('2d').drawImage(image,0,0);
    }
    layers.push(layer);
  }
  // Commit only after every image has decoded, avoiding incomplete editable layers.
  settleActiveStroke();
  state.w=data.width;state.h=data.height;state.name=data.name||'未命名作品';state.layers=layers;
  state.selected=layers.length-1;state.multiSelected=[];state.collapsedGroups=new Set();resetHistory();resetView();renderLayers();syncLayerControls();
}
