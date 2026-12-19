const {chromium}=require('playwright'),{pathToFileURL}=require('url'),path=require('path'),fs=require('fs'),assert=require('assert/strict');
const out=path.resolve(__dirname,'../preview');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:1366,height:768}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{window.requestAnimationFrame=f=>{window.advanceOne=f;return 1}});
 await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
 const run=s=>page.evaluate(s);
 const advance=async t=>run('(()=>{for(let i=0;i<Math.round('+t+'*120);i++)updateMotion(1/120);updateCamera(.2);refreshUI();render();return actor.task})()');
 const click=async (pt,right=false)=>{const [x,y]=await run(pt);await page.mouse.click(x,y,{button:right?'right':'left'})};
 const snap=async name=>{await advance(.01);await page.screenshot({path:out+'/'+name+'.png'})};
 await click('project([.26,-1.64])',true);assert.equal(await run('actor.target'),null);
 await click('project(rootPoint(),1.27)');assert(await run('selected'));
 await click('project([.26,-1.64])',true);assert(await run('actor.points.length>0'));
 await advance(2.5);assert((await run('dist(actor.pos,[.26,-1.64])'))<.03);
 await click('project([1.07,-.62],.51)',true);assert.equal(await run('actor.target?.id'),'sofa');
 await advance(8);assert.equal(await run('actor.task'),'seated');
 await click('project([-1.31,-.08],.47)',true);assert.equal(await run('actor.target?.id'),'seat');
 await advance(14);assert.equal(await run('actor.task'),'seated');
 await page.keyboard.press('Space');await advance(5);assert.equal(await run('actor.task'),'idle');
 await page.locator('#mood').click();for(let i=0;i<13;i++){
  await page.locator('#options button').nth(i).click();assert.equal(await run('actor.expression'),i);await advance(.03);
 }
 await page.locator('#options button').nth(4).click();await snap('moods');
 await page.keyboard.press('Escape');await page.keyboard.press('b');await advance(.04);
 const [p,q]=await run('[project(furniture.sofa.pos,.54),project(add(furniture.sofa.pos,[-.17,-.065]),.54)]');
 await page.mouse.move(...p.slice(0,2));await page.mouse.down();await page.mouse.move(...q.slice(0,2),{steps:6});await page.mouse.up();
 assert.equal(await run('picked?.id'),'sofa');assert((await run('dist(furniture.sofa.pos,furniture.sofa.origin)'))>.14);
 await page.keyboard.press('e');assert((await run('furniture.sofa.turn'))!==0);
 await snap('arrange');await page.locator('#done').click();await advance(.1);assert(!(await run('editing')));
 await page.reload();assert((await run('dist(furniture.sofa.pos,furniture.sofa.origin)'))>.14);
 await run('resetLayout()');
 const motion=await run('('+motionCheck.toString()+')()');console.log(JSON.stringify(motion,null,1));
 assert.equal(motion.invalid,0);assert.equal(motion.badFrames,0);assert.equal(motion.penetration,0);assert(motion.goals.every(Boolean));
 for(const stats of Object.values(motion.peak)){
  assert(stats.footDeltaMm<46&&stats.upperDeltaMm<46&&stats.leg<1.06,'motion discontinuity or overstretched leg');
 }
 assert(Math.max(...Object.values(motion.glide))<4,'excessive foot slide');
 await page.keyboard.press('h');await page.locator('#auto').click();await advance(14);assert(await run('actor.auto'));
 await page.locator('#auto').click();await advance(2);assert(!(await run('actor.auto')));
 await page.setViewportSize({width:396,height:800});await run('fit()');await snap('narrow');
 assert.equal(await run('gl.getError()'),0);assert.equal(await run('document.getElementById("fatal").hidden'),true);
 assert.deepEqual(errors,[]);console.log('All controls OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
function motionCheck(){
 const a=actor,results={badFrames:0,invalid:0,penetration:0,goals:[],peak:{},glide:{}};
 const origin=a.pos.slice(),dt=1/120;
 function sample(name,n,act=()=>{}){
  let last,stretch=0,jump=0,feetJump=0,drift=0;
  for(let i=0;i<n;i++){
   act(i);updateMotion(dt);const f=pose();
   if(!free(actor.pos))results.invalid++;
   let records=[];
   function point(p){const xy=add(rootPoint(),rot2([p[0]*unit,p[1]*unit],actor.yaw));return [...xy,(ground-p[2])*unit]}
   for(const [index,leg] of f.legs.entries()){
     const s=index===0?1:-1,ankle=point([leg.f.x,leg.f.y,leg.f.h]);
     const shoe=point(at(leg.shoe,40*s,0,775));
     const eye=point(at(f.head,0,-48,155)),hand=point(at(f.arms[index].hand,68*s,0,453));
     records.push({ankle,shoe,eye,hand,h:leg.f.up,roll:leg.f.roll});
     if(leg.f.up+chairLift()/unit<-.001)results.penetration++;
     for(const mat of [leg.upper,leg.lower,leg.shoe,f.head,f.arms[index].fore]){
       if(!mat.every(Number.isFinite))results.badFrames++;
     }
     for(const mat of [leg.upper,leg.lower]){
       const len=Math.hypot(mat[8],mat[9],mat[10]);
       if(len>1.064&&len>stretch)results[name+'Stretch']={i,leg:index,sit:a.sit,foot:leg.f};
       stretch=Math.max(stretch,len);
     }
     if(!last)continue;
     const delta=k=>Math.hypot(...records[index][k].map((v,i)=>v-last[index][k][i]));
     jump=Math.max(jump,delta('hand'),delta('eye'));feetJump=Math.max(feetJump,delta('ankle'));
     const prev=last[index];
     if(delta('ankle')>.06)results[name+'-'+i+'-'+index]={prev,ankle,task:a.task,feet:a.feet,settling:a.settling,spin:a.spin,sit:a.sit,phase:a.phase,walk:a.walk,speed:a.speed};
     if(Math.abs(leg.f.roll)+Math.abs(prev.roll)+leg.f.up+prev.h<.01){
       if(delta('shoe')>Math.max(drift,.004))results[name+'Slip']={i,index,foot:leg.f,spin:a.spin,speed:a.speed,phase:a.phase};
       drift=Math.max(drift,delta('shoe'));
     }
   }
   last=records;
  }
  results.peak[name]={leg:+stretch.toFixed(3),upperDeltaMm:Math.round(jump*1e3),footDeltaMm:Math.round(feetJump*1e3)};
  results.glide[name]=+(drift*1000).toFixed(2);
 }
 const go=k=>results.goals.push(command(k));
 go(add(a.pos,times(vector(a.yaw),.08)));sample('short',150);
 go('shelf');sample('brake',260,i=>{if(i===152)halt()});
 go('shelf');sample('reverse',300,i=>{if(i===100)go(origin)});
 go('shelf');sample('shelf',1260);
 results.goals.push(!a.target&&dist(a.pos,targets('shelf')[0].point)<.28);
 go('sofa');sample('sofa',1600);results.goals.push(a.sit===1);
 go('seat');sample('chair',1900);results.goals.push(a.sit===1);
 sample('rise',600,i=>{if(i===0)halt()});
 sample('wave',330,i=>{if([1,119,178].includes(i))a.wave=2.15;if(i===212)halt()});
 results.goals.push(!free([1.96,1.53]));
 return results;
}
