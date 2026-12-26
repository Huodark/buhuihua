// Run with `node tests/browser-regression.cjs`. Uses a local Chromium/Edge installation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const {spawn} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const browserPath = process.env.BROWSER_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const server = http.createServer((req,res) => {
  const file=path.resolve(root,'.'+decodeURIComponent(req.url.split('?')[0]==='/'?'/index.html':req.url.split('?')[0]));
  if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return}
  const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.bmp':'image/bmp'};
  fs.readFile(file,(err,bytes)=>{res.writeHead(err?404:200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});res.end(err?'Missing':bytes)});
});
(async()=>{
  assert.ok(fs.existsSync(browserPath),'Set BROWSER_PATH to a Chromium or Edge executable');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'sai-mini-browser-'));
  const browser=spawn(browserPath,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let ws;
  try {
    let port;
    for(let n=0;n<100;n++){
      try{port=+fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];break}catch{await delay(100)}
    }
    assert.ok(port,'Browser debugging port available');
    const pages=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});
    let id=0;const pending=new Map(),errors=[];
    ws.onmessage=({data})=>{
      const event=JSON.parse(data);
      if(event.id){const callback=pending.get(event.id);pending.delete(event.id);event.error?callback.reject(new Error(JSON.stringify(event.error))):callback.resolve(event.result)}
      if(event.method==='Runtime.exceptionThrown')errors.push(event.params.exceptionDetails);
    };
    const command=(method,params={})=>new Promise((resolve,reject)=>{const request=++id;pending.set(request,{resolve,reject});ws.send(JSON.stringify({id:request,method,params}))});
    const evaluate=async expression=>{
      if(expression.includes("\n")&&!expression.trim().startsWith("(()")) expression=`(async()=>{${expression}})()`;
      const result=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    };
    await command('Runtime.enable');
    await command('Page.enable');
    await command('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await command('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/`});
    for(let n=0;n<100;n++){if(await evaluate('typeof state!=="undefined" && !!state.brushPreset'))break;await delay(100)}
    assert.equal(await evaluate('!!state.brushPreset'),true,'Bundled Photoshop brush loaded');
    console.log('PASS page startup and bundled brushes');
    await evaluate(`window.testAssert=(condition,message)=>{if(!condition)throw new Error(message)};
      window.pen=(type,id,x,y,pressure=.6,extras={})=>{
        const r=$('#canvasWrap').getBoundingClientRect(),z=+$('#canvasWrap').dataset.scale;
        const e=new PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'pen',pointerId:id,
          clientX:r.left+x*z,clientY:r.top+y*z,pressure,button:0,buttons:type==='pointerup'?0:1,...extras});
        $('#stage').dispatchEvent(e);
      };
      window.alphaAt=(x,y)=>state.layers[state.selected].canvas.getContext('2d').getImageData(x,y,1,1).data[3];
    `);
    await evaluate(`
      state.hue=0;setColor();
      const c=$('#colorSquare'),r=c.getBoundingClientRect(),left=r.left,top=r.top,w=r.width,h=r.height;
      updateColorAt({clientX:left+w+100,clientY:top+h/2});
      testAssert(state.color==='#800000','Right overflow clamps to red with half value');
      updateColorAt({clientX:left+w/2,clientY:top-100});
      testAssert(state.color==='#ff8080','Top overflow preserves saturation and sets value to one');
      updateColorAt({clientX:left-100,clientY:top+h/2});
      testAssert(state.color==='#808080','Left overflow selects grayscale edge');
      updateColorAt({clientX:left+w/2,clientY:top+h+100});
      testAssert(state.color==='#000000','Bottom overflow selects black');
      for(const h of [0,60,120,180,240,300]){
        state.hue=h;state.sat=.7;state.val=.6;setColor();
        const image=drawSquare.image;
        const x=97,y=62,pixel=[...image.data.slice((y*c.width+x)*4,(y*c.width+x)*4+3)];
        const hi=Math.round(255*(1-y/(c.height-1))),lo=Math.round(255*(1-y/(c.height-1))*(1-x/(c.width-1)));
        const expected=[[hi,lo,lo],[hi,hi,lo],[lo,hi,lo],[lo,hi,hi],[lo,lo,hi],[hi,lo,hi]][h/60];
        testAssert(pixel.every((v,i)=>v===expected[i]),'Displayed pixel agrees with HSV at hue '+h);
      }
      chooseColor('#63839b');testAssert(state.color==='#63839b','Swatch round trip');
    `);
    console.log('PASS HSV display and nearest-edge color selection');
    const rect=await evaluate(`(()=>{const r=$('#colorSquare').getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height}})()`);
    await command('Input.dispatchMouseEvent',{type:'mousePressed',x:rect.x+rect.w*.7,y:rect.y+rect.h*.4,button:'left',clickCount:1});
    await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:rect.x-50,y:rect.y+rect.h*.6,button:'left',buttons:1});
    await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:rect.x-50,y:rect.y+rect.h*.6,button:'left',clickCount:1});
    assert.equal(await evaluate('state.sat'),0,'Real pointer capture clamps outside rectangle');
    console.log('PASS mouse drag outside palette with actual pointer capture');
    await evaluate(`
      const hard={name:'测试硬边圆',hardness:1,spacing:.15,roundness:1,angle:0,pressureSize:true};
      const soft={...hard,name:'测试柔边圆',hardness:.15};
      await selectBrush(hard);syncSize(24);state.opacity=.83;syncSmooth(21);rememberToolSettings();
      setTool('eraser');await selectBrush(soft);syncSize(47);state.opacity=.39;syncSmooth(76);rememberToolSettings();
      for(let i=0;i<6;i++){
        setTool('brush');testAssert(state.brushPreset===hard&&state.size===24&&state.opacity===.83&&state.smooth===.21,'Independent brush settings');
        testAssert($('#sizeRange').value==='24'&&$('#opacityRange').value==='83','Brush control synchronization');
        setTool('eraser');testAssert(state.brushPreset===soft&&state.size===47&&state.opacity===.39&&state.smooth===.76,'Independent eraser settings');
        testAssert($('#brushSettingsTitle').textContent==='橡皮参数','Eraser title');
      }
      setTool('brush');
      const originalImage=brushImage;let resolveImage;
      brushImage=()=>new Promise(resolve=>resolveImage=resolve);
      const pendingSelect=selectBrush({...soft,name:'异步纹理',src:'test'});
      setTool('eraser');
      const image=document.createElement('canvas');image.width=image.height=8;image.naturalWidth=image.naturalHeight=8;
      resolveImage(image);await pendingSelect;brushImage=originalImage;
      testAssert(state.brushPreset===soft,'Delayed brush load cannot overwrite eraser');
      setTool('brush');testAssert(state.brushName==='异步纹理','Delayed selection saved for brush');
      await selectBrush(hard);syncSize(18);state.opacity=1;syncSmooth(0);
    `);
    console.log('PASS independent tool settings and delayed texture loading');
    const rapid=await evaluate(`(()=>{
      newCanvas();syncSize(12);syncSmooth(30);state.opacity=1;
      const ctx=state.layers[state.selected].canvas.getContext('2d');
      const marks=[];
      for(let row=0;row<6;row++)for(let col=0;col<30;col++){
        const x=40+col*48,y=40+row*80;
        pen('pointerdown',77,x,y,.65);
        pen('pointermove',77,x+12,y+6,.75,{button:-1});
        pen('pointerup',77,x+24,y+12,0);
        marks.push([x,y]);
      }
      const pixels=ctx.getImageData(0,0,state.w,state.h).data;
      const visible=marks.filter(([x,y])=>pixels[(y*state.w+x)*4+3]>0).length;
      testAssert(visible===marks.length,'Every rapid contact visible with same pointer ID');
      testAssert(strokeBytes>0&&strokeBytes<12*1024*1024,'Short strokes have bounded pixel backup');
      const retained=strokeBytes;
      testAssert(state.history.length===35,'Recent short strokes preserved');
      const canvas=ctx.canvas, r=canvas.getBoundingClientRect();
      const move=(x,y,pressure,buttons)=>canvas.dispatchEvent(new PointerEvent('pointermove',{
        bubbles:true,cancelable:true,pointerType:'pen',pointerId:78,button:-1,buttons,pressure,
        clientX:r.left+x*r.width/state.w,clientY:r.top+y*r.height/state.h
      }));
      move(80,730,0,0);move(90,730,.6,2);
      testAssert(!state.drawing,'Hover and barrel button ignored');
      $('#brushName').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'pen',pointerId:78}));
      move(100,730,.7,1);testAssert(!state.drawing,'Control drag ignored');
      pen('pointerup',78,100,730,0);
      move(120,730,.7,1);testAssert(alphaAt(120,730)>0,'Contact movement recovers missing down');
      move(250,730,0,0);
      testAssert(!state.drawing&&alphaAt(200,730)===0,'Hover ends missed up without drawing a tail');
      move(320,730,.6,1);
      pen('pointerup',78,330,730,0);
      testAssert(alphaAt(320,730)>0&&alphaAt(200,730)===0,'Recovered contacts stay separate');
      syncSmooth(0);state.symmetry=true;
      const original=canvas.toDataURL();
      pen('pointerdown',79,12,760,.9);pen('pointermove',79,420,900,.9);pen('pointerup',79,620,1040,0);
      const drawn=canvas.toDataURL();state.symmetry=false;
      testAssert(alphaAt(12,760)>0&&alphaAt(1588,760)>0,'Both sides drawn');
      undo();testAssert(canvas.toDataURL()===original,'Undo restores every crossed and mirrored tile');
      redo();testAssert(canvas.toDataURL()===drawn,'Redo restores every crossed and mirrored tile');
      newCanvas(512,512);testAssert(strokeBytes===0,'New document frees stroke backups');
      return {visible,retainedMiB:retained/1048576};
    })()`);
    console.log('PASS default canvas rapid strokes, pen recovery and mirrored history',rapid);
    const timing=await evaluate(`(()=>{
      newCanvas(512,512);chooseColor('#101010');
      const start=performance.now();
      for(let i=0;i<30;i++){
        const x=35+(i%10)*44,y=45+Math.floor(i/10)*65;
        pen('pointerdown',100+i,x,y,i===0?0:.7);
        testAssert(alphaAt(x,y)>0,'Each received pen contact leaves a mark '+i);
        pen('pointerup',100+i,x+12,y+4,0);
      }
      testAssert(state.history.length===30,'One undo entry per stroke');
      testAssert(state.history.every(e=>e.pixels),'Stroke undo saves pixel patches');
      undo();testAssert(alphaAt(431,175)===0,'Undo removes last stroke');
      redo();testAssert(alphaAt(431,175)>0,'Redo restores last stroke');
      $('#addLayer').click();undo();testAssert(state.layers.length===2,'Structural undo after pixel history');
      undo();testAssert(alphaAt(431,175)===0,'Pixel undo after structural restore');
      redo();redo();testAssert(state.layers.length===3,'Mixed pixel and structural redo');
      return {thirtyStrokesMs:Math.round(performance.now()-start)};
    })()`);
    console.log('PASS 30 rapid strokes, initial zero pressure and mixed undo/redo',timing);
    await evaluate(`
      newCanvas(512,512);syncSize(20);syncSmooth(0);
      const node=state.layers[state.selected].canvas;
      pen('pointerdown',500,100,100,.8);
      for(const id of [701,702])$('#stage').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerId:id,pointerType:'touch',clientX:150,clientY:150,button:0}));
      testAssert(state.drawing&&state.drawPointerId===500&&!state.pinch,'Palm touches cannot cancel active pen');
      pen('pointermove',500,180,100,.8);
      pen('pointerup',500,200,100,0);
      testAssert(alphaAt(150,100)>0,'Palm did not interrupt stroke');
      testAssert(state.layers[state.selected].canvas===node&&node.isConnected,'Stroke end preserves canvas DOM');
      const before=alphaAt(100,100);
      pen('pointerdown',501,300,100,.8);pen('pointerup',500,100,100,0);
      testAssert(state.drawPointerId===501,'Late up from old pointer ignored');
      $('#stage').dispatchEvent(new PointerEvent('lostpointercapture',{bubbles:true,pointerType:'pen',pointerId:500}));
      testAssert(state.drawPointerId===501,'Late capture loss from old pointer ignored');
      pen('pointerup',501,300,100,0);
      testAssert(alphaAt(100,100)===before,'No extra stamp on lift');
      const count=state.history.length;
      for(const type of ['pointerdown','pointermove','pointerup'])$('#stage').dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'touch',pointerId:800,clientX:160,clientY:160,button:0}));
      testAssert(state.history.length===count,'Fingers cannot draw');
    `);
    console.log('PASS palm rejection, pointer lifecycle, canvas stability and finger exclusion');
    const continuous=await evaluate(`
      setTool('brush');
      await selectBrush({name:'连续柔边测试',hardness:0,spacing:.25,roundness:1,angle:0,pressureSize:false});
      newCanvas(800,512);syncSize(70);syncSmooth(13);state.opacity=.65;
      const ctx=state.layers[state.selected].canvas.getContext('2d');
      pen('pointerdown',1001,60,100,.5);
      for(let x=100;x<=740;x+=40){pen('pointermove',1001,x,100,.5);flushStrokePoints()}
      pen('pointerup',1001,740,100,0);
      const values=[];for(let x=120;x<680;x++)values.push(alphaAt(x,100));
      testAssert(Math.min(...values)>150,'Fast soft stroke has no centreline gaps');
      testAssert(Math.max(...values)-Math.min(...values)<=2,'Joins do not create repeated dark dabs');
      const drawn=ctx.canvas.toDataURL();undo();testAssert(alphaAt(300,100)===0,'Continuous stroke undoes');
      redo();testAssert(ctx.canvas.toDataURL()===drawn,'Continuous stroke redoes exactly');
      newCanvas(512,512);syncSize(18);syncSmooth(0);state.opacity=1;
      $('#addLayer').click();const layers=state.layers.length;
      pen('pointerdown',1002,100,100,.7);pen('pointermove',1002,160,100,.7);
      // Missing pointerup must not swallow the first undo click.
      $('[data-action="undo"]').click();
      testAssert(state.layers.length===layers&&alphaAt(130,100)===0,'First click removes only new layer stroke');
      $('[data-action="undo"]').click();testAssert(state.layers.length===layers-1,'Second click removes empty new layer');
      redo();testAssert(state.layers.length===layers&&alphaAt(130,100)===0,'Redo adds empty layer first');
      redo();testAssert(alphaAt(130,100)>0,'Next redo restores stroke');
      newCanvas(512,512);syncSize(2);syncSmooth(0);const hits=[];
      for(let i=0;i<120;i++){
        const x=200+(i%12)*4,y=200+Math.floor(i/12)*4;
        pen('pointerdown',1003,x,y,.6);
        $('#stage').dispatchEvent(new PointerEvent('lostpointercapture',{bubbles:true,pointerId:1003,pointerType:'pen'}));
        pen('pointermove',1003,x+1,y,.7);pen('pointerup',1003,x+1,y,0);
        hits.push(alphaAt(x,y)>0);
      }
      testAssert(hits.every(Boolean),'All dense repeated contacts survive delayed capture loss');
      testAssert(state.history.length===35,'Dense contacts remain independent history entries');
      return {minAlpha:Math.min(...values),maxAlpha:Math.max(...values),denseContacts:hits.length};
    `);
    console.log('PASS continuous soft coverage, new-layer undo clicks and dense contacts',continuous);
    await evaluate(`
      newCanvas(512,512);syncSize(8);syncSmooth(0);
      window.stylusTouch=(type,id,x,y,kind='stylus')=>{
        const rect=$('#canvasWrap').getBoundingClientRect(),z=+$('#canvasWrap').dataset.scale;
        const event=new Event(type,{bubbles:true,cancelable:true});
        Object.defineProperty(event,'changedTouches',{value:[{identifier:id,touchType:kind,force:.6,
          clientX:rect.left+x*z,clientY:rect.top+y*z,target:state.layers[state.selected].canvas}]});
        state.layers[state.selected].canvas.dispatchEvent(event);
      };
      for(let i=0;i<20;i++){
        const x=80+i*12;
        stylusTouch('touchstart',i,x,120);stylusTouch('touchend',i,x,120);
      }
      await new Promise(resolve=>setTimeout(resolve,80));
      testAssert(state.history.length===20,'Touch-only explicit stylus taps each recorded once');
      for(let i=0;i<20;i++)testAssert(alphaAt(80+i*12,120)>0,'Fallback contact visible '+i);
      newCanvas(512,512);
      pen('pointerdown',1004,80,160,.6);stylusTouch('touchstart',70,80,160);
      pen('pointerup',1004,80,160,0);stylusTouch('touchend',70,80,160);
      await new Promise(resolve=>setTimeout(resolve,80));
      testAssert(state.history.length===1,'Native pointer and stylus Touch do not double stamp');
      stylusTouch('touchstart',71,120,160);stylusTouch('touchend',71,120,160);
      await new Promise(resolve=>setTimeout(resolve,80));
      testAssert(state.history.length===2&&alphaAt(120,160)>0,'Touch-only contact after native contact is retained');
      stylusTouch('touchstart',72,160,160,'direct');stylusTouch('touchend',72,160,160,'direct');
      await new Promise(resolve=>setTimeout(resolve,50));
      testAssert(state.history.length===2&&alphaAt(160,160)===0,'Direct finger touch cannot draw');
      pen('pointerdown',1005,200,160,.6);stylusTouch('touchstart',73,200,160);stylusTouch('touchend',73,200,160);
      await new Promise(resolve=>setTimeout(resolve,80));
      testAssert(!state.drawing&&state.history.length===3,'Stylus touchup completes native contact with missing pointerup');
    `);
    console.log('PASS explicit stylus fallback, native event deduplication and finger exclusion');
    const roundEdges=await evaluate(`
      setTool('brush');await selectBrush({name:'柔边压感边缘测试',hardness:0,spacing:.25,roundness:1,angle:0,pressureSize:true});
      newCanvas(1600,1100);syncSize(70);syncSmooth(13);state.opacity=.6;
      const start=performance.now();
      pen('pointerdown',1010,80,80,.1);
      for(let i=1;i<=60;i++){
        pen('pointermove',1010,80+i*20,80+i*10+Math.sin(i/10)*60,.1+.8*Math.sin(i/60*Math.PI));
        flushStrokePoints();
      }
      pen('pointerup',1010,1280,680,0);
      const elapsed=Math.round(performance.now()-start);
      testAssert(alphaAt(400,300)>0,'Curved pressure stroke stays connected');
      const canvas=state.layers[state.selected].canvas,painted=canvas.toDataURL();
      undo();testAssert(alphaAt(400,300)===0,'Pressure stroke undo clears');redo();
      testAssert(canvas.toDataURL()===painted,'Pressure stroke redo exact');
      state.layers[state.selected].alpha=true;chooseColor('#ff0000');
      pen('pointerdown',1011,400,300,.9);pen('pointermove',1011,450,320,.9);pen('pointerup',1011,450,320,0);
      testAssert(alphaAt(470,250)===0,'Round alpha lock keeps transparent pixels');
      undo();testAssert(canvas.toDataURL()===painted,'Alpha lock stroke undoes');
      state.layers[state.selected].alpha=false;
      setTool('eraser');await selectBrush({name:'柔边橡皮测试',hardness:0,spacing:.25,roundness:1,angle:0,pressureSize:false});
      syncSize(70);syncSmooth(0);state.opacity=.5;
      const before=alphaAt(400,300);
      pen('pointerdown',1012,320,300,1);pen('pointermove',1012,500,300,1);pen('pointerup',1012,500,300,0);
      testAssert(alphaAt(400,300)<before,'Soft eraser removes coverage');undo();
      testAssert(canvas.toDataURL()===painted,'Soft eraser undo exact');
      setTool('brush');newCanvas(512,512);syncSize(1);syncSmooth(0);state.opacity=1;
      pen('pointerdown',1013,100,100,.04);pen('pointerup',1013,100,100,0);
      testAssert(alphaAt(100,100)>0,'One-pixel light contact visible at pixel corner');
      return {curvedStrokeMs:elapsed};
    `);
    console.log('PASS pressure curve, soft eraser, alpha lock, tiny contact and large canvas',roundEdges);


    await evaluate(`
      newCanvas(512,512);syncSize(32);syncSmooth(0);chooseColor('#222222');
      const alpha=()=>state.layers[state.selected].canvas.getContext('2d').getImageData(0,0,512,512).data.some((v,i)=>i%4===3&&v);
      const touch=(type,id,x,y)=>$('#stage').dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'touch',pointerId:id,clientX:x,clientY:y,button:0}));
      touch('pointerdown',801,200,200);touch('pointerdown',802,300,200);
      touch('pointermove',802,340,200);
      testAssert(state.zoom>1,'Two fingers can zoom while pen is up');
      testAssert(!alpha(),'Two fingers cannot leave marks');
      touch('pointerup',801,200,200);touch('pointerup',802,340,200);
      pen('pointerdown',900,80,80,.8);pen('pointercancel',900,0,0,0);
      pen('pointerdown',901,160,80,.8);pen('pointerup',901,160,80,0);
      testAssert(alphaAt(80,80)>0&&alphaAt(160,80)>0,'Cancel does not block next pen contact');
      pen('pointerdown',902,240,80,.8);
      $('#stage').dispatchEvent(new PointerEvent('lostpointercapture',{bubbles:true,pointerId:902,pointerType:'pen'}));
      testAssert(state.drawing,'Capture loss preserves active contact until up or next down');
      pen('pointerdown',903,320,80,.8);pen('pointerup',903,320,80,0);
      testAssert(alphaAt(320,80)>0,'Next contact works after lost capture');
      setTool('eraser');await selectBrush({name:'测试橡皮',hardness:1,spacing:.1,roundness:1,angle:0,pressureSize:false});syncSize(40);state.opacity=1;
      pen('pointerdown',904,160,80,1);pen('pointerup',904,160,80,0);
      testAssert(alphaAt(160,80)===0,'Eraser actually erases');
      undo();testAssert(alphaAt(160,80)>0,'Undo eraser restores pixels');
      redo();testAssert(alphaAt(160,80)===0,'Redo eraser clears pixels');
      setTool('brush');
      const old=state.color;
      const c=$('#colorSquare'),r=c.getBoundingClientRect();
      c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerId:990,pointerType:'pen',clientX:r.x+r.width*.6,clientY:r.y+r.height*.4,button:0}));
      const chosen=state.color;
      window.dispatchEvent(new PointerEvent('pointercancel',{pointerId:990,pointerType:'pen',clientX:0,clientY:0}));
      testAssert(state.color===chosen&&colorPointerId===null,'Palette cancellation preserves last chosen color');
    `);
    console.log('PASS touch zoom, cancellation recovery, eraser undo/redo and palette cancellation');
    const smudge=await evaluate(`
      newCanvas(384,384);setTool('brush');syncSize(19);
      const brushOpacity=state.opacity;
      $('[data-tool="smudge"]').click();
      testAssert(!$('#smudgePullControl').hidden&&$('#opacityLabel').textContent==='涂抹强度','Smudge controls visible');
      const layer=state.layers[state.selected],ctx=layer.canvas.getContext('2d');
      ctx.fillStyle='#ff0000';ctx.fillRect(0,0,160,384);
      ctx.fillStyle='#0000ff';ctx.fillRect(160,0,224,240);
      syncSize(64);syncSmooth(0);
      const slider=(id,value)=>{const input=$(id);input.value=value;input.dispatchEvent(new Event('input'))};
      const drag=(y,pressure=1)=>{
        pen('pointerdown',930,60.25,y,pressure);
        pen('pointerup',930,300.25,y,0);
      };
      const pixel=(x,y)=>Array.from(ctx.getImageData(x,y,1,1).data);
      pen('pointerdown',930,160,40,.8);pen('pointerup',930,160,40,0);
      testAssert(state.history.length===0,'A stationary tap leaves no smudge or history');
      drag(40);
      const mixed=pixel(170,40);
      testAssert(mixed[0]>0&&mixed[2]>0&&mixed[1]===0&&mixed[3]===255,'Two colors mix and remain opaque');
      testAssert(pixel(170,72)[0]===0&&pixel(170,65)[0]<mixed[0],'Tip fades out by the perimeter');
      const ramp=Array.from({length:48},(_,i)=>pixel(160+i,40)[0]);
      testAssert(ramp.every(v=>v>0)&&new Set(ramp).size>25,'Fast stroke produces a continuous gradient');
      undo();testAssert(pixel(170,40)[0]===0,'Undo restores blue');
      redo();testAssert(pixel(170,40)[0]===mixed[0],'Redo restores smudge');
      drag(120,.08);
      testAssert(pixel(170,120)[0]<mixed[0],'Light pressure transfers less pigment');
      slider('#opacityRange',85);slider('#smudgePull',80);drag(200);
      testAssert(pixel(190,200)[0]>pixel(190,40)[0],'Strong long pull moves more color');
      slider('#opacityRange',45);slider('#smudgePull',40);drag(278);
      const edge=pixel(170,278);
      testAssert(edge[0]===255&&edge[1]===0&&edge[2]===0&&edge[3]>0&&edge[3]<255,'Transparent edge stays pure red');
      layer.alpha=true;drag(350);
      testAssert(alphaAt(170,350)===0&&alphaAt(159,350)===255,'Alpha lock keeps silhouette');
      setTool('brush');
      testAssert(state.size===19&&state.opacity===brushOpacity&&$('#smudgePullControl').hidden,'Brush unchanged');
      setTool('smudge');testAssert(state.opacity===.45&&state.size===64&&state.smudgePull===.4,'Independent smudge settings');
      setTool('brush');
      return {mixed,edge,gradientLevels:new Set(ramp).size};
    `);
    console.log('PASS smudge gradient, pressure, transparency, alpha lock and undo',smudge);
    const brushPack=await evaluate(`
      await loadProcreateBrushes();
      testAssert(brushLibrary.procreate.length===11,'All A214 brushes load');
      $('[data-brush-source="procreate"]').click();
      testAssert($('#brushList').querySelectorAll('.brush-item').length===11,'All imported brushes are visible');
      const original=brushLibrary.procreate.filter(p=>p.compatibility==='original-tip');
      const approximate=brushLibrary.procreate.filter(p=>p.compatibility==='approximate-tip');
      testAssert(original.length===3&&approximate.length===8,'Missing Procreate tips are identified');
      newCanvas(256,256);
      for(const preset of brushLibrary.procreate){
        await selectBrush(preset);
        testAssert(state.brushPreset===preset,'Selected '+preset.name);
        const tip=preset.tip,tipCtx=tip.getContext('2d');
        const layerCtx=state.layers[state.selected].canvas.getContext('2d');
        layerCtx.clearRect(0,0,256,256);
        pen('pointerdown',944,40,128,.4);pen('pointerup',944,220,128,0);
        testAssert(layerCtx.getImageData(0,0,256,256).data.some((v,i)=>i%4===3&&v),'Visible stroke: '+preset.name);
        if(preset.compatibility!=='original-tip')continue;
        testAssert(tip.isAlphaMask&&tip.width<=1024,'Original tip is converted to a bounded alpha mask');
        testAssert(tipCtx.getImageData(0,0,1,1).data[3]===0,'Original tip has a transparent exterior');
        testAssert(tipCtx.getImageData(tip.width/2,tip.height/2,1,1).data[3]>0,'Original tip has pigment at its centre');
      }
      const pressurePreset=brushLibrary.procreate.find(p=>p.pressureSizeAmount>.5);
      const low=brushPressure(pressurePreset,.15,true).scale,high=brushPressure(pressurePreset,.9,true).scale;
      testAssert(high>low,'Imported pressure curve changes brush size');
      await selectBrush(approximate[0]);
      testAssert(state.brushPreset.tip.isAlphaMask&&state.brushPreset.name===approximate[0].name,'Approximate tip is usable');
      return {count:brushLibrary.procreate.length,original:original.length,approximate:approximate.length};
    `);
    console.log('PASS imported A214 brushes and pressure mapping',brushPack);
    const jpeg=await evaluate(`
      const originalDownload=window.download;
      newCanvas(128,128,'JPEG 测试');
      state.layers[0].visible=false;
      const ctx=state.layers[state.selected].canvas.getContext('2d');
      ctx.fillStyle='#ea3745';ctx.fillRect(0,0,64,128);
      window.jpegResult=null;
      window.download=(blob,name)=>{window.jpegResult={type:blob.type,name,url:URL.createObjectURL(blob)}};
      $('[data-action="save"]').click();
      testAssert($('#saveDialog').open&&$('#saveLayeredProject'),'Save menu opens with project option');
      const link=$('#saveDialog [data-export="jpeg"]');
      testAssert(!!link,'JPEG action appears inside Save menu');
      link.click();
      for(let i=0;i<100&&!window.jpegResult;i++)await new Promise(resolve=>setTimeout(resolve,20));
      testAssert(window.jpegResult&&!$('#saveDialog').open,'JPEG button starts export and dismisses Save menu');
      const response=await fetch(window.jpegResult.url),blob=await response.blob();
      const image=await createImageBitmap(blob),sample=document.createElement('canvas');sample.width=sample.height=128;
      const sampleCtx=sample.getContext('2d');sampleCtx.drawImage(image,0,0);
      const white=[...sampleCtx.getImageData(96,64,1,1).data];
      const red=sampleCtx.getImageData(32,64,1,1).data;
      testAssert(image.width===128&&image.height===128&&red[0]>210&&red[1]<80,'JPEG keeps artwork at full resolution');
      testAssert(!state.layers[0].visible&&alphaAt(96,64)===0,'Canvas transparency is unchanged');
      image.close();URL.revokeObjectURL(window.jpegResult.url);
      let project;
      window.download=(blob,name)=>{project={blob,name}};
      $('[data-action="save"]').click();$('#saveLayeredProject').click();
      window.download=originalDownload;
      testAssert(project.name.endsWith('.moyu')&&JSON.parse(await project.blob.text()).layers.length===2,'Layered project remains available');
      testAssert(window.jpegResult.type==='image/jpeg'&&window.jpegResult.name.endsWith('.jpeg'),'JPEG is exported with JPEG MIME');
      testAssert(white[0]>245&&white[1]>245&&white[2]>245&&white[3]===255,'Transparent canvas exports on white background');
      testAssert(state.name==='JPEG 测试'&&state.history.length===0,'JPEG export leaves project and history unchanged');
      return {type:window.jpegResult.type,name:window.jpegResult.name,white};
    `);
    console.log('PASS save menu and opaque-white JPEG export',jpeg);
    const drawingRect=await evaluate(`(()=>{newCanvas(512,512);syncSize(24);const r=$('#canvasWrap').getBoundingClientRect();return{x:r.x+100,y:r.y+100}})()`);
    await command('Input.dispatchMouseEvent',{type:'mousePressed',x:drawingRect.x,y:drawingRect.y,button:'left',clickCount:1});
    await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:drawingRect.x,y:drawingRect.y,button:'left',clickCount:1});
    assert.equal(await evaluate('state.history.length===1'),true,'Actual mouse click draws a stroke');
    console.log('PASS actual mouse drawing');

    await evaluate(`
      $('#showCursor').click();testAssert(!state.showCursor&&getComputedStyle(state.layers[state.selected].canvas).cursor==='none','Cursor hides');
      testAssert(localStorage.getItem('sai-mini-show-cursor')==='false','Cursor preference persists');
    `);
    await command('Page.reload');await delay(600);
    assert.equal(await evaluate("state.showCursor===false && $('#showCursor').checked===false"),true,'Cursor preference restored');
    await evaluate(`$('#showCursor').click()`);
    assert.equal(await evaluate(`state.showCursor&&getComputedStyle(state.layers[state.selected].canvas).cursor==='crosshair'`),true,'Cursor restores');
    await evaluate(`
      window.testAssert=(value,label)=>{if(!value)throw new Error(label)};
      window.moveLayer=(dx,dy,type='mouse',withMove=true)=>{
        setTool('move');const r=$('#canvasWrap').getBoundingClientRect(),z=+$('#canvasWrap').dataset.scale;
        const x=r.left+r.width/2,y=r.top+r.height/2;
        const fire=(eventType,cx,cy)=>$('#stage').dispatchEvent(new PointerEvent(eventType,{
          bubbles:true,cancelable:true,pointerType:type,pointerId:171,clientX:cx,clientY:cy,
          button:0,buttons:eventType==='pointerup'?0:1,pressure:eventType==='pointerup'?0:.6
        }));
        fire('pointerdown',x,y);if(withMove)fire('pointermove',x+dx*z,y+dy*z);fire('pointerup',x+dx*z,y+dy*z);
      };
      window.pixels=()=>[...state.layers[state.selected].canvas.getContext('2d').getImageData(0,0,state.w,state.h).data];
      window.at=(x,y)=>[...state.layers[state.selected].canvas.getContext('2d').getImageData(x,y,1,1).data];
      window.seed=()=>{
        newCanvas(256,192,'move-check');
        const ctx=state.layers[state.selected].canvas.getContext('2d');
        ctx.fillStyle='red';ctx.fillRect(0,0,30,30);ctx.fillRect(220,160,36,32);
        ctx.fillStyle='rgba(0,0,255,.5)';ctx.fillRect(100,80,50,50);
        return pixels();
      };
    `);
    for(const [dx,dy] of [[300,0],[-300,0],[0,250],[0,-250],[137,-131],[-1000000,1000000]]){
      const result=await evaluate(`
