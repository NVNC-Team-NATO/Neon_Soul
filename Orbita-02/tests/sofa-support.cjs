const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  const src=fs.readFileSync(path.resolve(__dirname,'../Orbita.html'),'utf8')
   .replace('rigWeights(a);','rigWeights(a);window.skinData=a;')
   .replace('buffers.skin=gl.createBuffer()','window.weightData=wt;buffers.skin=gl.createBuffer()')
   .replaceAll('requestAnimationFrame(tick)','0');
  await page.setContent(require('./seat-contact.cjs')(src));
  const rows=await page.evaluate(check);
  console.table(rows);
  for(const r of rows){
   assert(r.lap&&r.hug&&r.aside&&r.rise);
   assert(r.minimum>=0&&r.hip<3&&r.thigh<3&&r.rim<3);
   assert(r.sole<150&&r.knee<535);
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
function check(){
 const a=actor,sofa=furniture.sofa,xyz=roomMeshes[4].xyz,rows=[];
 // Sample the incline and each bevel segment from the original sofa mesh.
 const initial=JSON.stringify(a),profile=[];
 for(let i=0;i<xyz.length;i+=4){
  const [x,y]=rot2(sub([xyz[i],xyz[i+1]],sofa.origin),-sofa.angle),z=xyz[i+2];
  if(Math.abs(x+.269)<.0002&&z>.41&&z<.47&&y<.18)profile.push([-y,z]);
 }
 profile.sort((a,b)=>a[0]-b[0]);
 if(profile.length!==6)throw Error('Unexpected sofa profile');
 const [[rear,base],[front,top]]=profile;
 for(const model of [nearModel,walkModel]){
  Object.assign(a,JSON.parse(initial));resetLayout();
  const results=[0,1].map(side=>({detail:model===nearModel?'near':'far',side,lap:0,hug:0,aside:0,rise:0,minimum:Infinity,hip:0,thigh:0,rim:0,sole:0,knee:0}));
  rows.push(...results);
  const parts=model.filter(o=>o.mode===4||o.mode===6).map(o=>({
   o,p:new Int16Array(skinData.buffer,o.xyz,o.n*3),x:new Float64Array(o.n),z:new Float64Array(o.n),y:new Float64Array(o.n),
   faces:o.parts.map(([off,n])=>new Uint16Array(skinData.buffer,off,n))
  }));
  const slot=targets('sofa')[0];
  a.pos=slot.point;a.yaw=standFacing(slot);enterSeat(slot);
  for(let t=1;t<=1960&&a.seat;t++){
   if(t===800)holdRequest(false,true);
   if(t===1200)holdRequest(true,false);
   if(t===1570)halt();
   updateMotion(1/120);
   if(a.sit<.5||t%6)continue;
   const pos=rootPoint(),offset=rot2(sub(pos,sofa.pos),-slot.face),level=floorHeight(pos)+ground*unit;
   const f=pose(),pad=seatSupport(pos);
   for(const {o,p,x,y,z,faces} of parts){
    deform(o,f);
    for(let j=0;j<o.n;j++){
     const A=p[3*j]/64,b=p[3*j+1]/64,c=p[3*j+2]/64+396.5;
     let u=0,v=0,w=0;
     for(let k=0;k<4;k++){
      const wt=weightData[o.off+j*4+k]/255;
      if(!wt)continue;
      const h=k*16;
      u+=wt*(A*stack[h]+b*stack[h+4]+c*stack[h+8]+stack[h+12]);
      v+=wt*(A*stack[h+1]+b*stack[h+5]+c*stack[h+9]+stack[h+13]);
      w+=wt*(A*stack[h+2]+b*stack[h+6]+c*stack[h+10]+stack[h+14]);
     }
     x[j]=u*unit;y[j]=-offset[1]-v*unit;
     z[j]=level-seatVertex(pad,v,w)*unit;
    }
    for(const side of (o.mode===6?[0,1]:[o.slot])){
     const row=results[side],l=f.legs[side];
     const cuts=o.mode===6?[.11,.14,.17]:[.235,.255,.275,front];
     const gap=cuts.map(()=>Infinity);
     for(const ind of faces)for(let j=0;j<ind.length;j++){
      let i=ind[j],k=ind[j%3===2?j-2:j+1];
      if((x[i]<0)!==!!side||y[k]<=y[i])continue;
      // A coarse triangle can cross the edge even if both vertices clear it.
      for(let j=1;j<profile.length;j++){
       const [d,h]=profile[j];
       if(y[i]<=d&&d<=y[k])row.minimum=Math.min(row.minimum,1000*(mix(z[i],z[k],(d-y[i])/(y[k]-y[i]))-h));
      }
      if(a.sit<.95)continue;
      for(let h=0;h<cuts.length;h++){
       const d=cuts[h];if(d<y[i]||d>y[k])continue;
       const surface=mix(base,top,(d-rear)/(front-rear));
       gap[h]=Math.min(gap[h],mix(z[i],z[k],(d-y[i])/(y[k]-y[i]))-surface);
      }
     }
     if(a.sit<.95)continue;
     row.minimum=Math.min(row.minimum,1000*Math.min(...gap));
     if(o.mode===6){row.hip=Math.max(row.hip,1000*Math.max(...gap));continue}
     row.rim=Math.max(row.rim,1000*gap.pop());
     row.thigh=Math.max(row.thigh,1000*Math.max(...gap));
     row.sole=Math.max(row.sole,l.f.up*unit*1000);
     row.knee=Math.max(row.knee,1000*(level-l.k[2]*unit));
     if(a.lap===1)row.lap++;
     if(a.hug>.95)row.hug++;
     if(a.pillowSide===1)row.aside++;
     if(a.rising)row.rise++;
    }
   }
  }
 }
 return rows;
}
