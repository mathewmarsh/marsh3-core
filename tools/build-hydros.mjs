import {cp,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),out=resolve(process.argv[2]||'hydros-dist');
await mkdir(out,{recursive:true});
for(const dir of ['src','models','synthesis','praxis','hydros'])await cp(join(root,dir),join(out,dir),{recursive:true});
await cp(join(root,'LICENSE'),join(out,'LICENSE'));
await writeFile(join(out,'index.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=./hydros/index.html"><title>MASH Hydros</title><a href="./hydros/index.html">Open MASH Hydros</a></html>');
console.log('Built Hydros:',out);
