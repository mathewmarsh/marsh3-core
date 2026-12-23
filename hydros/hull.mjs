// Arbitrary voxel assemblies. Dimensions and mass are derived from geometry.
// Sealed connected air cavities exclude water, but add no mass (air mass ignored).
import {G,RHO} from './river.mjs';
export const VOXEL=.6,MAX_VOXELS=180,DENSITIES={wood:520,stone:2400},MAX_BODIES=24;
const A=VOXEL,V=A**3;
export const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],mul=(a,s)=>[a[0]*s,a[1]*s,a[2]*s],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>Math.hypot(...a);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function matrix(q){
 const [w,x,y,z]=q,xx=x*x,yy=y*y,zz=z*z;
 return [1-2*(yy+zz),2*(x*y-w*z),2*(x*z+w*y),2*(x*y+w*z),1-2*(xx+zz),2*(y*z-w*x),2*(x*z-w*y),2*(y*z+w*x),1-2*(xx+yy)];
}
export const rot=(r,v)=>[r[0]*v[0]+r[1]*v[1]+r[2]*v[2],r[3]*v[0]+r[4]*v[1]+r[5]*v[2],r[6]*v[0]+r[7]*v[1]+r[8]*v[2]];
const unrot=(r,v)=>[r[0]*v[0]+r[3]*v[1]+r[6]*v[2],r[1]*v[0]+r[4]*v[1]+r[7]*v[2],r[2]*v[0]+r[5]*v[1]+r[8]*v[2]];
function inv3(m){const [a,b,c,d,e,f,g,h,i]=m,det=a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g);if(!(det>0))throw Error('Invalid inertia');return [e*i-f*h,c*h-b*i,b*f-c*e,f*g-d*i,a*i-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d].map(x=>x/det);}
const dirs=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]],key=(x,y,z)=>x+','+y+','+z;
export function hullDefinition(input){
 if(!Array.isArray(input)||input.length<1||input.length>MAX_VOXELS)throw Error('Hull requires 1–180 solid voxels');
 const seen=new Map(),cells=[];let mass=0,cm=[0,0,0],min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(const c of input){
  if(!Array.isArray(c)||c.length!==4||c.slice(0,3).some(v=>!Number.isInteger(v)||v<0||v>11)||!Object.hasOwn(DENSITIES,c[3]))throw Error('Invalid material or voxel coordinate');
  const [x,y,z,mat]=c,k=key(x,y,z);if(seen.has(k))throw Error('Duplicate solid voxel');seen.set(k,c);cells.push(c.slice());
  const m=DENSITIES[mat]*V;mass+=m;for(let i=0;i<3;i++){cm[i]+=m*c[i]*A;min[i]=Math.min(min[i],c[i]);max[i]=Math.max(max[i],c[i]);}
 }
 // One connected rigid body; no invisible joints between disjoint shapes.
 const reached=new Set(),queue=[cells[0].slice(0,3)];while(queue.length){let p=queue.pop(),k=key(...p);if(reached.has(k)||!seen.has(k))continue;reached.add(k);for(const d of dirs)queue.push(add(p,d));}
 if(reached.size!==cells.length)throw Error('Hull voxels must be face-connected');
 cm=mul(cm,1/mass);const I=Array(9).fill(0),solid=cells.map(c=>{const local=c.slice(0,3).map((v,i)=>v*A-cm[i]),m=DENSITIES[c[3]]*V,[x,y,z]=local;
  I[0]+=m*(y*y+z*z+A*A/6);I[4]+=m*(x*x+z*z+A*A/6);I[8]+=m*(x*x+y*y+A*A/6);I[1]-=m*x*y;I[2]-=m*x*z;I[5]-=m*y*z;return {local,mat:c[3]};});
 I[3]=I[1];I[6]=I[2];I[7]=I[5];
 // Flood-fill external air within padded bounds; only enclosed voids add displacement.
 const lo=min.map(v=>v-1),hi=max.map(v=>v+1),outside=new Set(),todo=[lo];
 while(todo.length){const p=todo.pop(),k=key(...p);if(outside.has(k)||seen.has(k)||p.some((v,i)=>v<lo[i]||v>hi[i]))continue;outside.add(k);for(const d of dirs)todo.push(add(p,d));}
 const air=[];for(let x=min[0];x<=max[0];x++)for(let y=min[1];y<=max[1];y++)for(let z=min[2];z<=max[2];z++){const k=key(x,y,z);if(!seen.has(k)&&!outside.has(k))air.push({local:[x*A-cm[0],y*A-cm[1],z*A-cm[2]],mat:'air'});}
 const radius=Math.max(...solid.map(o=>Math.hypot(o.local[0],o.local[2])+A*.72));
 // Only exterior solid faces contribute drag, not every internal voxel.
 const exposed=solid.map((c,i)=>dirs.reduce((n,d)=>n+(!seen.has(key(...add(cells[i].slice(0,3),d)))&&outside.has(key(...add(cells[i].slice(0,3),d)))?1:0),0));
 return {cells,mass,cm,solid,air,displacers:[...solid,...air],invI:inv3(I),radius,exposed,volume:V*(solid.length+air.length)};
}
export function preset(name){
 const c=[],put=(x,y,z,m='wood')=>c.push([x,y,z,m]);
 if(name==='log'){for(let x=0;x<6;x++)for(let z=0;z<2;z++)put(x,0,z);}
 else if(name==='raft'){for(let x=0;x<6;x++)for(let z=0;z<4;z++)put(x,0,z);}
 else if(name==='canoe'){for(let x=0;x<7;x++)for(let z=0;z<3;z++){if((x===0||x===6)&&z!==1)continue;put(x,0,z);if(z!==1||x===0||x===6)put(x,1,z);}}
 else if(name==='sealed'){for(let x=0;x<6;x++)for(let y=0;y<3;y++)for(let z=0;z<4;z++)if(x===0||x===5||y===0||y===2||z===0||z===3)put(x,y,z);}
 else if(name==='cube')put(0,0,0);
 else throw Error('Unknown hull preset');
 return c;
}
// Exact submerged volume and centroid of a rotated cube intersected by a
// horizontal plane, treating the water surface as locally planar per voxel.
// CDF/moments of weighted independent uniforms, evaluated using symmetry.
export function submerged(centerY,surface,r,size=A){
 const weights=[r[3],r[4],r[5]].map(v=>Math.abs(v)*size),active=[];let span=0;
 for(let i=0;i<3;i++)if(weights[i]>1e-5*size){active.push(i);span+=weights[i];}
 const t=surface-centerY+span/2;
 if(t<=0)return {fraction:0,offset:[0,0,0]};if(t>=span)return {fraction:1,offset:[0,0,0]};
 const reflect=t>span/2,T=reflect?span-t:t,n=active.length,fac=[1,1,2,6,24],prod=active.reduce((a,i)=>a*weights[i],1),mom=[0,0,0];let f=0;
 for(let mask=0;mask<(1<<n);mask++){let shift=0,sgn=1;for(let j=0;j<n;j++)if(mask&(1<<j)){shift+=weights[active[j]];sgn=-sgn;}
  const q=T-shift;if(q<=0)continue;
  const base=sgn*q**n/(fac[n]*prod),m=sgn*q**(n+1)/(fac[n+1]*prod);f+=base;
  for(let j=0;j<n;j++){const i=active[j];mom[i]+=m/weights[i]+((mask&(1<<j))?base:0);}
 }
 f=clamp(f,0,.5);const fraction=reflect?1-f:f;if(fraction<=1e-11)return {fraction:0,offset:[0,0,0]};
 const off=[0,0,0];for(const i of active){let m=clamp(mom[i],0,f);if(reflect)m=.5-f+m;off[i]=(clamp(m/fraction,0,1)-.5)*size*Math.sign(r[3+i]);}
 return {fraction,offset:rot(r,off)};
}
export function makeBody(id,definition,pos,{velocity=[0,0,0],orientation=[1,0,0,0]}={}){
 const b={id,def:definition,pos:pos.slice(),vel:velocity.slice(),q:orientation.slice(),L:[0,0,0],wet:0,buoyancy:0,grounded:false,chunk:Math.floor(pos[0]/32),crossings:0,distance:0,originX:pos[0]};
 return b;
}
export function angular(b,r=matrix(b.q)){return rot(r,rot(b.def.invI,unrot(r,b.L)));}
export function bodyHydrostatics(b,river){
 const r=matrix(b.q),half=A*.5*(Math.abs(r[3])+Math.abs(r[4])+Math.abs(r[5]));let vol=0,force=0,torque=[0,0,0];
 for(const c of b.def.displacers){const rel=rot(r,c.local),p=add(b.pos,rel),w=river.sample(p[0],p[2]);if(w.depth<=1e-6)continue;
  const s=submerged(p[1],w.surface,r);if(!s.fraction)continue;const d=s.fraction*V,f=d*RHO*G;vol+=d;force+=f;torque=add(torque,cross(add(rel,s.offset),[0,f,0]));
 }
 return {volume:vol,force,torque,half};
}
export function applyImpulse(b,j,offset){b.vel=add(b.vel,mul(j,1/b.def.mass));if(offset)b.L=add(b.L,cross(offset,j));}
export function integrateBody(b,river,dt){
 const r=matrix(b.q),omega=angular(b,r),hydro=bodyHydrostatics(b,river),mass=b.def.mass;
 b.wet=hydro.volume;b.buoyancy=hydro.force;b.grounded=false;
 applyImpulse(b,[0,(hydro.force-mass*G)*dt,0]);b.L=add(b.L,mul(hydro.torque,dt));
 // Exterior exposed voxel drag. Equal/opposite horizontal impulses go to
 // the same finite volume. Vertical reaction cannot be represented by SWE.
 for(let k=0;k<b.def.solid.length;k++){const c=b.def.solid[k],ex=b.def.exposed[k];if(!ex)continue;
  const rel=rot(r,c.local),p=add(b.pos,rel),w=river.sample(p[0],p[2]);if(w.depth<1e-6||w.mass<1e-6)continue;
  const s=submerged(p[1],w.surface,r);if(s.fraction<=0)continue;
  const off=add(rel,s.offset),v=add(b.vel,cross(omega,off)),diff=[w.ux-v[0],-v[1],w.uz-v[2]],speed=norm(diff);
  if(speed<1e-8)continue;
  const area=A*A*Math.min(1,ex/3)*Math.pow(s.fraction,2/3),drag=.5*RHO*.85*area*speed*dt;
  // Effective mass cap avoids a drag impulse reversing relative motion.
  const effective=1/(1/mass+1/w.mass+dot(cross(off,mul(diff,1/speed)),rot(r,rot(b.def.invI,unrot(r,cross(off,mul(diff,1/speed)))))));
  const j=mul(diff,Math.min(drag,effective*.5));
  applyImpulse(b,j,off);river.impulse(w.i,-j[0],-j[2]);
 }
 // Semi-implicit rigid motion, angular momentum in world coordinates.
 b.pos=add(b.pos,mul(b.vel,dt));
 const [wx,wy,wz]=angular(b,r),[w,x,y,z]=b.q;
 const nq=[w-.5*dt*(wx*x+wy*y+wz*z),x+.5*dt*(wx*w+wy*z-wz*y),y+.5*dt*(wy*w+wz*x-wx*z),z+.5*dt*(wz*w+wx*y-wy*x)];
 const mag=norm(nq);b.q=nq.map(v=>v/mag);
 // Approximate rigid contact: voxel-bottom against bed; vertical impulse
 // with Coulomb-like horizontal friction. No hidden teleport into a new chunk.
 const rr=matrix(b.q),half=A*.5*(Math.abs(rr[3])+Math.abs(rr[4])+Math.abs(rr[5]));let penetration=0,contact=null;
 for(const c of b.def.solid){const rel=rot(rr,c.local),p=add(b.pos,rel),w=river.sample(p[0],p[2]),d=w.bed-(p[1]-half);if(d>penetration){penetration=d;contact=rel;}}
 let external=[0,0,0];
 if(penetration>0){b.grounded=true;b.pos[1]+=penetration;const old=b.vel.slice();b.vel[1]=Math.max(0,b.vel[1]);const factor=Math.max(0,1-3*dt);b.vel[0]*=factor;b.vel[2]*=factor;b.L=mul(b.L,Math.max(0,1-4*dt));external=mul(sub(b.vel,old),mass);}
 // Longitudinal boundaries are not reflecting. Lateral bank edge is a safety contact.
 if(b.pos[2]<0||b.pos[2]>24){const old=b.vel[2];b.pos[2]=clamp(b.pos[2],0,24);b.vel[2]=0;external[2]-=old*mass;}
 b.distance=Math.max(b.distance,b.pos[0]-b.originX);const chunk=Math.floor(b.pos[0]/32);if(chunk!==b.chunk){b.crossings+=Math.abs(chunk-b.chunk);b.chunk=chunk;}
 if(![...b.pos,...b.vel,...b.q,...b.L].every(Number.isFinite))throw Error('Nonfinite rigid body state');
 return external;
}
