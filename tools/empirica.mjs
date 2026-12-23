// Trusted repository CLI. Reads only contained inputs and fingerprints the
// actual local JS source distribution. No execution of community artifacts.
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha256Text,createEmpiricaLock,runEmpiricaStudy,verifyEmpiricaReplay} from '../src/empirica.mjs';
import {sha256JSON} from '../src/nomos.mjs';
const root=await fs.realpath(fileURLToPath(new URL('..',import.meta.url)));
async function contained(file){
 const real=await fs.realpath(path.resolve(root,file));if(real!==root&&!real.startsWith(root+path.sep))throw Error('Input outside repository');
 return real;
}
async function read(p){const f=await contained(p),info=await fs.stat(f);if(!info.isFile()||info.size>2*1024*1024)throw Error('Invalid or oversized input file');return fs.readFile(f,'utf8');}
async function sourceHash(){
 const files=(await fs.readdir(path.join(root,'src'))).filter(f=>f.endsWith('.mjs')).map(f=>'src/'+f).concat('tools/empirica.mjs').sort();
 return sha256JSON(await Promise.all(files.map(async p=>({path:p,sha256:await sha256Text(await read(p))}))));
}
try{
 const [command,dir,reportPath]=process.argv.slice(2);
 if(!['lock','run','verify'].includes(command)||!dir)throw Error('Usage: node tools/empirica.mjs lock|run|verify STUDY_DIR [REPORT]');
 const protocol=await read(path.join(dir,'protocol.json')),evidence=await read(path.join(dir,'evidence.json')),files=JSON.parse(await read(path.join(dir,'candidates.json')));
 if(!Array.isArray(files)||files.length>8)throw Error('Invalid candidate file list');
 const packages=await Promise.all(files.map(async p=>{
  if(!p||!Array.isArray(p.laws)||p.laws.length>16)throw Error('Invalid candidate file entry');
  return {id:p.id,laws:await Promise.all(p.laws.map(read)),lock:await read(p.lock)};
 }));
 const hash=await sourceHash(),runtime='Node '+process.version+' / V8 '+process.versions.v8+' / '+process.platform+' '+process.arch;
 let result;
 if(command==='lock')result=await createEmpiricaLock(protocol,evidence,packages,hash);
 else{
  const lock=await read(path.join(dir,'study.lock.json'));
  if(command==='run')result=await runEmpiricaStudy(protocol,evidence,packages,lock,hash,runtime);
  else{
   if(!reportPath)throw Error('verify requires report path');
   result=await verifyEmpiricaReplay(await read(reportPath),protocol,evidence,packages,lock,hash,runtime);if(!result.matched)process.exitCode=1;
  }
 }
 console.log(JSON.stringify(result,null,2));
}catch(e){console.error('Rejected: '+e.message);process.exitCode=2;}
