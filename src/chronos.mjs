// C0.3: deterministic, first-order dyadic local time stepping of BlockMesh.
// A coarse state remains frozen while its two child-level intervals execute.
// Its provisional outward flux is replaced by actual fine integrated flux.
import {BlockMesh} from './block-mesh.mjs';
import {FluxRegister} from './flux-register.mjs';
import {Ledger,zero,finiteVector,add,kinetic} from './accounting.mjs';

const plans=new WeakMap();
function plan(mesh){
  const faces=mesh.faces();
  if(plans.has(faces))return plans.get(faces);
  const min=mesh.cells.reduce((l,c)=>Math.min(l,c.l),Infinity),max=mesh.maxCellLevel;
  const levels=Array.from({length:max-min+1},(_,i)=>({l:min+i,cells:[],faces:[],groups:[]}));
  const slots=new Int32Array(mesh.count);
  for(const c of mesh.cells){
    const row=levels[c.l-min];slots[c.ordinal]=row.cells.length;row.cells.push(c);
  }
  const groups=new Map(),seen=new Set();
  for(const f of faces){
    const {left:l,right:r,axis:a,area}=f;
    const id=[a,l?.key??'-',r?.key??'+'].join(':');
    if(seen.has(id))throw Error('Duplicate Chronos face');seen.add(id);
    if(!l||!r||l.l===r.l){
      levels[(l||r).l-min].faces.push({f,kind:!l||!r?'wall':'same'});continue;
    }
    if(Math.abs(l.l-r.l)!==1)throw Error('Chronos requires 2:1 face balance');
    const coarse=l.l<r.l?l:r,fine=coarse===l?r:l,sign=coarse===l?1:-1;
    const key=[coarse.key,a,sign].join(':'),row=levels[coarse.l-min];
    let g=groups.get(key);
    if(!g){
      g={key,coarse,area:(mesh.length*2**(-coarse.l))**2,mask:0};
      groups.set(key,g);row.groups.push(g);
    }
    const tangents=[0,1,2].filter(x=>x!==a),coords=['ix','iy','iz'];
    const [u,v]=tangents.map(x=>fine[coords[x]]-2*coarse[coords[x]]);
    const normal=fine[coords[a]]-2*coarse[coords[a]];
    if(![0,1].includes(u)||![0,1].includes(v)||normal!==(sign===1?2:-1)||
       area!==g.area/4||(g.mask&(1<<(u+2*v))))throw Error('Invalid/overlapping Chronos subface');
    g.mask|=1<<(u+2*v);
    const item={f,g,sign,u,v};
    row.faces.push({...item,kind:'coarse'});
    levels[fine.l-min].faces.push({...item,kind:'fine'});
  }
  for(const g of groups.values())if(g.mask!==15)throw Error('Incomplete Chronos subfaces');
  const result={levels,slots,total:2**(max-min)};
  plans.set(faces,result);return result;
}

