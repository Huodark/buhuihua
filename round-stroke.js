// Continuous coverage for computed round/elliptical tips. Each pixel keeps the
// strongest coverage of this stroke, so joins never accumulate dark stamp rings.
let roundStroke=null;
function beginRoundStroke(ctx,p){
  const value=parseInt(state.color.slice(1),16),shape=state.brushPreset;
  roundStroke={ctx,tiles:new Map(),dirty:new Set(),input:p,tip:p,
    angle:shape?.angle||0,roundness:Math.max(.01,Math.min(1,shape?.roundness??1)),
    hardness:Math.max(0,Math.min(1,state.brushHardness)),opacity:state.opacity,
    color:[value>>16,(value>>8)&255,value&255],erase:state.tool==='eraser',
    locked:state.layers[state.selected].alpha,mirror:state.symmetry};
  coverRoundSegment(p,p);flushRoundStroke();
}
function roundPoint(p){
  const {scale,alpha}=brushPressure(state.brushPreset,p.pressure,ePressure);
  return {...p,radius:Math.max(1,state.size*scale)/2,alpha};
}
function coverRoundSegment(start,end){
  coverRoundSide(roundPoint(start),roundPoint(end));
  if(roundStroke.mirror)coverRoundSide(roundPoint({...start,x:state.w-start.x}),roundPoint({...end,x:state.w-end.x}));
}
function coverRoundSide(a,b){
  const stroke=roundStroke,{ctx,hardness,roundness:q,color,opacity,locked,erase}=stroke;
  const cs=Math.cos(stroke.angle),sn=Math.sin(stroke.angle),dx=b.x-a.x,dy=b.y-a.y;
  const ux=dx*cs+dy*sn,uy=(-dx*sn+dy*cs)/q,length2=ux*ux+uy*uy;
  const dr=b.radius-a.radius,maxR=Math.max(a.radius,b.radius);
  const rx=maxR*Math.hypot(cs,q*sn)+1,ry=maxR*Math.hypot(sn,q*cs)+1;
  const top=Math.max(0,Math.floor(Math.min(a.y,b.y)-ry));
  const bottom=Math.min(state.h,Math.ceil(Math.max(a.y,b.y)+ry));
  for(let y=top;y<bottom;y++){
    let lo=0,hi=1;
    if(Math.abs(dy)>.00001){
      lo=Math.max(0,Math.min((y+.5-ry-a.y)/dy,(y+.5+ry-a.y)/dy));
      hi=Math.min(1,Math.max((y+.5-ry-a.y)/dy,(y+.5+ry-a.y)/dy));
    }
    const left=Math.max(0,Math.floor(Math.min(a.x+dx*lo,a.x+dx*hi)-rx));
    const right=Math.min(state.w,Math.ceil(Math.max(a.x+dx*lo,a.x+dx*hi)+rx));
    for(let x0=left;x0<right;){
      const tx=Math.floor(x0/tileSize)*tileSize,ty=Math.floor(y/tileSize)*tileSize;
      const key=ty*state.w+tx,end=Math.min(right,tx+tileSize);
      let tile=stroke.tiles.get(key);
      if(!tile){
        saveStrokeTiles(ctx,tx+.5,ty+.5,.5);
        const original=strokePatch?.tiles.get(key);
        if(!original)return;
        tile={x:tx,y:ty,original,coverage:new Uint8Array(original.width*original.height),
          image:new ImageData(new Uint8ClampedArray(original.data),original.width,original.height)};
        stroke.tiles.set(key,tile);
      }
      const original=tile.original.data,out=tile.image.data,w=tile.image.width;
      for(let x=x0;x<end;x++){
        const px=x+.5-a.x,py=y+.5-a.y;
        const vx=px*cs+py*sn,vy=(-px*sn+py*cs)/q;
        const dot=vx*ux+vy*uy,dist2=vx*vx+vy*vy;
        const denominator=length2*a.radius+dot*dr;
        let t=length2?Math.max(0,Math.min(1,denominator>0?(dot*a.radius+dist2*dr)/denominator:dot/length2)):0;
        let radius=a.radius+dr*t;
        let ratio2=((vx-ux*t)**2+(vy-uy*t)**2)/(radius*radius);
        // A rapidly expanding tip can contain the smaller end of the segment.
        if(dr){
          const first=dist2/(a.radius*a.radius),last=((vx-ux)**2+(vy-uy)**2)/(b.radius*b.radius);
          if(first<ratio2){t=0;radius=a.radius;ratio2=first}
          if(last<ratio2){t=1;radius=b.radius;ratio2=last}
        }
        const ratio=Math.sqrt(Math.max(0,ratio2));
        // Approximate pixel area at subpixel sizes so a 1 px contact at a pixel
        // corner still paints. Larger soft tips retain their radial falloff.
        const pixelRadius=.5/q;
        const edge=hardness<1?(radius*(1-ratio)+Math.max(0,1-radius*q)*pixelRadius)/
          Math.max(pixelRadius,radius*(1-hardness)):(1-ratio)*radius*q+.5;
        const amount=Math.round(Math.max(0,Math.min(1,edge))*(a.alpha+(b.alpha-a.alpha)*t)*255);
        const index=(y-ty)*w+x-tx,i=index*4;
        if(amount<=tile.coverage[index])continue;
        tile.coverage[index]=amount;
        const paint=amount/255*opacity,base=original[i+3]/255;
        if(erase){
          out[i+3]=Math.round(original[i+3]*(1-paint));
          if(!out[i+3])out[i]=out[i+1]=out[i+2]=0;
        }else if(locked){
          if(!base)continue;
          for(let channel=0;channel<3;channel++)out[i+channel]=original[i+channel]*(1-paint)+color[channel]*paint;
        }else{
          const alpha=paint+base*(1-paint);
          if(!alpha)continue;
          for(let channel=0;channel<3;channel++)out[i+channel]=(color[channel]*paint+original[i+channel]*base*(1-paint))/alpha;
          out[i+3]=alpha*255;
        }
        stroke.dirty.add(key);
      }
      x0=end;
    }
  }
}
function drawContinuousRoundSegment(a,b){
  const stroke=roundStroke;
  if(!state.smooth){coverRoundSegment(a,b);stroke.input=stroke.tip=b;return}
  // Midpoint quadratics round sparse input corners without predicting past the pen.
  const start=stroke.tip,control=stroke.input,end={x:(control.x+b.x)/2,y:(control.y+b.y)/2,pressure:(control.pressure+b.pressure)/2};
  const length=Math.hypot(control.x-start.x,control.y-start.y)+Math.hypot(end.x-control.x,end.y-control.y);
  const steps=Math.max(1,Math.ceil(length/Math.max(1,Math.min(4,state.size*.05))));
  let previous=start;
  for(let i=1;i<=steps;i++){
    const t=i/steps,u=1-t;
    const next={x:u*u*start.x+2*u*t*control.x+t*t*end.x,y:u*u*start.y+2*u*t*control.y+t*t*end.y,
      pressure:u*u*start.pressure+2*u*t*control.pressure+t*t*end.pressure};
    coverRoundSegment(previous,next);previous=next;
  }
  stroke.tip=end;stroke.input=b;
}
function flushRoundStroke(){
  if(!roundStroke)return;
  for(const key of roundStroke.dirty){const tile=roundStroke.tiles.get(key);roundStroke.ctx.putImageData(tile.image,tile.x,tile.y)}
  roundStroke.dirty.clear();
}
function finishRoundStroke(){
  if(!roundStroke)return;
  coverRoundSegment(roundStroke.tip,roundStroke.input);
  flushRoundStroke();roundStroke=null;
}
