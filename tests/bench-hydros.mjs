import {HydrosWorld} from '../hydros/world.mjs';
for(const chunks of [12,64,128]){
 const w=new HydrosWorld({chunks});for(let i=0;i<30;i++)w.step();
 const times=[];for(let i=0;i<100;i++){const t=performance.now();w.step();times.push(performance.now()-t);}
 times.sort((a,b)=>a-b);console.log(JSON.stringify({chunks,meters:w.river.length,cells:w.river.size,bodies:w.bodies.length,medianMs:times[50],p95Ms:times[95],residual:w.audit().relativeResidual}));
}
