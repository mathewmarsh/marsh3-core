import {OctreeMesh,idealGas} from './octree.mjs';
import {Ledger,vector,zero,sum,add,subtract,scale,requireState,finiteVector} from './accounting.mjs';
import {boundLangmuir} from './langmuir.mjs';

const EPS=32*Number.EPSILON;
const scalar=(v,name,positive=false)=>{
  if(!Number.isFinite(v)||(positive?v<=0:v<0))throw Error('Invalid '+name);
  return v;
};
const sameGeometry=(a,b)=>a.cellKey===b.cellKey&&a.axis===b.axis&&a.side===b.side&&a.area===b.area;
const dims=['x','y','z'];

// Physical first-class interface entity. The adsorbate layer is a distinct
// mass owner. A separate stationary substrate is an explicit heat reservoir.
// The signed interaction energy is counted once, not inside either q.
// q and substrate are extensive, in global SI, and both are stationary.
export class SurfacePatch {
  constructor(def,face,adsorbate,substrate){
    if(typeof def.id!=='string'||!def.id||typeof face.cellKey!=='string'||!/^r[0-7]*$/.test(face.cellKey)||
       face.axis!==def.axis||face.side!==def.side||!Array.isArray(face.center)||face.center.length!==3||
       !face.center.every(Number.isFinite))throw Error('Invalid surface geometry');
    scalar(face.area,'surface area',true);
    this.surfaceId=def.id;
    this.id=def.id+'/'+face.cellKey;
    this.cellKey=face.cellKey;
    this.axis=def.axis;this.side=def.side;
    this.area=face.area;
    this.normal=Object.freeze([0,1,2].map(a=>a===def.axis?def.side:0));
    this.center=Object.freeze(face.center.slice());
    this.capacity=scalar(this.area*def.capacityPerArea,'patch capacity',true);
    this.bindingJPerKg=scalar(def.bindingJPerKg,'binding energy magnitude');
    this.q=Float64Array.from(requireState(adsorbate));
    this.substrate=Float64Array.from(requireState(substrate));
    this.validate();
    Object.freeze(this);
  }
  get boundMass(){return this.q[0];}
  get coverage(){return this.boundMass/this.capacity;}
  get bindingEnergy(){return -this.boundMass*this.bindingJPerKg;}
  validate(){
    requireState(this.q);requireState(this.substrate);
    if(this.q.slice(1).some(v=>v!==0)||this.substrate.slice(1,4).some(v=>v!==0)||
       this.substrate[0]<=0 || this.boundMass>this.capacity*(1+EPS) ||
       !Number.isFinite(this.bindingEnergy))
      throw Error('Invalid stationary surface inventory');
    return this;
  }
  inventory(){
    return sum([this.q,this.substrate,vector(0,0,0,0,this.bindingEnergy)]);
  }
}
function definition(input){
  const {id,axis,side,initialCoverage=0}=input;
  if(typeof id!=='string'||!id.trim()||id.includes('/')||
      !Number.isInteger(axis)||axis<0||axis>2||![-1,1].includes(side)||
      !Number.isFinite(initialCoverage)||initialCoverage<0||initialCoverage>1)
    throw Error('Invalid interface definition');
  return Object.freeze({id,axis,side,initialCoverage,
    capacityPerArea:scalar(input.capacityPerArea,'capacity per area',true),
    substrateMassPerArea:scalar(input.substrateMassPerArea,'substrate mass per area',true),
    substrateEnergyPerArea:scalar(input.substrateEnergyPerArea,'substrate energy per area'),
    bindingJPerKg:scalar(input.bindingJPerKg??0,'binding energy magnitude'),
    ka:scalar(input.ka??0,'adsorption coefficient'),
    kd:scalar(input.kd??0,'desorption coefficient'),
    desorbSpecificEnergy:scalar(input.desorbSpecificEnergy??1,'desorbed specific internal energy',true)});
}

