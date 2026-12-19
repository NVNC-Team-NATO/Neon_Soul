const fs=require('fs'),path=require('path'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  const src=fs.readFileSync(path.resolve(__dirname,'../Orbita.html'),'utf8')
   .replace('rigWeights(a);','rigWeights(a);window.skinData=a;')
   .replace('buffers.skin=gl.createBuffer()','window.weightData=wt;buffers.skin=gl.createBuffer()')
   .replaceAll('requestAnimationFrame(tick)','0');
  await page.setContent(require('./seat-contact.cjs')(src));
  const results=await page.evaluate(check);
  console.table(results);
  for(const r of results){
   assert(r.seated>0&&r.walking>0&&r.rising>0);
   assert.equal(r.maxPairs,0);
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

function check(){
 const initial=JSON.stringify(actor),results=[];
 // Möller–Trumbore segment test. Ignore contact at an endpoint.
 function pierces(a,b,p,q,r){
  const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2];
  const u=q[0]-p[0],v=q[1]-p[1],w=q[2]-p[2];
  const i=r[0]-p[0],j=r[1]-p[1],k=r[2]-p[2];
  const h=y*k-z*j,l=z*i-x*k,m=x*j-y*i,det=u*h+v*l+w*m;
  if(Math.abs(det)<1e-9)return false;
  const dx=a[0]-p[0],dy=a[1]-p[1],dz=a[2]-p[2];
  const s=(dx*h+dy*l+dz*m)/det;
  if(s<0||s>1)return false;
  const f=dy*w-dz*v,g=dz*u-dx*w,o=dx*v-dy*u;
  const t=(x*f+y*g+z*o)/det;
  if(t<0||s+t>1)return false;
  const d=(i*f+j*g+k*o)/det;
  return d>1e-7&&d<1-1e-7;
 }
 function edges(a,b){
  return pierces(a[0],a[1],...b)||pierces(a[1],a[2],...b)||pierces(a[2],a[0],...b);
 }
 function count(o){
  const p=new Int16Array(skinData.buffer,o.xyz,o.n*3),pts=[];
  const support=seatSupport(rootPoint());
  deform(o,pose());
  for(let j=0;j<o.n;j++){
   const x=p[j*3]/64,y=p[j*3+1]/64,z=p[j*3+2]/64+396.5;
   const v=[0,0,0];
   for(let i=0;i<4;i++){
    const w=weightData[o.off+j*4+i]/255;
    if(!w)continue;
    for(let k=0;k<3;k++){
     const c=i*16+k;
     v[k]+=w*(x*stack[c]+y*stack[c+4]+z*stack[c+8]+stack[c+12]);
    }
   }
   v[2]=seatVertex(support,v[1],v[2]);
   if(!v.every(Number.isFinite))throw Error('Nonfinite shorts vertex');
   pts.push(v);
  }
  const triangles=[];
  for(const [off,n] of o.parts){
   const ind=new Uint16Array(skinData.buffer,off,n);
   for(let j=0;j<n;j+=3){
    const a=pts[ind[j]],b=pts[ind[j+1]],c=pts[ind[j+2]];
    triangles.push({points:[a,b,c],
     x0:Math.min(a[0],b[0],c[0]),x1:Math.max(a[0],b[0],c[0]),
     y0:Math.min(a[1],b[1],c[1]),y1:Math.max(a[1],b[1],c[1]),
     z0:Math.min(a[2],b[2],c[2]),z1:Math.max(a[2],b[2],c[2])});
   }
  }
  triangles.sort((a,b)=>a.x0-b.x0);
  let pairs=0;
  for(let i=0;i<triangles.length;i++){
   const a=triangles[i];
   for(let j=i+1;j<triangles.length;j++){
    const b=triangles[j];
    if(b.x0>a.x1)break;
    if(b.y0>a.y1||b.y1<a.y0||b.z0>a.z1||b.z1<a.z0)continue;
    if(a.points.some(v=>b.points.includes(v)))continue;
    if(edges(a.points,b.points)||edges(b.points,a.points))pairs++;
   }
  }
  return pairs;
 }
 for(const model of [nearModel,walkModel])for(const request of ['seat','sofa']){
  const o=model.find(o=>o.mode===6);
  const row={request,detail:o.light?'far':'near',walking:0,seated:0,rising:0,maxPairs:0,at:0,finalPairs:0};
  Object.assign(actor,JSON.parse(initial));resetLayout();command(request);
  for(let i=0;i<1800;i++){
   if(i===1200)halt();
   updateMotion(1/120);
   if(i%(actor.sit>0&&actor.sit<1?8:32)&&i!==1199)continue;
   const pairs=count(o);
   if(actor.walk>.5)row.walking++;
   if(actor.task==='seated')row.seated++;
   if(actor.rising)row.rising++;
   if(pairs>row.maxPairs){row.maxPairs=pairs;row.at=+actor.entry.toFixed(2)}
   if(i===1199)row.finalPairs=pairs;
  }
  results.push(row);
 }
 return results;
}
