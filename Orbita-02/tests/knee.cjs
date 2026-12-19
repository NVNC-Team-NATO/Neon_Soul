const {chromium}=require('playwright'),path=require('node:path'),{pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>0});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  const rows=await page.evaluate(()=>{
   const rows=[1,-1].map(side=>({side,upper:0,lower:0,above:false,returned:false}));
   const frames=()=>pose().legs.map(leg=>{
    const axes=m=>[0,4,8].map(k=>normalize3(m.slice(k,k+3)));
    return {upper:axes(leg.upper),lower:axes(leg.lower)};
   });
   let last=frames();
   function until(done){
    for(let i=0;i<1440;i++){
     if(done())return;
     updateMotion(1/120);
     const next=frames();
     rows.forEach((row,j)=>{
      for(const part of ['upper','lower']){
       const trace=next[j][part].reduce((sum,v,k)=>sum+dot3(v,last[j][part][k]),0);
       row[part]=Math.max(row[part],Math.acos(clamp((trace-1)/2,-1,1))/rad);
      }
      const z=next[j].upper[2][2];
      if(actor.seat&&z<0)row.above=true;
      if(row.above&&actor.rising&&z>0)row.returned=true;
     });
     last=next;
    }
    throw Error('Timeout in '+actor.task);
   }
   if(!command('sofa'))throw Error('Sofa unreachable');
   until(()=>actor.task==='seated');
   holdRequest(false,true);until(()=>actor.hug>.95);
   until(()=>actor.squeezePillow===0);
   holdRequest(true,false);until(()=>actor.pillowSide===1);
   halt();until(()=>!actor.seat);
   // A supported thigh stays below horizontal. Also exercise the old high-knee range.
   const relaxed=footPose;
   footPose=(t,s)=>{
    const f=relaxed(t,s),lift=63*smooth(.65,.97,actor.sit);
    return {...f,h:f.h-lift,up:f.up+lift};
   };
   const slot=targets('sofa')[0];
   actor.pos=slot.point;actor.yaw=standFacing(slot);enterSeat(slot);
   last=frames();
   until(()=>actor.task==='seated');
   halt();until(()=>!actor.seat);
   return rows;
  });
  console.table(rows);
  for(const row of rows){
   assert(row.above&&row.returned,'Thigh must cross horizontal in both directions');
   assert(row.upper<10&&row.lower<10,'Leg rotated by at least 10 degrees in one step');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
