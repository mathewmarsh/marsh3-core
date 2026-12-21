import assert from 'node:assert/strict';
import {ConservationWorld,InterfaceRegistry,OctreeMesh,GravitySystem,gasState,vector,sum,scale,Ledger,idealGas,boundLangmuir} from '../src/index.mjs';
let passed=0;
const near=(x,y,t=1e-10)=>assert(Math.abs(x-y)<=t,`${x} vs ${y} tolerance ${t}`);
const equalQ=(a,b,t=1e-10)=>a.forEach((v,i)=>near(v,b[i],t));
const test=(name,fn)=>{fn();passed++;console.log('PASS '+name);};
const config=(changes={})=>({id:'wall',axis:0,side:-1,capacityPerArea:.05,substrateMassPerArea:2,
  substrateEnergyPerArea:100,bindingJPerKg:60,ka:4,kd:.3,desorbSpecificEnergy:20,...changes});
function make({length=2,rho=1,velocity=[0,0,0],pressure=100,interfaces=[config()],bodies=[]}={}){
  const mesh=new OctreeMesh({length,initial:gasState(length**3,rho,velocity,pressure)});
  return new ConservationWorld({mesh,bodies:new GravitySystem(bodies,{G:0}),interfaces});
}
const advance=(w,n)=>{for(let i=0;i<n;i++)w.step(w.mesh.stableDt());};
const audit=w=>Math.max(...w.audit([100,1000,1000,1000,1e5]).normalized);
const state=w=>JSON.stringify({mesh:[...w.mesh.leaves.values()].map(c=>[c.key,...c.q]),
  meshTime:w.mesh.time,ticks:w.mesh.ticks,bodies:w.bodies.bodies,
  bodyTime:w.bodies.time,interfaces:w.interfaces.snapshot(),entries:w.ledger.entries,
  ledger:[...w.ledger.external]});
