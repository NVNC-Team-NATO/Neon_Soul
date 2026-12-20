'use strict';
const fs=require('node:fs'),path=require('node:path');
const source=name=>fs.readFileSync(path.resolve(__dirname,name),'utf8').replace(/\r/g,'');
const walk=source('assets/Charcoal-Walk-v9.html');
const section=(a,b)=>{const i=walk.indexOf(a),j=walk.indexOf(b,i+1);if(i<0||j<i)throw Error(a+' / '+b);return walk.slice(i,j)};
// Split long edges between adjacent elbow rings before the vertex shader bends them.
function refineElbows(_,json,encoded){
 const meta=JSON.parse(json),data=Buffer.from(encoded,'base64'),arm=meta.find(o=>o.group===3&&!o.light);
 const xyz=Array.from(new Int16Array(data.buffer,data.byteOffset+arm.xyz,arm.n*3));
 const weights=Array.from(data.subarray(arm.attach,arm.attach+arm.n));
 const z=i=>xyz[i*3+2],inBend=i=>weights[i]===255&&z(i)>64*(330-396.5)&&z(i)<64*(406-396.5);
 const edges=new Map();
 function middle(a,b){
   const key=Math.min(a,b)*65536+Math.max(a,b);
   if(edges.has(key))return edges.get(key);
   const i=weights.length;edges.set(key,i);weights.push(255);
   for(let k=0;k<3;k++)xyz.push(Math.round((xyz[3*a+k]+xyz[3*b+k])/2));
   return i;
 }
 const blocks=[data];let offset=data.length;
 function append(bytes){
   const start=offset;blocks.push(bytes);offset+=bytes.length;return start;
 }
 for(const part of arm.parts){
   const input=new Uint16Array(data.buffer,data.byteOffset+part[0],part[1]),out=[];
   for(let i=0;i<input.length;i+=3){
     let a=input[i],b=input[i+1],c=input[i+2];
     if(!inBend(a)||!inBend(b)||!inBend(c)){out.push(a,b,c);continue}
     if(z(a)===z(b))[a,b,c]=[c,a,b];
     else if(z(a)===z(c))[a,b,c]=[b,c,a];
     if(z(b)!==z(c))throw Error('Expected paired elbow rings');
     const p=middle(a,b),q=middle(a,c);
     out.push(a,p,q,p,b,c,p,c,q);
   }
   part[0]=append(Buffer.from(new Uint16Array(out).buffer));part[1]=out.length;
 }
 if(!edges.size||weights.length>65535)throw Error('Invalid elbow mesh');
 arm.n=weights.length;
 arm.xyz=append(Buffer.from(new Int16Array(xyz).buffer));
 arm.attach=append(Buffer.from(weights));
 return `const meta=${JSON.stringify(meta)};\nconst data='${Buffer.concat(blocks).toString('base64')}';`;
}
const rig=(section('const meta=','function pose(phase,juice=1)')+
           section('// Four rigid transforms per batch.', 'function drawGround(').split('\nconst groundCanvas')[0].split('\nfunction shadow')[0])
  .replace(/const meta=(.+);\nconst data='([^']+)';/,refineElbows)
  .replace(/uniform vec4 basis, scalePan;\nuniform float center, layer;/,'uniform mat4 mvp; uniform float layer, armX; uniform vec3 seatPad;')
  .replace(' float x=p.x*basis',`
 // A rational quadratic keeps the bend radius constant through the elbow.
 if(armX!=0. && local.z>324. && local.z<437. && skin.w<1.){
   float t=clamp((local.z-324.)/88.,0.,1.);
   vec3 a=bones[0][2].xyz, b=bones[1][2].xyz;
   float u=1.-t, c=.5*length(normalize(a)+normalize(b));
   vec3 center=(bones[0]*vec4(armX,0.,368.,1.)).xyz+44.*(t*t*b-u*u*a)/(u*u+2.*c*t*u+t*t)+max(local.z-412.,0.)*b;
   float wrist=skin.z/(1.-skin.w);
   center=mix(center,(bones[2]*vec4(armX,0.,local.z,1.)).xyz,wrist);
   vec3 tangent=normalize(mix(normalize(u*(u*c+t)*a+t*(t*c+u)*b),bones[2][2].xyz,wrist));
   vec3 axis=mix(mix(bones[0][0].xyz,bones[1][0].xyz,t),bones[2][0].xyz,wrist);
   vec3 y=normalize(cross(tangent,axis));
   vec3 ring=center+cross(y,tangent)*(local.x-armX)+y*local.y;
   p=mix(ring,(bones[3]*local).xyz,skin.w);
 }
 // Compress the loaded underside and release it gradually over the bevel.
 if(seatPad.z<0.){
   // The sofa rises 24 mm across the seat, then curves down over the front.
   float d=seatPad.y-p.y, edge=max(0.,d-5.);
   float floorZ=seatPad.x-.052*d-.1+.013*edge*edge;
   float gap=floorZ-p.z, loaded=gap-12.*(1.-smoothstep(12.,38.,gap));
   float contact=.5*(loaded+sqrt(loaded*loaded+7.+60.*smoothstep(-104.,-70.,seatPad.y)));
   p.z=mix(p.z,floorZ-contact,-seatPad.z*(1.-smoothstep(17.,26.,edge)));
 }else if(seatPad.z>0.){
   // Half a coarse thigh edge may bridge the transition to the bevel.
   float edge=max(0.,seatPad.y-p.y-11.);
   float floorZ=seatPad.x-.08+.008*edge*edge;
   float gap=floorZ-p.z;
   float loaded=gap-11.*(1.-smoothstep(10.,52.,gap));
   float contact=.5*(loaded+sqrt(loaded*loaded+1.));
   p.z=mix(p.z,floorZ-contact,seatPad.z*(1.-smoothstep(9.,32.,edge))*smoothstep(-38.,-17.,gap));
 }
 float x=p.x*basis`)
  .replace(/ float x=p\.x\*basis[\s\S]+? tint=color;/,' gl_Position=mvp*vec4(p,1.); gl_Position.z-=layer*.00038*gl_Position.w;\n tint=color;')
  .replace("alpha:true,depth:true","alpha:true,depth:true,stencil:true")
  .replace("['basis','scalePan','center','face'","['mvp','armX','seatPad','face'")
  // Keep the thigh and shin frames aligned as a raised knee passes hip height.
  .replace('rotate(Math.atan2(-y,hypot(x,z)),Math.atan2(x,z))',
           'product(rotate(Math.atan2(-y,z)),rotate(0,Math.atan2(x,hypot(y,z))))')
  .replace('return {f,k,a,upper,lower,midBone,','return {f,k,a,rest,upper,lower,midBone,')
  // Leave room over the ribs as the waist follows the pelvis during a recline.
  .replace('const waist=5.0*smooth(40,63,ax)','const waist=2.0*smooth(40,63,ax)')
  // Share the bend along the entire garment and blend both legs at the inner seam.
  .replace(/const w=smooth\(419,469,h\)[^}]+/, `const w=Math.round(clamp((h-397)/80)*255);
        b=Math.round(w*smooth(-16,16,x-.7))/255;c=w/255-b
     `)
  .replace('case 6:bones(f.pelvis,f.legs[0].upper,f.legs[1].upper);break;',`case 6:{
    const [a,b]=f.legs.map(l=>l.upper);
    const flex=Math.atan2(-a[9]-b[9],a[10]+b[10])-Math.atan2(-f.pelvis[9],f.pelvis[10]);
    const tuck=smooth(.25,1.1,flex);
    const waist=product(f.pelvis,pivot(0,0,hip,rotate(.64*flex*tuck)));
    waist[14]+=10*tuck;
    const cuff=l=>{
      // Rebuild the cuff frame from the thigh direction so it cannot roll over at 90 degrees.
      const m=l.upper;
      const pitch=Math.atan2(-m[9],m[10]);
      const axis=product(rotate(pitch),rotate(0,Math.atan2(m[8],hypot(m[9],m[10]))));
      const flatten=actor.seat?.id==='sofa'?.28*tuck:.24*tuck*(1-smooth(1.2,1.55,pitch));
      for(let j=4;j<=6;j++)axis[j]*=1-flatten;
      return compose(translate(...l.a),axis,translate(-l.rest,0,21*tuck-hip));
    };
    bones(waist,cuff(f.legs[0]),cuff(f.legs[1]));break;
   }`)
  .replace('f=footAt(t,s)','f=footPose(t,s)');
