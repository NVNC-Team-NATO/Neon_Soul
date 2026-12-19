const {chromium}=require('playwright'),{pathToFileURL}=require('url'),path=require('path'),fs=require('fs'),assert=require('assert');
const out=path.resolve(__dirname,'../preview'),shots=!process.argv.includes('--check');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:1000,height:680}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.requestAnimationFrame=fn=>{window.testTick=fn;return 1}});
 await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
 const scan=await page.evaluate(function(shots){
 const result={},images={};
 const original=JSON.stringify(actor);
 function frame(tag,x,y,yaw=20,pitch=16,zoom=2.55){
   if(!shots)return;
   Object.assign(camera,{target:[x,y,.84],zoom,yaw:yaw*rad,pitch:pitch*rad});updateCamera(0);render();
   images[tag]=canvas.toDataURL('image/png').split(',')[1];
 }
 function fresh(){
  Object.assign(actor,JSON.parse(original));resetLayout();home();select();
 }
 const a=actor;
 function trial(name,req,n,logic=()=>{},stop=()=>false){
   const flags=new Set(),rec={ok:command(req),excursion:0,peakHand:0,peakFoot:0,peakPelvis:0,peakProp:0,stretch:0,grip:0,gripAvg:0,peakHips:0};
   let count=0,last=null,done=false;
   for(let i=0;i<n*120;i++){
     updateMotion(1/120);logic(i,frame);flags.add(a.task);
     const root=rootPoint(),f=pose();
     const point=p=>[...add(root,rot2(times(p,unit),a.yaw)),(ground-p[2])*unit+floorHeight(root)];
     const framePos={Pelvis:point(at(f.pelvis,0,0,430)),Prop:cushionPose().center};
     for(const [j,s] of [1,-1].entries()){
      const l=f.legs[j],arm=f.arms[j];
      const h=at(arm.hand,68*s,0,468),gr=gripFor(s);
      framePos['Hand'+j]=point(h);framePos['Foot'+j]=point([l.f.x,l.f.y,l.f.h]);
      if(![...l.shoe,...arm.hand,...h].every(Number.isFinite))throw Error('nonfinite pose');
      if(gr?.weight>.99){
        const gap=hypot(...minus3(gr.pos,h))*unit;
        rec.gripAvg+=gap;count++;
        if(gap>rec.grip){rec.grip=gap;rec.gripAt=[i,+a.entry.toFixed(2),j]}
      }
      const ext=hypot(...l.upper.slice(8,11));if(ext>rec.stretch){rec.stretch=ext;rec.stretchAt=[i,+a.entry.toFixed(2),j]}
     }
     if(last)for(const [key,pos] of Object.entries(framePos)){
        const k='peak'+key.replace(/[0-9]/,'');
        const mag=hypot(...minus3(pos,last[key]));
        if(mag>rec[k]){rec[k]=mag;rec[k+'At']=[i,+a.entry.toFixed(3),a.task]}
     }
     last=framePos;
     rec.excursion=Math.max(rec.excursion,dist(furniture.seat.pos,chairPosition()));
     if(a.task==='squeeze')rec.slow=(rec.slow||0)+1;
     if(!a.target&&!a.pass&&(a.task==='idle'||a.task==='seated')&&!a.rising&&!done){rec.duration=+(i/120).toFixed(2);done=true}
     if(stop(i))break;
   }
   rec.gripAvg/=Math.max(1,count);
   for(const key in rec)if(typeof rec[key]==='number')rec[key]=+rec[key].toFixed(4);
   Object.assign(rec,{tasks:[...flags],end:a.task,point:a.pos.map(x=>+x.toFixed(2)),delta:dist(chairPosition(),furniture.seat.pos)});
   result[name]=rec;
 }
 fresh();const base=furniture.seat.pos.slice();
 trial('chair','seat',10,(i,shot)=>{
  if(a.seat&&!a.rising)for(const [j,n] of [[.5,'touch'],[1,'out'],[1.65,'approach'],[2.27,'sit'],[2.91,'pulled'],[3.195,'hop'],[3.51,'tuck'],[3.99,'done']])if(Math.abs(a.entry-j)<.0042&&!(('chair-'+n) in images))shot('chair-'+n,-1.27,-.22,23,16,2.4);
 });
 trial('leave','plant',9,(i,shot)=>{if(i===181)shot('chair-rise',-1.23,-.23,43,28,2.5)});
 fresh();
 let sofaStart;
 trial('sofa','sofa',10,(i,shot)=>{
   if(a.seat)sofaStart??=i;
   if(a.seat&&!a.rising)for(const [j,n] of [[.6,'pickup'],[1.09,'lifting'],[1.61,'hold'],[1.96,'turn'],[2.55,'stand'],[3.4,'sit'],[4.11,'done']])if(Math.abs(a.entry-j)<.0042)shot('sofa-'+n, .96,-1.02,14,16);
 },i=>i-sofaStart===690);
 frame('sofa-lap',.99,-.83,-29,23,2.68);
 holdRequest(false,true);
 trial('hug','sofa',440/120,(i,shot)=>{if(i===173)shot('hug',.98,-.86,14,13,2.92)});
 holdRequest(true,false);
 trial('aside','sofa',274/120,(i,shot)=>{if([43,125,245].includes(i))shot('aside'+i,1,-.87,18,19,2.82)});
 trial('return','plant',12,(i,shot)=>{if(i===215||i===491)shot('return'+i,1,-.87,16,16)});
 fresh();
 trial('squeeze','night',13,(i,shot)=>{if(a.task==='squeeze'&&i%42===0)shot('gap'+i,-1.06,.05,27,31,2.36)});
 fresh();
 trial('push','makeway',16,(i,shot)=>{if(['push','restore'].includes(a.task)&&Math.abs(a.pass?.time-.91)<.005)shot(a.task,-1.29,-.07,33,28,2.54)});
 fresh();furniture.seat.pos=[-1.20,-.08];rebuild();
 result.blocked=[!!route(a.pos,targets('night')[0].point),!!slimNav.path(a.pos,targets('night')[0].point)];
 trial('auto','night',16);
 trial('back','plant',16);
 fresh();furniture.seat.turn=30*rad;furniture.seat.pos=[-.3,-1.23];a.pos=[.15,-1.81];rebuild();
 trial('angled','seat',12,(i,shot)=>{if(i===1180)shot('angled',-.3,-1.23,63,16)});
 fresh();
 trial('wave','plant',8,(i,shot)=>{if(i===430)a.wave=2.64;if(i===520)shot('wave',...a.pos,48,15)});
 home();updateCamera(0);render();
 return {result,images,gl:gl.getError()};
 },shots);
 for(const [k,v]of Object.entries(scan.images))fs.writeFileSync(path.join(out,k+'.png'),Buffer.from(v,'base64'));
 fs.writeFileSync(path.join(out,'motion.json'),JSON.stringify(scan.result,null,2));
 console.log('gl',scan.gl,'errors',errors);
 for(const [k,r]of Object.entries(scan.result)){
   if(k==='blocked'){console.log(k,r);continue}
   console.log(k,r.ok,r.duration,r.tasks.join('/'),r.point,r.excursion,r.delta,...[r.peakHand,r.peakFoot,r.peakProp,r.stretch,r.grip,r.gripAvg],JSON.stringify(r.gripAt));
 }
 assert(!errors.length&&scan.gl===0);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
