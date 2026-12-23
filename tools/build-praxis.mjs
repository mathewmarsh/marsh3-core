import {cp,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),out=resolve(process.argv[2]||'praxis-dist');
await mkdir(out,{recursive:true});
for(const dir of ['src','models','synthesis','praxis'])await cp(join(root,dir),join(out,dir),{recursive:true});
await cp(join(root,'LICENSE'),join(out,'LICENSE'));
await writeFile(join(out,'index.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=./praxis/index.html"><title>MASH Praxis</title><a href="./praxis/index.html">Open MASH Praxis</a></html>');
console.log('Built Praxis:',out);
