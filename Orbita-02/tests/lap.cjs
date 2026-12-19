const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  await page.setContent(fs.readFileSync(path.resolve(__dirname,'../Orbita.html'),'utf8')
   .replace('rigWeights(a);','rigWeights(a);window.skinData=a;').replaceAll('requestAnimationFrame(tick)','0'));
  const report=await page.evaluate(check);
  console.table(report.contacts);
  console.log('Peak palm travel per 120 Hz step (mm)',report.step);
  assert(report.step<16);
  for(const row of report.contacts){
   const tolerance=row.part.includes('palm')?2:5;
   assert(row.minMm>-tolerance&&row.maxMm<tolerance,row.part+' lost contact');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

function check(){
 const a=actor,q=targets('sofa')[0],homePose=cushionPose();
 const contacts=['left palm','right palm','left thigh','right thigh'].map(part=>({part,minMm:Infinity,maxMm:-Infinity}));
 // Beyond the wrist blend and inner seam, each vertex belongs to a single bone.
 const shorts=nearModel.find(o=>o.mode===6),parts=[[],[],[],[]];
 for(const mesh of [shorts,nearModel.find(o=>o.mode===3)]){
  const xyz=new Int16Array(skinData.buffer,mesh.xyz,mesh.n*3);
  for(let i=0;i<xyz.length;i+=3){
   const x=xyz[i]/64,y=xyz[i+1]/64,z=xyz[i+2]/64+396.5;
   if(mesh===shorts?z>=477&&Math.abs(x)>17&&y<0:z>=437)parts[(mesh===shorts?2:0)+(x<0?1:0)].push([x,y,z]);
  }
 }
 function measure(f){
  const {xyz,ind}=roomMeshes[17],mat=cushionMatrix(),verts=[],tris=[];
  for(let j=0;j<xyz.length;j+=4)verts.push(actorSpace(at(mat,...xyz.slice(j,j+3))));
  for(let j=0;j<ind.length;j+=3){
   const p=verts[ind[j]],u=minus3(verts[ind[j+1]],p),v=minus3(verts[ind[j+2]],p);
   const det=u[0]*v[1]-v[0]*u[1];
   if(Math.abs(det)>1e-8)tris.push([p,u,v,det]);
  }
  deform(shorts,f);
  const matrices=[f.arms[0].hand,f.arms[1].hand,stack.slice(16,32),stack.slice(32,48)];
  parts.forEach((pts,i)=>{
   const sign=i<2?1:-1;let gap=Infinity;
   for(const pt of pts){
    const [x,y,z]=at(matrices[i],...pt);
    for(const [p,u,v,det] of tris){
     const dx=x-p[0],dy=y-p[1],s=(dx*v[1]-dy*v[0])/det,t=(dy*u[0]-dx*u[1])/det;
     if(s>=0&&t>=0&&s+t<=1)gap=Math.min(gap,sign*(p[2]+s*u[2]+t*v[2]-z)*unit*1000);
    }
   }
   const row=contacts[i];
   row.minMm=Math.min(row.minMm,gap);row.maxMm=Math.max(row.maxMm,gap);
  });
 }
 let step=0,last;
 function until(done){
  for(let i=0;i<1500;i++){
   if(done())return;
   const lap=a.lap;
   updateMotion(1/120);
   if(!lap&&!a.lap){last=null;continue}
   const f=pose(),c=cushionPose(),hands=f.arms.map(({hand},j)=>at(hand,j?-shoulderX:shoulderX,0,468));
   if(a.lap&&(!a.seat||a.sit!==1||a.pillowSide||a.hug>.01))throw Error('Moved before regripping');
   if(last)hands.forEach((p,j)=>{step=Math.max(step,hypot(...minus3(p,last[j]))*unit*1000)});
   last=hands;
   if(a.lap>=.55&&Math.abs(c.tilt+Math.PI/2+.25)>.15)throw Error('Released before flat');
   if(a.lap===1&&i%24===0){
    if(f.arms.some(({hand},j)=>hand[2]*(j?-1:1)>-.8))throw Error('Palm not facing down');
    measure(f);
   }
  }
  throw Error('Timeout in '+a.task);
 }
 a.pos=q.point;a.yaw=standFacing(q);enterSeat(q);
 until(()=>a.lap===1);
 const end=a.clock+4;until(()=>a.clock>=end);
 holdRequest(false,true);until(()=>a.hug>.95);
 if(cushionPose().tilt<-.5||cushionPose().center[2]<.83)throw Error('Hug stayed on lap');
 until(()=>a.lap===1);
 holdRequest(true);until(()=>a.lap<.73);
 holdRequest(false);until(()=>a.lap===1);
 a.putAside=true;a.pendingWave=true;
 until(()=>a.pillowSide===1&&a.waveWeight>.95);
 holdRequest(false);until(()=>a.lap===1);
 halt();until(()=>!a.seat);
 if(hypot(...minus3(cushionPose().center,homePose.center))>.001)throw Error('Cushion not replaced');
 return {step,contacts};
}
