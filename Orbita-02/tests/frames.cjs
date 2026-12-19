const {chromium}=require('playwright'),{pathToFileURL}=require('url'),path=require('path'),fs=require('fs');
const out=path.resolve(__dirname,'../preview');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 page.on('pageerror',e=>console.error(e.message));page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,200))});
 await page.addInitScript(()=>{window.requestAnimationFrame=fn=>{window.testTick=fn;return 1}});
 await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
 const run=s=>page.evaluate(s);
 const shot=async(name,code='')=>{
  const value=await run('(()=>{'+code+';updateCamera(0);refreshUI();render();return canvas.toDataURL()})()');
  fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(value.split(',')[1],'base64'));
 };
 await page.screenshot({path:out+'/game.png'});
 await run('window.advance=n=>{for(let i=0;i<Math.round(n*120);i++)updateMotion(1/120)};select()');
 await shot('idle');
 await shot('walk','command("shelf");advance(.98)');
 await page.screenshot({path:out+'/moving.png'});
 await shot('walk-close','camera.target=[...rootPoint(),.8];camera.pitch=14*rad;camera.yaw=60*rad;camera.zoom=2.35;advance(.13)');
 await shot('sofa-mid','home(); command("sofa");for(let j=0;j<1200&&!actor.seat;j++)advance(1/120);advance(.53);camera.zoom=2.12;camera.yaw=15*rad;camera.pitch=18*rad;camera.target=[...rootPoint(),.74]');
 await shot('sofa','for(let j=0;j<720&&actor.lap<1;j++)advance(1/120);if(actor.lap!==1)throw Error("Cushion not settled");camera.target=[...rootPoint(),.71]');
 await shot('sofa-face','actor.expression=5;advance(.05)');
 await shot('rise','command("seat");for(let j=0;j<300&&actor.entry>3.2;j++)advance(1/120);if(actor.task!=="rise"||actor.entry>3.2)throw Error("Sofa rise delayed");camera.target=[...rootPoint(),.75]');
 await shot('desk-mid','for(let j=0;j<1200&&(!actor.seat||actor.seat.id!=="seat");j++)advance(1/120);advance(.48);camera.target=[...rootPoint(),.79];camera.yaw=16*rad;camera.pitch=21*rad');
 await shot('desk','advance(3.68);camera.target=[...rootPoint(),.73]');
 await shot('room-desk','home()');
 await shot('wave','halt();advance(5);home();actor.wave=2.15;actor.expression=4;actor.pos=[-.45,-1.32];actor.yaw=camera.yaw;advance(.63);camera.zoom=2.3;camera.target=[...rootPoint(),.84];camera.pitch=12*rad');
 await shot('window','home();camera.zoom=2.32;camera.pitch=14*rad;camera.yaw=67*rad;camera.target=[-1.93,0,1.31]');
 console.log(await run('JSON.stringify({frame:actor.task,indices:meta.length,nav:vertices.length,device:gl.getError()})'));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
