import assert from 'node:assert/strict';
import {BlockMesh,OctreeMesh,DyadicIndex,keyAt,address,gasState,Ledger,GravitySystem,ConservationWorld,vector,scale,sum} from '../src/index.mjs';
let passed=0;
const test=(name,fn)=>{fn();passed++;console.log('PASS '+name);};
const near=(a,b,t=1e-10)=>assert(Math.abs(a-b)<=t,`${a} versus ${b}, tolerance ${t}`);
const qNear=(a,b,t=1e-10)=>a.forEach((v,i)=>near(v,b[i],t));
const rootState=()=>gasState(64,1.2,[1,-.4,.6],100);
const block=(settings={})=>new BlockMesh({length:4,blockSize:2,initial:rootState(),...settings});
const signature=f=>[f.axis,f.left?.key??'-',f.right?.key??'+',f.area].join(':');
const faces=m=>m.faces().map(signature).sort();
function sameReference(mesh){
  const ref=new OctreeMesh({length:mesh.length,gamma:mesh.gamma,maxLevel:16,initial:mesh.inventory()});
  function visit(k){if(mesh.leaves.has(k)){ref.get(k).q.set(mesh.get(k).q);return;}
    for(const child of ref.refine(k))visit(child);}
  visit('r');return ref;
}
const scales=[100,1000,1000,1000,1e5],audit=(m,l)=>Math.max(...l.audit(m.inventory(),scales).normalized);
const snapshots=m=>JSON.stringify([...m.leaves].map(([k,c])=>[k,...c.q]));
const surfDef=(id='wall',axis=0,side=-1,changes={})=>({id,axis,side,capacityPerArea:.03,
  substrateMassPerArea:3,substrateEnergyPerArea:150,bindingJPerKg:80,ka:3,kd:.3,
  desorbSpecificEnergy:40,initialCoverage:.1,...changes});
const world=(mesh,interfaces=[surfDef()])=>new ConservationWorld({mesh,bodies:new GravitySystem([],{G:0}),interfaces});

