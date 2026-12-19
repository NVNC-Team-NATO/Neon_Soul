const nearModel=meta.filter(o=>!o.light),walkModel=meta.filter(o=>o.light);
const camera={yaw:34*rad,pitch:25*rad,zoom:1,target:[0,0,1.435],follow:false};
let viewMatrix=I,px=1,W=0,H=0,device=1,stageProgram,inkProgram,markerBuffer,maskQuad;
const color4=(r,g,b,a=1)=>[r/255,g/255,b/255,a];
const mint=color4(123,255,231),milk=color4(255,252,225),gold=color4(255,203,108),inkline=color4(28,36,61,.74),rose=color4(255,108,117);
function compileGL(vertex,fragment){
 const p=gl.createProgram();
 for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
  const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
  if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
  gl.attachShader(p,shader);
 }
 gl.linkProgram(p);
 if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
 return {p,v:gl.getAttribLocation(p,'v'),c:gl.getAttribLocation(p,'c'),m:gl.getUniformLocation(p,'m'),world:gl.getUniformLocation(p,'world'),sky:gl.getUniformLocation(p,'sky'),wind:gl.getUniformLocation(p,'wind')};
}
function bytesOf(str){const s=atob(str),b=new Uint8Array(s.length);for(let j=0;j<b.length;j++)b[j]=s.charCodeAt(j);return b}
function bufferOf(type,bytes){
 const b=gl.createBuffer();gl.bindBuffer(type,b);gl.bufferData(type,bytes,gl.STATIC_DRAW);return b;
}
// The skyline is packed as eight vertices per box. Place panes on the
// street-facing walls, sharing their color until each light comes on.
function skylinePanes(mesh){
 const xyz=new Float32Array(mesh.v.buffer),verts=Array.from(new Uint32Array(mesh.v.buffer)),indices=Array.from(new Uint16Array(mesh.i.buffer));
 const point=new Float32Array(3),bits=new Uint32Array(point.buffer);
 let seed=2347;
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 for(let i=0;i<xyz.length;i+=32){
  const x=xyz[i+24],y=xyz[i+1],z=xyz[i+26],w=xyz[i+25]-y,h=z-xyz[i+2];
  if(h<1.5||w>2||w<.6||x<-15)continue;
  const cols=Math.floor(w/.235),dx=w/cols,dy=.315;
  for(let row=0;row<5;row++)for(let col=0;col<cols;col++){
   if(random()>.54)continue;
   const base=verts.length/4,color=(verts[i+3]&0xffffff)|((1+Math.floor(random()*244))<<24);
   for(const [u,v] of [[.23,.4],[.77,.4],[.77,.76],[.23,.76]]){
    point.set([x+.001,y+(col+u)*dx,z-(row+v)*dy]);verts.push(...bits,color);
   }
   indices.push(base,base+1,base+2,base,base+2,base+3);
  }
 }
 return {v:new Uint8Array(Uint32Array.from(verts).buffer),i:Uint16Array.from(indices)};
}
function loadScene(){
 stageProgram=compileGL(`
 attribute vec3 v;
 attribute vec4 c;
 uniform mat4 m,world;
 uniform vec3 sky;
 uniform vec2 wind;
 uniform vec4 lightCycle;
 varying vec4 tint;
 varying vec3 backdrop;
 void main(){
   vec4 q=world*vec4(v,1.);
   tint=c;
   backdrop=vec3(0.);
   if(sky.z>0.){
     // Project actual vertices from the exterior viewpoint onto the window.
     // Preserve homogeneous W and analytic depth for perspective and occlusion.
     float d=-2.48-q.x;
     float night=lightCycle.x, warm=lightCycle.y, sunset=lightCycle.z;
     vec3 evening,midnight;
     if(wind.y>1.5){
       float gust=sin(2.26*wind.x+v.y*2.43)+.53*sin(3.91*wind.x+v.x*3.);
       q.y+=.037*gust*smoothstep(.37,1.16,v.z);
       q.z+=.016*sin(2.5*wind.x+v.y)*smoothstep(.34,1.12,v.z);
       evening=c.rgb*mix(vec3(.98,.96,.98),vec3(1.17,.83,.74),sunset)+vec3(.08,0.,.05);
       midnight=vec3(.025,.025,.15)+c.rgb*vec3(.21,.41,.54);
     }else if(wind.y>.5){
       float rim=smoothstep(.8,.99,c.r);
       evening=mix(mix(vec3(.78,.65,.81),vec3(.81,.47,.59),sunset),vec3(1.,.89-.1*sunset,.8-.19*sunset),rim);
       midnight=mix(vec3(.21,.26,.49),vec3(.29,.37,.63),rim);
     }else{
       if(q.x < -20.)backdrop=vec3(q.yz,1.);
       evening=c.rgb*mix(vec3(.98,.86,.83),vec3(1.,.74,.62),sunset)+vec3(.10,.01,.12);
       midnight=vec3(.015,.035,.13)+c.rgb*vec3(.29,.31,.43);
       if(q.x < -9.)midnight+=vec3(.07,.08,.11);
     }
     tint=vec4(mix(mix(c.rgb,evening,warm),midnight,night),1.);
     if(c.a<.99){
       float on=smoothstep(c.a,c.a+.12,lightCycle.w);
       tint.rgb=mix(tint.rgb,mix(vec3(1.,.65,.36),vec3(1.,.91,.62),fract(17.*c.a)),on);
     }
     float w=sky.z+d;
     gl_Position=m*vec4(-2.48*w,sky.z*q.y+d*sky.x,sky.z*q.z+d*sky.y,w);
     gl_Position.z=w-2.*sky.z;
   }else gl_Position=m*q;
 }`,
 `precision highp float;
 uniform vec4 lightCycle;
 varying vec4 tint;
 varying vec3 backdrop;
 void main(){
   gl_FragColor=tint;
   if(backdrop.z>.5){
     float night=lightCycle.x, warm=lightCycle.y, sunset=lightCycle.z;
     float h=smoothstep(1.,15.,backdrop.y);
     vec3 blue=mix(vec3(.48,.68,1.),vec3(.26,.46,.90),h);
     vec3 glow=mix(vec3(1.,.81,.63),vec3(1.,.56,.36),sunset);
     vec3 violet=mix(vec3(.42,.68,.94),vec3(.39,.29,.71),sunset);
     vec3 rose=mix(vec3(1.,.71,.74),vec3(1.,.55,.61),sunset);
     vec3 twilight=mix(mix(glow,rose,smoothstep(.1,.55,h)),violet,smoothstep(.33,1.,h));
     vec3 dark=mix(vec3(.22,.31,.63),vec3(.043,.072,.23),h);
     vec3 skyColor=mix(mix(blue,twilight,warm),dark,night);
     if(night>.52){
       vec2 p=backdrop.xy*.72,cell=floor(p);
       vec3 r=fract(vec3(cell.xyx)*vec3(.1031,.1030,.0973));
       r+=dot(r,r.yzx+33.33);
       r=fract((r.xxy+r.yzz)*r.zyx);
       float star=1.-smoothstep(.012,.038+.036*r.z,length(fract(p)-.15-.7*r.xy));
       skyColor+=vec3(.87,.88,.78)*star*step(.53,r.z)*(.42+.58*r.x)*smoothstep(.52,1.,night);
     }
     gl_FragColor=vec4(skyColor,1.);
   }
 }`
 );
 stageProgram.cycle=gl.getUniformLocation(stageProgram.p,'lightCycle');
 inkProgram=compileGL('attribute vec3 v;attribute vec4 c;uniform mat4 m;varying vec4 tint;void main(){tint=c;gl_Position=m*vec4(v,1.);}',
 'precision mediump float;varying vec4 tint;void main(){gl_FragColor=tint;}');
 markerBuffer=gl.createBuffer();
 for(const [i,o] of roomMeshes.entries()){
   let mesh=i===19?windowFoliage():{v:bytesOf(o.v),i:bytesOf(o.i)};
   if(i===16)mesh=skylinePanes(mesh);
   o.xyz=new Float32Array(mesh.v.buffer);o.ind=new Uint16Array(mesh.i.buffer);
   if(i===0)prepareClock(o);
   o.vbo=bufferOf(gl.ARRAY_BUFFER,mesh.v);o.ibo=bufferOf(gl.ELEMENT_ARRAY_BUFFER,o.ind);
   o.obj=props.find(q=>q.meshes.includes(i));
 }
 gl.clearStencil(0);
}
function fit(){
 W=innerWidth;H=innerHeight;device=Math.min(window.devicePixelRatio||1,2,Math.sqrt(4200000/(W*H)));
 canvas.width=Math.round(W*device);canvas.height=Math.round(H*device);gl.viewport(0,0,canvas.width,canvas.height);
}
function updateCamera(dt){
 const a=camera,t=a.yaw,b=a.pitch,c=cos(t),s=sin(t),u=sin(b),v=cos(b);
 if(a.follow){
   const [x,y]=rootPoint(),target=[x,y,.83-actor.sit*.14];
   a.target=a.target.map((k,i)=>mix(k,target[i],1-Math.exp(-dt*10)));
 }
 const width=5.25*c+4.78*s,height=width*u+2.88*v;
 px=Math.min((W-(W<660?16:44))/width,(H-(W<660?119:78))/height)*a.zoom;
 const kx=px*2/W,ky=px*2/H,d=-.083;
 viewMatrix=product([c*kx,-s*u*ky,s*v*d,0, s*kx,c*u*ky,-c*v*d,0, 0,v*ky,u*d,0, 0,W<660?.018:.011,0,1],translate(...a.target.map(n=>-n)));
}
function project(p,z=.02){
 const q=at(viewMatrix,p[0],p[1],z);
 return [(q[0]+1)*W*.5,(1-q[1])*H*.5,q[2]];
}
function unproject(x,y,z=.018){
 const a=camera,s=sin(a.yaw),c=cos(a.yaw),v=(x-W*.5)/px,
 u=((H*(W<660?.491:.4945)-y)/px-(z-a.target[2])*cos(a.pitch))/sin(a.pitch);
 return [a.target[0]+v*c-u*s,a.target[1]+v*s+u*c];
}
function disableArrays(){for(let i=0;i<3;i++)gl.disableVertexAttribArray(i)}
function stageBegin(){
 disableArrays();const p=stageProgram;gl.useProgram(p.p);gl.uniformMatrix4fv(p.m,false,viewMatrix);
 gl.enableVertexAttribArray(p.v);gl.enableVertexAttribArray(p.c);gl.uniform3f(p.sky,0,0,0);
}
function drawMesh(index,model){
 const o=roomMeshes[index],p=stageProgram;
 gl.uniformMatrix4fv(p.world,false,model||transformOf(o.obj));
 gl.uniform2f(p.wind,actor.clock,index===19?2:index===18?1:0);
 gl.bindBuffer(gl.ARRAY_BUFFER,o.vbo);
 gl.vertexAttribPointer(p.v,3,gl.FLOAT,false,16,0);gl.vertexAttribPointer(p.c,4,gl.UNSIGNED_BYTE,true,16,12);
 gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,o.ibo);gl.drawElements(gl.TRIANGLES,o.ind.length,gl.UNSIGNED_SHORT,0);
}
const stamp=[];
function tri(a,b,c,color){stamp.push(...a,...color,...b,...color,...c,...color)}
function quad(a,b,c,d,color){tri(a,b,c,color);tri(c,d,a,color)}
function ring(p,z,r,w,col,arc=TAU,offset=0,ratio=1){
 const n=Math.max(4,Math.round(52*arc/TAU));
 const pt=(a,b)=>[p[0]+cos(a)*b,p[1]+sin(a)*b*ratio,z];
 for(let j=0;j<n;j++){const a=offset+arc*j/n,b=offset+arc*(j+1)/n;
   quad(pt(a,r-w),pt(a,r),pt(b,r),pt(b,r-w),col)}
}
function strip(a,b,z,w,col){
 const t=angleOf(sub(b,a)),n=[w*cos(t)/2,w*sin(t)/2];
 quad([...add(a,n),z],[...add(b,n),z],[...sub(b,n),z],[...sub(a,n),z],col);
}
function flush(){
 if(!stamp.length)return;
 const p=inkProgram;disableArrays();gl.useProgram(p.p);gl.uniformMatrix4fv(p.m,false,viewMatrix);
 gl.bindBuffer(gl.ARRAY_BUFFER,markerBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(stamp),gl.DYNAMIC_DRAW);
 gl.enableVertexAttribArray(p.v);gl.enableVertexAttribArray(p.c);gl.vertexAttribPointer(p.v,3,gl.FLOAT,false,28,0);gl.vertexAttribPointer(p.c,4,gl.FLOAT,false,28,12);
 gl.drawArrays(gl.TRIANGLES,0,stamp.length/7);stamp.length=0;
}
function localTimeSeconds(){
 const now=new Date();
 return now.getHours()*3600+now.getMinutes()*60+now.getSeconds()+now.getMilliseconds()/1000;
}
let roomTime=0;
// Local hour, darkness, warm light, sunset hue, lit fraction of homes.
const daylightKeys=[
 [0,1,0,0,.59],[4,1,0,0,.18],[5,.78,.41,0,.27],[6.25,.09,1,0,.06],
 [9,0,.1,0,0],[12,0,0,.5,0],[15,0,.1,1,0],[18.25,.13,1,1,.23],
 [19.25,.68,.85,1,.82],[21,1,0,1,1],[24,1,0,0,.59]
];
function windowView(){
 roomTime=localTimeSeconds();
 gl.enable(gl.STENCIL_TEST);gl.stencilFunc(gl.ALWAYS,1,255);gl.stencilOp(gl.KEEP,gl.KEEP,gl.REPLACE);
 gl.depthMask(false);
 quad([-2.48,-1.26,.436],[-2.48,1.26,.436],[-2.48,1.26,2.462],[-2.48,-1.26,2.462],color4(159,190,255));flush();
 gl.stencilFunc(gl.EQUAL,1,255);gl.stencilOp(gl.KEEP,gl.KEEP,gl.KEEP);gl.depthMask(true);stageBegin();
 const eyeDistance=clamp(3.15/camera.zoom**.29+.23*camera.target[0],1.38,4.45);
 const eyeY=-.61+camera.target[1]*.62+2.9*(camera.yaw-34*rad);
 const eyeZ=1.5+1.15*(camera.pitch-25*rad)+.37*(camera.target[2]-1.435);
 gl.uniform3f(stageProgram.sky,eyeY,eyeZ,eyeDistance);
 const hour=roomTime/3600,j=daylightKeys.findIndex(k=>k[0]>hour),a=daylightKeys[j-1],b=daylightKeys[j];
 const t=smooth(a[0],b[0],hour);
 gl.uniform4f(stageProgram.cycle,mix(a[1],b[1],t),mix(a[2],b[2],t),mix(a[3],b[3],t),mix(a[4],b[4],t));
 drawMesh(16);drawMesh(19);
 const drift=(actor.clock*.62)%46;
 for(const dy of [drift-46,drift])drawMesh(18,translate(0,dy,0));
 gl.disable(gl.STENCIL_TEST);gl.clear(gl.DEPTH_BUFFER_BIT);gl.uniform3f(stageProgram.sky,0,0,0);
}
function seatSupport(p){
 if(actor.seat?.id==='sofa'&&actor.sit>.35){
   const front=.296385-dot(sub(p,furniture.sofa.pos),vector(actor.yaw));
   return [ground+(floorHeight(p)-.465469)/unit,-front/unit,-smooth(.35,.5,actor.sit)];
 }
 if(actor.seat?.id!=='seat'||actor.sit<=.7)return [0,0,0];
 // Once aligned, the seat and hip share the hop. Measure from the flat top
 // to its front bevel in avatar coordinates (+z down, -y forward).
 const front=.201-dot(sub(p,chairPosition()),vector(actor.yaw));
 return [ground+(floorHeight(p)-actor.seat.z)/unit,-front/unit,smooth(.7,.825,actor.sit)];
}
function drawBody(f,m){
 const p=rootPoint(),h=floorHeight(p)+chairLift();
 const support=seatSupport(p);
 const mat=compose(viewMatrix,translate(...p,h+ground*unit),rotate(0,0,actor.yaw),[unit,0,0,0,0,unit,0,0,0,0,-unit,0,0,0,0,1]);
 disableArrays();gl.useProgram(program);gl.enableVertexAttribArray(P);gl.enableVertexAttribArray(B);
 gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buffers.i);
 gl.uniformMatrix4fv(uni.mvp,false,mat);
 gl.uniform1f(uni.expression,m);
 gl.uniform1f(uni.eyeX,-sin(actor.yaw-camera.yaw+Math.atan2(f.head[1],f.head[0]))*cos(camera.pitch));
 /*@avatar-batches*/
