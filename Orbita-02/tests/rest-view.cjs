/* node tests/rest-view.cjs --sheet | node tests/rest-view.cjs <ffmpeg.exe> */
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
   film.width=1200;film.height=600;grid.width=1920;grid.height=1280;
   const ctx=film.getContext('2d'),tiles=grid.getContext('2d');
   const target=[1.043,-.695,.904],rows=[];
   const angle=(a,b)=>Math.acos(clamp(dot3(normalize3(a),normalize3(b)),-1,1))/rad;
   const round=x=>+x.toFixed(1);
   let tick=-1;
   window.shot=([n,k])=>{
    while(tick<n){
     if(++tick===345)holdRequest(false,true);
     updateMotion(1/120);updateMotion(1/120);
    }
    if((n===344||n===576)&&actor.lap<.99)throw Error('Missing lap rest at '+n);
    if(n===426&&actor.hug<.95)throw Error('Missing hug');
    const frame=pose();
    if([248,279,303,344,426,518,542,576].includes(n)){
     frame.arms.forEach(({upper,fore,hand},i)=>{
      const s=i?-1:1,x=s*shoulderX;
      const arm=minus3(at(upper,x,0,368),at(frame.chest,x,0,shoulderH));
      rows.push({frame:n,side:i?'right':'left',dropMm:round(arm[2]*unit*1000),
       offVerticalDeg:round(angle(arm,[0,0,1])),outMm:round(s*arm[0]*unit*1000),
       wristDeg:round(angle(fore.slice(8,11),hand.slice(8,11)))});
     });
    }
    ctx.fillStyle='#26334d';ctx.fillRect(0,0,1200,600);
    for(const i of [0,1]){
     Object.assign(camera,{yaw:actor.yaw+i*Math.PI/2,pitch:0,target,zoom:1});
     updateCamera(0);camera.zoom=600/px;updateCamera(0);
     gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
     stageBegin();drawMesh(4);drawMesh(17,cushionMatrix());
     drawBody(frame,actor.blink>0&&actor.expression===0?1:actor.expression);
     ctx.drawImage(canvas,600*i,0);
    }
    ctx.fillStyle='#162238';ctx.fillRect(599,0,2,600);
    if(k!=null&&n===576)window.still=film.toDataURL('image/png').split(',')[1];
    ctx.font='bold 18px "Microsoft YaHei", sans-serif';
    ctx.fillStyle='#aff4dc';
    ctx.fillText('正面    '+(k==null?'0.5×':'#'+n),18,30);
    ctx.fillText('侧面',618,30);
    if(k==null)return film.toDataURL('image/jpeg',.96).split(',')[1];
    tiles.drawImage(film,k%3*640,Math.floor(k/3)*320,640,320);
    if(k===11)return grid.toDataURL('image/jpeg',.97).split(',')[1];
   };
   window.rows=rows;
  });
  fs.mkdirSync(out,{recursive:true});
  if(sheet){
   const marks=[225,238,248,258,268,279,288,294,298,303,310,322,
    334,344,350,356,362,369,377,386,396,410,426,450,
    472,484,495,506,512,518,524,530,536,542,576,614];
   for(const [i,n] of marks.entries()){
    const b=await page.evaluate(args=>window.shot(args),[n,i%12]);
    if(b)fs.writeFileSync(path.join(out,'rest-'+Math.floor(i/12)+'.jpg'),Buffer.from(b,'base64'));
   }
   fs.writeFileSync(path.join(out,'rest.png'),Buffer.from(await page.evaluate(()=>window.still),'base64'));
  }else{
   ff=spawn(process.argv[2]||'ffmpeg',['-v','error','-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-','-c:v','libx264','-crf','16','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',path.join(out,'Rest.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true});
   const done=once(ff,'close');
   for(let n=225;n<=614;n++){
    const b=await page.evaluate(n=>window.shot([n]),n);
    if(!ff.stdin.write(Buffer.from(b,'base64')))await once(ff.stdin,'drain');
   }
   ff.stdin.end();if((await done)[0])throw Error('Encoding failed');
  }
  console.table(await page.evaluate(()=>window.rows));
 }finally{if(ff?.stdin?.writable)ff.stdin.end();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
