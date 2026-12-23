// Depth-averaged finite volume Saint-Venant equations. SI units.
// Conservative face exchange, hydrostatic bed reconstruction, open ends.
export const G=9.81,RHO=1000,DX=2,WIDTH=24,NZ=WIDTH/DX,CHUNK_COLS=16,CHUNK_LENGTH=DX*CHUNK_COLS,MAX_CHUNKS=128;
const A=DX*DX,EPS=1e-7,idx=(x,z)=>x*NZ+z,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function bedShape(x,z,kind){
 if(kind==='tank')return -2;
 // Continuous absolute coordinates, not a per-chunk random field.
 const center=WIDTH/2+1.65*Math.sin(x/43)+.70*Math.sin(x/17),r=Math.abs(z-center)/9.8;
 const bank=2.55*Math.pow(r,4),riffle=.18*Math.sin(x/13)*Math.cos((z-center)/5)+.16*Math.sin(x/31);
 return -2.05-.0012*x+bank+riffle;
}
function reference(x,z,kind,flow){
 const bed=bedShape(x,z,kind),eta=kind==='tank'?0:-.0012*x,h=Math.max(0,eta-bed);
 return [bed,h,h*(kind==='tank'?0:flow*Math.min(1,h/.6)),0];
}
export class River {
 constructor({chunks=12,kind='river',flow=1.15,friction=.016}={}){
  if(!Number.isInteger(chunks)||chunks<1||chunks>MAX_CHUNKS||!['river','tank'].includes(kind)||!Number.isFinite(flow)||flow<0||flow>2.5||!Number.isFinite(friction)||friction<0||friction>.1)throw Error('Invalid river configuration');
  this.kind=kind;this.flow=flow;this.friction=friction;this.chunks=0;this.time=0;
  const cap=MAX_CHUNKS*CHUNK_COLS*NZ;
  this.h=new Float64Array(cap);this.u=new Float64Array(cap);this.v=new Float64Array(cap);this.bed=new Float64Array(cap);
  this.dh=new Float64Array(cap);this.du=new Float64Array(cap);this.dv=new Float64Array(cap);
  this.ledger={waterIn:0,waterOut:0,extension:0,externalPx:0,externalPz:0,dragPx:0,dragPz:0};
  this.extend(chunks);this.initial=this.inventory();for(const k in this.ledger)this.ledger[k]=0;
 }
 get cols(){return this.chunks*CHUNK_COLS}get size(){return this.cols*NZ}get length(){return this.chunks*CHUNK_LENGTH}
 extend(n=4){
  if(!Number.isInteger(n)||n<1||this.chunks+n>MAX_CHUNKS)throw Error('Resident reach limit');
  const from=this.cols,to=from+n*CHUNK_COLS;let volume=0,px=0,pz=0;
  for(let x=from;x<to;x++)for(let z=0;z<NZ;z++){
   const i=idx(x,z),[b,h,u,v]=reference((x+.5)*DX,(z+.5)*DX,this.kind,this.flow);
   this.bed[i]=b;this.h[i]=h;this.u[i]=u;this.v[i]=v;volume+=h*A;px+=RHO*u*A;pz+=RHO*v*A;
  }
  this.chunks+=n;this.ledger.extension+=volume;this.ledger.externalPx+=px;this.ledger.externalPz+=pz;
 }
 inventory(){let volume=0,px=0,pz=0;for(let i=0;i<this.size;i++){volume+=this.h[i];px+=this.u[i];pz+=this.v[i];}return {volume:volume*A,px:px*A*RHO,pz:pz*A*RHO};}
 sample(x,z){
  const ix=clamp(Math.floor(x/DX),0,this.cols-1),iz=clamp(Math.floor(z/DX),0,NZ-1),i=idx(ix,iz),h=this.h[i];
  // Continuous free surface and bed interpolation for voxel buoyancy/contact.
  const fx=clamp(x/DX-.5,0,this.cols-1),fz=clamp(z/DX-.5,0,NZ-1),x0=Math.floor(fx),z0=Math.floor(fz),x1=Math.min(x0+1,this.cols-1),z1=Math.min(z0+1,NZ-1),tx=fx-x0,tz=fz-z0;
  const a=idx(x0,z0),b=idx(x1,z0),c=idx(x0,z1),d=idx(x1,z1),p=(ar)=>((ar[a]*(1-tx)+ar[b]*tx)*(1-tz)+(ar[c]*(1-tx)+ar[d]*tx)*tz);
  const bed=p(this.bed),depth=p(this.h);
  return {i,bed,surface:bed+depth,depth,ux:h>EPS?this.u[i]/h:0,uz:h>EPS?this.v[i]/h:0,mass:h*A*RHO};
 }
 impulse(i,px,pz){
  if(!Number.isInteger(i)||i<0||i>=this.size||!Number.isFinite(px)||!Number.isFinite(pz)||this.h[i]<=EPS)throw Error('Invalid fluid impulse');
  this.u[i]+=px/(RHO*A);this.v[i]+=pz/(RHO*A);this.ledger.dragPx+=px;this.ledger.dragPz+=pz;
 }
 stableDt(cap=.045){let s=0;for(let i=0;i<this.size;i++){const h=this.h[i];if(h>EPS)s=Math.max(s,(Math.abs(this.u[i])+Math.abs(this.v[i]))/h+2*Math.sqrt(G*h));}return Math.min(cap,s>0?.38*DX/s:cap);}
 step(dt){
  if(!(Number.isFinite(dt)&&dt>0&&dt<=this.stableDt(1)*(1+1e-9)))throw Error('River CFL exceeded');
  const {h,u,v,bed,dh,du,dv}=this,N=this.size,C=this.cols,k=dt/DX,fac=dt*DX;
  dh.fill(0,0,N);du.fill(0,0,N);dv.fill(0,0,N);
  let vol=0,px=0,pz=0,inflow=0,outflow=0;
  // One shared flux for each interior face, including all chunk seams.
  function face(l,r,axis,bl,hl,ul,vl,br,hr,ur,vr){
   const z=Math.max(bl,br),a=Math.max(0,hl+bl-z),b=Math.max(0,hr+br-z);
   const ux=hl>EPS?ul/hl:0,vx=hl>EPS?vl/hl:0,uy=hr>EPS?ur/hr:0,vy=hr>EPS?vr/hr:0;
   const un=axis===0?ux:vx,vn=axis===0?uy:vy,al=a*ux,at=a*vx,rl=b*uy,rt=b*vy;
   const speed=Math.max(Math.abs(un)+Math.sqrt(G*a),Math.abs(vn)+Math.sqrt(G*b));
   const f0=.5*(a*un+b*vn-speed*(b-a));
   const f1=.5*(al*un+rl*vn+(axis===0?.5*G*(a*a+b*b):0)-speed*(rl-al));
   const f2=.5*(at*un+rt*vn+(axis===1?.5*G*(a*a+b*b):0)-speed*(rt-at));
   const cl=.5*G*(hl*hl-a*a),cr=.5*G*(hr*hr-b*b);
   const fl1=f1+(axis===0?cl:0),fr1=f1+(axis===0?cr:0),fl2=f2+(axis===1?cl:0),fr2=f2+(axis===1?cr:0);
   if(l>=0){dh[l]-=k*f0;du[l]-=k*fl1;dv[l]-=k*fl2;}
   if(r>=0){dh[r]+=k*f0;du[r]+=k*fr1;dv[r]+=k*fr2;}
   // Integrated bed pressure source and open/reflecting-boundary exchanges.
   if(l<0){const q=f0*fac;vol+=q;if(q>=0)inflow+=q;else outflow-=q;}
   if(r<0){const q=-f0*fac;vol+=q;if(q>=0)inflow+=q;else outflow-=q;}
   px+=fac*((r>=0?fr1:0)-(l>=0?fl1:0))*RHO;
   pz+=fac*((r>=0?fr2:0)-(l>=0?fl2:0))*RHO;
  }
  for(let x=0;x<C;x++){
   for(let z=0;z<NZ;z++){
    const i=idx(x,z);
    if(x+1<C){const j=i+NZ;face(i,j,0,bed[i],h[i],u[i],v[i],bed[j],h[j],u[j],v[j]);}
    if(z+1<NZ){const j=i+1;face(i,j,1,bed[i],h[i],u[i],v[i],bed[j],h[j],u[j],v[j]);}
    if(z===0)face(-1,i,1,bed[i],h[i],u[i],-v[i],bed[i],h[i],u[i],v[i]);
    if(z===NZ-1)face(i,-1,1,bed[i],h[i],u[i],v[i],bed[i],h[i],u[i],-v[i]);
    if(x===0){
     if(this.kind==='tank')face(-1,i,0,bed[i],h[i],-u[i],v[i],bed[i],h[i],u[i],v[i]);
     else{const [b,hh,uu,vv]=reference(-DX/2,(z+.5)*DX,this.kind,this.flow);face(-1,i,0,b,hh,uu,vv,bed[i],h[i],u[i],v[i]);}
    }
    if(x===C-1){
     if(this.kind==='tank')face(i,-1,0,bed[i],h[i],u[i],v[i],bed[i],h[i],-u[i],v[i]);
     else face(i,-1,0,bed[i],h[i],u[i],v[i],bed[i],h[i],u[i],v[i]); // transmissive downstream
    }
   }
  }
  // Positivity is a release gate; do not silently heal a materially invalid depth.
  for(let i=0;i<N;i++){const nh=h[i]+dh[i];if(!Number.isFinite(nh)||nh<-1e-10||!Number.isFinite(u[i]+du[i])||!Number.isFinite(v[i]+dv[i]))throw Error('Nonphysical river state');}
  for(let i=0;i<N;i++){
   let nh=h[i]+dh[i],nu=u[i]+du[i],nv=v[i]+dv[i];
   if(nh<0){const correction=-nh*A;inflow+=correction;nh=0;} // roundoff-only correction explicitly ledgered
   const oldU=nu,oldV=nv;
   if(nh<=EPS){nu=0;nv=0;}
   else {const speed=Math.hypot(nu,nv)/nh,drag=1+dt*G*this.friction*this.friction*speed/Math.pow(nh,4/3);nu/=drag;nv/=drag;}
   px+=(nu-oldU)*A*RHO;pz+=(nv-oldV)*A*RHO;
   h[i]=nh;u[i]=nu;v[i]=nv;
  }
  this.ledger.waterIn+=inflow;this.ledger.waterOut+=outflow;this.ledger.externalPx+=px;this.ledger.externalPz+=pz;this.time+=dt;
 }
 audit(){
  const actual=this.inventory(),l=this.ledger,expectVolume=this.initial.volume+l.extension+l.waterIn-l.waterOut;
  return {actual,volumeExpected:expectVolume,volumeResidual:actual.volume-expectVolume,pxResidual:actual.px-(this.initial.px+l.externalPx+l.dragPx),pzResidual:actual.pz-(this.initial.pz+l.externalPz+l.dragPz),ledger:{...l}};
 }
}
