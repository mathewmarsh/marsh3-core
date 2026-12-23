import {River,G,RHO,DX,WIDTH,NZ,CHUNK_LENGTH,MAX_CHUNKS} from './river.mjs';
import {hullDefinition,preset,makeBody,bodyHydrostatics,integrateBody,applyImpulse,matrix,rot,add,sub,mul,MAX_BODIES,VOXEL} from './hull.mjs';
import {sha256JSON} from '../src/nomos.mjs';
const RELEASE='C0.9-Hydros',MAX_ADVANCE=24,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const plain=(v)=>v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
const finite=(v)=>typeof v==='number'&&Number.isFinite(v);
const vec=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(finite);
export class HydrosWorld {
 constructor({kind='river',chunks=12,flow=1.15,friction=.016,starter=true}={}){
  this.river=new River({kind,chunks,flow,friction});this.bodies=[];this.nextId=1;this.steps=0;this.revision=0;this.collisions=0;
  this.solidLedger={mass:0,px:0,pz:0,groundPx:0,groundPz:0};
  if(starter){if(kind==='tank')this.launch(preset('cube'),10,12,'Wood cube');
   else{this.launch(preset('canoe'),16,11,'Canoe');this.launch(preset('raft'),24,15,'Raft');this.launch(preset('log'),35,10,'Log');}}
 }
 get time(){return this.river.time;}
 launch(cells,x,z,label='Custom hull'){
  if(this.bodies.length>=MAX_BODIES)throw Error('24 floating object limit');
  if(!finite(x)||!finite(z)||x<4||x>this.river.length-4||z<2||z>WIDTH-2||typeof label!=='string'||label.length<1||label.length>40)throw Error('Invalid launch position');
  const def=hullDefinition(cells),w=this.river.sample(x,z);
  if(w.depth<.4)throw Error('Choose deeper water to launch');
  // Spawn in an estimated hydrostatic equilibrium. Solver subsequently evolves
  // the actual forces, rotations, currents and contacts.
  const b=makeBody(this.nextId,def,[x,w.surface,z]);b.label=label;
  let lo=w.surface-10,hi=w.surface+10;
  if(def.mass<RHO*def.volume){for(let i=0;i<28;i++){b.pos[1]=(lo+hi)/2;const f=bodyHydrostatics(b,this.river).volume*RHO;if(f>def.mass)lo=b.pos[1];else hi=b.pos[1];}b.pos[1]=(lo+hi)/2;}
  else b.pos[1]=w.surface+def.solid.reduce((v,c)=>Math.max(v,-c.local[1]+VOXEL/2),0)+.08;
  const s=bodyHydrostatics(b,this.river);b.wet=s.volume;b.buoyancy=s.force;
  // Prevent overlapping authoring positions from introducing large contact impulses.
  if(this.bodies.some(a=>Math.hypot(a.pos[0]-x,a.pos[2]-z)<a.def.radius+def.radius+.1))throw Error('Launch farther from existing objects');
  this.nextId++;this.bodies.push(b);this.solidLedger.mass+=def.mass;this.revision++;return b.id;
 }
 extend(n=8){this.river.extend(n);this.revision++;}
 ensureReach(){
  const r=this.river;if(r.kind==='tank')return;
  const max=Math.max(0,...this.bodies.map(b=>b.pos[0]+b.def.radius));
  if(max>r.length-CHUNK_LENGTH*1.5&&r.chunks<MAX_CHUNKS)this.extend(Math.min(8,MAX_CHUNKS-r.chunks));
  if(max>r.length-4&&r.chunks===MAX_CHUNKS)throw Error('4.096 km resident reach limit reached; save this experiment');
 }
 contacts(){
  // Chunk-indexed broad phase. Adjacent chunk pair handling is unique.
  const buckets=new Map();
  for(const b of this.bodies){const k=Math.floor(b.pos[0]/CHUNK_LENGTH);if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(b);}
  for(const [k,arr] of buckets)for(const a of arr)for(const off of [-1,0,1])for(const b of buckets.get(k+off)||[]){
   if(a.id>=b.id)continue;const dx=b.pos[0]-a.pos[0],dz=b.pos[2]-a.pos[2],distance=Math.hypot(dx,dz),reach=a.def.radius+b.def.radius;
   if(distance>=reach||Math.abs(a.pos[1]-b.pos[1])>1.5)continue;
   const nx=distance>1e-9?dx/distance:1,nz=distance>1e-9?dz/distance:0,ia=1/a.def.mass,ib=1/b.def.mass,inv=ia+ib;
   const delta=reach-distance,pa=delta*ia/inv,pb=delta*ib/inv;
   a.pos[0]-=nx*pa;a.pos[2]-=nz*pa;b.pos[0]+=nx*pb;b.pos[2]+=nz*pb;
   const relative=(b.vel[0]-a.vel[0])*nx+(b.vel[2]-a.vel[2])*nz;
   if(relative<0){const j=-1.08*relative/inv;applyImpulse(a,[-j*nx,0,-j*nz]);applyImpulse(b,[j*nx,0,j*nz]);this.collisions++;}
  }
 }
 step(cap=.045){
  this.ensureReach();const r=this.river;
  if(this.bodies.some(b=>b.pos[0]<0||b.pos[0]>r.length))throw Error('A body crossed an open end; extend or reset the reach');
  const dt=r.stableDt(cap);r.step(dt);
  for(const b of this.bodies){
   const j=integrateBody(b,r,dt);this.solidLedger.groundPx+=j[0];this.solidLedger.groundPz+=j[2];
  }
  this.contacts();this.steps++;return dt;
 }
 audit(){
  const r=this.river,a=r.audit();let mass=0,px=0,pz=0;
  for(const b of this.bodies){mass+=b.def.mass;px+=b.def.mass*b.vel[0];pz+=b.def.mass*b.vel[2];}
  const l=this.solidLedger,e=r.ledger;
  const ex=r.initial.px+e.externalPx+l.px+l.groundPx,ez=r.initial.pz+e.externalPz+l.pz+l.groundPz;
  const rx=a.actual.px+px-ex,rz=a.actual.pz+pz-ez;
  return {volume:a.actual.volume,volumeResidual:a.volumeResidual,fluidPxResidual:a.pxResidual,fluidPzResidual:a.pzResidual,solidMass:mass,solidMassResidual:mass-l.mass,momentumXResidual:rx,momentumZResidual:rz,
   relativeResidual:Math.max(Math.abs(a.volumeResidual)/Math.max(1,a.actual.volume),Math.abs(rx)/Math.max(1,Math.abs(ex),RHO*a.actual.volume),Math.abs(rz)/Math.max(1,Math.abs(ez),RHO*a.actual.volume)),ledger:{...e},contacts:this.collisions};
 }
 data(){
  const r=this.river,N=r.size;return {release:RELEASE,kind:r.kind,flow:r.flow,friction:r.friction,chunks:r.chunks,time:r.time,steps:this.steps,nextId:this.nextId,collisions:this.collisions,
   h:Array.from(r.h.subarray(0,N)),u:Array.from(r.u.subarray(0,N)),v:Array.from(r.v.subarray(0,N)),initial:{...r.initial},ledger:{...r.ledger},solidLedger:{...this.solidLedger},
   bodies:this.bodies.map(b=>({id:b.id,label:b.label,cells:b.def.cells.map(c=>c.slice()),pos:b.pos.slice(),vel:b.vel.slice(),q:b.q.slice(),L:b.L.slice(),originX:b.originX,chunk:b.chunk,crossings:b.crossings,distance:b.distance,wet:b.wet,buoyancy:b.buoyancy,grounded:b.grounded}))};
 }
 async receipt(){const world=this.data();return {world,sha256:await sha256JSON(world)};}
 static async restore(receipt){
  if(!plain(receipt)||!plain(receipt.world)||typeof receipt.sha256!=='string'||!/^[0-9a-f]{64}$/.test(receipt.sha256))throw Error('Invalid Hydros receipt');
  const d=receipt.world;if(d.release!==RELEASE||!Number.isInteger(d.chunks)||d.chunks<1||d.chunks>MAX_CHUNKS||!Array.isArray(d.bodies)||d.bodies.length>MAX_BODIES||!finite(d.time)||d.time<0||!Number.isSafeInteger(d.steps)||d.steps<0||!Number.isSafeInteger(d.nextId)||d.nextId<1||!Number.isSafeInteger(d.collisions)||d.collisions<0)throw Error('Invalid world metadata');
  const w=new HydrosWorld({kind:d.kind,chunks:d.chunks,flow:d.flow,friction:d.friction,starter:false}),r=w.river,N=r.size;
  if(!vec(d.h,N)||!vec(d.u,N)||!vec(d.v,N)||d.h.some((h,i)=>h<0||h>1e4||Math.abs(d.u[i])>1e6||Math.abs(d.v[i])>1e6))throw Error('Invalid fluid arrays');
  for(const [a,b] of [[d.initial,r.initial],[d.ledger,r.ledger],[d.solidLedger,w.solidLedger]])if(!plain(a)||Object.keys(a).length!==Object.keys(b).length||!Object.keys(b).every(k=>finite(a[k])))throw Error('Invalid ledger');
  if(await sha256JSON(d)!==receipt.sha256)throw Error('World digest mismatch');
  r.h.set(d.h);r.u.set(d.u);r.v.set(d.v);r.initial={...d.initial};r.ledger={...d.ledger};r.time=d.time;
  w.steps=d.steps;w.nextId=d.nextId;w.collisions=d.collisions;w.solidLedger={...d.solidLedger};
  const ids=new Set();for(const c of d.bodies){
   if(!plain(c)||!Number.isInteger(c.id)||c.id<1||c.id>=w.nextId||ids.has(c.id)||typeof c.label!=='string'||c.label.length>40||!vec(c.pos,3)||!vec(c.vel,3)||!vec(c.q,4)||!vec(c.L,3)||Math.abs(Math.hypot(...c.q)-1)>1e-6||!finite(c.originX)||!Number.isInteger(c.chunk)||!Number.isSafeInteger(c.crossings)||c.crossings<0||!finite(c.distance)||!finite(c.wet)||!finite(c.buoyancy)||typeof c.grounded!=='boolean')throw Error('Invalid rigid body');
   const b=makeBody(c.id,hullDefinition(c.cells),c.pos,{velocity:c.vel,orientation:c.q});Object.assign(b,{label:c.label,L:c.L.slice(),originX:c.originX,chunk:c.chunk,crossings:c.crossings,distance:c.distance,wet:c.wet,buoyancy:c.buoyancy,grounded:c.grounded});ids.add(c.id);w.bodies.push(b);
  }
  const a=w.audit();if(a.relativeResidual>1e-8||Math.abs(a.solidMassResidual)>1e-6||r.initial.volume<0||r.ledger.waterIn<0||r.ledger.waterOut<0||r.ledger.extension<0)throw Error('Receipt violates conservation ledger');
  // Replay is a state checkpoint, not an independently validated scientific result.
  return w;
 }
}
export class HydrosEngine{
 constructor(){this.world=new HydrosWorld();this.serial=1;this.lastTopology=null;this.lastDefs=null;}
 snapshot(force=false,elapsed=0,advanced=0){
  const w=this.world,r=w.river,N=r.size,topology=force||r.chunks!==this.lastTopology,defs=force||w.revision!==this.lastDefs;
  const fields=new Float32Array(N*3);
  for(let i=0;i<N;i++){const h=r.h[i];fields[i*3]=h;fields[i*3+1]=h>1e-7?r.u[i]/h:0;fields[i*3+2]=h>1e-7?r.v[i]/h:0;}
  this.lastTopology=r.chunks;this.lastDefs=w.revision;
  return {serial:this.serial,time:w.time,steps:w.steps,length:r.length,chunks:r.chunks,cols:r.cols,width:WIDTH,nz:NZ,dx:DX,kind:r.kind,flow:r.flow,
   bed:topology?Float32Array.from(r.bed.subarray(0,N)):null,fields,defs:defs?w.bodies.map(b=>({id:b.id,label:b.label,cells:b.def.cells,local:b.def.solid.map(c=>[...c.local,c.mat]),mass:b.def.mass,volume:b.def.volume,radius:b.def.radius,air:b.def.air.length})):null,
   bodies:w.bodies.map(b=>({id:b.id,pos:b.pos,vel:b.vel,q:b.q,wet:b.wet,buoyancy:b.buoyancy,grounded:b.grounded,crossings:b.crossings,distance:b.distance})),audit:w.audit(),elapsed,advanced};
 }
 async handle(req){
  const t=performance.now(),w=this.world;
  if(req.op==='init')return {snapshot:this.snapshot(true)};
  if(req.op==='advance'){if(!Number.isInteger(req.n)||req.n<1||req.n>MAX_ADVANCE)throw Error('Invalid step batch');let advanced=0,error=null;
   try{while(advanced<req.n){w.step();advanced++;if(performance.now()-t>=16)break;}}catch(e){error=e.message;}
   return {snapshot:this.snapshot(false,performance.now()-t,advanced),error};
  }
  if(req.op==='step'){w.step();return {snapshot:this.snapshot(false,performance.now()-t,1)};}
  if(req.op==='launch'){const id=w.launch(req.cells,req.x,req.z,req.label);return {snapshot:this.snapshot(),selected:id};}
  if(req.op==='extend'){w.extend(Math.min(8,MAX_CHUNKS-w.river.chunks));return {snapshot:this.snapshot()};}
  if(req.op==='reset'){this.world=new HydrosWorld({kind:req.kind,chunks:req.kind==='tank'?2:12,flow:req.flow??1.15});this.serial++;return {snapshot:this.snapshot(true)};}
  if(req.op==='save')return {receipt:await w.receipt()};
  if(req.op==='load'){const next=await HydrosWorld.restore(req.receipt);this.world=next;this.serial++;return {snapshot:this.snapshot(true)};}
  throw Error('Unknown Hydros request');
 }
}
