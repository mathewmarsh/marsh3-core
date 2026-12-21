import {fromPrimitive, vector, sum, kinetic, requireState} from './accounting.mjs';
export const G_SI=6.67430e-11;
const norm2=v=>v.reduce((s,x)=>s+x*x,0);
export class GravitySystem {
  constructor(bodies,{G=G_SI,softening=0}={}) {
    if(!Number.isFinite(G)||G<0||!Number.isFinite(softening)||softening<0)throw Error('Invalid gravity parameters');
    this.G=G;this.softening=softening;this.time=0;
    this.bodies=bodies.map(b=>{
      if(!Number.isFinite(b.mass)||b.mass<=0||b.position.length!==3||!b.position.every(Number.isFinite))throw Error('Invalid body');
      return {id:b.id,position:Float64Array.from(b.position),q:fromPrimitive(b.mass,b.velocity,b.internalEnergy??0)};
    });
    if(new Set(this.bodies.map(b=>b.id)).size!==this.bodies.length)throw Error('Duplicate body ID');
  }
  pairs(){
    const force=this.bodies.map(()=>new Float64Array(3));
    let potential=0;
    for(let i=0;i<this.bodies.length;i++)for(let j=i+1;j<this.bodies.length;j++){
      const a=this.bodies[i],b=this.bodies[j],dr=b.position.map((v,k)=>v-a.position[k]);
      const r2=norm2(dr)+this.softening**2;
      if(r2<=0)throw Error('Point collision: no collision model');
      const r=Math.sqrt(r2),gmm=this.G*a.q[0]*b.q[0];
      potential-=gmm/r;
      const f=gmm/(r2*r);
      for(let k=0;k<3;k++){const v=f*dr[k];force[i][k]+=v;force[j][k]-=v;}
    }
    return {force,potential};
  }
  inventory(){
    return sum([...this.bodies.map(b=>b.q),vector(0,0,0,0,this.pairs().potential)]);
  }
  angularMomentum(){
    const L=new Float64Array(3);
    for(const b of this.bodies){
      const [x,y,z]=b.position,[,px,py,pz]=b.q;
      L[0]+=y*pz-z*py;L[1]+=z*px-x*pz;L[2]+=x*py-y*px;
    }
    return L;
  }
  // Fixed-step kick-drift-kick. Momentum is pairwise, symplectic integration
  // yields bounded energy error in appropriate stable trajectories, not exact E.
  step(dt){
    if(!Number.isFinite(dt)||dt<=0)throw Error('Invalid step');
    const backup=this.bodies.map(b=>({position:b.position.slice(),q:b.q.slice()}));
    const kick=(forces,h)=>{
      for(let i=0;i<this.bodies.length;i++){
        const b=this.bodies[i],internal=b.q[4]-kinetic(b.q);
        for(let k=0;k<3;k++)b.q[k+1]+=forces[i][k]*h;
        b.q[4]=internal+kinetic(b.q);
        requireState(b.q);
      }
    };
    try {
      kick(this.pairs().force,dt/2);
      for(const b of this.bodies)for(let k=0;k<3;k++){
        b.position[k]+=dt*b.q[k+1]/b.q[0];
        if(!Number.isFinite(b.position[k]))throw Error('Nonfinite position');
      }
      kick(this.pairs().force,dt/2);this.time+=dt;
    } catch(e) {
      for(let i=0;i<this.bodies.length;i++){this.bodies[i].position.set(backup[i].position);this.bodies[i].q.set(backup[i].q);}
      throw e;
    }
  }
}
