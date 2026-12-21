import {Ledger,sum,coupledDrag} from './accounting.mjs';
import {OctreeMesh} from './octree.mjs';
import {GravitySystem} from './gravity.mjs';

// Common inventory for independent solver owners in one inertial frame.
// No global time integration is implied. Coupling is only at synchronized time
// and shared spatial coordinates. Cross-domain gravity/AMR subcycling is not
// implemented: these must become explicit numerical models rather than hidden sources.
export class ConservationWorld {
  constructor({mesh,bodies}) {
    if(!(mesh instanceof OctreeMesh)||!(bodies instanceof GravitySystem))throw Error('Expected mesh and gravity owners');
    if(mesh.time!==bodies.time)throw Error('Initial clocks must agree');
    this.mesh=mesh;this.bodies=bodies;this.ledger=new Ledger(this.inventory());
  }
  inventory(){return sum([this.mesh.inventory(),this.bodies.inventory()]);}
  audit(scales){return this.ledger.audit(this.inventory(),scales);}
  coupleDrag(bodyId,fraction){
    if(Math.abs(this.mesh.time-this.bodies.time)>8*Number.EPSILON*Math.max(1,this.mesh.time,this.bodies.time))throw Error('Unsynchronized coupling');
    const body=this.bodies.bodies.find(b=>b.id===bodyId);
    if(!body)throw Error('Unknown body');
    const c=this.mesh.leafAt(...body.position.map(v=>v/this.mesh.length));
    if(!c)throw Error('Body outside mesh');
    return coupledDrag(c.q,body.q,fraction);
  }
  // Reference integrator uses a shared CFL-constrained step, without
  // automatic drag or cross-domain self-gravity; users explicitly couple.
  step(dt){
    if(Math.abs(this.mesh.time-this.bodies.time)>8*Number.EPSILON*Math.max(1,this.mesh.time,this.bodies.time))throw Error('Unsynchronized step');
    // Advance particle trajectory first with restore-on-failure. Mesh step
    // is transactional, so there is no partially advanced composite state.
    const time=this.bodies.time, backup=this.bodies.bodies.map(b=>({position:b.position.slice(),q:b.q.slice()}));
    try {this.bodies.step(dt);this.mesh.step(dt,this.ledger);}
    catch(e){
      this.bodies.time=time;
      this.bodies.bodies.forEach((b,i)=>{b.q.set(backup[i].q);b.position.set(backup[i].position);});
      throw e;
    }
  }
}
