// Standalone, repeatable CPU-profile workload. Pass a source checkout
// (or omit for this checkout). No renderer, surface chemistry or bodies.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';
const api=await import(process.argv[2]?pathToFileURL(resolve(process.argv[2],'src/index.mjs')).href:new URL('../src/index.mjs',import.meta.url).href);
const {BlockMesh,ConservationWorld,GravitySystem,gasState}=api;
const count=Number(process.argv[3]??40);
const m=new BlockMesh({blockSize:2,length:4,initial:gasState(64,1,[0,0,0],100)});
let k='r';for(let i=0;i<7;i++){m.refine(k);k+='0';}
for(const c of m.cells){
  const x=c.x+2**(-c.l-1),y=c.y+2**(-c.l-1),z=c.z+2**(-c.l-1);
  c.q.set(gasState(m.volume(c),1+.02*Math.sin(3*x),[.02*x,-.01*y,.015*z],100+2*Math.cos(2*x+3*z)));
}
const w=new ConservationWorld({mesh:m,bodies:new GravitySystem([],{G:0})}),dt=m.stableMacroDt(.2);
for(let i=0;i<5;i++)w.stepSubcycled(dt);
const start=performance.now();
for(let i=0;i<count;i++)w.stepSubcycled(dt);
console.log(JSON.stringify({count:m.count,windows:count,msPerWindow:(performance.now()-start)/count,
  cellUpdates:w.lastChronos.cellUpdates,faceEvaluations:w.lastChronos.faceEvaluations,
  residual:Math.max(...w.audit([100,1000,1000,1000,1e5]).normalized)}));
