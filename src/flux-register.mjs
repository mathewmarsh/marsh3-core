import {zero,scale,add,subtract,finiteVector,requireState} from './accounting.mjs';

// One 2:1 coarse face over one coarse step. Integer coordinates in [0,2]
// partition both face axes and time into eight disjoint space-time atoms.
// Each side must tile the SAME domain exactly once. Flux density is oriented
// out of the coarse owner. Physical area/time are derived, not caller supplied.
export class FluxRegister {
  #masks={coarse:0,fine:0};
  #packets={coarse:zero(),fine:zero()};
  #closed=false;
  constructor(area,duration){
    if(!(area>0&&duration>0&&Number.isFinite(area*duration)&&area*duration/8>0))
      throw Error('Invalid face interval');
    Object.defineProperties(this,{area:{value:area},duration:{value:duration}});
  }
  get coarse(){return this.#packets.coarse.slice();}
  get fine(){return this.#packets.fine.slice();}
  get closed(){return this.#closed;}
  // Return the very packet registered, for use in the corresponding update.
  add(side,fluxDensity,patch){
    if(this.#closed||!['coarse','fine'].includes(side))throw Error('Closed or invalid flux register');
    const {u0,u1,v0,v1,t0,t1}=patch??{};
    const valid=(a,b)=>Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&a<b&&b<=2;
    if(!valid(u0,u1)||!valid(v0,v1)||!valid(t0,t1))throw Error('Invalid explicit space-time patch');
    let mask=0;
    for(let t=t0;t<t1;t++)for(let v=v0;v<v1;v++)for(let u=u0;u<u1;u++)mask|=1<<(u+2*v+4*t);
    if(mask&this.#masks[side])throw Error('Overlapping space-time patch');
    finiteVector(fluxDensity);
    const weight=(this.area*((u1-u0)*(v1-v0)/4))*(this.duration*((t1-t0)/2));
    const packet=finiteVector(scale(Float64Array.from(fluxDensity),weight));
    const next=finiteVector(add(this.#packets[side],packet));
    this.#packets[side].set(next);this.#masks[side]|=mask;
    return packet;
  }
  correction(){
    if(this.#closed||this.#masks.coarse!==255||this.#masks.fine!==255)
      throw Error('Incomplete or already consumed synchronization interval');
    return finiteVector(subtract(this.#packets.coarse,this.#packets.fine));
  }
  // Consume exactly once after the caller validates its full corrected update.
  consume(){const q=this.correction();this.#closed=true;return q;}
  reflux(coarseState){
    requireState(coarseState);
    const corrected=requireState(add(coarseState,this.correction()));
    coarseState.set(corrected);this.#closed=true;
  }
}

// Scheduler-only packed registers. Same eight-atom contract as FluxRegister,
// specialized to the canonical four quadrants × two half-steps. A topology
// plan assigns each group and quadrant once. Each recursion depth owns its
// distinct storage; begin() reinitializes it for the next parent interval.
// All checks precede mutation of the packet totals and coverage masks.
export class PackedFluxRegisters {
  constructor(areas){
    this.areas=Float64Array.from(areas);const n=this.areas.length;
    for(const area of this.areas)if(!(area>0&&Number.isFinite(area)))throw Error('Invalid face area');
    this.coarseMask=new Uint16Array(n); // bit 8 means consumed
    this.fineMask=new Uint8Array(n);
    this.coarse=new Float64Array(5*n);this.fine=new Float64Array(5*n);
    this.coarseWeight=new Float64Array(n);this.fineWeight=new Float64Array(n);
    this.predicted=new Float64Array(n);this.actual=new Float64Array(n);
    this.packet=new Float64Array(5);
    this.active=false;
  }
  begin(duration){
    if(!(duration>0&&Number.isFinite(duration)))throw Error('Invalid face interval');
    // Validate all groups before clearing an old scratch interval.
    for(const area of this.areas)if(!(Number.isFinite(area*duration)&&area*duration/8>0&&
      (area*.25)*(duration*.5)>0))throw Error('Invalid face interval');
    for(let j=0;j<this.areas.length;j++){
      this.coarseWeight[j]=(this.areas[j]*.25)*duration;
      this.fineWeight[j]=(this.areas[j]*.25)*(duration*.5);
    }
    this.coarseMask.fill(0);this.fineMask.fill(0);
    this.coarse.fill(0);this.fine.fill(0);this.predicted.fill(0);this.actual.fill(0);
    this.active=true;
  }
  // side=0: coarse quadrant spanning both halves; side=1: fine quadrant
  // in half 0 or 1. The scratch packet is borrowed until the next add.
  addQuadrant(group,side,quadrant,half,sign,density,rate){
    if(!this.active||!Number.isInteger(group)||group<0||group>=this.areas.length||
       (side!==0&&side!==1)||!Number.isInteger(quadrant)||quadrant<0||quadrant>3||
       (side===0?half!==0:half!==0&&half!==1)||(sign!==1&&sign!==-1)||
       density.length!==5||!(rate>=0&&Number.isFinite(rate)))
      throw Error('Invalid packed space-time patch');
    if(this.coarseMask[group]&256)throw Error('Closed flux register');
    const mask=side===0?((1<<quadrant)|(1<<(quadrant+4))):1<<(quadrant+4*half);
    const masks=side===0?this.coarseMask:this.fineMask;
    if(masks[group]&mask)throw Error('Overlapping space-time patch');
    const sums=side===0?this.coarse:this.fine,weights=side===0?this.coarseWeight:this.fineWeight,
      rates=side===0?this.predicted:this.actual,weight=weights[group],offset=group*5,packet=this.packet;
    const nextRate=rates[group]+rate;
    if(!Number.isFinite(nextRate))throw Error('Invalid integrated CFL rate');
    for(let k=0;k<5;k++){
      const f=density[k],p=(sign===1?f:-f)*weight;
      if(!Number.isFinite(f)||!Number.isFinite(p)||!Number.isFinite(sums[offset+k]+p))
        throw Error('Invalid conserved vector');
      packet[k]=p;
    }
    for(let k=0;k<5;k++)sums[offset+k]+=packet[k];
    rates[group]=nextRate;masks[group]|=mask;
    return packet;
  }
  // Read the correction into borrowed scratch and close this register.
  // The caller stages all corrected owners before committing the macro.
  consume(group){
    if(!this.active||!Number.isInteger(group)||group<0||group>=this.areas.length||
       this.coarseMask[group]!==255||this.fineMask[group]!==255)
      throw Error('Incomplete or already consumed synchronization interval');
    const offset=group*5,p=this.packet;
    for(let k=0;k<5;k++){
      p[k]=this.coarse[offset+k]-this.fine[offset+k];
      if(!Number.isFinite(p[k]))throw Error('Invalid conserved vector');
    }
    this.coarseMask[group]|=256;
    return p;
  }
}
