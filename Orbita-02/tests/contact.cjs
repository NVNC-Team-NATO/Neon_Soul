/* Sample the two skinned body LODs against triangle solids. This is a
   conservative diagnostic; aligned contact and actual overlap differ. */
const fs=require('fs'),path=require('path'),{chromium}=require('playwright');
(async()=>{
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
try{
 const page=await browser.newPage();
 const src=fs.readFileSync(path.resolve(__dirname,'../Orbita.html'),'utf8')
  .replace('rigWeights(a);','rigWeights(a);window.skinData=a;')
  .replace('buffers.skin=gl.createBuffer()','window.weightData=wt;buffers.skin=gl.createBuffer()')
  .replaceAll('requestAnimationFrame(tick)','0');
 await page.setContent(require('./seat-contact.cjs')(src));
 const report=await page.evaluate(check,{stride:+process.argv[2]||8,quality:process.argv[3]||'far'});
 console.log(JSON.stringify(report,null,0));
 fs.writeFileSync(path.resolve(__dirname,'../preview/contact-'+(process.argv[3]||'far')+'.json'),JSON.stringify(report,null,2));
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
function check({stride,quality}){
 const initial=JSON.stringify(actor),result={};
 const cell=v=>Math.floor(v*28);
 function shape(o,index){
   const pts=[];let lo=[10,10,10],hi=[-10,-10,-10];
   for(let j=0;j<o.xyz.length;j+=4){
    const v=Array.from(o.xyz.slice(j,j+3));pts.push(v);
    for(let i=0;i<3;i++){lo[i]=Math.min(lo[i],v[i]);hi[i]=Math.max(hi[i],v[i])}
   }
   const grid=[new Map(),new Map(),new Map()];
   for(let i=0;i<o.ind.length;i+=3){
    const a=pts[o.ind[i]],b=pts[o.ind[i+1]],c=pts[o.ind[i+2]];
    for(let k=0;k<3;k++){
     const u=(k+1)%3,v=(k+2)%3,du=b[u]-a[u],dv=b[v]-a[v],eu=c[u]-a[u],ev=c[v]-a[v],det=du*ev-dv*eu;
     if(Math.abs(det)<1e-10)continue;
     const item=[a[u],a[v],a[k],ev/det,-eu/det,-dv/det,du/det,b[k]-a[k],c[k]-a[k]];
     for(let r=cell(Math.min(a[u],b[u],c[u]));r<=cell(Math.max(a[u],b[u],c[u]));r++){
       for(let t=cell(Math.min(a[v],b[v],c[v]));t<=cell(Math.max(a[v],b[v],c[v]));t++){
        const id=r*2048+t;
        if(!grid[k].has(id))grid[k].set(id,[]);grid[k].get(id).push(item);
       }
     }
    }
   }
   function depth(x,y,z){
    if(x<lo[0]||x>hi[0]||y<lo[1]||y>hi[1]||z<lo[2]||z>hi[2])return 0;
    const p=[x,y,z];let depth=10;
    for(let k=0;k<3;k++){
     const u=p[(k+1)%3],v=p[(k+2)%3],list=grid[k].get(cell(u)*2048+cell(v));
     if(!list)return 0;
     let count=0;
     for(const tri of list){
      const dx=u-tri[0],dy=v-tri[1],s=dx*tri[3]+dy*tri[4],t=dx*tri[5]+dy*tri[6];
      if(s<0||t<0||t+s>1)continue;
      const hit=tri[2]+tri[7]*s+tri[8]*t-p[k];
      if(hit>0)count++;
      depth=Math.min(depth,Math.abs(hit));
     }
     if(count%2===0)return 0;
    }
    return depth;
   }
   return {index,lo,hi,key:o.name.split('_')[1]||o.name,depth};
 }
 const objects=[2,3,4,5,9,11,17].map(i=>shape(roomMeshes[i],i));
 const pieces=(quality==='near'?nearModel:walkModel).filter(o=>/^(Soft cheeks|Bob|Milk|Shorts|Upper|Tube|Sneaker)/.test(o.name)&&!o.name.startsWith('Upper arc')).map(mesh=>{
    const o=mesh.light&&mesh.mode===3?nearModel.find(o=>o.mode===3):mesh;
    const p=new Int16Array(skinData.buffer,o.xyz,o.n*3),which=new Uint8Array(o.n);
    if(o.mode===3){const [off,n]=o.parts[1];for(const j of new Uint16Array(skinData.buffer,off,n))which[j]=1}
    return {o,p,which};
 });
 // Match the arm shader's rational arc and wrist blend once per ring.
 function elbowRing(arm,armX,z,wrist){
   const {upper,fore,hand}=arm,a=upper.slice(8,11),b=fore.slice(8,11);
   const t=clamp((z-324)/88),u=1-t,c=.5*hypot(...plus3(normalize3(a),normalize3(b)));
   const arc=mult3(minus3(mult3(b,t*t),mult3(a,u*u)),44/(u*u+2*c*t*u+t*t));
   const center=plus3(at(upper,armX,0,368),plus3(arc,mult3(b,Math.max(z-412,0))));
   const direction=normalize3(plus3(mult3(a,u*(u*c+t)),mult3(b,t*(t*c+u))));
   const tangent=normalize3(blend3(direction,hand.slice(8,11),wrist));
   const axis=blend3(blend3(upper.slice(0,3),fore.slice(0,3),t),hand.slice(0,3),wrist);
   const y=normalize3(cross3(tangent,axis));
   return {center:blend3(center,at(hand,armX,0,z),wrist),x:cross3(y,tangent),y};
 }
 function sample(tag,time){
   const f=pose(),pos=rootPoint(),h=floorHeight(pos)+chairLift();
   const root=compose(translate(...pos,h+ground*unit),rotate(0,0,actor.yaw),[unit,0,0,0,0,unit,0,0,0,0,-unit,0,0,0,0,1]);
   const tests=[],support=seatSupport(pos);
   for(const obj of objects){
    const mat=obj.index===17?cushionMatrix():transformOf(roomMeshes[obj.index].obj);
    const m=product([mat[0],mat[4],mat[8],0,mat[1],mat[5],mat[9],0,mat[2],mat[6],mat[10],0,0,0,0,1],translate(-mat[12],-mat[13],-mat[14]));
    const q=at(m,...pos,.85);
    if(obj.index!==17&&(q[0]<obj.lo[0]-.68||q[0]>obj.hi[0]+.68||q[1]<obj.lo[1]-.68||q[1]>obj.hi[1]+.68))continue;
    tests.push([obj,product(m,root)]);
   }
   for(const {o,p,which} of pieces){
    deform(o,f);const m=stack.slice();
    const other=[...f.arms[1].upper,...f.arms[1].fore,...f.arms[1].hand,...f.chest];
    const rings=o.mode===3?new Map():null;
    for(let j=0;j<o.n;j++){
     const x=p[j*3]/64,y=p[j*3+1]/64,z=p[j*3+2]/64+396.5;
     const b=which[j]?other:m;
     let u=0,v=0,w=0;
     const off=o.off+j*4;
     if(rings&&z>324&&z<437&&weightData[off+3]<255){
       const armX=which[j]?-shoulderX:shoulderX,skin=weightData[off+3]/255;
       const wrist=weightData[off+2]/(255-weightData[off+3]);
       const key=which[j]+':'+z+':'+wrist;
       if(!rings.has(key))rings.set(key,elbowRing(f.arms[which[j]],armX,z,wrist));
       const ring=rings.get(key);
       const pt=plus3(ring.center,plus3(mult3(ring.x,x-armX),mult3(ring.y,y)));
       [u,v,w]=skin?blend3(pt,at(f.chest,x,y,z),skin):pt;
     }else for(let i=0;i<4;i++){
       const a=weightData[o.off+j*4+i]/255;if(!a)continue;
       const k=i*16;
       u+=a*(x*b[k]+y*b[k+4]+z*b[k+8]+b[k+12]);
       v+=a*(x*b[k+1]+y*b[k+5]+z*b[k+9]+b[k+13]);
       w+=a*(x*b[k+2]+y*b[k+6]+z*b[k+10]+b[k+14]);
     }
     if(o.mode===4||o.mode===6)w=seatVertex(support,v,w);
     for(let l=0;l<tests.length;l++){
       const pair=tests[l],q=pair[1],obj=pair[0];
       const ox=u*q[0]+v*q[4]+w*q[8]+q[12],oy=u*q[1]+v*q[5]+w*q[9]+q[13],oz=u*q[2]+v*q[6]+w*q[10]+q[14];
       const d=obj.depth(ox,oy,oz)*1e3;
       if(d<(stride===13?9:1.8))continue;
       const part=o.mode===3?z>415?'palm':'arm':o.name.split(' ')[0].split('.')[0];
       const key=part+'-'+obj.key+(stride===13?'-'+Math.floor(actor.entry*3):''),best=result[tag][key];
       if(!best||best[0]<d)result[tag][key]=[Math.round(d*10)/10,+time.toFixed(3),+actor.entry.toFixed(3),...[ox,oy,oz].map(a=>+a.toFixed(3))];
     }
    }
   }
 }
 function trial(tag,req,seconds,setup){
  Object.assign(actor,JSON.parse(initial));resetLayout();if(setup)setup();
  result[tag]={};command(req);
  for(let i=0;i<seconds*120;i++){
   if(tag==='chair'&&i===850)halt();
   if(tag==='sofa'&&i===840)holdRequest(false,true);
   if(tag==='sofa'&&i===1100)holdRequest(true,false);
   if(tag==='sofa'&&i===1270)halt();
   updateMotion(1/120);
   if(i%stride===0)sample(tag,i/120);
  }
 }
 trial('chair','seat',11.1);
 trial('sofa','sofa',16);
 trial('gap','night',7);
 trial('push','makeway',12);
 trial('blocked','night',14,()=>{furniture.seat.pos=[-1.20,-.08];rebuild()});
 trial('angled','seat',7,()=>{furniture.seat.turn=30*rad;furniture.seat.pos=[-.3,-1.23];actor.pos=[.15,-1.81];rebuild()});
 return result;
}
