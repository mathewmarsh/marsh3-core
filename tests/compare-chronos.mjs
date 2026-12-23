// Differential replay against the independently checked-out approved C0.3
// source. Usage: node tests/compare-chronos.mjs ../chronos-baseline
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import * as candidate from '../src/index.mjs';
if(!process.argv[2])throw Error('Supply checkout of published C0.3');
const reference=await import(pathToFileURL(resolve(process.argv[2],'src/index.mjs')).href);
const surface=(axis,side)=>({id:`wall${axis}:${side}`,axis,side,capacityPerArea:.03,substrateMassPerArea:3,substrateEnergyPerArea:150,
  bindingJPerKg:80,ka:3,kd:.3,desorbSpecificEnergy:40,initialCoverage:.1});
const six=[0,1,2].flatMap(a=>[-1,1].map(s=>surface(a,s)));
function make(api,corner,depth,B,surfaces,body){
  const {BlockMesh,ConservationWorld,GravitySystem,gasState}=api;
  const m=new BlockMesh({length:4,blockSize:B,initial:gasState(64,1,[0,0,0],100)});
  let k='r';for(let i=0;i<depth;i++){m.refine(k);k+=corner;}
  for(const c of m.cells){
    const x=c.x+2**(-c.l-1),y=c.y+2**(-c.l-1),z=c.z+2**(-c.l-1);
    c.q.set(gasState(m.volume(c),1+.2*Math.sin(3*x+2*y),[.2*x,-.15*y,.1*z],100+20*Math.cos(2*x+3*z)));
  }
  const bodies=new GravitySystem(body?[{id:'one',mass:2,position:[1,1,1],velocity:[.2,.1,-.1]}]:[],{G:0});
  return new ConservationWorld({mesh:m,bodies,interfaces:surfaces?six:[]});
}
function snapshot(w){
  return {cells:w.mesh.cells.map(c=>[c.key,...c.q]),ticks:w.mesh.ticks,time:w.mesh.time,
    bodyTime:w.bodies.time,bodies:w.bodies.bodies,surface:w.interfaces.snapshot(),ledger:[...w.ledger.external],
    entries:w.ledger.entries,report:w.lastChronos};
}
const scenarios=[
  {corner:0,depth:3,B:2,surfaces:true,body:true,adapt:true},
  {corner:7,depth:4,B:2,surfaces:false,body:false,adapt:true},
  {corner:1,depth:3,B:4,surfaces:false,body:true,adapt:false},
  {corner:6,depth:3,B:2,surfaces:true,body:false,adapt:false},
  {corner:0,depth:6,B:2,surfaces:false,body:false,adapt:false},
  {corner:0,depth:1,B:4,surfaces:true,body:true,adapt:false}
];
for(const s of scenarios){
  const args=[s.corner,s.depth,s.B,s.surfaces,s.body],a=make(reference,...args),b=make(candidate,...args);
  const key='r'+String(s.corner).repeat(s.depth);
  for(let k=0;k<16;k++){
    if(s.adapt&&k===4){a.refine(key);b.refine(key);}
    if(s.adapt&&k===8){a.coarsen(key);b.coarsen(key);}
    if(k===10){
      // A named external perturbation at a synchronization barrier tests
      // that cached primitive values cannot survive caller-owned state edits.
      for(const w of [a,b]){
        const c=w.mesh.cells[0],q=c.q[4],d=q*.01;c.q[4]=q+d;
        w.ledger.recordExternal('differential test heater',Float64Array.of(0,0,0,0,c.q[4]-q));
      }
    }
    const dt=a.mesh.stableMacroDt(.3);
    assert.equal(dt,b.mesh.stableMacroDt(.3));
    a.stepSubcycled(dt);b.stepSubcycled(dt);
    assert.deepEqual(snapshot(b),snapshot(a));
    assert(Math.max(...b.audit([100,1000,1000,1000,1e5]).normalized)<1e-12);
  }
  console.log('PASS exact replay '+JSON.stringify(s));
}
console.log(`${scenarios.length}/${scenarios.length} published C0.3 differential replays passed (96 macro windows)`);
