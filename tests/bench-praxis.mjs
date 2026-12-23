import {readFile} from 'node:fs/promises';
import {createEngine} from '../praxis/engine.mjs';
import {DisplayState,cubeGeometry,GeometryCache} from '../praxis/display.mjs';
const raw=await readFile(new URL('../models/energy-diffusion.json',import.meta.url),'utf8'),lock=await readFile(new URL('../models/energy-profile.lock.json',import.meta.url),'utf8');
const e=await createEngine(raw,lock),d=new DisplayState(),f={x:250,y:150,base:220};
d.update((await e.handle({op:'start',preset:'pulse'})).snapshot);
const N=2000,measure=fn=>{for(let i=0;i<100;i++)fn();const t=performance.now();let check=0;for(let i=0;i<N;i++)check+=fn().length;return {ms:performance.now()-t,check};};
for(const target of [71,498]){
 while(e.lab.world.mesh.count<target){const m=e.lab.world.mesh,key=m.cells.find(c=>c.l<3)?.key;if(!key)break;try{d.update((await e.handle({op:'command',action:{op:'refine',key}})).snapshot);}catch{break;}}
 const make=()=>cubeGeometry(d,f,-.65,.48,1,0,0),cache=new GeometryCache();
 const uncached=measure(make),cached=measure(()=>cache.get(d.revision,make));
 if(uncached.check!==cached.check)throw Error('Geometry benchmark mismatch');
 const times=[];for(let i=0;i<20;i++){const r=await e.handle({op:'advance',n:1});if(r.error)throw Error(r.error);times.push(r.snapshot.elapsed);d.update(r.snapshot);}
 times.sort((a,b)=>a-b);
 console.log(JSON.stringify({cells:d.cells.length,frames:N,faces:uncached.check/N,uncachedGeometryMs:+uncached.ms.toFixed(3),cachedLookupMs:+cached.ms.toFixed(3),geometryBuilds:cache.builds,medianMacroMs:+times[10].toFixed(3),p95MacroMs:+times[18].toFixed(3)}));
}
