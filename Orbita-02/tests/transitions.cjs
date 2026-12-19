const {chromium}=require('playwright'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>0});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  console.log(await page.evaluate(()=>{
   const a=actor,initial=JSON.stringify(a),dt=1/60,report=[];
   const check=(ok,msg)=>{if(!ok)throw Error(msg)};
   function until(done,sample=()=>{}){
    for(let i=0;i<1500;i++){if(done())return;updateMotion(dt);sample()}
    throw Error('Timeout in '+a.task);
   }
   for(const side of [0,1])for(const force of [false,true]){
    Object.assign(a,JSON.parse(initial));resetLayout();
    const slot=targets('seat')[side];
    a.pos=slot.point;a.yaw=standFacing(slot);
    check(command('seat'),'sit');until(()=>a.entry>.55);
    if(force)a.wave=2.64;
    until(()=>a.task==='seated',()=>check(!a.waveWeight,'wave while sitting down'));
    if(!force)a.wave=2.64;
    for(let i=0;i<50;i++)updateMotion(dt);
    check(a.waveWeight>.99,'wave did not start');
    const palm=hand=>{
     const [x,y,z]=at(hand,-68,0,468),p=rootPoint();
     return [...add(p,rot2([x*unit,y*unit],a.yaw)),floorHeight(p)+chairLift()+(ground-z)*unit];
    };
    let prev=palm(pose().arms[1].hand),peak=0,minDet=1,pushed=0,restore=false;
    check(command(force?'makeway':side?'plant':'night'),'exit');
    check(!!a.pass===force,'wrong route');
    const expected=force?dist(a.pass.base,a.pass.displaced):0;
    until(()=>!a.seat,()=>{
     const {hand,fore}=pose().arms[1],pt=palm(hand);
     peak=Math.max(peak,hypot(...minus3(pt,prev)));prev=pt;
     minDet=Math.min(minDet,dot3(fore.slice(0,3),cross3(fore.slice(4,7),fore.slice(8,11))));
     if(a.waveWeight)check(a.entry===a.seat.total&&!gripFor(-1),'wave overlapped support');
    });
    until(()=>!a.pass&&!a.target,()=>{
     if(a.pass?.stage==='restore')restore=true;
     pushed=Math.max(pushed,dist(chairPosition(),furniture.seat.pos));
    });
    check(peak<.10&&minDet>.8,'palm '+peak+' determinant '+minDet);
    if(force)check(expected>=.073-1e-7&&Math.abs(pushed-expected)<1e-7&&restore&&dist(chairPosition(),furniture.seat.pos)<1e-7,'chair displacement '+pushed);
    report.push({side,force,peak,minDet,pushed});
   }
   return report;
  }));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
