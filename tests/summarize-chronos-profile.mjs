// Usage: node tests/summarize-chronos-profile.mjs label file.cpuprofile [label file.cpuprofile ...]
// Aggregate V8 sampled self time by function and basename (all stack depths).
import {readFileSync} from 'node:fs';
import {basename} from 'node:path';
const args=process.argv.slice(2);
if(!args.length||args.length%2)throw Error('Supply label/profile pairs');
for(let i=0;i<args.length;i+=2){
  const [label,file]=args.slice(i,i+2),p=JSON.parse(readFileSync(file,'utf8'));
  const frames=new Map(p.nodes.map(n=>[n.id,n.callFrame])),sums=new Map();let total=0;
  p.samples.forEach((id,j)=>{
    const f=frames.get(id),key=[f.functionName||'(anonymous)',basename(f.url)].join('|'),t=p.timeDeltas[j];
    total+=t;sums.set(key,(sums.get(key)||0)+t);
  });
  const categories=[...sums].sort((a,b)=>b[1]-a[1]).map(([key,us])=>({key,sampledMs:us/1000,share:us/total}));
  console.log(JSON.stringify({label,sampledMs:total/1000,profiledSamples:p.samples.length,categories}));
}
