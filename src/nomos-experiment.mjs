// Reproducible, data-only research fixtures. No JavaScript callbacks, random
// state, file access or networking. Results are evidence of one execution,
// not an endorsement of the model as a law of nature.
import {BlockMesh} from './block-mesh.mjs';
import {gasState} from './octree.mjs';
import {GravitySystem} from './gravity.mjs';
import {ConservationWorld} from './world.mjs';
import {sum} from './accounting.mjs';
import {NOMOS_API,NOMOS_ENGINE,sha256JSON,applyNomosTransport} from './nomos.mjs';

const own=(o,k)=>Object.hasOwn(o,k);
const keyOK=k=>typeof k==='string'&&/^r[0-7]{0,16}$/.test(k);
const check=(v,cond,msg)=>{if(!cond(v))throw Error(msg);return v;};
const number=v=>typeof v==='number'&&Number.isFinite(v);
const positive=v=>number(v)&&v>0;
const integer=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;
function fields(o,keys){
 if(!o||typeof o!=='object'||Array.isArray(o)||Object.getPrototypeOf(o)!==Object.prototype||Object.keys(o).some(k=>!keys.includes(k))||keys.some(k=>!own(o,k)))throw Error('Unexpected or missing experiment field');
}
function primitive(p){
 fields(p,['density','velocity','pressure']);
 check(p.density,positive,'Invalid density');check(p.pressure,positive,'Invalid pressure');
 check(p.velocity,v=>Array.isArray(v)&&v.length===3&&v.every(number),'Invalid velocity');
 return p;
}
function primitiveState(mesh,p,c){return gasState(mesh.volume(c),p.density,p.velocity,p.pressure,mesh.gamma);}
export function validateNomosFixture(text){
 if(typeof text!=='string'||text.length>128*1024)throw Error('Expected bounded experiment JSON');
 let f;try{f=JSON.parse(text);}catch{throw Error('Invalid experiment JSON');}
 fields(f,['api','id','title','profileSha256','mode','mesh','dt','steps','assertions']);
 if(f.api!==NOMOS_API||typeof f.id!=='string'||!/^[a-z][a-z0-9_-]{1,63}$/.test(f.id)||typeof f.title!=='string'||!f.title.trim()||f.title.length>120||
    typeof f.profileSha256!=='string'||!/^[0-9a-f]{64}$/.test(f.profileSha256)||!['transport-only','chronos+laws'].includes(f.mode)||
    !positive(f.dt)||!integer(f.steps,1,64)||!Number.isFinite(f.steps*f.dt))throw Error('Invalid experiment header');
 const m=f.mesh;fields(m,['length','blockSize','gamma','refine','initial','overrides']);
 if(!positive(m.length)||![1,2,4].includes(m.blockSize)||!number(m.gamma)||m.gamma<=1||m.gamma>3||
    !Array.isArray(m.refine)||m.refine.length>18||!m.refine.every(keyOK)||!Array.isArray(m.overrides)||m.overrides.length>64)throw Error('Invalid experiment mesh');
 primitive(m.initial);
 for(const o of m.overrides){fields(o,['prefix','state']);check(o.prefix,keyOK,'Invalid override prefix');primitive(o.state);}
 if(new Set(m.overrides.map(o=>o.prefix)).size!==m.overrides.length)throw Error('Duplicate override prefix');
 if(!Array.isArray(f.assertions)||!f.assertions.length||f.assertions.length>32)throw Error('Expected 1–32 assertions');
 for(const a of f.assertions){
  fields(a,['metric','key','component','min','max']);
  if(!['inventory','inventoryChange','region','cell','mixedFaces','maxResidual','absoluteTransfer','ledgerResidual'].includes(a.metric)||
   !integer(a.component,0,4)||!number(a.min)||!number(a.max)||a.min>a.max||
   (['region','cell'].includes(a.metric)?!keyOK(a.key):a.key!==null))throw Error('Invalid assertion');
 }
 return f;
}
export async function runNomosExperiment(text,profile){
 const f=validateNomosFixture(text);
 if(!profile||profile.sha256!==f.profileSha256)throw Error('Experiment profile digest mismatch');
 const m=f.mesh,mesh=new BlockMesh({length:m.length,gamma:m.gamma,blockSize:m.blockSize,maxBlocks:128,maxCells:8192,maxLevel:8,
   initial:gasState(m.length**3,m.initial.density,m.initial.velocity,m.initial.pressure,m.gamma)});
 for(const key of m.refine)mesh.refine(key);
 // Prefixes may target any existing subtree; most specific override wins,
 // irrespective of the author's list order.
 for(const o of m.overrides)if(!mesh.cells.some(c=>c.key.startsWith(o.prefix)))throw Error('Override prefix has no resident cells');
 for(const c of mesh.cells){
  const hit=m.overrides.filter(o=>c.key.startsWith(o.prefix)).sort((a,b)=>b.prefix.length-a.prefix.length)[0];
  if(hit)c.q.set(primitiveState(mesh,hit.state,c));
 }
 if(mesh.count*f.steps*Math.max(1,profile.models?.length??1)>200_000)throw Error('Experiment computational budget exceeded');
 const world=new ConservationWorld({mesh,bodies:new GravitySystem([],{G:0})});
 const initial=Array.from(world.inventory()),maxResidual=[0,0,0,0,0],transfers=[0,0,0,0,0];
 let mixedFaces=0;
 for(let i=0;i<f.steps;i++){
  let r;
  if(f.mode==='chronos+laws')r=world.stepNomos(f.dt,profile).transport;
  else {
   // Deliberately isolate the custom flux. No Euler, gravity, sources,
   // surfaces or implied physical fidelity. Only this fixture advances time.
   if(!Number.isFinite(mesh.time+f.dt)||mesh.time+f.dt<=mesh.time)throw Error('Unrepresentable fixture clock');
   r=applyNomosTransport(mesh,f.dt,profile);mesh.time+=f.dt;mesh.ticks++;world.bodies.time=mesh.time;world.interfaces.time=mesh.time;
  }
  mixedFaces=Math.max(mixedFaces,r.mixedFaces);
  for(let k=0;k<5;k++){maxResidual[k]=Math.max(maxResidual[k],Math.abs(r.residual[k]));transfers[k]+=r.absoluteTransfer[k];if(!Number.isFinite(transfers[k]))throw Error('Nonfinite accumulated transfer');}
 }
 const final=Array.from(world.inventory()),ledgerAudit=world.audit();
 const metric=a=>{
  const k=a.component;
  if(a.metric==='inventory')return final[k];
  if(a.metric==='inventoryChange')return final[k]-initial[k];
  if(a.metric==='mixedFaces')return mixedFaces;
  if(a.metric==='maxResidual')return maxResidual[k];
  if(a.metric==='ledgerResidual')return ledgerAudit.residual[k];
  if(a.metric==='absoluteTransfer')return transfers[k];
  if(a.metric==='cell')return mesh.get(a.key).q[k];
  const cells=mesh.cells.filter(c=>c.key.startsWith(a.key));if(!cells.length)throw Error('Unknown assertion region');
  return sum(cells.map(c=>c.q))[k];
 };
 const assertions=f.assertions.map(a=>{const actual=metric(a);return {...a,actual,passed:Number.isFinite(actual)&&actual>=a.min&&actual<=a.max};});
 const state={time:mesh.time,ticks:mesh.ticks,cells:mesh.cells.map(c=>[c.key,...c.q]),ledger:[...world.ledger.external].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,q])=>[k,...q])};
 const summary={api:NOMOS_API,engine:NOMOS_ENGINE,experiment:f.id,experimentSha256:await sha256JSON(f),profileSha256:profile.sha256,
   mode:f.mode,cells:mesh.count,steps:mesh.ticks,elapsed:mesh.time,initial,final,mixedFaces,maxResidual,absoluteTransfer:transfers,ledgerAudit,
   assertions,passed:assertions.every(a=>a.passed),stateSha256:await sha256JSON(state)};
 return {...summary,replaySha256:await sha256JSON(summary),assurance:'authored assertions and deterministic replay, not scientific validation'};
}
