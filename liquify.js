/* Gesture-local inverse displacement. Color pixels are always sampled from the
   untouched history image, so adding pointer samples cannot repeatedly blur ink. */
let liquifyStroke=null;
const liquifyTileSize=64;
function beginLiquify(layer,p){
  const group=$('#liquifyScopeSelect').value==='group'&&layer.groupId;
  liquifyStroke={layers:group?state.layers.filter(item=>item.groupId===group):[layer],
    mode:$('#liquifyModeSelect').value,radius:Math.max(4,state.size),last:{...p},
    spacing:Math.max(.5,Math.max(4,state.size)*.12),remaining:0,tiles:new Map(),sources:null,dirty:null,raf:0};
  liquifyStroke.remaining=liquifyStroke.spacing;
}
function syncLiquifyScope(){
  const select=$('#liquifyScopeSelect');if(!select)return;
  select.options[1].disabled=!state.layers[state.selected]?.groupId;
  if(select.options[1].disabled)select.value='layer';
}
function readLiquifyField(stroke,x,y,w,h){
  const out=new Float32Array(w*h*2),size=liquifyTileSize;
  for(let j=0;j<h;j++){
    const py=y+j,ty=Math.floor(py/size),ly=py-ty*size;
    for(let i=0;i<w;){
      const px=x+i,tx=Math.floor(px/size),lx=px-tx*size,n=Math.min(w-i,size-lx);
      const tile=stroke.tiles.get(tx+','+ty);
      if(tile)out.set(tile.subarray((ly*size+lx)*2,(ly*size+lx+n)*2),(j*w+i)*2);
      i+=n;
    }
  }
  return out;
}
function liquifyDab(stroke,a,b,travel){
  const dx=b.x-a.x,dy=b.y-a.y;
  const distance=stroke.mode==='push'?Math.hypot(dx,dy):(travel??Math.hypot(dx,dy));
  if(distance<1e-5)return;
  const r=stroke.radius,cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
  const x0=Math.max(0,Math.floor(cx-r)),y0=Math.max(0,Math.floor(cy-r));
  const x1=Math.min(state.w,Math.ceil(cx+r)+1),y1=Math.min(state.h,Math.ceil(cy+r)+1);
  if(x1<=x0||y1<=y0)return;
  if(!stroke.sources){
    // The structural snapshot already owns immutable source pixels for every layer.
    snapshot();
    const before=state.history.at(-1);
    stroke.sources=stroke.layers.map(layer=>({layer,data:before.layers[state.layers.indexOf(layer)].data}));
  }
  const pressure=Math.max(0,Math.min(1,(a.pressure+b.pressure)/2||.5));
  const strength=.38+.42*pressure,pad=Math.ceil(distance*strength)+3;
  const fx=x0-pad,fy=y0-pad,fw=x1-x0+pad*2,fh=y1-y0+pad*2;
  // Copy the previous field before writing any tiles, including neighbouring tiles.
  const field=readLiquifyField(stroke,fx,fy,fw,fh),rr=r*r,size=liquifyTileSize;
  for(let y=y0;y<y1;y++){
    const vy=y-cy,ty=Math.floor(y/size),ly=y-ty*size;
    for(let x=x0;x<x1;){
      const tx=Math.floor(x/size),end=Math.min(x1,(tx+1)*size),key=tx+','+ty;
      let tile=stroke.tiles.get(key);
      for(;x<end;x++){
        const vx=x-cx,t=(vx*vx+vy*vy)/rr;if(t>=1)continue;
        const fall=(1-t)**3;
        let qx=x,qy=y;
        if(stroke.mode==='push'){qx-=dx*strength*fall;qy-=dy*strength*fall}
        else{
          // Inverse expansion samples inward. Inverse compression samples outward.
          const scale=Math.exp((stroke.mode==='pull'?-1:1)*distance/r*strength*fall);
          qx=cx+vx*scale;qy=cy+vy*scale;
        }
        const sx=qx-fx,sy=qy-fy,ix=Math.floor(sx),iy=Math.floor(sy),ux=sx-ix,uy=sy-iy;
        const i=(iy*fw+ix)*2,j=i+fw*2;
        const mx=(field[i]*(1-ux)+field[i+2]*ux)*(1-uy)+(field[j]*(1-ux)+field[j+2]*ux)*uy;
        const my=(field[i+1]*(1-ux)+field[i+3]*ux)*(1-uy)+(field[j+1]*(1-ux)+field[j+3]*ux)*uy;
        if(!tile){tile=new Float32Array(size*size*2);stroke.tiles.set(key,tile)}
        const to=(ly*size+x-tx*size)*2;tile[to]=qx+mx-x;tile[to+1]=qy+my-y;
      }
    }
  }
  const dirty=stroke.dirty;
  stroke.dirty=dirty?{x0:Math.min(dirty.x0,x0),y0:Math.min(dirty.y0,y0),x1:Math.max(dirty.x1,x1),y1:Math.max(dirty.y1,y1)}:{x0,y0,x1,y1};
}
function applyLiquify(a,b,final=false){
  const stroke=liquifyStroke;if(!stroke)return;
  // Resample the path by distance. A long jump and many short events have the same strength.
  let from=a,length=Math.hypot(b.x-a.x,b.y-a.y);
  while(length>=stroke.remaining&&length>1e-5){
    const t=stroke.remaining/length;
    const p={x:from.x+(b.x-from.x)*t,y:from.y+(b.y-from.y)*t,pressure:from.pressure+(b.pressure-from.pressure)*t};
    liquifyDab(stroke,stroke.last,p,stroke.spacing);stroke.last=p;
    length-=stroke.remaining;from=p;stroke.remaining=stroke.spacing;
  }
  stroke.remaining-=length;
  if(final){liquifyDab(stroke,stroke.last,b,stroke.spacing-stroke.remaining);stroke.last={...b};flushLiquify()}
  else if(stroke.dirty&&!stroke.raf)stroke.raf=requestAnimationFrame(flushLiquify);
}
function queueLiquifyEvents(e){
  const samples=e.getCoalescedEvents?.(),rect=$('#canvasWrap').getBoundingClientRect(),z=Number($('#canvasWrap').dataset.scale)||1;
  for(const sample of samples?.length?samples:[e]){
    if(!Number.isFinite(sample.clientX)||!Number.isFinite(sample.clientY))continue;
    const p=point({clientX:sample.clientX,clientY:sample.clientY,pressure:sample.pressure,pointerType:e.pointerType},rect,z);
    applyLiquify(state.last,p);state.last=p;
  }
}
function flushLiquify(){
  const stroke=liquifyStroke;if(!stroke)return;
  if(stroke.raf){cancelAnimationFrame(stroke.raf);stroke.raf=0}
  const dirty=stroke.dirty;if(!dirty||!stroke.sources)return;
  stroke.dirty=null;
  const {x0,y0,x1,y1}=dirty,w=x1-x0,h=y1-y0,size=liquifyTileSize;
  for(const {layer,data:source} of stroke.sources){
    const ctx=layer.canvas.getContext('2d'),out=ctx.createImageData(w,h),pixels=source.data;
    for(let y=y0;y<y1;y++){
      const ty=Math.floor(y/size),ly=y-ty*size;
      for(let x=x0;x<x1;){
        const tx=Math.floor(x/size),end=Math.min(x1,(tx+1)*size),tile=stroke.tiles.get(tx+','+ty);
        for(;x<end;x++){
          const i=(ly*size+x-tx*size)*2,mx=tile?.[i]||0,my=tile?.[i+1]||0,to=((y-y0)*w+x-x0)*4;
          if(Math.abs(mx)+Math.abs(my)<1e-7){
            const from=(y*source.width+x)*4;
            for(let c=0;c<4;c++)out.data[to+c]=pixels[from+c];
            continue;
          }
          const sx=x+mx,sy=y+my,ix=Math.floor(sx),iy=Math.floor(sy),ux=sx-ix,uy=sy-iy;
          // Interpolate premultiplied RGB and alpha. Transparent RGB cannot tint edges.
          let alpha=0,red=0,green=0,blue=0;
          for(let j=0;j<2;j++)for(let k=0;k<2;k++){
            const px=ix+k,py=iy+j;if(px<0||py<0||px>=source.width||py>=source.height)continue;
            const from=(py*source.width+px)*4,weight=(k?ux:1-ux)*(j?uy:1-uy)*pixels[from+3];
            alpha+=weight;red+=pixels[from]*weight;green+=pixels[from+1]*weight;blue+=pixels[from+2]*weight;
          }
          if(alpha>1e-6){out.data[to]=red/alpha;out.data[to+1]=green/alpha;out.data[to+2]=blue/alpha;out.data[to+3]=alpha}
        }
      }
    }
    ctx.putImageData(out,x0,y0);invalidateClippingBase(layer);
  }
  refreshClippingMasks();
}
function finishLiquify(e){
  if(!liquifyStroke)return;
  // Cancellation and tool switches have no reliable release coordinates.
  const end=e.type==='pointerup'?point(e):state.last;
  end.pressure=state.last.pressure;
  applyLiquify(state.last,end,true);
}
function clearLiquify(){
  if(liquifyStroke?.raf)cancelAnimationFrame(liquifyStroke.raf);
  liquifyStroke=null;
}
