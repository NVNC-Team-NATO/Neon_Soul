/* World units are metres in Blender's XY plane. Only the walkable plane is used here. */
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]],sub=(a,b)=>[a[0]-b[0],a[1]-b[1]],dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const times=(a,s)=>[a[0]*s,a[1]*s],dist=(a,b)=>hypot(a[0]-b[0],a[1]-b[1]);
const mix=(a,b,t)=>a+(b-a)*t,lerp=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)];
const rot2=(p,t)=>[p[0]*cos(t)-p[1]*sin(t),p[0]*sin(t)+p[1]*cos(t)];
const vector=t=>[sin(t),-cos(t)],angleOf=p=>Math.atan2(p[0],-p[1]);
const angleDiff=(a,b)=>Math.atan2(sin(b-a),cos(b-a));
const FLOOR=[-2.369,2.4,-2.2,2.169],R=.18,SLIM=.13;
const box=(x,y,w,d,t=0,r=0)=>({p:[x,y],a:w/2,b:d/2,t,r});
const solids=[box(-2.31,0,.12,2.62),box(-2.24,1.466,.28,.69),box(-2.24,-1.466,.28,.69)];
function prop(id,label,x,y,meshes,w,d,angle=0,r=0){
 return {id,label,origin:[x,y],pos:[x,y],meshes,w,d,angle,turn:0,r};
}
const furniture={
 bed:prop('bed','床',.077,1.124,[2],1.704,2.112),
 seat:prop('seat','粉椅',-1.307,-.08,[3],.471,.48),
 sofa:prop('sofa','沙发',1.096,-.601,[4],.801,.716,-29*rad),
 shelf:prop('shelf','书柜',1.60,1.881,[5],1.008,.511),
 plant:prop('plant','龟背竹',-1.755,-1.407,[7],0,0,0,.23),
 desk:prop('desk','书桌',-1.94,-.08,[9,10,11,15],.64,1.5),
 night:prop('night','床头柜',-1.38,1.922,[12,13],.52,.477)
};
const props=Object.values(furniture);
const local=(obj,offset)=>add(obj.pos,rot2(offset,obj.turn));
const transformOf=obj=>obj?compose(translate(...(obj.id==='seat'?chairPosition():obj.pos),obj.id==='seat'?chairLift():0),rotate(0,0,obj.turn),translate(-obj.origin[0],-obj.origin[1],0)):I;
function outline(obj){
 const parts=[box(...obj.pos,obj.w,obj.d,obj.angle+obj.turn,obj.r)];
 if(obj.id==='sofa')parts.push(box(...local(obj,[.654,-.396]),0,0,0,.246));
 return parts;
}
function targets(id){
 const o=furniture[id];
 if(!o)return [];
 const spot=(offset,face,seatAt=null,z=0)=>({id,point:local(o,offset),face:face+o.turn,seatAt:seatAt&&local(o,seatAt),z});
 switch(id){
 case 'seat':return [-1,1].map(s=>spot([.104,s*.475],-Math.PI/2,[.005,0],.4844));
 case 'sofa':return [spot(times(vector(o.angle),.601),o.angle,times(vector(o.angle),.172),.454)];
 case 'bed':return [spot([0,-1.383],Math.PI),spot([1.15,0],-Math.PI/2),spot([-1.15,0],Math.PI/2)];
 case 'desk':return [spot([.61,0],-Math.PI/2),spot([.61,-.55],-Math.PI/2),spot([.61,.55],-Math.PI/2)];
 case 'shelf':return [spot([0,-.57],Math.PI),spot([.23,-.57],Math.PI),spot([-.23,-.57],Math.PI)];
 case 'night':return [spot([0,-.54],Math.PI)];
 case 'plant':return [0,1,2,3,4,5,6,7].map(j=>spot(times(vector(j*Math.PI/4),.573),j*Math.PI/4+Math.PI));
 }
}
const fits=(p,r)=>p[0]>=FLOOR[0]+r&&p[0]<=FLOOR[1]-r&&p[1]>=FLOOR[2]+r&&p[1]<=FLOOR[3]-r;
function polygon(o,pad){
 const edges=Array.from({length:16},(_,i)=>{
   const a=i*Math.PI/8,t=a+o.t,n=[cos(t),sin(t)];
   return {n,d:dot(n,o.p)+Math.abs(cos(a))*o.a+Math.abs(sin(a))*o.b+o.r+pad};
 });
 const points=edges.map(({n:[a,b],d},i)=>{
   const {n:[u,v],d:e}=edges[(i+1)%16],det=a*v-b*u;
   return [(v*d-b*e)/det,(a*e-u*d)/det];
 });
 return {edges,points};
}
const inside=(p,o)=>o.edges.every(e=>dot(p,e.n)<e.d-1e-7);
const support=(o,k)=>o.a*Math.abs(cos(k-o.t))+o.b*Math.abs(sin(k-o.t))+o.r;
function apart(a,b){
 return [a.t,a.t+Math.PI/2,b.t,b.t+Math.PI/2,...Array.from({length:8},(_,i)=>i*Math.PI/8)].some(k=>
 Math.abs(dot(sub(a.p,b.p),[cos(k),sin(k)]))>=support(a,k)+support(b,k)-.0001);
}
function legalPlacement(o,player){
 const rest=[...solids,...props.filter(p=>p!==o).flatMap(outline)];
 return outline(o).every(ob=>polygon(ob,0).points.every(p=>fits(p,0))&&!inside(player,polygon(ob,R))&&rest.every(b=>apart(ob,b)));
}
function clips(a,b,o){
 let low=0,high=1;
 for(const {n,d} of o.edges){
  const x=dot(a,n)-d+1e-7,y=dot(b,n)-d+1e-7;
  if(x>=0&&y>=0)return false;
  if(x<0&&y<0)continue;
  if(x>=0)low=Math.max(low,x/(x-y));else high=Math.min(high,x/(x-y));
  if(low>=high)return false;
 }
 return true;
}
let barriers=[],vertices=[],graph=[],normalNav,slimNav;
function network(radius,chair=furniture.seat.pos){
 const obs=[...solids,...props.flatMap(o=>outline(o.id==='seat'?{...o,pos:chair}:o))];
 const walls=obs.map(o=>polygon(o,radius));
 const open=p=>fits(p,radius)&&!walls.some(o=>inside(p,o));
 const visible=(a,b)=>!walls.some(o=>clips(a,b,o));
 const nodes=obs.flatMap(o=>polygon(o,radius+.004).points).filter(open);
 let edges=null;
 function connect(){
  if(edges)return;
  edges=nodes.map(()=>[]);
  for(let i=0;i<nodes.length;i++)for(let j=0;j<i;j++)if(visible(nodes[i],nodes[j])){
    const d=dist(nodes[i],nodes[j]);edges[i].push([j,d]);edges[j].push([i,d]);
  }
 }
 function path(origin,target){
  if(!open(origin)||!open(target))return null;
  if(visible(origin,target))return {points:[target],d:dist(origin,target)};
  connect();
  const cost=nodes.map(p=>visible(origin,p)?dist(origin,p):Infinity),prev=nodes.map(()=>-1),done=new Set();
  let min=Infinity,best=-1;
  for(;;){
   let cur=-1,d=min;
   for(let i=0;i<nodes.length;i++)if(!done.has(i)&&cost[i]<d){d=cost[i];cur=i}
   if(cur===-1)break;
   done.add(cur);const end=dist(nodes[cur],target);
   if(d+end<min&&visible(nodes[cur],target)){min=d+end;best=cur}
   for(const [j,w] of edges[cur])if(d+w<cost[j]){cost[j]=d+w;prev[j]=cur}
  }
  if(best<0)return null;
  const points=[target];while(best>=0){points.unshift(nodes[best]);best=prev[best]}
  return {d:min,points};
 }
 return {walls,nodes,open,visible,path,obs};
}
const free=p=>normalNav.open(p),clear=(a,b)=>normalNav.visible(a,b);
function rebuild(){
 normalNav=network(R);slimNav=network(SLIM);
 barriers=normalNav.walls;vertices=normalNav.nodes;
}
function route(origin,target){return normalNav.path(origin,target)}
// Measure opposing surfaces in the local cross-section, including room edges.
function narrowAt(p,right,obs){
 const sides=[Infinity,Infinity];
 function measure(v,r=0){
  const d=hypot(...v),across=dot(v,right);
  if(Math.abs(across)<.69*d)return;
  const i=across>0?1:0;
  sides[i]=Math.min(sides[i],d-r);
 }
 for(const ob of obs){
  const [x,y]=rot2(sub(ob.p,p),-ob.t);
  measure(rot2([x-clamp(x,-ob.a,ob.a),y-clamp(y,-ob.b,ob.b)],ob.t),ob.r);
 }
 for(const x of FLOOR.slice(0,2))measure([x-p[0],0]);
 for(const y of FLOOR.slice(2))measure([0,y-p[1]]);
 return sides[0]+sides[1]<2*R-1e-6;
}
// Store intervals measured backward from the goal. Progress stays continuous
// when the first waypoint is consumed or when a route is replanned.
function slimPath(from,to,wide=normalNav,thin=slimNav){
 const p=thin.path(from,to);if(!p)return null;
 // Outside the pinch, round corners with normal walking clearance where possible.
 for(let i=0;i<p.points.length-1;i++){
   const point=p.points[i],before=p.points[i-1]||from,after=p.points[i+1];
   if(wide.open(point))continue;
   const corner=wide.nodes.find(v=>dist(v,point)<.06&&thin.visible(before,v)&&thin.visible(v,after));
   if(corner){
     p.d+=dist(before,corner)+dist(corner,after)-dist(before,point)-dist(point,after);
     p.points[i]=corner;
   }
 }
 let cursor=from,d=p.d,band;
 const bands=[];
 for(const q of p.points){
   const length=dist(cursor,q),steps=Math.max(1,Math.ceil(length/.012));
   const heading=angleOf(sub(q,cursor)),right=vector(heading+Math.PI/2);
   for(let i=0;i<=steps;i++){
    const u=i/steps,pt=lerp(cursor,q,u),left=d-length*u;
    if(wide.open(pt)||!narrowAt(pt,right,thin.obs))continue;
    if(!band||band.exit-left>.1){
     band={enter:left,exit:left,first:pt,last:pt,heading};bands.push(band);
    }
    band.exit=left;band.last=pt;
   }
   d-=length;cursor=q;
 }
 for(const b of bands){
  if(dist(b.first,b.last)>.04)b.heading=angleOf(sub(b.last,b.first));
  // Face towards the taller obstacle. Keep the shoulder axis along the gap.
  const normal=vector(b.heading+Math.PI/2);
  b.facing=b.heading+(normal[0]>=0?1:-1)*Math.PI/2;
 }
 p.bands=bands;return p;
}
function bestPath(a,b,wide=normalNav,thin=slimNav){
 return wide.path(a,b)||slimPath(a,b,wide,thin);
}
function canMoveSeat(end){
 const o=furniture.seat,rest=[...solids,...props.filter(p=>p!==o).flatMap(outline)];
 const body=chair=>outline({...o,pos:chair})[0];
 for(let i=1;i<=18;i++){
   const piece=body(lerp(o.pos,end,i/18));
   if(!polygon(piece,0).points.every(p=>fits(p,.001))||!rest.every(b=>apart(piece,b)))return false;
 }
 return true;
}
function pullDistance(){
 const o=furniture.seat;
 for(const d of [.145,.125,.105,.085,.055]){
   if(canMoveSeat(local(o,[d,0])))return d;
 }
 return 0;
}
function chairRoute(origin,target,force=false){
 const o=furniture.seat,base=o.pos.slice();
 if(!slimNav.open(origin)||!slimNav.open(target))return null;
 // Reject unrelated obstructions before trying a temporary move.
 const rel=rot2(sub(origin,base),-o.turn),end=rot2(sub(target,base),-o.turn);
 const side=rel[1]>0?1:-1;
 if(end[1]*side>-.24||rel[1]*side<.18)return null;
 const a=local(o,[.132,side*.50]),b=local(o,[.132,-side*.50]);
 const first=bestPath(origin,a),last=bestPath(b,target);
 if(!first||!last)return null;
 const moves=[[-.16,0],[-.137,0],[-.11,0],[-.073,0],[-.05,.10*side],[0,side*.22],[0,-side*.22],[.17,0],[.24,0],[-.20,0]];
 for(const delta of moves){
  const displaced=local(o,delta);
  if(!canMoveSeat(displaced))continue;
  const wide=network(R,displaced),thin=network(SLIM,displaced);
  if(!thin.open(a)||!thin.open(b))continue;
  const cross=wide.path(a,b)||slimPath(a,b,wide,network(.17,displaced))||slimPath(a,b,wide,thin);
  if(!cross||cross.d>1.94)continue;
  const go=(point,direction,chair)=>angleOf(sub(add(chair,rot2([.176,direction*.168],o.turn)),point));
  return {base,displaced,side,first:{point:a,path:first,face:go(a,side,base)},
   cross:{point:b,path:cross,face:go(b,-side,displaced)},last};
 }
 return null;
}
function chairExit(seat,request,force){
 const o=furniture.seat,others=[...solids,...props.filter(p=>p!==o).flatMap(outline)].map(p=>polygon(p,SLIM));
 let best,score=Infinity;
 for(const slot of targets('seat')){
  const p=slot.point;
  if(!free(p)||others.some(w=>clips(seat.seatAt,p,w)))continue;
  const goal=destination(p,request,force);
  if(!goal)continue;
  const pass=goal.pass,path=goal.path;
  const cost=path.d+(pass?pass.first.path.d+pass.cross.path.d+3:0)
    +(path.bands||[]).reduce((n,b)=>n+b.enter-b.exit,0)
    +(Array.isArray(request)?dist(request,goal.point)*20:0);
  const preferred=force&&!!pass;
  if(!best||(preferred!==best.preferred?preferred:cost<score)){best={slot,goal,preferred};score=cost}
 }
 return best;
}
function destination(origin,request,force=false){
 const click=typeof request!=='string';
 if(click&&!fits(request,-.035))return;
 const opts=click?[{point:request}]:targets(request);
 for(const mode of (force?['move','wide','thin']:['wide','thin','move'])){
  const choices=[];
  for(const slot of opts){
   const point=slot.point;
   if(mode==='move'){
    if(request==='seat')continue;
    const pass=chairRoute(origin,point,force);
    if(pass)return {...slot,path:pass.last,pass};
   }else{
    const path=mode==='wide'?route(origin,point):slimPath(origin,point);
    if(click&&path&&!free(point)&&!path.bands?.some(b=>b.exit<.01))continue;
    if(path)choices.push({...slot,path});
   }
  }
  if(choices.length)return choices.sort((a,b)=>a.path.d-b.path.d)[0];
 }
 if(!click)return;
 for(const r of [.035,.075,.125,.19,.24]){
   const ring=Array.from({length:24},(_,i)=>add(request,times(vector(i*TAU/24),r))).filter(free).sort((a,b)=>dist(a,origin)-dist(b,origin));
   for(const q of ring){const path=bestPath(origin,q);if(path)return {point:q,path,nearEdge:true}}
 }
}

