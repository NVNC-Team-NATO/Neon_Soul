/* node tests/wrist-view.cjs --sheet | node tests/wrist-view.cjs <ffmpeg.exe> */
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
  await page.evaluate(()=>{
   resetLayout();home();
   if(!command('sofa'))throw Error('Sofa unreachable');
   for(let i=0;i<1500&&!actor.seat;i++)updateMotion(1/120);
   if(actor.seat?.id!=='sofa')throw Error('Sofa missing');
   const film=document.createElement('canvas'),grid=document.createElement('canvas');
   film.width=1200;film.height=600;grid.width=1920;grid.height=1200;
   const ctx=film.getContext('2d'),tiles=grid.getContext('2d');
   let tick=-1;
   window.shot=([n,k])=>{
    while(tick<n){
     if(++tick===345)holdRequest(false,true);
     updateMotion(1/120);updateMotion(1/120);
    }
    if((n===344||n===576)&&actor.lap<.99)throw Error('Missing lap rest at '+n);
    if(n===426&&actor.hug<.95)throw Error('Missing hug');
    const frame=pose(),center=cushionPose().center;
    ctx.fillStyle='#26334d';ctx.fillRect(0,0,1200,600);
    for(const [i,[yaw,pitch,scale,offset]] of [[-29,14,880,0],[14,20,985,.13]].entries()){
     const target=[center[0]+offset*cos(actor.yaw),center[1]+offset*sin(actor.yaw),center[2]+.074];
     Object.assign(camera,{yaw:yaw*rad,pitch:pitch*rad,target,zoom:1});
     updateCamera(0);camera.zoom=scale/px;updateCamera(0);
     gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
     stageBegin();drawMesh(4);drawMesh(17,cushionMatrix());
     drawBody(frame,actor.expression);
     ctx.drawImage(canvas,600*i,0);
    }
    ctx.fillStyle='#162238';ctx.fillRect(599,0,2,600);
    ctx.font='bold 24px sans-serif';
    ctx.fillStyle='#162238e8';ctx.fillRect(10,10,256,38);
    ctx.fillStyle='white';ctx.fillText('#'+n+'   lap '+actor.lap.toFixed(3),22,37);
    if(k==null)return film.toDataURL('image/jpeg',.96).split(',')[1];
    tiles.drawImage(film,k%4*480,Math.floor(k/4)*240,480,240);
    if(n===576)return film.toDataURL('image/png').split(',')[1];
    if(k===19)return grid.toDataURL('image/jpeg',.97).split(',')[1];
   };
  });
  fs.mkdirSync(out,{recursive:true});
  if(sheet){
   const marks=[231,248,260,270,278,282,285,288,291,294,297,300,303,306,309,312,318,328,337,344,
    345,347,349,351,353,355,357,359,361,363,365,368,372,379,386,393,410,426,445,465,
    476,484,492,500,507,512,515,518,521,524,527,530,533,536,539,542,552,564,576,590];
   for(const [i,n] of marks.entries()){
    const b=await page.evaluate(args=>window.shot(args),[n,i%20]);
    if(b)fs.writeFileSync(path.join(out,n===576?'wrist.png':'wrist-'+Math.floor(i/20)+'.jpg'),Buffer.from(b,'base64'));
   }
  }else{
   ff=spawn(process.argv[2]||'ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-','-c:v','libx264','-crf','16','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',path.join(out,'Wrist.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true});
   const done=once(ff,'close');
   for(let n=231;n<=590;n++){
    const b=await page.evaluate(n=>window.shot([n]),n);
    if(!ff.stdin.write(Buffer.from(b,'base64')))await once(ff.stdin,'drain');
   }
   ff.stdin.end();if((await done)[0])throw Error('Encoding failed');
  }
 }finally{if(ff?.stdin?.writable)ff.stdin.end();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
