const {chromium}=require('playwright'),path=require('node:path'),{pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']});
 try{
  const page=await browser.newPage();
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>0});
  await page.goto(pathToFileURL(path.resolve(__dirname,'../Orbita.html')).href);
  console.log(await page.evaluate(()=>{
   const a=actor,initial=JSON.stringify(a),o=furniture.seat,result={};
   const check=(ok,msg)=>{if(!ok)throw Error(msg)};
   for(const angle of [0,31*rad]){
    const axis=rot2([1,0],angle);
    for(const width of [.30,.355,.36,.37,.51]){
     const obs=[1,-1].map(s=>box(...times(axis,s*(.1+width/2)),.2,.8,angle));
     check(narrowAt([0,0],axis,obs)===(width<2*R),'width '+width);
     check(!narrowAt([0,0],axis,obs.slice(1)),'one-sided wall');
    }
   }
   for(const mode of ['wide','edge','push','night','restart','reverse','blocked']){
    Object.assign(a,JSON.parse(initial));resetLayout();
    if(mode==='wide'||mode==='blocked'){o.pos=[mode==='wide'?-1.38:-1.20,-.08];rebuild()}
    const wide=['wide','edge','push'].includes(mode);
    const target=mode==='edge'?[-.615,-.08]:mode==='push'?'makeway':'night';
    check(command(target),'command '+mode);
    const band=(a.pass?.cross.path||a.target.path).bands?.[0];
    check(!!band===!wide,'route '+mode);
    let peak=0,start,restored=false;
    for(let i=0;i<2200;i++){
     if(mode==='restart'&&i===318)halt();
     if(mode==='restart'&&i===376)check(command('night'),'resume');
     if(mode==='reverse'&&i===358)check(command('plant'),'reverse');
     updateMotion(1/120);
     if(a.pass?.stage==='restore')restored=true;
     if(a.squeeze>.001&&start==null)start=dist(a.pos,band.first);
     peak=Math.max(peak,a.squeeze);
     if(i>376&&!a.target&&!a.pass&&!a.feet.length)break;
    }
    check(!a.target&&!a.pass&&a.squeeze===0,'settle '+mode);
    check(wide?peak===0:peak>.92&&start<=.24,'trigger '+mode+' '+[peak,start]);
    if(mode==='push'||mode==='blocked')check(restored&&dist(chairPosition(),o.pos)<1e-6,'restore');
    result[mode]={peak,start};
   }
   return result;
  }));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
