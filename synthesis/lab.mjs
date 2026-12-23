// UI adapter only. All numerical evolution is delegated to the unchanged Core.
import {BlockMesh,ConservationWorld,GravitySystem,gasState,kinetic,requireState,loadNomosProfile,sha256JSON} from '../src/index.mjs';
export const RELEASE='C0.7-Synthesis', LENGTH=4, MAX_ACTIONS=240, MAX_STEPS=800, MAX_CELLS=512;
export const PRESETS=['pulse','collision','quiet'];
export const MODES=['euler','diffusion'];
export const STEP_CAP=.005;
const valid=(x,why)=>{if(!x)throw Error(why)};
const keyOK=k=>typeof k==='string'&&/^r[0-7]{0,5}$/.test(k);
const int=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
export async function loadProfiles(raw,lock){
 return Object.freeze({euler:await loadNomosProfile([]),diffusion:await loadNomosProfile([raw],lock)});
}
export function createLab(profiles,preset='pulse'){
 const mode='diffusion'; valid(PRESETS.includes(preset)&&profiles[mode],'Unknown scene or profile');
 const mesh=new BlockMesh({length:LENGTH,blockSize:1,maxLevel:5,maxBlocks:MAX_CELLS,maxCells:MAX_CELLS,initial:gasState(LENGTH**3,1,[0,0,0],10)});
 mesh.refine('r'); for(let i=0;i<8;i++)mesh.refine('r'+i);
 // One finer region, away from exterior-only demonstration geometry.
 mesh.refine('r07');
 for(const c of mesh.cells){
  const h=2**-c.l, x=c.x+h/2,y=c.y+h/2,z=c.z+h/2;
  let p=10,v=[0,0,0],rho=1;
  if(preset==='pulse')p+=28*Math.exp(-((x-.31)**2+(y-.58)**2+(z-.43)**2)/.045);
  if(preset==='collision'){rho=x<.5?1.25:.8;v=[x<.5?1.7:-1.7,0,0];}
  c.q.set(gasState(mesh.volume(c),rho,v,p));
 }
 const world=new ConservationWorld({mesh,bodies:new GravitySystem([],{G:0})});
 return {world,profiles,preset,mode,actions:[],steps:0};
}
const exact=(o,keys)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function validateAction(a){
 valid(a&&typeof a==='object','Invalid command');
 if(a.op==='step'){valid(exact(a,['op','n'])&&int(a.n,1,MAX_STEPS),'Invalid step count');}
 else if(a.op==='mode'){valid(exact(a,['op','mode'])&&MODES.includes(a.mode),'Invalid model');}
 else if(a.op==='refine'||a.op==='coarsen'){valid(exact(a,['op','key'])&&keyOK(a.key),'Invalid mesh address');}
 else if(a.op==='heat'||a.op==='cool'){
  valid(exact(a,['op','keys','strength'])&&Array.isArray(a.keys)&&a.keys.length>0&&a.keys.length<=MAX_CELLS&&a.keys.every(keyOK)&&new Set(a.keys).size===a.keys.length&&int(a.strength,1,3),'Invalid brush');
 }else throw Error('Unknown command');
}
export function command(lab,a){
 validateAction(a);const {world,actions}=lab,m=world.mesh;
 const merge=a.op==='step'&&actions.at(-1)?.op==='step';
 valid(merge||actions.length<MAX_ACTIONS,'Journal full. Export or begin a new experiment.');
 if(a.op==='step'){
  valid(lab.steps+a.n<=MAX_STEPS,'Experiment step budget reached. Export or reset.');
  // A journal entry covers every committed individual macro step, even if a later one fails.
  for(let i=0;i<a.n;i++){
   const dt=Math.min(STEP_CAP,m.stableMacroDt(.2));
   world.stepNomos(dt,lab.profiles[lab.mode]);lab.steps++;
   if(actions.at(-1)?.op==='step')actions.at(-1).n++;else actions.push({op:'step',n:1});
  }
  return;
 }
 if(a.op==='mode')lab.mode=a.mode;
 else if(a.op==='refine'||a.op==='coarsen')world[a.op](a.key);
 else {
  const staged=a.keys.map(k=>{
   const c=m.get(k),q=c.q.slice(),u=q[4]-kinetic(q), amount=6*a.strength*m.volume(c);
   q[4]+=a.op==='heat'?amount:-Math.min(amount,u*.5);
   requireState(q);valid(q[4]>kinetic(q),'Gas requires positive internal energy');
   return {c,q,delta:q[4]-c.q[4]};
  });
  const delta=staged.reduce((s,o)=>s+o.delta,0);
  valid(Number.isFinite(delta),'Invalid energy source');
  for(const o of staged)o.c.q.set(o.q);
  world.ledger.recordExternal('author:'+a.op,[0,0,0,0,delta]);
 }
 actions.push(structuredClone(a));
}
export function cellAt(mesh,x,y,z){if([x,y,z].some(n=>!Number.isFinite(n)||n<0||n>=1))return null;return mesh.leafAt(x,y,z);}
export function sliceCells(mesh,z){return mesh.cells.filter(c=>c.z<=z&&z<c.z+2**-c.l);}
export function field(c,name,gamma=1.4){
 const q=c.q;if(name==='density')return q[0]*c.iv;
 if(name==='speed')return Math.hypot(q[1],q[2],q[3])/q[0];
 return (gamma-1)*(q[4]-kinetic(q))*c.iv;
}
export function state(lab){
 const w=lab.world;return {time:w.mesh.time,ticks:w.mesh.ticks,mode:lab.mode,cells:w.mesh.cells.map(c=>[c.key,...c.q]),ledger:w.audit()};
}
export async function receipt(lab){
 // Profile digests identify both allowed models. Same-build exact replay, not scientific endorsement.
 const r={release:RELEASE,preset:lab.preset,profiles:Object.fromEntries(MODES.map(k=>[k,lab.profiles[k].sha256])),actions:structuredClone(lab.actions),finalSha256:await sha256JSON(state(lab))};
 return r;
}
export async function replay(profiles,r,{verify=true,onProgress=()=>{}}={}){
 valid(exact(r,['release','preset','profiles','actions','finalSha256'])&&r.release===RELEASE&&PRESETS.includes(r.preset)&&exact(r.profiles,MODES)&&MODES.every(k=>r.profiles[k]===profiles[k].sha256)&&Array.isArray(r.actions)&&r.actions.length<=MAX_ACTIONS&&/^[0-9a-f]{64}$/.test(r.finalSha256),'Invalid or incompatible experiment');
 for(const a of r.actions)validateAction(a);
 valid(r.actions.filter(a=>a.op==='step').reduce((n,a)=>n+a.n,0)<=MAX_STEPS,'Replay step budget exceeded');
 const lab=createLab(profiles,r.preset);
 for(let i=0;i<r.actions.length;i++){
  const a=r.actions[i];
  if(a.op==='step'){for(let j=0;j<a.n;j++){command(lab,{op:'step',n:1});if(j%12===11){onProgress(i,r.actions.length);await new Promise(r=>setTimeout(r,0));}}}
  else command(lab,a);
  onProgress(i+1,r.actions.length);if(i%4===3)await new Promise(r=>setTimeout(r,0));
 }
 if(verify)valid(await sha256JSON(state(lab))===r.finalSha256,'Replay state digest mismatch');
 return lab;
}
