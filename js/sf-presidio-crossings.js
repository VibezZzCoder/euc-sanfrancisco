// MIT © 2026 VibezZzCoder. Raised sections of the otherwise earthen promenade.

// Distance is measured from Marine Drive. The edges at bends are true mitres,
// so adjacent panels share their full cross-section without a pinched corner.
export function measureWalk(points){
  let distance=0;
  const line=points.map(([x,z],i)=>{
    const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
    const p=Math.hypot(x-a[0],z-a[1]),q=Math.hypot(b[0]-x,b[1]-z);
    const ux=p?(x-a[0])/p:(b[0]-x)/q,uz=p?(z-a[1])/p:(b[1]-z)/q;
    const vx=q?(b[0]-x)/q:ux,vz=q?(b[1]-z)/q:uz;
    const scale=1/(1+ux*vx+uz*vz);distance+=p;
    return {x,z,s:distance,nx:-(uz+vz)*scale,nz:(ux+vx)*scale};
  });
  // Match the street profile on a perpendicular plane for the twist. The
  // corner mitre starts after the last section of this straight landing.
  for(const end of [false,true]){
    const a=end?line.at(-1):line[0],b=end?line.at(-2):line[1];
    const t=2.5/Math.abs(b.s-a.s);
    line.splice(end?line.length-1:1,0,{x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,
      s:a.s+(b.s-a.s)*t,nx:a.nx,nz:a.nz});
  }
  const at=(s,k=0)=>{
    const i=Math.max(0,line.findIndex(p=>p.s>=s)-1),a=line[i],b=line[i+1],t=(s-a.s)/(b.s-a.s);
    return [a.x+(b.x-a.x)*t+(a.nx+(b.nx-a.nx)*t)*k,a.z+(b.z-a.z)*t+(a.nz+(b.nz-a.nz)*t)*k];
  };
  return {line,at,length:distance};
}

