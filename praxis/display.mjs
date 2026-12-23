// Rendering is a pure projection of actual solver snapshots.
const iok=(x)=>Number.isFinite(x)&&x>=0&&x<1;
export class DisplayState {
 constructor(){this.revision=0;this.cells=[];this.byKey=new Map();this.values=null;this.snapshot=null;}
 update(s){
  if(s.topology){
   if(s.revision<=this.revision)throw Error('Out-of-order topology');
   this.cells=s.topology.map(([key,l,x,y,z],i)=>({key,l,x,y,z,h:2**-l,i}));this.byKey=new Map(this.cells.map(c=>[c.key,c]));this.revision=s.revision;
  }
  if(this.revision!==s.revision||s.values.length!==this.cells.length*3)throw Error('Mismatched display snapshot');
  this.values=s.values;this.snapshot=s;
 }
 at(x,y,z){
  if(![x,y,z].every(iok))return null;
  let key='r';for(let l=0;l<=5;l++){
   const c=this.byKey.get(key);if(c)return c;
   x*=2;y*=2;z*=2;const a=x>=1?1:0,b=y>=1?1:0,d=z>=1?1:0;key+=a+2*b+4*d;x-=a;y-=b;z-=d;
  }return null;
 }
 field(cell,i){return this.values[cell.i*3+i];}
 slice(z){return this.cells.filter(c=>c.z<=z&&z<c.z+c.h);}
 canCoarsen(c){return !!c&&c.key.length>1&&Array.from({length:8},(_,i)=>c.key.slice(0,-1)+i).every(k=>this.byKey.has(k));}
}
export const PALETTE=[[21,40,57],[36,108,145],[133,219,200],[255,209,134],[249,116,80]];
export const RANGES=[[0,40,'Pa'],[0,2,'kg/m³'],[0,3,'m/s']];
const SHADES=[1,.8,.9],STEPS=255;
// Precomputed sRGB strings: no per-cell array/string interpolation each draw.
export const colors=SHADES.map(shade=>Array.from({length:STEPS+1},(_,i)=>{
 const t=i/STEPS*4,k=Math.min(3,Math.floor(t)),u=t-k;return 'rgb('+PALETTE[k].map((q,j)=>Math.round((q+(PALETTE[k+1][j]-q)*u)*shade)).join(',')+')';
}));
export function cellColor(value,field,shade=0){const [lo,hi]=RANGES[field];return colors[shade][Math.round(Math.max(0,Math.min(1,(value-lo)/(hi-lo)))*STEPS)];}
export function sliceGeometry(display,z,rect){
 return display.slice(z).map(c=>({cell:c,x:rect.x+c.x*rect.s,y:rect.y+(1-c.y-c.h)*rect.s,s:c.h*rect.s}));
}
export function cubeGeometry(display,frame,yaw,pitch,zoom,panX,panY){
 const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch),cam=[sy*cp,sp,cy*cp],s=frame.base*.57*zoom;
 const project=p=>{const x=p[0]-.5,y=p[1]-.5,z=p[2]-.5,u=x*cy-z*sy,d=x*sy+z*cy;return [frame.x+panX+u*s,frame.y+panY-(y*cp-d*sp)*s,y*sp+d*cp];};
 const faces=[];
 for(const c of display.cells){
  const p=[c.x,c.y,c.z];
  for(let a=0;a<3;a++){const side=cam[a]>0?1:-1;if(cam[a]===0||(side>0?p[a]+c.h!==1:p[a]!==0))continue;
   const v=p.slice(),b=(a+1)%3,d=(a+2)%3;v[a]+=side>0?c.h:0;
   const points=[[0,0],[1,0],[1,1],[0,1]].map(([i,j])=>{const q=v.slice();q[b]+=i*c.h;q[d]+=j*c.h;return project(q);});
   faces.push({cell:c,points,shade:[1,0,2][a],z:points.reduce((sum,p)=>sum+p[2],0)/4});
  }
 }
 return faces.sort((a,b)=>a.z-b.z);
}
export class GeometryCache {
 constructor(){this.key=null;this.value=null;this.builds=0;}
 get(key,build){if(key!==this.key){this.value=build();this.key=key;this.builds++;}return this.value;}
 clear(){this.key=null;this.value=null;}
}
