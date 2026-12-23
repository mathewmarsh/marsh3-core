// C0.3: deterministic, first-order dyadic local time stepping of BlockMesh.
// A coarse state remains frozen while its two child-level intervals execute.
// Its provisional outward flux is replaced by actual fine integrated flux.
import {BlockMesh} from './block-mesh.mjs';
import {PackedFluxRegisters} from './flux-register.mjs';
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
      g={key,coarse,area:(mesh.length*2**(-coarse.l))**2,mask:0,index:row.groups.length};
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
  // Compile once per topology into structure-of-arrays dispatch tables.
  // Preserve original face and group traversal order to preserve arithmetic.
  for(const row of levels){
    const n=row.faces.length,needed=new Set();
    const f={left:new Int32Array(n),right:new Int32Array(n),axis:new Uint8Array(n),
      area:new Float64Array(n),kind:new Uint8Array(n),group:new Int32Array(n),
      quadrant:new Uint8Array(n),sign:new Int8Array(n),lSlot:new Int32Array(n),rSlot:new Int32Array(n)};
    for(let j=0;j<n;j++){
      const {f:face,kind,g,sign,u,v}=row.faces[j],l=face.left?.ordinal??-1,r=face.right?.ordinal??-1;
      f.left[j]=l;f.right[j]=r;f.axis[j]=face.axis;f.area[j]=face.area;
      f.kind[j]=kind==='same'?0:kind==='wall'?1:kind==='coarse'?2:3;
      f.group[j]=g?.index??-1;f.quadrant[j]=g?u+2*v:0;f.sign[j]=sign??0;
      f.lSlot[j]=l>=0?slots[l]:-1;f.rSlot[j]=r>=0?slots[r]:-1;
      if(l>=0)needed.add(l);if(r>=0)needed.add(r);
    }
    row.faces=f;row.needed=Int32Array.from(needed);
    row.cells=Int32Array.from(row.cells,c=>c.ordinal);
    row.groupCells=Int32Array.from(row.groups,g=>g.coarse.ordinal);
    row.registers=new PackedFluxRegisters(row.groups.map(g=>g.area));
    delete row.groups;
    const size=row.cells.length;
    row.delta=new Float64Array(size*5);row.next=new Float64Array(size*5);row.cfl=new Float64Array(size);
  }
  const result={levels,slots,total:2**(max-min),iv:Float64Array.from(mesh.cells,c=>c.iv),
    prim:new Float64Array(mesh.count*5),valid:new Uint8Array(mesh.count),busy:false};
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
  const {mesh,interfaces}=world,{levels,slots,total,iv,prim,valid}=p;
  const quantum=dt/total,wall=zero(),wallComp=zero(),flux=zero(),gamma=mesh.gamma;
  // Primitive values remain valid for frozen neighbors until their owners
  // commit. Clear at macro entry because caller edits may occur at a barrier.
  valid.fill(0);
  const q=mesh.cells.map(c=>c.q);
  const rows=levels.map(()=>[]);
  for(const pair of interfaces._rows())rows[mesh.get(pair[1].cellKey).l-levels[0].l].push(pair);
  const stats=levels.map(r=>({level:r.l,cells:r.cells.length,clock:0,steps:0,cellUpdates:0,faceEvaluations:0,surfaceUpdates:0}));
  let refluxes=0,maxCfl=0;
  const maxAbsRefluxCorrection=[0,0,0,0,0];
  function advance(i,start,span,parentStart,parentSpan){
    const row=levels[i],s=stats[i],h=quantum*span;
    if(s.clock!==start||!Number.isInteger(start)||!Number.isInteger(span))throw Error('Chronos clock mismatch');
    const half=i?(start-parentStart)/span:0;
    if(i&&(parentSpan!==2*span||!(half===0||half===1)))throw Error('Incorrect parent interval');
    const {delta,next,cfl,faces:f,cells,registers,groupCells,needed}=row;
    delta.fill(0);cfl.fill(0);registers.begin(h);
    const parent=i?levels[i-1].registers:null;
    // One precomputed dependency list per level replaces per-face metric
    // function calls and avoids reevaluating frozen coarse boundary data.
    for(let j=0;j<needed.length;j++){
      const n=needed[j];if(valid[n])continue;
      const v=q[n],m=v[0],rho=m*iv[n],pressure=(gamma-1)*(v[4]-kinetic(v))*iv[n],
        sound=Math.sqrt(gamma*pressure/rho),b=n*5;
      if(!(m>0&&rho>0&&Number.isFinite(rho)&&pressure>0&&Number.isFinite(pressure)&&Number.isFinite(sound)))
        throw Error('Positive finite gas state required');
      prim[b]=pressure;prim[b+1]=sound;
      for(let a=0;a<3;a++){
        const speed=v[a+1]/m;if(!Number.isFinite(speed))throw Error('Invalid gas velocity');
        prim[b+2+a]=speed;
      }
      valid[n]=1;
    }
    for(let j=0;j<f.axis.length;j++){
      const l=f.left[j],r=f.right[j],a=f.axis[j],area=f.area[j],kind=f.kind[j],
        L=l*5,R=r*5,ls=f.lSlot[j],rs=f.rSlot[j];
      const vl=l>=0?prim[L+2+a]:0,vr=r>=0?prim[R+2+a]:0;
      const wave=Math.max(l>=0?Math.abs(vl)+prim[L+1]:0,r>=0?Math.abs(vr)+prim[R+1]:0);
      const rate=wave*area*h;
      if(kind===0){
        // Homogeneous faces dominate: fuse density, packet and paired
        // accumulation without writing/reading a separate scratch vector.
        const ql=q[l],qr=q[r],il=iv[l],ir=iv[r],pl=prim[L],pr=prim[R],weight=area*h,lb=ls*5,rb=rs*5;
        for(let k=0;k<5;k++){
          const dl=ql[k]*il,dr=qr[k]*ir;
          let fl=dl*vl,fr=dr*vr;
          if(k===a+1){fl+=pl;fr+=pr;}
          if(k===4){fl+=pl*vl;fr+=pr*vr;}
          const packet=.5*(fl+fr-wave*(dr-dl))*weight;
          delta[lb+k]-=packet;delta[rb+k]+=packet;
        }
        cfl[ls]+=rate*il;cfl[rs]+=rate*ir;
        continue;
      }
      if(kind>=2){
        const ql=q[l],qr=q[r],il=iv[l],ir=iv[r],pl=prim[L],pr=prim[R];
        for(let k=0;k<5;k++){
          const dl=ql[k]*il,dr=qr[k]*ir;
          let fl=dl*vl,fr=dr*vr;
          if(k===a+1){fl+=pl;fr+=pr;}
          if(k===4){fl+=pl*vl;fr+=pr*vr;}
          flux[k]=.5*(fl+fr-wave*(dr-dl));
        }
      }else{
        const c=l>=0?l:r,b=c*5,sgn=l>=0?1:-1,v=l>=0?vl:vr;
        flux.fill(0);flux[a+1]=q[c][0]*iv[c]*v*v+prim[b]+sgn*wave*q[c][a+1]*iv[c];
      }
      if(kind>=2){
        const group=f.group[j],sign=f.sign[j],coarse=kind===2,
          reg=coarse?registers:parent;
        if(!reg)throw Error('Missing parent flux register');
        const packet=reg.addQuadrant(group,coarse?0:1,f.quadrant[j],coarse?0:half,sign,flux,rate);
        const leftActive=coarse?sign===1:sign===-1;
        const c=leftActive?l:r,slot=leftActive?ls:rs,b=slot*5;
        const direction=coarse?-1:1;
        for(let k=0;k<5;k++)delta[b+k]+=direction*packet[k];
        cfl[slot]+=rate*iv[c];
      }else{
        const weight=area*h;for(let k=0;k<5;k++)flux[k]*=weight;
        if(l>=0){for(let k=0;k<5;k++)delta[ls*5+k]-=flux[k];cfl[ls]+=rate*iv[l];}
        if(r>=0){for(let k=0;k<5;k++)delta[rs*5+k]+=flux[k];cfl[rs]+=rate*iv[r];}
        if(kind===1){
          const sign=l>=0?-1:1;
          for(let k=0;k<5;k++){
            const y=sign*flux[k]-wallComp[k],t=wall[k]+y;
            wallComp[k]=(t-wall[k])-y;wall[k]=t;
          }
        }
      }
    }
    s.faceEvaluations+=f.axis.length;
    for(let j=0;j<cells.length;j++){
      checkCfl(cfl[j]);maxCfl=Math.max(maxCfl,cfl[j]);
      const v=q[cells[j]],b=j*5;
      for(let k=0;k<5;k++)next[b+k]=v[k]+delta[b+k];
      positive(next,b);
    }
    // Parent provisional states stay hidden until both fine intervals finish.
    if(i+1<levels.length){
      advance(i+1,start,span/2,start,span);
      advance(i+1,start+span/2,span/2,start,span);
    }
    for(let g=0;g<groupCells.length;g++){
      const correction=registers.consume(g),c=groupCells[g],j=slots[c],b=5*j;
      for(let k=0;k<5;k++){next[b+k]+=correction[k];maxAbsRefluxCorrection[k]=Math.max(maxAbsRefluxCorrection[k],Math.abs(correction[k]));}
      cfl[j]+=(registers.actual[g]-registers.predicted[g])*iv[c];refluxes++;
    }
    // Sum all corrections for each coarse cell before checking admissibility.
    for(let j=0;j<cells.length;j++){
      checkCfl(cfl[j]);maxCfl=Math.max(maxCfl,cfl[j]);positive(next,5*j);
    }
    for(let j=0;j<cells.length;j++){
      const c=cells[j],v=q[c];for(let k=0;k<5;k++)v[k]=next[5*j+k];
      valid[c]=0;
    }
    if(rows[i].length)interfaces._advancePatches(h,ledger,rows[i]);
    s.surfaceUpdates+=rows[i].length;s.clock=start+span;s.steps++;s.cellUpdates+=cells.length;
  }
  advance(0,0,total,0,0);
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
  if(p.busy)throw Error('Reentrant Chronos macro');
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
  p.busy=true;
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
  }finally{p.busy=false;}
}