// Gravel bands across a raised walk, outside in (shared with the earth walk).
export const GRAVEL={edge:0x5f5644,verge:0x9e8d6b,body:0x917f60,centre:0x87775a};
const PLANKS=[0x7d6249,0x86694e,0x765c45,0x81664c];
export function buildCrossings(city,batchFor,route,ground,streetRise,light){
  const {beam,edge}=city.SFWaterfrontKit;
  const ride=city.RideGeometry;
  function strip(name,start,end,type){
    const deck=batchFor(name,start,end),surface=[];
    const isWest=start===0,isEast=end===route.length,isMouth=isWest||isEast,bridge=type==='bridge';
    const ticks=new Set([start,end,...route.line.filter(q=>q.s>start&&q.s<end).map(q=>q.s)]);
    for(let s=start+2;s<end;s+=2)ticks.add(s);
    if(isMouth)for(let i=0;i<=10;i++)ticks.add(isWest?i/4:end-i/4);
    const stations=[...ticks].sort((a,b)=>a-b);
    const edgeStation=isWest?0:route.length;
    const heightAt=(s,k)=>ground(...route.at(s,k));
    function mouth(k){const [x,z]=route.at(edgeStation,k);return ground(x,z)+(light?0:streetRise(isWest,k));}
    const centre=isMouth?mouth(0):0;
    const target=stations.map(s=>{
      const hs=[-3,-2,-1,0,1,2,3].map(k=>heightAt(s,k));
      return Math.max(...hs)+(bridge?.19:.085);
    });
    // Grade-limited majorant of earth: the wheel never rides into a hidden
    // hill inside the deck. Match the existing field at each open landfall.
    for(let i=1;i<target.length;i++)target[i]=Math.max(target[i],target[i-1]-.034*(stations[i]-stations[i-1]));
    for(let i=target.length-2;i>=0;i--)target[i]=Math.max(target[i],target[i+1]-.034*(stations[i+1]-stations[i]));
    function top(i,k){
      const s=stations[i],distance=isWest?s:route.length-s;
      if(isMouth&&distance<=2.5)return mouth(k)+(centre-mouth(k))*distance/2.5;
      let y=target[i];
      if(isMouth){
        // Keep both edges level through the tight turn off Marine Drive:
        // its inside edge travels less than the centreline at the mitre.
        const rampStart=isWest?6:2.5;
        const mix=Math.max(0,Math.min(1,(distance-rampStart)/(isWest?30:20)));
        y=centre+(y-centre)*mix;
      }
      const tail=Math.min(isWest?Infinity:s-start,isEast?Infinity:end-s);
      if(tail<6)y=heightAt(s,k)+.002+(y-heightAt(s,k)-.002)*tail/6;
      return y;
    }
    // Ridden columns as in the first round; the drawn bands subdivide them
    // along each station row (planks along each pair of rows).
    const columns=isMouth?Array.from({length:25},(_,j)=>3-.25*j):[3,1.5,0,-1.5,-3];
    const wide=columns.length-1;
    const rows=stations.map((s,i)=>columns.map(k=>{
      const [x,z]=route.at(s,k);return [x,top(i,k),z];
    }));
    const tint=k=>{const a=Math.abs(k);return a>2.79?GRAVEL.edge:a>2.39?GRAVEL.verge:a>.83?GRAVEL.body:GRAVEL.centre;};
    // The phone world keeps the edge bands and drops the loose verge and centre bands.
    const drawn=isMouth?columns:bridge?[3,2.86,1.5,0,-1.5,-2.86,-3]:light?[3,2.78,1.5,0,-1.5,-2.78,-3]:[3,2.78,2.4,1.5,.84,0,-.84,-1.5,-2.4,-2.78,-3];
    const L=(p,q,t)=>p.map((v,c)=>v+(q[c]-v)*t);
    const onRow=(row,k)=>{
      // columns run from +3 down to -3 at a constant spacing
      const t=(columns[0]-k)/(columns[0]-columns[wide])*wide,j=Math.min(wide-1,Math.floor(t));
      return L(row[j],row[j+1],t-j);
    };
    for(let i=1;i<rows.length;i++){
      const a=rows[i-1],b=rows[i];
      for(let j=0;j<wide;j++){
        const corners=[a[j],b[j],b[j+1],a[j+1]];
        surface.push(...corners[0],...corners[1],...corners[2],...corners[0],...corners[2],...corners[3]);
      }
      for(let j=0;j<drawn.length-1;j++){
        const k0=drawn[j],k1=drawn[j+1],mid=(k0+k1)/2;
        const A=onRow(a,k0),B=onRow(b,k0),C=onRow(b,k1),D=onRow(a,k1);
        if(bridge&&Math.abs(mid)<2.86){
          const n=Math.max(1,Math.round((stations[i]-stations[i-1])/.5));
          for(let m=0;m<n;m++)deck.quad(L(A,B,m/n),L(A,B,(m+1)/n),L(D,C,(m+1)/n),L(D,C,m/n),PLANKS[(i*5+m*3+(m>>1))%4]);
        }else deck.quad(A,B,C,D,bridge?0x6c5642:tint(mid));
      }
      const ends=[a[0],b[0],b[wide],a[wide]],low=Math.min(...ends.map(p=>p[1]));
      const bottom=bridge?low-.25:Math.min(low-.08,...ends.map(p=>ground(p[0],p[2])-.06));
      ride.addPrism(ends.map(([x,,z])=>({x,z})),bottom,low-.035);
      for(const j of [0,wide]){
        const p=a[j],q=b[j];deck.quad(q,p,[p[0],bottom,p[2]],[q[0],bottom,q[2]],bridge?0x625043:0xa9967c);
        if(!bridge||stations[i]-stations[i-1]<.05)continue;
        const f=edge(p,q),y=(p[1]+q[1])/2;
        for(const rise of [.49,1.02])beam(deck,f,0,f.length,y+rise-.04,y+rise+.04,-.04,.04,0x71604d,ride);
        beam(deck,f,0,.085,y-.14,y+1.08,-.065,.065,0x5c4b3d,ride);
      }
    }
    const support={layered:true,shore:true};
    if(bridge)support.minReferenceY=Math.min(...target)-.55;
    ride.addTriangles(new Float32Array(surface),null,bridge?'wood':'pavement',support);
    return {name,start,end,rows,stations};
  }
  return [strip('Marine Drive • retained gravel bench',0,126,'retained'),
    strip('Crissy Marsh • timber footbridge',1728,1803,'bridge'),
    strip('East Beach • retained verge',1888,2200,'retained'),
    strip('Yacht Road • gravel landing',route.length-34,route.length,'ramp')];
}
