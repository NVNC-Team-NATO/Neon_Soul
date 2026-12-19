/* Offline frame export. Usage: node tests/clip.cjs <ffmpeg.exe> */
const {chromium}=require('playwright'),{pathToFileURL}=require('url'),path=require('path'),{spawn}=require('child_process'),{once}=require('events');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 let ff;
 try{
 const page=await browser.newPage({viewport:{width:1200,height:750}});
 await page.addInitScript(()=>{window.requestAnimationFrame=f=>{window.testFrame=f;return 1}});
 await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
 await page.evaluate(()=>{
   const composite=document.createElement('canvas');composite.width=canvas.width;composite.height=canvas.height;
   const ctx=composite.getContext('2d'),sky=ctx.createRadialGradient(540,270,2,540,270,870);
   sky.addColorStop(0,'#495573');sky.addColorStop(.48,'#343e5a');sky.addColorStop(1,'#20283f');
   const initial=JSON.stringify(actor);
   function start(id,yaw,pitch,zoom,target){
    Object.assign(actor,JSON.parse(initial));resetLayout();home();
    Object.assign(camera,{yaw:yaw*rad,pitch:pitch*rad,zoom,target});
    if(id&&!command(id))throw Error('Cannot start '+id);
    if(id==='seat'||id==='sofa'){
     for(let j=0;j<1200&&!actor.seat;j++)updateMotion(1/120);
     if(actor.seat?.id!==id)throw Error('Cannot reach '+id);
    }
   }
   const chair=96,gap=324,sofa=510;
   let lifted=false,crossed=false;
   window.shot=i=>{
    if(i===0){
     start(null,23,9,4.38,[-.56,-1.24,1.18]);
     actor.expression=4;
    }
    if(i===6)actor.wave=2.64;
    if(i===chair)start('seat',29,15,2.42,[-1.3,-.23,.79]);
    if(i===chair+141){
     const [entry,exit]=targets('seat');
     if(!lifted||actor.task!=='seated'||dist(actor.pos,entry.point)>1e-6||
        !command('night')||dist(actor.pos,exit.point)>1e-6)throw Error('Expected opposite chair exit');
    }
    if(i===gap){
     if(actor.seat||dist(chairPosition(),furniture.seat.pos)>1e-6)throw Error('Chair not restored');
     start('night',43,27,2.94,[-1.06,.05,.8]);
     for(let j=0;j<48;j++)updateMotion(1/120);
    }
    if(i===sofa){
     if(!crossed||actor.squeeze>.01)throw Error('Expected sideways passage');
     start('sofa',45,15,2.48,[.93,-.95,.79]);
    }
    for(let j=0;j<4;j++){
     const tick=(i-sofa)*4+j;
     if(tick===690)holdRequest(false,true);
     if(tick===1130)holdRequest(true,false);
     if(tick===1404)halt();
     updateMotion(1/120);
    }
    if(i>=chair&&i<gap){
     if(chairLift()>.02)lifted=true;
     const t=(i-chair)/30,close=smooth(1.2,2.75,t),turn=smooth(3.8,5.9,t);
     camera.yaw=(29-12*close+37*turn)*rad;
     camera.pitch=(15-4*close+8*turn)*rad;
     camera.zoom=2.42+.32*close-.18*turn;
     camera.target=[-1.3-.08*close+.1*turn,-.23+.15*close+.25*turn,.79-.09*close+.1*turn];
    }
    if(i>=gap&&i<sofa){
     if(actor.squeeze>.95)crossed=true;
     camera.yaw=(43-20*smooth(1.5,4,(i-gap)/30))*rad;
     camera.target=[...lerp([-1.06,.05],rootPoint(),.82),.8];
    }
    if(i>=sofa){
     const t=(i-sofa)/30,close=smooth(2.5,3.8,t)-smooth(11.7,13.3,t);
     const front=smooth(3.2,5.25,t)-smooth(9.5,11.7,t);
     camera.yaw=(45-74*front)*rad;
     camera.pitch=(15+8*front)*rad;
     camera.zoom=2.38+.66*close-.52*front;
     camera.target=[.93+.04*close,-.95+.07*close,.77-.09*close+.11*front];
    }
    updateCamera(0);render();
    ctx.fillStyle=sky;ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(canvas,0,0);
    return composite.toDataURL('image/jpeg',.965).split(',')[1];
   };
 });
 ff=spawn(process.argv[2],['-v','error','-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','-','-c:v','libx264','-crf','16','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart',path.resolve(__dirname,'../preview/Orbita.mp4')],{stdio:['pipe','ignore','inherit'],windowsHide:true});
 const done=once(ff,'close');
 for(let i=0;i<1020;i++){
  const b=await page.evaluate(i=>window.shot(i),i);
  if(!ff.stdin.write(Buffer.from(b,'base64')))await once(ff.stdin,'drain');
  if(i%100===0)console.log(i,await page.evaluate(()=>[actor.task,actor.seat?.id,actor.target?.id]));
 }
 ff.stdin.end();if((await done)[0])throw Error('Encoding failed');
 }finally{if(ff?.stdin?.writable)ff.stdin.end();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
