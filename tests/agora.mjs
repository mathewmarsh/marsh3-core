import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {runEmpiricaStudy} from '../src/empirica.mjs';
import {sha256JSON} from '../src/nomos.mjs';
import {generateAgoraIdentity,validateAgoraPublicIdentity,makeReleasePayload,signAgoraEvent,verifyAgoraEvent,mergeAgoraRegistries,appendAgoraEvent,emptyAgoraRegistry,createAgoraStudyPayload,reproduceAgoraStudy,evaluateAgoraRegistry,verifyAgoraDecision} from '../agora/index.mjs';
const root=new URL('../',import.meta.url),read=p=>fs.readFile(new URL(p,root),'utf8'),dir='studies/diffusion/';
const [protocol,evidence,studyLock,files]=await Promise.all([read(dir+'protocol.json'),read(dir+'evidence.json'),read(dir+'study.lock.json'),read(dir+'candidates.json')]);
const packages=await Promise.all(JSON.parse(files).map(async p=>({id:p.id,laws:await Promise.all(p.laws.map(read)),lock:await read(p.lock)})));
const source=JSON.parse(studyLock).engineSourceSha256,runtime='test-runtime';
const report=JSON.stringify(await runEmpiricaStudy(protocol,evidence,packages,studyLock,source,runtime));
const [author,curator,a,b,rep,outsider]=await Promise.all(Array.from({length:6},generateAgoraIdentity));
const release=await signAgoraEvent(author,'release',await makeReleasePayload('energy-diffusion','1.0.0',null,'Energy diffusion',packages[0].laws,packages[0].lock));
const study=await signAgoraEvent(curator,'study',await createAgoraStudyPayload(release,protocol,evidence,packages,studyLock,report,source,runtime));
const approved={sourceInspected:true,methodInspected:true,scopeInspected:true,conflictFree:true};
const review=(identity,verdict='approve',previous=null,overrides={})=>signAgoraEvent(identity,'review',{release:release.id,study:study.id,previous,verdict,reason:'Automated fixture, not actual peer review',checklist:approved,...overrides});
const [ra,rb]=await Promise.all([review(a),review(b)]),reproduction=await reproduceAgoraStudy(study,release,source,runtime),rr=await signAgoraEvent(rep,'reproduction',reproduction);
const policy={api:1,id:'test-research-policy',title:'Synthetic research policy',minReviews:2,minReproductions:1,allowedSourceKinds:['analytic','manufactured'],trusted:[
 {keyId:curator.public.keyId,label:'curator',roles:['evidence']},{keyId:a.public.keyId,label:'reviewer A',roles:['review']},{keyId:b.public.keyId,label:'reviewer B',roles:['review']},{keyId:rep.public.keyId,label:'reproducer',roles:['reproduce']}]};
