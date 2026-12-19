const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  const src=fs.readFileSync(path.resolve(__dirname,'../Orbita.html'),'utf8')
    .replace('rigWeights(a);','rigWeights(a);window.skinData=a;')
    .replaceAll('requestAnimationFrame(tick)','0');
  await page.setContent(src);
  const result=await page.evaluate(()=>{
   const a=actor,initial=JSON.stringify(a),dt=1/120;
   a.wave=2.64;
   let mean=0,n=0;
   for(let j=0;j<320;j++){
    updateMotion(dt);
    const f=pose(),v=camera.yaw-a.yaw;
    const eye=[sin(v)*cos(camera.pitch),-cos(v)*cos(camera.pitch),-sin(camera.pitch)];
    if(f.wave>.995){mean+=dot3(f.arms[1].hand.slice(0,3),eye);n++}
   }
   const mesh=nearModel.find(o=>o.mode===3),raw=new Int16Array(skinData.buffer,mesh.xyz,mesh.n*3);
   const hands=[[],[]];
   for(let j=0;j<raw.length;j+=3){
    const p=[raw[j]/64,raw[j+1]/64,raw[j+2]/64+396.5];
    if(p[2]>=437)hands[+(p[0]<0)].push(p);
   }
   const trials=[0,1].map(side=>{
    Object.assign(a,JSON.parse(initial));resetLayout();
    const slot=targets('seat')[side];
    a.pos=slot.point;a.yaw=standFacing(slot);command('seat');
    let last,peak=0,when=0,minHip=1,hipAt=0,hop=0,support=0;
    for(let j=0;j<1350;j++){
     updateMotion(dt);
     if(!a.seat){if(last)break;continue}
     const f=pose(),arms=f.arms;
     for(const [i,s] of [1,-1].entries()){
      const {fore,hand}=arms[i];
      if(last){
       const prev=last[i].fore;
       let tr=0;
       for(const k of [0,4,8])tr+=dot3(normalize3(fore.slice(k,k+3)),normalize3(prev.slice(k,k+3)));
       const angle=Math.acos(clamp((tr-1)/2,-1,1))/rad;
       if(angle>peak){peak=angle;when=a.entry}
      }
      if(a.entry>.12){
       const goal=gripFor(s);
       if(goal?.weight>.99){
        const error=hypot(...minus3(goal.pos,at(hand,s*68,0,468)))*unit;
        if(chairLift()>0)hop=Math.max(hop,error);
        if(a.sit<1)support=Math.max(support,error);
       }
       // Conservative envelope of the shorts, in pelvis space.
       const m=f.pelvis;
       for(const [x,y,z] of hands[i]){
        const u=hand[0]*x+hand[4]*y+hand[8]*z+hand[12]-m[12];
        const v=hand[1]*x+hand[5]*y+hand[9]*z+hand[13]-m[13];
        const w=hand[2]*x+hand[6]*y+hand[10]*z+hand[14]-m[14];
        const dy=m[4]*u+m[5]*v+m[6]*w,dz=m[8]*u+m[9]*v+m[10]*w;
        if(dy< -54||dy>43||dz<380||dz>491)continue;
        const gap=(s*(m[0]*u+m[1]*v+m[2]*w)-77)*unit;
        if(gap<minHip){minHip=gap;hipAt=a.entry}
       }
      }
     }
     last=arms;
     if(a.task==='seated')command('plant');
    }
    if(!last||a.seat)throw Error('Incomplete chair sequence');
    return {side,peak,when,minHip,hipAt,hop,support};
   });
   return {palm:mean/n,trials};
  });
  console.log(result);
  assert(result.palm>.8);
  for(const r of result.trials){
   assert(r.peak<10);
   assert(r.minHip>=0);
   assert(r.hop<.018&&r.support<.006);
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
