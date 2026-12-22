import {OctreeMesh,gasState} from './octree.mjs';
import {DyadicIndex,address,keyAt} from './dyadic-index.mjs';
import {Ledger,vector,sum,requireState,finiteVector,add,kinetic} from './accounting.mjs';

const MAX_DEPTH=16;
const makeBlock=(key,B)=>{
  const coords=address(key);
  return {key,...coords,state:new Float64Array(B**3*5)};
};
const offset=(B,x,y,z)=>5*(x+B*(y+B*z));
const blockSizeOK=n=>[1,2,4,8,16].includes(n);
function physicalCell(block,B,bits,x,y,z,length){
  const l=block.l+bits,ix=block.ix*B+x,iy=block.iy*B+y,iz=block.iz*B+z,h=2**(-l);
  const key=block.key+keyAt(bits,x,y,z).slice(1);
  return {key,l,ix,iy,iz,x:ix*h,y:iy*h,z:iz*h,blockKey:block.key,iv:1/(length*h)**3,
    q:block.state.subarray(offset(B,x,y,z),offset(B,x,y,z)+5)};
}
function transferSplit(parent,children,B){
  // Piecewise constant conservative prolongation. Each parent cell becomes
  // exactly eight subcells; root/block geometry does not own extra mass.
  for(let c=0;c<8;c++){
    const child=children[c],ox=(c&1)*B,oy=((c>>1)&1)*B,oz=((c>>2)&1)*B;
    for(let z=0;z<B;z++)for(let y=0;y<B;y++)for(let x=0;x<B;x++){
      const a=offset(B,(ox+x)>>1,(oy+y)>>1,(oz+z)>>1),b=offset(B,x,y,z);
      for(let k=0;k<5;k++)child.state[b+k]=parent.state[a+k]/8;
    }
  }
}
function transferMerge(children,parent,B){
  // Compensated extensive restriction, including mixed momentum/internal E.
  for(let z=0;z<B;z++)for(let y=0;y<B;y++)for(let x=0;x<B;x++){
    const row=[];
    for(let d=0;d<8;d++){
      const xx=2*x+(d&1),yy=2*y+((d>>1)&1),zz=2*z+((d>>2)&1);
      const ch=(xx>=B?1:0)|(yy>=B?2:0)|(zz>=B?4:0),b=offset(B,xx%B,yy%B,zz%B);
      row.push(children[ch].state.subarray(b,b+5));
    }
    parent.state.set(requireState(sum(row)),offset(B,x,y,z));
  }
}

