'use strict';

// Align the two cut ends with the floor and close the outside corner.
// The packed mesh contains other objects with the same paint, so identify
// structural parts by their full bounds, independently of export order.
module.exports=function joinWalls([shell,window]){
 const solids=[];
 function extract(mesh,select,expected){
  const v=Buffer.from(mesh.v,'base64'),i=Buffer.from(mesh.i,'base64');
  const edges=Array.from({length:v.length/16},()=>[]),indices=[];
  for(let j=0;j<i.length;j+=6){
   const t=[0,2,4].map(d=>i.readUInt16LE(j+d));
   for(const a of t)edges[a].push(...t);
   indices.push(...t);
  }
  const keep=[],remap=[];
  for(let a=0;a<edges.length;a++){
   if(!edges[a])continue;
   const part=new Set([a]);
   for(const b of part){for(const n of edges[b])part.add(n);edges[b]=null}
   const coords=[0,1,2].map(k=>Array.from(part,b=>+v.readFloatLE(16*b+4*k).toFixed(5)));
   const lo=coords.map(c=>Math.min(...c)),hi=coords.map(c=>Math.max(...c));
   if(select(lo,hi)){
    solids.push({lo,hi,color:v.readUInt32LE(16*a+12)});
    expected--;
   }else for(const b of part){
    // Adjacent pleats cross at the track. Stagger the hidden top caps.
    if(hi[2]===2.39&&lo[0]<-2&&part.size===72&&v.readUInt32BE(16*b+12)===0x929bb9ff&&v.readFloatLE(16*b+8)>2.389)
     v.writeFloatLE(2.387,16*b+8);
    remap[b]=keep.length;keep.push(v.subarray(16*b,16*b+16));
   }
  }
  if(expected!==0)throw Error('Unexpected architectural parts in '+mesh.name);
  mesh.v=Buffer.concat(keep).toString('base64');
  mesh.i=Buffer.from(Uint16Array.from(indices.filter(a=>remap[a]!=null),a=>remap[a]).buffer).toString('base64');
 }
 extract(shell,(lo,hi)=>{
  const [x,y,z]=lo,[X,Y,Z]=hi;
  if(x===-2.6&&X===2.6&&y===2.2){lo[0]=-2.64;hi[0]=2.4}
  else if(x===-2.64&&X===-2.4){
   if(y===-2.3)lo[1]=-2.2;
   if(Y===2.3)hi[1]=2.2;
  }else if(x===-2.4&&X===2.4&&z===-.08){lo[0]=-2.64;hi[1]=2.4}
  else if(x===-2.401&&X===-2.369&&Z===.11){lo[0]=-2.4;hi[2]=.1515}
  else if(x===-2.4&&X===2.4&&y>2){
   hi[1]=2.2;
   if(Z===.11)hi[2]=.1515;
   if(Z===2.799)hi[2]=2.8;
   if(Z===2.6)hi[2]=2.6005;
   if(Z===1.178&&z===.006){lo[2]=.1515;hi[2]=1.16}
  }else return false;
  return true;
 },16);
 extract(window,(lo,hi)=>{
  if(lo[0]>-2.5||hi[0]>-2.43)return false;
  lo[1]=Math.max(lo[1],-1.26);hi[1]=Math.min(hi[1],1.26);
  lo[2]=Math.max(lo[2],.44);hi[2]=Math.min(hi[2],2.46);
  return true;
 },7);

 // Split at every box boundary. Only faces bordering empty cells survive,
 // with exactly matching edge vertices on both sides of every joint.
 const axes=[0,1,2].map(k=>[...new Set(solids.flatMap(s=>[s.lo[k],s.hi[k]]))].sort((a,b)=>a-b));
 const stride=[1,axes[0].length,axes[0].length*axes[1].length];
 const cells=new Map();
 for(const {lo,hi,color} of solids){
  const [x0,y0,z0]=lo.map((v,k)=>axes[k].indexOf(v)),[x1,y1,z1]=hi.map((v,k)=>axes[k].indexOf(v));
  for(let x=x0;x<x1;x++)for(let y=y0;y<y1;y++)for(let z=z0;z<z1;z++)
   cells.set(x+y*stride[1]+z*stride[2],{x,y,z,color});
 }
 const vertices=[Buffer.from(shell.v,'base64')],indices=[],cache=new Map();
 let count=vertices[0].length/16;
 for(const [id,{x,y,z,color}] of cells){
  function vertex(p){
   const key=[...p,color].join();
   if(!cache.has(key)){
    const b=Buffer.alloc(16);
    p.forEach((n,k)=>b.writeFloatLE(axes[k][n],4*k));b.writeUInt32LE(color,12);
    vertices.push(b);cache.set(key,count++);
   }
   return cache.get(key);
  }
  for(let k=0;k<3;k++)for(const sign of [-1,1]){
   if(cells.has(id+sign*stride[k]))continue;
   const p=[x,y,z],u=(k+1)%3,v=(k+2)%3;
   if(sign>0)p[k]++;
   const a=vertex(p);p[u]++;const b=vertex(p);p[v]++;const c=vertex(p);p[u]--;const d=vertex(p);
   indices.push(...(sign>0?[a,b,c,c,d,a]:[a,d,c,c,b,a]));
  }
 }
 if(count>65535)throw Error('Wall vertex overflow');
 shell.v=Buffer.concat(vertices).toString('base64');
 shell.i=Buffer.concat([Buffer.from(shell.i,'base64'),Buffer.from(new Uint16Array(indices).buffer)]).toString('base64');
};
