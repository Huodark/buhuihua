// Compatible local presets from the user-supplied A214 brushset.
// Missing Procreate built-in textures are explicitly marked as approximations.
let procreateBrushError=false;

function pressureCurve(curve,p){
  if(!curve?.length)return p;
  if(p<=curve[0][0])return curve[0][1];
  for(let i=1;i<curve.length;i++){
    const [x,y]=curve[i],[x0,y0]=curve[i-1];
    if(p<=x)return clampBrush(y0+(y-y0)*(p-x0)/Math.max(.00001,x-x0),0,1);
  }
  return curve.at(-1)[1];
}

function procreateBrushDescription(preset){
  const source=preset.compatibility==='original-tip'?'原始笔尖':'近似笔尖';
  const missing=preset.missingGrain?' · 缺少原始纸纹':'';
  return `${source}${missing} · 已转换基础压感，原软件渲染与收尖效果未完整还原`;
}

async function createProcreateTip(preset){
  const canvas=document.createElement('canvas');
  let context;
  if(preset.src){
    const image=await brushImage(preset.src);
    const scale=Math.min(1,1024/Math.max(image.naturalWidth,image.naturalHeight));
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    context=canvas.getContext('2d');
    context.imageSmoothingQuality='high';
    context.drawImage(image,0,0,canvas.width,canvas.height);
    const pixels=context.getImageData(0,0,canvas.width,canvas.height);
    for(let i=0;i<pixels.data.length;i+=4){
      const light=(pixels.data[i]+pixels.data[i+1]+pixels.data[i+2])/3;
      pixels.data[i+3]=(preset.shapeInverted?255-light:light)*pixels.data[i+3]/255;
      pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=0;
    }
    context.putImageData(pixels,0,0);
  }else{
    canvas.width=canvas.height=256;context=canvas.getContext('2d');
    context.translate(128,128);context.fillStyle='#000';
    if(preset.fallbackShape==='calligraphy'){
      context.rotate(-Math.PI/4);
      context.beginPath();context.ellipse(0,0,116,27,0,0,Math.PI*2);context.fill();
    }else{
      context.beginPath();context.ellipse(0,0,122,preset.fallbackShape==='oval'?70:122,0,0,Math.PI*2);context.fill();
      if(['pencil','rough'].includes(preset.fallbackShape)){
        // A stable procedural substitute, never presented as the missing original grain.
        const pixels=context.getImageData(0,0,256,256);let seed=214;
        for(let i=0;i<pixels.data.length;i+=4){
          seed=(Math.imul(seed,1664525)+1013904223)>>>0;
          const random=seed/4294967296;
          const x=(i/4)%256-127.5,y=Math.floor(i/4/256)-127.5;
          const edge=clampBrush((122-Math.hypot(x,y))/8,0,1);
          pixels.data[i+3]*=edge*(preset.fallbackShape==='pencil'?(random<.3?0:.15+random*.65):.45+random*.55);
        }
        context.putImageData(pixels,0,0);
      }
    }
  }
  canvas.isAlphaMask=true;
  return canvas;
}

async function loadProcreateBrushes(){
  procreateBrushError=false;
  try{
    const response=await fetch('./public/brushes/procreate-a214/presets.json');
    if(!response.ok)throw new Error('A214 brush presets unavailable');
    const {brushes}=await response.json();
    brushLibrary.procreate=brushes;
  }catch(error){console.error(error);procreateBrushError=true}
  if(brushSource==='procreate')renderBrushLibrary();
}
