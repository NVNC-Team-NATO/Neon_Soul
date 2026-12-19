/* Event tracks are functions of phase, so reversing a sit does not detach a hand
   or a prop. The saved furniture transforms are never used as animation scratch. */
const ease=(a,b,v)=>{const t=clamp((v-a)/(b-a));return t*t*t*(t*(6*t-15)+10)};
const bell=(a,b,c,d,t)=>smooth(a,b,t)*(1-smooth(c,d,t));
const swingPulse=x=>x<0||x>=1?0:Math.sin(x*TAU)*Math.sin(x*Math.PI)*(1-x);
const plus3=(a,b)=>a.map((x,i)=>x+b[i]),minus3=(a,b)=>a.map((x,i)=>x-b[i]);
const mult3=(a,k)=>a.map(x=>k*x),dot3=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const blend3=(a,b,t)=>a.map((x,i)=>mix(x,b[i],t));
const normalize3=a=>mult3(a,1/Math.max(1e-8,hypot(...a)));
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const takeoff=3.055,airTime=.28,release=3.955;
const hopProgress=()=>clamp((actor.entry-takeoff)/airTime);
const landing=seat=>seat.pull-Math.min(.065,seat.pull*.5);
function phaseTrack(seat=actor.seat){
 const t=actor.entry;
 if(!seat)return {shift:0,reach:0,grip:0,turn:0,bend:0,pick:0,weight:0};
 if(seat.id==='seat'){
   const pull=ease(.32,1.04,t);
   const shift=seat.landed?landing(seat):mix(seat.pull,landing(seat),smooth(0,1,hopProgress()));
   const wrap=seat.pull&&!seat.landed?bell(2.52,2.87,3.49,3.88,t):0;
   return {shift:pull*shift,reach:seat.pull?bell(.02,.32,1.04,1.42,t):0,
     grip:wrap,bend:0,turn:1-smooth(.43,1.56,t),pick:0,weight:0};
 }
 return {shift:0,reach:0,grip:0,turn:1-ease(1.24,2.61,t),
  squat:bell(.04,.59,.77,1.46,t),bend:bell(.09,.64,.82,1.58,t),pick:ease(.71,1.55,t),weight:smooth(.045,.65,t)};
}
function chairLift(){
 const a=actor;
 if(!a.seat?.pull||a.seat.landed)return 0;
 const u=hopProgress();
 return .023*16*u*u*(1-u)*(1-u);
}
function hopBody(){
 const u=actor.entry;
 if(!actor.seat?.pull||actor.seat.landed)return 0;
 return bell(2.74,2.99,3.02,3.15,u)*3-4*bell(3.08,3.16,3.23,3.34,u)+3*bell(3.30,3.38,3.40,3.73,u);
}
function chairPosition(){
 const a=actor;
 if(a.seat?.id==='seat')return local(furniture.seat,[phaseTrack().shift,0]);
 if(a.pass)return lerp(a.pass.base,a.pass.displaced,a.pass.amount);
 return furniture.seat.pos;
}
function enterSeat(slot){
 const a=actor;a.seat=slot;a.sit=0;a.entry=0;a.task='sit';a.rising=false;
 slot.pull=slot.id==='seat'?pullDistance():0;
 slot.landed=false;a.finishHop=false;
 slot.total=slot.id==='sofa'?4.12:slot.pull?3.99:2.02;
 slot.faceFrom=a.yaw;
 if(slot.id==='sofa')a.pillowSide=0;
}
function standFacing(goal){
 if(goal.id==='sofa')return goal.face+Math.PI;
 if(goal.id==='seat'){
   const o=furniture.seat,side=Math.sign(rot2(sub(goal.point,o.pos),-o.turn)[1]);
   return angleOf(sub(local(o,[.18,side*.16]),goal.point));
 }
 return goal.face;
}
function advanceSeat(dt){
 const a=actor,q=a.seat,sofa=q.id==='sofa';
 if(a.rising){a.putAside=false;a.wantHug=false}
 const wait=sofa?a.rising&&(a.lap>0||a.pillowSide>.003||a.hug>.003||a.waveWeight>.01):a.waveWeight>0;
 const direction=a.rising?-1.09:1;
 if(q.pull&&a.entry>=release)q.landed=true;
 if(q.landed&&a.rising&&!wait)a.entry=Math.min(a.entry,2.48);
 a.entry=clamp(a.entry+dt*(wait?0:direction),0,q.total);
 if(q.landed&&!a.rising&&a.entry>=2.48)a.entry=q.total;
 const t=a.entry;
 a.sit=sofa?clamp((t-2.38)/1.74):q.pull?clamp((t-1.04)/1.44):clamp((t-.32)/1.68);
 const step=q.pull||sofa?phaseTrack().turn:1-smooth(0,.72,t);
 const sign=sofa?1:Math.sign(angleDiff(q.face,q.faceFrom))||1;
 const turn=sofa?Math.PI+angleDiff(q.face+Math.PI,q.faceFrom):angleDiff(q.face,q.faceFrom);
 const previous=a.yaw;
 a.yaw=q.face+turn*step;
 a.spin=angleDiff(previous,a.yaw)/dt;a.look=mix(a.look,clamp(-sign*Math.abs(a.spin)*.065,-.31,.31)*(a.rising?-1:1),1-Math.exp(-dt*11));
 a.task=a.rising?'rise':t<q.total?'sit':'seated';
 if(sofa&&t<1.44)a.task=a.rising?'replace':'pickup';
 if(q.pull&&t<1.04)a.task=a.rising?'pushin':'pullout';
 if(q.pull&&!q.landed&&t>2.64&&t<3.66)a.task='pushin';
 if(a.entry===0&&a.rising){
   a.seat=null;a.rising=false;a.finishHop=false;a.spin=0;a.sit=0;a.task='idle';a.pillowSide=0;
 }
}
function seatRoot(){
 const a=actor,q=a.seat,t=a.sit,tr=phaseTrack();
 const front=vector(q.face);
 if(q.id==='seat'){
   const shift=smooth(.01,.945,t),offset=tr.shift;
   const sideBase=sub(a.pos,times(front,.41*offset));
   const seatAt=sub(q.seatAt,times(front,offset));
   const pt=lerp(sideBase,seatAt,shift);
   return add(pt,times(front,.22*bell(.01,.43,.51,.96,t)+.045*smooth(.56,.99,t)+.032*tr.grip));
 }
 const pt=lerp(a.pos,q.seatAt,smooth(.055,.622,t));
 const slide=ease(.628,.932,t),side=ease(0,1,a.pillowSide);
 const rock=slide*(.003*sin(2.25*a.clock)+.012*a.hug+.018*side);
 const lateral=-.065*tr.squat+.015*bell(.42,.64,.69,.86,t)+slide*(.018*side+.004*sin(1.44*a.clock));
 return add(add(pt,times(front,.059*tr.squat+.074*bell(.21,.553,.595,.868,t)-.096*slide+rock)),rot2([lateral,0],q.face));
}
function beginPass(goal){
 const a=actor,{pass,...last}=goal;
 a.pass={...pass,goal:last,amount:0,stage:'approach',time:0,reach:0};
 a.target=pass.first;a.points=pass.first.path.points.slice();
}
function passArrived(){
 const p=actor.pass;
 p.stage=p.stage==='approach'?'push':'restore';p.time=0;
 p.hand=p.stage==='push'?-p.side:p.side;
}
function updatePass(dt){
 const a=actor,p=a.pass;
 if(!p||p.stage==='approach'||p.stage==='cross')return false;
 p.time+=dt;
 const t=p.time,back=p.stage==='restore';
 p.reach=bell(0,.415,1.14,1.55,t);
 const f=ease(.41,1.14,t);p.amount=back?1-f:f;
 a.task=back?'restore':'push';a.spin=0;
 a.look*=Math.exp(-12*dt);a.walk*=Math.exp(-10*dt);a.speed=0;
 if(t>=1.55){
   if(!back){p.stage='cross';a.target=p.cross;a.points=p.cross.path.points.slice()}
   else {
    a.pass=null;a.target=p.goal;a.points=p.goal.path.points.slice();
    if(p.cancel){a.target=null;a.points=[]}
    if(p.queued!=null){a.target=null;a.points=[];if(p.queued.aside!=null)holdRequest(p.queued.aside,p.queued.tight);else command(p.queued)}
   }
 }
 return true;
}
function passage(dt,remaining,heading){
 const a=actor,bands=a.target?.path?.bands||[];
 if(a.squeeze&&a.target.brake)return a.yaw;
 let amount=0;
 for(const band of bands){
   const k=smooth(band.enter+.235,band.enter+.035,remaining)*smooth(band.exit-.195,band.exit-.025,remaining);
   if(k>amount){amount=k;a.gapFacing=band.facing}
 }
 a.squeeze+=clamp(amount-a.squeeze,-dt*3.4,dt*4);
 return heading+angleDiff(heading,a.gapFacing??heading)*smooth(.025,.94,a.squeeze);
}
function holdRequest(aside=false,tight=false){
 const a=actor;
 if(a.pass){a.pass.queued={aside,tight};a.pass.cancel=false;return true}
 if(a.seat?.id==='sofa'&&!a.rising){
   a.putAside=aside;
   a.wantHug=tight;a.squeezePillow=0;
   if(!aside){a.pendingWave=false;a.wave=0}
   return true;
 }
 const ok=command('sofa');
 if(ok){a.putAside=aside;a.wantHug=tight}
 return ok;
}
function updateProps(dt){
 const a=actor;
 const sofa=a.seat?.id==='sofa';
 const seated=sofa&&a.sit===1&&!a.rising;
 if(sofa&&(a.rising||a.putAside)){a.wantHug=false;a.squeezePillow=0}
 if(!sofa||a.rising)a.pendingWave=false;
 if(seated&&a.wantHug&&!a.lap&&!a.pillowSide){a.squeezePillow=1.4;a.wantHug=false}
 a.squeezePillow=Math.max(0,a.squeezePillow-dt);
 const tight=bell(.02,.51,.91,1.4,a.squeezePillow);
 a.hug+=clamp(tight-a.hug,-dt*2.4,dt*2.4);
 // Reverse the same path to regrip both edges before a lift or interruption.
 const rest=seated&&!a.pillowSide&&!a.wantHug&&!a.squeezePillow&&!a.putAside;
 a.lap=clamp(a.lap+dt*(rest?.92:-1.26));
 const side=seated&&!a.lap&&!a.hug&&a.putAside;
 if(side||!a.waveWeight)a.pillowSide=clamp(a.pillowSide+dt*(side?1:-1)/.97);
 if(a.pendingWave&&a.pillowSide>.98){a.pendingWave=false;a.wave=2.64}
}
const pillowOffset=[-.088249,-.01058,.55822];
const pillowInverse=compose(rotate(.365),rotate(0,-.156),rotate(0,0,29*rad-.062),translate(...pillowOffset.map(x=>-x)));
function cushionPose(){
 const a=actor,sofa=furniture.sofa;
 const rest=local(sofa,[-.07925,.00542]);
 const start=[...rest,.57222];
 const yaw=-29*rad+.062+sofa.turn;
 if(a.seat?.id!=='sofa')return {center:start,yaw,tilt:-.365,roll:.156,side:0};
 const tr=phaseTrack(),p=rootPoint(),t=a.clock,sit=smooth(.115,.615,a.sit),back=ease(.596,.986,a.sit);
 const side=ease(0,1,a.pillowSide),lift=sin(Math.PI*side);
 const f=vector(a.yaw),right=[cos(a.yaw),sin(a.yaw)];
 const hand=add(add(p,times(f,.254-.003*a.hug-.013*sit+.05*bell(2.55,2.98,3.18,3.6,a.entry)-.096*back)),times(right,.012*sin(t*2.5)*a.hug-.033*bell(2.57,3.14,3.72,4.09,a.entry)));
 const h=.978-sit*.156+.007*sin(2.6*t)+.014*a.hug+.026*back;
 const carried=[...hand,h],beside=local(sofa,rot2([.352,-.084],-29*rad));
 const finish=blend3(carried,[...beside,.749],side);
 const arc=add(times(f,.166*lift),times(right,.09*lift));
 finish[0]+=arc[0];finish[1]+=arc[1];finish[2]+=.04*lift;
 const center=blend3(start,finish,tr.pick);
 center[2]+=.026*sin(Math.PI*tr.pick);
 const heldYaw=a.yaw+Math.PI+.08*sin(2.18*t)*a.hug+.59*a.turnLag+.15*a.look;
 const held=heldYaw+angleDiff(heldYaw,sofa.turn-29*rad+Math.PI*1.5)*side;
 const c={center,yaw:yaw+angleDiff(yaw,held)*tr.pick,tilt:mix(-.365,.10+.17*side-.39*back*(1-side),tr.pick),roll:mix(.156,-.08-.12*lift,tr.pick),side};
 if(a.lap){
   const down=smooth(0,.55,a.lap),arc=sin(Math.PI*down);
   // The cushion is asymmetric. Follow the alternating thigh heights as the feet sway.
   const sway=2.1*t,lap=add(p,times(f,.218+.034*bell(.17,.31,.445,.55,a.lap)));
   const pitch=.312-.004*cos(sway-.1);
   c.center=blend3(center,[...lap,.6702-.0016*sin(sway-.55)],down);
   c.center[2]+=.037*arc;
   c.tilt=mix(c.tilt,-Math.PI/2-pitch,down);
   c.roll=mix(c.roll,.113+.012*cos(sway-.12),down);
 }
 return c;
}
function cushionMatrix(){
 const c=cushionPose();
 return compose(translate(...c.center),rotate(c.tilt,c.roll,c.yaw),pillowInverse);
}
function actorSpace(pt){
 const p=rootPoint();
 const v=rot2(sub(pt,p),-actor.yaw);
 return [v[0]/unit,v[1]/unit,ground-(pt[2]-floorHeight(p)-chairLift())/unit];
}
function gripFor(s){
 const a=actor,st=phaseTrack();
 if(a.seat?.id==='sofa'&&st.weight>.001){
   const c=cushionPose(),side=a.pillowSide;
   const support=s===-1?bell(2.86,3.43,3.71,4.105,a.entry):0;
   const sofa=furniture.sofa,rail=local(sofa,rot2([-.351,-.249],-29*rad));
   const slide=s>0?smooth(.14,.61,side):0;
   const withdraw=s>0?smooth(.03,.285,side)*(.192-.042*smooth(.18,.27,side)+.009*bell(.35,.49,.52,.64,side)-.012*smooth(.55,.78,side)-.008*bell(.18,.30,.5,.69,side)):0;
   const reach=1-st.pick,arc=sin(Math.PI*st.weight)*reach;
   const width=s>0
     ?.233+.004*smooth(0,.07,a.turnLag)-.014*reach-.007*bell(3.12,3.38,3.46,3.89,a.entry)+.009*bell(.09,.15,.17,.21,side)
     :.226+.006*a.hug-.019*reach+.01*bell(.88,1.07,1.16,1.36,a.entry)+.02*smooth(.16,.3,side);
   const edge=s<0?(.002+.08*c.roll)*smooth(.1,.48,a.lap)+.004*bell(.1,.24,.3,.41,a.lap)+.007*bell(.28,.42,.51,.66,a.lap):
     -(.011+.008*c.roll)*smooth(.06,.4,a.lap);
   const dock=at(rotate(c.tilt,c.roll,c.yaw),-s*(width+edge-.28*slide+.005*arc),.012-.029*reach-withdraw,-.012-.038*smooth(.16,.49,a.lap)+(.086-.024*s)*reach+.18*arc);
   const rest=smooth(.55+(s<0?.04:0),s<0?1:.96,a.lap);
   if(rest){
     const frame=rotate(c.tilt,c.roll,c.yaw);
     const high=sin(Math.PI*rest);
     const top=at(frame,-s*.084,s>0?-.119:-.1425,-.037);
     const offset=blend3(dock,top,rest);
     offset[2]+=.069*high;
     const over=rot2([s*.043*high,0],a.yaw);
     offset[0]+=over[0];offset[1]+=over[1];
     const plane=rotate(c.tilt,c.roll,c.yaw-a.yaw-Math.PI);
     return {pos:actorSpace(plus3(c.center,offset)),weight:1,rest,plane};
   }
   const world=blend3(plus3(c.center,dock),[...rail,.657],support);
   const near=s>0?1-smooth(.83,1,side):1-smooth(.255,.5,side);
   return {pos:actorSpace(world),weight:st.weight*near,soft:6*(1-smooth(.53,.62,a.entry))};
 }
 if(a.seat?.id==='seat'&&a.sit>.22){
   const seat=a.seat;
   const side=Math.sign(rot2(sub(a.pos,furniture.seat.pos),-seat.face)[0]);
   const lead=s===side;
   const support=smooth(lead?.37:.38,lead?.69:.72,a.sit)*(1-smooth(.89,1,a.sit));
   const weight=seat.pull&&!seat.landed?Math.max(support,bell(2.48,2.78,3.54,release,a.entry)):support;
   const pt=add(chairPosition(),rot2([s*(.224+.054*st.grip),-.14+.044*st.grip],seat.face));
   const palm=mix(.583,.561,st.grip)+chairLift();
   if(weight>.001){
     const pos=actorSpace([...pt,palm]),arc=1-smooth(.56,.82,a.sit);
     pos[0]=s*Math.max(s*pos[0],107+19*arc);
     pos[2]-=19*arc;
     return {pos,weight,hook:st.grip,chair:true};
   }
 }
 const reach=a.pass?.reach||st.reach;
 if(reach>.001){
   const o=furniture.seat,chair=chairPosition();
   const side=Math.sign(rot2(sub(a.pos,chair),-o.turn)[1]);
   const arc=sin(Math.PI*reach);
   const turn=a.pass?0:smooth(.64,.94,a.entry);
   const pass=!!a.pass?.reach;
   const dock=pass?smooth(.73,1,reach):0;
   const middle=add(chair,rot2([.208+.022*arc-.036*dock,(.254+.021*turn+.074*arc-.078*dock)*side],o.turn));
   const height=pass?(a.pass.stage==='push'?.862+.19*dist(chair,a.pass.base):.852+.016*a.pass.amount)+.075*arc:.856+.008*turn+.075*arc;
   const near=a.pass?.reach?a.pass.hand:side;
   if(s!==near)return null;
   return {pos:actorSpace([...middle,height]),weight:reach,chair:!a.pass,pass};
 }
 return null;
}
// Shortest-arc rotation of the arm's local down axis; avoids flipping a
// hanging wrist by 180 degrees at full reach.
function boneFrame(origin,p,q){
 const z=normalize3(minus3(q,p)),k=1/Math.max(.00001,1+z[2]);
 const x=[1-z[0]*z[0]*k,-z[0]*z[1]*k,-z[0]],y=cross3(z,x);
 return compose(translate(...p),[...x,0,...y,0,...z,0,0,0,0,1],translate(...origin.map(k=>-k)));
}
function solveGrip(s,socket,base,goal){
 const x=shoulderX*s,k=goal.weight;
 const elbow=at(base.upper,x,0,368),palm=at(base.hand,x,0,468);
 const direction=normalize3(minus3(goal.pos,socket));
 // Ease the elbow into full extension when reaching for or returning the sofa cushion.
 const distance=hypot(...minus3(goal.pos,socket)),soft=goal.soft;
 const span=soft&&distance>207-soft?207-Math.max(0,207+soft-distance)**2/(4*soft):clamp(distance,23,210);
 const hook=.86*(goal.hook||0),len=107,len2=hypot(48+52*cos(hook),52*sin(hook));
 const reach=plus3(socket,mult3(direction,span));
 // Transport an outward elbow axis with the reach instead of projecting
 // a fixed pole which the hand passes through as the torso turns.
 const pole=[s*.56,.71,1],axis=goal.hook==null?[s*.84,.54,0]:[s*.41,.91,0];
 const bend=goal.chair?normalize3(minus3(axis,mult3(plus3(direction,[0,0,1]),dot3(axis,direction)/(1+direction[2])))):
   normalize3(minus3(pole,mult3(direction,dot3(pole,direction))));
 const projection=(len*len-len2*len2+span*span)/(2*span);
 const target=plus3(plus3(socket,mult3(direction,projection)),mult3(bend,Math.sqrt(Math.max(0,len*len-projection*projection))));
 const mid=blend3(elbow,target,k),end=blend3(palm,reach,k);
 if(goal.chair&&goal.hook==null){
   const lift=sin(Math.PI*k)*smooth(0,.34,k);
   const release=smooth(.65,1.04,actor.entry);
   end[0]+=s*(21+10*release)*lift;
   end[1]-=26*lift;
   end[2]-=52*release*lift;
 }
 const joint=plus3(socket,mult3(normalize3(minus3(mid,socket)),len));
 const to=plus3(joint,mult3(normalize3(minus3(end,joint)),len2));
 const upper=boneFrame([x,0,261],socket,joint),line=boneFrame([x,0,368],joint,to);
 if(goal.rest){
   // The elbow lies on a circle around the shoulder-wrist line. Choose the point
   // closest to a straight continuation of the hand, keeping the wrist relaxed.
   const r=goal.rest,n=at(goal.plane,0,s,0);
   const z=normalize3(blend3(line.slice(8,11),at(goal.plane,s>0?-.54:.52,s>0?.46:.33,-.85),r));
   const wrist=minus3(goal.pos,mult3(z,52));
   const d=minus3(wrist,socket),v=normalize3(d),reachLength=hypot(...d);
   const aim=plus3(z,mult3(n,s*.20*r));
   const axis=normalize3(minus3(mult3(v,dot3(v,aim)),aim));
   const along=(len*len-48*48+reachLength*reachLength)/(2*reachLength);
   const point=plus3(plus3(socket,mult3(v,along)),mult3(axis,Math.sqrt(Math.max(0,len*len-along*along))));
   const arm=boneFrame([x,0,368],point,wrist);
   const roll=r*(Math.atan2(dot3(arm.slice(4,7),n),dot3(arm.slice(0,3),n))+(s>0?.19:0));
   const fore=product(arm,pivot(x,0,368,rotate(0,0,roll)));
   const y=normalize3(cross3(z,fore.slice(0,3)));
   const hand=compose(translate(...wrist),[...cross3(y,z),0,...y,0,...z,0,0,0,0,1],translate(-x,0,-416));
   return {upper:product(boneFrame([x,0,261],socket,point),pivot(x,0,261,rotate(0,0,.4*roll))),fore,hand};
 }
 // Keep the same local transforms at each edge of the reach.
 const fade=smooth(0,.22,k);
 const crossfade=(a,b)=>a.map((v,i)=>mix(v,b[i],fade));
 const fore=goal.pass?product(line,pivot(x,0,368,rotate(0,0,-s*1.24*k))):hook?product(line,pivot(x,0,368,rotate(0,s*Math.atan2(52*sin(hook),48+52*cos(hook))))):line;
 const hand=goal.pass?product(fore,pivot(x,0,416,rotate(0,0,-s*1.01*k))):
   hook?product(fore,pivot(x,0,416,rotate(0,-s*hook))):fore;
 return {upper:crossfade(base.upper,upper),fore:crossfade(base.fore,fore),hand:crossfade(base.hand,hand)};
}
