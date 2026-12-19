const {chromium}=require('playwright'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>0});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  console.log(await page.evaluate(()=>{
   const a=actor,initial=JSON.stringify(a),o=furniture.seat,dt=1/120;
   const check=(ok,msg)=>{if(!ok)throw Error(msg)};
   function reset(){Object.assign(a,JSON.parse(initial));resetLayout()}
   function until(done){
    for(let i=0;i<2000;i++){if(done())return;updateMotion(dt)}
    throw Error('Timeout in '+a.task);
   }
   function feet(){
    return [1,-1].map(s=>{
     const f=footPose(0,s);
     return [...add(rootPoint(),rot2([f.x*unit,f.y*unit],a.yaw)),f.up*unit];
    });
   }
   let exits=0;
   for(const turn of [0,30*rad])for(const side of [0,1]){
    reset();
    if(turn){o.pos=[-.3,-1.23];o.turn=turn;rebuild()}
    const slots=targets('seat'),slot=slots[side],exit=slots[1-side];
    a.pos=slot.point;a.yaw=standFacing(slot);
    check(command('seat'),'entry');until(()=>a.task==='seated');
    const prev=feet(),root=rootPoint(),chair=chairPosition();
    check(command(turn?exit.point:side?'plant':'night'),'exit');
    check(dist(a.pos,exit.point)<1e-7,'wrong side '+side+' turn '+turn);
    check(dist(rootPoint(),root)<1e-7&&dist(chairPosition(),chair)<1e-7&&
      feet().every((p,j)=>dist(p,prev[j])<1e-7),'pose jump');
    until(()=>!a.seat);
    check(dist(chairPosition(),o.pos)<1e-7,'chair drift');exits++;
   }
   reset();
   const [open,closed]=targets('seat');
   furniture.plant.pos=closed.point;rebuild();
   a.pos=open.point;a.yaw=standFacing(open);
   check(command('seat'),'blocked entry');until(()=>a.task==='seated');
   check(command('sofa')&&dist(a.pos,open.point)<1e-7,'blocked exit');
   const report={exits};
   for(const mode of ['night','reverse','halt','blocked']){
    reset();
    if(mode==='blocked'){o.pos=[-1.20,-.08];rebuild()}
    check(command('night'),'night');
    let prev=feet(),peak=0,slip=0,yaw,steps=0,pushed=false;
    for(let i=0;i<2200;i++){
     if(mode==='reverse'&&i===358)check(command('plant'),'reverse');
     if(mode==='halt'&&i===318){yaw=a.yaw;halt()}
     updateMotion(dt);
     if(a.pass?.amount>.9)pushed=true;
     const next=feet();
     if(a.squeeze>.001){
      check(Math.min(...next.map(f=>f[2]))<1e-5,'both lifted '+mode+' '+i);
      next.forEach((f,j)=>{
       const d=dist(f,prev[j]);peak=Math.max(peak,d);
       if(f[2]+prev[j][2]<1e-6)slip=Math.max(slip,d);
       if(f[2]>.01&&prev[j][2]<=.01)steps++;
      });
     }
     prev=next;
     if(!a.target&&!a.pass&&!a.feet.length)break;
    }
    check(!a.target&&!a.pass&&steps>1&&peak<.04&&slip<.001,mode+' '+[steps,peak,slip]);
    if(mode==='halt')check(Math.abs(angleDiff(yaw,a.yaw))<.05,'halt turned');
    if(mode==='blocked')check(pushed&&dist(chairPosition(),o.pos)<1e-7,'restore');
    report[mode]={steps,peak,slip};
   }
   return report;
  }));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
