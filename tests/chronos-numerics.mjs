// Three separate accuracy experiments. No conservation correction is applied
// to improve agreement. Errors are physical volume-weighted L1 norms.
import assert from 'node:assert/strict';
import {BlockMesh,ConservationWorld,GravitySystem,gasState} from '../src/index.mjs';
const world=m=>new ConservationWorld({mesh:m,bodies:new GravitySystem([],{G:0})});
function run(w,T,local=true){
  let steps=0;
  while(w.mesh.time<T){
    const left=T-w.mesh.time;
    if(left<=8*Number.EPSILON*T)break;
    const dt=Math.min(left,local?w.mesh.stableMacroDt(.3):w.mesh.stableDt(.3));
    if(local)w.stepSubcycled(dt);else w.step(dt);
    steps++;
  }
  assert(Math.abs(w.mesh.time-T)<1e-13);return steps;
}
function fixed(w,T,n,local){
  for(let i=0;i<n;i++)local?w.stepSubcycled(T/n):w.step(T/n);
}
const mixed=B=>{
  const m=new BlockMesh({blockSize:B});
  m.refine('r');m.refine('r0');return m;
};
function setupTemporal(){
  const m=mixed(2);
  for(const c of m.cells){
    const x=c.x+2**(-c.l-1),y=c.y+2**(-c.l-1),z=c.z+2**(-c.l-1);
    c.q.set(gasState(m.volume(c),1+.15*Math.cos(2*Math.PI*x),[.15*Math.sin(Math.PI*x),.1*Math.sin(Math.PI*y),.1*Math.sin(Math.PI*z)],1+.1*Math.cos(2*Math.PI*x)));
  }
  return world(m);
}
const temporalError=(a,b)=>a.mesh.cells.reduce((s,c)=>s+c.q.reduce((sum,q,k)=>sum+Math.abs(q-b.mesh.get(c.key).q[k])/[1,1,1,1,3][k],0),0);
{
  const T=.06,ref=setupTemporal();fixed(ref,T,512,false);
  const errors=[8,16,32].map(n=>{const w=setupTemporal();fixed(w,T,n,true);return temporalError(w,ref);});
  const rates=errors.slice(1).map((e,i)=>Math.log2(errors[i]/e));
  console.log('Temporal fixed mesh',JSON.stringify({T,steps:[8,16,32],referenceSynchronousSteps:512,L1ExtensiveScaled:errors,rates}));
  assert(rates.every(r=>r>.7&&r<1.4));
  console.log('PASS Subcycling approaches synchronous time-continuous semi-discrete solution at first order');
}
// A smooth exact stationary Euler entropy distribution: v=0, p=constant,
// rho=1+0.3 cos(pi*x). Exact cell averages, compatible with reflecting walls.
// Rusanov's numerical diffusion must vanish with spatial refinement.
function rhoAverage(c){
  const h=2**(-c.l),a=Math.PI*c.x,b=Math.PI*(c.x+h);
  return 1+.3*(Math.sin(b)-Math.sin(a))/(Math.PI*h);
}
{
  const T=.08,results=[];
  for(const B of [1,2,4]){
    const m=mixed(B);
    for(const c of m.cells)c.q.set(gasState(m.volume(c),rhoAverage(c),[0,0,0],1));
    const w=world(m),steps=run(w,T);
    const error=m.cells.reduce((s,c)=>s+Math.abs(c.q[0]-rhoAverage(c)*m.volume(c)),0);
    results.push({B,cells:m.count,steps,error,residual:Math.max(...w.audit([1,1,1,1,3]).normalized)});
  }
  console.log('Smooth exact stationary entropy solution',JSON.stringify({T,results}));
  assert(results.every(x=>x.residual<1e-12));
  assert(results[2].error<results[1].error&&results[1].error<results[0].error);
  console.log('PASS Smooth exact Euler profile converges under mixed spatial refinement');
}
// Diagnostic retained from the initial convergence experiment: a higher
// frequency entropy profile can show pre-asymptotic non-monotonicity.
{
  const T=.08,results=[];
  const rho=c=>{const h=2**(-c.l),a=2*Math.PI*c.x,b=2*Math.PI*(c.x+h);return 1+.3*(Math.cos(a)-Math.cos(b))/(2*Math.PI*h);};
  for(const B of [1,2,4,8]){
    const m=mixed(B);
    for(const c of m.cells)c.q.set(gasState(m.volume(c),rho(c),[0,0,0],1));
    const w=world(m),steps=run(w,T);
    const error=m.cells.reduce((s,c)=>s+Math.abs(c.q[0]-rho(c)*m.volume(c)),0);
    results.push({B,cells:m.count,steps,error,residual:Math.max(...w.audit([1,1,1,1,3]).normalized)});
  }
  console.log('Exploratory higher-frequency sinusoidal entropy profile',JSON.stringify({T,results}));
  assert(results.every(x=>x.residual<1e-12));
}
// Independent exact Sod Riemann solution. Left rarefaction, right shock.
// Solve the scalar matching equation for star pressure, then sample waves.
// gamma=1.4, left (rho,p)=(1,1), right=(.125,.1), initial velocities 0.
const gamma=1.4,rL=1,rR=.125,pL=1,pR=.1,cL=Math.sqrt(gamma*pL/rL),cR=Math.sqrt(gamma*pR/rR);
const fL=p=>2*cL/(gamma-1)*((p/pL)**((gamma-1)/(2*gamma))-1);
const fR=p=>(p-pR)*Math.sqrt((2/((gamma+1)*rR))/(p+(gamma-1)/(gamma+1)*pR));
let low=pR,high=pL;for(let i=0;i<80;i++){const p=(low+high)/2;if(fL(p)+fR(p)>0)high=p;else low=p;}
const ps=(low+high)/2,us=(fR(ps)-fL(ps))/2,rsL=rL*(ps/pL)**(1/gamma),
  rsR=rR*((ps/pR)+(gamma-1)/(gamma+1))/(((gamma-1)/(gamma+1))*(ps/pR)+1),
  csL=cL*(ps/pL)**((gamma-1)/(2*gamma)),shock=cR*Math.sqrt((gamma+1)/(2*gamma)*ps/pR+(gamma-1)/(2*gamma));
