/* node tests/time-view.cjs --sheet | node tests/time-view.cjs <ffmpeg.exe> */
const {chromium}=require('playwright'),{pathToFileURL}=require('url'),path=require('path'),fs=require('fs');
const {spawn}=require('child_process'),{once}=require('events');
const out=path.resolve(__dirname,'../preview'),sheet=process.argv.includes('--sheet');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 let ff;
 try{
  const page=await browser.newPage({viewport:{width:1200,height:600}});
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>0});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  await page.evaluate(()=>{
   const film=document.createElement('canvas'),grid=document.createElement('canvas');
   film.width=1200;film.height=600;grid.width=1440;grid.height=1440;
   const ctx=film.getContext('2d'),tiles=grid.getContext('2d');
   const start=localTimeSeconds(),pad=n=>String(Math.floor(n)).padStart(2,'0');
   // Override only this isolated page's time source. Both views sample the same instant.
   actor.pos=[.45,.93];
   let instant;
   localTimeSeconds=()=>instant;
   function view(yaw,pitch,zoom,target,x,width){
    Object.assign(camera,{yaw:yaw*rad,pitch:pitch*rad,zoom,target,follow:false});
    updateCamera(0);render();
    if(roomTime!==instant||gl.getError())throw Error('Time preview render failed');
    ctx.drawImage(canvas,(1200-width)/2,0,width,600,x,0,width,600);
   }
   window.shot=([n,k])=>{
    const live=n<90;
    // Three whole minutes per frame keep the second hand steady during the time lapse.
    instant=live?(start+n/30)%86400:5*3600+(n-90)*180;
    actor.clock=n/30;
    ctx.fillStyle='#26334d';ctx.fillRect(0,0,1200,600);
    view(live?5:10,9,live?6.78:4.65,[clockX+(live?.011:.022),2.03,clockZ+.025],0,live?1200:420);
    if(!live){
     view(68,17,2.42,[-2.4,0,1.54],420,780);
     ctx.fillStyle='#162238';ctx.fillRect(419,0,2,600);
    }
    const hms=pad(instant/3600)+':'+pad(instant/60%60);
    const label=live?'本地实时  ·  '+hms+':'+pad(instant%60):'昼夜预览  ·  '+hms;
    ctx.font='bold 21px "Microsoft YaHei", sans-serif';
    ctx.fillStyle='#162238e6';ctx.beginPath();ctx.roundRect(18,18,ctx.measureText(label).width+30,43,10);ctx.fill();
    ctx.fillStyle='#aff4dc';ctx.fillText(label,33,47);
    if(k==null)return film.toDataURL('image/jpeg',.96).split(',')[1];
    tiles.drawImage(film,k%2*720,Math.floor(k/2)*360,720,360);
    if(k===7)return grid.toDataURL('image/jpeg',.97).split(',')[1];
   };
  });
  fs.mkdirSync(out,{recursive:true});
  if(sheet){
   const marks=[0,89,90,115,230,355,375,449];
   for(const [k,n] of marks.entries()){
    const b=await page.evaluate(args=>window.shot(args),[n,k]);
    if(b)fs.writeFileSync(path.join(out,'time.jpg'),Buffer.from(b,'base64'));
   }
  }else{
   ff=spawn(process.argv[2]||'ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-','-c:v','libx264','-crf','16','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',path.join(out,'Time.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true});
   const done=once(ff,'close');
   for(let n=0;n<450;n++){
    const b=await page.evaluate(n=>window.shot([n]),n);
    if(!ff.stdin.write(Buffer.from(b,'base64')))await once(ff.stdin,'drain');
   }
   ff.stdin.end();if((await done)[0])throw Error('Encoding failed');
  }
 }finally{if(ff?.stdin?.writable)ff.stdin.end();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
