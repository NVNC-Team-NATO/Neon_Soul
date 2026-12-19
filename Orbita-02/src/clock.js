const clockX=-1.339,clockZ=2.043;
function prepareClock(shell){
 // Lift the entire case above the pendant in the home view. Flatten the
 // hub against the new hands to limit parallax relative to the indices.
 const v=shell.xyz,old=new Set();
 for(let i=0;i<v.length;i+=4){
  const x=v[i]-clockX,y=v[i+1],z=v[i+2]-1.883;
  if(y<1.985||y>2.195||Math.abs(x)>.277||Math.abs(z)>.277)continue;
  v[i+2]=clockZ+z;
  if(y>2.0346)continue;
  if(hypot(x,z)<.0171)v[i+1]=y<2?2.0315:2.0332;
  else old.add(i/4);
 }
 if(old.size!==24)throw Error('Unexpected wall clock geometry');
 shell.ind=shell.ind.filter(i=>!old.has(i));
}

function drawClock(){
 const edge=color4(33,37,59);
 function hand(period,y,length,width,tail,ink){
  const angle=roomTime*TAU/period,s=sin(angle),c=cos(angle);
  const w=Math.max(width,Math.min(.005,.52/(px*device)));
  function point(u,r,depth){
   return [clockX+s*r+c*u,depth,clockZ+c*r-s*u];
  }
  const outline=[[-w,-tail],[w,-tail],[w,length-w],[0,length],[-w,length-w]];
  const front=outline.map(([u,r])=>point(u,r,y));
  const back=outline.map(([u,r])=>point(u,r,y+.00045));
  for(let j=0;j<5;j++){
   const k=(j+1)%5;
   quad(front[j],front[k],back[k],back[j],edge);
  }
  quad(front[0],front[1],front[2],front[4],ink);
  tri(front[2],front[3],front[4],ink);
 }
 hand(43200,2.0344,.106,.0115,.012,edge);
 hand(3600,2.0338,.141,.0065,.013,color4(54,57,83));
 hand(60,2.0332,.16,.003,.032,color4(245,128,87));
 flush();
}
