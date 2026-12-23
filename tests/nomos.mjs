import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {BlockMesh,ConservationWorld,GravitySystem,gasState,sum,loadNomosProfile,applyNomosTransport,runNomosExperiment,canonicalJSON,sha256JSON} from '../src/index.mjs';
const read=f=>fs.readFile(new URL('../'+f,import.meta.url),'utf8');
const raw=await read('models/energy-diffusion.json'),momentum=await read('models/momentum-diffusion.json'),fixture=await read('experiments/mixed-gradient.json'),lock=await read('models/energy-profile.lock.json');
const p=await loadNomosProfile([raw],lock),base=JSON.parse(raw);
const change=fn=>{const m=JSON.parse(raw);fn(m);return JSON.stringify(m);};
const profile=fn=>loadNomosProfile([change(fn)]);
const constExpr=(v,u)=>['const',v,u];
const norm=(a,b,t=1e-10)=>a.forEach((v,k)=>assert.ok(Math.abs(v-b[k])<=t,JSON.stringify({k,v,expected:b[k],t})));
let n=0;
async function test(name,fn){await fn();n++;console.log('PASS '+name);}
function mesh({corner=0,depth=2,B=1,length=2,gradient=true}={}){
 const m=new BlockMesh({blockSize:B,length,initial:gasState(length**3,1,[0,0,0],10)});
 let key='r';for(let j=0;j<depth;j++){m.refine(key);key+=corner;}
 if(gradient)for(const c of m.cells)if(c.key.startsWith('r'+corner))c.q.set(gasState(m.volume(c),1,[0,0,0],20));
 return m;
}
const world=(m=mesh(),surfaces=false,body=false)=>new ConservationWorld({mesh:m,
 bodies:new GravitySystem(body?[{id:'body',mass:1,position:[.2,.2,.2],velocity:[.1,0,0]}]:[],{G:0}),
 interfaces:surfaces?[{id:'wall',axis:0,side:-1,capacityPerArea:.03,substrateMassPerArea:3,substrateEnergyPerArea:150,bindingJPerKg:80,ka:3,kd:.3,desorbSpecificEnergy:40,initialCoverage:.1}]:[]});
const cells=m=>JSON.stringify(m.cells.map(c=>[c.key,...c.q]));
const snapshot=w=>JSON.stringify({cells:cells(w.mesh),meshTime:w.mesh.time,ticks:w.mesh.ticks,bodyTime:w.bodies.time,bodies:w.bodies.bodies,
 interfaces:w.interfaces.snapshot(),ledger:[...w.ledger.external],entries:w.ledger.entries,chronos:w.lastChronos,nomos:w.lastNomos});
