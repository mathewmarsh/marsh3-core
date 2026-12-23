// Canvas-scoped Pointer Events, with a Touch Events fallback for older WebKit.
// All touch contacts are tracked; native page scrolling outside the canvas is untouched.
export function bindCanvasInput(canvas,handlers,{pointer=typeof globalThis.PointerEvent==='function'}={}){
 const {down,move,up,cancel}=handlers;
 const active=new Set(),listeners=[];
 const on=(type,fn,options)=>{canvas.addEventListener(type,fn,options);listeners.push([type,fn,options]);};
 const point=e=>({x:e.clientX,y:e.clientY});
 const event=(id,p,type)=>({id,...p,type});
 if(pointer){
  on('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button!==0)return;if(down(event(e.pointerId,point(e),e.pointerType))===false)return;e.preventDefault();active.add(e.pointerId);try{canvas.setPointerCapture(e.pointerId);}catch{}},{passive:false});
  on('pointermove',e=>{if(!active.has(e.pointerId))return;e.preventDefault();move(event(e.pointerId,point(e),e.pointerType));},{passive:false});
  on('pointerup',e=>{if(!active.delete(e.pointerId))return;e.preventDefault();up(event(e.pointerId,point(e),e.pointerType));},{passive:false});
  const abort=e=>{if(active.delete(e.pointerId))cancel(event(e.pointerId,point(e),e.pointerType));};
  on('pointercancel',abort);on('lostpointercapture',abort);
 }else{
  on('touchstart',e=>{e.preventDefault();for(const t of Array.from(e.changedTouches)){const p=event(t.identifier,point(t),'touch');if(down(p)!==false)active.add(t.identifier);}},{passive:false});
  on('touchmove',e=>{e.preventDefault();for(const t of Array.from(e.changedTouches))if(active.has(t.identifier))move(event(t.identifier,point(t),'touch'));},{passive:false});
  on('touchend',e=>{e.preventDefault();for(const t of Array.from(e.changedTouches))if(active.delete(t.identifier))up(event(t.identifier,point(t),'touch'));},{passive:false});
  on('touchcancel',e=>{e.preventDefault();for(const t of Array.from(e.changedTouches))if(active.delete(t.identifier))cancel(event(t.identifier,point(t),'touch'));},{passive:false});
  on('mousedown',e=>{if(e.button===0&&down(event(-1,point(e),'mouse'))!==false){active.add(-1);e.preventDefault();}});
  on('mousemove',e=>{if(active.has(-1))move(event(-1,point(e),'mouse'));});
  on('mouseup',e=>{if(active.delete(-1))up(event(-1,point(e),'mouse'));});
  on('mouseleave',e=>{if(active.delete(-1))cancel(event(-1,point(e),'mouse'));});
 }
 return {reset(){active.clear();},destroy(){active.clear();for(const [t,f,o] of listeners)canvas.removeEventListener(t,f,o);}};
}