// Sparse resident block-octree with packed float64 conserved cell states.
// Extends the readable reference mesh's interface; blocks are refinement
// units, cells are finite-volume owners. No uniform finest-grid allocation.
export class BlockMesh extends OctreeMesh{
  constructor({length=1,gamma=1.4,blockSize=4,maxLevel=8,maxBlocks=4096,maxCells=262144,initial}={}){
    if(!blockSizeOK(blockSize)||!Number.isInteger(maxLevel)||maxLevel<0||
       maxLevel+Math.log2(blockSize)>MAX_DEPTH||!Number.isInteger(maxBlocks)||maxBlocks<1||
       !Number.isSafeInteger(maxCells)||maxCells<blockSize**3)
      throw Error('Invalid block mesh settings');
    super({length,gamma,maxLevel,initial});
    this.blockSize=blockSize;this.bits=Math.log2(blockSize);this.maxBlocks=maxBlocks;this.maxCells=maxCells;
    const root=makeBlock('r',blockSize),q=this.leaves.get('r').q;
    for(let i=0;i<root.state.length;i+=5)for(let k=0;k<5;k++)root.state[i+k]=q[k]/blockSize**3;
    this._install(new Map([['r',root]]));
  }
  get blockCount(){return this.blocks.size;}
  get stateBytes(){return this.blockCount*this.blockSize**3*5*8;}
  get blockKeys(){return [...this.blocks.keys()];}
  get maxCellLevel(){let level=0;for(const b of this.blocks.values())level=Math.max(level,b.l+this.bits);return level;}
  get uniformFinestCells(){return 8n**BigInt(this.maxCellLevel);}
  get residentRatio(){return this.count/Number(this.uniformFinestCells);}
  blockAt(key){const b=this.blocks.get(key);if(!b)throw Error('Unknown resident block '+key);return b;}
  _buildCells(blocks){
    const B=this.blockSize,cells=[],leaves=new Map();
    for(const b of [...blocks.values()].sort((a,b)=>a.key.localeCompare(b.key))){
      for(let z=0;z<B;z++)for(let y=0;y<B;y++)for(let x=0;x<B;x++){
        const c=physicalCell(b,B,this.bits,x,y,z,this.length);c.ordinal=cells.length;
        cells.push(c);leaves.set(c.key,c);
      }
    }
    return {cells,leaves,index:new DyadicIndex(leaves)};
  }
  _install(blocks){
    const next=this._buildCells(blocks);
    this.blocks=blocks;this.cells=next.cells;this.leaves=next.leaves;this.cellIndex=next.index;
    this.blockIndex=new DyadicIndex(blocks);this._faces=null;this._faceTable=null;this._scratch=null;
  }
  // Mesh adaptation must be transactional with interface remapping.
  topologyCheckpoint(){
    return {blocks:this.blocks,cells:this.cells,leaves:this.leaves,cellIndex:this.cellIndex,
      blockIndex:this.blockIndex,faces:this._faces,table:this._faceTable,scratch:this._scratch};
  }
  restoreTopology(t){
    this.blocks=t.blocks;this.cells=t.cells;this.leaves=t.leaves;this.cellIndex=t.cellIndex;
    this.blockIndex=t.blockIndex;this._faces=t.faces;this._faceTable=t.table;this._scratch=t.scratch;
  }
  balanceError(){
    let worst=0;
    for(const b of this.blocks.values())for(let axis=0;axis<3;axis++)for(const side of [-1,1])
      for(const n of this.blockIndex.neighbors(b,axis,side))worst=Math.max(worst,Math.abs(n.l-b.l));
    return Math.max(0,worst-1);
  }
  refine(key){
    this.blockAt(key);
    const staged=new Map(this.blocks),requested=[];
    const grow=k=>{
      const p=staged.get(k);if(!p)return;
      if(p.l>=this.maxLevel)throw Error('Maximum block refinement reached');
      // Balance before splitting. A coarser neighbor must be refined first;
      // recursion strictly moves to a lower level and terminates.
      const required=new Set(),index=new DyadicIndex(staged);
      for(let axis=0;axis<3;axis++)for(const side of [-1,1])
        for(const n of index.neighbors(p,axis,side))if(n.l<p.l)required.add(n.key);
      for(const n of [...required].sort())grow(n);
      if(staged.size+7>this.maxBlocks||(staged.size+7)*this.blockSize**3>this.maxCells)
        throw Error('Resident block/cell budget exceeded');
      const children=Array.from({length:8},(_,i)=>makeBlock(k+i,this.blockSize));
      transferSplit(p,children,this.blockSize);
      staged.delete(k);for(const child of children)staged.set(child.key,child);
      if(k===key)requested.push(...children.map(c=>c.key));
    };
    grow(key);this._install(staged);return requested;
  }
  coarsen(key){
    address(key);
    const children=Array.from({length:8},(_,i)=>this.blockAt(key+i));
    const parent=makeBlock(key,this.blockSize),staged=new Map(this.blocks);
    transferMerge(children,parent,this.blockSize);
    for(const c of children)staged.delete(c.key);
    staged.set(key,parent);
    const index=new DyadicIndex(staged);
    for(let a=0;a<3;a++)for(const s of [-1,1])for(const n of index.neighbors(parent,a,s))
      if(Math.abs(n.l-parent.l)>1)throw Error('Coarsening would violate 2:1 balance');
    this._install(staged);return parent;
  }
  // One oriented face patch per touching pair. Typed face table is the hot
  // solver path; reference face objects are compatibility views for interfaces.
  faces(){
    if(this._faces)return this._faces;
    const out=[],areas=[],left=[],right=[],axes=[];
    const addFace=(axis,l,r,area)=>{
      out.push({axis,left:l,right:r,area});axes.push(axis);
      left.push(l?l.ordinal:-1);right.push(r?r.ordinal:-1);areas.push(area);
    };
    for(const c of this.cells){
      const area=(this.length*2**(-c.l))**2,n=2**c.l;
      const coords=[c.ix,c.iy,c.iz];
      for(let a=0;a<3;a++){
        if(coords[a]===0)addFace(a,null,c,area);
        if(coords[a]===n-1)addFace(a,c,null,area);
        else for(const r of this.cellIndex.neighbors(c,a,1))
          addFace(a,c,r,(this.length*2**(-Math.max(c.l,r.l)))**2);
      }
    }
    this._faces=out;this._faceTable={left:Int32Array.from(left),right:Int32Array.from(right),
      axis:Uint8Array.from(axes),area:Float64Array.from(areas)};
    return out;
  }
  // Explicit adjacency query for future block halos; returns only touching
  // face neighbors, with physical area and level difference.
  neighbors(cellKey,axis,side){
    const c=this.get(cellKey);
    return this.cellIndex.neighbors(c,axis,side).map(n=>({key:n.key,levelDelta:n.l-c.l,
      area:(this.length*2**(-Math.max(c.l,n.l)))**2}));
  }
  get faceTable(){this.faces();return this._faceTable;}
  _workspace(){
    this.faces();if(this._scratch)return this._scratch;
    const n=this.count;
    return this._scratch={iv:new Float64Array(n),pressure:new Float64Array(n),
      sound:new Float64Array(n),velocity:new Float64Array(n*3),
      rate:new Float64Array(n),delta:new Float64Array(n*5),next:new Float64Array(n*5)};
  }
  _metrics(){
    const s=this._workspace(),n=this.count;s.rate.fill(0);
    for(let i=0;i<n;i++){
      const c=this.cells[i],q=c.q,m=q[0],iv=c.iv;
      const p=(this.gamma-1)*(q[4]-kinetic(q))*iv;
      if(!(m>0&&p>0&&Number.isFinite(m*iv)&&Number.isFinite(p)))throw Error('Positive finite gas state required');
      s.iv[i]=iv;s.pressure[i]=p;s.sound[i]=Math.sqrt(this.gamma*p/(m*iv));
      for(let a=0;a<3;a++)s.velocity[i*3+a]=q[a+1]/m;
    }
    const f=this.faceTable;
    for(let i=0;i<f.axis.length;i++){
      const l=f.left[i],r=f.right[i],a=f.axis[i];
      const lambda=Math.max(l>=0?Math.abs(s.velocity[3*l+a])+s.sound[l]:0,
        r>=0?Math.abs(s.velocity[3*r+a])+s.sound[r]:0);
      const rate=lambda*f.area[i];if(l>=0)s.rate[l]+=rate;if(r>=0)s.rate[r]+=rate;
    }
    let baseDt=Infinity;
    for(let i=0;i<n;i++)baseDt=Math.min(baseDt,1/(s.iv[i]*s.rate[i]));
    if(!(baseDt>0&&Number.isFinite(baseDt)))throw Error('Invalid CFL state');
    return {s,baseDt};
  }
  stableDt(cfl=.35){
    if(!(cfl>0&&cfl<1))throw Error('Invalid CFL');
    return cfl*this._metrics().baseDt;
  }
  // Initial macro proposal: each physical level gets 2^(l-min) steps.
  // Chronos rechecks the actual local and refluxed CFL during execution.
  stableMacroDt(cfl=.35){
    if(!(cfl>0&&cfl<=.5))throw Error('Invalid macro CFL');
    const {s}=this._metrics();
    const min=this.cells.reduce((l,c)=>Math.min(l,c.l),Infinity);
    let dt=Infinity;
    for(const c of this.cells)dt=Math.min(dt,cfl*2**(c.l-min)/(c.iv*s.rate[c.ordinal]));
    if(!(dt>0&&Number.isFinite(dt)))throw Error('Invalid macro CFL state');
    return dt;
  }
  step(dt,ledger){
    if(!(ledger instanceof Ledger))throw Error('A ledger is required to record wall reaction');
    const {s,baseDt}=this._metrics();
    if(!Number.isFinite(dt)||dt<=0||!Number.isFinite(this.time+dt)||this.time+dt<=this.time||dt>.5*baseDt*(1+1e-12))
      throw Error('Time step violates CFL bound');
    const f=this.faceTable,external=vector(),correction=vector(),delta=s.delta;
    delta.fill(0);
    for(let i=0;i<f.axis.length;i++){
      const l=f.left[i],r=f.right[i],a=f.axis[i],factor=f.area[i]*dt;
      if(l>=0&&r>=0){
        const L=this.cells[l].q,R=this.cells[r].q,vl=s.velocity[3*l+a],vr=s.velocity[3*r+a],
          il=s.iv[l],ir=s.iv[r],pl=s.pressure[l],pr=s.pressure[r],
          wave=Math.max(Math.abs(vl)+s.sound[l],Math.abs(vr)+s.sound[r]);
        for(let k=0;k<5;k++){
          const ql=L[k]*il,qr=R[k]*ir;
          let fl=ql*vl,fr=qr*vr;
          if(k===a+1){fl+=pl;fr+=pr;}
          if(k===4){fl+=pl*vl;fr+=pr*vr;}
          const packet=.5*(fl+fr-wave*(qr-ql))*factor;
          delta[5*l+k]-=packet;delta[5*r+k]+=packet;
        }
      }else{
        // Same mirrored ghost/Rusanov boundary as the reference solver,
        // simplified algebraically: only normal momentum crosses.
        const c=l>=0?l:r,sign=l>=0?1:-1,q=this.cells[c].q,v=s.velocity[c*3+a];
        const density=q[0]*s.iv[c],p=s.pressure[c],wave=Math.abs(v)+s.sound[c];
        const flux=density*v*v+p+sign*wave*q[a+1]*s.iv[c];
        const packet=-sign*flux*factor;
        delta[5*c+a+1]+=packet;
        // Kahan accumulate the named wall impulse.
        const k=a+1,y=packet-correction[k],t=external[k]+y;
        correction[k]=(t-external[k])-y;external[k]=t;
      }
    }
    // Stage every cell update, validate mass and internal energy, then commit.
    // Avoid a per-cell array allocation inside the hot loop.
    for(let i=0;i<this.count;i++){
      const q=this.cells[i].q,b=i*5;
      for(let k=0;k<5;k++)s.next[b+k]=q[k]+delta[b+k];
      const m=s.next[b],px=s.next[b+1],py=s.next[b+2],pz=s.next[b+3],E=s.next[b+4];
      if(!Number.isFinite(m)||!Number.isFinite(px)||!Number.isFinite(py)||!Number.isFinite(pz)||!Number.isFinite(E)||
         !(m>0&&E>(px*px+py*py+pz*pz)/(2*m)))
        throw Error('Unphysical Euler update; reduce step');
    }
    finiteVector(add(ledger.external.get('stationary wall reaction')||vector(),external));
    for(let i=0;i<this.count;i++)for(let k=0;k<5;k++)this.cells[i].q[k]=s.next[5*i+k];
    ledger.recordExternal('stationary wall reaction',external);this.time+=dt;this.ticks++;
  }
}
