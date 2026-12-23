import {createEngine} from './engine.mjs';
let engine,tail=Promise.resolve();
self.onmessage=({data:{id,request}})=>{
 // One owner, ordered requests, one committed state. Transferred display buffer is disposable.
 tail=tail.then(async()=>{
  try{
   if(request.op==='init'){engine=await createEngine(request.raw,request.lock);self.postMessage({id,result:{ready:true}});return;}
   if(!engine)throw Error('Engine not ready');
   const result=await engine.handle(request,(done,total)=>self.postMessage({id,progress:{done,total}}));
   self.postMessage({id,result},result.snapshot?[result.snapshot.values.buffer]:[]);
  }catch(e){self.postMessage({id,error:String(e.message||e)});}
 });
};
