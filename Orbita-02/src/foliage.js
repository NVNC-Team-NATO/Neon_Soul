function windowFoliage(){
 let seed=1937,count=0;
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 const xyz=new Float32Array(65536*4),rgba=new Uint32Array(xyz.buffer),indices=[];
 function point(x,y,z,color){
  const k=4*count;
  xyz[k]=x;xyz[k+1]=y;xyz[k+2]=z;
  rgba[k+3]=0xff000000|((color&255)<<16)|(color&0xff00)|(color>>16);
  return count++;
 }
 // Loft an uneven, scalloped silhouette through the depth of each crown.
 function crown(x,y,z,w,h,d,color){
  const phase=random()*TAU,lean=random()*.5-.25,n=7+Math.floor(random()*4),edge=[];
  for(let j=0;j<n;j++){
   const bulge=.09+random()*.17;
   const steps=w>.42?11:8;
   for(let k=0;k<steps;k++){
    const t=k/steps,a=(j+t)*TAU/n+phase;
    const r=.84+.09*sin(3*a+phase)+.055*sin(5*a-phase)+bulge*Math.sqrt(4*t*(1-t));
    edge.push([r*cos(a),r*(sin(a)+lean*cos(a))]);
   }
  }
  const start=point(x-d,y,z,color),m=edge.length;
  for(let layer=1;layer<4;layer++){
   const angle=layer*Math.PI/4,base=count;
   for(const [u,v] of edge)point(x-d*cos(angle),y+w*u*sin(angle),z+h*v*sin(angle),color);
   for(let k=0;k<m;k++){
    const a=base+k,b=base+(k+1)%m;
    if(layer===1)indices.push(start,b,a);
    else indices.push(a-m,b-m,b,b,a,a-m);
    if(layer===3)indices.push(a,b,base+m);
   }
  }
  point(x+d,y,z,color);
 }
 function leaf(x,y,z,dy,dz,color){
  const base=point(x,y,z,color);
  for(let k=1;k<8;k++){
   const t=k/8,bend=t*(1-t),a=count;
   for(const side of [-.76,.76])point(x+.045*bend,y+t*dy+side*dz*bend,z+t*dz-side*dy*bend,color);
   if(k===1)indices.push(base,a,a+1);
   else indices.push(a-2,a-1,a,a,a-1,a+1);
  }
  indices.push(count-2,count-1,point(x,y+dy,z+dz,color));
 }
 // Sink the roots into the roof slabs. The front lip occludes them even in a gust.
 for(const [x,y,z,w] of [[-4.46,-2.52,1.751,.39],[-4.56,.34,1.091,.45],[-4.91,3.26,1.361,.4],[-6.26,6.34,2.321,.36],[-4.46,7.53,.841,.43]]){
  crown(x,y,z+.018,w,.15,.14,0x36ad77);
  const side=random()<.5?1:-1;
  const height=.11+.035*sin(3.2*y);
  crown(x+.035,y-side*.19*w,z+height,w*.75,.17,.135,0x81d954);
  crown(x+.07,y+side*.45*w,z+.057,w*.51,.11,.12,0x58c65f);
  crown(x+.08,y-side*.28*w,z+height+.073,w*.41,.085,.09,0xb8ed59);
  for(const s of [-1,1]){
   const u=y+s*w*(.36+.21*random()),length=.057+.04*random();
   leaf(x+.147,u,z+.064,s*length,.056,0xa6e85d);
   leaf(x+.147,u,z+.064,-s*.023,length,0xa6e85d);
  }
  leaf(x+.151,y-side*.18*w,z+height+.112,.093,.042,0xc5f36a);
  leaf(x+.151,y-side*.18*w,z+height+.112,.032,.081,0xc5f36a);
 }
 // Irregular, overlapping tiers beyond the sill.
 for(let tier=0;tier<3;tier++){
  for(let y=-5.3;y<8.5;){
   const x=-4.58+.55*tier+random()*.12,w=.43+.36*random();
   const top=.78-.19*tier+.16*sin(y*3+tier*2)+.16*random();
   const h=.51-.08*tier;
   const color=[[0x8fdc59,0xace957],[0x51c662,0x69d258],[0x249d7b,0x32b370]][tier][random()<.5?0:1];
   crown(x,y,top-h,w,h,.26,color);
   const tint=[0xcaf56e,0x9ae562,0x55cb73][tier];
   for(let s=0;s<2;s++){
    const u=y+w*(s-.5)*.7,v=top-h*(.48+random()*.45),length=.052+.074*random();
    const dir=random()<.5?1:-1;
    leaf(x+.243,u,v,dir*length,.06+random()*.04,tint);
    if(random()<.72)leaf(x+.243,u,v,-dir*length*.55,length,tint);
   }
   y+=w*(.94+random()*.42);
  }
 }
 if(count>65535)throw Error('Foliage vertex overflow');
 return {v:new Uint8Array(xyz.buffer.slice(0,count*16)),i:Uint16Array.from(indices)};
}
