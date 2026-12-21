import {OctreeMesh,Ledger,gasState} from '../src/index.mjs';
import {performance} from 'node:perf_hooks';
for(const levels of [1,2,3,4]){
  const m=new OctreeMesh({length:100,initial:gasState(1e6,1.2,[1,0,0],101325)});
  for(let j=0;j<levels;j++)for(const k of [...m.leaves.keys()])m.refine(k);
  const start=performance.now(),faces=m.faces(),meshMs=performance.now()-start;
  const ledger=new Ledger(m.inventory()),n=10;
  const t=performance.now();for(let i=0;i<n;i++)m.step(m.stableDt(),ledger);
  console.log(JSON.stringify({leaves:m.count,faces:faces.length,topologyMs:meshMs,tickMs:(performance.now()-t)/n,
    maxNormalizedResidual:Math.max(...ledger.audit(m.inventory(),[1.2e6,1e8,1e8,1e8,1e12]).normalized)}));
}
