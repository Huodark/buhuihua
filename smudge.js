// Smudge carries pigment from the active layer. The brush only supplies coverage.
const softSmudgeBrush={name:'柔边混色圆笔',hardness:.08,angle:0,roundness:1,size:64};
let smudgeStroke=null;
const smudgeMask=document.createElement('canvas');
let cachedSmudgeTip;

function smudgeTip(size,brush){
  if(cachedSmudgeTip?.size===size&&cachedSmudgeTip.brush===brush)return cachedSmudgeTip;
  // Leave a transparent border for bilinear sampling, even for rotated square tips.
  const radius=Math.ceil(size*(brush.tip?Math.SQRT1_2:.5))+1,side=2*radius+1;
  smudgeMask.width=smudgeMask.height=side;
  const ctx=smudgeMask.getContext('2d');
  ctx.translate(side/2,side/2);
  ctx.rotate(brush.angle);
  ctx.scale(brush.flipX?-1:1,(brush.flipY?-1:1)*brush.roundness);
  if(brush.tip){
    const mask=tintedTip(brush.tip,'#ffffff'),scale=size/Math.max(mask.width,mask.height);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(mask,-mask.width*scale/2,-mask.height*scale/2,mask.width*scale,mask.height*scale);
  }else{
    const r=size/2,core=Math.min(.85,brush.hardness*.85);
    const falloff=ctx.createRadialGradient(0,0,core*r,0,0,r);
    for(let i=0;i<=16;i++){
      const t=i/16;
      falloff.addColorStop(t,`rgba(255,255,255,${1-t*t*(3-2*t)})`);
    }
    ctx.fillStyle=falloff;
    ctx.fillRect(-r,-r,size,size);
  }
  const pixels=ctx.getImageData(0,0,side,side).data,mask=new Float32Array(side*side);
  for(let i=0;i<mask.length;i++)mask[i]=pixels[i*4+3]/255;
  return cachedSmudgeTip={size,brush,radius,side,mask,weights:new Float32Array(mask.length)};
}

function startSmudge(p){
  const tip=smudgeTip(Math.max(2,state.size),state.brushPreset);
  smudgeStroke={tip,points:[p],pigment:[null,null],mirror:state.symmetry};
}

function mixSmudgeDab(image,x,y,pressure,tip,ink,locked,mirrored){
  const {radius,side,mask,weights,size}=tip,{width,height,data}=image;
  const left=Math.max(0,Math.ceil(x-radius-.5)),right=Math.min(width,Math.ceil(x+radius-.5));
  const top=Math.max(0,Math.ceil(y-radius-.5)),bottom=Math.min(height,Math.ceil(y+radius-.5));
  // Sample the mask at pixel centres. Keep the fractional offset when clipping at the edge.
  const u=radius+left+.5-x,v=radius+top+.5-y;
  const fx=u-Math.floor(u),fy=v-Math.floor(v);
  let total=0,alphaTotal=0,r=0,g=0,b=0,k=0;
  for(let j=top;j<bottom;j++){
    const row=(Math.floor(v)+j-top)*side;
    let m=row+(mirrored?side-2-Math.floor(u):Math.floor(u));
    for(let i=left;i<right;i++,m+=mirrored?-1:1){
      const f=mirrored?1-fx:fx;
      const w=(mask[m]*(1-f)+mask[m+1]*f)*(1-fy)+(mask[m+side]*(1-f)+mask[m+side+1]*f)*fy;
      weights[k++]=w;
      if(!w)continue;
      const idx=4*(j*width+i),weight=w*w,alpha=weight*data[idx+3];
      total+=weight;alphaTotal+=alpha;
      r+=alpha*data[idx];g+=alpha*data[idx+1];b+=alpha*data[idx+2];
    }
  }
  if(!total)return null;
  // Keep the carried color premultiplied so transparent pixels never introduce black.
  const a=alphaTotal/total;
  r/=total;g/=total;b/=total;
  if(!ink)return {a,r,g,b};
  const strength=state.opacity*(ePressure ? .2+.8*Math.sqrt(clampBrush(pressure,0,1)):1);
  const travel=strokeSpacing()/size;
  const pickup=1-Math.exp(-travel/(.035+state.smudgePull**2*1.5));
  ink.a+=(a-ink.a)*pickup;ink.r+=(r-ink.r)*pickup;
  ink.g+=(g-ink.g)*pickup;ink.b+=(b-ink.b)*pickup;
  const amount=1-Math.exp(-travel*(5+13*strength)*strength);
  k=0;
  for(let j=top;j<bottom;j++)for(let i=left;i<right;i++){
    const t=weights[k++]*amount;
    if(!t)continue;
    const idx=4*(j*width+i),old=data[idx+3];
    if(locked&&!old)continue;
    const keep=old*(1-t),alpha=keep+ink.a*t;
    if(!alpha)continue;
    data[idx]=(data[idx]*keep+ink.r*t)/alpha;
    data[idx+1]=(data[idx+1]*keep+ink.g*t)/alpha;
    data[idx+2]=(data[idx+2]*keep+ink.b*t)/alpha;
    if(!locked)data[idx+3]=alpha;
  }
  return ink;
}

function flushSmudge(ctx){
  const {points,tip,mirror,pigment}=smudgeStroke,locked=state.layers[state.selected].alpha;
  // One bounded read/write per group of nearby samples, even on long, fast strokes.
  for(let start=0;start<points.length;){
    const first=points[start];
    let end=start+1,x0=first.x,x1=x0,y0=first.y,y1=y0;
    while(end<points.length){
      const {x,y}=points[end];
      if(Math.max(x1,x)-Math.min(x0,x)>128||Math.max(y1,y)-Math.min(y0,y)>128)break;
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);end++;
    }
    const top=Math.max(0,Math.floor(y0-tip.radius)),bottom=Math.min(state.h,Math.ceil(y1+tip.radius));
    for(let side=0;side<=(mirror?1:0);side++){
      const left=Math.max(0,Math.floor((side?state.w-x1:x0)-tip.radius));
      const right=Math.min(state.w,Math.ceil((side?state.w-x0:x1)+tip.radius));
      if(right<=left||bottom<=top){pigment[side]=null;continue}
      const image=ctx.getImageData(left,top,right-left,bottom-top);
      let dirty=false;
      for(let i=start;i<end;i++){
        const {x,y,pressure}=points[i],cx=side?state.w-x:x;
        const previous=pigment[side];
        pigment[side]=mixSmudgeDab(image,cx-left,y-top,pressure,tip,previous,locked,side);
        if(previous&&pigment[side]){
          // Back up the original canvas before writing the modified buffer below.
          saveStrokeTiles(ctx,cx,y,tip.radius);
          dirty=true;
        }
      }
      if(dirty)ctx.putImageData(image,left,top);
    }
    start=end;
  }
  points.length=0;
}
