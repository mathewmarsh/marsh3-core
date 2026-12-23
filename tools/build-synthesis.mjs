// Rebuild a portable HTML or standard static bundle, without a package registry.
// Core files are copied verbatim for module hosting; standalone uses Blob modules.
import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
import {resolve,dirname,join,normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)), out=resolve(process.argv[2]||'synthesis-dist');
await mkdir(out,{recursive:true});
for(const d of ['src','models','synthesis'])await cp(join(root,d),join(out,d),{recursive:true});
await cp(join(root,'LICENSE'),join(out,'LICENSE'));
await writeFile(join(out,'index.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="0;url=./synthesis/index.html"><title>MASH Synthesis</title><a href="./synthesis/index.html">Open MASH Synthesis</a></html>');
const modules={}, order=[], visiting=new Set();
const match=/(?:^import\s*(?:[^;\n]*?\sfrom\s*)?|^export\s+[^;\n]*?\sfrom\s*)(['"])(\.\.?\/[^'"]+)\1/gm;
async function visit(path){
 if(order.includes(path))return;if(visiting.has(path))throw Error('Circular standalone module '+path);
 visiting.add(path);let code=await readFile(join(root,path),'utf8');
 for(const m of code.matchAll(match)){await visit(normalize(join(dirname(path),m[2])));}
 modules[path]=code;order.push(path);visiting.delete(path);
}
await visit('synthesis/app.mjs');
const raw=await readFile(join(root,'models/energy-diffusion.json'),'utf8'),lock=await readFile(join(root,'models/energy-profile.lock.json'),'utf8');
const original=modules['synthesis/app.mjs'],fetchLine="await Promise.all(['energy-diffusion.json','energy-profile.lock.json'].map(async f=>{const r=await fetch('../models/'+f);if(!r.ok)throw Error('Missing pinned model '+f);return r.text()}))";
if(!original.includes(fetchLine))throw Error('Standalone input seam changed');
modules['synthesis/app.mjs']=original.replace(fetchLine,JSON.stringify([raw,lock]));
const json=v=>JSON.stringify(v).replaceAll('<','\\u003c');
const deps=Object.fromEntries(order.map(path=>[path,[...modules[path].matchAll(match)].map(m=>[m[0],m[0].indexOf(m[2]),m[2],normalize(join(dirname(path),m[2]))])]));
let html=await readFile(join(root,'synthesis/index.html'),'utf8');
html=html.replace('<link rel="stylesheet" href="./style.css">','<style>'+await readFile(join(root,'synthesis/style.css'),'utf8')+'</style>');
const boot=`<script type="module">
const modules=${json(modules)},order=${json(order)},dependencies=${json(deps)},urls={};
try{for(const path of order){let code=modules[path];for(const [statement,offset,relative,target] of dependencies[path]){code=code.replace(statement,statement.slice(0,offset)+urls[target]+statement.slice(offset+relative.length));}urls[path]=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));}await import(urls['synthesis/app.mjs']);}catch(e){document.getElementById('status').textContent='Startup failed: '+e.message;}
</script>`;
await writeFile(join(out,'MASH-Synthesis-C0.7.html'),html.replace('<script type="module" src="./app.mjs"></script>',boot));
console.log('Built static + standalone:',out,'modules:',order.length);
