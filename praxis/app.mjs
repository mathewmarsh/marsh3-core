import {Gesture} from '../synthesis/gestures.mjs';
import {connect} from './client.mjs';
import {DisplayState,RANGES,cellColor,sliceGeometry,cubeGeometry,GeometryCache} from './display.mjs';
import {bindCanvasInput} from './input.mjs';
import {LENGTH,MAX_STEPS,MAX_CELLS} from '../synthesis/lab.mjs';
const $=id=>document.getElementById(id),canvas=$('view'),ctx=canvas.getContext('2d',{alpha:false}),display=new DisplayState(),cache=new GeometryCache(),gesture=new Gesture();
const compactMode=matchMedia('(max-height:500px) and (orientation:landscape)'),fields=['pressure','density','speed'],labels={pulse:'Pressure pulse',collision:'Colliding flows',quiet:'Quiet chamber'};
let client,flight=null,timer=null,running=false,busy=true,tool='inspect',view='slice',selected=null,point=null,zoom=1,panX=0,panY=0,yaw=-.65,pitch=.48,W=1,H=1,drawQueued=false,input,grad,quality=1,fieldIndex=0,stageRect,lastTiming=0,timingCount=0,renderTiming=0;
const set=(id,value)=>{const e=$(id);if(e.textContent!==String(value))e.textContent=value;},status=s=>set('status',s),fmt=(v,n=2)=>v.toFixed(n),depth=()=> (Number($('depth').value)+.5)/128,snap=()=>display.snapshot;
function frame(){const side=compactMode.matches&&W>340?104:0,top=side?42:96,bottom=58;return {x:(W+side)/2,y:(H+top-bottom)/2,base:Math.max(20,Math.min(W-side-32,H-top-bottom)*.96)};}
function rect(f=frame()){const s=f.base*zoom;return {x:f.x-s/2+panX,y:f.y-s/2+panY,s};}
function invalidate(){if(drawQueued)return;drawQueued=true;requestAnimationFrame(()=>{drawQueued=false;draw();});}
function resetContacts(){gesture.reset();input?.reset();stageRect=null;invalidate();}
function pick(p){if(!snap()||view!=='slice')return null;const r=rect(),c=display.at((p.x-r.x)/r.s,1-(p.y-r.y)/r.s,depth());return c?.key??null;}
function draw(){const t=performance.now();ctx.fillStyle=grad||'#14232c';ctx.fillRect(0,0,W,H);if(!snap())return;
 const f=frame(),r=rect(f),key=[display.revision,view,depth(),f.x,f.y,f.base,zoom,panX,panY,yaw,pitch].join('|');
 const geo=cache.get(key,()=>view==='slice'?sliceGeometry(display,depth(),r):cubeGeometry(display,f,yaw,pitch,zoom,panX,panY));
 if(view==='slice'){
  ctx.fillStyle='#0d1920';ctx.fillRect(r.x-2,r.y-2,r.s+4,r.s+4);
  ctx.strokeStyle='#101a2490';ctx.lineWidth=1;
  for(const g of geo){if(g.x+g.s<0||g.y+g.s<0||g.x>W||g.y>H)continue;ctx.fillStyle=cellColor(display.field(g.cell,fieldIndex),fieldIndex);ctx.fillRect(g.x,g.y,g.s+.5,g.s+.5);ctx.strokeRect(g.x,g.y,g.s,g.s);}
  for(const g of geo)if(gesture.keys.has(g.cell.key)||selected===g.cell.key){ctx.strokeStyle=gesture.keys.has(g.cell.key)?'#fff1a9':'#ffffff';ctx.lineWidth=2;ctx.strokeRect(g.x+1,g.y+1,Math.max(0,g.s-2),Math.max(0,g.s-2));}
  ctx.strokeStyle='#90b5bd';ctx.lineWidth=1.5;ctx.strokeRect(r.x,r.y,r.s,r.s);ctx.fillStyle='#b8d1d7';ctx.font='12px system-ui';ctx.fillText('Y',r.x-13,r.y+11);ctx.fillText('X',r.x+r.s-8,r.y+r.s+15);
 }else{
  ctx.strokeStyle='#14222c99';ctx.lineWidth=.8;
  for(const g of geo){const p=g.points;ctx.beginPath();ctx.moveTo(p[0][0],p[0][1]);for(let i=1;i<4;i++)ctx.lineTo(p[i][0],p[i][1]);ctx.closePath();ctx.fillStyle=cellColor(display.field(g.cell,fieldIndex),fieldIndex,g.shade);ctx.fill();ctx.stroke();}
 }
 renderTiming=performance.now()-t;
}
function resize(){const r=canvas.getBoundingClientRect(),d=Math.min(quality===0?1:2,devicePixelRatio||1);if(r.width<=0||r.height<=0)return;W=r.width;H=r.height;const w=Math.max(1,Math.round(W*d)),h=Math.max(1,Math.round(H*d));if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}ctx.setTransform(d,0,0,d,0,0);grad=ctx.createRadialGradient(W/2,H/2,10,W/2,H/2,Math.max(W,H)*.7);grad.addColorStop(0,'#293e48');grad.addColorStop(1,'#101b23');cache.clear();resetContacts();}
if(typeof ResizeObserver==='function')new ResizeObserver(resize).observe(canvas);else addEventListener('resize',resize);
function fit(){zoom=1;panX=panY=0;yaw=-.65;pitch=.48;invalidate();}
function pause(){if(running)status('Paused · choose a tool or Run');running=false;clearTimeout(timer);timer=null;set('run','Run');}
function select(k){selected=k;const c=k&&display.byKey.get(k);point=c?[c.x+c.h/2,c.y+c.h/2,depth()]:null;}
function refresh(force=false){
 const s=snap();if(!s)return;const au=s.audit;if(point)selected=display.at(...point)?.key??null;const c=selected&&display.byKey.get(selected);
 set('clock',fmt(s.time,3)+' s');set('meshLabel',display.cells.length+' cells · L'+Math.max(...display.cells.map(c=>c.l)));set('steps',s.steps+'/'+MAX_STEPS+' steps');
 set('mass',fmt(au.actual[0],3)+' kg');set('energy',fmt(au.actual[4],2)+' J');set('residual',Math.max(...au.normalized).toExponential(1));set('source','Author heat exchange: '+fmt((au.sources['author:heat']?.[4]||0)+(au.sources['author:cool']?.[4]||0),3)+' J · reflecting walls');
 set('selection',c?c.key+' · '+fmt(LENGTH*c.h,3)+' m cell · '+fmt(display.field(c,0),2)+' Pa · '+fmt(display.field(c,1),3)+' kg/m³ · '+fmt(display.field(c,2),3)+' m/s':'Tap a cell in Slice view.');
 $('refine').disabled=busy||!c||c.l>=5||display.cells.length+7>MAX_CELLS;$('coarsen').disabled=busy||!display.canCoarsen(c);
 $('run').disabled=busy||s.steps>=MAX_STEPS;$('step').disabled=busy||s.steps>=MAX_STEPS;$('undo').disabled=busy||!s.canUndo;
 if($('model').value!==s.mode)$('model').value=s.mode;$('model').disabled=busy;$('sceneBtn').disabled=busy;set('sceneBtn',labels[s.preset]+' ▾');
 set('provenance','Profile '+s.profile.slice(0,12)+'… · Illustrative gas models; same-model replay.');
 set('perf',client.kind+' · '+(timingCount?fmt(lastTiming,2)+' ms/step':'— ms/step')+' · '+fmt(renderTiming,2)+' ms draw');
 invalidate();
}
function ingest(result){if(result.snapshot){display.update(result.snapshot);const s=result.snapshot;if(s.advanced>0){const ms=s.elapsed/s.advanced;lastTiming=timingCount?lastTiming*.8+ms*.2:ms;timingCount++;}refresh();}return result;}
async function task(fn){if(busy||!client)return;pause();resetContacts();busy=true;refresh();try{if(flight)await flight;await fn();}catch(e){status('Not applied: '+e.message);}finally{busy=false;refresh();}}
function apply(a){return task(async()=>{ingest(await client.request({op:'command',action:a}));status(a.op==='heat'||a.op==='cool'?'Energy exchange logged · '+a.keys.length+' cells':a.op==='refine'||a.op==='coarsen'?'Conservative mesh adaptation committed':a.op==='mode'?'Pinned profile changed':'Macro step committed');});}
function setTool(t){if(t!=='navigate'&&view==='cube')setView('slice');tool=t;document.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tool===tool)));set('toolHint',{inspect:'Inspect',heat:'Heat brush',cool:'Cool brush',navigate:'Navigate'}[tool]);set('hint',t==='navigate'?(view==='cube'?'Drag to orbit · pinch to zoom':'Drag to pan · pinch to zoom'):t==='inspect'?'Tap a cell · pinch to zoom':'Tap or drag · release to apply · pinch cancels');invalidate();}
function setView(v){pause();resetContacts();view=v;fit();$('slice').setAttribute('aria-pressed',String(v==='slice'));$('cube').setAttribute('aria-pressed',String(v==='cube'));setTool(v==='cube'?'navigate':'inspect');}
function toPoint(e){const r=stageRect||canvas.getBoundingClientRect();return {x:e.x-r.left,y:e.y-r.top};}
function zoomAt(x,y,ratio,dx=0,dy=0){const old=zoom;zoom=Math.max(.5,Math.min(14,zoom*ratio));const r=zoom/old,f=frame();panX=x-f.x-(x-f.x-panX-dx)*r;panY=y-f.y-(y-f.y-panY-dy)*r;invalidate();}
function processMove(e){const m=gesture.move(e.id,toPoint(e),pick);if(m?.kind==='pinch')zoomAt(m.x,m.y,m.ratio,m.dx,m.dy);else if(m?.kind==='pan'){if(view==='cube'){yaw+=m.dx*.012;pitch=Math.max(-1.45,Math.min(1.45,pitch+m.dy*.012));}else{panX+=m.dx;panY+=m.dy;}}invalidate();}
function end(e,cancel=false){if(!cancel)processMove(e);const r=gesture.up(e.id,toPoint(e),pick,cancel);if(!gesture.points.size)stageRect=null;if(r?.keys.length&&view==='slice'&&!busy){select(r.keys.at(-1));if(r.kind==='heat'||r.kind==='cool')apply({op:r.kind,keys:r.keys,strength:Number($('strength').value)});else {const c=display.byKey.get(selected);status(c.key+' · '+fmt(display.field(c,0),2)+' Pa · '+fmt(LENGTH*c.h,3)+' m cell');refresh();}}invalidate();}
input=bindCanvasInput(canvas,{down(e){if(busy||!snap())return false;if(!gesture.points.size)stageRect=canvas.getBoundingClientRect();if(tool!=='navigate')pause();gesture.down(e.id,toPoint(e),view==='cube'?'navigate':tool,pick);invalidate();return true;},move:processMove,up:e=>end(e),cancel:e=>end(e,true)});
canvas.addEventListener('wheel',e=>{e.preventDefault();const r=canvas.getBoundingClientRect();zoomAt(e.clientX-r.left,e.clientY-r.top,Math.exp(-e.deltaY*.002));},{passive:false});
$('fit').onclick=()=>{resetContacts();fit()};$('zoomIn').onclick=()=>{resetContacts();const f=frame();zoomAt(f.x,f.y,1.5)};$('zoomOut').onclick=()=>{resetContacts();const f=frame();zoomAt(f.x,f.y,1/1.5)};$('slice').onclick=()=>setView('slice');$('cube').onclick=()=>setView('cube');
document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>{resetContacts();setTool(b.dataset.tool)});
function depthChange(){pause();resetContacts();select(null);set('zLabel',fmt(depth()*LENGTH,2)+' m');refresh();}
$('depth').oninput=depthChange;for(const [id,n] of [['depthMinus',-4],['depthPlus',4]])$(id).onclick=()=>{$('depth').value=Math.max(0,Math.min(127,Number($('depth').value)+n));depthChange()};
$('field').onchange=()=>{fieldIndex=fields.indexOf($('field').value);const [lo,hi,u]=RANGES[fieldIndex];set('fieldLabel',fields[fieldIndex].toUpperCase()+' · '+u);set('lo',lo);set('hi',hi+'+ '+u);invalidate();};
$('quality').onchange=()=>{quality=Number($('quality').value);resize();};
function schedule(){if(running&&!busy&&!timer&&!flight)timer=setTimeout(advance,50);}
function advance(){timer=null;if(!running||busy||flight)return;
 const n=Math.min(Number($('rate').value),MAX_STEPS-snap().steps);if(n<=0){pause();status('Step budget reached · export or start a new experiment');return;}
 flight=client.request({op:'advance',n}).then(r=>{ingest(r);if(r.error||snap().steps>=MAX_STEPS){pause();status(r.error?'Paused: '+r.error:'Step budget reached · export or start a new experiment');}}).catch(e=>{pause();status('Paused: '+e.message)}).finally(()=>{flight=null;schedule();});
}
$('run').onclick=()=>{if(running)pause();else if(!busy&&snap()){resetContacts();running=true;set('run','Pause');status('Evolving pinned physics');schedule();}};
$('step').onclick=()=>apply({op:'step',n:1});$('model').onchange=()=>apply({op:'mode',mode:$('model').value});$('refine').onclick=()=>selected&&apply({op:'refine',key:selected});$('coarsen').onclick=()=>selected&&apply({op:'coarsen',key:selected.slice(0,-1)});
async function start(p){ingest(await client.request({op:'start',preset:p}));select(null);fit();timingCount=0;lastTiming=0;refresh();status('Paused · choose a tool or Run');}
function showDialog(d){pause();resetContacts();if(typeof d.showModal==='function')d.showModal();else {d.setAttribute('open','');d.classList.add('legacy');}}
function closeDialog(d){if(typeof d.close==='function')d.close();else d.removeAttribute('open');}
$('sceneBtn').onclick=()=>{if(!busy&&snap())showDialog($('scenes'));};$('closeScenes').onclick=()=>closeDialog($('scenes'));document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{closeDialog($('scenes'));task(()=>start(b.dataset.preset));});$('help').onclick=()=>showDialog($('guide'));$('closeGuide').onclick=()=>closeDialog($('guide'));
const progress=(i,n)=>status('Replaying '+i+'/'+n+' commands…');
async function restore(r,undo=false){ingest(await client.request(undo?{op:'undo'}:{op:'restore',receipt:r},progress));select(null);fit();status(undo?'Last journal transaction undone':'Replay verified · state digest matches');}
$('undo').onclick=()=>task(()=>restore(null,true));$('save').onclick=()=>task(async()=>{const {receipt}=await client.request({op:'receipt'});localStorage.setItem('mash-synthesis-c07',JSON.stringify(receipt));status('Experiment saved on this device');});
$('restore').onclick=()=>task(async()=>{const raw=localStorage.getItem('mash-synthesis-c07');if(!raw)throw Error('No saved experiment');await restore(JSON.parse(raw));});
$('export').onclick=()=>task(async()=>{const {receipt}=await client.request({op:'receipt'}),url=URL.createObjectURL(new Blob([JSON.stringify(receipt,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='MASH-Praxis-'+snap().preset+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);status('Experiment journal exported');});
$('import').onclick=()=>{if(!busy)$('file').click()};$('file').onchange=()=>{const f=$('file').files[0];$('file').value='';if(f)task(async()=>{if(f.size>1024*1024)throw Error('File too large');await restore(JSON.parse(await f.text()));});};
const background=()=>{pause();resetContacts();};document.addEventListener('visibilitychange',()=>{if(document.hidden)background()});addEventListener('pagehide',background);addEventListener('orientationchange',()=>{background();fit();});
document.addEventListener('keydown',e=>{if(e.target.matches('input,select,button')||document.querySelector('dialog[open]')||busy)return;if(e.code==='Space'){e.preventDefault();$('run').click();}if(e.key==='f')fit();if(e.key==='1')setView('slice');if(e.key==='2')setView('cube');});
try{resize();const [raw,lock]=await Promise.all(['energy-diffusion.json','energy-profile.lock.json'].map(async f=>{const r=await fetch('../models/'+f);if(!r.ok)throw Error('Missing pinned model '+f);return r.text()}));client=await connect(raw,lock);await start('pulse');busy=false;refresh();if(matchMedia('(orientation:portrait) and (max-width:700px)').matches)$('inspectPanel').open=false;}catch(e){status('Startup failed: '+e.message);}