// Only external Cartesian mesh faces are currently modeled. Their IDs are
// stable dyadic addresses under refinement. A face is owned exactly once;
// surfaces do not add independent copies of adjacent cell mass.
export class InterfaceRegistry {
  constructor(mesh,definitions=[]){
    if(!(mesh instanceof OctreeMesh)||!Array.isArray(definitions))throw Error('Expected mesh and interface definitions');
    this.mesh=mesh;this.time=mesh.time;
    this.definitions=Object.freeze(definitions.map(definition).sort((a,b)=>a.axis-b.axis||a.side-b.side));
    const ids=new Set(),walls=new Set();
    for(const d of this.definitions){
      const key=d.axis+':'+d.side;
      if(ids.has(d.id)||walls.has(key))throw Error('Duplicate interface identity or overlapping boundary');
      ids.add(d.id);walls.add(key);
    }
    this._patches=new Map();
    for(const d of this.definitions){
      this._patches.set(d.id,new Map(this._faces(d).map(face=>{
        const p=new SurfacePatch(d,face,vector(face.area*d.capacityPerArea*d.initialCoverage),
          vector(face.area*d.substrateMassPerArea,0,0,0,face.area*d.substrateEnergyPerArea));
        return [p.cellKey,p];
      })));
    }
    this._meshFaces=this.active?mesh.faces():null;
  }
  get active(){return this.definitions.length>0;}
  get count(){return this.patches().length;}
  patches(){return this.definitions.flatMap(d=>[...this._patches.get(d.id).values()]);}
  inventory(){return sum(this.patches().map(p=>p.inventory()));}
  boundMass(){return sum(this.patches().map(p=>p.q))[0];}
  _faces(d){
    return this.mesh.faces().filter(f=>f.axis===d.axis&&(d.side===1?!f.right:!f.left)).map(f=>{
      const c=f.left||f.right,h=2**(-c.l);
      const center=dims.map((k,i)=>(c[k]+(i===d.axis?(d.side===1?h:0):h/2))*this.mesh.length);
      return {cellKey:c.key,axis:d.axis,side:d.side,area:f.area,center};
    }).sort((a,b)=>a.cellKey.localeCompare(b.cellKey));
  }
  snapshot(){
    return {time:this.time,patches:this.patches().map(p=>({id:p.id,cellKey:p.cellKey,
      q:p.q.slice(),substrate:p.substrate.slice()}))};
  }
  // Restore on a matching topology. Internal transactional checkpoint, not
  // a public persistent save format.
  restore(snapshot){
    const targets=new Map(this.patches().map(p=>[p.id,p]));
    if(snapshot.patches.length!==targets.size)throw Error('Interface topology changed');
    const seen=new Set(),pending=[];
    for(const saved of snapshot.patches){
      const p=targets.get(saved.id);
      if(!p||p.cellKey!==saved.cellKey||seen.has(saved.id))throw Error('Invalid interface checkpoint');
      seen.add(saved.id);
      const validated=new SurfacePatch({id:p.surfaceId,axis:p.axis,side:p.side,
        capacityPerArea:p.capacity/p.area,bindingJPerKg:p.bindingJPerKg},
        p,saved.q,saved.substrate);
      pending.push([p,validated]);
    }
    if(!Number.isFinite(snapshot.time)||snapshot.time<0)throw Error('Invalid checkpoint time');
    for(const [p,v] of pending){p.q.set(v.q);p.substrate.set(v.substrate);}
    this.time=snapshot.time;
  }
  // Project old leaf surfaces to new leaf surfaces. Same root boundary,
  // dyadic rectangles are nested or disjoint: use ancestry, never render mesh.
  // Both surface mass owners and binding state survive refinement/coarsening.
  sync(){
    if(!this.active)return;
    const faces=this.mesh.faces();
    if(faces===this._meshFaces)return;
    const next=new Map();
    for(const d of this.definitions){
      const old=this._patches.get(d.id), aggregate=new Map();
      for(const p of old.values()){
        for(let k=p.cellKey;;k=k.slice(0,-1)){
          let a=aggregate.get(k);
          if(!a){a={area:0,qs:[],substrates:[]};aggregate.set(k,a);}
          a.area+=p.area;a.qs.push(p.q);a.substrates.push(p.substrate);
          if(k==='r')break;
        }
      }
      const curr=new Map();
      for(const f of this._faces(d)){
        const exact=old.get(f.cellKey);
        if(exact&&sameGeometry(exact,f)){curr.set(f.cellKey,exact);continue;}
        let ancestor;
        for(let k=f.cellKey;k.length>=1;k=k.slice(0,-1)){
          if(old.has(k)){ancestor=old.get(k);break;}
        }
        let q,s;
        if(ancestor){
          const fraction=f.area/ancestor.area;
          if(!(fraction>0&&fraction<=1+EPS))throw Error('Invalid interface refinement');
          q=scale(ancestor.q,fraction);s=scale(ancestor.substrate,fraction);
        }else{
          const a=aggregate.get(f.cellKey);
          if(!a||Math.abs(a.area-f.area)>EPS*Math.max(a.area,f.area))throw Error('Incomplete interface restriction');
          q=sum(a.qs);s=sum(a.substrates);
        }
        curr.set(f.cellKey,new SurfacePatch(d,f,q,s));
      }
      // Verify geometric and physical ownership before committing all surfaces.
      const before=sum([...old.values()].map(p=>p.inventory()));
      const after=sum([...curr.values()].map(p=>p.inventory()));
      const refArea=this.mesh.length**2;
      if(Math.abs([...curr.values()].reduce((s,p)=>s+p.area,0)-refArea)>EPS*refArea)
        throw Error('Interface area mismatch');
      // Normalize by gross stores rather than near-zero net binding + heat.
      const grossE=[...old.values()].reduce((s,p)=>s+Math.abs(p.substrate[4])+Math.abs(p.bindingEnergy),0);
      const scales=[Math.max(Number.MIN_VALUE,Math.abs(before[0])),1,1,1,Math.max(Number.MIN_VALUE,grossE)];
      for(let i=0;i<5;i++)if(Math.abs(before[i]-after[i])>EPS*scales[i])throw Error('Surface remap conservation failure');
      for(const selector of [p=>p.q,p=>p.substrate]){
        const a=sum([...old.values()].map(selector)),b=sum([...curr.values()].map(selector));
        for(let i=0;i<5;i++)if(Math.abs(a[i]-b[i])>EPS*Math.max(Number.MIN_VALUE,Math.abs(a[i])))
          throw Error('Surface owner remap failure');
      }
      next.set(d.id,curr);
    }
    this._patches=next;this._meshFaces=faces;
  }
  // Operator split after the ordinary reflecting Euler update. The gas is a
  // single adsorbable species. Reaction at fixed wall deposits incoming parcel
  // energy plus released binding energy in the substrate. Its lost momentum
  // is an explicit external constraint impulse; no work by the fixed wall.
  // Reverse transfer spends binding energy and a specified gas internal energy.
  // All patches are planned before committing; corners are deterministic.
  advance(dt,ledger){
    if(!this.active)return;
    if(!Number.isFinite(dt)||dt<=0||this.time+dt<=this.time||this.time+dt!==this.mesh.time||
       !(ledger instanceof Ledger))throw Error('Unsynchronized surface advance');
    this.sync();
    this._advancePatches(dt,ledger,this._rows());
    this.time=this.mesh.time;
  }
  _rows(){return this.definitions.flatMap(d=>[...this._patches.get(d.id).values()].map(p=>[d,p]));}
  // Internal kernel: Chronos calls this only for synchronized cell-local
  // intervals; the registry clock is published at the macro boundary.
  _advancePatches(dt,ledger,rows){
    const cells=new Map(),pending=[],reactions=[];
    for(const [d,p] of rows){
      p.validate();
      const cell=this.mesh.get(p.cellKey),V=this.mesh.volume(cell);
      let gas=cells.get(cell.key)||cell.q.slice();
      const next=boundLangmuir({bound:p.boundMass,free:gas[0],capacity:p.capacity,volume:V,ka:d.ka,kd:d.kd,dt});
      const dm=next-p.boundMass;
      const q=vector(next),sub=p.substrate.slice();
      if(dm>0){
        const packet=scale(gas,dm/gas[0]);packet[0]=dm;
        gas=subtract(gas,packet);
        sub[4]+=packet[4]+d.bindingJPerKg*dm;
        reactions.push(vector(0,-packet[1],-packet[2],-packet[3],0));
      }else if(dm<0){
        const released=-dm,internal=released*d.desorbSpecificEnergy;
        gas=add(gas,vector(released,0,0,0,internal));
        sub[4]-=internal+d.bindingJPerKg*released;
      }
      requireState(gas);idealGas(gas,V,this.mesh.gamma);
      const patch=new SurfacePatch(d,p,q,sub);
      finiteVector(patch.inventory());
      cells.set(cell.key,gas);pending.push([p,patch]);
    }
    const reaction=finiteVector(sum(reactions));
    // Validate prospective ledger entry too, before mutation.
    finiteVector(add(ledger.external.get('stationary interface support reaction')||zero(),reaction));
    for(const [key,q] of cells)this.mesh.get(key).q.set(q);
    for(const [p,v] of pending){p.q.set(v.q);p.substrate.set(v.substrate);}
    if(reaction.some(v=>v!==0))ledger.recordExternal('stationary interface support reaction',reaction);
  }
}
