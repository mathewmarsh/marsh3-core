// One gesture is either editing or manipulating a view, never both.
export class Gesture {
 constructor(){this.points=new Map();this.kind=null;this.start=null;this.last=null;this.keys=new Set();}
 down(id,p,tool,pick){
  this.points.set(id,p);
  if(this.points.size===1){this.kind=tool==='navigate'?'navigate':tool;this.start=p;this.last=p;this.keys.clear();const k=pick(p);if(k)this.keys.add(k);}
  else {this.kind='multi';this.keys.clear();this.last=this.pair();}
 }
 pair(){const [a,b]=[...this.points.values()];return a&&b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}:null;}
 move(id,p,pick){
  if(!this.points.has(id))return null;
  this.points.set(id,p);
  if(this.kind==='multi'){
   const n=this.pair(),l=this.last;if(!n||!l)return null;this.last=n;return {kind:'pinch',x:n.x,y:n.y,dx:n.x-l.x,dy:n.y-l.y,ratio:n.d/l.d};
  }
  if(this.kind==='navigate'){const l=this.last;this.last=p;return {kind:'pan',dx:p.x-l.x,dy:p.y-l.y};}
  const l=this.last;const n=Math.min(256,Math.max(1,Math.ceil(Math.hypot(p.x-l.x,p.y-l.y)/3)));
  for(let i=1;i<=n;i++){const k=pick({x:l.x+(p.x-l.x)*i/n,y:l.y+(p.y-l.y)*i/n});if(k)this.keys.add(k);}
  this.last=p;return null;
 }
 up(id,p,pick,cancel=false){
  if(!this.points.has(id))return null;
  if(!cancel&&this.kind!=='multi')this.move(id,p,pick);
  this.points.delete(id);
  if(cancel){this.keys.clear();this.kind='multi';}
  if(this.points.size){this.kind='multi';this.last=this.pair();this.keys.clear();return null;}
  const k=this.kind,keys=[...this.keys];this.reset();
  return !cancel&&k!=='multi'&&k!=='navigate'?{kind:k,keys}:null;
 }
 reset(){this.points.clear();this.keys.clear();this.kind=null;this.start=null;this.last=null;}
}
