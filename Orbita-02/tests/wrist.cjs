const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  await page.setContent(fs.readFileSync(path.resolve(__dirname,'../Orbita.html'),'utf8').replaceAll('requestAnimationFrame(tick)','0'));
  const rows=await page.evaluate(check);
  console.table(rows);
  for(const row of rows){
   assert(row.restDeg<20&&row.flexDeg<25,row.side+' wrist bend');
   assert(row.twistDeg<5&&row.ringDeg<15,row.side+' wrist twist');
   assert(row.stepDeg<12&&row.jointMm<.1,row.side+' discontinuity');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

function check(){
 const a=actor,q=targets('sofa')[0];
 const rows=['left','right'].map(side=>({side,restDeg:0,flexDeg:0,twistDeg:0,ringDeg:0,stepDeg:0,jointMm:0}));
 const angle=(u,v)=>Math.acos(clamp(dot3(normalize3(u),normalize3(v)),-1,1))/rad;
 // Reconstruct the shader's lateral axis on either side of the wrist blend.
 function ring({upper,fore,hand},z){
  const t=clamp((z-324)/88),u=1-t,w=Math.round(255*smooth(390,437,z))/255;
  const a=upper.slice(8,11),b=fore.slice(8,11),c=.5*hypot(...plus3(a,b));
  const arc=normalize3(plus3(mult3(a,u*(u*c+t)),mult3(b,t*(t*c+u))));
  const tangent=blend3(arc,hand.slice(8,11),w);
  const axis=blend3(blend3(upper.slice(0,3),fore.slice(0,3),t),hand.slice(0,3),w);
  return cross3(cross3(tangent,axis),tangent);
 }
 let last;
 function until(done){
  for(let j=0;j<1600;j++){
   if(done())return;
   updateMotion(1/120);
   const arms=pose().arms;
   arms.forEach((arm,i)=>{
    const row=rows[i],{fore,hand}=arm,x=i?-shoulderX:shoulderX;
    const b=fore.slice(8,11),z=hand.slice(8,11),axis=fore.slice(0,3);
    if(last)for(const bone of ['upper','fore','hand'])for(const k of [0,8]){
     row.stepDeg=Math.max(row.stepDeg,angle(arm[bone].slice(k,k+3),last[i][bone].slice(k,k+3)));
    }
    if(!a.lap)return;
    const flex=angle(b,z);
    if(a.lap===1)row.restDeg=Math.max(row.restDeg,flex);
    row.flexDeg=Math.max(row.flexDeg,flex);
    // Remove the shortest rotation aligning the two bone directions before measuring twist.
    const across=minus3(axis,mult3(plus3(b,z),dot3(axis,z)/(1+dot3(b,z))));
    row.twistDeg=Math.max(row.twistDeg,angle(across,hand.slice(0,3)));
    row.ringDeg=Math.max(row.ringDeg,angle(ring(arm,405),ring(arm,415)));
    row.jointMm=Math.max(row.jointMm,1000*unit*hypot(...minus3(at(fore,x,0,416),at(hand,x,0,416))));
   });
   last=arms;
  }
  throw Error('Timed out in '+a.task);
 }
 a.pos=q.point;a.yaw=standFacing(q);a.clock=TAU/21;enterSeat(q);
 until(()=>a.lap===1);
 const end=a.clock+4;until(()=>a.clock>=end);
 holdRequest(false,true);until(()=>a.hug>.95);until(()=>a.lap===1);
 holdRequest(true);until(()=>a.lap<.74);holdRequest(false);until(()=>a.lap===1);
 halt();until(()=>!a.seat);
 return rows;
}
