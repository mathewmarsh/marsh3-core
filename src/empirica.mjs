// C0.5: a common, hash-pinned comparison protocol independent of author assertions.
// Explicit interval tests, not statistical hypothesis tests or universal certification.
import {canonicalJSON,sha256JSON,loadNomosProfile,NOMOS_ENGINE} from './nomos.mjs';
import {runNomosExperiment,validateNomosFixture} from './nomos-experiment.mjs';
export const EMPIRICA_API=1,EMPIRICA_ENGINE='0.5.0';
export const NOMOS_BASE='fa515359005f3d7cf202b18e58d9ebf1834befc992d0abf04dd972f6472c6341';
const MAX_JSON=1024*1024;
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{1,63}$/.test(x);
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const number=x=>typeof x==='number'&&Number.isFinite(x);
const nonnegative=x=>number(x)&&x>=0;
const string=(v,max=500)=>typeof v==='string'&&v.trim().length>0&&v.length<=max;
const arr=(v,min,max)=>Array.isArray(v)&&v.length>=min&&v.length<=max;
const fail=msg=>{throw Error(msg);};
const require=(cond,msg)=>{if(!cond)fail(msg);};
function obj(v,keys){
 require(v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)),'Unexpected or missing study field');
}
function parse(raw,label){
 require(typeof raw==='string'&&raw.length<=MAX_JSON,'Expected bounded '+label+' JSON text');
 try{return JSON.parse(raw);}catch{fail('Invalid '+label+' JSON');}
}
function unique(items,key,label){const map=new Map();for(const item of items){const k=item[key];require(!map.has(k),'Duplicate '+label+': '+k);map.set(k,item);}return map;}
const components=['kg','kg*m/s','kg*m/s','kg*m/s','J'];
const metrics=['inventory','inventoryChange','region','cell','mixedFaces','maxResidual','absoluteTransfer','ledgerResidual'];
const probeUnit=p=>p.metric==='mixedFaces'?'1':components[p.component];
const condition=(c,q)=>({mode:c.mode,mesh:c.mesh,elapsed:c.dt*c.steps,metric:q.metric,key:q.key,component:q.component,unit:q.unit});
const fixture=(c,profileSha256,probes)=>({api:1,id:c.id,title:c.title,profileSha256,mode:c.mode,mesh:c.mesh,dt:c.dt,steps:c.steps,
 assertions:probes.map(p=>({metric:p.metric,key:p.key,component:p.component,min:-Number.MAX_VALUE,max:Number.MAX_VALUE}))});
