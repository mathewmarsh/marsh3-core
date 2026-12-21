// Experimental conservative interface contract, not a material library.
// Closed, well-mixed, single-species, monolayer Langmuir batch.
import {exchange, finiteVector, requireState, scale, sum, vector} from './accounting.mjs';
import {boundLangmuir} from './langmuir.mjs';

function scalar(x, name, positive=false) {
  if(!Number.isFinite(x) || (positive ? x<=0 : x<0)) throw Error('Invalid '+name);
  return x;
}
export class AdsorptionPair {
  constructor({bulk, support, freeMass=0, boundMass=0, volume, area,
    capacityPerArea, ka, kd, bindingJPerKg=0}) {
    if(bulk===support)throw Error('Bulk and support must have different owners');
    this.bulk=Float64Array.from(requireState(bulk));
    this.support=Float64Array.from(requireState(support));
    this.volume=scalar(volume,'volume',true);
    this.area=scalar(area,'area',true);
    this.capacityPerArea=scalar(capacityPerArea,'capacity per area',true);
    this.capacity=scalar(this.area*this.capacityPerArea,'capacity',true);
    this.ka=scalar(ka,'adsorption rate');
    this.kd=scalar(kd,'desorption rate');
    this.bindingJPerKg=scalar(bindingJPerKg,'specific binding energy');
    this.freeMass=scalar(freeMass,'free species');
    this.boundMass=scalar(boundMass,'bound species');
    this.time=0;
    this.assertState();
  }
  assertState(){
    requireState(this.bulk); requireState(this.support);
    if(this.freeMass<0||this.freeMass>this.bulk[0]||this.boundMass<0||
      this.boundMass>=this.support[0]||this.boundMass>this.capacity)
      throw Error('Invalid species ownership or site occupancy');
    if(!Number.isFinite(this.bindingEnergy))throw Error('Unrepresentable binding energy');
  }
  get coverage(){return this.boundMass/this.capacity;}
  get concentration(){return this.freeMass/this.volume;}
  get speciesMass(){return this.freeMass+this.boundMass;}
  get bindingEnergy(){return -this.bindingJPerKg*this.boundMass;}
  inventory(){
    // Bound species mass is already inside support[0]. The separate
    // interaction owner contributes signed binding energy only.
    return sum([this.bulk,this.support,vector(0,0,0,0,this.bindingEnergy)]);
  }
  // Backward Euler: solve a strictly monotone residual on the feasible
  // interval. It prevents negative bulk concentration and overfilled sites,
  // and is first-order in time. Rates are fixed effective coefficients.
  nextBound(dt){
    return boundLangmuir({bound:this.boundMass,free:this.freeMass,capacity:this.capacity,
      volume:this.volume,ka:this.ka,kd:this.kd,dt});
  }
  step(dt){
    this.assertState();
    const boundNext=this.nextBound(dt), dm=boundNext-this.boundMass;
    if(!Number.isFinite(this.time+dt))throw Error('Unrepresentable clock');
    const bulk=this.bulk.slice(),support=this.support.slice();
    if(dm>0){
      // Donor parcel approximation: same specific momentum and total
      // energy as its well-mixed owner. Not species-resolved enthalpy.
      const packet=scale(bulk,dm/bulk[0]);
      packet[0]=dm;
      exchange(bulk,support,packet);
    } else if(dm<0) {
      const packet=scale(support,-dm/support[0]);
      packet[0]=-dm;
      exchange(support,bulk,packet);
    }
    // Binding lowers potential energy on adsorption. Heat gained by the
    // support is debited in reverse on desorption; no external thermostat.
    const heat=this.bindingJPerKg*dm;
    support[4]+=heat;
    requireState(bulk); requireState(support);
    finiteVector(vector(0,0,0,0,-this.bindingJPerKg*boundNext));
    const freeNext=this.freeMass-dm;
    if(freeNext<0||freeNext>bulk[0]||boundNext>=support[0]||boundNext<0||boundNext>this.capacity)
      throw Error('Inadmissible next species state');
    // Commit both owners and metadata only after all checks succeed.
    this.bulk.set(bulk); this.support.set(support);
    this.freeMass=freeNext; this.boundMass=boundNext; this.time+=dt;
    return {massTransferred:dm,heatToSupport:heat,coverage:this.coverage,
      bindingEnergy:this.bindingEnergy,concentration:this.concentration};
  }
}
