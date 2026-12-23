// Compare a detached published C0.3 checkout against this candidate and
// synchronous BlockMesh on exactly matched physical windows, with warmup.
import {performance} from 'node:perf_hooks';
import os from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as candidate from '../src/index.mjs';
if(!process.argv[2])throw Error('Supply checkout of published C0.3');
const reference=await import(pathToFileURL(resolve(process.argv[2],'src/index.mjs')).href);
const surface=(axis,side)=>({id:`wall${axis}:${side}`,axis,side,capacityPerArea:.03,substrateMassPerArea:3,substrateEnergyPerArea:150,
  bindingJPerKg:80,ka:3,kd:.3,desorbSpecificEnergy:40,initialCoverage:.1});
const six=[0,1,2].flatMap(a=>[-1,1].map(s=>surface(a,s)));
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
function make(api,depth,B,surfaces){
  const {BlockMesh,ConservationWorld,GravitySystem,gasState}=api;
  const m=new BlockMesh({blockSize:B,length:4,initial:gasState(64,1,[0,0,0],100)});
  let k='r';for(let i=0;i<depth;i++){m.refine(k);k+='0';}
  for(const c of m.cells){
    const x=c.x+2**(-c.l-1),y=c.y+2**(-c.l-1),z=c.z+2**(-c.l-1);
    c.q.set(gasState(m.volume(c),1+.02*Math.sin(3*x),[.02*x,-.01*y,.015*z],100+2*Math.cos(2*x+3*z)));
  }
  return new ConservationWorld({mesh:m,bodies:new GravitySystem([],{G:0}),interfaces:surfaces?six:[]});
}
const large=process.argv.includes("--large");
const repeats=large?3:5,warm=large?4:10,timed=large?6:20;
console.log(JSON.stringify({type:'host',node:process.version,platform:process.platform,arch:process.arch,cpu:os.cpus()[0]?.model,
  repeats,warm,timed,cfl:.2,scope:'same runtime, same physical windows and initial conditions; fixed dt, alternated timing order; no renderer or bodies'}));
for(const [depth,B,surfaces] of large?[[7,4,false]]:[[1,4,false],[3,2,false],[5,2,false],[7,2,false],[3,2,true]]){
  const runs=[];
  for(let rep=0;rep<repeats;rep++){
    const a=make(reference,depth,B,surfaces),b=make(candidate,depth,B,surfaces),c=make(candidate,depth,B,surfaces);
    const dt=a.mesh.stableMacroDt(.2),N=2**(a.mesh.maxCellLevel-Math.min(...a.mesh.cells.map(c=>c.l)));
    const jobs=[()=>a.stepSubcycled(dt),()=>b.stepSubcycled(dt),()=>{for(let i=0;i<N;i++)c.step(dt/N);}];
    for(let i=0;i<warm;i++)for(let j=0;j<3;j++)jobs[(j+rep)%3]();
    const ms=[0,0,0];for(let j=0;j<3;j++){
      const id=(rep%2===0?j+rep:2-j+rep)%3,begin=performance.now();
      for(let i=0;i<timed;i++)jobs[id]();
      ms[id]=(performance.now()-begin)/timed;
    }
    const error=w=>Math.max(...w.audit([100,1000,1000,1000,1e5]).normalized);
    let maxDifference=0;
    for(const cell of b.mesh.cells)for(let k=0;k<5;k++)
      maxDifference=Math.max(maxDifference,Math.abs(cell.q[k]-a.mesh.get(cell.key).q[k]));
    if(maxDifference!==0)throw Error('Candidate and published C0.3 cell states differ');
    for(const w of [a,b,c])if(error(w)>1e-12)throw Error('Benchmark budget failure');
    runs.push({count:a.mesh.count,macroDt:dt,finestSteps:N,cellUpdates:b.lastChronos.cellUpdates,
      syncCellUpdates:c.mesh.count*N,faceEvaluations:b.lastChronos.faceEvaluations,refluxes:b.lastChronos.refluxes,
      surfaceUpdates:b.lastChronos.surfaceUpdates,publishedMs:ms[0],packedMs:ms[1],syncMs:ms[2],
      publishedResidual:error(a),packedResidual:error(b),syncResidual:error(c),maxCellComponentDifference:maxDifference,
      matchedPhysicalTimeDifference:b.mesh.time-c.mesh.time});
  }
  console.log(JSON.stringify({type:'matched-window',depth,blockSize:B,surfaces,...runs[0],
    publishedMs:median(runs.map(x=>x.publishedMs)),packedMs:median(runs.map(x=>x.packedMs)),syncMs:median(runs.map(x=>x.syncMs)),
    speedupVsPublishedMedianRatio:median(runs.map(x=>x.publishedMs/x.packedMs)),
    speedupVsSyncMedianRatio:median(runs.map(x=>x.syncMs/x.packedMs)),runs}));
}
