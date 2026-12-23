import {connectHydros} from './client.mjs';
import {preset,hullDefinition,matrix,rot,VOXEL} from './hull.mjs';
import {bindCanvasInput} from '../praxis/input.mjs';
const $=id=>document.getElementById(id),c=$('river'),ctx=c.getContext('2d',{alpha:false}),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
let client,s,bed,defs=new Map(),selected=1,running=false,busy=false,zoom=14,cx=20,cz=12,oblique=true,grid=false,marker=[45,12],W=1,H=1,portrait=false,frame=0,last=0,acc=0,paintPending=false;
let draft=preset('canoe'),validDraft=false,tab='inspect';
function status(t,err=false){$('status').textContent=t;$('status').classList.toggle('error',err);}
function resize(){const r=c.getBoundingClientRect(),d=Math.min(devicePixelRatio||1,2);W=r.width;H=r.height;portrait=W<560;c.width=Math.round(W*d);c.height=Math.round(H*d);ctx.setTransform(d,0,0,d,0,0);draw();}
new ResizeObserver(resize).observe(c);
function proj(x,y,z){let a=(x-cx)*zoom,b=(z-cz)*zoom*(oblique?.65:1),e=oblique?y*zoom*.76:0;return portrait?[W/2+b,H/2-a-e]:[W/2+a,H/2+b-e];}
function inverse(px,py){let a=px-W/2,b=py-H/2;return portrait?[cx-b/zoom,cz+a/(zoom*(oblique?.65:1))]:[cx+a/zoom,cz+b/(zoom*(oblique?.65:1))];}
function poly(points,color,stroke){ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(...p):ctx.moveTo(...p));ctx.closePath();ctx.fillStyle=color;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=.6;ctx.stroke();}}
function line(a,b,color,width=1){ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.stroke();}
function draw(){
 ctx.fillStyle='#102923';ctx.fillRect(0,0,W,H);if(!s||!bed)return;
 const heightAt=(x,z)=>{let total=0,n=0;for(const a of [x-1,x])for(const b of [z-1,z])if(a>=0&&a<s.cols&&b>=0&&b<s.nz){const i=a*s.nz+b;total+=bed[i]+s.fields[i*3];n++;}return total/Math.max(1,n);};
 const xspan=(portrait?H:W)/zoom*.5+12,from=clamp(Math.floor((cx-xspan)/s.dx),0,s.cols-1),to=clamp(Math.ceil((cx+xspan)/s.dx),0,s.cols-1),dx=s.dx;
 for(let z=0;z<s.nz;z++)for(let x=from;x<=to;x++){
  const i=x*s.nz+z,h=s.fields[i*3],y=bed[i]+h,wet=h>.025,xx=x*dx,zz=z*dx,
  p=[proj(xx,heightAt(x,z),zz),proj(xx+dx,heightAt(x+1,z),zz),proj(xx+dx,heightAt(x+1,z+1),zz+dx),proj(xx,heightAt(x,z+1),zz+dx)];
  const v=wet?clamp(h/2.6,0,1):clamp((bed[i]-y+1)*.4+(Math.sin(x*.54+z*1.9)+1)*.12,0,1);
  poly(p,wet?`rgb(${Math.round(41-19*v)},${Math.round(127-39*v)},${Math.round(133-33*v)})`:`rgb(${Math.round(71+26*v)},${Math.round(101+16*v)},${Math.round(63+13*v)})`);
  if(wet&&zoom>2.8&&(x+z*3)%3===0){const ux=s.fields[i*3+1],uz=s.fields[i*3+2],f=((s.time*.42*Math.max(.15,Math.abs(ux))+(x*13+z*17)%19/19)%1+1)%1;const px=xx+.2+1.1*f,pz=zz+.35+(x%3)*.3;
   line(proj(px,y+.01,pz),proj(px+clamp(ux*.55,.12,1),y+.01,pz+uz*.35),'#b5f2df40',Math.max(.6,zoom*.035));}
 }
 if(grid){for(let x=Math.ceil(from*dx/32)*32;x<=to*dx+dx;x+=32){const a=proj(x,0,0),b=proj(x,0,24);line(a,b,'#d5efb79a',1);ctx.fillStyle='#cfe7bc';ctx.font='10px monospace';ctx.fillText('C'+Math.floor(x/32),a[0]+3,a[1]-4);}}
 const surfaces=[];for(const b of s.bodies){const d=defs.get(b.id);if(!d)continue;const p=proj(...b.pos);if(p[0]<-100||p[0]>W+100||p[1]<-100||p[1]>H+100)continue;const r=matrix(b.q),size=VOXEL/2;
  if(zoom<3){ctx.fillStyle=b.id===selected?'#f5e4a0':'#d7b170';ctx.beginPath();ctx.arc(p[0],p[1],b.id===selected?5:3,0,Math.PI*2);ctx.fill();}
  else{for(const q of d.local){const co=rot(r,q.slice(0,3)).map((v,i)=>v+b.pos[i]);const verts=[];for(let k=0;k<8;k++){const a=rot(r,[(k&1)?size:-size,(k&2)?size:-size,(k&4)?size:-size]);verts.push(proj(co[0]+a[0],co[1]+a[1],co[2]+a[2]));}
   const stone=q[3]==='stone',faces=oblique?[[0,1,3,2],[4,5,7,6],[0,4,6,2],[1,5,7,3],[2,3,7,6]]:[[2,3,7,6]];
   const colors=stone?['#646e68','#76817b','#717b74','#7b8780','#b2b9b1']:['#87613a','#96673a','#aa7540','#9d754b','#d7ad6a'];
   faces.forEach((f,j)=>{const points=f.map(k=>verts[k]);const area=points.reduce((a,p,i)=>{const n=points[(i+1)%points.length];return a+p[0]*n[1]-p[1]*n[0]},0);
    if(Math.abs(area)<.01)return;surfaces.push({points,color:colors[oblique?j:4],depth:points.reduce((v,p)=>v+p[1],0)/4});});
  }}
 }
 surfaces.sort((a,b)=>a.depth-b.depth);for(const f of surfaces)poly(f.points,f.color,'#65523988');
 for(const b of s.bodies){const d=defs.get(b.id),p=proj(...b.pos);if(!d||p[0]<-40||p[0]>W+40||p[1]<-40||p[1]>H+40)continue;if(b.id===selected){ctx.strokeStyle='#e7f0a2';ctx.lineWidth=1.5;ctx.setLineDash([5,4]);ctx.beginPath();ctx.ellipse(p[0],p[1],Math.max(9,d.radius*zoom+5),Math.max(8,d.radius*zoom*.7+5),0,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);}
  ctx.font='600 11px system-ui';ctx.fillStyle='#f1ead3';ctx.textAlign='center';ctx.fillText(d.label+' '+b.id,p[0],p[1]-Math.max(11,d.radius*zoom*.7+9));ctx.textAlign='left';
 }
 if(tab==='build'){const i=clamp(Math.floor(marker[0]/s.dx),0,s.cols-1)*s.nz+clamp(Math.floor(marker[1]/s.dx),0,s.nz-1),p=proj(marker[0],bed[i]+s.fields[i*3],marker[1]);ctx.strokeStyle='#e7ed96';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(...p,8,0,Math.PI*2);ctx.stroke();line([p[0]-14,p[1]],[p[0]+14,p[1]],'#e7ed96');line([p[0],p[1]-14],[p[0],p[1]+14],'#e7ed96');}
 $('scale').textContent=(60/zoom).toFixed(1)+' m / 60 px';
}
function queueDraw(){if(!paintPending){paintPending=true;requestAnimationFrame(()=>{paintPending=false;draw();});}}
function accept(r){if(!r.snapshot)return;const n=r.snapshot,changed=!s||s.serial!==n.serial;s=n;if(n.bed)bed=n.bed;if(n.defs){defs=new Map(n.defs.map(d=>[d.id,d]));$('objects').replaceChildren(...n.defs.map(d=>new Option(d.label+' '+d.id,d.id)));}if(changed){selected=s.bodies[0]?.id;cx=20;cz=12;}if(r.selected!=null)selected=r.selected;if(!defs.has(selected))selected=s.bodies[0]?.id;$('objects').value=selected;update();}
const fmt=(n,d=2)=>Number.isFinite(n)?n.toFixed(d):'—';
function update(){if(!s)return;const b=s.bodies.find(b=>b.id===selected),d=defs.get(selected);if(b&&$('follow').checked){cx=b.pos[0];cz=b.pos[2];}
 $('reach').textContent=s.length>=1000?(s.length/1000).toFixed(2)+' km':s.length+' m';$('time').textContent=fmt(s.time,1)+' s';$('count').textContent=s.bodies.length;
 $('navigate').max=s.length;$('navigate').value=clamp(cx,0,s.length);
 $('distance').textContent=b?fmt(b.distance,1)+' m':'—';$('crossings').textContent=b?b.crossings:'—';$('velocity').textContent=b?fmt(b.vel[0])+' m/s':'—';$('wet').textContent=b?fmt(b.wet)+' m³':'—';$('ratio').textContent=b&&d?fmt(b.buoyancy/(d.mass*9.81))+'×':'—';$('mass').textContent=d?fmt(d.mass,0)+' kg':'—';$('bodyStatus').textContent=b?b.grounded?'Ground contact · bed friction active':b.wet>.001?'Water contact · buoyancy and drag active':'Above water · gravity active':'No body selected';
 $('volumeError').textContent=s.audit.volumeResidual.toExponential(1)+' m³';$('momError').textContent=Math.hypot(s.audit.momentumXResidual,s.audit.momentumZResidual).toExponential(1)+' N·s';$('solidError').textContent=s.audit.solidMassResidual.toExponential(1)+' kg';$('batch').textContent=fmt(s.elapsed,1)+' ms';
 $('extend').disabled=busy||s.kind==='tank'||s.chunks>=128;$('launch').disabled=busy||!validDraft||s.bodies.length>=24;$('step').disabled=busy||running;$('run').disabled=false;queueDraw();
}
async function request(req){if(busy||!client)return;busy=true;try{const r=await client.request(req);accept(r);if(r.error){setRun(false);status(r.error,true);}return r;}catch(e){setRun(false);status(e.message,true);}finally{busy=false;update();}}
function setRun(v){running=v;$('run').textContent=v?'Ⅱ Pause':'▶ Run';$('step').disabled=v;last=0;acc=0;if(v){status('Simulation running locally');if(!frame)frame=requestAnimationFrame(tick);}else status('Paused');}
async function tick(t){frame=0;if(!running)return;const dt=last?Math.min(.15,(t-last)/1000):.016;last=t;acc=Math.min(1,acc+dt*Number($('speed').value));if(!busy&&acc>=.045){const n=clamp(Math.floor(acc/.045),1,24),r=await request({op:'advance',n});acc=Math.max(0,acc-(r?.snapshot?.advanced||0)*.045);}if(running&&!frame)frame=requestAnimationFrame(tick);}
$('run').onclick=()=>setRun(!running);$('step').onclick=()=>request({op:'step'});$('extend').onclick=()=>request({op:'extend'});$('view').onclick=()=>{oblique=!oblique;$('view').textContent=oblique?'Map':'3D';queueDraw();};$('seams').onclick=()=>{grid=!grid;$('seams').setAttribute('aria-pressed',grid);queueDraw();};
function followOff(){$('follow').checked=false;}
function magnify(f,px=W/2,py=H/2){const a=inverse(px,py);zoom=clamp(zoom*f,.1,55);const b=inverse(px,py);cx+=a[0]-b[0];cz+=a[1]-b[1];queueDraw();}
$('plus').onclick=()=>magnify(1.4);$('minus').onclick=()=>magnify(1/1.4);$('fit').onclick=()=>{if(!s)return;followOff();cx=s.length/2;cz=12;zoom=clamp(Math.min((portrait?H:W)*.85/s.length,(portrait?W:H)*.85/24),.1,55);update();};
$('navigate').oninput=e=>{followOff();cx=Number(e.target.value);queueDraw();};$('follow').onchange=update;$('objects').onchange=e=>{selected=Number(e.target.value);$('follow').checked=true;update();};
let pointers=new Map(),moved=false,initial=null;
const local=p=>{const r=c.getBoundingClientRect();return [p.x-r.left,p.y-r.top];};
bindCanvasInput(c,{down(p){const a=local(p);if(!pointers.size){initial=a;moved=false;}else moved=true;pointers.set(p.id,a);},move(p){const prev=pointers.get(p.id);if(!prev)return;const a=local(p);if(pointers.size>1){const other=[...pointers.entries()].find(([k])=>k!==p.id)[1],before=Math.hypot(prev[0]-other[0],prev[1]-other[1]),after=Math.hypot(a[0]-other[0],a[1]-other[1]);if(before>5) magnify(after/before,(a[0]+other[0])/2,(a[1]+other[1])/2);moved=true;followOff();}else if(moved||Math.hypot(a[0]-initial[0],a[1]-initial[1])>5){moved=true;followOff();const u=inverse(...prev),v=inverse(...a);cx=clamp(cx+u[0]-v[0],0,s?.length||384);cz=clamp(cz+u[1]-v[1],-5,29);queueDraw();}pointers.set(p.id,a);},up(p){const a=local(p);pointers.delete(p.id);if(moved||pointers.size||!s)return;const near=s.bodies.map(b=>[b,Math.hypot(...proj(...b.pos).map((x,i)=>x-a[i]))]).sort((a,b)=>a[1]-b[1])[0];if(tab!=='build'&&near&&near[1]<Math.max(18,defs.get(near[0].id).radius*zoom)){selected=near[0].id;$('objects').value=selected;update();}else{marker=inverse(...a);if(oblique){for(let k=0;k<2;k++){const i=clamp(Math.floor(marker[0]/s.dx),0,s.cols-1)*s.nz+clamp(Math.floor(marker[1]/s.dx),0,s.nz-1);marker=inverse(a[0],a[1]+(bed[i]+s.fields[i*3])*zoom*.76);}}status('Launch marker: '+fmt(marker[0],1)+' m downstream');queueDraw();}},cancel(p){pointers.delete(p.id);moved=true;}});
c.addEventListener('wheel',e=>{e.preventDefault();followOff();magnify(Math.exp(-e.deltaY*.002),...local({x:e.clientX,y:e.clientY}));},{passive:false});
function showTab(name){tab=name;document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));['inspect','build','lab'].forEach(t=>$(t).hidden=t!==name);if(name==='build'){const far=Math.max(cx,...(s?.bodies||[]).map(b=>b.pos[0]+(defs.get(b.id)?.radius||1)));marker=[clamp(far+7,4,(s?.length||384)-4),12];followOff();cx=marker[0];cz=12;edit();}queueDraw();}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>showTab(b.dataset.tab));$('openBuild').onclick=()=>showTab('build');
function edit(){const y=Number($('layer').value);$('cells').replaceChildren();for(let z=0;z<6;z++)for(let x=0;x<8;x++){const cell=draft.find(q=>q[0]===x&&q[1]===y&&q[2]===z),b=document.createElement('button');b.className='cell '+(cell?.[3]||(draft.some(q=>q[0]===x&&q[1]<y&&q[2]===z)?'below':''));b.setAttribute('aria-label',`Voxel ${x+1},${z+1}, layer ${y+1}: ${cell?.[3]||'empty'}`);b.onclick=()=>{const m=$('material').value;draft=draft.filter(q=>!(q[0]===x&&q[1]===y&&q[2]===z));if(m!=='erase')draft.push([x,y,z,m]);edit();};$('cells').append(b);}
 try{const d=hullDefinition(draft);validDraft=true;$('shapeInfo').textContent=`${draft.length} voxels · ${fmt(d.mass,0)} kg · ${fmt(d.volume)} m³ max displacement · ${d.mass<d.volume*1000?'positive buoyancy':'negative buoyancy'}`;}catch(e){validDraft=false;$('shapeInfo').textContent=e.message;}if(s)update();}
