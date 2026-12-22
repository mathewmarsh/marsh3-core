import assert from 'node:assert/strict';
import {BlockMesh,OctreeMesh,ConservationWorld,GravitySystem,FluxRegister,gasState,vector,zero,sum} from '../src/index.mjs';
let n=0;
const test=(name,fn)=>{fn();n++;console.log('PASS '+name);};
const max=a=>Math.max(...a);
const Qnear=(a,b,t=1e-10)=>a.forEach((x,i)=>assert(Math.abs(x-b[i])<=t,`${x} != ${b[i]} (component ${i})`));
const full={u0:0,u1:2,v0:0,v1:2,t0:0,t1:2};
const patch=(u,v,t)=>({u0:u,u1:u+1,v0:v,v1:v+1,t0:t,t1:t+1});
const tile=(r,side,q)=>{for(let t=0;t<2;t++)for(let v=0;v<2;v++)for(let u=0;u<2;u++)r.add(side,q,patch(u,v,t));};
const def=(axis,side,extra={})=>({id:`wall${axis}:${side}`,axis,side,capacityPerArea:.03,substrateMassPerArea:3,substrateEnergyPerArea:150,
  bindingJPerKg:80,ka:3,kd:.3,desorbSpecificEnergy:40,initialCoverage:.1,...extra});
const six=[0,1,2].flatMap(a=>[-1,1].map(s=>def(a,s)));
function mesh({B=2,depth=3,corner=0,seeded=true}={}){
  const m=new BlockMesh({length:4,blockSize:B,initial:gasState(64,1,[0,0,0],100)});
  let key='r';for(let i=0;i<depth;i++){m.refine(key);key+=corner;}
  if(seeded)for(const c of m.cells){
    const x=c.x+2**(-c.l-1),y=c.y+2**(-c.l-1),z=c.z+2**(-c.l-1);
    c.q.set(gasState(m.volume(c),1+.2*Math.sin(3*x+2*y),[.2*x,-.15*y,.1*z],100+20*Math.cos(2*x+3*z)));
  }
  return m;
}
const world=(m,interfaces=[],body=false)=>new ConservationWorld({mesh:m,interfaces,bodies:new GravitySystem(body?[{id:'body',mass:2,position:[1,1,1],velocity:[.2,.1,-.1]}]:[],{G:0})});
const audit=w=>max(w.audit([100,1000,1000,1000,1e5]).normalized);
const state=w=>JSON.stringify({cells:w.mesh.cells.map(c=>[c.key,...c.q]),ticks:w.mesh.ticks,time:w.mesh.time,
  bodyTime:w.bodies.time,bodies:w.bodies.bodies,interfaces:w.interfaces.snapshot(),
  entries:w.ledger.entries,external:[...w.ledger.external],report:w.lastChronos});
const macro=w=>w.stepSubcycled(w.mesh.stableMacroDt(.3));

