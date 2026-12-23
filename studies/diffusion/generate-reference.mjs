// Independent analytic reference: two uniform, equal-volume compartments
// coupled by a single x-normal face (symmetry removes y/z flux).
// dq_hot/dt = -D(q_hot-q_cold)/h^2; q_hot+q_cold is constant.
// Exact continuous-time solution at D=.02, h=1 and initial values 50,25.
// No imports from the simulation engine or candidate packages.
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
const exact=t=>37.5+12.5*Math.exp(-2*.02*t);
const pairs=[['half-hot',.5],['one-coarse-hot',1],['one-fine-hot',1]];
// Independently declared physical conditions (not candidate output or a
// read of the comparison protocol). Numeric dt is not part of the reference.
const hot={density:1,velocity:[0,0,0],pressure:20},mesh={length:2,blockSize:1,gamma:1.4,refine:['r'],initial:{density:1,velocity:[0,0,0],pressure:10},overrides:['r0','r2','r4','r6'].map(prefix=>({prefix,state:hot}))};
const canonical=x=>Array.isArray(x)?'['+x.map(canonical).join(',')+']':x!==null&&typeof x==='object'?'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}':JSON.stringify(x);
const condition=(elapsed,metric,key)=>createHash('sha256').update(canonical({mode:'transport-only',mesh,elapsed,metric,key,component:4,unit:'J'})).digest('hex');
const records=pairs.flatMap(([id,t])=>[{id,value:exact(t),uncertainty:0,unit:'J',conditionSha256:condition(t,'cell','r0')},{id:id.replace('hot','balance'),value:0,uncertainty:0,unit:'J',conditionSha256:condition(t,'inventoryChange',null)}]);
const raw=JSON.stringify({derivation:'Equal unit-volume cells, normal spacing 1 m. D=0.02 m²/s is declared by this manufactured reference, not fitted to observations. Heat-like energy transfer obeys dqH/dt = -D(qH-qC)/h² and dqC/dt = -dqH/dt. qH(0)=50 J, qC(0)=25 J. Exact qH(t)=37.5+12.5 exp(-0.04t) J. Total energy change = 0 J. Transverse symmetry and an insulated exterior; compares the continuous-time solution of this fixed semi-discrete problem, not continuum diffusion or empirical conductivity.',records},null,2)+'\n';
const sha256=createHash('sha256').update(raw,'utf8').digest('hex');
const evidence={api:1,id:'two-compartment-reference',title:'Independent manufactured two-compartment decay',
 sources:[{id:'analytic-decay',kind:'analytic',citation:'studies/diffusion/generate-reference.mjs; closed-form derivation embedded in artifact',
  authors:['Marsh³ research candidate'],license:'See repository LICENSE',method:'Closed-form solution of the specified two-compartment ODE. Math.exp evaluation in IEEE-754 binary64. No simulated outputs used.',
  independence:'Algorithmically independent from the candidate solver; authored in the same research milestone, not an independent laboratory or reviewer.',
  limitations:'Synthetic fixed-topology reference with declared D=0.02; decimal input and floating-point rounding; no empirical physical measurements.',
  artifact:{mediaType:'application/vnd.marsh3.reference+json',text:raw,sha256}}],
 observations:records.map(r=>({id:r.id,sourceId:'analytic-decay',record:r.id,value:r.value,uncertainty:r.uncertainty,uncertaintyBasis:'Exact mathematical reference within binary64 rounding; numerical allowance is separately fixed by protocol.',unit:r.unit}))};
const result=JSON.stringify(evidence,null,2)+'\n';
if(process.argv.includes('--write'))await fs.writeFile(new URL('evidence.json',import.meta.url),result);
else process.stdout.write(result);