function groundUI(){
 const p=rootPoint(),a=actor;
 if(editing&&picked){
  for(const o of outline(picked)){
   const pts=polygon(o,.032).points;
   for(let i=0;i<pts.length;i++)strip(pts[i],pts[(i+1)%pts.length],.023,.026,validDrop?mint:rose);
  }
 }
 if(selected&&!editing){
  ring(p,.022,.285,.037,inkline);ring(p,.023,.277,.021,mint);
  for(let i=0;i<4;i++)ring(p,.024,.309,.018,milk,.46,actor.clock*.32+i*Math.PI*.5);
  const dir=vector(a.yaw),edge=[-dir[1],dir[0]],center=add(p,times(dir,.298));
  tri([...add(center,times(edge,.052)),.026],[...add(center,times(dir,.077)),.026],[...sub(center,times(edge,.052)),.026],mint);
 }
 flush();
}
function drawOrder(){
 const a=actor;if(!a.points.length||editing)return;
 let route=a.points;
 if(a.pass)route=[...a.points,...(a.pass.stage==='approach'?a.pass.cross.path.points:[]),...a.pass.goal.path.points];
 const goal=route.at(-1),path=[goal,...route.slice(0,-1).reverse(),a.pos];
 const dash=.168,zoom=clamp(130/px,.68,1.8);
 let progress=0;
 for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i],d=dist(a,b);
  if(d<.00001)continue;
  for(let start=-progress;start<d;start+=dash){
   const l=Math.max(0,start),r=Math.min(d,start+.101);
   if(r<=l)continue;
   const p=lerp(a,b,l/d),q=lerp(a,b,r/d);
   strip(p,q,.028,.048*zoom,inkline);strip(p,q,.029,.025*zoom,milk);
  }
  progress=(progress+d)%dash;
 }
 ring(goal,.031,.135,.041,inkline);ring(goal,.032,.128,.024,gold);
 ring(goal,.033,.052,.052,gold);ring(goal,.032,.165+.022*sin(5*a.clock),.012,milk);
 flush();
}
function render(){
 gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT|gl.STENCIL_BUFFER_BIT);
 windowView();
 for(let i=0;i<16;i++)drawMesh(i);
 drawMesh(17,cushionMatrix());
 drawClock();
 gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
 groundUI();gl.disable(gl.DEPTH_TEST);drawOrder();gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.disable(gl.BLEND);
 drawBody(pose(),actor.blink>0&&actor.expression===0?1:actor.expression);
}
function rayPick(x,y){
 const u=x*2/W-1,v=1-y*2/H;
 let best=Infinity,object=null;
 for(const o of roomMeshes){
  const pillow=o===roomMeshes[17];
  if(!o.obj&&!pillow)continue;
  const verts=o.xyz,idx=o.ind,m=product(viewMatrix,pillow?cushionMatrix():transformOf(o.obj));
  const a=o.projected||(o.projected=new Float32Array(verts.length));
  for(let i=0;i<verts.length;i+=4){
   const x=verts[i],y=verts[i+1],z=verts[i+2];
   for(let j=0;j<3;j++)a[i+j]=x*m[j]+y*m[4+j]+z*m[8+j]+m[12+j];
  }
  for(let i=0;i<idx.length;i+=3){
   const l=idx[i]*4,b=idx[i+1]*4,c=idx[i+2]*4;
   const dx=u-a[l],dy=v-a[l+1],bx=a[b]-a[l],by=a[b+1]-a[l+1],cx=a[c]-a[l],cy=a[c+1]-a[l+1],det=bx*cy-by*cx;
   if(Math.abs(det)<1e-10)continue;
   const s=(dx*cy-dy*cx)/det,t=(dy*bx-dx*by)/det;
   if(s<0||t<0||s+t>1)continue;
   const z=a[l+2]*(1-s-t)+a[b+2]*s+a[c+2]*t;
   if(z<best){best=z;object=pillow?(editing?furniture.sofa:{id:'pillow'}):o.obj}
  }
 }
 return object;
}
function hitsActor(x,y){
 const p=rootPoint(),k=actor.sit*.165;
 for(const [z,r] of [[1.33,.225],[1.18,.208],[1,.198],[.805,.208],[.61,.171],[.44,.155],[.267,.157],[.11,.16]]){
   const q=project(z<.65?add(p,times(vector(actor.yaw),actor.sit*.30)):p,z-(z>.55?k:0));
   if(hypot(q[0]-x,q[1]-y)<Math.max(13,r*px))return true;
 }
 return false;
}
