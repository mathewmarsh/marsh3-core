import assert from 'node:assert/strict';
import {vector,zero,kinetic,Ledger,exchange,fromPrimitive,UnitSystem,boost,coupledDrag,sum,OctreeMesh,gasState,idealGas,GravitySystem,G_SI,ConservationWorld,FrameTree,FluxRegister} from '../src/index.mjs';
let pass=0,fail=0;
const check=(name,f)=>{try{f();pass++;console.log('PASS '+name)}catch(e){fail++;console.error('FAIL '+name+'\n  '+e.stack)}};
const near=(a,b,t=1e-10)=>assert(Math.abs(a-b)<=t, `${a} vs ${b} tolerance ${t}`);
const vectorNear=(a,b,t=1e-10)=>Array.from(a).forEach((v,i)=>near(v,b[i],t));
const max=a=>Math.max(...a);
const uniform=()=>new OctreeMesh({length:4,initial:gasState(64,1.2,[0,0,0],100)});
const mixed=()=>{const m=uniform();m.refine('r');m.refine('r0');m.refine('r07');return m;};
const run=(m,n,ledger=new Ledger(m.inventory()))=>{for(let i=0;i<n;i++)m.step(m.stableDt(),ledger);return ledger;};
check('State carries extensive mass, 3D momentum and total energy',()=>{
  const q=fromPrimitive(2,[3,4,-2],7);vectorNear(q,[2,6,8,-4,36]);near(kinetic(q),29);
});
check('Paired transfer is conservative and invalid transfer rolls back',()=>{
  const a=fromPrimitive(10,[2,0,0],10), b=fromPrimitive(4,[0,0,0],10), before=sum([a,b]);
  exchange(a,b,vector(2,4,0,0,6));vectorNear(sum([a,b]),before);
  const saved=a.slice();assert.throws(()=>exchange(a,b,vector(100,0,0,0,0)));vectorNear(a,saved);
});
check('Named external injection is budgeted, unexplained drift is detected',()=>{
  const l=new Ledger(vector(1,0,0,0,3));l.recordExternal('feed',vector(2,1,0,0,4));l.recordExternal('feed',vector(1,0,0,0,1));
  vectorNear(l.audit(vector(4,1,0,0,8)).residual,zero());near(l.audit(vector(5,1,0,0,8)).residual[0],1);
});
check('Scale codec transforms AU/solar-mass/day quantities through SI',()=>{
  const u=new UnitSystem({length:149597870700,mass:1.98847e30,time:86400}),q=vector(1,2,-3,4,12);
  vectorNear(u.fromSI(u.toSI(q)),q,1e-12);
});
check('Galilean boost transforms momentum and total energy reversibly',()=>{
  const a=fromPrimitive(4,[1,2,3],20),v=[7,-3,12],b=boost(a,v);near(b[4]-kinetic(b),20);vectorNear(boost(b,v.map(x=>-x)),a);
});
check('Balanced drag transfers equal/opposite impulse and deposits heat',()=>{
  const a=fromPrimitive(3,[10,0,3],2),b=fromPrimitive(2,[-5,4,0],1),before=sum([a,b]);
  const old=kinetic(a)+kinetic(b),h=coupledDrag(a,b,.6);
  assert(h>0);near(h,old-kinetic(a)-kinetic(b));vectorNear(sum([a,b]),before);
});
check('Octree refinement preserves inventory and occupies eight children',()=>{
  const m=uniform(),q=m.inventory();m.refine('r');assert.equal(m.count,8);vectorNear(m.inventory(),q);
  m.refine('r3');assert.equal(m.count,15);vectorNear(m.inventory(),q);
});
check('Mixed-level topology covers all six faces with no gaps',()=>{
  const m=mixed();near(m.topologyError(),0);assert(m.faces().some(f=>f.left&&f.right&&f.left.l!==f.right.l));
});
check('Octree lookup returns correct child; outside returns null',()=>{
  const m=mixed();assert.equal(m.leafAt(.6,.1,.1).key,'r1');assert.equal(m.leafAt(.01,.01,.01).key,'r00');assert.equal(m.leafAt(1,0,0),null);
});
check('Coarsening retains mass, momentum and energy, thermalizes unresolved velocities',()=>{
  const m=uniform();m.refine('r');const a=m.get('r0'),b=m.get('r1');
  for(const [c,v] of [[a,3],[b,-3]])c.q=fromPrimitive(c.q[0],[v,0,0],c.q[4]);
  const q=m.inventory(),old=[...m.leaves.values()].reduce((s,c)=>s+kinetic(c.q),0);
  m.coarsen('r');vectorNear(m.inventory(),q);near(kinetic(m.get('r').q),0);assert(old>0);
});
check('Uniform stationary gas stays stationary across mixed-resolution seams',()=>{
  const m=mixed(),before=m.inventory(),l=run(m,25);vectorNear(m.inventory(),before,1e-10);
  assert(max(l.audit(m.inventory()).normalized)<1e-11);
  for(const c of m.leaves.values()){const g=idealGas(c.q,m.volume(c),m.gamma);near(g.rho,1.2);near(g.pressure,100);assert(max(g.velocity.map(Math.abs))<1e-12);}
});
check('3D pressure disturbance propagates across coarse/fine interface conservatively',()=>{
  const m=mixed(), c=m.get('r01');c.q=gasState(m.volume(c),1.4,[1,1,0],190);
  const l=run(m,100);const a=l.audit(m.inventory(),[100,100,100,100,1e4]);assert(max(a.normalized)<5e-13);
  assert(Math.abs(m.get('r1').q[1])>1e-5);assert(m.get('r1').q[0]!==8*1.2);
  console.log('  max normalized residual',max(a.normalized).toExponential(3));
});
check('Reflecting walls exchange impulse but no mass or energy',()=>{
  const m=uniform();m.get('r').q=gasState(64,1.2,[4,0,0],100);
  const l=run(m,6);const a=l.audit(m.inventory(),[100,1000,1000,1000,1e4]);
  near(a.sources['stationary wall reaction'][0],0);near(a.sources['stationary wall reaction'][4],0);
  assert(Math.abs(a.sources['stationary wall reaction'][1])>0);assert(max(a.normalized)<1e-12);
});
check('Oversized time step fails without changing the inventory or ledger',()=>{
  const m=mixed(),before=m.inventory(),l=new Ledger(before);
  assert.throws(()=>m.step(2*m.stableDt(.5),l));vectorNear(m.inventory(),before);assert.equal(l.entries,0);assert.equal(m.time,0);
});
check('Refinement and coarsening after propagation retain budget',()=>{
  const m=mixed(),l=run(m,3);m.coarsen('r07');m.refine('r4');run(m,8,l);
  assert(max(l.audit(m.inventory(),[100,100,100,100,1e4]).normalized)<1e-12);
});
check('Deeply nested root represents scale without volume allocation',()=>{
  const m=new OctreeMesh({length:1e12,maxLevel:16,initial:gasState(1e36,1e-15,[0,0,0],1e-8)});
  let key='r';const before=m.inventory();
  for(let i=0;i<16;i++){m.refine(key);key+='0';}
  assert.equal(m.count,113);assert(m.topologyError()<1e-12);assert(Math.abs(m.inventory()[0]/before[0]-1)<1e-13);
});
const AU=149597870700,Ms=1.98847e30,Me=5.9722e24;
function binary(){
  const m=Ms+Me,omega=Math.sqrt(G_SI*m/AU**3),rS=-AU*Me/m,rE=AU*Ms/m;
  return new GravitySystem([{id:'sun',mass:Ms,position:[rS,0,0],velocity:[0,omega*rS,0]},
    {id:'earth',mass:Me,position:[rE,0,0],velocity:[0,omega*rE,0]}]);
}
check('Gravity force is equal and opposite; potential counted exactly once',()=>{
  const s=binary(),{force,potential}=s.pairs();vectorNear([...force[0],0,0].slice(0,3),force[1].map(x=>-x),0);
  near(potential/(-G_SI*Ms*Me/AU),1,1e-14);
});
function orbit(days,years){
  const s=binary(),i=s.inventory(),L0=s.angularMomentum()[2];let maxError=0,maxMomentum=0;
  const n=Math.round(365.25*years/days);
  for(let j=0;j<n;j++){
    s.step(days*86400);const q=s.inventory();
    maxError=Math.max(maxError,Math.abs((q[4]-i[4])/i[4]));
    maxMomentum=Math.max(maxMomentum,Math.hypot(q[1]-i[1],q[2]-i[2],q[3]-i[3])/(Me*30000));
  }
  return {maxError,maxMomentum,angular:Math.abs(s.angularMomentum()[2]/L0-1),s};
}
check('Ten-year Sun–Earth orbit stays within energy and momentum tolerances',()=>{
  const r=orbit(1,10);assert(r.maxError<3e-8);assert(r.maxMomentum<1e-13);assert(r.angular<1e-13);
  console.log('  peak relative energy error',r.maxError.toExponential(3),'relative momentum drift',r.maxMomentum.toExponential(3),'relative angular drift',r.angular.toExponential(3));
});
check('Smaller gravitational step improves orbital energy error',()=>{
  const a=orbit(8,2),b=orbit(4,2);assert(b.maxError<a.maxError/3);
});
check('Common ledger audits actual mesh–body momentum and heat exchange',()=>{
  const mesh=uniform();const bodies=new GravitySystem([{id:'body',mass:5,position:[2,2,2],velocity:[3,1,-2],internalEnergy:4}],{G:0});
  const w=new ConservationWorld({mesh,bodies});const start=w.inventory();assert(w.coupleDrag('body',.6)>0);vectorNear(w.inventory(),start,1e-10);
  w.step(w.mesh.stableDt());assert(max(w.audit([100,100,100,100,1e4]).normalized)<1e-12);
});
check('Coupling fails on unsynchronized clocks or outside mesh',()=>{
  const mesh=uniform(), bodies=new GravitySystem([{id:'body',mass:5,position:[5,2,2],velocity:[0,0,0]}],{G:0});
  const w=new ConservationWorld({mesh,bodies});assert.throws(()=>w.coupleDrag('body',.5));bodies.time=1;assert.throws(()=>w.coupleDrag('body',.5));
});
check('Composite step rollback preserves particle and mesh clock on CFL failure',()=>{
  const mesh=uniform(),bodies=new GravitySystem([{id:'body',mass:1,position:[2,2,2],velocity:[1,0,0]}],{G:0});
  const w=new ConservationWorld({mesh,bodies}),q=w.inventory(),x=bodies.bodies[0].position.slice();
  assert.throws(()=>w.step(mesh.stableDt(.5)*2));vectorNear(w.inventory(),q);vectorNear(bodies.bodies[0].position,x);assert.equal(bodies.time,0);assert.equal(mesh.time,0);
});
check('Local frames preserve centimetres at astronomical global offsets',()=>{
  const f=new FrameTree();f.add('star','universe',[1e20,0,0]);f.add('planet','star',[149597870700,0,0]);f.add('valley','planet',[6371000,0,0]);
  const a=f.point('valley',[1.01,2,3]),b=f.point('valley',[1,2,3]);near(f.relative(a,b)[0],.01,1e-15);
  f.add('workshop','valley',[100,0,0]);vectorNear(f.relative(f.point('workshop',[1,0,0]),f.point('valley',[101,0,0])),[0,0,0]);
  assert.throws(()=>f.add('planet','star',[0,0,0]));
});
check('Random mixed-resolution topology and repeated adaptation conserve inventory',()=>{
  const m=uniform();let rnd=0x12345678;
  for(let i=0;i<45;i++){
    rnd=(Math.imul(rnd,1664525)+1013904223)>>>0;
    const leaves=[...m.leaves.values()].filter(c=>c.l<5);
    m.refine(leaves[rnd%leaves.length].key);
  }
  assert(m.topologyError()<1e-12);assert.equal(m.count,316);
  near(m.inventory()[0],76.8,1e-10);
  const ledger=run(m,5);assert(max(ledger.audit(m.inventory()).normalized)<1e-11);
});
check('Randomized inter-owner drag remains conservative over repeated exchanges',()=>{
  const a=fromPrimitive(20,[10,-6,3],500),b=fromPrimitive(0.25,[-400,12,-5],4);
  const before=sum([a,b]);for(let i=0;i<100;i++)assert(coupledDrag(a,b,.07)>=0);
  vectorNear(sum([a,b]),before,1e-9);
  assert(Math.abs(a[1]/a[0]-b[1]/b[0])<1);
});
check('Composite solver rejects unsynchronized step before mutation',()=>{
 const mesh=uniform(),bodies=new GravitySystem([{id:'body',mass:1,position:[2,2,2],velocity:[1,0,0]}],{G:0});
 const w=new ConservationWorld({mesh,bodies});bodies.time=2;assert.throws(()=>w.step(mesh.stableDt()));assert.equal(mesh.time,0);assert.equal(bodies.time,2);
});
check('Flux register reconciles independent coarse and subcycled fine face estimates',()=>{
  const reg=new FluxRegister(4,2),coarse=vector(12,0,0,0,100),fine=vector(20,0,0,0,100),start=sum([coarse,fine]);
  const coarseFlux=vector(.5,.1,0,0,2),fineFlux=vector(.25,.2,0,0,1);
  reg.add('coarse',coarseFlux,{u0:0,u1:2,v0:0,v1:2,t0:0,t1:2});
  for(let step=0;step<2;step++)for(let patch=0;patch<4;patch++){
    const u=patch%2,v=Math.floor(patch/2);
    reg.add('fine',fineFlux,{u0:u,u1:u+1,v0:v,v1:v+1,t0:step,t1:step+1});
  }
  // Apply the fluxes that the independent approximations actually used.
  for(let i=0;i<5;i++){coarse[i]-=reg.coarse[i];fine[i]+=reg.fine[i];}
  assert.notDeepEqual(sum([coarse,fine]),start);
  reg.reflux(coarse);vectorNear(sum([coarse,fine]),start);assert.throws(()=>reg.reflux(coarse));
});
check('Incomplete flux interval cannot silently consume or mutate coarse state',()=>{
 const r=new FluxRegister(4,1),q=vector(5,0,0,0,20),before=q.slice();
 r.add('coarse',vector(.2,0,0,0,1),{u0:0,u1:2,v0:0,v1:2,t0:0,t1:2});
 r.add('fine',vector(.2,0,0,0,1),{u0:0,u1:1,v0:0,v1:1,t0:0,t1:2});
 assert.throws(()=>r.reflux(q));vectorNear(q,before);assert.throws(()=>r.add('fine',vector(.2,0,0,0,1),{u0:0,u1:2,v0:0,v1:2,t0:0,t1:2}));
});
console.log(`\n${pass}/${pass+fail} conservation checks passed`);
if(fail)process.exitCode=1;
