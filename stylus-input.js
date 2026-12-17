// Safari may expose an explicit stylus Touch even when a short Pointer contact is
// incomplete. Wait briefly for native Pointer input and deduplicate the two paths.
const stylusTouches=new Map();
let lastNativeContact=null;
function stylusEvent(type,touch,timeStamp){
  return {type,pointerId:-100000-touch.identifier,pointerType:'pen',button:0,
    buttons:type==='pointerup'||type==='pointercancel'?0:1,
    pressure:Number.isFinite(touch.force)&&touch.force>0?touch.force:.2,
    clientX:touch.clientX,clientY:touch.clientY,timeStamp,
    currentTarget:$('#stage'),target:$('#canvasStack'),stylusFallback:true,preventDefault(){}};
}
function nativeStylusDown(e){
  if(e.pointerType!=='pen'||e.stylusFallback)return false;
  lastNativeContact={id:e.pointerId,time:e.timeStamp,x:e.clientX,y:e.clientY};
  let adopted=false;
  for(const contact of stylusTouches.values()){
    if(contact.native||Math.abs(contact.first.timeStamp-e.timeStamp)>40||
        Math.hypot(contact.first.clientX-e.clientX,contact.first.clientY-e.clientY)>24)continue;
    contact.native=lastNativeContact;
    if(contact.started&&state.drawing&&state.drawPointerId===contact.id){
      state.drawPointerId=e.pointerId;state.strokeStartTime=e.timeStamp;adopted=true;
    }
    break;
  }
  return adopted;
}
function initStylusFallback(){
  const stage=$('#stage');
  function receive(e){
    for(const touch of e.changedTouches){
      // 'direct' fingers and unclassified touch devices never enter the ink path.
      if(touch.touchType!=='stylus')continue;
      e.preventDefault();
      let contact=stylusTouches.get(touch.identifier);
      if(e.type==='touchstart'){
        if(touch.target?.closest('button,input,select,a')||!stage.contains(touch.target))continue;
        const first=stylusEvent('pointerdown',touch,e.timeStamp);
        const native=lastNativeContact&&!lastNativeContact.ended&&Math.abs(lastNativeContact.time-e.timeStamp)<40&&
          Math.hypot(lastNativeContact.x-touch.clientX,lastNativeContact.y-touch.clientY)<24?lastNativeContact:null;
        contact={id:first.pointerId,first,native,events:[first],started:false,ended:false};
        stylusTouches.set(touch.identifier,contact);
        // Native pointerdown normally arrives in the same event turn.
        setTimeout(()=>drain(contact),24);
      }else if(contact){
        const type=e.type==='touchmove'?'pointermove':e.type==='touchend'?'pointerup':'pointercancel';
        contact.events.push(stylusEvent(type,touch,e.timeStamp));
        if(type!=='pointermove')contact.ended=true;
        if(contact.started)drain(contact);
        else if(contact.ended)setTimeout(()=>drain(contact),24);
      }
    }
  }
  function drain(contact){
    if(contact.native){
      // A native contact may have lost only its up. End that exact contact once.
      if(contact.ended&&state.drawing&&state.drawPointerId===contact.native.id&&
          state.strokeStartTime===contact.native.time){
        const end=contact.events.at(-1);
        pointerUp({...end,pointerId:contact.native.id});
      }
      contact.events.length=0;
    }else{
      for(const sample of contact.events){
        if(sample.type==='pointerdown'){
          pointerDown(sample);contact.started=true;
        }else if(sample.type==='pointermove')pointerMove(sample);
        else pointerUp(sample);
      }
      contact.events.length=0;
    }
    if(contact.ended&&stylusTouches.get(-100000-contact.id)===contact)stylusTouches.delete(-100000-contact.id);
  }
  stage.addEventListener('touchstart',receive,{passive:false});
  window.addEventListener('touchmove',receive,{passive:false});
  window.addEventListener('touchend',receive,{passive:false});
  window.addEventListener('touchcancel',receive,{passive:false});
}