test('Exact register rejects duplicate quadrants even with matching total area-time',()=>{
  const r=new FluxRegister(4,2),q=vector(1,.2,.3,.4,5);
  r.add('coarse',q,full);r.add('fine',q,patch(0,0,0));
  const before=r.fine;assert.throws(()=>r.add('fine',q,patch(0,0,0)),/Overlapping/);
  Qnear(r.fine,before,0);assert.throws(()=>r.correction(),/Incomplete/);
  for(let t=0;t<2;t++)for(let v=0;v<2;v++)for(let u=0;u<2;u++)if(u||v||t)r.add('fine',q,patch(u,v,t));
  Qnear(r.consume(),zero(),1e-14);assert.throws(()=>r.consume());
});
test('Register rejects partial overlap, fractional, reversed, out-of-window and anonymous patches atomically',()=>{
  const r=new FluxRegister(1,.5),q=vector(1,2,3,4,5);
  r.add('fine',q,patch(1,1,1));
  for(const p of [full,{...full,u0:.5},{...full,t1:3},{...full,v0:2},{...full,t0:-1},1,undefined]){
    const before=r.fine;assert.throws(()=>r.add('fine',q,p));Qnear(r.fine,before,0);
  }
  assert.throws(()=>r.add('fine',vector(NaN),patch(0,0,0)));
  r.add('fine',q,patch(0,0,0));
});
test('Independent tilings and nonuniform flux reconcile signed five-component budget',()=>{
  const r=new FluxRegister(4,2),c=vector(.5,.1,-.2,.3,2),fine=vector(.25,-.2,.1,.4,1);
  r.add('coarse',c,full);tile(r,'fine',fine);
  const a=vector(20,1,2,3,100),b=vector(15,-1,-2,-3,100),before=sum([a,b]);
  a.set(a.map((x,k)=>x-r.coarse[k]));b.set(b.map((x,k)=>x+r.fine[k]));
  r.reflux(a);Qnear(sum([a,b]),before);assert(r.closed);assert.throws(()=>r.reflux(a));
});
test('Nonphysical reflux does not mutate state or consume register',()=>{
  const r=new FluxRegister(1,1),q=vector(2,0,0,0,10);
  r.add('coarse',zero(),full);r.add('fine',vector(3),full);
  const before=q.slice();assert.throws(()=>r.reflux(q));Qnear(q,before,0);assert.equal(r.closed,false);
});
test('Uniform level matches independent synchronous packed kernel including surface split',()=>{
  const a=world(mesh({depth:1}),six),b=world(mesh({depth:1}),six);
  for(let i=0;i<10;i++){const dt=a.mesh.stableDt(.3);const r=a.stepSubcycled(dt);b.step(dt);assert.equal(r.refluxes,0);assert.equal(r.synchronizationTicks,1);}
  for(const c of a.mesh.cells)Qnear(c.q,b.mesh.get(c.key).q,2e-11);
  Qnear(a.inventory(),b.inventory(),1e-10);
  assert(Math.abs(a.interfaces.boundMass()-b.interfaces.boundMass())<1e-12);
});
test('Three levels advance 1:2:4 with integer clocks and fewer cell updates than synchronized finest stepping',()=>{
  const w=world(mesh({depth:3}));const dt=w.mesh.stableMacroDt(.3),fine=w.mesh.stableDt(.3);
  assert(dt/fine>3.9);const r=w.stepSubcycled(dt);
  assert.deepEqual(r.levels.map(x=>x.steps),[1,2,4]);
  assert(r.levels.every(x=>x.clock===4));assert(r.cellUpdates<w.mesh.count*4);
  assert(r.refluxes>0&&r.maxAbsRefluxCorrection.some(x=>x>0));assert.equal(w.mesh.ticks,1);
  assert.equal(w.mesh.time,w.bodies.time);assert(audit(w)<1e-13);
});
test('Mixed stationary gas remains stationary across every orientation and depth',()=>{
  for(const corner of [0,7,1,6]){
    const w=world(mesh({corner,depth:3,seeded:false}));
    for(let j=0;j<5;j++)macro(w);
    for(const c of w.mesh.cells)Qnear(c.q,gasState(w.mesh.volume(c),1,[0,0,0],100),1e-12);
    assert(audit(w)<1e-13);
  }
});
test('All five components conserve during nonuniform multilevel transport and wall reactions',()=>{
  let worst=0;
  for(const corner of [0,7]){
    const w=world(mesh({corner,depth:4}),[],true);for(let j=0;j<20;j++){macro(w);worst=Math.max(worst,audit(w));}
    assert(w.ledger.external.has('stationary wall reaction'));
    assert.equal(w.ledger.external.get('stationary wall reaction')[0],0);
    assert.equal(w.ledger.external.get('stationary wall reaction')[4],0);
  }
  console.log('  normalized residual',worst.toExponential(6));assert(worst<1e-12);
});
test('Deterministic replay is bit-identical for state, ledger, clocks and diagnostics',()=>{
  const a=world(mesh(),six,true),b=world(mesh(),six,true);
  for(let i=0;i<12;i++){macro(a);macro(b);assert.equal(state(a),state(b));}
});
test('All six surface owners update on their cell-local clocks and retain separate inventories',()=>{
  const w=world(mesh({depth:3}),six),before=w.interfaces.boundMass(),r=macro(w);
  const expected=w.interfaces.patches().reduce((n,p)=>n+r.levels.find(l=>l.level===w.mesh.get(p.cellKey).l).steps,0);
  assert.equal(r.surfaceUpdates,expected);assert(r.surfaceUpdates>w.interfaces.count);
  assert(w.interfaces.boundMass()>before);assert.equal(w.interfaces.time,w.mesh.time);assert(audit(w)<1e-12);
  for(const d of six)assert(Math.abs(w.interfaces.patches().filter(p=>p.surfaceId===d.id).reduce((a,p)=>a+p.area,0)-16)<1e-12);
  for(let i=0;i<12;i++)macro(w);
  const err=audit(w);console.log('  six-surface normalized residual',err.toExponential(6));assert(err<1e-12);
});
test('Adaptation at a synchronization boundary remaps surface owners and rebuilds time plan',()=>{
  const w=world(mesh({depth:2}),six);macro(w);
  const a=w.inventory(),clock=w.mesh.time;w.refine('r00');
  Qnear(w.inventory(),a,1e-9);assert.equal(w.mesh.time,clock);assert.deepEqual(macro(w).levels.map(x=>x.steps),[1,2,4]);
  const b=w.inventory();w.coarsen('r00');Qnear(w.inventory(),b,1e-9);
  assert.deepEqual(macro(w).levels.map(x=>x.steps),[1,2]);assert(audit(w)<1e-12);
});
test('Invalid macro CFL, unsupported reference mesh and unsynchronized owner reject before physical mutation',()=>{
  const w=world(mesh(),six,true),before=state(w);
  assert.throws(()=>w.stepSubcycled(w.mesh.stableMacroDt(.5)*1.1),/CFL/);assert.equal(state(w),before);
  assert.throws(()=>w.stepSubcycled(NaN));assert.equal(state(w),before);
  w.bodies.time=1;const bad=state(w);assert.throws(()=>macro(w),/Unsynchronized/);assert.equal(state(w),bad);
  const x=new ConservationWorld({mesh:new OctreeMesh(),bodies:new GravitySystem([])});
  assert.throws(()=>x.stepSubcycled(.01),/BlockMesh/);
});
test('A genuinely nonphysical surface stage rolls back full macro including already advanced fine owners',()=>{
  const w=world(mesh({depth:3}),[def(0,1,{initialCoverage:.9,ka:0,kd:1,substrateEnergyPerArea:0})],true),before=state(w);
  assert.throws(()=>macro(w),/Nonphysical/);assert.equal(state(w),before);
});
test('Evolving fine reaction can tighten CFL mid-macro and triggers atomic rejection',()=>{
  const w=world(mesh({depth:3}),[def(0,-1,{initialCoverage:.9,ka:0,kd:1e6,substrateEnergyPerArea:1e9,desorbSpecificEnergy:1e8})]);
  const before=state(w);assert.throws(()=>macro(w),/Local time step violates CFL/);assert.equal(state(w),before);
});
test('Injected failure after several fine surface advances rolls back and clean retry equals replay',()=>{
  const a=world(mesh(),six,true),b=world(mesh(),six,true);macro(a);macro(b);
  const old=state(a),fn=a.interfaces._advancePatches;let calls=0;
  a.interfaces._advancePatches=function(...args){fn.apply(this,args);if(++calls===3)throw Error('late surface failure');};
  assert.throws(()=>macro(a),/late surface failure/);assert.equal(calls,3);assert.equal(state(a),old);
  a.interfaces._advancePatches=fn;macro(a);macro(b);assert.equal(state(a),state(b));
});
test('Failure after the entire mesh schedule and gravity mutation restores all physical owners and ledger',()=>{
  const w=world(mesh(),six,true);macro(w);const old=state(w),fn=w.bodies.step;
  w.bodies.step=function(dt){fn.call(this,dt);throw Error('late gravity failure');};
  assert.throws(()=>macro(w),/late gravity failure/);assert.equal(state(w),old);
  w.bodies.step=fn;macro(w);assert(audit(w)<1e-12);
});
test('Unrepresentable local clock is rejected, without advancing an owner',()=>{
  const w=world(mesh());w.mesh.time=w.bodies.time=2**50;const old=state(w);
  assert.throws(()=>w.stepSubcycled(.5),/Unrepresentable/);assert.equal(state(w),old);
});
test('Microscopic geometry retains scaled conservation',()=>{
  const length=1e-6,m=new BlockMesh({length,blockSize:2,initial:gasState(length**3,1,[0,0,0],100)});
  m.refine('r');m.refine('r0');const w=world(m,[def(0,-1,{capacityPerArea:1e-7,substrateMassPerArea:1e-4,substrateEnergyPerArea:1e-4})]);
  for(let i=0;i<6;i++)macro(w);
  assert(max(w.audit([1e-15,1e-13,1e-13,1e-13,1e-12]).normalized)<1e-10);
});
console.log(`${n}/${n} Chronos contract checks passed`);
