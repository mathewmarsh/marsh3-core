import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createEmpiricaLock,runEmpiricaStudy,verifyEmpiricaReplay,sha256Text,sha256JSON,loadNomosProfile} from '../src/index.mjs';
const root=new URL('../',import.meta.url),read=p=>fs.readFile(new URL(p,root),'utf8'),dir='studies/diffusion/';
const [protocol,evidence,lock,files]=await Promise.all(['protocol.json','evidence.json','study.lock.json','candidates.json'].map(p=>read(dir+p)));
const packages=await Promise.all(JSON.parse(files).map(async p=>({id:p.id,laws:await Promise.all(p.laws.map(read)),lock:await read(p.lock)})));
const sourceHash=JSON.parse(lock).engineSourceSha256;
const edit=(raw,fn)=>{const x=JSON.parse(raw);fn(x);return JSON.stringify(x);};
const run=(p=protocol,e=evidence,pkg=packages,l=lock,h=sourceHash,rt='test-runtime')=>runEmpiricaStudy(p,e,pkg,l,h,rt);
const relock=async(p,e,pkg=packages,h=sourceHash)=>JSON.stringify(await createEmpiricaLock(p,e,pkg,h));
const reviseEvidence=async(fn)=>{
 const e=JSON.parse(evidence),artifact=JSON.parse(e.sources[0].artifact.text);fn(e,artifact);
 e.sources[0].artifact.text=JSON.stringify(artifact,null,2)+'\n';e.sources[0].artifact.sha256=await sha256Text(e.sources[0].artifact.text);
 return JSON.stringify(e);
};
const changeRecord=(e,a,id,changes)=>{Object.assign(e.observations.find(x=>x.id===id),changes);Object.assign(a.records.find(x=>x.id===id),changes);};
let n=0;async function test(title,fn){await fn();console.log('PASS '+title);n++;}
const r=await run();
await test('Independent analytic reference deterministically regenerates within binary64 tolerance',async()=>{
 const args=[new URL(dir+'generate-reference.mjs',root).pathname],proc=spawnSync(process.execPath,args,{encoding:'utf8'}),repeat=spawnSync(process.execPath,args,{encoding:'utf8'});
 assert.equal(proc.status,0,proc.stderr);assert.equal(repeat.status,0,repeat.stderr);assert.equal(proc.stdout,repeat.stdout);
 const stored=JSON.parse(evidence),fresh=JSON.parse(proc.stdout);
 assert.equal(createHash('sha256').update(stored.sources[0].artifact.text).digest('hex'),stored.sources[0].artifact.sha256);
 const a=JSON.parse(stored.sources[0].artifact.text).records,b=JSON.parse(fresh.sources[0].artifact.text).records;
 for(let i=0;i<a.length;i++){assert.equal(a[i].id,b[i].id);assert.equal(a[i].conditionSha256,b[i].conditionSha256);assert.ok(Math.abs(a[i].value-b[i].value)<1e-12);}
});
await test('Competing candidates discriminate known reference and falsify two wrong predictions',()=>{
 assert.deepEqual(r.candidates.map(x=>x.status),['compatible_with_study','rejected_by_study','rejected_by_study']);
 assert.equal(r.comparison.discriminates,true);
 assert.ok(r.candidates.every(c=>c.cases.length===3&&c.timestepChecks.every(t=>t.status==='within_limit')));
 assert.ok(r.candidates.every(c=>c.observations.filter(o=>o.id.endsWith('-balance')).every(o=>o.status==='within_interval')));
 assert.equal(r.sources[0].kind,'analytic');
});
await test('Same protocol, reference, packages and runtime reproduce exact receipt',async()=>{assert.deepEqual(await run(),r);});
await test('Candidate package ordering cannot change protocol-ordered evaluation or result',async()=>{assert.deepEqual(await run(protocol,evidence,[...packages].reverse()),r);});
await test('Hash pin rejects a post-hoc primary tolerance change',async()=>{
 const p=edit(protocol,x=>x.probes[0].absoluteTolerance=1);
 await assert.rejects(run(p),/Study lock mismatch/);
});
await test('Re-registering broad tolerances yields non-discrimination, not an arbitrary winner',async()=>{
 const p=edit(protocol,x=>x.probes.filter(q=>q.role==='primary').forEach(q=>q.absoluteTolerance=1));
 const x=await run(p,evidence,packages,await relock(p,evidence));
 assert.ok(x.candidates.every(c=>c.status==='compatible_with_study'));assert.equal(x.comparison.discriminates,false);
});
await test('Changed source build fingerprint rejects an otherwise unchanged study',async()=>{await assert.rejects(run(protocol,evidence,packages,lock,'1'.repeat(64)),/Study lock mismatch/);});
await test('Tampered embedded raw reference artifact rejected by SHA-256',async()=>{
 const e=edit(evidence,x=>x.sources[0].artifact.text+=' ');await assert.rejects(relock(protocol,e),/artifact digest mismatch/);
});
await test('Observation must match cited record value, uncertainty and unit',async()=>{
 const e=edit(evidence,x=>x.observations[0].value+=.1);await assert.rejects(relock(protocol,e),/does not match cited source record/);
});
await test('Condition digest rejects reusing measurement from different initial state or time',async()=>{
 const p=edit(protocol,x=>x.cases[0].mesh.initial.pressure=11);await assert.rejects(relock(p,evidence),/Source record condition mismatch/);
 const q=edit(protocol,x=>x.cases[0].steps=11);await assert.rejects(relock(q,evidence),/Source record condition mismatch/);
});
await test('Changed observations with consistent new artifact require a new lock',async()=>{
 const e=await reviseEvidence((x,a)=>changeRecord(x,a,'half-hot',{value:49.8}));await assert.rejects(run(protocol,e),/Study lock mismatch/);
});
await test('Missing, duplicate or extra reference observations rejected',async()=>{
 for(const e of [edit(evidence,x=>x.observations.pop()),edit(evidence,x=>x.observations.push(x.observations[0])),edit(evidence,x=>x.observations[0].id='not-a-probe')])await assert.rejects(relock(protocol,e));
});
await test('Invalid measurement units or conflicting selectors rejected',async()=>{
 await assert.rejects(relock(edit(protocol,x=>x.probes[0].unit='kg'),evidence),/Invalid probe/);
 await assert.rejects(relock(edit(protocol,x=>x.probes.push({...x.probes[0],id:'duplicate-observable'})),evidence),/Repeated observable/);
});
await test('Model package tampering, omitted profile and duplicate candidate physics rejected',async()=>{
 let bad=structuredClone(packages);bad[0].laws[0]=edit(bad[0].laws[0],x=>x.parameters.diffusivity.value=.1);
 await assert.rejects(relock(protocol,evidence,bad),/Profile lock mismatch/);
 await assert.rejects(relock(protocol,evidence,packages.slice(1)),/Candidate package set mismatch/);
 await assert.rejects(relock(edit(protocol,x=>x.candidates[1].profileSha256=x.candidates[0].profileSha256),evidence),/Duplicate candidate physics/);
});
await test('Insufficient precision stays inconclusive and cannot support a model',async()=>{
 const e=await reviseEvidence((x,a)=>{for(const id of ['half-hot','one-fine-hot'])changeRecord(x,a,id,{uncertainty:.1});});
 const x=await run(protocol,e,packages,await relock(protocol,e));assert.ok(x.candidates.every(c=>c.status==='inconclusive'));assert.equal(x.comparison.discriminates,false);
});
await test('A diagnostic mismatch is reported but cannot silently redefine the primary hypothesis',async()=>{
 const e=await reviseEvidence((x,a)=>changeRecord(x,a,'half-balance',{value:5}));
 const x=await run(protocol,e,packages,await relock(protocol,e));
 assert.equal(x.candidates[0].status,'compatible_with_study');assert.equal(x.candidates[0].observations.find(o=>o.id==='half-balance').status,'outside_interval');
});
await test('Timestep sensitivity outside predeclared bound is numerical uncertainty, not falsification',async()=>{
 const p=edit(protocol,x=>x.timestepChecks[0].maxAbsDifference=.0001);
 const x=await run(p,evidence,packages,await relock(p,evidence));assert.deepEqual(x.candidates.map(c=>c.status),['numerically_unresolved','numerically_unresolved','rejected_by_study']);
});
await test('Timestep check cannot compare different physical duration, mesh or observable',async()=>{
 const p=edit(protocol,x=>x.cases[2].steps=39);await assert.rejects(relock(p,evidence),/Timestep check/);
 const q=edit(protocol,x=>x.timestepChecks[0].fine='one-fine-balance');await assert.rejects(relock(q,evidence),/Timestep check/);
});
await test('Contract failure remains a failed execution, never observational rejection',async()=>{
 const poisoned=edit(packages[1].laws[0],m=>{m.flux.energy=['const',1e12,'J/(m^2*s)'];});
 const pr=await loadNomosProfile([poisoned]),pkg=structuredClone(packages);pkg[1]={id:pkg[1].id,laws:[poisoned],lock:JSON.stringify(pr.lock)};
 const p=edit(protocol,x=>x.candidates[1].profileSha256=pr.sha256);
 const x=await run(p,evidence,pkg,await relock(p,evidence,pkg));
 assert.equal(x.candidates[1].status,'execution_failed');assert.ok(x.candidates[1].cases.every(c=>c.status==='execution_failed'));assert.equal(x.candidates[1].primaryCounts.missing,2);
});
await test('Exact report replay and separate scientific result identity across runtime metadata',async()=>{
 const different=await verifyEmpiricaReplay(JSON.stringify(r),protocol,evidence,packages,lock,sourceHash,'second-runtime');
 assert.equal(different.matched,false);assert.equal(different.scientificResultMatched,true);
 const same=await verifyEmpiricaReplay(JSON.stringify(r),protocol,evidence,packages,lock,sourceHash,'test-runtime');assert.equal(same.matched,true);
});
await test('Tampered report or stale result hash rejected; rehashed forged conclusion still fails replay',async()=>{
 let q=structuredClone(r);q.candidates[0].status='rejected_by_study';
 await assert.rejects(verifyEmpiricaReplay(JSON.stringify(q),protocol,evidence,packages,lock,sourceHash,'test-runtime'),/Report digest mismatch/);
 delete q.reportSha256;q.reportSha256=await sha256JSON(q);
 await assert.rejects(verifyEmpiricaReplay(JSON.stringify(q),protocol,evidence,packages,lock,sourceHash,'test-runtime'),/Scientific result digest mismatch/);
 delete q.reportSha256;const {resultSha256,runtime,...body}=q;q.resultSha256=await sha256JSON(body);q.reportSha256=await sha256JSON(q);
 const x=await verifyEmpiricaReplay(JSON.stringify(q),protocol,evidence,packages,lock,sourceHash,'test-runtime');assert.equal(x.matched,false);assert.equal(x.scientificResultMatched,false);
});
await test('CLI verifies fresh same-runtime replay with actual pinned source fingerprint',async()=>{
 const cli=new URL('tools/empirica.mjs',root).pathname,proc=spawnSync(process.execPath,[cli,'run',dir],{encoding:'utf8'});assert.equal(proc.status,0,proc.stderr);
 const temp=await fs.mkdtemp(new URL('results/.empirica-test-',root).pathname);
 try{const file=temp+'/receipt.json';await fs.writeFile(file,proc.stdout);
  const replay=spawnSync(process.execPath,[cli,'verify',dir,file],{encoding:'utf8'});assert.equal(replay.status,0,replay.stderr);assert.equal(JSON.parse(replay.stdout).matched,true);
 }finally{await fs.rm(temp,{recursive:true,force:true});}
});
console.log(n+'/'+n+' Empirica evidence and falsifiability checks passed');
