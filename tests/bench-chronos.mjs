import {performance} from 'node:perf_hooks';
import os from 'node:os';
import {BlockMesh,ConservationWorld,GravitySystem,gasState} from '../src/index.mjs';
const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
function make(depth,B){
  const m=new BlockMesh({blockSize:B,length:4,initial:gasState(64,1,[0,0,0],100)});
  let k='r';for(let i=0;i<depth;i++){m.refine(k);k+='0';}
  for(const c of m.cells){
    const x=c.x+2**(-c.l-1),y=c.y+2**(-c.l-1),z=c.z+2**(-c.l-1);
    c.q.set(gasState(m.volume(c),1+.02*Math.sin(3*x),[.02*x,-.01*y,.015*z],100+2*Math.cos(2*x+3*z)));
  }
  return new ConservationWorld({mesh:m,bodies:new GravitySystem([],{G:0})});
}
console.log(JSON.stringify({type:'host',node:process.version,platform:process.platform,arch:process.arch,cpu:os.cpus()[0]?.model,
  repeats:3,warmupMacroIntervals:1,timedMacroIntervals:3,cfl:.2,scope:'matched elapsed physical time; no renderer, interfaces, or nonempty gravity'}));
for(const [depth,B] of [[1,4],[3,2],[5,2],[7,2]]){
  const sync=[],local=[],ratio=[],runs=[];
  for(let rep=0;rep<3;rep++){
    const a=make(depth,B),b=make(depth,B),dt=a.mesh.stableMacroDt(.2);
    const N=2**(a.mesh.maxCellLevel-Math.min(...a.mesh.cells.map(c=>c.l)));
    const S=()=>{for(let i=0;i<N;i++)a.step(dt/N);};
    const L=()=>b.stepSubcycled(dt);
    S();L();
    // Alternate timing order to reduce systematic warm-cache bias.
    let begin,r,msS,msL;
    const timeS=()=>{begin=performance.now();for(let j=0;j<3;j++)S();msS=(performance.now()-begin)/3;};
    const timeL=()=>{begin=performance.now();for(let j=0;j<3;j++)r=L();msL=(performance.now()-begin)/3;};
    if(rep%2){timeL();timeS();}else{timeS();timeL();}
    sync.push(msS);local.push(msL);ratio.push(msS/msL);
    runs.push({count:a.mesh.count,macroDt:dt,finestDuration:dt/N,finestSteps:N,
      synchronousCellUpdates:a.mesh.count*N,localCellUpdates:r.cellUpdates,
      synchronousFaceEvaluations:a.mesh.faces().length*N,localFaceEvaluations:r.faceEvaluations,
      refluxes:r.refluxes,syncMs:msS,localMs:msL,
      syncResidual:Math.max(...a.audit([100,1000,1000,1000,1e5]).normalized),
      localResidual:Math.max(...b.audit([100,1000,1000,1000,1e5]).normalized),
      physicalTimeDifference:a.mesh.time-b.mesh.time});
  }
  console.log(JSON.stringify({type:'matched-window',depth,blockSize:B,...runs[0],syncMs:median(sync),localMs:median(local),
    speedupMedianOfRatios:median(ratio),cellUpdateReduction:runs[0].synchronousCellUpdates/runs[0].localCellUpdates,runs}));
}