await test('Manifest with reordered JSON keys and whitespace has canonical content identity',async()=>{
 const m=JSON.parse(raw),reversed=Object.fromEntries(Object.entries(m).reverse());const q=await loadNomosProfile([JSON.stringify(reversed)],lock);
 assert.equal(q.sha256,p.sha256);assert.equal(await sha256JSON(m),p.lock.laws[0].sha256);assert.equal(canonicalJSON(m),canonicalJSON(reversed));
});
await test('Profile lock pins every manifest byte semantically, including provenance and parameters',async()=>{
 await assert.rejects(loadNomosProfile([change(m=>m.parameters.diffusivity.value=.03)],lock),/lock mismatch/);
 await assert.rejects(loadNomosProfile([change(m=>m.provenance.authors=['Different author'])],lock),/lock mismatch/);
});
await test('Duplicate law IDs, versions, unknown API/scope, unsupported status rejected',async()=>{
 for(const s of [change(m=>m.version='next'),change(m=>m.api=2),change(m=>m.scope='body'),change(m=>m.provenance.modelStatus='proven')])await assert.rejects(loadNomosProfile([s]));
 await assert.rejects(loadNomosProfile([raw,change(m=>m.version='2.0.0')]),/Duplicate/);
});
await test('Unknown fields, unsafe ops and private-state access rejected without evaluation',async()=>{
 for(const s of [change(m=>m.run='process.exit()'),change(m=>m.flux.energy=['eval','globalThis']),change(m=>m.flux.energy=['var','left.q']),change(m=>m.flux.energy=['var','constructor']),change(m=>m.parameters.bad={value:2,unit:'furlong'})])await assert.rejects(loadNomosProfile([s]));
 await assert.rejects(loadNomosProfile([base]),/JSON text/);
});
await test('Flux dimensions and arithmetic dimensions checked',async()=>{
 await assert.rejects(profile(m=>m.flux.energy=constExpr(1,'kg')),/Flux dimension/);
 await assert.rejects(profile(m=>m.flux.energy=['add',constExpr(1,'kg'),constExpr(2,'J')]),/Dimension mismatch/);
 await assert.rejects(profile(m=>m.maxDt=['var','dt']),/forbidden field/);
 await assert.rejects(profile(m=>m.maxDt=constExpr(1,'m')),/Flux dimension/);
});
await test('Expression depth and complexity limits enforced',async()=>{
 let node=constExpr(1,'J/(m^2*s)');for(let i=0;i<20;i++)node=['neg',node];
 await assert.rejects(profile(m=>m.flux.energy=node),/limit/);
});
await test('Profiles and manifests are immutable; forged profiles rejected',()=>{
 assert.throws(()=>p.models[0].parameters.diffusivity.value=99,TypeError);
 assert.throws(()=>p.lock.laws.push({}),TypeError);
 const m=mesh(),before=cells(m);assert.throws(()=>applyNomosTransport(m,.01,{...p}),/loaded immutable/);assert.equal(cells(m),before);
});
await test('Uniform intensive state gives zero transfer on heterogeneous cells',()=>{
 const m=mesh({gradient:false,depth:3}),before=cells(m),r=applyNomosTransport(m,.001,p);
 assert.ok(r.mixedFaces>0);assert.equal(r.absoluteTransfer[4],0);assert.equal(cells(m),before);
});
await test('Area, direction and exact manufactured one-step transfer across 12 AMR subfaces',()=>{
 const m=mesh(),hot=m.cells.filter(c=>c.key.startsWith('r0')),before=sum(hot.map(c=>c.q)),inv=m.inventory();
 const report=applyNomosTransport(m,.02,p);
 // Three perpendicular unit-square coarse faces, each divided into four .25 m² patches.
 // Δu=25 J/m³, centre separation .75 m, diffusivity .02 m²/s, h=.02 s.
 const analytic=.02*(25/.75)*3*.02;
 assert.equal(report.mixedFaces,12);assert.equal(report.mixedArea,3);
 assert.ok(Math.abs(report.absoluteTransfer[4]-analytic)<1e-13);
 assert.ok(Math.abs(sum(hot.map(c=>c.q))[4]-(before[4]-analytic))<1e-12);
 norm(m.inventory(),inv);assert.deepEqual(report.residual,[0,0,0,0,0]);
});
await test('Opposite geometric orientation reverses flux correctly without changing transferred amount',()=>{
 const a=mesh({corner:0}),b=mesh({corner:7});
 const r=applyNomosTransport(a,.02,p),s=applyNomosTransport(b,.02,p);
 norm(r.absoluteTransfer,s.absoluteTransfer);norm(a.inventory(),b.inventory());
 assert.ok(sum(b.cells.filter(c=>c.key.startsWith('r7')).map(c=>c.q))[4]<50);
});
await test('Every conserved component receives paired signed packets',async()=>{
 const q=await profile(m=>{m.flux={mass:constExpr(.01,'kg/(m^2*s)'),px:constExpr(.02,'kg/(m*s^2)'),py:constExpr(-.01,'kg/(m*s^2)'),pz:constExpr(.03,'kg/(m*s^2)'),energy:constExpr(.05,'J/(m^2*s)')};});
 const m=mesh({depth:3}),before=m.inventory(),state=cells(m),r=applyNomosTransport(m,.001,q);
 assert.ok(r.absoluteTransfer.every(v=>v>0));norm(m.inventory(),before);assert.notEqual(cells(m),state);assert.ok(r.mixedFaces>0);
});
await test('Composition is order-independent and laws share a frozen pre-stage state',async()=>{
 const a=await loadNomosProfile([raw,momentum]),b=await loadNomosProfile([momentum,raw]);assert.equal(a.sha256,b.sha256);
 const m1=mesh(),m2=mesh();
 for(const m of [m1,m2])for(const c of m.cells)if(c.key.startsWith('r0'))c.q.set(gasState(m.volume(c),1,[.4,-.1,.2],20));
 const r=applyNomosTransport(m1,.001,a),s=applyNomosTransport(m2,.001,b);assert.equal(cells(m1),cells(m2));assert.deepEqual(r,s);
});
await test('Author-declared local timestep bound enforced atomically',()=>{
 const m=mesh({depth:4}),before=cells(m);assert.throws(()=>applyNomosTransport(m,10,p),/stability bound/);assert.equal(cells(m),before);
});
await test('Division by zero and overflow reject before any committed state',async()=>{
 const m=mesh(),before=cells(m);
 for(const q of [await profile(m=>m.flux.energy=['div',constExpr(1,'J/(m^2*s)'),constExpr(0,'1')]),await profile(m=>m.flux.energy=['mul',constExpr(1e308,'J/(m^2*s)'),constExpr(1e308,'1')])]) {
  assert.throws(()=>applyNomosTransport(m,.01,q),/Nonfinite/);assert.equal(cells(m),before);
 }
});
await test('Inadmissible material state rejects whole staged face exchange',async()=>{
 const q=await profile(m=>m.flux.mass=constExpr(1e9,'kg/(m^2*s)')),m=mesh(),before=cells(m);
 assert.throws(()=>applyNomosTransport(m,.01,q),/Nonphysical|positive gas/);assert.equal(cells(m),before);
});
await test('Empty profile is observationally identical to original Chronos physical state',async()=>{
 const empty=await loadNomosProfile([]),a=world(mesh(),true,true),b=world(mesh(),true,true),dt=.001;
 const rp=a.stepNomos(dt,empty);b.stepSubcycled(dt);
 assert.equal(cells(a.mesh),cells(b.mesh));assert.deepEqual(a.interfaces.snapshot(),b.interfaces.snapshot());
 assert.deepEqual(a.bodies.bodies,b.bodies.bodies);assert.deepEqual(a.ledger.external,b.ledger.external);assert.deepEqual(rp.chronos,b.lastChronos);
});
await test('Chronos + Nomos synchronizes owners and reconciles wall impulse ledger',()=>{
 const w=world(mesh({depth:3}),true,true);
 const r=w.stepNomos(.0004,p);
 assert.ok(r.chronos.refluxes>0&&r.transport.mixedFaces>0&&r.transport.absoluteTransfer[4]>0);
 assert.equal(w.mesh.time,w.bodies.time);assert.equal(w.mesh.time,w.interfaces.time);
 assert.ok(w.audit([10,10,10,10,1e4]).normalized.every(v=>v<1e-11));
});
await test('Failed Nomos law rolls back Chronos mesh, body, surfaces, ledger, clocks and reports; retry exact',async()=>{
 const q=await profile(m=>m.flux.energy=constExpr(1e12,'J/(m^2*s)'));
 const a=world(mesh(),true,true),b=world(mesh(),true,true);
 a.stepNomos(.001,p);b.stepNomos(.001,p);const before=snapshot(a);
 assert.throws(()=>a.stepNomos(.001,q),/Nonphysical|positive gas/);assert.equal(snapshot(a),before);
 a.stepNomos(.001,p);b.stepNomos(.001,p);assert.equal(snapshot(a),snapshot(b));
});
await test('Wall-free and surface-free rollback restores interface clock',async()=>{
 const q=await profile(m=>m.maxDt=constExpr(1e-10,'s')),w=world(),before=snapshot(w);
 assert.throws(()=>w.stepNomos(.001,q),/stability bound/);assert.equal(snapshot(w),before);
});
await test('Refinement and coarsening after Nomos preserve inventory and re-evaluate geometry',()=>{
 const w=world(mesh({depth:1,B:2}),false);w.stepNomos(.001,p);const before=w.inventory();
 w.refine('r0');norm(w.inventory(),before);const r=w.stepNomos(.001,p);assert.ok(r.transport.mixedFaces>0);
 const inv=w.inventory();w.coarsen('r0');norm(w.inventory(),inv);
});
await test('Three independent fixture files reproduce expected assertions and exact same-runtime replay',async()=>{
 for(const [f,pr] of [['mixed-gradient',p],['chronos-gradient',p],['momentum-gradient',await loadNomosProfile([momentum],await read('models/momentum-profile.lock.json'))]]){
  const data=await read('experiments/'+f+'.json'),a=await runNomosExperiment(data,pr),b=await runNomosExperiment(data,pr);
  assert.ok(a.passed&&a.assertions.every(x=>x.passed));assert.deepEqual(a,b);assert.equal(a.replaySha256.length,64);
 }
});
await test('Tampered fixture/profile pins and malformed geometry fail closed',async()=>{
 const f=JSON.parse(fixture);await assert.rejects(runNomosExperiment(JSON.stringify({...f,profileSha256:'0'.repeat(64)}),p),/digest mismatch/);
 await assert.rejects(runNomosExperiment(JSON.stringify({...f,steps:100000}),p));
 const bad=structuredClone(f);bad.mesh.overrides[0].prefix='r777';await assert.rejects(runNomosExperiment(JSON.stringify(bad),p),/no resident/);
});
await test('Failed author-specified assertion is reported rather than recast as success',async()=>{
 const f=JSON.parse(fixture);f.assertions[0].min=5;f.assertions[0].max=6;
 const r=await runNomosExperiment(JSON.stringify(f),p);assert.equal(r.passed,false);assert.equal(r.assertions[0].passed,false);
});
console.log(n+'/'+n+' Nomos contract and replay checks passed');
