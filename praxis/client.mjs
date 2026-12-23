import {createEngine} from './engine.mjs';
// The native Worker is preferred. Fall back only before any state is authored;
// never silently replace a live failed worker with a fresh simulation.
export async function connect(raw,lock,{WorkerClass=globalThis.Worker,timeout=10000}={}){
 let worker;
 if(WorkerClass){
  try{
   worker=new WorkerClass(new URL('./worker.mjs',import.meta.url),{type:'module',name:'marsh3-praxis'});
   let id=0,closed=false;const pending=new Map();
   const fail=(message)=>{closed=true;for(const p of pending.values())p.reject(Error(message));pending.clear();};
   worker.onmessage=({data})=>{
    const p=pending.get(data.id);if(!p)return;
    if(data.progress){p.progress(data.progress.done,data.progress.total);return;}
    pending.delete(data.id);data.error?p.reject(Error(data.error)):p.resolve(data.result);
   };
   worker.onerror=()=>fail('Physics worker failed. Reload or restore a saved experiment.');
   worker.onmessageerror=()=>fail('Physics worker message failed. Reload or restore a saved experiment.');
   const request=(request,progress=()=>{})=>new Promise((resolve,reject)=>{
    if(closed){reject(Error('Physics worker disconnected'));return;}
    const n=++id;pending.set(n,{resolve,reject,progress});try{worker.postMessage({id:n,request});}catch(e){pending.delete(n);reject(e);}
   });
   let timer;try{await Promise.race([request({op:'init',raw,lock}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Worker startup timed out')),timeout);})]);}finally{clearTimeout(timer);}
   return {kind:'Worker',request,close(){worker.terminate();fail('Physics worker closed');}};
  }catch{worker?.terminate();}
 }
 const engine=await createEngine(raw,lock);let tail=Promise.resolve(),closed=false;
 return {kind:'Compatibility',request(req,progress){if(closed)return Promise.reject(Error('Engine closed'));const next=tail.then(()=>engine.handle(req,progress));tail=next.catch(()=>{});return next;},close(){closed=true;}};
}