const finalRig=rig.slice(0,rig.indexOf('\n}',rig.indexOf('function deform(o,f)'))+2);
if(!finalRig.includes('gl_Position=mvp')||!finalRig.includes('f=footPose')) throw Error('Walk v9 signature changed');
const gpu=section(' for(const ob of (zoom>1.55?nearModel:walkModel))','// If the device cannot sustain')
  // The decimated arm skips the elbow on the outside of the bend.
  .replace('for(const ob of (zoom>1.55?nearModel:walkModel)){',`for(const mesh of (camera.zoom>1.38?nearModel:walkModel)){
   const ob=mesh.light&&mesh.mode===3?nearModel.find(o=>o.mode===3):mesh;
   gl.uniform3f(uni.seatPad,support[0],support[1],ob.mode===4||ob.mode===6?support[2]:0);`)
  .replace('const [off,count,col]=part;', 'const [off,count,col]=part;gl.uniform1f(uni.armX,ob.mode===3?(part===ob.parts[1]?-shoulderX:shoulderX):0);');
const meshes=JSON.parse(source('src/scene.json'));
if(meshes.length!==20)throw Error('Expected 16 room groups and four scene layers');
require('./src/walls.cjs')(meshes);
require('./src/chair.cjs')(meshes);
if(meshes[19].name!=='foliage')throw Error('Expected outdoor foliage');
meshes[19]={name:'foliage'};
const scripts=[finalRig,'const roomMeshes='+JSON.stringify(meshes)+';',...['navigation','motion','interaction','foliage','clock','renderer','game'].map(n=>source('src/'+n+'.js'))].join('\n').replace('/*@avatar-batches*/',()=>gpu);
new Function('canvas',scripts);
const html=source('src/game.html').replace('/*@style*/',()=>source('src/game.css')).replace('/*@game*/',()=>scripts);
const output=process.argv.includes('--app')?'../public/Orbita.html':'Orbita.html';
fs.writeFileSync(path.resolve(__dirname,output),html);
console.log('Orbita.html',(Buffer.byteLength(html)/1048576).toFixed(2)+' MiB');
