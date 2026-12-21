// Hierarchical, non-rotating chart address. Origin is relative to the parent,
// never a flattened global position. Each point carries its own frame ID.
// This is a static spatial index, not a geodetic or accelerating-frame solver.
const xyz = p => {
  if(!p || p.length!==3 || Array.from(p).some(v=>!Number.isFinite(v)))throw Error('Invalid coordinates');
  return Array.from(p);
};
const plus=(a,b)=>a.map((v,i)=>v+b[i]);
const minus=(a,b)=>a.map((v,i)=>v-b[i]);
export class FrameTree {
  constructor(root='universe'){
    this.root=root;this.frames=new Map([[root,{parent:null,origin:[0,0,0]}]]);
  }
  add(id,parent,origin){
    if(this.frames.has(id)||!this.frames.has(parent))throw Error('Invalid or duplicate frame');
    this.frames.set(id,{parent,origin:xyz(origin)});
    return id;
  }
  point(frame,local){
    if(!this.frames.has(frame))throw Error('Unknown frame');
    return {frame,local:xyz(local)};
  }
  ancestorPath(frame){
    if(!this.frames.has(frame))throw Error('Unknown frame');
    const out=[];for(let f=frame;f!==null;f=this.frames.get(f).parent)out.push(f);
    return out;
  }
  // Use the lowest common ancestor: no orbit-scale addition/subtraction for
  // two points sharing a local frame. Results at far-separated frames
  // necessarily have finite floating precision.
  relative(a,b){
    const ap=this.ancestorPath(a.frame),bp=this.ancestorPath(b.frame);
    const set=new Set(bp),lca=ap.find(f=>set.has(f));
    let x=xyz(a.local),y=xyz(b.local);
    for(const f of ap){if(f===lca)break;x=plus(x,this.frames.get(f).origin);}
    for(const f of bp){if(f===lca)break;y=plus(y,this.frames.get(f).origin);}
    return minus(x,y); // a relative to b
  }
}
