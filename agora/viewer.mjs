import {evaluateAgoraRegistry} from './index.mjs';
import {sha256JSON} from '../src/nomos.mjs';
import {sha256Text} from '../src/empirica.mjs';
const $=x=>document.getElementById(x),sourceFiles=['accounting','adsorption','block-mesh','chronos','dyadic-index','empirica','flux-register','frames','gravity','index','interfaces','langmuir','nomos-experiment','nomos','octree','world'].map(x=>'src/'+x+'.mjs').concat('tools/empirica.mjs');
const runtime='Browser / '+navigator.userAgent.slice(0,380);
let decision=null,targets=[];
const status=s=>$('message').textContent=s;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
async function get(path){const r=await fetch(new URL('../'+path,import.meta.url),{cache:'no-store'});if(!r.ok)throw Error('Cannot load pinned source '+path);return r.text();}
async function hash(files){return sha256JSON(await Promise.all([...files].sort().map(async path=>({path,sha256:await sha256Text(await get(path))}))));}
function download(name,obj){const blob=new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function render(reg){
 const result=$('results');result.replaceChildren();targets=[];
 const info=el('div',decision.eventCount+' signed events · '+decision.policy+' · '+decision.releases.length+' model versions','meta');
 result.append(info);
 for(const r of decision.releases){
  const card=el('article',undefined,'record'),line=el('div',undefined,'status');
  const title=el('div');title.append(el('h3',r.title),el('div',r.modelId+' · '+r.version+(r.latest?' · latest version':''),'meta'));
  const disp=r.disposition.replaceAll('_',' ');line.append(title,el('div',disp,'state '+(r.disposition.startsWith('accepted')?'accepted':r.disposition.includes('blocked')||r.disposition.includes('conflict')?'blocked':'pending')));
  card.append(line,el('p','Profile '+r.profileSha256,'meta'));
  for(const s of r.studies){const section=el('section',undefined,'study');section.append(el('h3',s.status.replaceAll('_',' ')),el('div',(s.candidateStatus??'Not evaluated')+' · '+s.approvedKeys.length+' approvals · '+s.reproducedKeys.length+' reproductions','meta'));
   for(const b of s.blockers)section.append(el('p',b,'reason'));if(s.error)section.append(el('p',s.error,'reason'));
   const ev=reg.events.find(e=>e.id===s.study),details=el('details');let report=null;try{report=ev?JSON.parse(ev.payload.report):null;}catch{report='Invalid report JSON';}details.append(el('summary','Evidence & signed claims'),el('pre',JSON.stringify({study:s.study,sourceKinds:s.sourceKinds,reviews:s.reviews,reproductions:s.reproductions,report},null,2)));section.append(details);card.append(section);targets.push({release:r.release,study:s.study,label:r.modelId+' '+r.version+' / '+s.study.slice(0,9)});
  }
  result.append(card);
 }
 if(decision.orphanEvents.length)result.append(el('p','Unresolved references: '+decision.orphanEvents.length,'reason'));
 $('studySelect').replaceChildren(...targets.map((t,i)=>{const o=el('option',t.label);o.value=String(i);return o;}));
 $('draft').hidden=!targets.length;$('download').disabled=false;
}
async function run(reg,policy){
 $('evaluate').disabled=$('demo').disabled=true;$('download').disabled=true;$('draft').hidden=true;$('results').replaceChildren();decision=null;status('Verifying signatures, source identity and replaying evidence…');
 try{
  const [src,agora]=await Promise.all([hash(sourceFiles),hash(['agora/index.mjs','tools/agora.mjs'])]);decision=await evaluateAgoraRegistry(reg,policy,src,runtime,agora);render(JSON.parse(reg));status('Evaluation complete. Policy and source hashes are included in the decision receipt.');
 }catch(e){status('Rejected: '+e.message);}finally{$('evaluate').disabled=$('demo').disabled=false;}
}
$('evaluate').onclick=async()=>{const r=$('registry').files[0],p=$('policy').files[0];if(!r||!p){status('Choose both files.');return;}if(r.size>16*1024*1024||p.size>128*1024){status('Input exceeds size limits.');return;}await run(await r.text(),await p.text());};
$('demo').onclick=async()=>{try{const [r,p]=await Promise.all([get('examples/agora/demo.registry.json'),get('examples/agora/demo.policy.json')]);await run(r,p);}catch(e){status(e.message);}};
$('download').onclick=()=>{if(decision)download('agora-decision.json',decision);};
$('exportReview').onclick=()=>{
 const t=targets[+$('studySelect').value];if(!t)return;
 const checklist=Object.fromEntries(['sourceInspected','methodInspected','scopeInspected','conflictFree'].map(k=>[k,$(k).checked]));
 const previous=$('previous').value.trim()||null,verdict=$('verdict').value,reason=$('reason').value.trim();
 if(!reason||(previous&&!/^[0-9a-f]{64}$/.test(previous))||(verdict==='approve'&&!Object.values(checklist).every(Boolean))){status('Provide a reason, valid predecessor if used, and all four affirmations for approval.');return;}
 download('agora-review-draft.json',{release:t.release,study:t.study,previous,verdict,reason,checklist});
};
