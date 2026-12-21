// Bounded implicit Langmuir update for a closed, well-mixed local reservoir.
// All masses in kg, volume m³, ka m³/(kg·s), kd 1/s, dt seconds.
export function boundLangmuir({bound,free,capacity,volume,ka,kd,dt}){
  if(![bound,free,capacity,volume,ka,kd,dt].every(Number.isFinite)||
     bound<0||free<0||bound>capacity*(1+8*Number.EPSILON)||
     capacity<=0||volume<=0||ka<0||kd<0||dt<=0)throw Error('Invalid kinetic inputs');
  const total=bound+free;
  if(!Number.isFinite(total))throw Error('Unrepresentable species total');
  const rate=m=>ka*((total-m)/volume)*(capacity-m)-kd*m;
  const residual=m=>(m-bound)/dt-rate(m);
  let lo=0,hi=Math.min(total,capacity);
  if(hi===0||rate(bound)===0)return bound;
  const a=residual(lo),b=residual(hi);
  if(!Number.isFinite(a)||!Number.isFinite(b)||a>0||b<0)
    throw Error('Kinetic solve outside numeric range');
  if(a===0)return lo;
  if(b===0)return hi;
  for(let i=0;i<80;i++){
    const mid=lo+(hi-lo)/2;
    if(mid===lo||mid===hi)break;
    const f=residual(mid);
    if(!Number.isFinite(f))throw Error('Nonfinite kinetic residual');
    if(f>0)hi=mid;else lo=mid;
  }
  return lo+(hi-lo)/2;
}
