'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{chromium}=require('playwright');
(async()=>{
 const out=path.resolve(__dirname,'../preview');
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:832,height:640}});
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>1});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  const cases=[
   ['noon',12,0,0],['quarter',3,15,0],['half',6,30,0],['night',21,47,23.5],
   ['before',23,59,59.875],['after',0,0,.125],['close',10,10,36.5]
  ];
  for(const [name,h,m,s] of cases){
   const result=await page.evaluate(({name,h,m,s})=>{
    const RealDate=Date,instant=new Date(2026,10,12,h,m,Math.floor(s),s%1*1000);
    window.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[instant.getTime()]))}};
    const close=name==='close';
    Object.assign(camera,{yaw:(close?14:34)*rad,pitch:(close?9:25)*rad,zoom:8,target:[-1.339,2.03,2.043]});
    updateCamera(0);render();window.Date=RealDate;
    const pixels=new Uint8Array(W*H*4);
    gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
    function sample(deg,length,y){
     const a=deg*rad;
     const [x,z]=project([-1.339+sin(a)*length,y],2.043+cos(a)*length);
     const i=4*((H-1-Math.floor(z))*W+Math.floor(x));
     return (pixels[i]<<16)+(pixels[i+1]<<8)+pixels[i+2];
    }
    const failures=[];
    function check(id,color,actual){if(actual!==color)failures.push([id,color.toString(16),actual.toString(16)])}
    const hour=h*30+m/2+s/120,minute=m*6+s/10,second=s*6;
    check('second',0xf58057,sample(second,.153,2.0332));
    if(['night','close','quarter','half'].includes(name)){
     check('minute',0x363953,sample(minute,.131,2.0338));
     check('hour',0x21253b,sample(hour,.09,2.0344));
    }
    if(name==='noon'){
     for(let i=1;i<12;i++)check('index '+i,0x363953,sample(i*30,.161,2.035));
     for(let i=1;i<36;i++)check('empty '+i,0xc1c7db,sample(i*10,.087,2.0344));
    }
    if(name==='half')check('index 12',0x363953,sample(0,.172,2.035));
    return {time:roomTime,failures,image:canvas.toDataURL(),error:gl.getError()};
   },{name,h,m,s});
   fs.writeFileSync(path.join(out,'clock-'+name+'.png'),Buffer.from(result.image.split(',')[1],'base64'));
   assert.equal(result.error,0,name);
   assert.equal(result.time,h*3600+m*60+s,name);
   assert.deepEqual(result.failures,[],name+' '+JSON.stringify(result.failures));
  }
  const sweep=await page.evaluate(()=>{
   const RealDate=Date,instant=new Date(2026,10,12,4,23);
   window.Date=class extends RealDate{constructor(){super(instant.getTime())}};
   Object.assign(camera,{yaw:34*rad,pitch:25*rad,zoom:8});
   updateCamera(0);
   const rgb=new Uint8Array(4),misses=[];
   function orange(second){
    const a=second*6*rad;
    const [x,y]=project([-1.339+.149*sin(a),2.0332],2.043+.149*cos(a));
    gl.readPixels(Math.floor(x),H-1-Math.floor(y),1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgb);
    return rgb[0]>225&&rgb[2]<120;
   }
   for(let i=0;i<=60;i++){
    instant.setSeconds(i,250);render();
    if(!orange(i+.25)||orange(i-.75))misses.push(i);
   }
   window.Date=RealDate;
   return misses;
  });
  assert.deepEqual(sweep,[]);
  const [before,value,after]=await page.evaluate(()=>{
   const real=()=>{const t=new Date();return ((t.getHours()*60+t.getMinutes())*60+t.getSeconds())*1000+t.getMilliseconds()};
   const start=real();render();return [start,Math.round(roomTime*1000),real()];
  });
  assert.ok((value-before+86400000)%86400000<=(after-before+86400000)%86400000);
  console.log('Clock passed',cases.length,'rendered times, a full second-hand sweep and live local time');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
