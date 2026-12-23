// Agora C0.6. Portable, data-only event exchange. No network, ambient trust,
// global registry, implicit acceptance, private-key persistence or callbacks.
// Keep this outside src/: Empirica's historical source fingerprint is pinned.
import {canonicalJSON,sha256JSON,loadNomosProfile} from '../src/nomos.mjs';
import {runEmpiricaStudy} from '../src/empirica.mjs';
export const AGORA_API=1,AGORA_ENGINE='0.6.0';
export const EMPIRICA_BASE='7eeac362ee7c5c07dcbe97ea90adc8eb20fe516919f65fd65af4aaa532d5e149';
const DOMAIN='marsh3.agora.event.v1';
const enc=new TextEncoder();
const MAX_BUNDLE=16*1024*1024,MAX_EVENT=2*1024*1024,MAX_EVENTS=256;
const req=(v,m)=>{if(!v)throw Error(m);};
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const label=(x,n=120)=>typeof x==='string'&&x.trim().length>0&&x.length<=n;
const name=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{1,63}$/.test(x);
const version=x=>typeof x==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(x);
const array=(v,n,m)=>Array.isArray(v)&&v.length>=n&&v.length<=m;
const nullableHash=x=>x===null||digest(x);
function obj(v,fields){
 req(v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k)),'Unexpected or missing Agora field');
}
function read(raw,max=MAX_EVENT){
 req(typeof raw==='string'&&raw.length<=max,'Expected bounded JSON text');
 try{return JSON.parse(raw);}catch{throw Error('Invalid JSON');}
}
const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,'0')).join('');
const cryptoApi=()=>{req(globalThis.crypto?.subtle,'Web Crypto required');return globalThis.crypto.subtle;};
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function bytes(x,length){
 req(typeof x==='string'&&x.length<=256&&/^[A-Za-z0-9_-]+$/.test(x),'Invalid base64url');
 let a;try{a=Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));}catch{throw Error('Invalid base64url');}
 req((length===undefined||a.length===length)&&b64(a)===x,'Noncanonical key/signature encoding');return a;
}
async function fingerprint(k){return hex(await cryptoApi().digest('SHA-256',bytes(k,32)));}
async function publicCard(key){
 obj(key,['algorithm','keyId','publicKey']);req(key.algorithm==='Ed25519'&&digest(key.keyId),'Invalid signing identity');
 req(await fingerprint(key.publicKey)===key.keyId,'Key fingerprint mismatch');return key;
}
export async function generateAgoraIdentity(){
 const s=cryptoApi(),pair=await s.generateKey({name:'Ed25519'},true,['sign','verify']);
 const publicKey=b64(await s.exportKey('raw',pair.publicKey)),privateKey=b64(await s.exportKey('pkcs8',pair.privateKey));
 return {public:{algorithm:'Ed25519',keyId:await fingerprint(publicKey),publicKey},privateKey};
}
function packageShape(p){obj(p,['laws','lock']);req(array(p.laws,0,16)&&p.laws.every(x=>typeof x==='string'&&x.length<=128*1024)&&typeof p.lock==='string'&&p.lock.length<=128*1024,'Invalid law package');}
const payloadFields={
 release:['modelId','version','previous','title','profileSha256','package'],
 study:['release','protocol','evidence','packages','lock','report'],
 reproduction:['release','study','previous','expectedResultSha256','actualResultSha256','actualReportSha256','engineSourceSha256','runtime','verdict','notes'],
 review:['release','study','previous','verdict','reason','checklist']
};
function payloadShape(type,p){
 req(Object.hasOwn(payloadFields,type),'Unknown event type');obj(p,payloadFields[type]);
 if(type==='release'){
  req(name(p.modelId)&&version(p.version)&&nullableHash(p.previous)&&label(p.title)&&digest(p.profileSha256),'Invalid release identity');
  packageShape(p.package);
 }else if(type==='study'){
  req(digest(p.release)&&[p.protocol,p.evidence,p.lock,p.report].every(x=>typeof x==='string'&&x.length<=1024*1024)&&array(p.packages,2,8),'Invalid study bundle');
  for(const c of p.packages){obj(c,['id','laws','lock']);req(name(c.id),'Invalid candidate id');packageShape({laws:c.laws,lock:c.lock});}
 }else if(type==='reproduction'){
  req(digest(p.release)&&digest(p.study)&&nullableHash(p.previous)&&digest(p.expectedResultSha256)&&nullableHash(p.actualResultSha256)&&nullableHash(p.actualReportSha256)&&digest(p.engineSourceSha256)&&label(p.runtime,500)&&label(p.notes,2000),'Invalid reproduction');
  req(['match','mismatch','unavailable'].includes(p.verdict),'Invalid reproduction verdict');
  req(p.verdict==='unavailable'?p.actualResultSha256===null&&p.actualReportSha256===null:
    digest(p.actualResultSha256)&&digest(p.actualReportSha256)&&(p.verdict==='match')===(p.actualResultSha256===p.expectedResultSha256),'Inconsistent reproduction verdict');
 }else{
  req(digest(p.release)&&digest(p.study)&&nullableHash(p.previous)&&['approve','request_changes','reject'].includes(p.verdict)&&label(p.reason,2000),'Invalid review');
  obj(p.checklist,['sourceInspected','methodInspected','scopeInspected','conflictFree']);
  req(Object.values(p.checklist).every(v=>typeof v==='boolean'),'Invalid review checklist');
  req(p.verdict!=='approve'||Object.values(p.checklist).every(Boolean),'Approval requires explicit affirmative checklist');
 }
}
function unsigned(e){return {api:e.api,domain:e.domain,type:e.type,author:e.author,payload:e.payload};}
export async function verifyAgoraEvent(event){
 obj(event,['api','domain','type','author','payload','id','signature']);
 req(event.api===AGORA_API&&event.domain===DOMAIN&&digest(event.id),'Invalid event domain or id');
 await publicCard(event.author);payloadShape(event.type,event.payload);
 const body=canonicalJSON(unsigned(event));req(body.length<=MAX_EVENT,'Event exceeds limit');
 req(await sha256JSON(unsigned(event))===event.id,'Event digest mismatch');
 const key=await cryptoApi().importKey('raw',bytes(event.author.publicKey,32),{name:'Ed25519'},false,['verify']);
 req(await cryptoApi().verify({name:'Ed25519'},key,bytes(event.signature,64),enc.encode(body)),'Invalid event signature');
 return event;
}
export async function signAgoraEvent(identity,type,payload){
 obj(identity,['public','privateKey']);await publicCard(identity.public);payloadShape(type,payload);
 const body={api:AGORA_API,domain:DOMAIN,type,author:identity.public,payload},canonical=canonicalJSON(body);
 req(canonical.length<=MAX_EVENT,'Event exceeds limit');
 const key=await cryptoApi().importKey('pkcs8',bytes(identity.privateKey),{name:'Ed25519'},false,['sign']);
 const event={...body,id:await sha256JSON(body),signature:b64(await cryptoApi().sign({name:'Ed25519'},key,enc.encode(canonical)))};
 // Also proves the supplied private key matches the public identity.
 return verifyAgoraEvent(event);
}
const sorted=xs=>[...xs].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
export async function mergeAgoraRegistries(...texts){
 req(texts.length>=1&&texts.length<=32,'Expected 1–32 registries');
 const map=new Map();let total=0;
 for(const text of texts){
  total+=typeof text==='string'?text.length:MAX_BUNDLE+1;req(total<=MAX_BUNDLE*2,'Registry merge input budget exceeded');
  const b=read(text,MAX_BUNDLE);obj(b,['api','events']);req(b.api===AGORA_API&&array(b.events,0,MAX_EVENTS),'Invalid registry limits');
  for(const e of b.events){
   await verifyAgoraEvent(e);
   const old=map.get(e.id);req(!old||canonicalJSON(old)===canonicalJSON(e),'Conflicting event encoding');map.set(e.id,e);
  }
 }
 const result={api:AGORA_API,events:sorted(map.values())};
 req(map.size<=MAX_EVENTS&&canonicalJSON(result).length<=MAX_BUNDLE,'Merged registry exceeds budget');return result;
}
export const emptyAgoraRegistry=()=>({api:AGORA_API,events:[]});
export async function appendAgoraEvent(registryText,event){
 return mergeAgoraRegistries(registryText,JSON.stringify({api:AGORA_API,events:[event]}));
}
export async function makeReleasePayload(modelId,ver,previous,title,laws,lockText=null){
 const profile=await loadNomosProfile(laws,lockText);
 const p={modelId,version:ver,previous,title,profileSha256:profile.sha256,package:{laws,lock:JSON.stringify(profile.lock)}};
 payloadShape('release',p);return p;
}
async function verifyRelease(e){
 const p=e.payload,profile=await loadNomosProfile(p.package.laws,p.package.lock);
 req(profile.sha256===p.profileSha256,'Release profile digest mismatch');return profile;
}
async function reportIntegrity(raw){
 const r=read(raw,1024*1024),{reportSha256,...receipt}=r;
 req(digest(reportSha256)&&await sha256JSON(receipt)===reportSha256,'Study report integrity mismatch');
 const {resultSha256,runtime,...science}=receipt;
 req(digest(resultSha256)&&await sha256JSON(science)===resultSha256,'Study scientific result digest mismatch');
 req(r.api===1&&r.engine==='0.5.0'&&label(runtime,500)&&r.lock&&digest(r.lock.engineSourceSha256)&&array(r.candidates,2,8)&&array(r.sources,1,16),'Invalid Empirica report');
 return r;
}
// Verify actual execution independently of report assertions. Refuse an
// unavailable exact source build rather than treating it as falsification.
async function replayStudy(study,release,sourceSha,runtime){
 req(study.type==='study'&&release.type==='release'&&study.payload.release===release.id,'Study target mismatch');
 const p=study.payload,original=await reportIntegrity(p.report);
 req(original.lock.engineSourceSha256===sourceSha,'Pinned Empirica implementation unavailable');
 const candidate=original.candidates.filter(c=>c.profileSha256===release.payload.profileSha256);
 req(candidate.length===1,'Release profile not uniquely present in study');
 const actual=await runEmpiricaStudy(p.protocol,p.evidence,p.packages,p.lock,sourceSha,runtime);
 return {original,actual,match:actual.resultSha256===original.resultSha256,candidate:candidate[0]};
}
export async function createAgoraStudyPayload(release,protocol,evidence,packages,lock,report,sourceSha,runtime){
 await verifyAgoraEvent(release);req(release.type==='release','Expected release event');await verifyRelease(release);
 const p={release:release.id,protocol,evidence,packages,lock,report};payloadShape('study',p);
 const result=await replayStudy({type:'study',payload:p},release,sourceSha,runtime);
 req(result.match,'Study report did not reproduce');return p;
}
export async function reproduceAgoraStudy(study,release,sourceSha,runtime,previous=null){
 await verifyAgoraEvent(study);await verifyAgoraEvent(release);await verifyRelease(release);
 req(study.type==='study'&&study.payload.release===release.id,'Study target mismatch');
 const original=await reportIntegrity(study.payload.report);let verdict,actual=null,notes;
 try{
  const r=await replayStudy(study,release,sourceSha,runtime);actual=r.actual;verdict=r.match?'match':'mismatch';
  notes=r.match?'Pinned scientific result reproduced exactly.':'Scientific result differs on this execution.';
 }catch(e){verdict='unavailable';notes=String(e?.message??e).slice(0,2000);}
 const p={release:release.id,study:study.id,previous,expectedResultSha256:original.resultSha256,actualResultSha256:actual?.resultSha256??null,
  actualReportSha256:actual?.reportSha256??null,engineSourceSha256:sourceSha,runtime,verdict,notes};
 payloadShape('reproduction',p);return p;
}
function policyFrom(raw){
 const p=read(raw,128*1024);obj(p,['api','id','title','trusted','minReviews','minReproductions','allowedSourceKinds']);
 req(p.api===AGORA_API&&name(p.id)&&label(p.title)&&array(p.trusted,0,64)&&Number.isInteger(p.minReviews)&&p.minReviews>=1&&p.minReviews<=8&&Number.isInteger(p.minReproductions)&&p.minReproductions>=1&&p.minReproductions<=8&&array(p.allowedSourceKinds,1,4),'Invalid policy');
 const kinds=['analytic','manufactured','empirical','simulation'];
 req(new Set(p.allowedSourceKinds).size===p.allowedSourceKinds.length&&p.allowedSourceKinds.every(x=>kinds.includes(x)),'Invalid evidence kinds');
 const roles=new Map();
 for(const t of p.trusted){
  obj(t,['keyId','label','roles']);req(digest(t.keyId)&&label(t.label)&&array(t.roles,1,3)&&new Set(t.roles).size===t.roles.length&&t.roles.every(r=>['review','reproduce','evidence'].includes(r))&&!roles.has(t.keyId),'Invalid or duplicate trusted key');
  roles.set(t.keyId,new Set(t.roles));
 }
 return {p,roles};
}
const keyOf=e=>e.author.keyId;
const target=e=>e.payload.release+':'+e.payload.study;
// Do not choose a winner for equivocation. Only an unbroken, single-root,
// single-head signed successor chain is eligible. No wall-clock consensus.
function chain(events){
 if(!events.length)return {status:'empty',head:null};
 const map=new Map(events.map(e=>[e.id,e])),roots=events.filter(e=>e.payload.previous===null),children=new Map();
 for(const e of events){
  const prev=e.payload.previous;if(prev===null)continue;
  if(!map.has(prev))return {status:'incomplete',head:null};
  if(children.has(prev))return {status:'conflict',head:null};
  children.set(prev,e);
 }
 if(roots.length!==1)return {status:'conflict',head:null};
 let head=roots[0],visited=new Set([head.id]);while(children.has(head.id)){
  head=children.get(head.id);if(visited.has(head.id))return {status:'conflict',head:null};visited.add(head.id);
 }
 if(visited.size!==events.length)return {status:'conflict',head:null};
 return {status:'resolved',head};
}
function higher(a,b){const A=a.split('.').map(Number),B=b.split('.').map(Number);for(let i=0;i<3;i++){if(A[i]!==B[i])return A[i]>B[i];}return false;}
function group(events,fn){const m=new Map();for(const e of events){const k=fn(e);if(!m.has(k))m.set(k,[]);m.get(k).push(e);}return m;}
const namespace=e=>keyOf(e)+':'+e.payload.modelId;
export async function evaluateAgoraRegistry(registryText,policyText,sourceSha,runtime,agoraSourceSha256=null){
 req(digest(sourceSha)&&label(runtime,500)&&nullableHash(agoraSourceSha256),'Expected implementation and runtime identity');
 const registry=await mergeAgoraRegistries(registryText),{p,roles}=policyFrom(policyText),events=registry.events;
 const trust=(e,role)=>roles.get(keyOf(e))?.has(role)===true;
 const releases=events.filter(e=>e.type==='release'),studies=events.filter(e=>e.type==='study'),attestations=events.filter(e=>e.type==='review'||e.type==='reproduction');
 req(releases.length<=64&&studies.length<=12,'Registry evaluation budget exceeded');
 const invalid=new Map();for(const r of releases)try{await verifyRelease(r);}catch(e){invalid.set(r.id,String(e.message).slice(0,300));}
 const lineages=new Map();
 for(const [ns,rs] of group(releases,namespace)){
  const c=chain(rs),map=new Map(rs.map(r=>[r.id,r]));
  const bad=rs.some(r=>invalid.has(r.id)||(r.payload.previous!==null&&map.has(r.payload.previous)&&!higher(r.payload.version,map.get(r.payload.previous).payload.version)));
  lineages.set(ns,{status:bad?'conflict':c.status,latest:bad?null:c.head?.id??null,versions:sorted(rs).map(r=>({release:r.id,version:r.payload.version,profileSha256:r.payload.profileSha256}))});
 }
 const knownReleases=new Set(releases.map(r=>r.id)),knownStudies=new Map(studies.map(s=>[s.id,s]));
 const orphans=events.filter(e=>e.type==='study'?!knownReleases.has(e.payload.release):['review','reproduction'].includes(e.type)?!knownReleases.has(e.payload.release)||(!knownStudies.has(e.payload.study)||knownStudies.get(e.payload.study).payload.release!==e.payload.release):false).map(e=>e.id);
 const releaseResults=[];
 for(const r of releases){
  const lineage=lineages.get(namespace(r)),studyResults=[],eligible=studies.filter(s=>s.payload.release===r.id);
  let accepted=false,blocked=false;
  for(const s of eligible){
   const row={study:s.id,curator:keyOf(s),status:'untrusted_evidence',candidateStatus:null,sourceKinds:[],approvedKeys:[],reproducedKeys:[],blockers:[],reviews:[],reproductions:[]};
   if(!trust(s,'evidence')||keyOf(s)===keyOf(r)){studyResults.push(row);continue;}
   try{
    if(invalid.has(r.id))throw Error('Invalid model release');
    const result=await replayStudy(s,r,sourceSha,runtime);
    req(result.match,'Study scientific result does not reproduce');
    row.sourceKinds=[...new Set(result.original.sources.map(x=>x.kind))].sort();row.candidateStatus=result.candidate.status;
    row.expectedResultSha256=result.original.resultSha256;
    if(!row.sourceKinds.every(k=>p.allowedSourceKinds.includes(k))){row.status='evidence_kind_excluded';studyResults.push(row);continue;}
    // Model author AND evidence curator excluded from peer counts. Keys are
    // not persons; the local trust policy must establish human independence.
    const related=attestations.filter(a=>target(a)===r.id+':'+s.id&&keyOf(a)!==keyOf(r)&&keyOf(a)!==keyOf(s));
    for(const type of ['review','reproduction']){
     const role=type==='review'?'review':'reproduce';
     for(const [key,list] of group(related.filter(a=>a.type===type&&trust(a,role)),keyOf)){
      const c=chain(list),dest=type==='review'?row.reviews:row.reproductions;
      dest.push({keyId:key,chain:c.status,head:c.head?.id??null,verdict:c.head?.payload.verdict??null});
      if(c.status!=='resolved'){row.blockers.push(type+' chain '+c.status+': '+key);continue;}
      const a=c.head,ap=a.payload;
      // An explicit unresolved negative peer review is a local policy veto.
      if(type==='review'){
       if(ap.verdict==='approve')row.approvedKeys.push(key);else row.blockers.push('Unresolved review '+ap.verdict+': '+key);
      }else{
       if(ap.expectedResultSha256!==result.original.resultSha256||ap.engineSourceSha256!==sourceSha){
        row.blockers.push('Reproduction targets different result/build: '+key);continue;
       }
       if(ap.verdict==='match')row.reproducedKeys.push(key);
       else if(ap.verdict==='mismatch')row.blockers.push('Unresolved reproduction mismatch: '+key);
      }
     }
    }
    row.approvedKeys.sort();row.reproducedKeys.sort();row.blockers.sort();
    // Disjoint allocation of qualifying keys across both thresholds.
    const union=new Set([...row.approvedKeys,...row.reproducedKeys]);
    const quorum=row.approvedKeys.length>=p.minReviews&&row.reproducedKeys.length>=p.minReproductions&&union.size>=p.minReviews+p.minReproductions;
    row.quorum=quorum;
    if(row.candidateStatus==='rejected_by_study'){row.status='contradictory_evidence';blocked=true;}
    else if(row.blockers.length){row.status='peer_blocked';blocked=true;}
    else if(row.candidateStatus==='compatible_with_study'&&quorum){row.status='qualified';accepted=true;}
    else row.status='pending_evidence_or_peers';
   }catch(e){row.status='unverified_study';row.error=String(e?.message??e).slice(0,500);}
   studyResults.push(row);
  }
  const disposition=lineage.status!=='resolved'?'lineage_'+lineage.status:invalid.has(r.id)?'invalid_release':
   blocked?'blocked_under_policy':accepted?'accepted_under_policy':'pending_under_policy';
  releaseResults.push({release:r.id,namespace:namespace(r),modelId:r.payload.modelId,version:r.payload.version,title:r.payload.title,profileSha256:r.payload.profileSha256,
   lineageStatus:lineage.status,latest:lineage.latest===r.id,disposition,studies:studyResults});
 }
 const result={api:AGORA_API,engine:AGORA_ENGINE,empiricaBase:EMPIRICA_BASE,registrySha256:await sha256JSON(registry),policySha256:await sha256JSON(p),engineSourceSha256:sourceSha,agoraSourceSha256,runtime,
  policy:p.id,policyDefinition:p,eventCount:events.length,orphanEvents:orphans,lineages:[...lineages].map(([namespace,l])=>{
   const accepted=releaseResults.filter(r=>r.namespace===namespace&&r.disposition==='accepted_under_policy').sort((a,b)=>higher(a.version,b.version)?-1:higher(b.version,a.version)?1:0);
   return {namespace,...l,latestAccepted:l.status==='resolved'?accepted[0]?.release??null:null};
  }),releases:releaseResults,
  assurance:'Local policy disposition from signed key claims and verified computation. Not human identity, scientific certification, global consensus or proof of independent labor.'};
 return {...result,decisionSha256:await sha256JSON(result)};
}
export async function validateAgoraPublicIdentity(card){return publicCard(card);}
export async function verifyAgoraDecision(decisionText,registryText,policyText,sourceSha,runtime,agoraSourceSha256=null){
 const receipt=read(decisionText,MAX_BUNDLE),{decisionSha256,...body}=receipt;
 req(digest(decisionSha256)&&await sha256JSON(body)===decisionSha256,'Governance decision digest mismatch');
 const current=await evaluateAgoraRegistry(registryText,policyText,sourceSha,runtime,agoraSourceSha256);
 return {matched:canonicalJSON(current)===canonicalJSON(receipt),expectedDecisionSha256:decisionSha256,actualDecisionSha256:current.decisionSha256};
}
