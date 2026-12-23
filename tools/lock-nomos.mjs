// Emits a canonical profile lock; the content digest is printed separately
// on stderr so stdout can be redirected directly to a lock file.
import fs from 'node:fs/promises';
import {loadNomosProfile} from '../src/index.mjs';
try{
 const p=await loadNomosProfile(await Promise.all(process.argv.slice(2).map(f=>fs.readFile(f,'utf8'))));
 console.error('profile SHA-256: '+p.sha256);
 console.log(JSON.stringify(p.lock,null,2));
}catch(e){console.error('Rejected: '+e.message);process.exitCode=2;}