$('layer').onchange=edit;$('preset').onchange=e=>{draft=e.target.value==='empty'?[]:preset(e.target.value);edit();};$('launch').onclick=async()=>{const r=await request({op:'launch',cells:draft,x:marker[0],z:marker[1],label:$('preset').value==='empty'?'Custom hull':'Hull'});if(r?.selected){showTab('inspect');$('follow').checked=true;update();status('Hull launched');}};
$('reset').onclick=async()=>{setRun(false);if(await request({op:'reset',kind:$('kind').value,flow:Number($('flow').value)}))status('Experiment reset');};
$('save').onclick=async()=>{setRun(false);const r=await request({op:'save'});if(r?.receipt){const url=URL.createObjectURL(new Blob([JSON.stringify(r.receipt)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='hydros-checkpoint.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);status('Checkpoint exported with SHA-256 digest');}};
$('load').onclick=()=>$('file').click();$('file').onchange=async e=>{const f=e.target.files[0];if(!f)return;setRun(false);try{if(f.size>8e6)throw Error('Checkpoint exceeds size limit');if(await request({op:'load',receipt:JSON.parse(await f.text())}))status('Checkpoint restored');}catch(e){status(e.message,true);}e.target.value='';};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)setRun(false);});
try{client=await connectHydros();$('engine').textContent=client.kind;accept(client.initial);resize();edit();status('Ready · press Run to start');}catch(e){status(e.message,true);}
