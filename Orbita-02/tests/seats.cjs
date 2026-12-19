const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>0});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  for(const id of ['sofa','seat']){
   const result=await page.evaluate(id=>{
    const a=actor,q=targets(id)[0],tick=()=>updateMotion(1/120);
    a.pos=q.point;a.yaw=standFacing(q);enterSeat(q);
    for(let i=0;i<600;i++)tick();
    const height=()=>floorHeight(rootPoint())+(ground-at(pose().pelvis,0,0,hip)[2])*unit;
    const seated=height(),offset=dot(sub(rootPoint(),q.seatAt),vector(q.face));
    let peak=seated,drop=0,contact=null;
    halt();
    for(let i=0;i<600&&a.seat;i++){
     tick();
     const h=height();
     if(contact===null&&pose().legs.every(l=>l.f.up<.01))contact=1000*(h-seated);
     peak=Math.max(peak,h);
     if(a.sit>0&&a.sit<.52)drop=Math.max(drop,1000*(peak-h));
    }
    return {id,offset,contact,drop,done:!a.seat};
   },id);
   console.log(result);
   assert(result.done&&result.contact!==null&&result.contact<10&&result.drop<5);
   if(id==='sofa')assert(result.offset<-.09);
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