test('Dyadic integer addresses round trip through all supported depths',()=>{
  for(let l=0;l<=16;l++){
    const n=2**l,ix=n-1,iy=Math.floor(n/3),iz=Math.floor(n/2);
    assert.deepEqual(address(keyAt(l,ix,iy,iz)),{l,ix,iy,iz});
  }
  assert.throws(()=>keyAt(2,4,0,0));assert.throws(()=>address('r8'));
});
test('Fixed-size resident blocks own typed cell states, not duplicated parent data',()=>{
  const m=block({blockSize:4});
  assert.equal(m.blockCount,1);assert.equal(m.count,64);assert.equal(m.stateBytes,64*40);
  assert.equal(m.get('r00').q.buffer,m.blockAt('r').state.buffer);
  qNear(m.inventory(),rootState());
  let p=m.leafAt(.1,.1,.1);assert.equal(p.key,'r00');
  p.q[4]+=1;near(m.blockAt('r').state[4],p.q[4]);
});
test('Conservative nonuniform prolongation and restriction recover every parent cell',()=>{
  const m=block();let i=0;
  for(const c of m.cells)c.q.set(gasState(m.volume(c),1+(i++/16),[i*.01,-.1,.3],100+i));
  const before=new Map(m.cells.map(c=>[c.key,c.q.slice()])),inv=m.inventory();
  m.refine('r');assert.equal(m.count,64);qNear(m.inventory(),inv);
  for(const [key,q] of before)qNear(sum(Array.from({length:8},(_,n)=>m.get(key+n).q)),q);
  m.coarsen('r');for(const [key,q] of before)qNear(m.get(key).q,q,1e-12);
});
test('Boundary and coarse/fine face table matches the independent plane-overlap reference',()=>{
  const m=block();m.refine('r');m.refine('r0');m.refine('r01');
  const ref=sameReference(m);
  assert.deepEqual(faces(m),faces(ref));near(m.topologyError(),0);
  assert.equal(new Set(faces(m)).size,m.faces().length);
  assert.equal(m.faceTable.left.length,m.faces().length);
});
test('Explicit neighbor query is reciprocal, area-conservative, and 2:1 face balanced',()=>{
  const m=block();m.refine('r');m.refine('r0');m.refine('r01');
  let mixed=0;
  for(const c of m.cells)for(let a=0;a<3;a++)for(const side of [-1,1]){
    const ns=m.neighbors(c.key,a,side);
    if(ns.length)near(ns.reduce((s,n)=>s+n.area,0),(m.length*2**(-c.l))**2);
    for(const n of ns){
      assert(Math.abs(n.levelDelta)<=1);if(n.levelDelta)mixed++;
      const back=m.neighbors(n.key,a,-side).find(q=>q.key===c.key);
      assert(back);near(back.area,n.area);
    }
  }assert(mixed>0);assert.equal(m.balanceError(),0);
});
test('Balance closure automatically refines a coarse adjacent block',()=>{
  const m=block();m.refine('r');m.refine('r0');assert(m.blocks.has('r1'));
  m.refine('r01');assert(!m.blocks.has('r1'));assert(m.blocks.has('r10'));
  assert.equal(m.balanceError(),0);qNear(m.inventory(),rootState());
});
test('Coarsening that would violate balance rejects without changing topology or state',()=>{
  const m=block();m.refine('r');m.refine('r0');m.refine('r01');const old=snapshots(m),keys=m.blockKeys;
  assert.throws(()=>m.coarsen('r1'),/2:1/);assert.equal(snapshots(m),old);assert.deepEqual(m.blockKeys,keys);
});
test('Budget and max level reject even a partial balancing cascade atomically',()=>{
  const m=block({maxBlocks:22,maxCells:176});m.refine('r');m.refine('r0');
  const old=snapshots(m),table=m.faceTable;assert.throws(()=>m.refine('r01'),/budget/);
  assert.equal(snapshots(m),old);assert.equal(m.faceTable,table);
  const z=block({maxLevel:1});z.refine('r');assert.throws(()=>z.refine('r0'),/Maximum/);
});
test('Highly refined sparse corner does not allocate a uniform finest grid',()=>{
  const m=block({maxLevel:15});let k='r';
  for(let i=0;i<12;i++){m.refine(k);k+='0';}
  assert.equal(m.blockCount,85);assert.equal(m.count,680);assert.equal(m.maxCellLevel,13);
  assert(m.uniformFinestCells>500000000000n);assert(m.residentRatio<2e-9);
  assert.equal(m.stateBytes,27200);near(m.topologyError(),0);assert.equal(m.balanceError(),0);
  qNear(m.inventory(),rootState(),1e-10);
});
test('Seeded randomized mixed-depth adaptations preserve area, balance and inventory',()=>{
  const m=block({maxLevel:5});let seed=20261221;
  for(let i=0;i<20;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const eligible=[...m.blocks.values()].filter(p=>p.l<4);
    m.refine(eligible[seed%eligible.length].key);
  }assert.equal(m.balanceError(),0);assert(m.topologyError()<1e-12);qNear(m.inventory(),rootState(),1e-9);
});
test('Packed Euler kernel matches reference CFL and cell trajectories on mixed meshes',()=>{
  const m=block();m.refine('r');m.refine('r0');m.refine('r01');
  const p=m.get('r0100');p.q.set(gasState(m.volume(p),2,[2,.5,-1],180));
  const ref=sameReference(m),a=new Ledger(m.inventory()),b=new Ledger(ref.inventory());
  let worst=0;
  for(let i=0;i<20;i++){
    const dt=m.stableDt();near(dt,ref.stableDt(),1e-14);
    m.step(dt,a);ref.step(dt,b);
    for(const c of m.cells)c.q.forEach((v,k)=>worst=Math.max(worst,Math.abs(v-ref.get(c.key).q[k])));
  }
  assert(worst<1e-10);assert(audit(m,a)<1e-12);assert(audit(ref,b)<1e-12);
  console.log('  maximum absolute cell difference',worst.toExponential(3));
});
test('Uniform stationary gas has no spurious motion across mixed-level faces',()=>{
  const m=block({initial:gasState(64,1,[0,0,0],100)});m.refine('r');m.refine('r0');m.refine('r01');
  const l=new Ledger(m.inventory());for(let i=0;i<10;i++)m.step(m.stableDt(),l);
  for(const c of m.cells)for(let k=1;k<=3;k++)near(c.q[k],0,1e-12);
  assert(audit(m,l)<1e-12);
});
test('Packed Euler CFL rejection is transactional',()=>{
  const m=block();const old=snapshots(m),l=new Ledger(m.inventory());
  assert.throws(()=>m.step(m.stableDt(.5)*2,l),/CFL/);
  assert.equal(snapshots(m),old);assert.equal(m.time,0);assert.equal(l.entries,0);
});
test('Cached face topology and scratch storage survive normal ticks without rebuild',()=>{
  const m=block();const faces=m.faces(),table=m.faceTable,l=new Ledger(m.inventory());
  for(let i=0;i<3;i++)m.step(m.stableDt(),l);
  assert.equal(m.faces(),faces);assert.equal(m.faceTable,table);
  const scratch=m._scratch;m.step(m.stableDt(),l);assert.equal(m._scratch,scratch);
  m.refine('r');assert.notEqual(m.faces(),faces);assert.notEqual(m.faceTable,table);
});
test('Block surface refinement uses four children per physical parent face',()=>{
  const m=block(),w=world(m),before=w.inventory(),si=w.interfaces.inventory();
  assert.equal(w.interfaces.count,4);w.refine('r');assert.equal(w.interfaces.count,16);
  qNear(w.inventory(),before);qNear(w.interfaces.inventory(),si);
  w.refine('r0');assert.equal(w.interfaces.count,28);qNear(w.inventory(),before);
  w.refine('r01');assert.equal(m.balanceError(),0);
  qNear(w.inventory(),before,1e-9);qNear(w.interfaces.inventory(),si,1e-9);
  const area=w.interfaces.patches().reduce((s,p)=>s+p.area,0);near(area,16);
});
test('Coupled surface physics and conservative restriction preserve inventories on blocks',()=>{
  const m=block(),w=world(m),initial=w.inventory();
  w.refine('r');w.refine('r0');const bound=w.interfaces.boundMass();
  for(let i=0;i<15;i++)w.step(m.stableDt());
  assert(w.interfaces.boundMass()>bound);
  const state=w.inventory();w.coarsen('r0');w.coarsen('r');
  qNear(w.inventory(),state,1e-9);assert(Math.max(...w.audit(scales).normalized)<1e-12);
  near(initial[0],w.inventory()[0],1e-10);
});
test('All six active surfaces preserve budgets through automatic balancing and reaction',()=>{
  const defs=[0,1,2].flatMap(a=>[-1,1].map(s=>surfDef('wall'+a+s,a,s)));
  const m=block(),w=world(m,defs);
  w.refine('r');w.refine('r0');w.refine('r01');
  for(let i=0;i<8;i++)w.step(m.stableDt());
  for(const d of defs)near(w.interfaces.patches().filter(p=>p.surfaceId===d.id).reduce((s,p)=>s+p.area,0),16);
  const error=Math.max(...w.audit(scales).normalized);assert(error<1e-12);
  console.log('  combined six-surface normalized residual',error.toExponential(3));
});
test('Block and reference worlds match on shared interface topology and coupled ticks',()=>{
  const m=block(),a=world(m);a.refine('r');a.refine('r0');
  const ref=sameReference(m),b=world(ref);
  // a started with a uniform preloaded surface; reference creation at the
  // matching resolution partitions identical initial physical inventories.
  qNear(a.inventory(),b.inventory());
  for(let i=0;i<8;i++){const dt=m.stableDt();a.step(dt);b.step(dt);}
  for(const c of m.cells)qNear(c.q,ref.get(c.key).q,1e-9);
  near(a.interfaces.boundMass(),b.interfaces.boundMass(),1e-10);
  qNear(a.inventory(),b.inventory(),1e-9);
});
test('Interface failure restores packed volume, surface, clocks and ledger',()=>{
  const m=block(),w=world(m,[surfDef('cold',0,-1,{initialCoverage:.9,ka:0,kd:1,substrateEnergyPerArea:0})]);
  w.refine('r');const old=snapshots(m),si=JSON.stringify(w.interfaces.snapshot()),table=m.faceTable;
  assert.throws(()=>w.step(m.stableDt()),/Nonphysical/);
  assert.equal(snapshots(m),old);assert.equal(JSON.stringify(w.interfaces.snapshot()),si);
  assert.equal(m.time,0);assert.equal(w.bodies.time,0);assert.equal(w.ledger.entries,0);assert.equal(m.faceTable,table);
});
test('World adaptation restores block topology if interface remapping rejects',()=>{
  const m=block(),w=world(m),old=snapshots(m),keys=m.blockKeys,table=m.faceTable;
  const original=w.interfaces.sync;w.interfaces.sync=()=>{throw Error('injected remap failure')};
  assert.throws(()=>w.refine('r'),/injected/);w.interfaces.sync=original;
  assert.equal(snapshots(m),old);assert.deepEqual(m.blockKeys,keys);assert.equal(m.faceTable,table);assert.equal(w.interfaces.count,4);
});
test('Microscopic length uses physical surface area and conserves extensive state',()=>{
  const length=1e-6,m=new BlockMesh({length,blockSize:2,initial:gasState(length**3,1,[0,0,0],100)});
  const w=world(m,[surfDef('micro',2,1,{initialCoverage:0,capacityPerArea:1e-7,
    substrateMassPerArea:1e-4,substrateEnergyPerArea:1e-4})]);
  const before=w.inventory();w.refine('r');w.refine('r7');
  before.forEach((v,i)=>near(v,w.inventory()[i],Math.max(1e-40,Math.abs(v)*1e-13)));
  for(let i=0;i<4;i++)w.step(m.stableDt());
  near(w.interfaces.patches().reduce((s,p)=>s+p.area,0),length**2,1e-26);
  assert(Math.max(...w.audit([1e-15,1e-13,1e-13,1e-13,1e-12]).normalized)<1e-10);
});
console.log(`${passed}/${passed} topology checks passed`);
