const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>0});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  const results=await page.evaluate(()=>{
   const initial=JSON.stringify(actor),a=actor,dt=1/120;
   function until(test){
    for(let i=0;i<1800;i++){
     if(test())return;
     updateMotion(dt);
    }
    throw Error('Timed out in '+a.task+' at '+a.entry);
   }
   function start(side){
    Object.assign(a,JSON.parse(initial));resetLayout();
    const slot=targets('seat')[side];
    a.pos=slot.point;a.yaw=standFacing(slot);command('seat');
    until(()=>a.seat?.id==='seat');
   }
   return [0,1].map(side=>{
    start(side);
    let pull=0,peak=0,flight=0,drift=0,slip=0,feet,step=0;
    const base=furniture.seat.pos;
    until(()=>{
     const h=chairLift(),chair=chairPosition();
     pull=Math.max(pull,dist(base,chair));peak=Math.max(peak,h);
     if(h>0)flight+=dt;
     if(a.entry>=3&&a.entry<=3.46){
      const next=[1,-1].map(s=>{
       const f=footPose(0,s);
       return [...add(rootPoint(),rot2(times([f.x,f.y],unit),a.yaw)),f.up*unit+h];
      });
      if(!feet)feet=next;
      for(let i=0;i<2;i++)slip=Math.max(slip,dist(feet[i],next[i]),Math.abs(next[i][2]));
     }
     return a.task==='seated';
    });
    const landed=chairPosition();
    command('plant');
    until(()=>{
     if(a.sit>0||phaseTrack().reach<.999&&a.entry>.6)drift=Math.max(drift,dist(landed,chairPosition()),chairLift());
     return !a.seat;
    });
    const restored=dist(chairPosition(),base);
    for(const t of [.53,1.48,2.41,3.08]){
     start(side);until(()=>a.entry>=t);
     command('plant');
     until(()=>t===3.08?a.entry>=3.21:a.entry<t-.12);
     command('seat');
     let prev=chairPosition();
     for(let i=0;i<600;i++){
      updateMotion(dt);
      step=Math.max(step,dist(prev,chairPosition()));prev=chairPosition();
     }
     if(a.task!=='seated'||a.rising||a.finishHop||a.target)throw Error('Failed reseat at '+t);
    }
    command('plant');until(()=>a.rising&&a.sit<.54);
    command('seat');until(()=>a.task==='seated');
    for(let i=0;i<240;i++)updateMotion(dt);
    if(a.rising||a.task!=='seated'||a.target)throw Error('Reseat interrupted');
    return {side,pull,peak,flight,advance:pull-dist(base,landed),drift,slip,restored,step};
   });
  });
  for(const r of results){
   console.log(r);
   assert(Math.abs(r.pull-.145)<1e-6&&Math.abs(r.advance-.065)<1e-6);
   assert(r.peak>.022&&r.peak<.024&&r.flight>.25&&r.flight<.30);
   assert(r.drift<1e-6&&r.slip<1e-6&&r.restored<1e-6&&r.step<.005);
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
