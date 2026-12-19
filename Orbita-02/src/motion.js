/* One source-space leg unit is 1/752.14 of the standing height.
   The walk's support curves are from Charcoal v9. Its arms, head and soles
   use the same phase and never reset on a new order. */
const unit=1.54/752.14, stride=travel*unit;
const juice=1.5;
const actor={
 pos:[-.46,-1.24],yaw:31*rad,speed:0,phase:.265,walk:0,clock:0,
 target:null,points:[],seat:null,sit:0,rising:false,finishHop:false,look:0,spin:0,
 expression:0,blink:0,nextBlink:2.9,wave:0,waveWeight:0,auto:false,nextVisit:0,task:'idle',
 feet:[],settling:0,entry:0,squeeze:0,pass:null,lap:0,pillowSide:0,hug:0,squeezePillow:0,putAside:false,waveTime:0,turnLag:0,turnLean:0
};
function rootPoint(){
 const a=actor;
 if(a.seat)return seatRoot();
 if(a.pass?.reach)return add(a.pos,times(vector(a.yaw),.039*a.pass.reach));
 return a.pos;
}
function floorHeight(p){
 const x=Math.abs(p[0]-.575)-1.316,y=Math.abs(p[1]-.36)-1.576;
 return .001+.014*smooth(.275,.18,hypot(Math.max(0,x),Math.max(0,y)));
}
function rise(){
 const a=actor;if(!a.seat)return;
 if(a.seat.pull&&!a.seat.landed&&a.entry>2.48&&a.entry<release){a.finishHop=true;return}
 a.rising=true;
}
function coastPoint(){
 const a=actor;if(!a.points.length||a.speed<.12)return null;
 const d=dist(a.pos,a.points[0]);if(d<.001)return null;
 return lerp(a.pos,a.points[0],Math.min(.98,a.speed*a.speed/(2*3.8*d)));
}
function command(request){
 const a=actor;
 if(request==='pillow')return holdRequest(false,false);
 if(request==='seat'&&a.seat?.id==='seat'){
   a.rising=false;a.finishHop=false;a.target=null;a.points=[];a.pass=null;
   return true;
 }
 if(a.pass){a.pass.queued=request;a.pass.cancel=false;return true}
 const force=request==='makeway';if(force)request=actor.pos[1]<furniture.seat.pos[1]?'night':'plant';
 const exit=a.seat?.id==='seat'&&a.entry===a.seat.total?chairExit(a.seat,request,force):null;
 let goal=exit?.goal||destination(a.pos,request,force);
 if(!goal)return false;
 if(a.seat&&a.seat.id===goal.id&&!a.rising)return true;
 if(exit&&dist(a.pos,exit.slot.point)>.001){
   // At full seat weight, root and feet depend only on the chair transform.
   a.pos=a.seat.point=exit.slot.point;
   a.seat.faceFrom=standFacing(exit.slot);
 }
 const coast=coastPoint();
 if(!a.squeeze&&!goal.pass&&coast&&Math.abs(angleDiff(a.yaw,angleOf(sub(goal.path.points[0],a.pos))))>1.26){
   const next=destination(coast,request);
   if(next&&!next.pass){goal=next;goal.path.points.unshift(coast);goal.brake=true}
 }
 rise();a.wave=0;
 if(goal.pass)beginPass(goal);else {a.target=goal;a.points=goal.path.points.slice()}
 if(!a.seat&&request==='sofa'){a.putAside=false;a.wantHug=false}
 a.nextVisit=a.clock+7;return true;
}
function halt(immediate=false){
 const a=actor;
 if(a.pass?.stage==='approach')a.pass=null;
 if(a.pass){a.auto=false;a.pass.cancel=true;a.pass.queued=null;return}
 const stop=immediate?null:coastPoint();
 a.target=stop?{point:stop,brake:true}:null;a.points=stop?[stop]:[];a.auto=false;a.wave=0;
 if(a.seat)rise();
}
function updateMotion(dt){
 const a=actor;a.clock+=dt;
 const oldPos=a.pos,oldYaw=a.yaw;
 const chairBusy=a.seat?.id==='seat'&&(a.rising||a.entry<a.seat.total);
 a.blink=Math.max(0,a.blink-dt);
 if(!chairBusy)a.wave=Math.max(0,a.wave-dt);
 if(a.waveWeight===0)a.waveTime=0;else a.waveTime+=dt;
 a.waveWeight=clamp(a.waveWeight+dt*(a.wave>.58&&!chairBusy&&!a.pass&&(a.seat?.id!=='sofa'||a.pillowSide>.88)?1.78:-1.75));
 updateProps(dt);
 if(a.clock>=a.nextBlink){
   a.blink=.103;a.nextBlink=a.clock+2.65+Math.random()*2.9;
 }
 if(a.auto&&a.clock>a.nextVisit&&!a.target&&!a.rising&&!a.pass&&(!a.seat||a.entry===a.seat.total)){
   const options=['shelf','seat','sofa','plant','bed','desk','night'].filter(k=>k!==a.seat?.id);
   for(let i=0;i<6;i++){
     const id=options.splice(Math.floor(Math.random()*options.length),1)[0];
     if(id&&command(id))break;
   }
   a.nextVisit=a.clock+7;
 }
 if(updatePass(dt))return;
 a.turnLag+=((a.spin*.027)-a.turnLag)*(1-Math.exp(-dt*8));
 a.turnLean+=(clamp(a.spin*.017,-.079,.079)-a.turnLean)*(1-Math.exp(-dt*6.4));
 let desired=a.yaw,velocity=0;
 if(a.seat){
   a.walk*=Math.exp(-dt*13);a.squeeze*=Math.exp(-dt*12);
   if(a.finishHop&&a.entry>=release){a.rising=true;a.finishHop=false}
   advanceSeat(dt);return;
 }
 if(a.target){
   while(a.points.length&&dist(a.pos,a.points[0])<.00005){a.pos=a.points.shift()}
   if(a.points.length){
     const to=a.points[0],d=dist(a.pos,to);
     let remaining=d;
     for(let i=1;i<a.points.length;i++)remaining+=dist(a.points[i-1],a.points[i]);
     let gaze=to;
     if(d<.14&&a.points.length>1&&!a.target.brake){
       const delta=sub(a.points[1],to);
       gaze=add(to,times(delta,Math.min(1,(.14-d)/hypot(...delta))));
     }
     desired=passage(dt,remaining,angleOf(sub(gaze,a.pos)));
     const turn=Math.abs(angleDiff(a.yaw,desired));
     velocity=a.target.brake?Math.sqrt(2*3.65*d):Math.min(.92,Math.sqrt(2*(a.target.nearEdge?1.45:2.35)*remaining))*smooth(1.51,.31,turn);
     velocity=Math.min(velocity,mix(.92,.292,smooth(.015,.66,a.squeeze)));
     a.task=a.squeeze>.2?'squeeze':turn>1.06?'turn':'walk';
   }else{
     if(a.target.face!=null)desired=standFacing(a.target);
     else if(a.squeeze>.1&&!free(a.pos))desired=a.yaw;
     a.task='turn';
     if(Math.abs(angleDiff(a.yaw,desired))<.038&&a.walk<.06&&!a.feet.length){
       if(a.pass)passArrived();
       else if(a.target.seatAt)enterSeat(a.target);
       else a.task='idle';
       a.target=null;a.nextVisit=a.clock+5+6*Math.random();
     }
   }
 }else a.task='idle';
 if(!a.points.length&&free(a.pos))a.squeeze=Math.max(0,a.squeeze-3.6*dt);
 // Damped angular velocity on the shortest arc. The head leads, then settles.
 const error=angleDiff(a.yaw,desired);
 a.spin+=((clamp(8.45*error,-4.30,4.30))-a.spin)*(1-Math.exp(-15*dt));
 a.yaw+=a.spin*dt;
 a.look+=(clamp(error*.37,-.48,.48)-a.look)*(1-Math.exp(-12*dt));
 a.speed+=clamp(velocity-a.speed,-dt*3.65,dt*2.68);
 let budget=a.speed*dt,travelled=0;
 if(a.target&&!a.seat&&Math.abs(error)<1.5){
   while(a.points.length&&budget>0){
    const d=dist(a.pos,a.points[0]),step=Math.min(d,budget);
    if(step>=d){
     a.pos=a.points.shift();
     if(a.target.brake){a.target.brake=false;a.speed=0;travelled+=step;break}
    }else a.pos=lerp(a.pos,a.points[0],step/d);
    budget-=step;travelled+=step;
   }
 }
 const desiredWalk=a.seat?0:Math.max(smooth(.015,.79,a.speed),.32*smooth(.45,4.5,Math.abs(a.spin)));
 a.walk+=(desiredWalk-a.walk)*(1-Math.exp(-dt*(desiredWalk>a.walk?15:13)));
 const turnStep=travelled<.0004?dt*(a.walk*.55+Math.abs(a.spin)*.14):0;
 const lateral=smooth(0,.68,a.squeeze);
 a.phase=wrap(a.phase+travelled/mix(stride,.224,lateral)+turnStep+dt*lateral*Math.abs(a.spin)*.18);
 plantFeet(dt,oldPos,oldYaw,travelled);
}
function sole(s,x,y,up,roll=0){
 return {x,y,roll,up,h:ground-soleTables[s](roll)[0]-up};
}
const restingFoot=s=>sole(s,40.051*s+.918,3*s,0);
// Retain the planted ankle in world space. Only the sole's measured rolling
// radius may translate it along the floor. Release on the next swing arc.
function plantFeet(dt,oldPos,oldYaw,moved){
 const a=actor;
 if(a.seat){a.feet=[];a.settling=0;return}
 const active=moved>1e-7||Math.abs(a.spin)>.28||a.speed>.045;
 if(!active&&!a.feet.length)return;
 if(!active&&!a.settling){
   a.settling=.34;a.fromFeet=a.feet.slice();
   a.first=a.feet[0].up>=a.feet[1].up?0:1;
 }
 if(active)a.settling=0;
 if(a.settling){
   a.settling=Math.max(0,a.settling-dt);
   if(!a.settling){a.feet=[];return}
   a.feet=a.fromFeet.map((f,i)=>{
     const s=i===0?1:-1,r=restingFoot(s),delay=i===a.first?0:.155;
     const k=smooth(delay,delay+(a.squeeze&&i===a.first?.155:.185),.34-a.settling);
     const lift=Math.min(19,hypot(f.x-r.x,f.y-r.y)*.33)*sin(Math.PI*k);
     return sole(s,mix(f.x,r.x,k),mix(f.y,r.y,k),mix(f.up,0,k)+lift,f.roll*(1-k));
   });return
 }
 a.feet=[1,-1].map((s,i)=>{
   const q=wrap(a.phase+.5*i),w=a.walk,r=restingFoot(s),prev=a.feet[i]||r;
   const f=footAt(q,s),side=smooth(.015,.55,a.squeeze),roll=f.roll*w*(1-side);
   const world=add(oldPos,rot2([prev.x*unit,prev.y*unit],oldYaw));
   const hold=times(rot2(sub(world,a.pos),-a.yaw),1/unit);
   // Keep the bearing foot fixed, even if a new order reverses the path.
   if(a.squeeze>0||prev.shuffle){
     const airborne=q>.56;
     if(!airborne){
       const lift=Math.max(0,prev.up-500*dt);
       return {...sole(s,...hold,lift,prev.roll*Math.exp(-dt*24)),shuffle:a.squeeze>0};
     }
     const start=prev.start||{world,q,up:prev.up,roll:prev.roll};
     const u=smooth(start.q,1,q);
     const from=times(rot2(sub(start.world,a.pos),-a.yaw),1/unit);
     const direction=rot2(sub(a.pos,oldPos),-a.yaw);
     const aim=times(direction,.063/Math.max(.23*dt,moved,1e-8)/unit);
     const lead=lerp(prev.lead||aim,aim,1-Math.exp(-dt*10));
     const x=mix(mix(r.x,f.x,w),r.x+s*10+lead[0],side);
     const y=mix(mix(r.y,f.y,w),r.y+lead[1],side);
     const lift=mix(start.up,0,u)+sin(Math.PI*u)*(15+4*(1-side));
     return {...sole(s,mix(from[0],x,u),mix(from[1],y,u),lift,mix(start.roll,roll,u)),shuffle:true,start,airborne,lead};
   }
   hold[1]+=soleTables[s](roll)[1]-soleTables[s](prev.roll)[1];
   const x=mix(r.x,f.x,w),y=mix(r.y,f.y,w);
   const airborne=q>.605;
   const takeoff=prev.airborne?prev.takeoff:[hold[0]-x,hold[1]-y];
   const blend=1-smooth(.605,.98,q);
   const px=airborne?x+blend*takeoff[0]:hold[0],py=airborne?y+blend*takeoff[1]:hold[1];
   // A foot crossing the hip axis during a pivot takes a short corrective
   // step. Keep its neighbour planted rather than dragging the shoe sideways.
   let pivotStep=prev.pivotStep;
   if(!pivotStep&&Math.abs(a.spin)>1.4&&!airborne&&Math.abs(hold[0]-r.x)>14&&!a.feet[1-i]?.pivotStep){
     pivotStep={time:0,x:prev.x,y:prev.y};
   }
   if(pivotStep){
     const time=pivotStep.time+dt,b=smooth(0,.154,time);
     const x1=mix(pivotStep.x,r.x,b),y1=mix(pivotStep.y,y,b);
     const lift=14*sin(Math.PI*b)+f.up*w;
     return {...sole(s,x1,y1,lift,roll),pivotStep:time<.154?{...pivotStep,time}:null};
   }
   const lift=airborne?Math.max(f.up*w,prev.up-560*dt):Math.max(0,prev.up-560*dt);
   return {...sole(s,clamp(px,r.x-24,r.x+24),clamp(py,-109,105),lift,roll),airborne,takeoff};
 });
}
function footPose(t,s){
 const a=actor,r=restingFoot(s);
 if(!a.seat)return a.feet[s===1?0:1]||r;
 const chair=a.seat.id==='seat',u=a.sit;
 const tr=phaseTrack(),axis=-a.seat.face;
 const start=rot2(sub(a.pos,a.seat.seatAt),axis),now=rot2(sub(rootPoint(),a.seat.seatAt),axis);
 if(chair){
   const lead=start[0]*s<0;
   const first=lead?smooth(.005,.33,u):smooth(.29,.57,u);
   const second=lead?smooth(.46,.635,u):smooth(.604,.772,u);
   const from=add(start,rot2(times([r.x,r.y],unit),a.seat.faceFrom+axis));
   // When the chair is closer to the desk, step wider to clear its corner.
   const step=start[0]*mix(.70,.47,tr.shift/.145);
   const x=mix(from[0],r.x*unit+step,first)-step*second;
   const brace=a.seat.pull&&!a.seat.landed?bell(2.65,2.985,3.47,3.94,a.entry):0;
   const planted=landing(a.seat)-.327+s*.006;
   const y=mix(from[1],tr.shift-.343,smooth(0,.74,first))-.037*smooth(.828,.996,u);
   const localFoot=rot2(sub([x,mix(y,planted,brace)],now),-a.yaw-axis);
   const fold=smooth(.828,.996,u),toe=bell(.49,.738,.821,.976,u);
   const lift=sin(Math.PI*first)*26+sin(Math.PI*second)*20;
   return sole(s,localFoot[0]/unit,localFoot[1]/unit,
     lift+fold*38*(1-brace)-chairLift()/unit,-7*fold-brace*54-toe*47);
 }
 const progress=1-tr.turn;
 const step1=s<0?smooth(0,.17,progress):smooth(.17,.5,progress);
 const step2=s<0?smooth(.5,.83,progress):smooth(.83,1,progress);
 // Keep the stance ankle fixed in the sofa frame between alternating steps.
 const pivot=mix(1,s<0?.67:.33,step1)*(1-step2);
 const heading=Math.PI+angleDiff(a.seat.face+Math.PI,a.seat.faceFrom);
 const plant=add(start,rot2(times([r.x,r.y],unit),heading*pivot));
 const rotateUp=18*(sin(Math.PI*step1)+sin(Math.PI*step2));
 const first=s>0?smooth(.02,.225,u):smooth(.21,.406,u);
 const fold=smooth(.585+s*.018,.91+s*.018,u);
 const sway=sin(a.clock*2.1+s*1.42),aside=ease(0,1,a.pillowSide);
 const x=r.x*unit+fold*(s*(.006-.012*a.hug)+.014*aside+.005*sway);
 const y=-.307+.008*s+fold*(-.045+.014*a.hug+.009*sway+.01*s*aside);
 const target=lerp(plant,[x,y],first);
 const foot=rot2(sub(target,now),-a.yaw-axis);
 const lift=sin(Math.PI*first)*18;
 const roll=-fold*(12+3*sway+5*a.hug)-31*bell(.36,.55,.61,.786,u);
 // Keep the knee over the rim as the relaxed shin swings and the toe points.
 const reach=clamp(-foot[1]/unit-150,0,148);
 const ankle=(.516+.003*sway-floorHeight(rootPoint()))/unit-Math.sqrt(149*149-reach*reach);
 const dangle=fold*(ankle-soleTables[s](roll)[0]);
 return sole(s,foot[0]/unit,foot[1]/unit,lift+rotateUp+dangle,roll);
}
function pose(){
 const a=actor,t=a.clock,p=a.phase,w=p*TAU,breathe=sin(t*2.25),g=a.walk*(1-.62*a.squeeze),
 tr=phaseTrack(),reaching=a.pass?.reach||tr.reach,side=a.squeeze,
 sofa=a.seat?.id==='sofa',u=a.sit,back=sofa?ease(.596,.986,u):0,
 aside=back*ease(0,1,a.pillowSide),curl=back*a.hug,
 settle=sofa?swingPulse((u-.546)/.244):0,
 seat=sofa?smooth(.085,.595,u):smooth(.31,1,u),
 shift=sofa?bell(.015,.34,.4,.699,u):sin(Math.PI*smooth(.09,.98,u)),
 sway=(9.4+2.6*juice)*sin(w-.08)*g+(1-g)*(1-seat)*2.4*sin(t*1.54),twist=cos(w+.06)*g;
 const stand=2.5+.94*breathe+81*(tr.squat||0)+8*reaching+10*side;
 const sitDown=ground-hip-((a.seat?.z||.46)+(sofa?.092:.112)-floorHeight(rootPoint()))/unit;
 const rock=back*(.93*sin(t*2.1)+.81*breathe)+1.3*curl;
 const down=mix(mix(stand,9.75+(6.4+1.75*juice)*cos(2*w-1.53)+1.05*juice*sin(4*w-1.45),g),sitDown,sofa?seat:smooth(.038,.918,u))+shift*1.6+rock+3*settle-(sofa?2.25*bell(.355,.58,.63,.855,u):0)-5*tr.grip+hopBody();
 const transfer=side*smooth(.005,.24,a.speed);
 const chair=furniture.seat,[cx,cy]=rot2(sub(chairPosition(),a.pos),-chair.turn);
 const clearance=hypot(Math.max(0,Math.abs(cx)-chair.w/2),Math.max(0,Math.abs(cy)-chair.d/2));
 const tuck=a.seat?0:smooth(.29,.202,clearance)*(1-side)*smooth(0,.28,a.walk);
 const root=translate(sway*(1-.6*tuck)+transfer*8*sin(w-.18),1.6*g*sin(2*w-.7),down+transfer*2.6*cos(2*w));
 const pelvis=product(root,pivot(0,0,hip,rotate(.012*g*cos(2*w)+.095*seat-.134*(tr.squat||0)+.094*back-.035*curl,.044*sin(w-.08)*g+.017*back*sin(t*2.1)+.032*aside,-.14*twist+.048*aside+.018*back*sin(t*1.65))));
 const lean=-.012-.039*g+.016*juice*g*sin(2*w-.34)-(sofa?.34:.26)*shift-(sofa?0:.091*bell(.64,.802,.83,.999,u))-.29*tr.grip-.835*tr.bend-.215*reaching-.096*a.hug-.058*side+(sofa?.022:-.028)*seat+.48*back-.08*smooth(.15,.85,a.lap)-.16*aside+.007*breathe-.006*hopBody();
 const chest=product(root,pivot(0,0,hip,rotate(lean,-.017*g*sin(w-.08)+a.turnLean+.038*side*sin(w)-.049*aside+.015*back*sin(1.48*t),.136*g*cos(w-.21)+.009*sin(t*1.37)+.15*a.look+.59*a.turnLag+.19*aside)));
 const np=at(chest,0,0,216),wave=smooth(0,1,a.waveWeight)*(1-side)*(1-tr.grip)*(1-reaching);
 const head=compose(translate(np[0],np[1],np[2]-1.9*juice*g*sin(2*w-.97)),
   rotate(.036+.033*juice*g*sin(2*w-1.18)-.125*shift-.055*seat+.095*(sofa?ease(.696,1,u):0)-.32*tr.bend-.19*reaching-.127*a.hug+.055*settle+.017*sin(t*1.56),
    -.026*juice*g*sin(w-.61)+.017*sin(t*1.13)+.104*wave+.052*wave*sin(7*a.waveTime)+a.turnLean*.35,
    .041*g*cos(w-.5)+a.look+.052*sin(t*.89)*(1-g)+a.turnLag*.28-.13*wave+.18*aside),translate(0,0,-216));
 const hair=product(head,pivot(0,0,119,rotate(.059*juice*g*sin(2*w-2.05)+.033*shift-.06*settle,.039*juice*g*sin(w-1.1),.046*juice*g*sin(w-.4)-a.turnLag*.88)));
 hair[14]+=g*juice*3.1*cos(2*w-2.4)+4*settle;
 const legs=[],arms=[];
 for(const s of [1,-1]){
   const u=wrap(p+(s===1?0:.5));
   legs.push(solveLeg(u,s,pelvis));
   const f=s*cos(w-.27),back=s*sin(w-.36),passing=1-f*f;
   const x=s*shoulderX,socket=at(chest,x,0,shoulderH),hi=s===-1?wave:0;
   let swing=mix(-.073+.021*sin(t*1.3+s),-(.398+.053*juice)*f-.107+.021*s*sin(3*w),g)+lean;
   swing=mix(swing,a.seat?.id==='seat'?.245:.42,seat)+.22*shift;
   let out=s*(.138+g*(-.045+.063*passing)-.093*seat+.092*shift);
   if(a.seat?.id==='seat')out+=s*.105*smooth(0,.17,a.entry)*(1-smooth(.33,.59,a.sit));
   const phase=8.4*(a.waveTime-.53),beat=sin(phase)*smooth(.25,.64,a.waveTime);
   swing=mix(swing,-.069+s*.035+.024*sin(w)*s,side);out=mix(out,s*.067,side);
   swing=mix(swing,-.14-.135*f,tuck);out=mix(out,-s*.079,tuck);
   const upper=compose(translate(...socket),rotate(mix(swing,.34+.035*beat,hi),mix(out,s*(1.36+.05*beat),hi)),translate(-x,0,-shoulderH));
   const elbow=mix(.15,.208-.112*f-.107*back,g);
   const bend=product(upper,pivot(x,0,368,rotate(mix(mix(mix(elbow,.77,seat)+.22*shift,.105,side),0,hi),s*hi*(1.48+.135*beat))));
   const roll=hi*(-1.32-.24*sin(camera.yaw-a.yaw)+.07*cos(phase-.54));
   const fore=hi?product(bend,pivot(x,0,368,rotate(0,0,.52*roll))):bend;
   const wrist=rotate(-.09*juice*g*back-.13*seat+.085*hi*cos(phase),s*.38*hi*sin(phase-.54),.4*g*passing*s);
   const hand=product(bend,pivot(x,0,416,hi?product(wrist,rotate(0,0,roll)):wrist));
   const grip=gripFor(s),base={upper,fore,hand};
   arms.push(grip?solveGrip(s,socket,base,grip):base);
 }
 return {pelvis,chest,head,hair,legs,arms,wave};
}
