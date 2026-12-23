// C0.4: a data-only, dimension-checked extension boundary for internal
// finite-volume face fluxes. User expressions cannot mutate engine state.
// SI dimensions ordered [mass, length, time]. The kernel, not the law,
// owns geometry, orientation, time integration, and paired accounting.
import {BlockMesh} from './block-mesh.mjs';
import {finiteVector,kinetic,sum,requireState} from './accounting.mjs';
import {stepSubcycled} from './chronos.mjs';

export const NOMOS_API=1;
export const NOMOS_ENGINE='0.4.0';
const MAX_TEXT=128*1024,MAX_NODES=128,MAX_DEPTH=16,MAX_LAWS=16,MAX_EVALS=2_000_000;
const D0=[0,0,0],M=[1,0,0],L=[0,1,0],T=[0,0,1];
const units=Object.freeze({
 '1':D0,'kg':M,'m':L,'s':T,'m^2':[0,2,0],'m^3':[0,3,0],'m/s':[0,1,-1],
 'm^2/s':[0,2,-1],'kg/m^3':[1,-3,0],'kg/(m^2*s)':[1,-2,-1],
 'kg/(m*s^2)':[1,-1,-2],'kg/(m^2*s^2)':[1,-2,-2],
 'J':[1,2,-2],'J/m^3':[1,-1,-2],'J/kg':[0,2,-2],'J/(m^2*s)':[1,0,-3],
 'kg*m/s':[1,1,-1],'Pa':[1,-1,-2],
});
const fluxKeys=['mass','px','py','pz','energy'];
const fluxDims=[[1,-2,-1],[1,-1,-2],[1,-1,-2],[1,-1,-2],[1,0,-3]];
const equal=(a,b)=>a.every((v,i)=>v===b[i]);
const dims=(a,b,sign)=>a.map((v,i)=>v+sign*b[i]);
const own=(o,k)=>Object.hasOwn(o,k);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
function fields(obj,allowed,required=allowed){
 if(!plain(obj)||Object.keys(obj).some(k=>!allowed.includes(k))||required.some(k=>!own(obj,k)))throw Error('Unexpected or missing contract field');
}
const nameOK=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{1,63}$/.test(x);
function text(x,min,max,label){if(typeof x!=='string'||x.trim().length<min||x.length>max)throw Error('Invalid '+label);return x;}
function scalar(x,label){if(typeof x!=='number'||!Number.isFinite(x))throw Error('Nonfinite '+label);return x;}
function unit(x){if(typeof x!=='string'||!own(units,x))throw Error('Unknown SI unit '+x);return units[x];}
function parse(s,limit=MAX_TEXT){if(typeof s!=='string'||s.length>limit)throw Error('Expected bounded JSON text');try{return JSON.parse(s);}catch{throw Error('Invalid JSON');}}
function freeze(x){if(x&&typeof x==='object'&&!Object.isFrozen(x)){for(const v of Object.values(x))freeze(v);Object.freeze(x);}return x;}
// Canonical JSON subset: sorted UTF-16 keys, ECMAScript finite numbers.
// No claims of compatibility with signatures or other canonicalization standards.
export function canonicalJSON(value){
 if(value===null||typeof value==='string'||typeof value==='boolean')return JSON.stringify(value);
 if(typeof value==='number'){scalar(value,'canonical number');return JSON.stringify(value);}
 if(Array.isArray(value))return '['+value.map(canonicalJSON).join(',')+']';
 if(plain(value))return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalJSON(value[k])).join(',')+'}';
 throw Error('Non-JSON value');
}
export async function sha256JSON(value){
 if(!globalThis.crypto?.subtle)throw Error('Web Crypto SHA-256 required');
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonicalJSON(value)));
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}

