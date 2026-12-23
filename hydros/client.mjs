import {HydrosEngine} from './world.mjs';
export async function connectHydros({WorkerClass=globalThis.Worker,timeout=10000}={}){
 let worker;
 if(WorkerClass){try{
  worker=new WorkerClass(new URL('./worker.mjs',import.meta.url),{type:'module',name:'marsh3-hydros'});let id=0,closed=false;const pending=new Map();
  function fail(message){closed=true;for(const p of pending.values())p.reject(Error(message));pending.clear();}
  worker.onmessage=({data})=>{const p=pending.get(data.id);if(!p)return;pending.delete(data.id);data.error?p.reject(Error(data.error)):p.resolve(data.result);};
  worker.onerror=()=>fail('Hydros worker failed; reload or restore a save');worker.onmessageerror=()=>fail('Hydros worker communication failed');
  const request=request=>new Promise((resolve,reject)=>{if(closed)return reject(Error('Worker disconnected'));const n=++id;pending.set(n,{resolve,reject});try{worker.postMessage({id:n,request});}catch(e){pending.delete(n);reject(e);}});
  let timer,initial;try{initial=await Promise.race([request({op:'init'}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Worker startup timed out')),timeout);})]);}finally{clearTimeout(timer);}
  return {kind:'Worker',initial,request,close(){worker.terminate();fail('Worker closed');}};
 }catch{worker?.terminate();}}
 const engine=new HydrosEngine(),initial=await engine.handle({op:'init'});let tail=Promise.resolve(),closed=false;
 return {kind:'Compatibility',initial,request(req){if(closed)return Promise.reject(Error('Engine closed'));const p=tail.then(()=>engine.handle(req));tail=p.catch(()=>{});return p;},close(){closed=true;}};
}
