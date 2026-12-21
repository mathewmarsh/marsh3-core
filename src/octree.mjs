import {zero, sum, scale, add, subtract, requireState, admissible, fromPrimitive, kinetic, Ledger} from './accounting.mjs';

// First-order, leaf-only octree finite volume. Local coordinates are dyadic
// fractions of the root; root length is physical metres. No global meter-sized
// lattice is allocated. Each interface patch has exactly one oriented flux.
function leaf(key,l,x,y,z,q) {return {key,l,x,y,z,q:Float64Array.from(requireState(q))};}
const dimensions=['x','y','z'];
const sid=c=>2**(-c.l);
const lo=(c,a)=>c[dimensions[a]];
const hi=(c,a)=>lo(c,a)+sid(c);
const u=(q,i)=>q[i+1]/q[0];
export function idealGas(q,V,gamma) {
  if(q[0]<=0) throw Error('Vacuum Euler solver not implemented');
  const rho=q[0]/V, pressure=(gamma-1)*(q[4]-kinetic(q))/V;
  if(!(rho>0&&pressure>0)) throw Error('Positive density and pressure required');
  return {rho,pressure,velocity:[u(q,0),u(q,1),u(q,2)],sound:Math.sqrt(gamma*pressure/rho)};
}
export function gasState(volume,rho,velocity,pressure,gamma=1.4) {
  if(!(volume>0&&rho>0&&pressure>0&&gamma>1)) throw Error('Invalid gas state');
  return fromPrimitive(volume*rho,velocity,pressure*volume/(gamma-1));
}
function flux(q,V,gamma,axis) {
  const g=idealGas(q,V,gamma), speed=g.velocity[axis], density=scale(q,1/V);
  const f=scale(density,speed);
  f[axis+1]+=g.pressure;
  f[4]+=g.pressure*speed;
  return {f,density,a:Math.abs(speed)+g.sound};
}
function rusanov(left,right,VL,VR,gamma,axis) {
  const L=flux(left,VL,gamma,axis),R=flux(right,VR,gamma,axis);
  return scale(subtract(add(L.f,R.f),scale(subtract(R.density,L.density),Math.max(L.a,R.a))),.5);
}
export class OctreeMesh {
  constructor({length=1,gamma=1.4,maxLevel=8,initial}={}) {
    if(!Number.isFinite(length)||length<=0||!Number.isFinite(gamma)||gamma<=1||!Number.isInteger(maxLevel)||maxLevel<0||maxLevel>16) throw Error('Invalid octree settings');
    this.length=length;this.gamma=gamma;this.maxLevel=maxLevel;
    this.leaves=new Map([['r',leaf('r',0,0,0,0,initial||gasState(length**3,1,[0,0,0],1,gamma))]]);
    this._faces=null;this.time=0;this.ticks=0;
  }
  get count(){return this.leaves.size;}
  volume(c){return (this.length*sid(c))**3;}
  inventory(){return sum([...this.leaves.values()].map(c=>c.q));}
  get(key){const c=this.leaves.get(key);if(!c)throw Error('Unknown leaf '+key);return c;}
  refine(key){
    const c=this.get(key);
    if(c.l>=this.maxLevel)throw Error('Maximum refinement reached');
    const children=[], h=sid(c)/2;
    for(let i=0;i<8;i++)children.push(leaf(key+i,c.l+1,c.x+(i&1)*h,c.y+((i>>1)&1)*h,c.z+((i>>2)&1)*h,scale(c.q,1/8)));
    this.leaves.delete(key);for(const child of children)this.leaves.set(child.key,child);
    this._faces=null;return children.map(c=>c.key);
  }
  coarsen(key){
    const children=Array.from({length:8},(_,i)=>this.get(key+i)),c=children[0];
    const parent=leaf(key,c.l-1,c.x,c.y,c.z,sum(children.map(d=>d.q)));
    for(const child of children)this.leaves.delete(child.key);
    this.leaves.set(key,parent);this._faces=null;return parent;
  }
  leafAt(x,y,z){
    const pos=[x,y,z];if(pos.some(p=>!Number.isFinite(p)||p<0||p>=1))return null;
    let k='r',base=[0,0,0],h=1;
    while(!this.leaves.has(k)){
      h/=2;let code=0;
      for(let i=0;i<3;i++)if(pos[i]>=base[i]+h){code|=1<<i;base[i]+=h;}
      k+=code;
    }
    return this.get(k);
  }
  // Build topology by plane and overlap, cached until a refinement event.
  // Deliberately simple reference implementation, not a production AMR index.
  faces(){
    if(this._faces)return this._faces;
    const planes=new Map(), faces=[];
    const append=(axis,p,side,c)=>{
      const key=axis+':'+p;
      if(!planes.has(key))planes.set(key,{axis,p,plus:[],minus:[]});
      planes.get(key)[side].push(c);
    };
    for(const c of this.leaves.values())for(let a=0;a<3;a++){
      append(a,lo(c,a),'minus',c);append(a,hi(c,a),'plus',c);
    }
    const faceArea=c=>(sid(c)*this.length)**2;
    for(const plane of planes.values()){
      const {axis:a,p,plus,minus}=plane;
      if(p===0||p===1){
        for(const c of p===0?minus:plus)faces.push({axis:a,left:p===1?c:null,right:p===0?c:null,area:faceArea(c)});
        continue;
      }
      const [b,d]=[0,1,2].filter(i=>i!==a);
      for(const l of plus)for(const r of minus){
        const w=Math.min(hi(l,b),hi(r,b))-Math.max(lo(l,b),lo(r,b));
        const h=Math.min(hi(l,d),hi(r,d))-Math.max(lo(l,d),lo(r,d));
        if(w>0&&h>0)faces.push({axis:a,left:l,right:r,area:w*h*this.length**2});
      }
    }
    this._faces=faces;return faces;
  }
  topologyError(){
    const coverage=new Map([...this.leaves.values()].map(c=>[c.key,new Float64Array(6)]));
    for(const f of this.faces()){
      if(f.left)coverage.get(f.left.key)[f.axis*2+1]+=f.area;
      if(f.right)coverage.get(f.right.key)[f.axis*2]+=f.area;
    }
    let err=0;for(const c of this.leaves.values())for(const area of coverage.get(c.key)){
      const want=(sid(c)*this.length)**2;err=Math.max(err,Math.abs(area-want)/want);
    }
    return err;
  }
  stableDt(cfl=.35) {
    if(!(cfl>0&&cfl<1))throw Error('Invalid CFL');
    const rates=new Map([...this.leaves.values()].map(c=>[c.key,0]));
    const speeds=new Map([...this.leaves.values()].map(c=>[c.key,idealGas(c.q,this.volume(c),this.gamma)]));
    for(const f of this.faces()){
      const speed=c=>Math.abs(speeds.get(c.key).velocity[f.axis])+speeds.get(c.key).sound;
      const a=Math.max(f.left?speed(f.left):0,f.right?speed(f.right):0);
      for(const c of [f.left,f.right])if(c)rates.set(c.key,rates.get(c.key)+a*f.area);
    }
    let dt=Infinity;
    for(const c of this.leaves.values())dt=Math.min(dt,cfl*this.volume(c)/rates.get(c.key));
    return dt;
  }
  step(dt,ledger) {
    if(!Number.isFinite(dt)||dt<=0||dt>this.stableDt(.5)*(1+1e-12))throw Error('Time step violates CFL bound');
    if(!(ledger instanceof Ledger))throw Error('A ledger is required to record wall reaction');
    const delta=new Map([...this.leaves.values()].map(c=>[c.key,zero()]));
    const external=[];
    for(const {axis,left,right,area} of this.faces()){
      let flux;
      if(left&&right){
        flux=rusanov(left.q,right.q,this.volume(left),this.volume(right),this.gamma,axis);
      }else{
        // Stationary reflecting wall: mirrored ghost velocity. Momentum can
        // change, but no mass or energy crosses a stationary wall.
        const c=left||right,ghost=c.q.slice();ghost[axis+1]*=-1;
        const V=this.volume(c);
        flux=left?rusanov(c.q,ghost,V,V,this.gamma,axis):rusanov(ghost,c.q,V,V,this.gamma,axis);
        flux[0]=0;flux[4]=0;
      }
      const packet=scale(flux,area*dt);
      if(left)delta.set(left.key,subtract(delta.get(left.key),packet));
      else external.push(packet);
      if(right)delta.set(right.key,add(delta.get(right.key),packet));
      else external.push(scale(packet,-1));
    }
    // Validate the whole update before mutating any owner or the ledger.
    const next=new Map();
    for(const c of this.leaves.values()){
      const q=add(c.q,delta.get(c.key));
      if(!admissible(q)||q[0]<=0||q[4]<=kinetic(q))throw Error('Unphysical Euler update; reduce step');
      next.set(c.key,q);
    }
    for(const c of this.leaves.values())c.q.set(next.get(c.key));
    ledger.recordExternal('stationary wall reaction',sum(external));
    this.time+=dt;this.ticks++;
  }
}
