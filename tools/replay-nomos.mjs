// Replays a pinned community model and experiment. Never runs imported JS.
import fs from 'node:fs/promises';
import {loadNomosProfile,runNomosExperiment} from '../src/index.mjs';
const [fixture,lock,...models]=process.argv.slice(2);
if(!fixture||!lock){console.error('Usage: node tools/replay-nomos.mjs FIXTURE LOCK [MODEL ...]');process.exit(2);}
try{
 const read=f=>fs.readFile(f,'utf8');
 const p=await loadNomosProfile(await Promise.all(models.map(read)),await read(lock));
 const r=await runNomosExperiment(await read(fixture),p);
 console.log(JSON.stringify(r,null,2));if(!r.passed)process.exitCode=1;
}catch(e){console.error('Rejected: '+e.message);process.exitCode=2;}
