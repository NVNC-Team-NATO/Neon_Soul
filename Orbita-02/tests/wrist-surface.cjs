const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  await page.setContent(fs.readFileSync(path.resolve(__dirname,'../Orbita.html'),'utf8')
   .replace('rigWeights(a);','rigWeights(a);window.skinData=a;')
   .replace('buffers.skin=gl.createBuffer()','window.weightData=wt;buffers.skin=gl.createBuffer()')
   .replaceAll('requestAnimationFrame(tick)','0'));
  const limit=60,report=await page.evaluate(check,limit);
  console.table(report);
  for(const r of report)assert(r.peak<limit,r.phase+' folded the '+r.side+' wrist at '+r.edge);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

function check(limit){
 const mesh=nearModel.find(o=>o.mode===3),xyz=new Int16Array(skinData.buffer,mesh.xyz,mesh.n*3);
 const rest=Array.from({length:mesh.n},(_,i)=>[xyz[3*i]/64,xyz[3*i+1]/64,xyz[3*i+2]/64+396.5]);
 // Match the arm shader's rational arc and wrist blend once per ring.
 function elbowRing(arm,armX,z,wrist){
   const {upper,fore,hand}=arm,a=upper.slice(8,11),b=fore.slice(8,11);
   const t=clamp((z-324)/88),u=1-t,c=.5*hypot(...plus3(normalize3(a),normalize3(b)));
   const arc=mult3(minus3(mult3(b,t*t),mult3(a,u*u)),44/(u*u+2*c*t*u+t*t));
   const center=plus3(at(upper,armX,0,368),plus3(arc,mult3(b,Math.max(z-412,0))));
   const direction=normalize3(plus3(mult3(a,u*(u*c+t)),mult3(b,t*(t*c+u))));
   const tangent=normalize3(blend3(direction,hand.slice(8,11),wrist));
   const axis=blend3(blend3(upper.slice(0,3),fore.slice(0,3),t),hand.slice(0,3),wrist);
   const y=normalize3(cross3(tangent,axis));
   return {center:blend3(center,at(hand,armX,0,z),wrist),x:cross3(y,tangent),y};
 }
 function normals(points,faces){
  return faces.map(([i,j,k])=>normalize3(cross3(minus3(points[j],points[i]),minus3(points[k],points[i]))));
 }
 const angle=(n,i,j)=>Math.acos(clamp(dot3(n[i],n[j]),-1,1))/rad;
 const wrists=mesh.parts.map(([off,count],side)=>{
  const indices=new Uint16Array(skinData.buffer,off,count),faces=[],vertices=new Set();
  const inWrist=i=>rest[i][2]>=395&&rest[i][2]<=432&&!weightData[mesh.off+i*4+3];
  for(let k=0;k<count;k+=3){
   const tri=Array.from(indices.subarray(k,k+3));
   if(!tri.every(inWrist))continue;
   faces.push(tri);
   for(const i of tri)vertices.add(i);
  }
  // Ignore sharp seams already present in the undeformed mesh.
  const base=normals(rest,faces),seen=new Map(),edges=[];
  faces.forEach((face,i)=>face.forEach((a,k)=>{
   const b=face[(k+1)%3],key=Math.min(a,b)+'-'+Math.max(a,b);
   if(seen.has(key)){
    const j=seen.get(key),flat=angle(base,i,j);
    if(flat<30)edges.push({i,j,key,flat});
   }else seen.set(key,i);
  }));
  if(!edges.length)throw Error('Missing wrist triangles');
  const armX=side?-shoulderX:shoulderX,points=[];
  return (arm,row)=>{
   const rings=new Map();
   for(const i of vertices){
    const [x,y,z]=rest[i],weight=weightData[mesh.off+i*4+2]/255;
    const key=z+':'+weight;
    if(!rings.has(key))rings.set(key,elbowRing(arm,armX,z,weight));
    const ring=rings.get(key);
    points[i]=plus3(ring.center,plus3(mult3(ring.x,x-armX),mult3(ring.y,y)));
   }
   const n=normals(points,faces);
   for(const {i,j,key,flat} of edges){
    const peak=angle(n,i,j);
    if(!Number.isFinite(peak))throw Error('Invalid wrist normal at '+key);
    if(peak>row.peak)Object.assign(row,{peak,edge:key,rest:flat,lap:actor.lap});
    if(peak>=limit){row.lo=Math.min(row.lo??1,actor.lap);row.hi=Math.max(row.hi??0,actor.lap)}
   }
  };
 });
 const seat=targets('sofa')[0];
 actor.pos=seat.point;actor.yaw=standFacing(seat);enterSeat(seat);
 function sample(phase,target){
  const rows=['left','right'].map(side=>({phase,side,peak:0}));
  for(let i=0;i<1500;i++){
   const lap=actor.lap;
   updateMotion(1/120);
   if(!lap&&!actor.lap)continue;
   const {arms}=pose();
   wrists.forEach((measure,j)=>measure(arms[j],rows[j]));
   if(actor.lap===target)return rows;
  }
  throw Error('Timeout in '+phase);
 }
 const down=sample('lower',1);
 holdRequest(false,true);
 return down.concat(sample('regrip',0));
}
