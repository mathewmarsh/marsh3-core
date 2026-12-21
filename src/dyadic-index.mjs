// Sparse dyadic hierarchy. Octant bits are x=1, y=2, z=4.
// Integer chart coordinates are exact at the supported depth (<=16).
export function address(key){
  if(typeof key!=='string'||!/^r[0-7]*$/.test(key)||key.length>17)throw Error('Invalid dyadic key');
  let ix=0,iy=0,iz=0;
  for(let i=1;i<key.length;i++){
    const c=Number(key[i]);ix=ix*2+(c&1);iy=iy*2+((c>>1)&1);iz=iz*2+((c>>2)&1);
  }
  return {l:key.length-1,ix,iy,iz};
}
export function keyAt(l,ix,iy,iz){
  if(!Number.isInteger(l)||l<0||l>16||
     ![ix,iy,iz].every(v=>Number.isInteger(v)&&v>=0&&v<2**l))throw Error('Invalid dyadic coordinates');
  let key='r';
  for(let k=l-1;k>=0;k--)key+=((ix>>k)&1)|(((iy>>k)&1)<<1)|(((iz>>k)&1)<<2);
  return key;
}
export class DyadicIndex{
  constructor(leaves){
    this.leaves=leaves;this.nodes=new Set();
    for(const key of leaves.keys()){
      for(let k=key.slice(0,-1);k.length;k=k.slice(0,-1)){
        if(leaves.has(k))throw Error('Overlapping dyadic leaves');
        this.nodes.add(k);
      }
    }
  }
  // Identify touching neighbors by looking up one same-level address.
  // If that region is refined, visit only its touching subfaces, not its volume.
  neighbors(cell,axis,side){
    if(!Number.isInteger(axis)||axis<0||axis>2||![-1,1].includes(side))throw Error('Invalid face orientation');
    const coords=[cell.ix,cell.iy,cell.iz];
    coords[axis]+=side;
    if(coords[axis]<0||coords[axis]>=2**cell.l)return [];
    const target=keyAt(cell.l,...coords);
    for(let k=target;k.length;k=k.slice(0,-1)){
      const leaf=this.leaves.get(k);if(leaf)return [leaf];
    }
    if(!this.nodes.has(target))throw Error('Gap in dyadic partition');
    const out=[],bit=side>0?0:1;
    const visit=k=>{
      const leaf=this.leaves.get(k);if(leaf){out.push(leaf);return;}
      if(!this.nodes.has(k))throw Error('Gap in dyadic subface');
      for(let i=0;i<8;i++)if(((i>>axis)&1)===bit)visit(k+i);
    };
    visit(target);return out;
  }
}