function positive(q,j){
  const m=q[j],x=q[j+1],y=q[j+2],z=q[j+3],E=q[j+4];
  if(!(m>0&&Number.isFinite(m)&&Number.isFinite(E)&&E>(x*x+y*y+z*z)/(2*m)))
    throw Error('Unphysical Chronos update; reduce step');
}
const checkCfl=x=>{
  if(!Number.isFinite(x)||x>.5*(1+1e-12))throw Error('Local time step violates CFL bound');
};
function schedule(world,dt,ledger,p){
  const {mesh,interfaces}=world,{levels,slots,total}=p;
  const quantum=dt/total,wall=zero(),wallComp=zero(),flux=zero();
  // Reuse compact per-level step storage through all recursive visits in
  // this macro. Lazy primitive caches are stamped per local event.
  const buffers=levels.map(r=>({delta:new Float64Array(r.cells.length*5),
    next:new Float64Array(r.cells.length*5),cfl:new Float64Array(r.cells.length)}));
  const stamp=new Uint32Array(mesh.count),prim=new Float64Array(mesh.count*5);
  let event=0;
  const metrics=c=>{
    const i=c.ordinal,j=i*5;
    if(stamp[i]===event)return j;
    const q=c.q,m=q[0],rho=m*c.iv,p=(mesh.gamma-1)*(q[4]-kinetic(q))*c.iv,
      sound=Math.sqrt(mesh.gamma*p/rho);
    if(!(m>0&&rho>0&&Number.isFinite(rho)&&p>0&&Number.isFinite(p)&&Number.isFinite(sound)))
      throw Error('Positive finite gas state required');
    prim[j]=p;prim[j+1]=sound;
    for(let a=0;a<3;a++){
      const v=q[a+1]/m;if(!Number.isFinite(v))throw Error('Invalid gas velocity');
      prim[j+2+a]=v;
    }
    stamp[i]=event;return j;
  };
  const rows=levels.map(()=>[]);
  for(const pair of interfaces._rows())rows[mesh.get(pair[1].cellKey).l-levels[0].l].push(pair);
  const stats=levels.map(r=>({level:r.l,cells:r.cells.length,clock:0,steps:0,cellUpdates:0,faceEvaluations:0,surfaceUpdates:0}));
  let refluxes=0,maxCfl=0;
  const maxAbsRefluxCorrection=[0,0,0,0,0];
  const wallAdd=(packet,sign)=>{
    for(let k=0;k<5;k++){
      const y=sign*packet[k]-wallComp[k],t=wall[k]+y;
      wallComp[k]=(t-wall[k])-y;wall[k]=t;
    }
  };
  function advance(i,start,span,parent){
    const row=levels[i],s=stats[i],h=quantum*span;
    if(s.clock!==start||!Number.isInteger(start)||!Number.isInteger(span))throw Error('Chronos clock mismatch');
    const {delta,next,cfl}=buffers[i];delta.fill(0);cfl.fill(0);event++;
    const current=new Map(row.groups.map(g=>[g,{reg:new FluxRegister(g.area,h),predicted:0,actual:0}]));
    const apply=(c,packet,sign)=>{
      const j=slots[c.ordinal]*5;
      for(let k=0;k<5;k++)delta[j+k]+=sign*packet[k];
    };
    const addRate=(c,rate)=>{cfl[slots[c.ordinal]]+=rate*c.iv;};
    for(const item of row.faces){
      const {f,kind,g,sign,u,v}=item,{left:l,right:r,area,axis:a}=f;
      const L=l?metrics(l):-1,R=r?metrics(r):-1;
      const vl=l?prim[L+2+a]:0,vr=r?prim[R+2+a]:0;
      const wave=Math.max(l?Math.abs(vl)+prim[L+1]:0,r?Math.abs(vr)+prim[R+1]:0);
      if(l&&r){
        for(let k=0;k<5;k++){
          const ql=l.q[k]*l.iv,qr=r.q[k]*r.iv;
          let fl=ql*vl,fr=qr*vr;
          if(k===a+1){fl+=prim[L];fr+=prim[R];}
          if(k===4){fl+=prim[L]*vl;fr+=prim[R]*vr;}
          flux[k]=.5*(fl+fr-wave*(qr-ql));
        }
      }else{
        const c=l||r,j=l?L:R,sgn=l?1:-1,v=l?vl:vr;
        flux.fill(0);flux[a+1]=c.q[0]*c.iv*v*v+prim[j]+sgn*wave*c.q[a+1]*c.iv;
      }
      const rate=wave*area*h;
      s.faceEvaluations++;
      if(kind==='coarse'||kind==='fine'){
        const entry=(kind==='coarse'?current:parent?.registers)?.get(g);
        if(!entry)throw Error('Missing parent flux register');
        const t=kind==='coarse'?0:(start-parent.start)/span;
        if(kind==='fine'&&(parent.span!==2*span||!(t===0||t===1)))throw Error('Incorrect parent interval');
        const oriented=sign===1?flux:flux.map(x=>-x);
        const packet=entry.reg.add(kind,oriented,{u0:u,u1:u+1,v0:v,v1:v+1,t0:t,t1:kind==='coarse'?2:t+1});
        if(kind==='coarse'){apply(g.coarse,packet,-1);addRate(g.coarse,rate);entry.predicted+=rate;}
        else{
          const fine=l===g.coarse?r:l;
          apply(fine,packet,1);addRate(fine,rate);entry.actual+=rate;
        }
      }else{
        const weight=area*h;for(let k=0;k<5;k++)flux[k]*=weight;
        const packet=flux;
        if(l){apply(l,packet,-1);addRate(l,rate);}
        if(r){apply(r,packet,1);addRate(r,rate);}
        if(kind==='wall')wallAdd(packet,l?-1:1);
      }
    }
    for(const v of cfl){checkCfl(v);maxCfl=Math.max(maxCfl,v);}
    for(let j=0;j<row.cells.length;j++){
      for(let k=0;k<5;k++)next[5*j+k]=row.cells[j].q[k]+delta[5*j+k];
      positive(next,5*j);
    }
    // Do not expose provisional parent states to the fine solver. They are
    // frozen start-of-step boundary data (first-order temporal interpolation).
    if(i+1<levels.length){
      advance(i+1,start,span/2,{registers:current,start,span});
      advance(i+1,start+span/2,span/2,{registers:current,start,span});
    }
    for(const [g,entry] of current){
      const correction=entry.reg.consume(),j=slots[g.coarse.ordinal];
      for(let k=0;k<5;k++){next[5*j+k]+=correction[k];maxAbsRefluxCorrection[k]=Math.max(maxAbsRefluxCorrection[k],Math.abs(correction[k]));}
      cfl[j]+=(entry.actual-entry.predicted)*g.coarse.iv;refluxes++;
    }
    // Sum all corrections for each coarse cell before checking admissibility.
    for(let j=0;j<row.cells.length;j++){
      checkCfl(cfl[j]);maxCfl=Math.max(maxCfl,cfl[j]);positive(next,5*j);
    }
    for(let j=0;j<row.cells.length;j++)for(let k=0;k<5;k++)row.cells[j].q[k]=next[5*j+k];
    if(rows[i].length)interfaces._advancePatches(h,ledger,rows[i]);
    s.surfaceUpdates+=rows[i].length;s.clock=start+span;s.steps++;s.cellUpdates+=row.cells.length;
  }
  advance(0,0,total,null);
  for(const s of stats)if(s.clock!==total)throw Error('Incomplete Chronos synchronization');
  finiteVector(add(ledger.external.get('stationary wall reaction')||zero(),wall));
  ledger.recordExternal('stationary wall reaction',wall);
  return {quantum,synchronizationTicks:total,levels:stats,refluxes,maxCfl,maxAbsRefluxCorrection:Object.freeze(maxAbsRefluxCorrection),
    cellUpdates:stats.reduce((n,s)=>n+s.cellUpdates,0),
    faceEvaluations:stats.reduce((n,s)=>n+s.faceEvaluations,0),
    surfaceUpdates:stats.reduce((n,s)=>n+s.surfaceUpdates,0)};
}

