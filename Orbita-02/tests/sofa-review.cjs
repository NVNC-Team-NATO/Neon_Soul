/* node tests/sofa-review.cjs  |  build Orbita.html first */
const {chromium}=require('playwright'),{pathToFileURL}=require('url'),path=require('path'),fs=require('fs');
const out=path.resolve(__dirname,'../preview');
// Action, view relative to sofa, elevation, sofa turn. Shift the sofa in the last eight runs.
const runs=[
 ['rest',0,12,0],['profile',-90,0,0],['wrists',-33,27,15],['hug',45,8,-15],
 ['aside',-55,24,25],['wave',15,5,10],['stop-hug',-68,9,-10],['stop-side',61,34,35],
 ['stop-wave',-22,16,30],['far',30,19,5]
];
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:352,height:352}});
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>0});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  await page.evaluate(setup);
  fs.mkdirSync(out,{recursive:true});
  const rows=[];
  for(const [i,args] of runs.entries()){
   const {image,...row}=await page.evaluate(args=>window.review(args),[i,...args]);
   const file='sofa-'+String(i+1).padStart(2,'0')+'-'+args[0]+'.jpg';
   fs.writeFileSync(path.join(out,file),Buffer.from(image,'base64'));
   rows.push(row);
  }
  console.table(rows);
  if(rows.some(r=>r.flags))process.exitCode=1;
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

