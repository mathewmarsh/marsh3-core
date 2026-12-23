import {Ledger,sum,coupledDrag} from './accounting.mjs';
import {OctreeMesh} from './octree.mjs';
import {GravitySystem} from './gravity.mjs';
import {InterfaceRegistry} from './interfaces.mjs';
import {stepSubcycled} from './chronos.mjs';
import {stepNomos} from './nomos.mjs';

// Common inventory for independent solver owners in one inertial frame.
// No global time integration is implied. Coupling is only at synchronized time
// and shared spatial coordinates. Chronos supports within-chart AMR time
// subcycling; cross-domain gravity/force subcycling is not implemented.
export class ConservationWorld {
  constructor({mesh,bodies,interfaces=[]}) {
    if(!(mesh instanceof OctreeMesh)||!(bodies instanceof GravitySystem))throw Error('Expected mesh and gravity owners');
    if(mesh.time!==bodies.time)throw Error('Initial clocks must agree');
    this.mesh=mesh;this.bodies=bodies;
    this.interfaces=new InterfaceRegistry(mesh,interfaces);
    this.ledger=new Ledger(this.inventory());
    this.lastChronos=null;this.lastNomos=null;
  }
  inventory(){return sum([this.mesh.inventory(),this.bodies.inventory(),this.interfaces.inventory()]);}
  audit(scales){return this.ledger.audit(this.inventory(),scales);}
  coupleDrag(bodyId,fraction){
    if(Math.abs(this.mesh.time-this.bodies.time)>8*Number.EPSILON*Math.max(1,this.mesh.time,this.bodies.time))throw Error('Unsynchronized coupling');
    const body=this.bodies.bodies.find(b=>b.id===bodyId);
    if(!body)throw Error('Unknown body');
    const c=this.mesh.leafAt(...body.position.map(v=>v/this.mesh.length));
    if(!c)throw Error('Body outside mesh');
    return coupledDrag(c.q,body.q,fraction);
  }
  // Controlled AMR entry points. Remap surface owners along with mesh leaves.
  adapt(operation,key){
    if(!['refine','coarsen'].includes(operation))throw Error('Invalid adaptation');
    const checkpoint=typeof this.mesh.topologyCheckpoint==='function'?this.mesh.topologyCheckpoint():null;
    const leaves=checkpoint?null:new Map(this.mesh.leaves),faces=this.mesh._faces;
    try{
      const result=this.mesh[operation](key);
      this.interfaces.sync();
      return result;
    }catch(e){
      if(checkpoint)this.mesh.restoreTopology(checkpoint);
      else {this.mesh.leaves=leaves;this.mesh._faces=faces;}
      throw e;
    }
  }
  stepSubcycled(dt){return stepSubcycled(this,dt);}
  stepNomos(dt,profile){return stepNomos(this,dt,profile);}
  refine(key){return this.adapt('refine',key);}
  coarsen(key){return this.adapt('coarsen',key);}
  // Reference integrator uses a shared CFL-constrained step, without
  // automatic drag or cross-domain self-gravity; users explicitly couple.
  step(dt){
    if(Math.abs(this.mesh.time-this.bodies.time)>8*Number.EPSILON*Math.max(1,this.mesh.time,this.bodies.time))throw Error('Unsynchronized step');
    // An attached interface adds an additional atomic stage. Synchronize
    // geometry before the physical step and checkpoint only if active.
    const active=this.interfaces.active;
    if(active){
      if(this.interfaces.time!==this.mesh.time)
        throw Error('Unsynchronized interface clock');
      this.interfaces.sync();
    }
    const time=this.bodies.time, backup=this.bodies.bodies.map(b=>({position:b.position.slice(),q:b.q.slice()}));
    const surfaceBackup=active?this.interfaces.snapshot():null;
    const meshBackup=active?{time:this.mesh.time,ticks:this.mesh.ticks,qs:[...this.mesh.leaves.values()].map(c=>[c.key,c.q.slice()])}:null;
    const ledgerBackup=active?{entries:this.ledger.entries,external:new Map([...this.ledger.external].map(([k,q])=>[k,q.slice()]))}:null;
    try {
      this.bodies.step(dt);
      this.mesh.step(dt,this.ledger);
      if(active)this.interfaces.advance(dt,this.ledger);
    }catch(e){
      this.bodies.time=time;
      this.bodies.bodies.forEach((b,i)=>{b.q.set(backup[i].q);b.position.set(backup[i].position);});
      if(active){
        this.mesh.time=meshBackup.time;this.mesh.ticks=meshBackup.ticks;
        for(const [k,q] of meshBackup.qs)this.mesh.get(k).q.set(q);
        this.interfaces.restore(surfaceBackup);
        this.ledger.entries=ledgerBackup.entries;this.ledger.external=ledgerBackup.external;
      }
      throw e;
    }
  }
}