// Entire macro interval is a transaction, including local surface reactions,
// independent gravity, external ledger and published clock/counter diagnostics.
export function stepSubcycled(world,dt){
  const {mesh,bodies,interfaces,ledger}=world;
  if(!(mesh instanceof BlockMesh))throw Error('Chronos requires BlockMesh');
  const start=mesh.time,end=start+dt;
  if(start!==bodies.time||(interfaces.active&&start!==interfaces.time))throw Error('Unsynchronized Chronos owners');
  if(!Number.isFinite(dt)||dt<=0||!Number.isFinite(end)||end<=start)throw Error('Invalid macro interval');
  const p=plan(mesh),quantum=dt/p.total;
  if(!(quantum>0&&start+quantum>start&&end-quantum<end))throw Error('Unrepresentable local clock interval');
  if(interfaces.active&&interfaces._meshFaces!==mesh.faces())throw Error('Use controlled world adaptation before Chronos');
  // Fail cheaply on an initially invalid macro proposal; later CFL checks
  // are necessary because the fine states evolve over the interval.
  if(dt>mesh.stableMacroDt(.5)*(1+1e-12))throw Error('Macro time step violates CFL bound');
  const blockBackup=[...mesh.blocks.values()].map(b=>[b,b.state.slice()]);
  const bodyBackup=bodies.bodies.map(b=>({q:b.q.slice(),position:b.position.slice()}));
  const surfaceBackup=interfaces.active?interfaces.snapshot():null;
  const staged=new Ledger(ledger.initial);
  staged.external=new Map([...ledger.external].map(([k,q])=>[k,q.slice()]));
  staged.entries=ledger.entries;
  try{
    // Gravity remains a distinct, globally stepped owner; no cross-domain
    // gravity or force/work subcycling is claimed by this research backend.
    const report=schedule(world,dt,staged,p);
    bodies.step(dt);
    if(bodies.time!==end)throw Error('Gravity failed to synchronize');
    for(const q of staged.external.values())finiteVector(q);
    const result=Object.freeze({...report,start,end,levels:Object.freeze(report.levels.map(s=>Object.freeze(s)))});
    mesh.time=end;mesh.ticks++;
    interfaces.time=end;
    ledger.external=staged.external;ledger.entries=staged.entries;
    world.lastChronos=result;
    return result;
  }catch(e){
    for(const [b,q] of blockBackup)b.state.set(q);
    bodies.bodies.forEach((b,i)=>{b.q.set(bodyBackup[i].q);b.position.set(bodyBackup[i].position);});
    bodies.time=start;
    if(surfaceBackup)interfaces.restore(surfaceBackup);
    throw e;
  }
}