const full=[release,study,ra,rb,rr];
const bundle=events=>JSON.stringify({api:1,events});
const evaluate=(ev=full,p=policy,sha=source)=>evaluateAgoraRegistry(bundle(ev),JSON.stringify(p),sha,runtime);
const row=x=>x.releases.find(r=>r.release===release.id);
const clone=x=>structuredClone(x);
const change=(x,fn)=>{let y=clone(x);fn(y);return y;};
let n=0;async function test(name,fn){await fn();console.log('PASS '+name);n++;}
await test('Ed25519 signs exact canonical event and exposes only public key',async()=>{
 assert.equal((await verifyAgoraEvent(release)).id,release.id);assert.equal(new Set([author,curator,a,b,rep,outsider].map(k=>k.public.keyId)).size,6);
 assert.ok(!JSON.stringify(release).includes(author.privateKey));await validateAgoraPublicIdentity(author.public);
});
await test('Payload, event domain, signature and public key tampering rejected',async()=>{
 for(const e of [change(release,e=>e.payload.title='changed'),change(release,e=>e.domain='other'),change(release,e=>e.signature=rr.signature),change(release,e=>e.author=curator.public)])await assert.rejects(verifyAgoraEvent(e));
 await assert.rejects(validateAgoraPublicIdentity({...author.public,keyId:'0'.repeat(64)}),/fingerprint/);
});
await test('Mismatched private and public keys cannot issue a valid attestation',async()=>{
 await assert.rejects(signAgoraEvent({public:a.public,privateKey:b.privateKey},'review',ra.payload),/signature/);
});
await test('Merge is commutative, idempotent and deduplicates standalone signed fragments',async()=>{
 const inputs=full.map(e=>bundle([e]));
 const x=await mergeAgoraRegistries(...inputs),y=await mergeAgoraRegistries(...inputs.reverse(),bundle(full));
 assert.deepEqual(x,y);assert.equal(x.events.length,5);assert.equal((await appendAgoraEvent(bundle(full),ra)).events.length,5);
});
await test('Tampered registry is rejected before any governance evaluation',async()=>{
 const bad=change(ra,e=>e.payload.reason='forged');await assert.rejects(mergeAgoraRegistries(bundle([release,bad])),/digest mismatch/);
});
await test('Incomplete fragments survive merge but cannot authorize a model',async()=>{
 const d=await evaluate([ra,rr]);assert.equal(d.releases.length,0);assert.equal(d.orphanEvents.length,2);
 const x=await evaluate([release,study,ra]);assert.equal(row(x).disposition,'pending_under_policy');
});
await test('Pinned study is actually replayed and distinct trusted peers satisfy quorum',async()=>{
 const d=await evaluate();assert.equal(row(d).disposition,'accepted_under_policy');
 const s=row(d).studies[0];assert.equal(s.approvedKeys.length,2);assert.equal(s.reproducedKeys.length,1);assert.equal(s.candidateStatus,'compatible_with_study');
 assert.equal(reproduction.actualResultSha256,JSON.parse(report).resultSha256);assert.equal(reproduction.verdict,'match');
});
await test('Author and curator cannot certify their own work even if locally trusted for peer roles',async()=>{
 const p=change(policy,x=>{x.trusted.push({keyId:author.public.keyId,label:'author',roles:['review','reproduce']});x.trusted[0].roles.push('review','reproduce');});
 const aa=await review(author),cc=await review(curator),claimed=await signAgoraEvent(author,'reproduction',reproduction);
 const d=await evaluate([release,study,aa,cc,claimed],p);assert.equal(row(d).disposition,'pending_under_policy');assert.deepEqual(row(d).studies[0].approvedKeys,[]);assert.deepEqual(row(d).studies[0].reproducedKeys,[]);
});
await test('One trusted key cannot occupy both approval and reproduction quorum seats',async()=>{
 const p=change(policy,x=>x.trusted[1].roles.push('reproduce')),shared=await signAgoraEvent(a,'reproduction',reproduction);
 const d=await evaluate([release,study,ra,rb,shared],p);assert.equal(row(d).disposition,'pending_under_policy');assert.equal(row(d).studies[0].quorum,false);
});
await test('Untrusted reviewer is retained but does not count toward acceptance',async()=>{
 const q=await review(outsider);assert.equal(row(await evaluate([release,study,ra,rr,q])).disposition,'pending_under_policy');
});
await test('Evidence curator must be trusted and distinct from model author',async()=>{
 const untrusted=await signAgoraEvent(outsider,'study',study.payload),own=await signAgoraEvent(author,'study',study.payload);
 const p=change(policy,x=>x.trusted.push({keyId:author.public.keyId,label:'author',roles:['evidence']}));
 for(const s of [untrusted,own]){const d=await evaluate([release,s],p);assert.equal(row(d).disposition,'pending_under_policy');assert.equal(row(d).studies[0].status,'untrusted_evidence');}
});
await test('Research-only synthetic evidence cannot satisfy an empirical-only policy',async()=>{
 const p=change(policy,x=>x.allowedSourceKinds=['empirical']);const d=await evaluate(full,p);
 assert.equal(row(d).disposition,'pending_under_policy');assert.equal(row(d).studies[0].status,'evidence_kind_excluded');
});
await test('Different source build is unavailable, not falsified or approved',async()=>{
 const d=await evaluate(full,policy,'1'.repeat(64));assert.equal(row(d).studies[0].status,'unverified_study');
 assert.equal(row(d).disposition,'pending_under_policy');const r=await reproduceAgoraStudy(study,release,'1'.repeat(64),runtime);assert.equal(r.verdict,'unavailable');
});
await test('Rehashed forged report is caught by actual rerun even with valid curator signature',async()=>{
 const forged=JSON.parse(report);forged.candidates[0].status='rejected_by_study';const {reportSha256,resultSha256,runtime:rt,...body}=forged;
 forged.resultSha256=await sha256JSON(body);delete forged.reportSha256;forged.reportSha256=await sha256JSON(forged);
 const s=await signAgoraEvent(curator,'study',{...study.payload,report:JSON.stringify(forged)});
 const d=await evaluate([release,s]);assert.equal(row(d).studies[0].status,'unverified_study');assert.equal(row(d).disposition,'pending_under_policy');
});
await test('Review approval requires affirmative scope, source, method and conflict checklist',async()=>{
 await assert.rejects(review(a,'approve',null,{checklist:{...approved,conflictFree:false}}),/Approval requires/);
});
await test('Trusted rejection blocks even when positive quorum otherwise exists',async()=>{
 const rejection=await review(a,'reject',ra.id),d=await evaluate([...full,rejection]);
 assert.equal(row(d).disposition,'blocked_under_policy');assert.ok(row(d).studies[0].blockers.some(x=>x.includes('reject')));
});
await test('Superseding review explicitly resolves prior rejection; old negative event remains',async()=>{
 const rejection=await review(a,'request_changes',ra.id),resolved=await review(a,'approve',rejection.id);
 const d=await evaluate([...full,rejection,resolved]);assert.equal(row(d).disposition,'accepted_under_policy');assert.equal(d.eventCount,7);
});
await test('Missing review predecessor prevents acceptance; signed history fork is not resolved by sorting',async()=>{
 const successor=await review(a,'approve',ra.id,{reason:'new review'});
 const d=await evaluate([release,study,successor,rb,rr]);assert.equal(row(d).disposition,'blocked_under_policy');
 const sibling=await review(a,'reject',ra.id);const fork=await evaluate([...full,successor,sibling]);assert.equal(row(fork).disposition,'blocked_under_policy');
 assert.ok(row(fork).studies[0].blockers.some(x=>x.includes('chain conflict')));
});
await test('Unresolved reproduction mismatch vetoes until same key signs a successor',async()=>{
 const mismatch=await signAgoraEvent(rep,'reproduction',{...reproduction,previous:rr.id,actualResultSha256:'1'.repeat(64),verdict:'mismatch',notes:'Synthetic counterclaim'});
 assert.equal(row(await evaluate([...full,mismatch])).disposition,'blocked_under_policy');
 const restored=await signAgoraEvent(rep,'reproduction',{...reproduction,previous:mismatch.id});
 assert.equal(row(await evaluate([...full,mismatch,restored])).disposition,'accepted_under_policy');
});
await test('A reproduction receipt cannot target a different scientific result or claim inconsistent equality',async()=>{
 await assert.rejects(signAgoraEvent(rep,'reproduction',{...reproduction,verdict:'mismatch'}),/Inconsistent/);
 const wrong=await signAgoraEvent(rep,'reproduction',{...reproduction,expectedResultSha256:'1'.repeat(64),actualResultSha256:'1'.repeat(64)});
 assert.equal(row(await evaluate([release,study,ra,rb,wrong])).disposition,'blocked_under_policy');
});
await test('New versions retain historic library entry but do not inherit prior scientific acceptance',async()=>{
 const x=await signAgoraEvent(author,'release',await makeReleasePayload('energy-diffusion','1.1.0',release.id,'Energy diffusion next version',packages[0].laws,packages[0].lock));
 const d=await evaluate([...full,x]);assert.equal(row(d).disposition,'accepted_under_policy');assert.equal(d.releases.find(r=>r.release===x.id).disposition,'pending_under_policy');
 assert.equal(d.lineages[0].latest,x.id);assert.equal(d.lineages[0].latestAccepted,release.id);
});
await test('Duplicate/forked versions and missing ancestry are quarantined',async()=>{
 const x=await signAgoraEvent(author,'release',await makeReleasePayload('energy-diffusion','1.1.0',release.id,'Branch A',packages[0].laws,packages[0].lock));
 const y=await signAgoraEvent(author,'release',await makeReleasePayload('energy-diffusion','1.1.0',release.id,'Branch B',packages[0].laws,packages[0].lock));
 assert.equal(row(await evaluate([...full,x,y])).disposition,'lineage_conflict');assert.equal((await evaluate([x])).releases[0].disposition,'lineage_incomplete');
});
await test('Unrelated authors may publish same model name without overriding original namespace',async()=>{
 const x=await signAgoraEvent(outsider,'release',release.payload),d=await evaluate([...full,x]);assert.equal(row(d).disposition,'accepted_under_policy');assert.equal(d.lineages.length,2);
});
await test('Verified contradictory study blocks a nonmatching physical hypothesis without popularity vote',async()=>{
 const x=await signAgoraEvent(author,'release',await makeReleasePayload('faster-diffusion','1.0.0',null,'Faster closure',packages[1].laws,packages[1].lock));
 const p=await createAgoraStudyPayload(x,protocol,evidence,packages,studyLock,report,source,runtime);
 const s=await signAgoraEvent(curator,'study',p);const d=await evaluate([x,s]);assert.equal(d.releases[0].disposition,'blocked_under_policy');assert.equal(d.releases[0].studies[0].candidateStatus,'rejected_by_study');
});
await test('A valid signature does not validate the release profile digest',async()=>{
 const x=await signAgoraEvent(author,'release',{...release.payload,profileSha256:'0'.repeat(64)}),d=await evaluate([x]);assert.equal(d.releases[0].disposition,'lineage_conflict');
});
await test('Policy revocation is local, versioned by digest and does not erase historical events',async()=>{
 const before=await evaluate(),p=change(policy,x=>x.trusted=x.trusted.filter(t=>t.keyId!==a.public.keyId)),after=await evaluate(full,p);
 assert.notEqual(before.policySha256,after.policySha256);assert.equal(before.registrySha256,after.registrySha256);assert.equal(row(after).disposition,'pending_under_policy');
 await assert.rejects(evaluate(full,change(policy,x=>x.minReviews=0)),/Invalid policy/);
});
await test('Governance decision receipt is reproducible and tampering is detectable',async()=>{
 const d=await evaluate(),x=await verifyAgoraDecision(JSON.stringify(d),bundle([...full].reverse()),JSON.stringify(policy),source,runtime);assert.equal(x.matched,true);
 const bad=change(d,x=>x.releases[0].disposition='invented');await assert.rejects(verifyAgoraDecision(JSON.stringify(bad),bundle(full),JSON.stringify(policy),source,runtime),/digest mismatch/);
});
await test('One-command public demo executes verified review workflow without leaking private keys',()=>{
 const proc=spawnSync(process.execPath,[new URL('tools/agora.mjs',root).pathname,'demo'],{encoding:'utf8'});assert.equal(proc.status,0,proc.stderr);const d=JSON.parse(proc.stdout);
 assert.equal(d.decision.releases[0].disposition,'accepted_under_policy');assert.equal(d.registry.events.length,5);assert.ok(!proc.stdout.includes('"privateKey"'));
});
await test('CLI creates exclusive local signing keys and publishes via a new registry file',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'marsh3-agora-')),cli=new URL('tools/agora.mjs',root).pathname;
 try{
  const run=(...args)=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
  const key=path.join(dir,'identity'),proc=run('keygen',key);assert.equal(proc.status,0,proc.stderr);const publicCard=JSON.parse(proc.stdout);
  assert.ok(!proc.stdout.includes('privateKey'));assert.equal(run('keygen',key).status,2);
  if(process.platform!=='win32')assert.equal((await fs.stat(path.join(key,'private.json'))).mode&0o777,0o600);
  const initial=path.join(dir,'initial.json'),spec=path.join(dir,'release.json');await fs.writeFile(initial,run('init').stdout);
  await fs.writeFile(spec,JSON.stringify({modelId:'cli-test',version:'1.0.0',title:'CLI publication',laws:['models/energy-diffusion.json'],lock:'models/energy-profile.lock.json'}));
  const pub=run('publish',initial,path.join(key,'private.json'),spec);assert.equal(pub.status,0,pub.stderr);
  const r=JSON.parse(pub.stdout);assert.equal(r.events[0].author.keyId,publicCard.keyId);await verifyAgoraEvent(r.events[0]);assert.equal(JSON.parse(await fs.readFile(initial,'utf8')).events.length,0);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
await test('Viewer fingerprint source list covers every historical Empirica module',async()=>{
 const list=await fs.readdir(new URL('src/',root)),viewer=await read('agora/viewer.mjs');
 assert.ok(list.filter(x=>x.endsWith('.mjs')).every(x=>viewer.includes("'"+x.slice(0,-4)+"'")));
 const html=await read('agora/viewer.html');assert.ok(html.includes('viewer.mjs')&&!html.includes('private.json'));
});
console.log(n+'/'+n+' Agora library and governance checks passed');
