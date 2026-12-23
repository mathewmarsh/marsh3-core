import {createLab,loadProfiles,command,cellAt,sliceCells,field,receipt,replay,LENGTH,MAX_STEPS,MAX_CELLS} from './lab.mjs';
import {Gesture} from './gestures.mjs';
const $=id=>document.getElementById(id),canvas=$('view'),ctx=canvas.getContext('2d',{alpha:false});
const labels={pulse:'Pressure pulse',collision:'Colliding flows',quiet:'Quiet chamber'};
const range={pressure:[0,40,'Pa'],density:[0,2,'kg/m³'],speed:[0,3,'m/s']};
const compactMode=matchMedia('(max-height:500px) and (orientation:landscape)');
const palette=[[21,40,57],[36,108,145],[133,219,200],[255,209,134],[249,116,80]];
let profiles,lab,running=false,busy=false,tool='inspect',view='slice',selected=null,point=null,zoom=1,panX=0,panY=0,yaw=-.65,pitch=.48,W=1,H=1,dirty=true,last=0,gesture=new Gesture();
const status=s=>$('status').textContent=s,fmt=(v,n=2)=>v.toFixed(n),depth=()=> (Number($('depth').value)+.5)/128, name=()=>$('field').value;
function color(v,shade=1){const [lo,hi]=range[name()],t=Math.max(0,Math.min(3.999,(v-lo)/(hi-lo)*4)),i=Math.floor(t);return 'rgb('+palette[i].map((q,k)=>Math.round((q+(palette[i+1][k]-q)*(t-i))*shade)).join(',')+')'}
function frame(){const compact=compactMode.matches, side=compact&&W>400?110:0, top=side?42:98,bottom=58;return {x:(W+side)/2,y:(H+top-bottom)/2,base:Math.max(20,Math.min(W-side-32,H-top-bottom)*.96)};}
function base(){return frame().base;}
function rect(){const s=base()*zoom,f=frame();return {x:f.x-s/2+panX,y:f.y-s/2+panY,s};}
function pick(p){if(!lab||view!=='slice')return null;const r=rect(),c=cellAt(lab.world.mesh,(p.x-r.x)/r.s,1-(p.y-r.y)/r.s,depth());return c?.key??null;}
function drawSlice(){const m=lab.world.mesh,r=rect();ctx.fillStyle='#0d1920';ctx.fillRect(r.x-2,r.y-2,r.s+4,r.s+4);for(const c of sliceCells(m,depth())){
 const h=2**-c.l,x=r.x+c.x*r.s,y=r.y+(1-c.y-h)*r.s,s=h*r.s;
 ctx.fillStyle=color(field(c,name()));ctx.fillRect(x,y,s+.5,s+.5);
 ctx.strokeStyle='#101a2490';ctx.lineWidth=1;ctx.strokeRect(x,y,s,s);
 if(gesture.keys.has(c.key)||selected===c.key){ctx.strokeStyle=gesture.keys.has(c.key)?'#fff1a9':'#ffffff';ctx.lineWidth=2;ctx.strokeRect(x+1,y+1,Math.max(0,s-2),Math.max(0,s-2));}
 }ctx.strokeStyle='#90b5bd';ctx.lineWidth=1.5;ctx.strokeRect(r.x,r.y,r.s,r.s);
 ctx.fillStyle='#b8d1d7';ctx.font='12px system-ui';ctx.fillText('Y',r.x-13,r.y+11);ctx.fillText('X',r.x+r.s-8,r.y+r.s+15);
}
function projection(p){const [x,y,z]=p.map(a=>a-.5),cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch),u=x*cy-z*sy,d=x*sy+z*cy,v=y*cp-d*sp,q=y*sp+d*cp,s=base()*.67*zoom;const f=frame();return [f.x+panX+u*s,f.y+panY-v*s,q];}
function drawCube(){const m=lab.world.mesh,faces=[],cam=[Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)];
 for(const f of m.faces()){if(f.left&&f.right)continue;const c=f.left||f.right,side=f.left?1:-1,a=f.axis;if(cam[a]*side<=0)continue;
 const p=[c.x,c.y,c.z],h=2**-c.l,b=(a+1)%3,d=(a+2)%3;p[a]+=side>0?h:0;
 const corners=[[0,0],[1,0],[1,1],[0,1]].map(([i,j])=>{const q=p.slice();q[b]+=i*h;q[d]+=j*h;return projection(q);});
 faces.push({c,corners,shade:[.80,1,.90][a],z:corners.reduce((v,p)=>v+p[2],0)/4});
 }
 faces.sort((a,b)=>a.z-b.z);
 for(const f of faces){ctx.beginPath();for(let i=0;i<4;i++){const p=f.corners[i];i?ctx.lineTo(...p.slice(0,2)):ctx.moveTo(...p.slice(0,2));}ctx.closePath();ctx.fillStyle=color(field(f.c,name()),f.shade);ctx.fill();ctx.strokeStyle='#14222c99';ctx.lineWidth=.8;ctx.stroke();}
}
function draw(){dirty=false;ctx.fillStyle='#14232c';ctx.fillRect(0,0,W,H);const grad=ctx.createRadialGradient(W/2,H/2,10,W/2,H/2,Math.max(W,H)*.7);grad.addColorStop(0,'#293e48');grad.addColorStop(1,'#101b23');ctx.fillStyle=grad;ctx.fillRect(0,0,W,H);if(!lab)return;view==='slice'?drawSlice():drawCube();}
new ResizeObserver(()=>{const r=canvas.getBoundingClientRect(),d=Math.min(2,devicePixelRatio||1);W=r.width;H=r.height;canvas.width=Math.max(1,Math.round(W*d));canvas.height=Math.max(1,Math.round(H*d));ctx.setTransform(d,0,0,d,0,0);dirty=true;}).observe(canvas);
function fit(){zoom=1;panX=panY=0;yaw=-.65;pitch=.48;dirty=true;}
function pause(){running=false;$('run').textContent='▶ Run';}
function select(k){selected=k;const c=k&&lab.world.mesh.leaves.get(k);if(c){const h=2**-c.l;point=[c.x+h/2,c.y+h/2,depth()];}else point=null;}
function refresh(){if(!lab)return;const w=lab.world,m=w.mesh,au=w.audit();if(point){selected=cellAt(m,...point)?.key??null;}const c=selected&&m.leaves.get(selected);
 $('clock').textContent=fmt(m.time,3)+' s';$('meshLabel').textContent=m.count+' cells · L'+m.maxCellLevel;$('steps').textContent=lab.steps+'/'+MAX_STEPS+' steps';
 $('mass').textContent=fmt(au.actual[0],3)+' kg';$('energy').textContent=fmt(au.actual[4],2)+' J';$('residual').textContent=Math.max(...au.normalized).toExponential(1);$('source').textContent='Author heat exchange: '+fmt((au.sources['author:heat']?.[4]||0)+(au.sources['author:cool']?.[4]||0),3)+' J · walls reflect gas';
 $('selection').textContent=c?c.key+' · '+fmt(LENGTH*2**-c.l,3)+' m cell · '+fmt(field(c,'pressure'),2)+' Pa · '+fmt(field(c,'density'),3)+' kg/m³ · '+fmt(field(c,'speed'),3)+' m/s':'Tap a cell in Slice view.';
 $('refine').disabled=busy||!c||c.l>=5||m.count+7>MAX_CELLS;
 $('coarsen').disabled=busy||!c||c.key==='r'||!Array.from({length:8},(_,i)=>c.key.slice(0,-1)+i).every(k=>m.blocks.has(k));
 $('run').disabled=busy||lab.steps>=MAX_STEPS;$('step').disabled=busy||lab.steps>=MAX_STEPS;$('undo').disabled=busy||!lab.actions.length;
 $('model').value=lab.mode;$('model').disabled=busy;$('sceneBtn').textContent=labels[lab.preset]+' ▾';$('provenance').textContent='Profile '+lab.profiles[lab.mode].sha256.slice(0,12)+'… · Illustrative gas models; same-build replay only.';
 dirty=true;
}
function apply(a){if(busy||!lab)return;pause();gesture.reset();try{command(lab,a);status(a.op==='heat'||a.op==='cool'?'Energy exchange logged · '+a.keys.length+' cells':a.op==='refine'||a.op==='coarsen'?'Conservative mesh adaptation committed':a.op==='mode'?'Pinned profile changed':'Macro step committed');}catch(e){status(e.message);}refresh();}
function setTool(t){if(t!=='navigate'&&view==='cube')setView('slice');tool=t;dirty=true;document.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tool===tool));$('toolHint').textContent={inspect:'Inspect',heat:'Heat brush',cool:'Cool brush',navigate:'Navigate'}[tool];$('hint').textContent=t==='navigate'?(view==='cube'?'Drag to orbit · pinch to zoom · edit in Slice':'Drag to move · pinch to zoom'):t==='inspect'?'Tap a cell to inspect · pinch to zoom':'Tap or drag · release to apply · pinch cancels';}
function setView(v){pause();gesture.reset();view=v;fit();$('slice').setAttribute('aria-pressed',v==='slice');$('cube').setAttribute('aria-pressed',v==='cube');if(v==='cube'){setTool('navigate');$('hint').textContent='Drag to orbit · pinch to zoom · edit in Slice';}else setTool('inspect');}
function toPoint(e){const r=canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
canvas.addEventListener('pointerdown',e=>{if(busy||!lab||(e.pointerType==='mouse'&&e.button!==0))return;e.preventDefault();if(tool!=='navigate')pause();canvas.setPointerCapture(e.pointerId);gesture.down(e.pointerId,toPoint(e),view==='cube'?'navigate':tool,pick);dirty=true;});
function zoomAt(x,y,ratio,dx=0,dy=0){const old=zoom;zoom=Math.max(.5,Math.min(14,zoom*ratio));const r=zoom/old,f=frame();panX=x-f.x-(x-f.x-panX-dx)*r;panY=y-f.y-(y-f.y-panY-dy)*r;dirty=true;}
canvas.addEventListener('pointermove',e=>{const move=gesture.move(e.pointerId,toPoint(e),pick);if(move?.kind==='pinch')zoomAt(move.x,move.y,move.ratio,move.dx,move.dy);else if(move?.kind==='pan'){if(view==='cube'){yaw+=move.dx*.012;pitch=Math.max(-1.45,Math.min(1.45,pitch+move.dy*.012));}else{panX+=move.dx;panY+=move.dy;}}dirty=true;});
function end(e,cancel=false){const r=gesture.up(e.pointerId,toPoint(e),pick,cancel);if(r?.keys.length&&view==='slice'){select(r.keys.at(-1));if(r.kind==='heat'||r.kind==='cool')apply({op:r.kind,keys:r.keys,strength:Number($('strength').value)});else {const c=lab.world.mesh.get(r.keys.at(-1));status(c.key+' · '+fmt(field(c,'pressure'),2)+' Pa · '+fmt(LENGTH*2**-c.l,3)+' m cell');refresh();}}dirty=true;}
canvas.addEventListener('pointerup',e=>end(e));canvas.addEventListener('pointercancel',e=>end(e,true));canvas.addEventListener('lostpointercapture',e=>end(e,true));
canvas.addEventListener('wheel',e=>{e.preventDefault();const p=toPoint(e);zoomAt(p.x,p.y,Math.exp(-e.deltaY*.002));},{passive:false});
$('fit').onclick=fit;$('zoomIn').onclick=()=>{const f=frame();zoomAt(f.x,f.y,1.5)};$('zoomOut').onclick=()=>{const f=frame();zoomAt(f.x,f.y,1/1.5)};$('slice').onclick=()=>setView('slice');$('cube').onclick=()=>setView('cube');
document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>{gesture.reset();setTool(b.dataset.tool);});
function depthChange(){pause();gesture.reset();select(null);$('zLabel').textContent=fmt(depth()*LENGTH,2)+' m';refresh();}
$('depth').oninput=depthChange;for(const [id,n] of [['depthMinus',-4],['depthPlus',4]])$(id).onclick=()=>{$('depth').value=Math.max(0,Math.min(127,Number($('depth').value)+n));depthChange()};
$('field').onchange=()=>{const [lo,hi,u]=range[name()];$('fieldLabel').textContent=name().toUpperCase()+' · '+u;$('lo').textContent=lo;$('hi').textContent=hi+'+ '+u;dirty=true;};
$('run').onclick=()=>{if(running)pause();else if(!busy&&lab){gesture.reset();running=true;$('run').textContent='Ⅱ Pause';status('Evolving pinned physics');}};$('step').onclick=()=>apply({op:'step',n:1});$('model').onchange=()=>apply({op:'mode',mode:$('model').value});
$('refine').onclick=()=>selected&&apply({op:'refine',key:selected});$('coarsen').onclick=()=>selected&&apply({op:'coarsen',key:selected.slice(0,-1)});
function start(p){pause();gesture.reset();lab=createLab(profiles,p);select(null);fit();refresh();status('Paused · choose an authoring tool or Run');}
$('sceneBtn').onclick=()=>{if(!busy&&lab){pause();$('scenes').showModal();}};$('closeScenes').onclick=()=>$('scenes').close();document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{start(b.dataset.preset);$('scenes').close();});
$('help').onclick=()=>{pause();$('guide').showModal()};$('closeGuide').onclick=()=>$('guide').close();
async function task(fn){if(busy||!lab)return;pause();gesture.reset();busy=true;refresh();try{await fn()}catch(e){status('Not applied: '+e.message)}finally{busy=false;refresh();}}
async function restore(r,verify=true){const next=await replay(profiles,r,{verify,onProgress:(i,n)=>status('Replaying '+i+'/'+n+' commands…')});lab=next;select(null);fit();status(verify?'Replay verified · state digest matches':'Last journal transaction undone');}
$('undo').onclick=()=>task(async()=>{const r=await receipt(lab);r.actions.pop();await restore(r,false)});
$('save').onclick=()=>task(async()=>{localStorage.setItem('mash-synthesis-c07',JSON.stringify(await receipt(lab)));status('Experiment saved on this device')});
$('restore').onclick=()=>task(async()=>{const raw=localStorage.getItem('mash-synthesis-c07');if(!raw)throw Error('No saved experiment');await restore(JSON.parse(raw));});
$('export').onclick=()=>task(async()=>{const r=await receipt(lab),url=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='MASH-Synthesis-'+lab.preset+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);status('Experiment journal exported')});
$('import').onclick=()=>{if(!busy)$('file').click()};$('file').onchange=()=>{const f=$('file').files[0];$('file').value='';if(f)task(async()=>{if(f.size>1024*1024)throw Error('File too large');await restore(JSON.parse(await f.text()));});};
document.addEventListener('visibilitychange',()=>{if(document.hidden){pause();gesture.reset();dirty=true;}});
document.addEventListener('keydown',e=>{if(e.target.matches('input,select,button')||document.querySelector('dialog[open]')||busy)return;if(e.code==='Space'){e.preventDefault();$('run').click();}if(e.key==='f')fit();if(e.key==='1')setView('slice');if(e.key==='2')setView('cube');});
function tick(now){if(running&&!busy&&now-last>=80){last=now;try{const t=performance.now(),n=Math.min(Number($('rate').value),MAX_STEPS-lab.steps);for(let i=0;i<n;i++){command(lab,{op:'step',n:1});if(performance.now()-t>12)break;}if(lab.steps>=MAX_STEPS){pause();status('Step budget reached · export or start a new experiment');}}catch(e){pause();status('Paused: '+e.message);}refresh()}if(dirty)draw();requestAnimationFrame(tick)}
requestAnimationFrame(tick);
try{const [raw,lock]=await Promise.all(['energy-diffusion.json','energy-profile.lock.json'].map(async f=>{const r=await fetch('../models/'+f);if(!r.ok)throw Error('Missing pinned model '+f);return r.text()}));profiles=await loadProfiles(raw,lock);start('pulse');if(matchMedia('(orientation:portrait) and (max-width:700px)').matches)$('inspectPanel').open=false;}catch(e){status('Startup failed: '+e.message);}
