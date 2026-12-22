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
