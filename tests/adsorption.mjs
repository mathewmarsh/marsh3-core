import assert from 'node:assert/strict';
import {AdsorptionPair,Ledger,fromPrimitive,kinetic,sum} from '../src/index.mjs';

let passed=0;
const near=(x,y,tol=1e-10)=>assert(Math.abs(x-y)<=tol,`${x} vs ${y} (tolerance ${tol})`);
const test=(name,fn)=>{fn();passed++;console.log('PASS '+name);};
const config=({f=1,...changes}={})=>({
  bulk:fromPrimitive(3*f,[2,1,-1],500*f),
  support:fromPrimitive(7*f,[-1,0,.5],1000*f),
  freeMass:.5*f,boundMass:0,volume:2*f,area:4*f,
  capacityPerArea:.05,ka:4,kd:.4,bindingJPerKg:180,...changes
});
function conserved(p,l,initialSpecies,tol=1e-12){
  near(p.speciesMass,initialSpecies,1e-12);
  assert(Math.max(...l.audit(p.inventory(),[10,20,20,20,2000]).normalized)<tol);
}
test('Adsorption removes species from the bulk, adds it to support, releases heat',()=>{
  const p=new AdsorptionPair(config()),l=new Ledger(p.inventory()),initial=p.speciesMass;
  const before=p.bulk[0],heat=p.step(.1);
  assert(heat.massTransferred>0);near(before-p.bulk[0],p.boundMass);
  assert(heat.heatToSupport>0);
  near(heat.heatToSupport,180*p.boundMass);
  conserved(p,l,initial);
});
test('Surface binding energy is counted once and bound mass is not double counted',()=>{
  const p=new AdsorptionPair(config()),q=p.inventory();p.step(3);
  near(p.inventory()[0],q[0]);
  near(p.inventory()[4],p.bulk[4]+p.support[4]+p.bindingEnergy);
  near(p.inventory()[4],q[4]);
});
test('Finite-site capacity; enormous step cannot oversaturate',()=>{
  const p=new AdsorptionPair(config({kd:0})),l=new Ledger(p.inventory());
  p.step(1e6);
  assert(p.coverage<=1);assert(p.coverage>.999);
  conserved(p,l,.5);
});
test('Adsorption cannot exhaust more species than present',()=>{
  const p=new AdsorptionPair(config({freeMass:.01,kd:0})),l=new Ledger(p.inventory());
  p.step(1e6);assert(p.freeMass>=0);assert(p.boundMass<=.01);
  conserved(p,l,.01);
});
test('Reversible equilibrium agrees with Langmuir coverage using final concentration',()=>{
  const p=new AdsorptionPair(config()),l=new Ledger(p.inventory());
  for(let i=0;i<400;i++)p.step(.25);
  const c=p.concentration,K=p.ka/p.kd;
  near(p.coverage,K*c/(1+K*c),1e-12);
  conserved(p,l,.5);
  console.log('  equilibrium coverage',p.coverage.toFixed(9),'mass-balance residual',l.audit(p.inventory(),[10,20,20,20,2000]).normalized);
});
test('Desorption releases mass and consumes heat; same conserved inventory',()=>{
  const p=new AdsorptionPair(config({freeMass:0,boundMass:.1,ka:0,kd:2})),l=new Ledger(p.inventory());
  const r=p.step(.5);assert(r.massTransferred<0);
  near(p.boundMass,.05);near(p.freeMass,.05);near(r.heatToSupport,-9);
  conserved(p,l,.1);
});
test('Insufficient desorption energy rejects without partially changing owners',()=>{
  const p=new AdsorptionPair(config({support:fromPrimitive(7,[0,0,0],0),freeMass:0,boundMass:.1,ka:0,kd:10,bindingJPerKg:10000}));
  const before=[...p.bulk,...p.support,p.freeMass,p.boundMass,p.time];
  assert.throws(()=>p.step(1));
  assert.deepEqual([...p.bulk,...p.support,p.freeMass,p.boundMass,p.time],before);
});
test('Motion transfer preserves XYZ momentum and total energy',()=>{
  const p=new AdsorptionPair(config({bulk:fromPrimitive(3,[13,-2,7],500),support:fromPrimitive(7,[-8,4,9],1000)}));
  const l=new Ledger(p.inventory());for(let i=0;i<100;i++)p.step(.05);
  conserved(p,l,.5);
  assert(p.bulk[1]<39);assert(p.support[1]>-56);
});
test('Homogeneous interface subdivision preserves aggregate capacity and trajectory',()=>{
  const whole=new AdsorptionPair(config()),half=[new AdsorptionPair(config({f:.5})),new AdsorptionPair(config({f:.5}))];
  for(let i=0;i<30;i++){
    whole.step(.2);half.forEach(p=>p.step(.2));
    near(whole.boundMass,half[0].boundMass+half[1].boundMass);
    near(whole.capacity,half[0].capacity+half[1].capacity);
  }
  const combined=sum(half.map(p=>p.inventory()));whole.inventory().forEach((v,i)=>near(v,combined[i],1e-10));
});
test('First-order temporal convergence toward a small-step reference',()=>{
  const calc=n=>{const p=new AdsorptionPair(config());for(let i=0;i<n;i++)p.step(1/n);return p.boundMass};
  const ref=calc(1024),err8=Math.abs(calc(8)-ref),err16=Math.abs(calc(16)-ref);
  assert(err16<err8 && err16/err8>.35 && err16/err8<.65);
  console.log('  half-step error ratio',(err16/err8).toFixed(4));
});
test('Invalid capacity, species mass and timestep are rejected',()=>{
  assert.throws(()=>new AdsorptionPair(config({capacityPerArea:0})));
  assert.throws(()=>new AdsorptionPair(config({freeMass:4})));
  assert.throws(()=>new AdsorptionPair(config({boundMass:.9})));
  const p=new AdsorptionPair(config());assert.throws(()=>p.step(-1));assert.equal(p.time,0);
});
test('Pure-species bulk and initially empty bulk support reversible transfer',()=>{
  const p=new AdsorptionPair(config({bulk:fromPrimitive(.04,[2,-1,1],50),freeMass:.04,kd:0}));
  const l=new Ledger(p.inventory());
  for(let i=0;i<20;i++)p.step(.1);
  near(p.bulk[0],p.freeMass);conserved(p,l,.04);
  const q=new AdsorptionPair(config({bulk:fromPrimitive(0,[0,0,0],0),freeMass:0,boundMass:.1,ka:0,kd:1}));
  const a=new Ledger(q.inventory());q.step(.5);near(q.bulk[0],q.freeMass);conserved(q,a,.1);
});
console.log(`${passed}/${passed} adsorption checks passed`);