export async function sha256Text(raw){
 require(typeof raw==='string','Expected source text');
 if(!globalThis.crypto?.subtle)fail('Web Crypto SHA-256 required');
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}
function protocolFrom(raw){
 const p=parse(raw,'protocol');obj(p,['api','id','title','question','referenceId','candidates','cases','probes','timestepChecks']);
 require(p.api===EMPIRICA_API&&id(p.id)&&id(p.referenceId)&&string(p.title,120)&&string(p.question,2000),'Invalid protocol header');
 require(arr(p.candidates,2,8)&&arr(p.cases,1,8)&&arr(p.probes,1,128)&&arr(p.timestepChecks,0,16),'Study size limit');
 for(const c of p.candidates){obj(c,['id','profileSha256','hypothesis']);require(id(c.id)&&digest(c.profileSha256)&&string(c.hypothesis,2000),'Invalid candidate');}
 const candidates=unique(p.candidates,'id','candidate');require(new Set(p.candidates.map(c=>c.profileSha256)).size===candidates.size,'Duplicate candidate physics profile');
 for(const c of p.cases){obj(c,['id','title','mode','mesh','dt','steps']);require(id(c.id)&&string(c.title,120),'Invalid case');}
 const cases=unique(p.cases,'id','case');
 for(const q of p.probes){
  obj(q,['id','case','metric','key','component','unit','role','absoluteTolerance','maxUncertainty']);
  require(id(q.id)&&cases.has(q.case)&&metrics.includes(q.metric)&&Number.isInteger(q.component)&&q.component>=0&&q.component<5&&
   (q.metric==='mixedFaces'?q.component===0:true)&&q.unit===probeUnit(q)&&['primary','diagnostic'].includes(q.role)&&nonnegative(q.absoluteTolerance)&&nonnegative(q.maxUncertainty)&&
   (['region','cell'].includes(q.metric)?typeof q.key==='string'&&/^r[0-7]{0,16}$/.test(q.key):q.key===null),'Invalid probe, unit, selector or tolerance');
 }
 const probes=unique(p.probes,'id','probe');require(p.probes.some(x=>x.role==='primary'),'At least one primary probe required');
 require(new Set(p.probes.map(q=>canonicalJSON([q.case,q.metric,q.key,q.component]))).size===p.probes.length,'Repeated observable in same case');
 for(const c of p.cases){
  const matching=p.probes.filter(q=>q.case===c.id);
  require(matching.length>=1&&matching.length<=32,'Case requires 1–32 distinct probes');
  validateNomosFixture(JSON.stringify(fixture(c,p.candidates[0].profileSha256,matching)));
 }
 for(const t of p.timestepChecks){
  obj(t,['id','coarse','fine','maxAbsDifference']);
  require(id(t.id)&&probes.has(t.coarse)&&probes.has(t.fine)&&nonnegative(t.maxAbsDifference),'Invalid timestep check');
  const a=probes.get(t.coarse),b=probes.get(t.fine),A=cases.get(a.case),B=cases.get(b.case);
  require(a.id!==b.id&&A.mode===B.mode&&canonicalJSON(A.mesh)===canonicalJSON(B.mesh)&&A.dt>B.dt&&Math.abs(A.dt*A.steps-B.dt*B.steps)<=16*Number.EPSILON*Math.max(A.dt*A.steps,B.dt*B.steps)&&
   a.metric===b.metric&&a.key===b.key&&a.component===b.component&&a.unit===b.unit,'Timestep check must keep apparatus, physical duration and observable fixed');
 }
 unique(p.timestepChecks,'id','timestep check');
 return p;
}
async function evidenceFrom(raw,p){
 const e=parse(raw,'reference');obj(e,['api','id','title','sources','observations']);
 require(e.api===EMPIRICA_API&&e.id===p.referenceId&&string(e.title,120)&&arr(e.sources,1,16)&&arr(e.observations,1,128),'Invalid reference header');
 for(const s of e.sources){
  obj(s,['id','kind','citation','authors','license','method','independence','limitations','artifact']);
  require(id(s.id)&&['analytic','manufactured','empirical','simulation'].includes(s.kind)&&string(s.citation,2000)&&arr(s.authors,1,16)&&s.authors.every(a=>string(a,120))&&
   string(s.license,300)&&string(s.method,3000)&&string(s.independence,1000)&&string(s.limitations,2000),'Invalid reference provenance');
  const a=s.artifact;obj(a,['mediaType','text','sha256']);
  require(string(a.mediaType,120)&&typeof a.text==='string'&&a.text.length>0&&a.text.length<=128*1024&&digest(a.sha256),'Invalid reference artifact');
  require(await sha256Text(a.text)===a.sha256,'Reference artifact digest mismatch: '+s.id);
 }
 const sources=unique(e.sources,'id','source'),probes=new Map(p.probes.map(q=>[q.id,q])),records=new Map();
 for(const s of e.sources){
  require(s.artifact.mediaType==='application/vnd.marsh3.reference+json','Expected structured reference artifact');
  const raw=parse(s.artifact.text,'source artifact');obj(raw,['records','derivation']);
  require(arr(raw.records,1,128)&&string(raw.derivation,8000),'Invalid reference record table');
  for(const r of raw.records){obj(r,['id','value','uncertainty','unit','conditionSha256']);require(id(r.id)&&number(r.value)&&nonnegative(r.uncertainty)&&string(r.unit,40)&&digest(r.conditionSha256),'Invalid source record');}
  records.set(s.id,unique(raw.records,'id','source record'));
 }
 for(const o of e.observations){
  obj(o,['id','sourceId','record','value','uncertainty','uncertaintyBasis','unit']);
  require(probes.has(o.id)&&sources.has(o.sourceId)&&string(o.record,1000)&&number(o.value)&&nonnegative(o.uncertainty)&&string(o.uncertaintyBasis,1000)&&o.unit===probes.get(o.id).unit,'Invalid or unmatched observation');
  const record=records.get(o.sourceId).get(o.record);
  require(record&&record.value===o.value&&record.uncertainty===o.uncertainty&&record.unit===o.unit,'Observation does not match cited source record: '+o.id);
  const q=probes.get(o.id),c=p.cases.find(c=>c.id===q.case);
  require(record.conditionSha256===await sha256JSON(condition(c,q)),'Source record condition mismatch: '+o.id);
  require(Number.isFinite(o.uncertainty+probes.get(o.id).absoluteTolerance),'Unrepresentable combined comparison interval');
 }
 const observations=unique(e.observations,'id','observation');require(observations.size===probes.size,'Missing reference observation');
 require(new Set(e.observations.map(o=>o.sourceId)).size===sources.size,'Unused source record');
 // Exact normalized record linkage is checked; the supplied source is not
 // authenticated or independently shown to be truthful.
 return e;
}
async function inputs(protocolText,evidenceText,packages,engineSourceSha256){
 require(digest(engineSourceSha256),'Missing engine source digest');
 const p=protocolFrom(protocolText),e=await evidenceFrom(evidenceText,p);
 require(arr(packages,2,8),'Expected bounded candidate packages');
 const byId=unique(packages,'id','candidate package');require(byId.size===p.candidates.length,'Candidate package set mismatch');
 const profiles=new Map();
 let laws=0;
 for(const c of p.candidates){
  const pkg=byId.get(c.id);require(pkg,'Missing candidate package: '+c.id);obj(pkg,['id','laws','lock']);
  require(arr(pkg.laws,0,16)&&typeof pkg.lock==='string','Invalid candidate law package');
  const profile=await loadNomosProfile(pkg.laws,pkg.lock);require(profile.sha256===c.profileSha256,'Candidate profile digest mismatch: '+c.id);
  profiles.set(c.id,profile);laws+=Math.max(1,profile.models.length);
 }
 // Conservative aggregate upper bound (Nomos also enforces actual per-run work).
 const bound=p.cases.reduce((s,c)=>s+128*c.mesh.blockSize**3*c.steps*laws,0);
 require(bound<=2_000_000,'Study aggregate work budget exceeded');
 const protocolSha256=await sha256JSON(p),evidenceSha256=await sha256JSON(e);
 const lock={api:EMPIRICA_API,engine:EMPIRICA_ENGINE,nomosEngine:NOMOS_ENGINE,nomosBaseCommit:NOMOS_BASE,engineSourceSha256,protocolSha256,evidenceSha256,
  candidates:p.candidates.map(c=>({id:c.id,profileSha256:c.profileSha256}))};
 return {p,e,profiles,lock};
}
export async function createEmpiricaLock(protocolText,evidenceText,packages,engineSourceSha256){
 return (await inputs(protocolText,evidenceText,packages,engineSourceSha256)).lock;
}
export async function runEmpiricaStudy(protocolText,evidenceText,packages,lockText,engineSourceSha256,runtime='unspecified'){
 require(string(runtime,500),'Invalid runtime identifier');
 const {p,e,profiles,lock}=await inputs(protocolText,evidenceText,packages,engineSourceSha256);
 require(canonicalJSON(parse(lockText,'lock'))===canonicalJSON(lock),'Study lock mismatch: protocol, reference, profiles or source build changed');
 const evidence=new Map(e.observations.map(o=>[o.id,o]));
 const candidates=[];
 for(const c of p.candidates){
  const observations=[],cases=[];
  for(const s of p.cases){
   const probes=p.probes.filter(q=>q.case===s.id);
   try{
    const f=fixture(s,c.profileSha256,probes);
    const r=await runNomosExperiment(JSON.stringify(f),profiles.get(c.id));
    if(!r.passed||r.assertions.length!==probes.length)fail('Measurement execution failed');
    const rows=probes.map((q,i)=>{
     const observed=evidence.get(q.id),predicted=r.assertions[i].actual;
     const residual=predicted-observed.value,limit=q.absoluteTolerance+observed.uncertainty;
     require(number(predicted)&&number(residual),'Nonfinite prediction error');
     const abs=Math.abs(residual);
     const status=observed.uncertainty>q.maxUncertainty?'inconclusive':abs<=limit?'within_interval':'outside_interval';
     return {id:q.id,case:s.id,role:q.role,unit:q.unit,sourceId:observed.sourceId,predicted,observed:observed.value,
      referenceUncertainty:observed.uncertainty,absoluteTolerance:q.absoluteTolerance,maxUncertainty:q.maxUncertainty,comparisonLimit:limit,residual,status};
    });
    observations.push(...rows);
    cases.push({id:s.id,status:'executed',fixtureSha256:r.experimentSha256,stateSha256:r.stateSha256,replaySha256:r.replaySha256,
     cells:r.cells,steps:r.steps,elapsed:r.elapsed,transportResidual:r.maxResidual,ledgerResidual:r.ledgerAudit.residual});
   }catch(error){
    // Numerical/contract failures are not observational falsification.
    cases.push({id:s.id,status:'execution_failed',error:String(error?.message??error).slice(0,500)});
   }
  }
  const byId=new Map(observations.map(o=>[o.id,o]));
  const timestepChecks=p.timestepChecks.map(t=>{
   const a=byId.get(t.coarse),b=byId.get(t.fine);
   if(!a||!b)return {...t,status:'unavailable',difference:null};
   const difference=Math.abs(a.predicted-b.predicted);
   return {...t,status:number(difference)&&difference<=t.maxAbsDifference?'within_limit':'outside_limit',difference:number(difference)?difference:null};
  });
  const primary=observations.filter(q=>q.role==='primary');
  const status=cases.some(x=>x.status==='execution_failed')?'execution_failed':
    timestepChecks.some(x=>x.status!=='within_limit')?'numerically_unresolved':
    primary.some(q=>q.status==='outside_interval')?'rejected_by_study':
    primary.some(q=>q.status==='inconclusive')?'inconclusive':'compatible_with_study';
  candidates.push({id:c.id,profileSha256:c.profileSha256,hypothesis:c.hypothesis,status,observations,cases,timestepChecks,
   primaryCounts:{within:primary.filter(q=>q.status==='within_interval').length,outside:primary.filter(q=>q.status==='outside_interval').length,
    inconclusive:primary.filter(q=>q.status==='inconclusive').length,missing:p.probes.filter(q=>q.role==='primary').length-primary.length}});
 }
 const compatible=candidates.filter(c=>c.status==='compatible_with_study').map(c=>c.id),rejected=candidates.filter(c=>c.status==='rejected_by_study').map(c=>c.id);
 const summary={api:EMPIRICA_API,engine:EMPIRICA_ENGINE,study:p.id,question:p.question,lock,lockSha256:await sha256JSON(lock),
  sources:e.sources.map(s=>({id:s.id,kind:s.kind,citation:s.citation,authors:s.authors,license:s.license,method:s.method,independence:s.independence,limitations:s.limitations,artifactSha256:s.artifact.sha256,artifactIntegrity:'supplied text digest, record values and condition digests matched; authenticity not established'})),
  referenceObservations:e.observations,candidates,comparison:{compatible,rejected,discriminates:compatible.length>0&&rejected.length>0},
  assurance:'Bounded deterministic comparison against supplied references; not authentication, statistical significance, empirical certification or universal proof.'};
 const resultSha256=await sha256JSON(summary),receipt={...summary,resultSha256,runtime};
 return {...receipt,reportSha256:await sha256JSON(receipt)};
}
// Re-run from pinned inputs; compare both internal integrity and full canonical result.
export async function verifyEmpiricaReplay(reportText,protocolText,evidenceText,packages,lockText,engineSourceSha256,runtime='unspecified'){
 const report=parse(reportText,'report'),{reportSha256,...body}=report;
 require(digest(reportSha256)&&await sha256JSON(body)===reportSha256,'Report digest mismatch');
 const {runtime:claimedRuntime,resultSha256,...scientificBody}=body;
 require(digest(resultSha256)&&await sha256JSON(scientificBody)===resultSha256,'Scientific result digest mismatch');
 const actual=await runEmpiricaStudy(protocolText,evidenceText,packages,lockText,engineSourceSha256,runtime);
 return {matched:canonicalJSON(actual)===canonicalJSON(report),scientificResultMatched:actual.resultSha256===report.resultSha256,expectedRuntime:report.runtime,actualRuntime:actual.runtime,expectedReportSha256:reportSha256,actualReportSha256:actual.reportSha256,
  assurance:'Exact canonical replay under the supplied implementation/runtime; not independent authorship or physical validation.'};
}
