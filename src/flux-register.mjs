import {zero,scale,add,subtract,finiteVector,requireState} from './accounting.mjs';

// A reference reflux register for one coarse face and one synchronization
// interval. Flux densities are oriented OUT of the coarse cell, regardless
// of face normal. Fine calls may carry several face fragments and substeps.
// This records a correction; it does not implement the multirate integrator.
export class FluxRegister {
  constructor(area,duration){
    if(!Number.isFinite(area*duration)||area<=0||duration<=0)throw Error('Invalid face interval');
    this.coverage=area*duration;this.coarse=zero();this.fine=zero();
    this.coarseCoverage=0;this.fineCoverage=0;this.closed=false;
  }
  add(side,fluxDensity,area,dt){
    if(this.closed||!['coarse','fine'].includes(side))throw Error('Closed or invalid flux register');
    if(!(area>0&&dt>0&&Number.isFinite(area*dt)))throw Error('Invalid patch');
    finiteVector(fluxDensity);
    const coverage=area*dt,key=side+'Coverage';
    if(this[key]+coverage>this.coverage*(1+1e-12))throw Error('Face interval over-covered');
    const next=finiteVector(add(this[side],scale(fluxDensity,coverage)));
    this[side].set(next);this[key]+=coverage;
  }
  correction(){
    const complete=x=>Math.abs(x-this.coverage)<=this.coverage*1e-12;
    if(this.closed||!complete(this.coarseCoverage)||!complete(this.fineCoverage))throw Error('Incomplete or already consumed synchronization interval');
    return subtract(this.coarse,this.fine);
  }
  reflux(coarseState){
    requireState(coarseState);
    const corrected=requireState(add(coarseState,this.correction()));
    coarseState.set(corrected);this.closed=true;
  }
}