const before=seed();moveLayer(${dx},${dy});const tiles=state.layers[state.selected].content.tiles.size;moveLayer(${-dx},${-dy});return {equal:JSON.stringify(before)===JSON.stringify(pixels()),tiles,offset:[state.layers[state.selected].content.x,state.layers[state.selected].content.y]}`);
      assert.equal(result.equal,true,'Round trip '+[dx,dy]);assert.deepEqual(result.offset,[0,0]);assert.ok(result.tiles<=6,'Sparse storage does not expand with travel distance');
    }
    console.log('PASS all four edges, diagonal, million-pixel move and lossless return');
    await evaluate(`seed();state.zoom=1.7;applyView();moveLayer(15,-21,'pen',false);testAssert(state.layers[state.selected].content.x===15&&state.layers[state.selected].content.y===-21,'Zoomed pen down/up commits final position');moveLayer(-15,21,'pen');testAssert(at(5,5)[0]===255,'Pen moves content back');`);
    console.log('PASS document-space movement at zoom and quick pen down/up');
    await evaluate(`
      seed();moveLayer(100,0);setTool('brush');
      await selectBrush({name:'Solid',hardness:1,spacing:.1,roundness:1,angle:0,pressureSize:false});
      syncSize(10);syncSmooth(0);state.opacity=1;chooseColor('#00ff00');
      const r=$('#canvasWrap').getBoundingClientRect(),z=+$('#canvasWrap').dataset.scale;
      for(const type of ['pointerdown','pointerup'])$('#stage').dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'mouse',pointerId:172,clientX:r.left+150*z,clientY:r.top+50*z,button:0,buttons:type==='pointerup'?0:1}));
      moveLayer(-100,0);
      testAssert(at(230,170)[0]===255,'Hidden red pixels return after painting');
      testAssert(at(50,50)[1]===255,'New paint moves with layer');
      undo();testAssert(at(150,50)[1]===255&&at(230,170)[3]===0,'Undo movement restores view');
      undo();testAssert(at(150,50)[3]===0,'Undo painting on translated layer');
      redo();redo();testAssert(at(230,170)[0]===255&&at(50,50)[1]===255,'Redo preserves hidden and edited pixels');
    `);
    console.log('PASS painting while shifted, movement undo/redo and pixel undo/redo');
    await evaluate(`seed();moveLayer(-120,-80);const ctx=state.layers[state.selected].canvas.getContext('2d');ctx.clearRect(0,0,256,192);moveLayer(120,80);testAssert(at(5,5)[0]===255,'Erasing viewport keeps offscreen pixels');testAssert(at(230,170)[3]===0,'Erasing viewport remains erased');`);
    console.log('PASS clear/erase visible portion preserves only offscreen data');
    await evaluate(`
      seed();moveLayer(400,-300);
      window.originalDownload=download;download=blob=>window.savedProject=blob;saveProject();download=originalDownload;
      window.payload=JSON.parse(await savedProject.text());
      testAssert(payload.version===2&&payload.layers.at(-1).content.tiles.length>0,'Saved project includes hidden tiles');
      newCanvas(64,64);await loadProjectDocument(payload);
      testAssert(at(5,5)[3]===0,'Saved fully shifted view restores');
      moveLayer(-400,300);testAssert(at(5,5)[0]===255&&at(230,170)[0]===255,'Saved hidden pixels move back');
    `);
    console.log('PASS project save/reopen preserves fully offscreen layer');
    await evaluate(`
      seed();moveLayer(100,0);$('#duplicateLayer').click();
      testAssert(state.layers.length===3,'Duplicate created');
      const ctx=state.layers[state.selected].canvas.getContext('2d');ctx.fillStyle='#00ff00';ctx.fillRect(150,50,10,10);
      moveLayer(-100,0);testAssert(at(230,170)[0]===255&&at(55,55)[1]===255,'Duplicate has hidden data and own edits');
      state.selected=1;moveLayer(-100,0);testAssert(at(230,170)[0]===255&&at(55,55)[3]===0,'Original unaffected by duplicate edit');
    `);
    console.log('PASS duplicate preserves hidden tiles with independent edits');
    await evaluate(`
      const oldPng=state.layers[1].canvas.toDataURL();
      await loadProjectDocument({format:'MOYU',version:1,width:256,height:192,name:'legacy',layers:[{name:'old',visible:true,opacity:1,blend:'source-over',png:oldPng}]});
      testAssert(at(230,170)[0]===255&&!state.layers[0].content,'Legacy project loads');
      moveLayer(300,0);moveLayer(-300,0);testAssert(at(230,170)[0]===255,'Legacy layer becomes non-destructive');
      window.importedReady=false;newCanvas(64,64);
      importFile(new File([JSON.stringify(payload)],'hidden.moyu',{type:'application/json'}));
    `);
    for(let n=0;n<100;n++){if(await evaluate(`state.name==='move-check'&&state.layers.at(-1).content?.x===400`))break;await delay(50)}
    assert.equal(await evaluate(`state.name==='move-check'&&state.layers.at(-1).content?.x===400`),true,'File import completes with hidden tiles');
    await evaluate(`moveLayer(-400,300);testAssert(at(230,170)[0]===255,'File import retains hidden pixels');`);
    await evaluate(`
      seed();const ctx=state.layers[state.selected].canvas.getContext('2d');
      const gradient=ctx.createLinearGradient(0,0,256,192);gradient.addColorStop(0,'rgba(12,60,250,.05)');gradient.addColorStop(1,'rgba(230,80,12,.95)');ctx.fillStyle=gradient;ctx.fillRect(10,10,236,172);
      const before=pixels();for(let i=0;i<5;i++){moveLayer(91,-81);moveLayer(-91,81)}
      testAssert(JSON.stringify(before)===JSON.stringify(pixels()),'Repeated moves retain semi-transparent pixels exactly');
      seed();moveLayer(300,0);setTool('crop');
      const r=$('#canvasWrap').getBoundingClientRect(),z=+$('#canvasWrap').dataset.scale;
      for(const type of ['pointerdown','pointerup'])$('#stage').dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'mouse',pointerId:173,clientX:r.left+(type==='pointerdown'?0:128)*z,clientY:r.top+(type==='pointerdown'?0:128)*z,button:0,buttons:type==='pointerdown'?1:0}));
      testAssert(state.w===128&&!state.layers[state.selected].content,'Explicit crop keeps existing destructive behavior');
      undo();testAssert(state.w===256&&state.layers[state.selected].content.x===300,'Undo crop restores full layer content');
      moveLayer(-300,0);testAssert(at(230,170)[0]===255,'Hidden data restored after crop undo');
    `);
    console.log('PASS layer moves across canvas edges, zoom, edits, undo/redo, duplicate, MOYU round trip, legacy import and crop undo');
    await evaluate(`
      window.clipPixel=(canvas,x,y)=>[...canvas.getContext('2d').getImageData(x,y,1,1).data];
      window.clipSetup=()=>{
        newCanvas(256,192,'剪辑检查');state.layers[0].visible=false;
        const base=state.layers[1];base.name='底色';
        const ctx=base.canvas.getContext('2d');ctx.fillStyle='#ff0000';ctx.fillRect(32,32,96,112);
        state.layers.push(mkLayer('剪辑上色'));state.selected=2;renderLayers();syncLayerControls();
        return {base,top:state.layers[2]};
      };
      const {base,top}=clipSetup();top.canvas.getContext('2d').fillStyle='#0000ff';top.canvas.getContext('2d').fillRect(0,0,256,192);
      $('#clippingToggle').click();
      testAssert(top.clip&&$('#clippingToggle').getAttribute('aria-pressed')==='true','Clipping button activates');
      testAssert(clipPixel(composite(),50,60)[2]===255&&clipPixel(composite(),200,60)[3]===0,'Only overlap displays');
      testAssert(clipPixel(top.canvas,200,60)[3]===255,'Off-mask raw paint stays intact');
      testAssert(top.canvas.isConnected&&getComputedStyle(top.canvas).display==='none','Editable source remains attached and hidden');
      testAssert($('#canvasStack .clipping-surface')&&clipPixel($('#canvasStack .clipping-surface'),200,60)[3]===0,'Visible preview is clipped');
      undo();testAssert(!state.layers[2].clip&&clipPixel(composite(),200,60)[2]===255,'Undo toggle restores full painting');
      redo();testAssert(state.layers[2].clip&&clipPixel(composite(),200,60)[3]===0,'Redo toggle reapplies masking');
      $('#clippingToggle').click();testAssert(clipPixel(composite(),200,60)[2]===255,'Disable reveals retained data');
      $('#clippingToggle').click();
      state.selected=0;syncLayerControls();testAssert($('#clippingToggle').disabled,'Bottom layer cannot activate clipping');
      state.selected=2;moveLayer(30,0);testAssert(clipPixel(composite(),200,60)[3]===0,'Mask movement remains clipped');
      state.selected=1;moveLayer(80,0);testAssert(clipPixel(composite(),50,60)[3]===0&&clipPixel(composite(),150,60)[2]===255,'Base movement updates clipping');
      undo();testAssert(clipPixel(composite(),50,60)[2]===255,'Base move undo updates preview');
      const run=$('#canvasStack .clipping-surface');testAssert(clipPixel(run,50,60)[2]===255,'Displayed pixels follow undo');
      state.layers[1].visible=false;renderLayers();testAssert(clipPixel(composite(),50,60)[3]===0,'Hidden base hides its clipped stack');
    `);
    console.log('PASS clipping toggle, non-destructive pixels, DOM preview, base movement, visibility and undo/redo');
    await evaluate(`
      const {base,top}=clipSetup();base.canvas.getContext('2d').clearRect(0,0,256,192);
      base.canvas.getContext('2d').fillStyle='rgba(255,0,0,.5)';base.canvas.getContext('2d').fillRect(32,32,96,112);base.opacity=.5;
      top.clip=true;top.canvas.getContext('2d').fillStyle='#0000ff';top.canvas.getContext('2d').fillRect(0,0,256,192);
      const another=mkLayer('第二张剪辑');another.clip=true;another.canvas.getContext('2d').fillStyle='#00ff00';another.canvas.getContext('2d').fillRect(64,0,192,192);state.layers.push(another);renderLayers();
      const inside=clipPixel(composite(),80,60),outside=clipPixel(composite(),200,60);
      testAssert(inside[1]>250&&Math.abs(inside[3]-64)<=1&&outside[3]===0,'Consecutive masks share base and apply alpha exactly once');
      testAssert(clipPixel($('#canvasStack .clipping-surface'),80,60)[3]===128,'Preview stores base alpha once');
      another.visible=false;top.blend='multiply';renderLayers();const mixed=clipPixel(composite(),50,60);
      testAssert(mixed[0]<3&&mixed[1]<3&&mixed[2]<3&&Math.abs(mixed[3]-64)<=1,'Clipped multiply uses base color and alpha');
      base.canvas.getContext('2d').clearRect(0,0,256,192);renderLayers();testAssert(clipPixel(composite(),50,60)[3]===0,'Empty base shows no clipped content');
      top.groupId='different-group';renderLayers();testAssert(clippingBase(2)===null&&clipPixel(composite(),50,60)[2]===255,'Clipping does not cross group boundary');
      top.groupId=null;state.layers=[top];state.selected=0;renderLayers();testAssert(clipPixel(composite(),200,60)[2]===255,'Mask at bottom displays as ordinary layer');
    `);
    console.log('PASS shared base, half-transparent edges, multiply, empty base and group boundaries');
    await evaluate(`
      clipSetup();$('#clippingToggle').click();
      await selectBrush({name:'剪辑测试硬圆',hardness:1,spacing:.2,roundness:1,angle:0,pressureSize:false});
      setTool('brush');syncSize(18);syncSmooth(0);state.opacity=1;chooseColor('#0000ff');
      window.clipPen=(type,id,x,y)=>{
        const r=$('#canvasWrap').getBoundingClientRect(),z=+$('#canvasWrap').dataset.scale;
        $('#stage').dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerId:id,pointerType:'pen',pressure:type==='pointerup'?0:1,button:0,buttons:type==='pointerup'?0:1,clientX:r.left+x*z,clientY:r.top+y*z}));
      };
      clipPen('pointerdown',3100,50,60);clipPen('pointermove',3100,205,60);flushStrokePoints();
      testAssert(clipPixel($('#canvasStack .clipping-surface'),80,60)[2]===255&&clipPixel($('#canvasStack .clipping-surface'),200,60)[3]===0,'Live Pencil stroke clips before up');
      clipPen('pointerup',3100,205,60);testAssert(clipPixel(state.layers[2].canvas,200,60)[3]>0,'Live stroke retains pixels outside base');
      undo();testAssert(clipPixel(composite(),80,60)[0]===255,'Undo paint updates clipping preview');
      redo();testAssert(clipPixel(composite(),80,60)[2]===255,'Redo paint updates clipping preview');
      state.selected=1;setTool('eraser');syncSize(32);state.opacity=1;
      await selectBrush({name:'测试硬橡皮',hardness:1,spacing:.2,roundness:1,angle:0,pressureSize:false});
      clipPen('pointerdown',3101,80,60);clipPen('pointerup',3101,80,60);
      testAssert(clipPixel($('#canvasStack .clipping-surface'),80,60)[3]===0,'Erasing base removes clip coverage immediately');
      undo();testAssert(clipPixel($('#canvasStack .clipping-surface'),80,60)[2]===255,'Undo base eraser restores clipped coverage');
      for(let i=0;i<35;i++){state.selected=2;setTool('brush');clipPen('pointerdown',3200,42+i*2,100);clipPen('pointerup',3200,42+i*2,100)}
      testAssert(!state.drawing,'Rapid clipped strokes complete');
      state.selected=2;$('#duplicateLayer').click();testAssert(state.layers[3].clip,'Duplicate keeps clipping flag');
      const project={format:'MOYU',version:2,width:state.w,height:state.h,name:state.name,layers:state.layers.map(projectLayerData)};
      await loadProjectDocument(JSON.parse(JSON.stringify(project)));
      testAssert(state.layers[2].clip&&state.layers[3].clip&&clipPixel(composite(),200,60)[3]===0,'Saved/reopened engineering preserves clip pixels');
      state.selected=2;$('#clippingToggle').click();testAssert(clipPixel(state.layers[2].canvas,200,60)[3]>0,'Saved raw off-mask pixels remain recoverable');
      $('#clippingToggle').click();
    `);
    console.log('PASS live pen clipping, erasing base, rapid contacts, duplicate and project round trip');
    await evaluate(`
      const {top}=clipSetup();top.canvas.getContext('2d').fillStyle='#0000ff';top.canvas.getContext('2d').fillRect(0,0,256,192);$('#clippingToggle').click();
      const original=download;
      for(const type of ['png','jpeg']){
        let exported;download=blob=>exported=blob;exportImage(type);
        for(let i=0;i<80&&!exported;i++)await new Promise(r=>setTimeout(r,10));
        testAssert(exported?.type==='image/'+type,'Correct clipped image MIME '+type);
        const image=await createImageBitmap(exported),c=document.createElement('canvas');c.width=256;c.height=192;c.getContext('2d').drawImage(image,0,0);image.close();
        const inside=clipPixel(c,50,60),outside=clipPixel(c,200,60);
        testAssert(inside[2]>240&&inside[0]<20,'Exported overlap is blue '+type);
        testAssert(type==='png'?outside[3]===0:outside[0]>245&&outside[1]>245&&outside[2]>245,'Export clips off-mask paint '+type);
      }
      download=original;
      while(state.timelapseCaptureBusy)await new Promise(r=>setTimeout(r,10));
      state.timelapseForcePending=false;state.timelapseFrames=[];captureTimelapseFrame(true);
      while(state.timelapseCaptureBusy)await new Promise(r=>setTimeout(r,10));
      const image=await createImageBitmap(state.timelapseFrames.at(-1)),c=document.createElement('canvas');c.width=256;c.height=192;c.getContext('2d').drawImage(image,0,0);image.close();
      testAssert(clipPixel(c,50,60)[2]>240&&clipPixel(c,200,60)[2]<20,'New timelapse frames use clipped composite');
      setTool('eyedropper');clipPen('pointerdown',3500,50,60);clipPen('pointerup',3500,50,60);testAssert(state.color==='#0000ff','Eyedropper reads clipped composite');
      setTool('brush');renderLayers();
    `);
    console.log('PASS clipping PNG/JPEG exports, timelapse frames and eyedropper');

    const liquifyReport=await evaluate(`
      const L=()=>state.layers[state.selected], bytes=()=>L().canvas.getContext('2d').getImageData(0,0,state.w,state.h).data;
      const same=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
      const event=(type,id,x,y)=>{
        const rect=$('#canvasWrap').getBoundingClientRect(),z=Number($('#canvasWrap').dataset.scale);
        $('#stage').dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'pen',pointerId:id,
          button:0,buttons:type==='pointerup'?0:1,pressure:type==='pointerup'?0:.6,clientX:rect.left+x*z,clientY:rect.top+y*z}));
      };
      const fixture=()=>{
        newCanvas(320,240);setTool('liquify');syncSize(65);$('#liquifyModeSelect').value='push';$('#liquifyScopeSelect').value='layer';
        const ctx=L().canvas.getContext('2d');ctx.fillStyle='#287bce';ctx.fillRect(119,25,3,190);
        ctx.fillStyle='#ed3d37';ctx.fillRect(10,10,8,8);return new Uint8ClampedArray(bytes());
      };
      const drag=(id,parts=1,mode='push',up=true)=>{
        $('#liquifyModeSelect').value=mode;
        event('pointerdown',id,120,120);
        for(let i=1;i<=parts;i++)event('pointermove',id,120+60*i/parts,120);
        if(up)event('pointerup',id,180,120);
      };
      const center=()=>{const p=bytes();let total=0,x=0;for(let y=80;y<160;y++)for(let j=50;j<250;j++){const a=p[(y*320+j)*4+3];total+=a;x+=j*a}return x/total};
      let original=fixture();const before=center(),history=state.history.length;drag(4000);
      const warped=new Uint8ClampedArray(bytes());testAssert(center()>before+10,'Push moves line in stroke direction');
      testAssert(state.history.length===history+1,'One history record per liquify gesture');
      for(let y=80;y<160;y++){
        let visible=false;for(let x=50;x<250;x++)if(warped[(y*320+x)*4+3]>80)visible=true;
        testAssert(visible,'Liquify preserves continuous ink through every scanline');
      }
      for(let y=0;y<240;y++)for(let x=0;x<320;x++){
        const i=(y*320+x)*4;if(warped[i+3]>25&&warped[i+2]>100){
          const tolerance=Math.ceil(255/warped[i+3])+1;
          testAssert(Math.abs(warped[i]-40)<=tolerance&&Math.abs(warped[i+1]-123)<=tolerance&&Math.abs(warped[i+2]-206)<=tolerance,'Transparent edges preserve original ink color within canvas alpha quantization');
        }
        if(x<30||y<30||y>210)for(let c=0;c<4;c++)testAssert(warped[i+c]===original[i+c],'Pixels outside brush remain byte-exact');
      }
      undo();testAssert(same(bytes(),original),'Liquify undo restores exact pixels');redo();testAssert(same(bytes(),warped),'Liquify redo restores exact result');
      fixture();drag(4001,100);const dense=new Uint8ClampedArray(bytes());
      const eventDifference=dense.reduce((m,v,i)=>Math.max(m,Math.abs(v-warped[i])),0);
      testAssert(eventDifference<=1,'Liquify strength independent of pointer event density');
      fixture();event('pointerdown',4002,120,120);event('pointerup',4002,180,120);
      testAssert(same(bytes(),warped),'Fast down/up without moves processes full final path');
      fixture();event('pointerdown',4003,120,120);event('pointermove',4003,180,120);event('pointercancel',4003,0,0);
      testAssert(same(bytes(),warped),'Cancellation uses last real contact without warping toward zero');
      fixture();drag(4004,8,'push',false);setTool('brush');testAssert(same(bytes(),warped)&&!liquifyStroke,'Tool switch flushes deformation and releases gesture');
      fixture();const noMove=state.history.length;event('pointerdown',4005,120,120);event('pointerup',4005,120,120);
      testAssert(state.history.length===noMove,'Stationary push does not consume undo');
      const radial=(mode,id)=>{
        fixture();const ctx=L().canvas.getContext('2d');ctx.clearRect(0,0,320,240);
        ctx.strokeStyle='#287bce';ctx.lineWidth=3;ctx.beginPath();ctx.arc(150,120,25,0,Math.PI*2);ctx.stroke();
        $('#liquifyModeSelect').value=mode;event('pointerdown',id,149,120);
        for(let i=0;i<24;i++){const x=i%2?149:151;event('pointermove',id,x,120)}
        event('pointerup',id,149,120);let sum=0,total=0;const p=bytes();
        for(let y=50;y<190;y++)for(let x=80;x<220;x++){const a=p[(y*320+x)*4+3];sum+=Math.hypot(x-150,y-120)*a;total+=a}return sum/total;
      };
      const expanded=radial('pull',4006),compressed=radial('compress',4007);
      testAssert(expanded>28&&compressed<23,'Stretch expands radially and compression contracts radially: '+expanded+', '+compressed);
      fixture();const base=L();base.groupId='liquify-test';base.groupName='Liquify test';
      const second=mkLayer('Second group layer');second.groupId=base.groupId;second.groupName=base.groupName;
      second.canvas.getContext('2d').drawImage(base.canvas,0,0);state.layers.push(second);state.selected=2;renderLayers();
      $('#liquifyScopeSelect').value='group';drag(4008,5);
      testAssert(same(base.canvas.getContext('2d').getImageData(0,0,320,240).data,bytes()),'Group members receive identical deformation field');
      testAssert(same(bytes(),warped),'Group mode matches single layer transformation');
      const payload={format:'MOYU',version:2,width:320,height:240,name:'Liquify',layers:state.layers.map(projectLayerData)};
      await loadProjectDocument(payload);testAssert(state.layers.length===3&&L().groupId==='liquify-test'&&same(bytes(),warped),'Project roundtrip retains group and liquified pixels');
      original=fixture();const clipped=mkLayer('Clipped color');clipped.clip=true;clipped.canvas.getContext('2d').fillStyle='#00cc66';clipped.canvas.getContext('2d').fillRect(0,0,320,240);
      state.layers.push(clipped);renderLayers();drag(4009,5);
      const flat=composite().getContext('2d').getImageData(0,0,320,240).data,pixels=bytes();
      let checked=0;for(let y=80;y<160;y++)for(let x=130;x<190;x++)if(pixels[(y*320+x)*4+3]>230){
        const i=(y*320+x)*4,a=pixels[i+3]/255;testAssert(Math.abs(flat[i]-(255-pixels[i+3]))<=2&&Math.abs(flat[i+1]-(204*a+255*(1-a)))<=2,'Clipping composite follows liquified base immediately');checked++;
      }
      testAssert(checked>20,'Clipping test observes displaced opaque ink');
      fixture();const edge=L().canvas.getContext('2d');edge.fillStyle='#287bce';edge.fillRect(0,0,320,240);
      event('pointerdown',4010,2,2);event('pointermove',4010,45,2);event('pointerup',4010,45,2);
      testAssert(bytes().every(Number.isFinite),'Canvas-edge sampling produces finite pixels');

      fixture();drag(4011,4,'push',false);flushLiquify();
      testAssert(!same(bytes(),original)&&state.drawing,'Liquify preview is visible before pen lift');
      event('pointerup',4011,180,120);undo();testAssert(same(bytes(),original),'Preview remains one undoable gesture');
      fixture();drag(4012,4,'push',false);
      const hoverRect=$('#canvasWrap').getBoundingClientRect(),hoverScale=Number($('#canvasWrap').dataset.scale);
      $('#stage').dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerType:'pen',pointerId:4012,buttons:0,pressure:0,
        clientX:hoverRect.left+40*hoverScale,clientY:hoverRect.top+40*hoverScale}));
      testAssert(!state.drawing&&same(bytes(),warped),'Lost pen-up finishes on hover without drawing to hover position');
      newCanvas(1600,1100);setTool('liquify');syncSize(120);$('#liquifyModeSelect').value='push';
      const performanceCtx=L().canvas.getContext('2d');performanceCtx.fillStyle='#287bce';performanceCtx.fillRect(700,100,4,900);
      const started=performance.now();event('pointerdown',4013,700,500);
      for(let i=1;i<=12;i++){event('pointermove',4013,700+i*10,500+i*3);flushLiquify()}
      event('pointerup',4013,820,536);
      const desktopPreviewMs=Math.round(performance.now()-started);
      testAssert(!state.drawing&&!liquifyStroke,'Default-sized document releases liquify resources after pen lift');
      return {eventDifference,expanded,compressed,desktopPreviewMs};

    `);
    console.log('PASS liquify continuous ink, premultiplied alpha, event density, release/cancel, undo, groups, project and clipping',liquifyReport);


    if(process.env.LIQUIFY_PREVIEW_PATH){
      const preview=await evaluate(`
        newCanvas(500,360);setTool('liquify');syncSize(95);
        const layer=state.layers[state.selected],ctx=layer.canvas.getContext('2d');
        ctx.strokeStyle='#287bce';ctx.lineWidth=2;
        for(let x=25;x<500;x+=20){ctx.beginPath();ctx.moveTo(x,20);ctx.lineTo(x,340);ctx.stroke()}
        for(let y=20;y<360;y+=20){ctx.beginPath();ctx.moveTo(25,y);ctx.lineTo(475,y);ctx.stroke()}
        ctx.strokeStyle='#ed3d37';ctx.lineWidth=5;ctx.beginPath();ctx.arc(250,180,65,0,Math.PI*2);ctx.stroke();
        const output=document.createElement('canvas');output.width=1040;output.height=410;
        const paint=output.getContext('2d');paint.fillStyle='#ffffff';paint.fillRect(0,0,1040,410);
        paint.fillStyle='#222222';paint.font='18px sans-serif';paint.fillText('Before',20,26);paint.fillText('After push',540,26);
        paint.drawImage(layer.canvas,10,40);
        const r=$('#canvasWrap').getBoundingClientRect(),z=Number($('#canvasWrap').dataset.scale);
        const event=(type,x,y)=>$('#stage').dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerType:'pen',pointerId:4100,button:0,buttons:type==='pointerup'?0:1,pressure:.6,clientX:r.left+x*z,clientY:r.top+y*z}));
        event('pointerdown',230,180);event('pointermove',330,210);event('pointerup',330,210);
        paint.drawImage(layer.canvas,530,40);return output.toDataURL('image/png');
      `);
      fs.writeFileSync(process.env.LIQUIFY_PREVIEW_PATH,Buffer.from(preview.split(',')[1],'base64'));
    }

    assert.deepEqual(errors,[],'No browser runtime exceptions');
    console.log('PASS cursor visibility and persistence; no runtime exceptions');
    if(process.env.STROKE_PREVIEW_PATH){
      const preview=await evaluate(`
        const pen=(type,id,x,y,pressure)=>{
          const r=$('#canvasWrap').getBoundingClientRect(),z=+$('#canvasWrap').dataset.scale;
          $('#stage').dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerId:id,
            pointerType:'pen',button:0,buttons:type==='pointerup'?0:1,pressure,clientX:r.left+x*z,clientY:r.top+y*z}));
        };
        newCanvas(1000,700);setTool('brush');chooseColor('#303934');
        await selectBrush({name:'柔边圆',hardness:0,spacing:.25,roundness:1,angle:0,pressureSize:false});
        syncSize(70);syncSmooth(13);state.opacity=.85;
        pen('pointerdown',2000,90,90,.7);
        for(let i=1;i<=18;i++)pen('pointermove',2000,90+i*44,90+350*Math.sin(i/18*Math.PI/2),.7);
        pen('pointerup',2000,882,440,0);
        state.opacity=.35;
        pen('pointerdown',2001,90,540,.7);pen('pointermove',2001,900,540,.7);pen('pointerup',2001,900,540,0);
        syncSize(8);state.opacity=1;
        for(let i=0;i<45;i++){const x=90+i*18;pen('pointerdown',2002,x,630,.5);pen('pointerup',2002,x,630,0)}
        return composite().toDataURL('image/png');
      `);
      fs.writeFileSync(process.env.STROKE_PREVIEW_PATH,Buffer.from(preview.split(',')[1],'base64'));
    }
    if(process.env.SCREENSHOT_PATH){
      const shot=await command('Page.captureScreenshot',{format:'png'});
      fs.writeFileSync(process.env.SCREENSHOT_PATH,Buffer.from(shot.data,'base64'));
    }
  } finally {
    ws?.close();browser.kill();server.close();
    // Delete only the exact, newly-created temporary browser profile.
    await delay(500);
    if(path.dirname(profile)===os.tmpdir()&&path.basename(profile).startsWith('sai-mini-browser-')){
      try{fs.rmSync(profile,{recursive:true,force:true})}catch{}
    }
  }
})().catch(error=>{console.error(error);server.close();process.exitCode=1});