const refs=new Map([
 ['distance',L],['area',[0,2,0]],['dt',T],['axis',D0],
 ...['left','right'].flatMap(side=>[
  ['density',[1,-3,0]],['internalEnergyDensity',[1,-1,-2]],['totalEnergyDensity',[1,-1,-2]],
  ['momentumDensityX',[1,-2,-1]],['momentumDensityY',[1,-2,-1]],['momentumDensityZ',[1,-2,-1]],
  ['velocityX',[0,1,-1]],['velocityY',[0,1,-1]],['velocityZ',[0,1,-1]],
  ['specificInternalEnergy',[0,2,-2]],['pressure',[1,-1,-2]],['volume',[0,3,0]],['width',L],['level',D0]
 ].map(([key,dim])=>[side+'.'+key,dim]))
]);
function compileExpression(root,parameters,target,allowDt=true){
 let count=0;
 function walk(node,depth){
  if(++count>MAX_NODES||depth>MAX_DEPTH||!Array.isArray(node)||typeof node[0]!=='string')throw Error('Expression complexity or syntax limit');
  const [op,...args]=node;
  if(op==='const'){
   if(args.length!==2)throw Error('const requires number and unit');
   const v=scalar(args[0],'constant');return {dimension:unit(args[1]),eval:()=>v};
  }
  if(op==='var'){
   if(args.length!==1||!refs.has(args[0])||(!allowDt&&args[0]==='dt'))throw Error('Unknown or forbidden field '+args[0]);
   const key=args[0];return {dimension:refs.get(key),eval:c=>c[key]};
  }
  if(op==='param'){
   if(args.length!==1||typeof args[0]!=='string'||!own(parameters,args[0]))throw Error('Unknown parameter');
   const p=parameters[args[0]];return {dimension:unit(p.unit),eval:()=>p.value};
  }
  if(op==='neg'||op==='abs'){
   if(args.length!==1)throw Error('Unary expression arity');const a=walk(args[0],depth+1);
   return {dimension:a.dimension,eval:c=>scalar(op==='neg'?-a.eval(c):Math.abs(a.eval(c)),'expression result')};
  }
  if(!['add','sub','mul','div','min','max'].includes(op)||args.length!==2)throw Error('Unsupported expression operation '+op);
  const a=walk(args[0],depth+1),b=walk(args[1],depth+1);
  let dimension;
  if(op==='mul'||op==='div')dimension=dims(a.dimension,b.dimension,op==='mul'?1:-1);
  else {if(!equal(a.dimension,b.dimension))throw Error('Dimension mismatch in '+op);dimension=a.dimension;}
  if(dimension.some(v=>Math.abs(v)>16))throw Error('Dimension exponent limit');
  return {dimension,eval:c=>{
   const x=a.eval(c),y=b.eval(c);
   return scalar(op==='add'?x+y:op==='sub'?x-y:op==='mul'?x*y:op==='div'?x/y:op==='min'?Math.min(x,y):Math.max(x,y),'expression result');
  }};
 }
 const compiled=walk(root,0);
 if(!equal(compiled.dimension,target))throw Error('Flux dimension mismatch; expected '+target.join(','));
 return {eval:compiled.eval,nodes:count};
}
function lawFromText(raw){
 const model=parse(raw);fields(model,['api','id','version','title','scope','provenance','parameters','flux','maxDt']);
 if(model.api!==NOMOS_API||!nameOK(model.id)||typeof model.version!=='string'||!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(model.version)||model.scope!=='internal-mesh-face')
   throw Error('Unsupported law identity, API or scope');
 text(model.title,1,120,'title');
 const p=model.provenance;fields(p,['authors','license','modelStatus','assumptions','references']);
 if(!Array.isArray(p.authors)||p.authors.length<1||p.authors.length>16||!Array.isArray(p.assumptions)||p.assumptions.length<1||p.assumptions.length>16||!Array.isArray(p.references)||p.references.length>16||!['illustrative','hypothesis','candidate'].includes(p.modelStatus))throw Error('Invalid provenance');
 for(const a of p.authors)text(a,1,120,'author');text(p.license,1,120,'license');for(const a of p.assumptions)text(a,1,600,'assumption');for(const r of p.references)text(r,1,600,'reference');
 if(!plain(model.parameters)||Object.keys(model.parameters).length>32)throw Error('Invalid parameters');
 for(const [key,v] of Object.entries(model.parameters)){
  if(!nameOK(key))throw Error('Invalid parameter key');fields(v,['value','unit']);scalar(v.value,key);unit(v.unit);
 }
 fields(model.flux,fluxKeys);
 const programs=fluxKeys.map((key,i)=>compileExpression(model.flux[key],model.parameters,fluxDims[i]));
 const stability=compileExpression(model.maxDt,model.parameters,T,false);
 return {model:freeze(model),programs,stability,nodes:stability.nodes+programs.reduce((n,p)=>n+p.nodes,0)};
}
const profiles=new WeakMap();
export async function loadNomosProfile(lawTexts,expectedLockText=null){
 if(!Array.isArray(lawTexts)||lawTexts.length>MAX_LAWS)throw Error('Invalid number of laws');
 const compiled=lawTexts.map(lawFromText).sort((a,b)=>a.model.id<b.model.id?-1:a.model.id>b.model.id?1:0);
 if(new Set(compiled.map(c=>c.model.id)).size!==compiled.length)throw Error('Duplicate law identity; choose exactly one version');
 const laws=await Promise.all(compiled.map(async c=>({id:c.model.id,version:c.model.version,sha256:await sha256JSON(c.model)})));
 const lock=freeze({api:NOMOS_API,engine:NOMOS_ENGINE,laws});
 if(expectedLockText!==null&&canonicalJSON(parse(expectedLockText))!==canonicalJSON(lock))throw Error('Profile lock mismatch');
 const hash=await sha256JSON(lock);
 const profile=freeze({lock,sha256:hash,models:compiled.map(c=>c.model)});
 profiles.set(profile,compiled);return profile;
}
function checkedProfile(profile){if(!profiles.has(profile))throw Error('Expected loaded immutable Nomos profile');return profiles.get(profile);}
function intensive(c,mesh,side,ctx){
 const q=c.q,V=mesh.volume(c),m=q[0],internal=q[4]-kinetic(q);
 if(!(V>0&&Number.isFinite(V)&&m>0&&internal>0&&Number.isFinite(internal)))throw Error('Nomos requires positive gas state');
 const k=side+'.';
 ctx[k+'density']=m/V;ctx[k+'volume']=V;ctx[k+'width']=mesh.length*2**(-c.l);ctx[k+'level']=c.l;
 ctx[k+'internalEnergyDensity']=internal/V;ctx[k+'totalEnergyDensity']=q[4]/V;
 ctx[k+'specificInternalEnergy']=internal/m;ctx[k+'pressure']=(mesh.gamma-1)*internal/V;
 for(let a=0;a<3;a++){const key='XYZ'[a];ctx[k+'momentumDensity'+key]=q[a+1]/V;ctx[k+'velocity'+key]=q[a+1]/m;}
 for(const key of Object.keys(ctx))scalar(ctx[key],'face field '+key);
}
const accum=(sum,comp,k,x)=>{const y=x-comp[k],t=sum[k]+y;if(!Number.isFinite(t))throw Error('Nonfinite law accumulation');comp[k]=(t-sum[k])-y;sum[k]=t;};
const inf=(q,k)=>Math.abs(q[k]);
function positiveGas(q){requireState(q);if(!(q[0]>0&&q[4]>kinetic(q)))throw Error('Nomos update would violate positive gas state; reduce interval or revise model');return q;}
// One operator-split stage over actual oriented mesh face patches.
// All laws read the SAME frozen owner state; each integrated packet appears
// once with opposite signs. No mutation until every owner and audit passes.
// Exported for controlled law-only experiments, not for autonomous time stepping.
export function applyNomosTransport(mesh,dt,profile){
 const compiled=checkedProfile(profile);
 if(!(mesh instanceof BlockMesh)||!Number.isFinite(dt)||dt<=0)throw Error('Invalid Nomos transport interval');
 const faces=mesh.faces(),n=mesh.count,faceCount=faces.filter(f=>f.left&&f.right).length,evals=compiled.length*faceCount;
 if(evals>MAX_EVALS||evals*compiled.reduce((n,c)=>n+c.nodes,0)/Math.max(1,compiled.length)>80_000_000)throw Error('Nomos evaluation budget exceeded');
 const delta=new Float64Array(n*5),comp=new Float64Array(n*5),throughput=new Float64Array(5),throughComp=new Float64Array(5);
 const stats=compiled.map(c=>({id:c.model.id,evaluations:0,mixedEvaluations:0,absoluteTransfer:[0,0,0,0,0],minDeclaredMaxDt:null}));
 let mixedFaces=0,internalArea=0,mixedArea=0;
 for(const f of faces){
  if(!f.left||!f.right)continue;
  const l=f.left,r=f.right,area=f.area,mixed=l.l!==r.l,distance=mesh.length*(2**(-l.l)+2**(-r.l))/2,weight=area*dt;
  if(!(area>0&&distance>0&&Number.isFinite(weight)&&weight>0)||Math.abs(l.l-r.l)>1||l.ordinal===r.ordinal)throw Error('Invalid Nomos face geometry');
  internalArea+=area;if(mixed){mixedFaces++;mixedArea+=area;}
  if(!compiled.length)continue;
  const ctx={area,dt,axis:f.axis,distance};intensive(l,mesh,'left',ctx);intensive(r,mesh,'right',ctx);
  for(let j=0;j<compiled.length;j++){
   const law=compiled[j],s=stats[j],limit=scalar(law.stability.eval(ctx),'declared time limit');
   if(!(limit>0)||dt>limit*(1+1e-12))throw Error('Nomos interval exceeds declared stability bound for '+law.model.id);
   s.minDeclaredMaxDt=s.minDeclaredMaxDt===null?limit:Math.min(s.minDeclaredMaxDt,limit);
   s.evaluations++;if(mixed)s.mixedEvaluations++;
   for(let k=0;k<5;k++){
    const rate=scalar(law.programs[k].eval(ctx),'flux density'),packet=scalar(rate*weight,'integrated packet');
    accum(delta,comp,l.ordinal*5+k,-packet);accum(delta,comp,r.ordinal*5+k,packet);
    accum(throughput,throughComp,k,Math.abs(packet));s.absoluteTransfer[k]=scalar(s.absoluteTransfer[k]+Math.abs(packet),'law transfer');
   }
  }
 }
 const old=sum(mesh.cells.map(c=>c.q)),next=new Float64Array(n*5),rows=[],gross=new Float64Array(5);
 for(const c of mesh.cells){
  const v=next.subarray(c.ordinal*5,c.ordinal*5+5);
  for(let k=0;k<5;k++){v[k]=c.q[k]+delta[c.ordinal*5+k];gross[k]+=inf(c.q,k)+inf(v,k);}
  positiveGas(v);rows.push(v);
 }
 const after=sum(rows);finiteVector(old);finiteVector(after);finiteVector(gross);
 const residual=Array.from(after,(x,k)=>x-old[k]);
 const bound=Array.from(gross,(x,k)=>128*Number.EPSILON*Math.max(Number.MIN_VALUE,x,throughput[k]));
 if(residual.some((x,k)=>!Number.isFinite(x)||Math.abs(x)>bound[k]))throw Error('Nomos internal conservation audit failed');
 for(const c of mesh.cells)c.q.set(rows[c.ordinal]);
 return freeze({profileSha256:profile.sha256,dt,internalFaces:faceCount,mixedFaces,internalArea,mixedArea,
   evaluations:evals,laws:stats,absoluteTransfer:Array.from(throughput),before:Array.from(old),after:Array.from(after),residual,bound});
}
const busy=new WeakSet();
// Optional macro wrapper. The unchanged Chronos solver advances first;
// extension packets are evaluated on the synchronized state once per macro.
// If an extension fails, roll back the entire Chronos + Nomos transaction.
export function stepNomos(world,dt,profile){
 checkedProfile(profile);
 const {mesh,bodies,interfaces,ledger}=world;
 if(!(mesh instanceof BlockMesh)||!Number.isFinite(dt)||dt<=0||busy.has(world))throw Error('Invalid or reentrant Nomos macro');
 const blocks=[...mesh.blocks.values()].map(b=>[b,b.state.slice()]);
 const body=bodies.bodies.map(b=>[b,b.q.slice(),b.position.slice()]);
 const s=interfaces.active?interfaces.snapshot():null;
 const checkpoint={meshTime:mesh.time,ticks:mesh.ticks,bodyTime:bodies.time,interfaceTime:interfaces.time,
   external:ledger.external,entries:ledger.entries,chronos:world.lastChronos,nomos:world.lastNomos};
 busy.add(world);
 try{
  const chronos=stepSubcycled(world,dt);
  const transport=applyNomosTransport(mesh,dt,profile);
  const report=freeze({profileSha256:profile.sha256,start:chronos.start,end:chronos.end,chronos,transport});
  world.lastNomos=report;return report;
 }catch(e){
  for(const [b,q] of blocks)b.state.set(q);
  for(const [b,q,p] of body){b.q.set(q);b.position.set(p);}
  mesh.time=checkpoint.meshTime;mesh.ticks=checkpoint.ticks;bodies.time=checkpoint.bodyTime;
  if(s)interfaces.restore(s);else interfaces.time=checkpoint.interfaceTime;
  ledger.external=checkpoint.external;ledger.entries=checkpoint.entries;world.lastChronos=checkpoint.chronos;world.lastNomos=checkpoint.nomos;
  throw e;
 }finally{busy.delete(world);}
}
