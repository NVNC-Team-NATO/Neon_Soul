'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const times=['06:15','12:00','18:15','21:00','04:00','19:15','23:59:59','00:00'];
const views=[[68,17,2.04,[-2.4,0,1.54]],[43,14,2.25,[-2.45,.18,1.41]],[62,44,2.3,[-2.45,0,1.26]]];
(async()=>{
 const out=path.resolve(__dirname,'../preview');
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:960,height:620},timezoneId:'Asia/Shanghai'});
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>1});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  await page.evaluate(()=>{
   window.sheet=document.createElement('canvas');
   sheet.width=W*2+8;sheet.height=H*2+8;
   const ctx=sheet.getContext('2d');ctx.fillStyle='#232940';ctx.fillRect(0,0,sheet.width,sheet.height);
  });
  for(const [view,angles] of views.entries()){
   const samples={};
   for(const [idx,time] of times.entries()){
    const [h,m,s=0]=time.split(':').map(Number);
    await page.clock.setFixedTime(new Date(Date.UTC(2026,5,h===0?2:1,h-8,m,s)));
    const stats=await page.evaluate(({angles,time,view,idx})=>{
     const [yaw,pitch,zoom,target]=angles;
     Object.assign(camera,{yaw:yaw*rad,pitch:pitch*rad,zoom,target,follow:false});
     updateCamera(0);render();
     if(view===0&&idx<4){
      const x=(idx%2)*(W+8),y=(idx>>1)*(H+8),ctx=sheet.getContext('2d');
      ctx.drawImage(canvas,x,y);ctx.fillStyle='#202644df';ctx.beginPath();
      ctx.roundRect(x+20,y+20,102,44,12);ctx.fill();
      ctx.fillStyle='#fffbef';ctx.font='bold 24px Segoe UI';ctx.fillText(time,x+38,y+51);
     }
     gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);windowView();
     const pixels=new Uint8Array(4*W*H);gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
     let n=0,brightness=0,warm=0,change=0;
     for(let i=0;i<pixels.length;i+=4){
      if(!pixels[i+3])continue;
      const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      n++;brightness+=(r+g+b)/3;
      if(r>205&&r>b+48&&g>120)warm++;
      if(idx===7)for(let k=i;k<i+3;k++)change=Math.max(change,Math.abs(pixels[k]-window.before[k]));
     }
     if(idx===6)window.before=pixels;
     return {clock:roomTime,error:gl.getError(),brightness:brightness/n,warm,change,n};
    },{angles,time,view,idx});
    assert.equal(stats.clock,h*3600+m*60+s);
    assert.equal(stats.error,0);
    samples[time]=stats;
    assert.equal(stats.n,samples['06:15'].n,'Window mask changed with time');
   }
   const dawn=samples['06:15'],noon=samples['12:00'],sunset=samples['18:15'];
   const twilight=samples['19:15'],night=samples['21:00'],early=samples['04:00'];
   assert.ok(noon.brightness>145&&night.brightness<110,'Noon and night contrast');
   assert.ok(dawn.brightness>sunset.brightness&&sunset.brightness>twilight.brightness&&twilight.brightness>night.brightness,'Twilight');
   assert.ok(sunset.warm>noon.warm+1000&&night.warm>early.warm+150,'Evening warmth and lit windows');
   assert.ok(samples['00:00'].change<2,'Discontinuity at midnight');
   console.log('View',view,'noon/night brightness',noon.brightness.toFixed(1),night.brightness.toFixed(1),'warm pixels at night',night.warm,'midnight delta',samples['00:00'].change);
   if(!view){
    const image=await page.evaluate(()=>sheet.toDataURL('image/jpeg',.96));
    fs.writeFileSync(path.join(out,'daylight.jpg'),Buffer.from(image.split(',')[1],'base64'));
   }
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
