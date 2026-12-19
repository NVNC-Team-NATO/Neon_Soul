/* node tests/slow.cjs <ffmpeg.exe>   |   --sheet exports sampled frames only. */
const {chromium}=require('playwright'),{pathToFileURL}=require('url'),path=require('path'),fs=require('fs');
const {spawn}=require('child_process'),{once}=require('events');
const out=path.resolve(__dirname,'../preview'),sheet=process.argv.includes('--sheet');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 let ff;
 try{
  const page=await browser.newPage({viewport:{width:600,height:600}});
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>0});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  const durations=await page.evaluate(()=>{
   const composite=document.createElement('canvas');composite.width=1200;composite.height=600;
   const ctx=composite.getContext('2d'),sky=ctx.createLinearGradient(0,0,0,600);
   sky.addColorStop(0,'#26314b');sky.addColorStop(1,'#566781');
   const initial=JSON.stringify(actor),a=actor;
   function until(test){
    for(let n=0;n<1500;n++){if(test())return;updateMotion(1/120)}
    throw Error('Timeout in '+a.task);
   }
   function seated(id,side){
    if(side!=null){
     const slot=targets(id)[side];a.pos=slot.point;a.yaw=standFacing(slot);
    }
    if(!command(id))throw Error('Unreachable '+id);
    until(()=>a.seat?.id===id);
   }
   const scenes=[
    ['挥手',3,()=>{a.expression=4},i=>{if(i===10)a.wave=2.64}],
    ['行走 · 转身 · 停下',2.6,()=>{command('shelf')},i=>{if(i===105)halt()}],
    ['拿枕 · 落座 · 双手搭枕 · 抱紧 · 放回',17,()=>seated('sofa'),i=>{
     if(i===345)holdRequest(false,true);
     if(i===565)holdRequest(true,false);
     if(i===702)halt();
    }],
    ...[0,1].map(s=>['粉椅 · '+(s?'远侧':'近侧')+'拉椅 · 小跳 · 起身',6.7,()=>seated('seat',s),i=>{if(i===257)halt()}]),
    ['侧身通过',3.4,()=>{command('night');until(()=>a.clock>=1.19)}],
    ['推椅让路 · 通过 · 复位',6.7,()=>{command('makeway');until(()=>a.pass?.stage==='push')}]
   ];
   function views(s){
    const root=rootPoint();
    if(s===0)return [[31,9,476,[-.55,-1.29,1.10]],[-113,13,677,[-.66,-1.36,1.20]]];
    if(s===1)return [[22,13,320,[...root,.79]],[107,10,320,[...root,.79]]];
    if(s===2){
     const close=smooth(2.48,3.56,a.entry);
     const front=smooth(2.48,4.1,a.entry);
     return [[45-74*front,13+10*front,313+43*close,[.94,-.98,.78-.06*close+.08*front]],[-78,17,323+93*close,[.94,-.96,.78-.05*close]]];
    }
    if(s<=4){
     const y=-.08+(s===3?-.23:.23)*(1-a.sit);
     return [[27,17,305,[-1.27,y,.78]],[-145,15,317,[-1.27,y,.78]]];
    }
    const center=[...lerp([-1.12,-.08],root,.75),.78];
    return [[35,35,298,center],[s===6?-85:95,12,320,center]];
   }
   function draw(s){
    const angles=views(s);
    // The wrist follows the camera. Evaluate its pose only once for both views.
    camera.yaw=angles[0][0]*rad;
    const frame=pose();
    ctx.fillStyle=sky;ctx.fillRect(0,0,1200,600);
    for(const [j,[yaw,pitch,scale,target]] of angles.entries()){
     Object.assign(camera,{yaw:yaw*rad,pitch:pitch*rad,target,zoom:1});
     updateCamera(0);camera.zoom=scale/px;updateCamera(0);
     gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
     if(!j){
      windowView();for(let i=0;i<16;i++)drawMesh(i);
     }else{
      stageBegin();
      for(let n=-12;n<=12;n++){
       const c=color4(106,123,147);
       strip([-3,n/4],[3,n/4],0,.003,c);strip([n/4,-3],[n/4,3],0,.003,c);
      }
      flush();stageBegin();
      if(s===2)drawMesh(4);
      if(s>=3)drawMesh(3);
     }
     if(!j||s===2)drawMesh(17,cushionMatrix());
     if(!j)drawClock();
     drawBody(frame,a.blink>0&&a.expression===0?1:a.expression);
     ctx.drawImage(canvas,600*j,0);
    }
    ctx.fillStyle='#152038';ctx.fillRect(599,0,2,600);
    ctx.font='bold 17px "Microsoft YaHei", sans-serif';
    const title=(s+1).toString().padStart(2,'0')+'    '+scenes[s][0];
    ctx.fillStyle='#152038df';ctx.fillRect(14,14,ctx.measureText(title).width+30,34);
    ctx.fillStyle='white';ctx.fillText(title,29,37);
    ctx.fillStyle='#a8f5dc';ctx.fillText('0.5×',1139,37);
   }
   const grid=document.createElement('canvas');grid.width=1440;grid.height=960;
   const seen=new Set();
   window.shot=([s,start,end,sample])=>{
    const [,duration,setup,event]=scenes[s];
    if(!start){seen.clear();Object.assign(a,JSON.parse(initial));resetLayout();home();setup()}
    for(let i=start;i<end;i++){
     if(event)event(i);
     updateMotion(1/120);updateMotion(1/120);
     seen.add(a.task);
     if(chairLift()>.02)seen.add('hop');
     if(a.hug>.95)seen.add('hug');
     if(a.lap===1)seen.add(seen.has('hug')?'relaxed':'lap');
     if(a.pillowSide>.99)seen.add('aside');
    }
    draw(s);
    if(end===duration*60){
     const chair=['pullout','hop','seated','rise','pushin'];
     const expected=[[],['walk','idle'],['pickup','seated','lap','hug','relaxed','aside','rise','replace'],chair,chair,['squeeze'],['push','restore']][s];
     for(const task of expected)if(!seen.has(task))throw Error('Missing '+task+' in scene '+(s+1));
     if(a.seat||a.pass||a.squeeze>.01||dist(chairPosition(),furniture.seat.pos)>.001)throw Error('Unfinished '+s+' '+a.task);
    }
    if(sample!=null){
     grid.getContext('2d').drawImage(composite,sample%3*480,Math.floor(sample/3)*240,480,240);
     if(end<duration*60)return;
    }
    return (sample==null?composite:grid).toDataURL('image/jpeg',.96).split(',')[1];
   };
   return scenes.map(s=>s[1]*60);
  });
  fs.mkdirSync(out,{recursive:true});
  let done;
  if(!sheet){
   ff=spawn(process.argv[2],['-v','error','-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-','-c:v','libx264','-crf','16','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',path.join(out,'Slow.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true});
   done=once(ff,'close');
  }
  for(const [s,n] of durations.entries()){
   const marks=[
    null,null,[1,39,124,223,283,318,432,552,649,692,950,1020],
    ...Array(2).fill([1,35,63,76,110,150,176,192,205,273,334,402]),
    null,[1,27,46,64,120,163,211,254,281,304,337,402]
   ][s];
   const count=sheet?12:n;
   let start=0;
   for(let k=0;k<count;k++){
    const end=sheet?(marks?.[k]??1+Math.round((n-1)*k/(count-1))):k+1;
    const b=await page.evaluate(args=>window.shot(args),[s,start,end,sheet?k:null]);
    start=end;
    if(sheet){if(b)fs.writeFileSync(path.join(out,'slow-'+s+'.jpg'),Buffer.from(b,'base64'))}
    else if(!ff.stdin.write(Buffer.from(b,'base64')))await once(ff.stdin,'drain');
   }
   console.log('Scene',s+1,'of',durations.length,n,'frames');
  }
  if(ff){ff.stdin.end();if((await done)[0])throw Error('Encoding failed')}
 }finally{if(ff?.stdin?.writable)ff.stdin.end();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
