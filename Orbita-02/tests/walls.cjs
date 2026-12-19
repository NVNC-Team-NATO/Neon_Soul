'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const views=[
 ['room',34,25,1,[0,0,1.435]],
 ['corner',35,37,3.8,[-2.35,2.15,2.65]],
 ['corner-side',76,9,3,[-2.35,2.15,2.65]],
 ['corner-high',14,69,3.8,[-2.35,2.15,2.65]],
 ['panel',25,12,3.3,[-1.46,2.15,1.12]],
 ['window',68,17,2.35,[-2.4,0,1.45]],
 ['base',42,46,3.8,[-2.35,2.16,.2]],
 ['end',39,32,3.8,[2.28,2.2,1.48]],
 ['low',14,9,.74,[0,0,1.435]]
];
(async()=>{
 const out=path.resolve(__dirname,'../preview');
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1152,height:800}});
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>1});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  for(const [name,yaw,pitch,zoom,target] of views){
   const {image,error}=await page.evaluate(({yaw,pitch,zoom,target})=>{
    Object.assign(camera,{yaw:yaw*rad,pitch:pitch*rad,zoom,target,follow:false});
    updateCamera(0);render();
    return {image:canvas.toDataURL(),error:gl.getError()};
   },{yaw,pitch,zoom,target});
   assert.equal(error,0,name);
   fs.writeFileSync(path.join(out,'wall-'+name+'.png'),Buffer.from(image.split(',')[1],'base64'));
  }
  // Reproject the same physical points as the camera rotates. The original
  // top faces alternated colors inside the 20 x 10 cm overlap.
  const failures=await page.evaluate(()=>{
   const failures=[];
   for(let step=0;step<=20;step++){
    Object.assign(camera,{yaw:(14+step*3.1)*rad,pitch:(23+step*2)*rad,zoom:2.5+step*.065,target:[-2.43,2.2,2.73]});
    updateCamera(0);render();
    const pixels=new Uint8Array(4*W*H);
    gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    for(const x of [-2.56,-2.52,-2.48,-2.44]){
     for(const [y,rgb] of [[2.16,0x575e7b],[2.23,0x76748b],[2.26,0x76748b],[2.29,0x76748b],[2.36,0x76748b]]){
      const [u,v]=project([x,y],2.8),i=4*((H-1-Math.floor(v))*W+Math.floor(u));
      const actual=(pixels[i]<<16)+(pixels[i+1]<<8)+pixels[i+2];
      if(actual!==rgb||pixels[i+3]!==255)failures.push({step,x,y,actual,rgb});
     }
    }
   }
   return failures;
  });
  assert.equal(failures.length,0,JSON.stringify(failures.slice(0,3)));
  console.log('Rendered',views.length,'wall views, 21 camera angles, 420 stable samples');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
