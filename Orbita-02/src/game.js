let selected=false,editing=false,picked=null,validDrop=true,activeDrag=null,toastTimer,popup='',currentActivity='',lastTip='';
const press=(id,flag)=>$(id).setAttribute('aria-pressed',String(!!flag));
function notify(text){
 $('message').hidden=!text;$('message').textContent=text;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('message').hidden=true,2200);
}
function select(flag=true){selected=flag;press('person',flag);if(!flag)hideMenu();else $('message').hidden=true}
function hideMenu(){
 $('pop').hidden=true;$('help').hidden=true;press('mood',false);press('act',false);popup='';
}
function home(){
 Object.assign(camera,{yaw:34*rad,pitch:25*rad,zoom:1,target:[0,0,1.435],follow:false});press('follow',false);
}
function follow(){
 if(camera.follow){home();return}
 select();camera.follow=true;camera.zoom=clamp(2.05,1.5,3);camera.pitch=18*rad;press('follow',true);
}
function order(request){
 hideMenu();
 if(!selected){notify('先用左键选中炭灰');return}
 if(!command(request)){notify('这里走不到，换个位置试试');return}
 actor.auto=false;
}
function showMenu(id){
 if(editing)return;
 const was=popup;hideMenu();if(was===id)return;
 select();popup=id;press(id,true);const panel=$('pop');panel.hidden=false;
 panel.innerHTML='<h2>'+(id==='mood'?'表情':'动作')+'</h2><div id="options"></div>';
 const items=id==='mood'?titles:['挥手','停下','起身','拉椅入座','抱枕坐下','挪开抱枕','抱紧一下','去床头柜','挪椅通过','去书柜','到床边','看绿植','去书桌'];
 items.forEach((text,i)=>{
  const btn=document.createElement('button');btn.textContent=text;$('options').appendChild(btn);
  if(id==='mood')btn.setAttribute('aria-pressed',String(actor.expression===i));
  btn.onclick=()=>{
   if(id==='mood'){
     actor.expression=i;actor.blink=0;actor.nextBlink=actor.clock+3;portrait();
     for(const b of $('options').children)b.setAttribute('aria-pressed',String(b===btn));return;
   }
   hideMenu();
   if(i===0){
     if(actor.seat?.id==='sofa'&&actor.pillowSide<.98){actor.putAside=true;actor.pendingWave=true}
     else actor.wave=2.64;
     return
   }
   if(i===1||i===2){halt();return}
   if(i>=4&&i<=6){actor.auto=false;if(!holdRequest(i===5,i===6))notify('沙发前方没有可达的位置');return}
   order(['seat',null,null,null,'night','makeway','shelf','bed','plant','desk'][i-3]);
  };
 });
}
function refreshUI(){
 const a=actor;
 const name=editing?(picked?picked.label:'布置中'):({idle:'休息中',sit:'坐下中',rise:'起身中',walk:'行走中',turn:'转身中',seated:a.seat?.id==='seat'?'坐在粉椅':a.pillowSide>.94?'靠在沙发':a.lap>=.55?'靠枕放腿上':'抱着靠枕',push:'挪开椅子',restore:'放回椅子',pullout:'拉开椅子',pushin:'拉回椅子',squeeze:'侧身挤过',pickup:'拿起抱枕',replace:'放回抱枕'})[a.task];
 if(currentActivity!==name){$('activity').textContent=name;currentActivity=name}
 if($('auto').getAttribute('aria-pressed')!==String(a.auto))press('auto',a.auto);
 const tip=editing?(picked?'滚轮旋转　拖动摆放':'拖动家具自由摆放'):selected?'<b></b>取消选中<b></b>指定位置':'<b></b>选中角色<b></b>移动';
 if(tip!==lastTip){$('tips').innerHTML=tip;lastTip=tip}
}
const layoutKey='orbita.layout.2';
function saveRoom(){
 try{localStorage.setItem(layoutKey,JSON.stringify(props.map(o=>[...o.pos,o.turn])))}catch{notify('当前环境无法保存布局')}
}
function resetLayout(){
 for(const o of props){o.pos=o.origin.slice();o.turn=0}
 rebuild();
 if(!free(actor.pos))actor.pos=[-.46,-1.24];
}
function loadRoom(){
 try{
   const saved=JSON.parse(localStorage.getItem(layoutKey));
   if(Array.isArray(saved)&&saved.length===props.length&&saved.every(row=>Array.isArray(row)&&row.length===3&&row.every(Number.isFinite))){
     props.forEach((o,i)=>{o.pos=saved[i].slice(0,2);o.turn=saved[i][2]});
     rebuild();if(!free(actor.pos))actor.pos=vertices.find(free)||actor.pos;
     if(!free(actor.pos))resetLayout();
   }else resetLayout();
 }catch{resetLayout()}
}
function edit(){
 if(actor.pass){notify('等炭灰把椅子放回原位');return}
 if(!free(actor.pos)){notify('先让炭灰走出窄缝');return}
 if(actor.seat){halt();notify('炭灰起身后即可布置');return}
 if(activeDrag)return;
 editing=!editing;hideMenu();picked=null;validDrop=true;
 if(editing){halt(true);select(false);home();camera.pitch=39*rad;camera.target=[0,0,1.435]}
 else {rebuild();saveRoom();home()}
 $('actions').hidden=editing;$('tools').hidden=!editing;press('edit',editing);
 $('edit').querySelector('span').textContent=editing?'完成':'布置';
 document.body.classList.toggle('editing',editing);
}
function spinProp(amount){
 if(!picked){notify('先选一件家具');return}
 const old=picked.turn;picked.turn+=amount;
 validDrop=legalPlacement(picked,actor.pos);
 if(activeDrag?.type==='prop')return;
 if(!validDrop){picked.turn=old;notify('旋转后会碰到其他物件');validDrop=true}else rebuild();
}
$('restore').onclick=()=>{if(!activeDrag){resetLayout();picked=null;validDrop=true}};
$('done').onclick=$('edit').onclick=edit;
$('ccw').onclick=()=>spinProp(5*rad);$('cw').onclick=()=>spinProp(-5*rad);
$('info').onclick=()=>{const old=$('help').hidden;hideMenu();$('help').hidden=!old};$('close').onclick=hideMenu;
$('person').onclick=()=>{if(!editing)select()};
$('home').onclick=home;$('follow').onclick=follow;
$('mood').onclick=()=>showMenu('mood');$('act').onclick=()=>showMenu('act');
$('auto').onclick=()=>{hideMenu();select();if(actor.auto)halt();else{actor.auto=true;actor.nextVisit=actor.clock}};
const touches=new Map();let pinch=0;
const touchDistance=()=>{const p=Array.from(touches.values());return p.length<2?0:dist(p[0],p[1])};
function zoomAt(x,y,factor){
 const q=unproject(x,y);camera.zoom=clamp(camera.zoom*factor,.74,3.8);updateCamera(0);
 if(!camera.follow){
  const diff=sub(q,unproject(x,y));
  camera.target[0]=clamp(camera.target[0]+diff[0],-2.6,2.6);
  camera.target[1]=clamp(camera.target[1]+diff[1],-2.4,2.4);
 }
}
canvas.addEventListener('contextmenu',e=>e.preventDefault());
canvas.addEventListener('wheel',e=>{
 e.preventDefault();
 if(editing&&picked)spinProp(-Math.sign(e.deltaY)*rad*(e.shiftKey?1:5));
 else zoomAt(e.clientX,e.clientY,Math.exp(clamp(-e.deltaY*.0011,-.32,.32)));
},{passive:false});
canvas.addEventListener('pointerdown',e=>{
 e.preventDefault();const x=e.clientX,y=e.clientY;
 canvas.setPointerCapture(e.pointerId);
 if(e.pointerType==='touch'){
   touches.set(e.pointerId,[x,y]);if(touches.size>1){finishDrag(false);pinch=touchDistance();return}
 }
 hideMenu();
 if(e.button===2){
    if(!editing)order(rayPick(x,y)?.id||unproject(x,y));else picked=null;
    return;
 }
 if(activeDrag)return;
 let type=e.button===1?'orbit':e.shiftKey?'pan':'click';
 if(type==='click'&&editing){picked=rayPick(x,y);if(picked)type='prop'}
 activeDrag={id:e.pointerId,type,x,y,prev:[x,y],start:unproject(x,y),pos:picked?.pos,turn:picked?.turn,touch:e.pointerType==='touch'};
 if(type==='prop')canvas.style.cursor='grabbing';
});
canvas.addEventListener('pointermove',e=>{
 const x=e.clientX,y=e.clientY;
 if(touches.has(e.pointerId))touches.set(e.pointerId,[x,y]);
 if(touches.size>1){
  const d=touchDistance();if(pinch>2&&d>2)zoomAt(x,y,d/pinch);pinch=d;return;
 }
 const drag=activeDrag;
 if(!drag){canvas.style.cursor=!editing&&hitsActor(x,y)?'pointer':editing?'grab':selected?'crosshair':'default';return}
 if(e.pointerId!==drag.id)return;
 const dx=x-drag.prev[0],dy=y-drag.prev[1];drag.prev=[x,y];
 if(drag.type==='click'&&hypot(x-drag.x,y-drag.y)>5)drag.type='orbit';
 if(drag.type==='orbit'){
  camera.yaw=clamp(camera.yaw-dx*.005,14*rad,76*rad);camera.pitch=clamp(camera.pitch+dy*.004,9*rad,69*rad);
 }else if(drag.type==='pan'){
  camera.follow=false;press('follow',false);
  const diff=sub(drag.start,unproject(x,y));
  camera.target[0]=clamp(camera.target[0]+diff[0],-2.6,2.6);camera.target[1]=clamp(camera.target[1]+diff[1],-2.4,2.4);
 }else if(drag.type==='prop'&&picked){
  picked.pos=add(drag.pos,sub(unproject(x,y),drag.start));validDrop=legalPlacement(picked,actor.pos);
 }
});
function finishDrag(ok){
 const drag=activeDrag;if(!drag)return;
 activeDrag=null;canvas.style.cursor='default';
 if(drag.type==='prop'&&picked){
   if(!ok||!validDrop){picked.pos=drag.pos;picked.turn=drag.turn;if(ok)notify('无法放在这里，已退回原位')}
   validDrop=true;rebuild();
 }else if(ok&&drag.type==='click'&&!editing){
   if(hitsActor(drag.x,drag.y))select();
   else if(drag.touch&&selected)order(rayPick(drag.x,drag.y)?.id||unproject(drag.x,drag.y));
   else select(false);
 }
}
for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>{
 touches.delete(e.pointerId);if(e.pointerId===activeDrag?.id)finishDrag(type==='pointerup');
});
window.addEventListener('keydown',e=>{
 if(e.ctrlKey||e.metaKey||e.altKey||e.repeat)return;
 const k=e.key.toLowerCase();
 if(k==='escape'){if(popup||!$('help').hidden)hideMenu();else if(editing)edit();else select(false)}
 if(k==='1'&&!editing)select();
 if(k===' '){e.preventDefault();halt()}
 if(k==='f'&&!editing)follow();if(k==='h')home();
 if(k==='b')edit();if(k==='?'||k==='/')$('info').click();
 if(editing&&(k==='q'||k==='e'))spinProp((k==='q'?1:-1)*rad*5);
});
function portrait(){
 const w=canvas.width,h=canvas.height,k=Math.min(w,h),saved=viewMatrix;
 gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 const a=actor,turn=a.yaw;
 const p=rootPoint(),f=pose(),z=floorHeight(p)+(ground-at(f.head,0,0,141)[2])*unit;
 const view=compose([k/w*3.26,0,0,0,0,0,.089,0,0,k/h*3.26,0,0,0,0,0,1],rotate(0,0,-turn),translate(-p[0],-p[1],-z));
 viewMatrix=view;drawBody(f,a.expression);
 const panel=$('face'),ctx=panel.getContext('2d');ctx.clearRect(0,0,144,144);
 ctx.drawImage(canvas,(w-k)/2,(h-k)/2,k,k,0,0,144,144);viewMatrix=saved;render();
}
let previous=0;
function tick(now){
 let dt=previous?clamp((now-previous)/1000,0,.1):0;previous=now;
 const elapsed=dt;
 while(dt>0){const step=Math.min(dt,1/90);updateMotion(step);dt-=step}
 updateCamera(elapsed);render();refreshUI();requestAnimationFrame(tick);
}
window.addEventListener('resize',fit);
document.addEventListener('visibilitychange',()=>{previous=0});
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();notify('图形设备正在恢复')});
canvas.addEventListener('webglcontextrestored',()=>location.reload());
titles[1]='闭眼';
load();loadScene();loadRoom();fit();updateCamera(0);portrait();refreshUI();requestAnimationFrame(tick);
