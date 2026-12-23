// Offline contributor CLI. No private key is embedded in a registry or demo.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha256JSON} from '../src/nomos.mjs';
import {sha256Text,runEmpiricaStudy} from '../src/empirica.mjs';
import {generateAgoraIdentity,signAgoraEvent,verifyAgoraEvent,mergeAgoraRegistries,emptyAgoraRegistry,appendAgoraEvent,makeReleasePayload,createAgoraStudyPayload,reproduceAgoraStudy,evaluateAgoraRegistry,validateAgoraPublicIdentity,verifyAgoraDecision} from '../agora/index.mjs';
const root=await fs.realpath(fileURLToPath(new URL('..',import.meta.url)));
const runtime='Node '+process.version+' / V8 '+process.versions.v8+' / '+process.platform+' '+process.arch;
const json=x=>JSON.stringify(x,null,2);
const emit=x=>console.log(json(x));
async function read(p,max=16*1024*1024){
 const info=await fs.stat(p);if(!info.isFile()||info.size>max)throw Error('Invalid or oversized input file: '+p);return fs.readFile(p,'utf8');
}
async function contained(p){const real=await fs.realpath(path.resolve(root,p));if(real!==root&&!real.startsWith(root+path.sep))throw Error('Study/model input outside repository');return read(real,2*1024*1024);}
async function fingerprint(files){return sha256JSON(await Promise.all(files.sort().map(async p=>({path:p,sha256:await sha256Text(await contained(p))}))));}
async function sourceHash(){return fingerprint((await fs.readdir(path.join(root,'src'))).filter(f=>f.endsWith('.mjs')).map(f=>'src/'+f).concat('tools/empirica.mjs'));}
async function agoraHash(){return fingerprint(['agora/index.mjs','tools/agora.mjs']);}
async function registry(p){return mergeAgoraRegistries(await read(p));}
function find(r,id,type){const e=r.events.find(e=>e.id===id&&e.type===type);if(!e)throw Error('Unknown '+type+' event: '+id);return e;}
async function identity(p){return JSON.parse(await read(p,16*1024));}
async function studyInputs(dir,report){
 const protocol=await contained(path.join(dir,'protocol.json')),evidence=await contained(path.join(dir,'evidence.json')),lock=await contained(path.join(dir,'study.lock.json'));
 const entries=JSON.parse(await contained(path.join(dir,'candidates.json')));
 if(!Array.isArray(entries)||entries.length>8)throw Error('Invalid candidate file map');
 const packages=await Promise.all(entries.map(async x=>{if(!Array.isArray(x.laws)||x.laws.length>16)throw Error('Invalid candidate package');return {id:x.id,laws:await Promise.all(x.laws.map(contained)),lock:await contained(x.lock)};}));
 return {protocol,evidence,packages,lock,report:await contained(report)};
}
async function studyPayload(release,dir,report){
 const x=await studyInputs(dir,report);
 return createAgoraStudyPayload(release,x.protocol,x.evidence,x.packages,x.lock,x.report,await sourceHash(),runtime);
}
function makePolicy(curator,reviewers,reproducer){
 return {api:1,id:'research-reviews',title:'Research-only model acceptance',minReviews:2,minReproductions:1,allowedSourceKinds:['analytic','manufactured','empirical'],
  trusted:[{keyId:curator.keyId,label:'Evidence curator',roles:['evidence']},...reviewers.map((k,i)=>({keyId:k.keyId,label:'Reviewer '+(i+1),roles:['review']})),{keyId:reproducer.keyId,label:'Reproducer',roles:['reproduce']}]};
}
async function demo(){
 const [author,curator,a,b,rep]=await Promise.all(Array.from({length:5},generateAgoraIdentity));
 const laws=[await contained('models/energy-diffusion.json')];
 const release=await signAgoraEvent(author,'release',await makeReleasePayload('energy-diffusion','1.0.0',null,'Internal-energy density diffusion',laws,await contained('models/energy-profile.lock.json')));
 const input=await studyInputs('studies/diffusion','results/empirica-diffusion.json'),src=await sourceHash();
 const fresh=await runEmpiricaStudy(input.protocol,input.evidence,input.packages,input.lock,src,runtime);
 const study=await signAgoraEvent(curator,'study',await createAgoraStudyPayload(release,input.protocol,input.evidence,input.packages,input.lock,JSON.stringify(fresh),src,runtime));
 const reproduction=await signAgoraEvent(rep,'reproduction',await reproduceAgoraStudy(study,release,await sourceHash(),runtime));
 const reviewPayload={release:release.id,study:study.id,previous:null,verdict:'approve',
  reason:'DEMO ONLY: simulated checklist attestation of synthetic analytic reference, scope and method; no independent humans participated.',
  checklist:{sourceInspected:true,methodInspected:true,scopeInspected:true,conflictFree:true}};
 const [ra,rb]=await Promise.all([signAgoraEvent(a,'review',reviewPayload),signAgoraEvent(b,'review',reviewPayload)]);
 // Each simulated participant exports their own event-only bundle.
 const bundles=[release,study,reproduction,ra,rb].map(e=>JSON.stringify({api:1,events:[e]}));
 const merged=await mergeAgoraRegistries(...bundles),policy=makePolicy(curator.public,[a.public,b.public],rep.public);
 const decision=await evaluateAgoraRegistry(JSON.stringify(merged),JSON.stringify(policy),await sourceHash(),runtime,await agoraHash());
 return {notice:'Synthetic local demonstration: five distinct generated keys, one executing process, no independent human review.',registry:merged,policy,decision,
  publicIdentities:{author:author.public,curator:curator.public,reviewer1:a.public,reviewer2:b.public,reproducer:rep.public}};
}
const usage=`Agora — append-only, signed model library (offline)
  node tools/agora.mjs demo
  node tools/agora.mjs keygen PRIVATE_DIRECTORY
  node tools/agora.mjs init
  node tools/agora.mjs publish REGISTRY PRIVATE_JSON RELEASE_SPEC
  node tools/agora.mjs study REGISTRY PRIVATE_JSON RELEASE_ID STUDY_DIR REPORT_PATH
  node tools/agora.mjs reproduce REGISTRY PRIVATE_JSON STUDY_ID [PREVIOUS_ATTESTATION_ID]
  node tools/agora.mjs review REGISTRY PRIVATE_JSON REVIEW_SPEC
  node tools/agora.mjs merge REGISTRY [REGISTRY ...]
  node tools/agora.mjs list REGISTRY
  node tools/agora.mjs policy CURATOR_PUBLIC REVIEWER1_PUBLIC REVIEWER2_PUBLIC REPRODUCER_PUBLIC
  node tools/agora.mjs status REGISTRY POLICY [--json]
  node tools/agora.mjs verify REGISTRY POLICY DECISION_JSON

Commands print a NEW registry/report to stdout. Redirect to a different file.
Keygen alone writes private.json (0600, exclusive) and public.json.
Only exchange the public identity and registry, never private.json.
Read AGORA.md for examples and explicit trust assumptions.`;
try{
 const [cmd,...args]=process.argv.slice(2);
 if(!cmd||cmd==='help'||cmd==='--help'){console.log(usage);}
 else if(cmd==='demo'){emit(await demo());}
 else if(cmd==='init'){emit(emptyAgoraRegistry());}
 else if(cmd==='keygen'){
  if(args.length!==1)throw Error('keygen requires a new directory');
  await fs.mkdir(args[0],{mode:0o700});
  const k=await generateAgoraIdentity();
  await fs.writeFile(path.join(args[0],'private.json'),json(k)+'\n',{mode:0o600,flag:'wx'});
  await fs.writeFile(path.join(args[0],'public.json'),json(k.public)+'\n',{mode:0o644,flag:'wx'});
  // Never print the private key.
  emit(k.public);
 }else if(cmd==='merge'){emit(await mergeAgoraRegistries(...await Promise.all(args.map(p=>read(p)))));}
 else if(cmd==='list'){
  const r=await registry(args[0]);emit(r.events.map(e=>({id:e.id,type:e.type,signer:e.author.keyId,...(e.type==='release'?{modelId:e.payload.modelId,version:e.payload.version,profileSha256:e.payload.profileSha256}:{release:e.payload.release,study:e.payload.study??null,verdict:e.payload.verdict??null})})));
 }else if(cmd==='policy'){
  if(args.length!==4)throw Error('policy requires four distinct public identity cards');
  const cards=await Promise.all(args.map(async p=>JSON.parse(await read(p,16*1024))));
  await Promise.all(cards.map(validateAgoraPublicIdentity));if(new Set(cards.map(c=>c.keyId)).size!==4)throw Error('Invalid or duplicate public identities');
  emit(makePolicy(cards[0],cards.slice(1,3),cards[3]));
 }else if(cmd==='verify'){
  const result=await verifyAgoraDecision(await read(args[2]),await read(args[0]),await read(args[1]),await sourceHash(),runtime,await agoraHash());emit(result);if(!result.matched)process.exitCode=1;
 }else if(cmd==='status'){
  const r=await registry(args[0]),decision=await evaluateAgoraRegistry(JSON.stringify(r),await read(args[1]),await sourceHash(),runtime,await agoraHash());
  if(args.includes('--json'))emit(decision);
  else {
   console.log('Policy: '+decision.policy+' | '+decision.eventCount+' signed events\nPolicy SHA-256: '+decision.policySha256);
   for(const x of decision.releases){console.log('\n'+x.modelId+' '+x.version+' — '+x.disposition+'\n  release: '+x.release+'\n  profile: '+x.profileSha256);
    for(const s of x.studies){console.log('  study '+s.study+'\n    '+s.status+' | '+(s.candidateStatus??'not evaluated')+' | approvals '+s.approvedKeys.length+' | reproductions '+s.reproducedKeys.length);for(const z of s.blockers)console.log('    BLOCK: '+z);if(s.error)console.log('    '+s.error);}
   }
   if(decision.orphanEvents.length)console.log('\nMissing or incompatible references: '+decision.orphanEvents.join(', '));
   console.log('\n'+decision.assurance+'\nDecision SHA-256: '+decision.decisionSha256);
  }
 }else if(['publish','study','reproduce','review'].includes(cmd)){
  const [registryPath,identityPath,...rest]=args,r=await registry(registryPath),k=await identity(identityPath);
  let type,p;
  if(cmd==='publish'){
   const spec=JSON.parse(await read(rest[0],128*1024));if(!Array.isArray(spec.laws)||spec.laws.length>16)throw Error('Invalid release specification');
   const previous=spec.previous??null;if(previous!==null){const old=find(r,previous,'release');if(old.author.keyId!==k.public.keyId||old.payload.modelId!==spec.modelId)throw Error('Version predecessor must belong to same model author');}
   p=await makeReleasePayload(spec.modelId,spec.version,previous,spec.title,await Promise.all(spec.laws.map(contained)),spec.lock?await contained(spec.lock):null);type='release';
  }else if(cmd==='study'){
   const release=find(r,rest[0],'release');p=await studyPayload(release,rest[1],rest[2]);type='study';
  }else if(cmd==='reproduce'){
   const s=find(r,rest[0],'study'),release=find(r,s.payload.release,'release');p=await reproduceAgoraStudy(s,release,await sourceHash(),runtime,rest[1]??null);type='reproduction';
  }else{
   p=JSON.parse(await read(rest[0],128*1024));const release=find(r,p.release,'release'),s=find(r,p.study,'study');if(s.payload.release!==release.id)throw Error('Review target mismatch');type='review';
  }
  const e=await signAgoraEvent(k,type,p);emit(await appendAgoraEvent(JSON.stringify(r),e));
 }else throw Error('Unknown command: '+cmd+'\n'+usage);
}catch(e){console.error('Rejected: '+e.message);process.exitCode=2;}