function setup(){
 const a=actor,initial=JSON.stringify(a),sofa=furniture.sofa,mesh=roomMeshes[4],{xyz,ind,ibo}=mesh;
 // Restrict the side cutaway to the near rail, fasteners and support posts.
 const kept=[],colors=new Uint32Array(xyz.buffer,xyz.byteOffset,xyz.length);
 for(let j=0;j<ind.length;j+=3){
  const tri=ind.subarray(j,j+3);
  const color=colors[4*ind[j]+3],post=color===0xff3b2521;
  const rail=color===0xff745955||color===0xff533936||color===0xff608bd1;
  if(tri.every(i=>(post||rail&&xyz[4*i+2]>.48)&&rot2(sub(xyz.subarray(4*i,4*i+2),sofa.origin),-sofa.angle)[0]<-.30))continue;
  kept.push(...tri);
 }
 const cut=new Uint16Array(kept),buffer=bufferOf(gl.ELEMENT_ARRAY_BUFFER,cut);
 const mm=v=>1000*hypot(...v),round=v=>+v.toFixed(2);
 const angle=(b,c)=>Math.acos(clamp(dot3(normalize3(b),normalize3(c)),-1,1))/rad;
 window.review=([index,mode,view,pitch,turn])=>{
  for(const key of Object.keys(a))delete a[key];
  Object.assign(a,JSON.parse(initial));resetLayout();home();
  if(index>=2)sofa.pos=[index%2?1:.85,index%3?-.75:-.88];
  sofa.turn=turn*rad;
  if(!legalPlacement(sofa,a.pos))throw Error('Illegal '+mode);
  rebuild();
  const slot=targets('sofa')[0],start=cushionPose(),grid=document.createElement('canvas');
  grid.width=W*5;grid.height=H*5;
  const ctx=grid.getContext('2d'),sky=ctx.createLinearGradient(0,0,0,H);
  sky.addColorStop(0,'#26334d');sky.addColorStop(1,'#627993');
  a.pos=slot.point;a.yaw=standFacing(slot);a.clock=index*TAU/21;a.phase=index/10;
  camera.yaw=slot.face+view*rad;camera.pitch=pitch*rad;
  if(!command('sofa'))throw Error('No sofa '+mode);
  for(let i=0;i<120&&!a.seat;i++)updateMotion(1/120);
  if(a.seat?.id!=='sofa')throw Error('No entry '+mode);
  let tick=0,n=0,f,c,prev,bend=0,bendAt=0,turnAt=0,flat=0,grip=0,step=0,rotateStep=0,lapFrames=0;
  const flags=new Set(),seen=new Set();
  function next(){
   if(++tick>3000)throw Error(mode+' timeout '+a.task);
   updateMotion(1/120);
   f=pose();c=cushionPose();seen.add(a.task);
   const root=rootPoint(),hands=f.arms.map(({fore,hand},i)=>{
    const s=i?-1:1,p=at(hand,s*shoulderX,0,468);
    const xy=add(root,rot2(times(p,unit),a.yaw));
    const world=[...xy,floorHeight(root)+(ground-p[2])*unit];
    const axis=hand.slice(8,11);
    const flex=angle(fore.slice(8,11),axis);
    if(flex>bend){bendAt=tick;bend=flex}
    if(a.lap===1){
     // Track IK error here. tests/lap.cjs separately checks the palm surface against pillow triangles.
     const target=gripFor(s);
     grip=Math.max(grip,mm(minus3(p,target.pos))*unit);
     if(hand[2]*s>-.8)flags.add('palm up');
    }
    if(prev){
     step=Math.max(step,mm(minus3(world,prev[i].world)));
     for(const k of [0,8]){
      const delta=angle(hand.slice(k,k+3),prev[i].hand.slice(k,k+3));
      if(delta>rotateStep){turnAt=tick;rotateStep=delta}
     }
    }
    return {world,hand};
   });
   if(prev)step=Math.max(step,mm(minus3(c.center,prev[2])));
   prev=[...hands,c.center];
   if(a.lap===1)lapFrames++;
   if(a.lap>=.55)flat=Math.max(flat,Math.abs(c.tilt+Math.PI/2+.25)/rad);
  }
  function shot(label){
   const profile=mode==='profile'&&a.sit>.45;
   const target=mode==='wrists'?blend3(prev[0].world,prev[1].world,.5):
    profile?[...add(rootPoint(),times(vector(a.yaw),.21)),.49]:
     [...add(sofa.pos,times(vector(slot.face),.32)),.76-.06*a.sit];
   camera.target=target;camera.zoom=1;updateCamera(0);
   camera.zoom=(mode==='wrists'?400:profile?370:mode==='far'?144:181+27*a.sit)/px;
   updateCamera(0);camera.zoom=mode==='far'?1:2;
   gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
   stageBegin();
   if(mode==='profile')Object.assign(mesh,{ind:cut,ibo:buffer});
   drawMesh(4);Object.assign(mesh,{ind,ibo});
   drawMesh(17,cushionMatrix());drawBody(f,a.expression);
   ctx.save();ctx.translate(n%5*W,Math.floor(n/5)*H);
   ctx.fillStyle=sky;ctx.fillRect(0,0,W,H);ctx.drawImage(canvas,0,0);
   ctx.fillStyle='#142030';ctx.fillRect(0,0,W,22);
   ctx.fillStyle='#e5fbff';ctx.font='14px sans-serif';
   ctx.fillText(mode+'  '+(tick/120).toFixed(2)+' s   '+label,9,16);
   ctx.restore();n++;
  }
  function until(test,label){
   while(!test())next();
   if(label)shot(label);
  }
  function wait(t,label){const stop=tick+Math.round(120*t);until(()=>tick>=stop,label)}
  for(const [t,label] of [[.04,'start'],[.69,'reach'],[1.12,'lift'],[1.94,'turn'],[2.64,'align'],[3.36,'sit'],[4.12,'lean']])
   until(()=>a.entry>=t,label);
  for(const t of [.32,.55,.8,1])until(()=>a.lap>=t,'lap '+t);
  wait(.6,'rest');
  // Seven action frames, including interruption at maximum hug or wave.
  if(['rest','profile'].includes(mode)){
   for(let i=0;i<7;i++)wait(.42,'sway');
  }else if(['hug','wrists','stop-hug','far'].includes(mode)){
   holdRequest(false,true);
   for(const t of [.75,.4,0])until(()=>a.lap<=t,'grip '+t);
   until(()=>a.hug>.95,'hug');
   if(mode==='stop-hug'){
    halt();for(let i=0;i<3;i++)wait(.12,'cancel hug');
   }else{
    until(()=>!a.hug,'release');until(()=>a.lap>=.68,'lower');until(()=>a.lap===1,'rest');
   }
  }else{
   const wave=mode.endsWith('wave');
   if(wave){a.putAside=true;a.pendingWave=true}else holdRequest(true);
   until(()=>a.lap<=.5,'grip');
   until(()=>a.pillowSide>=.32,'move');
   until(()=>a.pillowSide===1,'aside');
   if(wave)until(()=>a.waveWeight>.95,'wave');else wait(.27,'aside');
   if(mode.startsWith('stop')){
    halt();for(let i=0;i<3;i++)wait(.23,'cancel');
   }else{
    holdRequest(false);
    until(()=>a.pillowSide<.55,'retrieve');until(()=>a.lap>.5,'lower');until(()=>a.lap===1,'rest');
   }
  }
  if(!a.rising)halt();
  for(const [t,label] of [[3.82,'rise'],[3.18,'stand'],[2,'turn'],[1.12,'lower'],[.62,'replace']])
   until(()=>a.entry<=t,label);
  until(()=>!a.seat,'home');
  const homeMm=mm(minus3(c.center,start.center));
  if(n!==25||!lapFrames||['pickup','sit','seated','rise','replace'].some(k=>!seen.has(k)))flags.add('incomplete');
  if(homeMm>1||['tilt','roll','yaw'].some(k=>Math.abs(angleDiff(c[k],start[k]))>.001))flags.add('return');
  if(![bend,grip,flat,step,rotateStep,homeMm].every(Number.isFinite))flags.add('invalid');
  if(bend>45)flags.add('bend');
  if(grip>2||flat>9)flags.add('lap');
  if(step>30||rotateStep>15)flags.add('jump');
  return {mode,tick,bendDeg:round(bend),bendSec:round(bendAt/120),gripMm:round(grip),flatErrDeg:round(flat),stepMm:round(step),
   turnDeg:round(rotateStep),turnSec:round(turnAt/120),homeMm:round(homeMm),flags:[...flags].join(' '),image:grid.toDataURL('image/jpeg',.94).split(',')[1]};
 };
}
