'use strict';

// Keep the rear uprights inside the rounded seat corners and terminate
// them in the core of the tilted back pad, clear of its front face.
module.exports=function fitUprights(meshes){
 const chair=meshes[3],v=Buffer.from(chair.v,'base64');
 let ends=0;
 for(let i=0;i<v.length;i+=16){
  const x=v.readFloatLE(i),y=v.readFloatLE(i+4),z=v.readFloatLE(i+8);
  if(v.readUInt32LE(i+12)!==0xff3b2521||x< -1.20)continue;
  if(z>.65){
   v.writeFloatLE(x+.012,i);
   v.writeFloatLE(y-.040*Math.sign(y+.08),i+4);
   v.writeFloatLE(z-.050,i+8);
   ends++;
  }else if(z<.01)v.writeFloatLE(x-.015,i);
 }
 if(chair.name!=='furn_chair_pink'||ends!==56)throw Error('Unexpected chair uprights');
 chair.v=v.toString('base64');
};
