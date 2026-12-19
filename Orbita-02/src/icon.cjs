const sharp=require('sharp'),fs=require('fs');
const h=fs.readFileSync(__dirname+'/game.html','utf8');
const svg=h.split('<svg viewBox=')[1].split('</svg>')[0];
const raw='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox='+svg.replace('>','><rect width="64" height="64" rx="15" fill="#27324f"/>').replace('currentColor','#fff')+'</svg>';
sharp(Buffer.from(raw)).png().toBuffer().then(png=>{
 const header=Buffer.alloc(22);header[2]=1;header[4]=1;header[10]=1;header[12]=32;
 header.writeUInt32LE(png.length,14);header[18]=22;
 fs.writeFileSync(__dirname+'/orbita.ico',Buffer.concat([header,png]));
});
