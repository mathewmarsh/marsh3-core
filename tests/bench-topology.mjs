import {performance} from 'node:perf_hooks';
import {BlockMesh,OctreeMesh,Ledger,gasState,ConservationWorld,GravitySystem} from '../src/index.mjs';

const root=()=>gasState(100**3,1.2,[1,-.2,.3],101325);
const scales=[1.2e6,1e8,1e8,1e8,1e12];
function uniformBlocks(B,levels){
  const m=new BlockMesh({length:100,blockSize:B,initial:root()});
  for(let l=0;l<levels;l++)for(const k of m.blockKeys)m.refine(k);
  return m;
}
function equivalentReference(m){
  const r=new OctreeMesh({length:m.length,maxLevel:16,initial:m.inventory()});
  function visit(k){
    if(m.leaves.has(k)){r.get(k).q.set(m.get(k).q);return;}
    for(const child of r.refine(k))visit(child);
  }
  visit('r');return r;
}
function perturb(m){
  // Fixed spatial pressure pulse, not simply a stationary uniform case.
  for(const c of m.leaves.values()){
    if(c.x>=.25&&c.x<.5&&c.y>=.25&&c.y<.5&&c.z>=.25&&c.z<.5)
      c.q.set(gasState(m.volume(c),1.4,[2,.3,-.2],122000));
  }
}
const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
function run(m,{topology=true,steps=20,trials=3}={}){
  const t=performance.now(),faces=m.faces(),topologyMs=performance.now()-t;
  perturb(m);const l=new Ledger(m.inventory());
  for(let i=0;i<8;i++)m.step(m.stableDt(),l);
  const times=[];
  for(let trial=0;trial<trials;trial++){
    const start=performance.now();for(let i=0;i<steps;i++)m.step(m.stableDt(),l);
    times.push((performance.now()-start)/steps);
  }
  const s=m._scratch,ft=m._faceTable;
  const typedBytes=s?m.stateBytes+Object.values(s).reduce((a,v)=>a+v.byteLength,0)+Object.values(ft).reduce((a,v)=>a+v.byteLength,0):m.count*40;
  return {backend:m instanceof BlockMesh?'block':'reference',cells:m.count,blocks:m.blockCount??null,faces:faces.length,
    topologyMs:+topologyMs.toFixed(3),msPerTick:+median(times).toFixed(3),stateBytes:m.count*40,
    accountedTypedBytes:typedBytes,residual:Math.max(...l.audit(m.inventory(),scales).normalized)};
}
for(const [B,L] of [[4,0],[4,1],[4,2]]){
  const m=uniformBlocks(B,L),ref=equivalentReference(m);
  console.log(JSON.stringify({case:'matched-uniform',blockSize:B,depth:L+Math.log2(B),reference:run(ref),block:run(m)}));
}
{
  const m=uniformBlocks(2,1);m.refine('r0');m.refine('r01');m.refine('r010');
  const ref=equivalentReference(m);
  console.log(JSON.stringify({case:'matched-adaptive',reference:run(ref),block:run(m)}));
}
for(const [B,L] of [[2,3],[8,1],[8,2]]){
  const m=uniformBlocks(B,L);console.log(JSON.stringify({case:'block-size-and-scale',blockSize:B,depth:L+Math.log2(B),block:run(m,{steps:12})}));
}
{
  const m=new BlockMesh({length:100,blockSize:2,maxLevel:15,initial:root()});
  let k='r';for(let i=0;i<12;i++){m.refine(k);k+='0';}
  console.log(JSON.stringify({case:'sparse-deep-corner',blocks:m.blockCount,cells:m.count,
    maxCellLevel:m.maxCellLevel,logicalUniformFinestCells:m.uniformFinestCells.toString(),
    residentRatio:m.residentRatio,stateBytes:m.stateBytes,topologyError:m.topologyError(),balanceError:m.balanceError()}));
}
// Coupled reference comparison at the same topology (separate end-to-end
// timings include rollback checkpoint work and adsorption, not just Euler).
{
  const m=uniformBlocks(4,1),r=equivalentReference(m);
  const def={id:'wall',axis:0,side:-1,capacityPerArea:.001,substrateMassPerArea:2,
    substrateEnergyPerArea:100,bindingJPerKg:100,ka:2,kd:.3,desorbSpecificEnergy:100};
  const runWorld=mesh=>{
    const w=new ConservationWorld({mesh,bodies:new GravitySystem([],{G:0}),interfaces:[def]});
    for(let i=0;i<5;i++)w.step(mesh.stableDt());
    const start=performance.now();for(let i=0;i<20;i++)w.step(mesh.stableDt());
    return {cells:mesh.count,patches:w.interfaces.count,msPerTick:+((performance.now()-start)/20).toFixed(3),
      boundMass:w.interfaces.boundMass(),residual:Math.max(...w.audit(scales).normalized)};
  };
  console.log(JSON.stringify({case:'matched-coupled-surface',reference:runWorld(r),block:runWorld(m)}));
}
