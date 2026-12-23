import assert from 'node:assert/strict';
import {PackedFluxRegisters,FluxRegister} from '../src/flux-register.mjs';
import {vector,BlockMesh,ConservationWorld,GravitySystem,gasState} from '../src/index.mjs';
let n=0;
const test=(name,fn)=>{fn();n++;console.log('PASS '+name);};
const arr=v=>Array.from(v);
const patch=(quadrant,t0,t1)=>({u0:quadrant%2,u1:quadrant%2+1,v0:quadrant>>1,v1:(quadrant>>1)+1,t0,t1});
const snapshot=r=>JSON.stringify([arr(r.coarseMask),arr(r.fineMask),arr(r.coarse),arr(r.fine),arr(r.predicted),arr(r.actual)]);
test('Packed registers reproduce public reference packets and corrections across group, side, quadrant, half and sign',()=>{
  const r=new PackedFluxRegisters([3.25,1e-12]),duration=.123;
  const ref=[3.25,1e-12].map(area=>new FluxRegister(area,duration));
  r.begin(duration);
  for(let side=0;side<2;side++)for(let half=0;half<(side?2:1);half++)
    for(const quadrant of [3,1,2,0])for(const group of [1,0]){
      const sign=quadrant%2?-1:1,flux=vector(1+quadrant,-2+half,group+.01,4.5,-.2),rate=.3+half;
      const packet=r.addQuadrant(group,side,quadrant,half,sign,flux,rate);
      const expected=ref[group].add(side?'fine':'coarse',sign===1?flux:flux.map(x=>-x),patch(quadrant,half,side?half+1:2));
      assert.deepEqual(arr(packet),arr(expected));
    }
  for(let group=0;group<2;group++){
    assert.deepEqual(arr(r.coarse.slice(5*group,5*group+5)),arr(ref[group].coarse));
    assert.deepEqual(arr(r.fine.slice(5*group,5*group+5)),arr(ref[group].fine));
    assert.deepEqual(arr(r.consume(group)),arr(ref[group].consume()));
    assert.throws(()=>r.consume(group),/Incomplete or already consumed/);
  }
});
test('Packed overlap, missing coverage, invalid IDs, invalid timing and nonfinite packets leave totals and masks unchanged',()=>{
  const r=new PackedFluxRegisters([4,5]);r.begin(2);
  const q=vector(1,2,3,4,5);r.addQuadrant(0,0,2,0,1,q,.1);
  for(const args of [
    [0,0,2,0,1,q,.1], [0,0,3,1,1,q,.1], [0,1,1,2,1,q,.1], [0,1,4,1,1,q,.1],
    [1.1,1,0,0,1,q,.1], [2,1,0,0,1,q,.1], [0,2,0,0,1,q,.1], [0,1,0,0,0,q,.1],
    [1,1,0,0,1,vector(NaN),.1], [1,1,0,0,1,q,Infinity]
  ]){
    const before=snapshot(r);assert.throws(()=>r.addQuadrant(...args));assert.equal(snapshot(r),before);
  }
  const before=snapshot(r);assert.throws(()=>r.consume(0),/Incomplete/);assert.equal(snapshot(r),before);
});
test('Packed accumulated overflow rejects atomically, and abort/reset cannot retain stale coverage or rates',()=>{
  const r=new PackedFluxRegisters([4]);r.begin(1);
  const huge=vector(Number.MAX_VALUE,0,0,0,0);
  r.addQuadrant(0,0,0,0,1,huge,1);
  const state=snapshot(r);
  assert.throws(()=>r.addQuadrant(0,0,1,0,1,huge,1));assert.equal(snapshot(r),state);
  assert.throws(()=>r.begin(NaN));assert.equal(snapshot(r),state);
  r.begin(.5);const q=vector(1,2,3,4,5);
  assert.deepEqual(arr(r.coarse),[0,0,0,0,0]);assert.equal(r.predicted[0],0);
  for(let quadrant=0;quadrant<4;quadrant++){
    r.addQuadrant(0,0,quadrant,0,1,q,1);
    for(let half=0;half<2;half++)r.addQuadrant(0,1,quadrant,half,1,q,.5);
  }
  assert.deepEqual(arr(r.consume(0)),[0,0,0,0,0]);assert.equal(r.actual[0],r.predicted[0]);
  assert.throws(()=>r.addQuadrant(0,1,0,0,1,q,.1),/Closed/);
});
test('Reentrant local stepping is rejected and complete transaction remains retryable',()=>{
  const mesh=new BlockMesh({length:4,blockSize:2,initial:gasState(64,1,[0,0,0],100)});
  mesh.refine('r');mesh.refine('r0');
  const w=new ConservationWorld({mesh,bodies:new GravitySystem([],{G:0}),interfaces:[{
    id:'wall',axis:0,side:-1,capacityPerArea:.03,substrateMassPerArea:3,substrateEnergyPerArea:150,
    bindingJPerKg:80,ka:3,kd:.3,desorbSpecificEnergy:40,initialCoverage:.1}]});
  const dt=mesh.stableMacroDt(.2),fn=w.interfaces._advancePatches;
  const before=JSON.stringify({q:mesh.cells.map(c=>arr(c.q)),surface:w.interfaces.snapshot(),time:mesh.time,ledger:[...w.ledger.external]});
  w.interfaces._advancePatches=function(...args){fn.apply(this,args);w.stepSubcycled(dt);};
  assert.throws(()=>w.stepSubcycled(dt),/Reentrant Chronos/);
  assert.equal(JSON.stringify({q:mesh.cells.map(c=>arr(c.q)),surface:w.interfaces.snapshot(),time:mesh.time,ledger:[...w.ledger.external]}),before);
  w.interfaces._advancePatches=fn;w.stepSubcycled(dt);assert.equal(mesh.time,dt);
});
console.log(`${n}/${n} packed scheduler/register checks passed`);
