'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
const views=[
 ['room',34,25,1,[0,0,1.435]],
 ['window',68,17,2.35,[-2.4,0,1.45]],
 ['close',76,10,3.8,[-2.4,-.11,1.21]],
 ['side',43,14,3.35,[-2.45,.18,1.22]],
 ['high',62,44,2.6,[-2.45,0,1.26]]
];
(async()=>{
 const out=path.resolve(__dirname,'../preview');
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.clock.setFixedTime(new Date(2026,5,1,12));
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>1});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  for(const [name,yaw,pitch,zoom,target] of views){
   const {image,error}=await page.evaluate(({yaw,pitch,zoom,target})=>{
    Object.assign(camera,{yaw:yaw*rad,pitch:pitch*rad,zoom,target,follow:false});
    updateCamera(0);render();
    return {image:canvas.toDataURL(),error:gl.getError()};
   },{yaw,pitch,zoom,target});
   assert.equal(error,0,name);
   fs.writeFileSync(path.join(out,'green-'+name+'.png'),Buffer.from(image.split(',')[1],'base64'));
  }
  const stats=await page.evaluate(()=>{
   Object.assign(camera,{yaw:68*rad,pitch:17*rad,zoom:2.35,target:[-2.4,0,1.45]});updateCamera(0);
   function greens(t){
    actor.clock=t;gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);windowView();
    const data=new Uint8Array(4*W*H);gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,data);
    return Uint8Array.from({length:W*H},(_,i)=>data[4*i+1]>data[4*i]+16&&data[4*i+1]>data[4*i+2]+12);
   }
   const a=greens(0),b=greens(.7),mesh=roomMeshes[19];
   let flatFaces=0;
   for(let i=0;i<mesh.ind.length;i+=3){
    const p=mesh.ind[i]*4,q=mesh.ind[i+1]*4,r=mesh.ind[i+2]*4;
    for(let k=0;k<3;k++){
     if(mesh.xyz[p+k]===mesh.xyz[q+k]&&mesh.xyz[p+k]===mesh.xyz[r+k]){flatFaces++;break}
    }
   }
   return {vertices:mesh.xyz.length/4,triangles:mesh.ind.length/3,flatFaces,
    visible:a.reduce((n,p)=>n+p,0),moving:a.reduce((n,p,i)=>n+(p!==b[i]),0),error:gl.getError()};
  });
  console.log(stats);
  assert.equal(stats.error,0);
  assert.ok(stats.flatFaces<stats.triangles*.01,'Axis-aligned foliage faces');
  assert.ok(stats.visible>50000&&stats.moving>300);
  assert.ok(stats.vertices<65536);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