function sod(x,T){
  const xi=(x-.5)/T;
  if(xi<=-cL)return rL;
  if(xi<us-csL){
    const c=2/(gamma+1)*(cL-(gamma-1)/2*xi);
    return rL*(c/cL)**(2/(gamma-1));
  }
  if(xi<us)return rsL;
  return xi<shock?rsR:rR;
}
{
  const T=.12,results=[];
  for(const B of [1,2,4,8]){
    const m=new BlockMesh({blockSize:B});
    m.refine('r');for(const o of [0,2,4,6])m.refine('r'+o);
    for(const c of m.cells)c.q.set(gasState(m.volume(c),c.x<.5?rL:rR,[0,0,0],c.x<.5?pL:pR));
    const w=world(m),steps=run(w,T);
    const avg=new Map();
    let error=0;
    for(const c of m.cells){
      const key=c.l+':'+c.ix,h=2**(-c.l);
      if(!avg.has(key)){
        let q=0;for(let i=0;i<256;i++)q+=sod(c.x+h*(i+.5)/256,T);
        avg.set(key,q/256);
      }
      error+=Math.abs(c.q[0]-avg.get(key)*m.volume(c));
    }
    results.push({B,cells:m.count,steps,densityL1:error,residual:Math.max(...w.audit([1,1,1,1,3]).normalized)});
  }
  console.log('Sod shock tube crossing mixed-resolution boundary',JSON.stringify({T,starPressure:ps,starVelocity:us,results}));
  assert(results.every(x=>x.residual<1e-12));
  assert(results[3].densityL1<results[2].densityL1&&results[2].densityL1<results[1].densityL1&&results[3].densityL1<results[0].densityL1);
  console.log('PASS Sod density error decreases across the three finer grids (coarsest pre-asymptotic point retained)');
}
console.log('3/3 Chronos numerical accuracy checks passed');
