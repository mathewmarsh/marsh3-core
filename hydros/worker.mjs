import {HydrosEngine} from './world.mjs';
const engine=new HydrosEngine();let tail=Promise.resolve();
self.onmessage=({data:{id,request}})=>{tail=tail.then(async()=>{try{const result=await engine.handle(request),s=result.snapshot;self.postMessage({id,result},s?[s.fields.buffer,...(s.bed?[s.bed.buffer]:[])]:[]);}catch(e){self.postMessage({id,error:String(e.message||e)});}});};
