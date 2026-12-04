// Two public walks, separated by the existing Old Mason Street crossing.
// The southern switchback climbs the park above the Parkway's tunnel.
import {measureWalk} from './sf-presidio-crossings.js';

export const postWalks=[
  [[-4688,-1848.87],[-4684,-1828],[-4674,-1795],[-4660,-1766],[-4646,-1740],[-4633.258,-1730.719],[-4631.963,-1723.839]],
  [[-4628.746,-1706.739],[-4627.451,-1699.860],[-4640,-1692],[-4660,-1678],[-4682,-1671],[-4693,-1660],
    [-4687,-1647],[-4666,-1633],[-4640,-1620],[-4632,-1606],[-4618.635,-1601.446],[-4611.747,-1600.202]]
];

export function buildPostApproach(city,draw,ground,streetLift){
  const ride=city.RideGeometry;
  for(const [section,points] of postWalks.entries()){
    const route=measureWalk(points),ticks=new Set(route.line.map(p=>p.s));
    for(let s=1;s<route.length;s++)ticks.add(s);
    const stations=[...ticks].sort((a,b)=>a-b);
    const offsets=[-2.1,-1.05,0,1.05,2.1];
    const terminals=[0,route.length].map((s,end)=>offsets.map(k=>{
      const [x,z]=route.at(s,k);
      return ground(x,z)+(section===0&&end===0?0:streetLift(x,z));
    }));
    const rowPoints=stations.map(s=>offsets.map(k=>route.at(s,k)));
    const bank=stations.map(s=>{
      const end=s<route.length/2?0:1,fade=Math.max(0,1-Math.min(s,route.length-s)/7);
      return terminals[end].map(y=>(y-terminals[end][2])*fade);
    });
    const centres=rowPoints.map((row,i)=>Math.max(...row.map(([x,z],j)=>ground(x,z)-bank[i][j]))
      +.035*Math.min(1,Math.min(stations[i],route.length-stations[i])/7));
    centres[0]=terminals[0][2];centres[centres.length-1]=terminals[1][2];
    const allowance=rowPoints.slice(1).map((row,i)=>{
      const prev=rowPoints[i],dx=row[2][0]-prev[2][0],dz=row[2][1]-prev[2][1];
      const length=Math.hypot(dx,dz);
      // At the switchback a level mitre is diagonal to the direction of
      // travel. Reserve crossfall as well as running grade on both triangles.
      let limit=Infinity;
      for(const ends of [prev,row]){
        const ex=ends[4][0]-ends[0][0],ez=ends[4][1]-ends[0][1],width=Math.hypot(ex,ez);
        const skew=Math.abs(dx*ex+dz*ez)/(length*width);
        const slope=Math.min(.071,.026/Math.max(skew,.001));
        for(let j=0;j<row.length;j++){
          const run=Math.abs((row[j][0]-prev[j][0])*ez-(row[j][1]-prev[j][1])*ex)/width;
          limit=Math.min(limit,run*slope);
        }
      }
      return limit;
    });
    for(let i=1;i<centres.length;i++)centres[i]=Math.max(centres[i],centres[i-1]-allowance[i-1]);
    for(let i=centres.length-2;i>=0;i--)centres[i]=Math.max(centres[i],centres[i+1]-allowance[i]);
    let previous;const faces=[];
    for(let i=0;i<stations.length;i++){
      const row=rowPoints[i].map(([x,z],j)=>[x,centres[i]+bank[i][j],z]);
      if(previous){
        for(let j=1;j<row.length;j++){
          const corners=[previous[j],row[j],row[j-1],previous[j-1]];
          // edge bands drawn 0.2 m in from each side, on the ridden quad's edges
          const L=(p,q,t)=>p.map((v,c)=>v+(q[c]-v)*t),edge=j===1||j===row.length-1;
          if(edge){
            // split the outer quad into an edge strip and the rest
            const P=previous[j-1],Q=previous[j],R=row[j],S=row[j-1],w=.2/1.05;
            const pIn=j===1?L(P,Q,w):L(Q,P,w),rIn=j===1?L(S,R,w):L(R,S,w);
            if(j===1){draw.quad(pIn,Q,R,rIn,0x917f60);draw.quad(P,pIn,rIn,S,0x5f5644);}
            else{draw.quad(Q,R,rIn,pIn,0x5f5644);draw.quad(rIn,S,P,pIn,0x917f60);}
          }else draw.quad(...corners,0x8b7a5c);
          faces.push(...corners[0],...corners[1],...corners[2],...corners[0],...corners[2],...corners[3]);
        }
        for(const j of [0,row.length-1]){
          const a=previous[j],b=row[j];
          const baseA=[a[0],ground(a[0],a[2])-.08,a[2]],baseB=[b[0],ground(b[0],b[2])-.08,b[2]];
          if(j===0)draw.quad(a,b,baseB,baseA,0x7a7154);
          else draw.quad(b,a,baseA,baseB,0x7a7154);
        }
        const corners=[previous[0],previous.at(-1),row.at(-1),row[0]];
        const bottom=Math.min(...corners.map(([x,,z])=>ground(x,z)-.08));
        ride.addPrism(corners.map(([x,,z])=>({x,z})),bottom,Math.min(...corners.map(p=>p[1]))-.04);
      }
      previous=row;
    }
    ride.addTriangles(new Float32Array(faces),null,'pavement',{layered:true,shore:true});
  }
}
