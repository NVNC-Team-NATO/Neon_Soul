const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
// CPU counterpart of the loaded thigh and shorts in the vertex shader.
function seatVertex(pad,y,z){
 if(!pad[2])return z;
 if(pad[2]<0){
  const d=pad[1]-y,edge=Math.max(0,d-5);
  const floorZ=pad[0]-.052*d-.1+.013*edge*edge;
  const gap=floorZ-z,loaded=gap-12*(1-smooth(12,38,gap));
  const contact=.5*(loaded+Math.sqrt(loaded*loaded+7+60*smooth(-104,-70,pad[1])));
  return mix(z,floorZ-contact,-pad[2]*(1-smooth(17,26,edge)));
 }
 const edge=Math.max(0,pad[1]-y-11),floorZ=pad[0]-.08+.008*edge*edge,gap=floorZ-z;
 const loaded=gap-11*(1-smooth(10,52,gap));
 const contact=.5*(loaded+Math.sqrt(loaded*loaded+1));
 return mix(z,floorZ-contact,pad[2]*(1-smooth(9,32,edge))*smooth(-38,-17,gap));
}
module.exports=src=>src.replace('rigWeights(a);',()=>seatVertex+'\nrigWeights(a);window.seatVertex=seatVertex;');

if(require.main===module)(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  const src=fs.readFileSync(path.resolve(__dirname,'../Orbita.html'),'utf8')
   .replace('rigWeights(a);','rigWeights(a);window.skinData=a;')
   .replace('buffers.skin=gl.createBuffer()','window.weightData=wt;buffers.skin=gl.createBuffer()')
   .replaceAll('requestAnimationFrame(tick)','0');
  await page.setContent(module.exports(src));
  const rows=await page.evaluate(check);
  console.table(rows);
  for(const r of rows){
   assert(r.sitting&&r.hop&&r.rising);
   assert(r.minGap>=0&&r.maxGap<1&&r.seatedLip<1);
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

function check(){
 const initial=JSON.stringify(actor),chair=furniture.seat,xyz=roomMeshes[3].xyz,rows=[];
 // Read the four front bevel rings from the straight centre of the cushion.
 const profile=[];
 for(let i=0;i<xyz.length;i+=4){
  const x=chair.origin[0]-xyz[i],y=xyz[i+1]-chair.origin[1],z=xyz[i+2];
  if(x>.2&&y>0&&y<.101&&z>.45&&z<.49)profile.push([x,z]);
 }
 profile.sort((a,b)=>a[0]-b[0]);
 if(profile.length!==4)throw Error('Unexpected seat profile');
 const [[front,top],,,[end]]=profile;
 for(const model of [nearModel,walkModel]){
  const parts=model.filter(o=>o.mode===4||o.mode===6).map(o=>({
   o,p:new Int16Array(skinData.buffer,o.xyz,o.n*3),x:new Float64Array(o.n),z:new Float64Array(o.n),
   faces:o.parts.map(([off,n])=>new Uint16Array(skinData.buffer,off,n))
  }));
  for(const side of [0,1])for(const turn of [0,30]){
   Object.assign(actor,JSON.parse(initial));resetLayout();
   if(turn){chair.turn=turn*rad;chair.pos=[-.3,-1.23];rebuild()}
   const slot=targets('seat')[side];
   actor.pos=slot.point;actor.yaw=standFacing(slot);enterSeat(slot);
   const row={detail:model===nearModel?'near':'far',side,turn,sitting:0,hop:0,rising:0,minGap:Infinity,maxGap:0,seatedLip:0};
   for(let t=1;t<=850&&actor.seat;t++){
    if(t===493)halt();
    updateMotion(1/120);
    if(actor.sit<.65)continue;
    const pos=rootPoint(),offset=rot2(sub(pos,chairPosition()),-chair.turn),base=floorHeight(pos)+ground*unit;
    const f=pose(),pad=seatSupport(pos);
    let gap=Infinity,lip=Infinity,left=Infinity,right=Infinity;
    for(const {o,p,x,z,faces} of parts){
     deform(o,f);
     for(let j=0;j<o.n;j++){
      const a=p[3*j]/64,b=p[3*j+1]/64,c=p[3*j+2]/64+396.5;
      let u=0,v=0,w=0;
      for(let k=0;k<4;k++){
       const wt=weightData[o.off+j*4+k]/255;
       if(!wt)continue;
       const h=k*16;
       u+=wt*(a*stack[h]+b*stack[h+4]+c*stack[h+8]+stack[h+12]);
       v+=wt*(a*stack[h+1]+b*stack[h+5]+c*stack[h+9]+stack[h+13]);
       w+=wt*(a*stack[h+2]+b*stack[h+6]+c*stack[h+10]+stack[h+14]);
      }
      x[j]=-offset[0]-v*unit;
      z[j]=base-seatVertex(pad,v,w)*unit;
      if(x[j]>end)continue;
      let height=top;
      for(let k=1;k<4;k++)if(x[j]>profile[k-1][0]){
       const [x0,z0]=profile[k-1],[x1,z1]=profile[k];
       height=mix(z0,z1,(x[j]-x0)/(x1-x0));
      }
      gap=Math.min(gap,z[j]-height);
      const y=offset[1]-u*unit;
      if(Math.abs(y)<.098&&x[j]<front-.02){
       if(y<0)left=Math.min(left,z[j]-top);
       else right=Math.min(right,z[j]-top);
      }
     }
     // The decimated legs can span a bevel even when both endpoints clear it.
     for(const ind of faces)for(let j=0;j<ind.length;j++){
      let a=ind[j],b=ind[j%3===2?j-2:j+1];
      if(x[a]>x[b])[a,b]=[b,a];
      if(x[b]<front||x[a]>end)continue;
      for(const [d,h] of profile)if(x[a]<d&&d<x[b]){
       const clearance=mix(z[a],z[b],(d-x[a])/(x[b]-x[a]))-h;
       gap=Math.min(gap,clearance);
       if(d===front)lip=Math.min(lip,clearance);
      }
     }
    }
    if(gap*1000<row.minGap){row.minGap=gap*1000;row.at=t}
    if(actor.task==='seated')row.seatedLip=Math.max(row.seatedLip,1000*lip);
    if(actor.sit>=.9){
     const stage=actor.rising?'rising':chairLift()>0?'hop':'sitting';
     row[stage]++;
     row.maxGap=Math.max(row.maxGap,1000*left,1000*right);
    }
   }
   rows.push(row);
  }
 }
 return rows;
}
