/* node tests/side.cjs <ffmpeg.exe>   |   --sheet for contact sheets and lap.png */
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
  const lengths=await page.evaluate(()=>{
   const a=actor,initial=JSON.stringify(a),lengths=[675,1020];
   const film=document.createElement('canvas'),grid=document.createElement('canvas');
   film.width=1200;film.height=600;grid.width=1920;grid.height=1200;
   const ctx=film.getContext('2d'),sky=ctx.createLinearGradient(0,0,0,600);
   sky.addColorStop(0,'#26334d');sky.addColorStop(1,'#627993');
   function start(sofa){
    Object.assign(a,JSON.parse(initial));resetLayout();home();
    const id=sofa?'sofa':'seat';
    if(!sofa){
     const slot=targets(id)[0];a.pos=slot.point;a.yaw=standFacing(slot);
    }
    if(!command(id))throw Error('Unreachable '+id);
    for(let i=0;i<1500&&!a.seat;i++)updateMotion(1/120);
    if(a.seat?.id!==id)throw Error('Missing '+id);
   }
   function views(sofa){
    if(sofa){
     const back=smooth(.25,.97,a.sit);
     return [[-29,15,315+83*back,[.99,-.83,.78-.052*back]],
      [-119,5,316+67*back,[.99,-.8,.78-.075*back]]];
    }
    const focus=smooth(.06,.94,a.sit),angle=46*(1-smooth(.71,1.58,a.entry));
    return [[angle,6-5*focus,313+47*focus,[-1.31,-.21,.78-.1*focus]],
     [angle,.35,493+246*focus,[-1.27,-.21,.66-.1*focus]]];
   }
   function draw(sofa,n){
    const angles=views(sofa);
    camera.yaw=angles[0][0]*rad;
    const frame=pose();
    ctx.fillStyle=sky;ctx.fillRect(0,0,1200,600);
    for(const [j,[yaw,pitch,scale,target]] of angles.entries()){
     Object.assign(camera,{yaw:yaw*rad,pitch:pitch*rad,target,zoom:1});
     updateCamera(0);camera.zoom=scale/px;updateCamera(0);
     gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
     const floor=project(target,0)[1];
     ctx.fillStyle='#475972';ctx.fillRect(j*600,floor-20,600,620-floor);
     stageBegin();drawMesh(sofa?4:3);
     if(sofa)drawMesh(17,cushionMatrix());
     drawBody(frame,a.blink>0&&a.expression===0?1:a.expression);
     ctx.drawImage(canvas,600*j,0);
    }
    const title=sofa?(n<248?'拿枕落座':n<345?'靠背 · 枕放腿上':n<542?'抱紧 · 放回':n<565?'双手搭枕':n<702?'移到一侧':'起身还枕')
     :n<228?'01   拉椅落座':n<389?'02   提椅小跳':'03   起身离开';
    ctx.fillStyle='#162238';ctx.fillRect(599,0,2,600);
    ctx.font='bold 18px "Microsoft YaHei", sans-serif';
    ctx.fillStyle='#162238e8';ctx.fillRect(14,14,ctx.measureText(title).width+30,36);
    ctx.fillStyle='white';ctx.fillText(title,29,38);
    ctx.fillStyle='#aff4dc';ctx.fillText(sofa?'0.5×':'0.33×',1124,38);
   }
   const seen=new Set();
   window.shot=([s,from,to,k])=>{
    if(!from){start(s);seen.clear()}
    for(let n=from;n<to;n++){
     if(!s&&n===389)command('sofa');
     if(s&&n===345)holdRequest(false,true);
     if(s&&n===565)holdRequest(true,false);
     if(s&&n===702)halt();
     updateMotion(s?1/120:1/90);
     if(s)updateMotion(1/120);
     seen.add(a.task);
     if(chairLift()>.02)seen.add('hop');
     if(a.hug>.95)seen.add('hug');
     if(a.lap===1)seen.add(seen.has('hug')?'relaxed':'lap');
     if(a.pillowSide>.99)seen.add('aside');
    }
    if(to===lengths[s]){
     for(const phase of s?['pickup','seated','lap','hug','relaxed','aside','rise','replace']:['pullout','hop','seated','rise','pushin','walk'])
      if(!seen.has(phase))throw Error('Missing '+phase);
     if(a.seat||dist(chairPosition(),furniture.seat.pos)>.001)throw Error('Unfinished '+a.task);
    }
    draw(s,to-1);
    if(k==null)return film.toDataURL('image/jpeg',.96).split(',')[1];
    grid.getContext('2d').drawImage(film,k%4*480,Math.floor(k/4)*240,480,240);
    if(k===19)return grid.toDataURL('image/jpeg',.97).split(',')[1];
    if(s&&to===318)return film.toDataURL('image/png').split(',')[1];
   };
   return lengths;
  });
  fs.mkdirSync(out,{recursive:true});
  let done;
  if(!sheet){
   ff=spawn(process.argv[2]||'ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-','-c:v','libx264','-crf','16','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',path.join(out,'Side.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true});
   done=once(ff,'close');
  }
  const marks=[
   [1,39,85,125,149,162,175,188,201,214,225,234,243,252,261,270,279,288,297,304,
    310,325,340,351,360,366,369,372,375,378,381,384,387,390,393,396,400,412,442,518,
    520,532,543,554,565,576,587,598,609,620,631,642,653,664,675,702,735,765,790,900].map(n=>Math.round(n*.75)),
   [1,43,148,211,248,267,284,299,318,357,381,432,506,552,608,649,692,760,950,1020]
  ];
  for(const [s,count] of lengths.entries()){
   let from=0;
   for(let i=0;i<(sheet?marks[s].length:count);i++){
    const to=sheet?marks[s][i]:i+1;
    const b=await page.evaluate(args=>window.shot(args),[s,from,to,sheet?i%20:null]);
    from=to;
    if(sheet){
     const name=s?(to===318?'lap.png':'side-lap.jpg'):'side-'+['chair','hop','rise'][Math.floor(i/20)]+'.jpg';
     if(b)fs.writeFileSync(path.join(out,name),Buffer.from(b,'base64'));
    }else if(!ff.stdin.write(Buffer.from(b,'base64')))await once(ff.stdin,'drain');
   }
   console.log('Scene',s+1,count,'frames');
  }
  if(ff){ff.stdin.end();if((await done)[0])throw Error('Encoding failed')}
 }finally{if(ff?.stdin?.writable)ff.stdin.end();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
