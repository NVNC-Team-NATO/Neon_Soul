const {chromium}=require('playwright'),{pathToFileURL}=require('node:url'),path=require('node:path'),fs=require('node:fs');
const out=path.resolve(__dirname,'../preview');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:420,height:420}});
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>0});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  fs.mkdirSync(out,{recursive:true});
  console.log(await page.evaluate(clearance));
  for(const name of ['empty','left','right','move']){
   const data=await page.evaluate(review,name);
   fs.writeFileSync(path.join(out,'backrest-'+name+'.png'),Buffer.from(data,'base64'));
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
function review(name){
 const a=actor;
 if(!window.initial)window.initial=JSON.stringify(a);
 Object.assign(a,JSON.parse(window.initial));resetLayout();
 const grid=document.createElement('canvas');grid.width=W*3;grid.height=H*(name==='empty'||name==='move'?3:4);
 const ctx=grid.getContext('2d');
 let n=0;
 function shot(yaw,pitch,z=.71,label='',scale=515){
  camera.yaw=yaw*rad;camera.pitch=pitch*rad;camera.target=[...chairPosition(),z];
  camera.zoom=1;updateCamera(0);camera.zoom=scale/px;updateCamera(0);camera.zoom=2;
  gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);stageBegin();drawMesh(3);
  if(name!=='empty')drawBody(pose(),0);
  const x=n%3*W,y=Math.floor(n/3)*H;n++;
  ctx.fillStyle='#5c7792';ctx.fillRect(x,y,W,H);
  ctx.drawImage(canvas,x,y);ctx.fillStyle='white';ctx.font='14px sans-serif';ctx.fillText(label,x+9,y+19);
 }
 function until(test){
  for(let i=0;i<1800;i++){
   if(test())return;
   updateMotion(1/120);
  }
  throw Error('Timed out in '+a.task+' at '+a.entry);
 }
 if(name==='empty'){
  for(const yaw of [-90,0,90,-55,10,145])shot(yaw,12,.595,'',630);
  for(const yaw of [-120,35,135])shot(yaw,17,.41,'',410);
  // At the front and rear, no dark metal should show through the panel.
  for(const x of [0,2*W]){
   const pixels=ctx.getImageData(x,0,W,190).data;
   for(let i=0;i<pixels.length;i+=4)if(pixels[i]<70)throw Error('Visible post through backrest');
  }
 }else if(name==='move'){
  command('makeway');
  for(const [stage,t] of [['push',.42],['push',1.14],['restore',.73]]){
   until(()=>a.pass?.stage===stage&&a.pass.time>=t);
   for(const yaw of [-55,25,132])shot(yaw,12,.8,stage+' '+t);
  }
 }else{
  const side=name==='left'?0:1,slot=targets('seat')[side],dir=side?-1:1;
  a.pos=slot.point;a.yaw=standFacing(slot);command('seat');
  until(()=>a.seat?.id==='seat');
  for(const [t,yaw] of [[.48,45],[.97,-45],[1.32,30],[1.72,-40],[2.32,0],[3.19,18],[3.21,110],[3.99,0],[3.99,62]]){
   until(()=>a.entry>=t);shot(90+(yaw-90)*dir,9,.79,'sit '+t);
  }
  a.wave=2.15;until(()=>a.waveWeight>.95);shot(side?166:14,16,.85,'wave');
  command(targets('seat')[1-side].point);
  if(dist(a.pos,slot.point)<.1)throw Error('Expected opposite exit');
  for(const t of [1.75,.93]){
   until(()=>a.entry<=t);shot(90+67*dir,18,.78,'rise '+t);
  }
 }
 if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL error');
 return grid.toDataURL().split(',')[1];
}
// Intersect the actual pink triangles along X at the post tips and at
// each long edge's crossing with the middle of the seat cushion.
function clearance(){
 const {xyz,ind}=roomMeshes[3],colors=new Uint32Array(xyz.buffer);
 const pt=i=>Array.from(xyz.subarray(4*i,4*i+3));
 const pads=[],posts=[];
 for(let i=0;i<ind.length;i+=3){
  const tri=Array.from(ind.subarray(i,i+3),pt),paint=colors[4*ind[i]+3];
  if(paint===0xffa681e8)pads.push(tri);
  if(paint===0xff3b2521&&tri.every(([x])=>x> -1.20))posts.push(tri);
 }
 function margin([x,y,z]){
  let lo=Infinity,hi=-Infinity;
  for(const [a,b,c] of pads){
   const u=minus3(b,a),v=minus3(c,a),d=u[1]*v[2]-v[1]*u[2];
   if(Math.abs(d)<1e-10)continue;
   const s=((y-a[1])*v[2]-(z-a[2])*v[1])/d,t=((z-a[2])*u[1]-(y-a[1])*u[2])/d;
   if(s<0||t<0||s+t>1)continue;
   const hit=a[0]+u[0]*s+v[0]*t;
   lo=Math.min(lo,hit);hi=Math.max(hi,hit);
  }
  return Math.min(x-lo,hi-x)*1000;
 }
 const ends=[],seat=[];
 for(const tri of posts)for(let i=0;i<3;i++){
  const a=tri[i],b=tri[(i+1)%3];
  if(a[2]>.60)ends.push(margin(a));
  if(a[2]<.44&&b[2]>.44)seat.push(margin(blend3(a,b,(.44-a[2])/(b[2]-a[2]))));
 }
 const backMM=Math.min(...ends),seatMM=Math.min(...seat);
 if(!ends.length||!seat.length||backMM<5||seatMM<5)throw Error('Upright clearance in mm '+[backMM,seatMM]);
 return {backMM,seatMM};
}
