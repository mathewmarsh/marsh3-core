// All physics and experiment semantics remain in the verified Synthesis adapter.
import {createLab,loadProfiles,command,field,receipt,replay,MAX_STEPS} from '../synthesis/lab.mjs';
export const FIELDS=['pressure','density','speed'];
export class PraxisEngine {
 constructor(profiles){this.profiles=profiles;this.lab=null;this.revision=0;this.previous=null;}
 snapshot(force=false,elapsed=0,advanced=0){
  const l=this.lab,w=l.world,m=w.mesh,changed=force||this.previous!==m.cells;
  if(changed){this.previous=m.cells;this.revision++;}
  const values=new Float64Array(m.count*3);
  for(let i=0;i<m.count;i++){const c=m.cells[i];for(let j=0;j<3;j++)values[i*3+j]=field(c,FIELDS[j]);}
  return {revision:this.revision,topology:changed?m.cells.map(c=>[c.key,c.l,c.x,c.y,c.z]):null,values,time:m.time,steps:l.steps,mode:l.mode,preset:l.preset,canUndo:l.actions.length>0,audit:w.audit(),profile:l.profiles[l.mode].sha256,elapsed,advanced};
 }
 async handle(req,progress=()=>{}){
  if(req.op==='start'){this.lab=createLab(this.profiles,req.preset);return {snapshot:this.snapshot(true)};}
  if(!this.lab)throw Error('Engine not initialized');
  if(req.op==='command'){const t=performance.now();command(this.lab,req.action);return {snapshot:this.snapshot(false,performance.now()-t,req.action.op==='step'?req.action.n:0)};}
  if(req.op==='advance'){
   if(!Number.isInteger(req.n)||req.n<1||req.n>8)throw Error('Invalid batch');
   const t=performance.now();let advanced=0,error=null;
   try{while(advanced<req.n&&this.lab.steps<MAX_STEPS){command(this.lab,{op:'step',n:1});advanced++;if(performance.now()-t>=12)break;}}catch(e){error=e.message;}
   return {snapshot:this.snapshot(false,performance.now()-t,advanced),error};
  }
  if(req.op==='receipt')return {receipt:await receipt(this.lab)};
  if(req.op==='undo'||req.op==='restore'){
   const undo=req.op==='undo',r=undo?await receipt(this.lab):req.receipt;
   if(undo){if(!r.actions.length)throw Error('No transaction to undo');r.actions.pop();}
   const next=await replay(this.profiles,r,{verify:!undo,onProgress:progress});this.lab=next;
   return {snapshot:this.snapshot(true)};
  }
  throw Error('Unknown engine request');
 }
}
export async function createEngine(raw,lock){return new PraxisEngine(await loadProfiles(raw,lock));}
