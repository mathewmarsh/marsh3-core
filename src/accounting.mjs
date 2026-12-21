// Extensive conserved quantities: mass, linear momentum XYZ, total energy.
// All core state is expressed in SI; alternate unit systems are explicit codecs.
export const Q = Object.freeze({ M:0, PX:1, PY:2, PZ:3, E:4 });
export const zero = () => new Float64Array(5);
export function vector(m=0, px=0, py=0, pz=0, e=0) {
  return Float64Array.of(m, px, py, pz, e);
}
export const add = (a,b) => a.map((v,i)=>v+b[i]);
export const subtract = (a,b) => a.map((v,i)=>v-b[i]);
export const scale = (a,s) => a.map(v=>v*s);
export function finiteVector(q) {
  if(q.length!==5 || !Array.from(q).every(Number.isFinite)) throw Error('Invalid conserved vector');
  return q;
}
export function kinetic(q) {
  if(q[0]===0) return 0;
  return (q[1]**2+q[2]**2+q[3]**2)/(2*q[0]);
}
export function admissible(q) {
  finiteVector(q);
  if(q[0]<0 || (q[0]===0 && q.slice(1).some(x=>x!==0))) return false;
  return q[0]===0 || (Number.isFinite(kinetic(q)) && q[4]>=kinetic(q));
}
export function requireState(q) {
  if(!admissible(q)) throw Error('Nonphysical state: negative mass/internal energy or energy in a vacuum');
  return q;
}
export function fromPrimitive(m, velocity, internalEnergy) {
  if(velocity.length!==3 || !Number.isFinite(internalEnergy) || internalEnergy<0) throw Error('Invalid primitive');
  const q=vector(m,...velocity.map(v=>m*v),0);
  q[4]=internalEnergy+kinetic(q);
  return requireState(q);
}
// Compensated sum for inventory, including signed gravitational potential energy.
export function sum(vectors) {
  const result=zero(), correction=zero();
  for(const q of vectors) {
    finiteVector(q);
    for(let i=0;i<5;i++){
      const y=q[i]-correction[i], t=result[i]+y;
      correction[i]=(t-result[i])-y; result[i]=t;
    }
  }
  return result;
}
export class Ledger {
  constructor(inventory) {
    this.initial=finiteVector(Float64Array.from(inventory));
    this.external=new Map();
    this.entries=0;
  }
  recordExternal(cause, delta) {
    finiteVector(delta);
    if(typeof cause!=='string' || !cause.trim()) throw Error('Source must have a named cause');
    this.external.set(cause,add(this.external.get(cause)||zero(),delta));
    this.entries++;
  }
  expected() { return add(this.initial,sum(this.external.values())); }
  audit(inventory, scales=null) {
    const actual=finiteVector(Float64Array.from(inventory)), expected=this.expected();
    const residual=subtract(actual,expected);
    const norm=Float64Array.from(scales||[Math.max(1,Math.abs(expected[0])),1,1,1,Math.max(1,Math.abs(expected[4]))]);
    if(norm.length!==5 || Array.from(norm).some(x=>!Number.isFinite(x)||x<=0)) throw Error('Explicit positive audit scales required');
    return {actual:Array.from(actual),expected:Array.from(expected),residual:Array.from(residual),
      normalized:Array.from(residual,(v,i)=>Math.abs(v)/norm[i]),
      sources:Object.fromEntries([...this.external].map(([name,delta])=>[name,Array.from(delta)]))};
  }
}
// Transfer an extensive signed packet from one owner to another. Atomic.
export function exchange(a,b,packet) {
  if(a===b) throw Error('Identical owners');
  requireState(a); requireState(b); finiteVector(packet);
  const aa=requireState(subtract(a,packet)), bb=requireState(add(b,packet));
  a.set(aa); b.set(bb);
}
// Dissipative internal drag: equal/opposite momentum and lost relative kinetic
// energy becomes heat in A. A and B remain the sole owners of their energy.
export function coupledDrag(a,b,fraction) {
  if(a===b || a[0]<=0 || b[0]<=0 || !Number.isFinite(fraction)||fraction<0||fraction>1) throw Error('Invalid drag pair');
  requireState(a);requireState(b);
  const ma=a[0],mb=b[0],mu=1/(1/ma+1/mb);
  const oldA=kinetic(a), oldB=kinetic(b);
  const aa=a.slice(), bb=b.slice();
  for(let i=1;i<=3;i++) {
    const j=mu*fraction*(b[i]/mb-a[i]/ma);
    aa[i]+=j; bb[i]-=j;
  }
  const newA=kinetic(aa),newB=kinetic(bb);
  const dv2=Array.from(a.slice(1,4),(p,k)=>(p/ma-b[k+1]/mb)**2).reduce((s,x)=>s+x,0);
  const heat=.5*mu*fraction*(2-fraction)*dv2;
  // Preserve original internal energies and account for dissipated kinetic energy.
  aa[4]=a[4]-oldA+newA+heat;
  bb[4]=b[4]-oldB+newB;
  requireState(aa);requireState(bb);
  a.set(aa); b.set(bb);
  return heat;
}
export class UnitSystem {
  constructor({length=1,mass=1,time=1}={}) {
    if([length,mass,time].some(x=>!Number.isFinite(x)||x<=0)) throw Error('Invalid units');
    this.length=length;this.mass=mass;this.time=time;
    const p=mass*length/time, e=mass*(length/time)**2;
    this.factors=Object.freeze([mass,p,p,p,e]);
    if(this.factors.some(x=>!Number.isFinite(x)||x<=0)) throw Error('Unrepresentable units');
  }
  toSI(q){return finiteVector(Float64Array.from(q,(v,i)=>v*this.factors[i]));}
  fromSI(q){return finiteVector(Float64Array.from(q,(v,i)=>v/this.factors[i]));}
}
// Constant-velocity inertial frame transform; no rotating/accelerating frames.
export function boost(q, velocity) {
  finiteVector(q);
  if(velocity.length!==3||velocity.some(v=>!Number.isFinite(v))) throw Error('Invalid boost');
  const out=q.slice();
  out[4]+=velocity.reduce((s,v,i)=>s+v*q[i+1]+.5*q[0]*v*v,0);
  for(let i=0;i<3;i++)out[i+1]+=q[0]*velocity[i];
  return finiteVector(out);
}