test('Surface patches own their physical inventories exactly once in the world ledger',()=>{
  const w=make({interfaces:[config({initialCoverage:.5})]});
  assert.equal(w.interfaces.count,1);
  const [p]=w.interfaces.patches();
  assert.equal(p.id,'wall/r');near(p.area,4);near(p.capacity,.2);near(p.boundMass,.1);
  assert.deepEqual(p.center,[0,1,1]);assert.deepEqual(p.normal,[-1,0,0]);
  near(w.inventory()[0],8+8+.1);
  near(w.inventory()[4],w.mesh.inventory()[4]+400-6);
  equalQ(w.ledger.initial,w.inventory());
});
test('Duplicate IDs and duplicate boundary ownership are rejected',()=>{
  assert.throws(()=>make({interfaces:[config(),config({axis:1})]}));
  assert.throws(()=>make({interfaces:[config(),config({id:'other'})]}));
  assert.throws(()=>make({interfaces:[config({axis:3})]}));
  assert.throws(()=>make({interfaces:[config({substrateMassPerArea:0})]}));
});
test('Actual Euler world step adsorbs gas into interface and accounts energy',()=>{
  const w=make(),start=w.mesh.inventory()[0];
  advance(w,40);const [p]=w.interfaces.patches();
  assert(p.boundMass>0);near(start-w.mesh.inventory()[0],p.boundMass);
  assert(p.substrate[4]>400);assert(p.bindingEnergy<0);
  assert(audit(w)<1e-13);assert.equal(w.interfaces.time,w.mesh.time);
  console.log('  bound mass',p.boundMass.toFixed(9),'normalized residual',audit(w).toExponential(3));
});
test('Stationary surface reaction impulse is externally accounted for',()=>{
  const w=make({velocity:[2,1,-.5]});
  advance(w,10);const reactions=w.audit([100,1000,1000,1000,1e5]).sources;
  const support=reactions['stationary interface support reaction'];
  assert(support);near(support[0],0);near(support[4],0);
  assert(Math.hypot(...support.slice(1,4))>0);assert(audit(w)<1e-13);
});
test('Desorption spends substrate energy and adds gas at a fixed surface',()=>{
  const w=make({interfaces:[config({initialCoverage:1,ka:0,kd:2})]});
  const initial=w.mesh.inventory()[0],sub=w.interfaces.patches()[0].substrate[4];
  advance(w,20);const p=w.interfaces.patches()[0],released=.2-p.boundMass;
  assert(released>0);near(w.mesh.inventory()[0]-initial,released);
  near(sub-p.substrate[4],released*(60+20));assert(audit(w)<1e-13);
});
test('Surface capacity is bounded and zero-rate surfaces are inert',()=>{
  const w=make({interfaces:[config({ka:200,kd:0})]});advance(w,60);
  const p=w.interfaces.patches()[0];assert(p.coverage<=1+1e-14);assert(p.coverage>.99);assert(audit(w)<1e-13);
  const z=make({interfaces:[config({ka:0,kd:0,initialCoverage:.3})]});
  const before=z.interfaces.inventory();advance(z,3);equalQ(z.interfaces.inventory(),before,0);
});
test('World refinement divides boundary area into four actual 2D children',()=>{
  const w=make({interfaces:[config({initialCoverage:.5})]});
  const initial=w.inventory(),surface=w.interfaces.inventory();
  w.refine('r');assert.equal(w.interfaces.count,4);
  const keys=w.interfaces.patches().map(p=>p.cellKey);
  assert.deepEqual(keys,['r0','r2','r4','r6']);
  for(const p of w.interfaces.patches()){near(p.area,1);near(p.capacity,.05);near(p.boundMass,.025);}
  equalQ(w.interfaces.inventory(),surface);equalQ(w.inventory(),initial);
  w.refine('r0');assert.equal(w.interfaces.count,7);
  assert(w.interfaces.patches().some(p=>p.cellKey==='r00'));
  equalQ(w.inventory(),initial);assert(audit(w)<1e-13);
  w.coarsen('r0');w.coarsen('r');assert.equal(w.interfaces.count,1);
  equalQ(w.inventory(),initial);equalQ(w.interfaces.inventory(),surface);
});
test('Uneven occupancy coarsens by extensive sums rather than averaging coverage',()=>{
  const w=make();w.refine('r');w.refine('r0');
  // Real reaction at unequal adjacent concentrations yields uneven coverage.
  const dirty=w.mesh.get('r02');
  const q=dirty.q.slice();dirty.q.set(scale(q,1.2));
  w.ledger.recordExternal('test gas feed',sum([dirty.q,scale(q,-1)]));
  advance(w,15);
  const children=w.interfaces.patches().filter(p=>p.cellKey.startsWith('r0'));
  assert.equal(children.length,4);assert(new Set(children.map(p=>p.coverage)).size>1);
  const expected=children.reduce((s,p)=>s+p.boundMass,0);
  const old=w.inventory();w.coarsen('r0');
  const p=w.interfaces.patches().find(p=>p.cellKey==='r0');near(p.boundMass,expected);
  equalQ(w.inventory(),old);assert(audit(w)<1e-13);
});
test('Topology-only direct mesh change reconciles before synchronized step',()=>{
  const w=make();w.mesh.refine('r');
  assert.equal(w.interfaces.count,1);
  w.step(w.mesh.stableDt());assert.equal(w.interfaces.count,4);assert(audit(w)<1e-13);
});
test('Interior refinements do not duplicate exterior surface owners',()=>{
  const w=make();w.refine('r');const before=w.interfaces.inventory();
  w.refine('r1');assert.equal(w.interfaces.count,4);equalQ(w.interfaces.inventory(),before);
});
test('All six face orientations, corner cells, and mixed levels remain conservative',()=>{
  const defs=[0,1,2].flatMap(axis=>[-1,1].map(side=>config({id:'s'+axis+side,axis,side})));
  const w=make({interfaces:defs,velocity:[.5,-.3,.2]});
  w.refine('r');w.refine('r0');w.refine('r7');advance(w,12);
  assert.equal(w.interfaces.count,42); // 24 initial + nine for each refined corner
  for(const d of defs)near(w.interfaces.patches().filter(p=>p.surfaceId===d.id).reduce((s,p)=>s+p.area,0),4);
  assert(audit(w)<1e-12);
});
test('Composite rollback after Euler and body advancement on insufficient desorption heat',()=>{
  const w=make({interfaces:[config({initialCoverage:.9,ka:0,kd:2,substrateEnergyPerArea:0})],
    bodies:[{id:'marker',mass:2,position:[1,1,1],velocity:[.1,0,0]}]});
  w.refine('r');const before=state(w);
  assert.throws(()=>w.step(w.mesh.stableDt()),/Nonphysical/);
  assert.equal(state(w),before);
});
test('Invalid clock and invalid checkpoint reject atomically',()=>{
  const w=make();w.interfaces.time=1e-20;const before=state(w);
  assert.throws(()=>w.step(w.mesh.stableDt()),/Unsynchronized interface clock/);assert.equal(state(w),before);
  w.interfaces.time=0;
  const snap=w.interfaces.snapshot();snap.patches[0].substrate[4]=-2;
  const old=state(w);assert.throws(()=>w.interfaces.restore(snap));assert.equal(state(w),old);
});
test('Coupled reference supports microscopic geometry and preserves area-scaled quantities',()=>{
  const length=1e-6,w=make({length,rho:1,interfaces:[config({capacityPerArea:1e-7,substrateMassPerArea:1e-4,substrateEnergyPerArea:1e-4})]});
  const inv=w.inventory();w.refine('r');w.refine('r0');
  const now=w.inventory();inv.forEach((v,i)=>near(v,now[i],Math.max(1e-40,Math.abs(v)*1e-13)));
  advance(w,5);
  const err=Math.max(...w.audit([1e-15,1e-13,1e-13,1e-13,1e-12]).normalized);assert(err<1e-10);
  const p=w.interfaces.patches();near(p.reduce((s,p)=>s+p.area,0),length**2,1e-26);
});
test('Deterministic repeated world refinement, reaction, and restriction',()=>{
  function run(){
    const w=make();w.refine('r');advance(w,2);w.refine('r0');advance(w,3);
    w.coarsen('r0');advance(w,2);w.coarsen('r');advance(w,2);assert(audit(w)<1e-13);return state(w);
  }
  assert.equal(run(),run());
});
console.log(`${passed}/${passed} interface checks passed`);
